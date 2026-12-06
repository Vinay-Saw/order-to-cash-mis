-- Order-to-Cash MIS — reporting views
-- Flat, pre-joined views so Looker Studio and Power BI can each use one table per page
-- (Looker Studio blending is slow; flat views keep the free dashboard fast).
-- "Today" for every ageing/overdue calculation = meta_refresh.as_of_date, so numbers match the data load.

DROP VIEW IF EXISTS v_daily_mis, v_rep_scorecard, v_monthly_kpi, v_payments, v_invoices_ar, v_orders, v_quotes CASCADE;

-- 1. Quotes, enriched ----------------------------------------------------------------
CREATE VIEW v_quotes AS
SELECT q.quote_id,
       q.quote_date,
       date_trunc('month', q.quote_date)::date              AS quote_month,
       b.branch, b.region,
       r.rep_name,
       c.customer_name, c.segment,
       p.product_name, p.category,
       q.qty, q.list_value, q.discount_pct, q.quote_value,
       q.status,
       q.decision_date,
       q.decision_date - q.quote_date                        AS days_to_decision,
       q.lost_reason,
       q.source,
       CASE WHEN q.status = 'Won' THEN 1 ELSE 0 END          AS is_won,
       CASE WHEN q.status IN ('Won','Lost','Expired') THEN 1 ELSE 0 END AS is_closed,
       CASE WHEN q.status = 'Won' THEN q.quote_value ELSE 0 END          AS won_value,
       CASE WHEN q.discount_pct < 5 THEN '0-5%'
            WHEN q.discount_pct < 10 THEN '5-10%'
            WHEN q.discount_pct < 15 THEN '10-15%'
            ELSE '15%+' END                                  AS discount_band
FROM fact_quote q
JOIN dim_customer c  USING (customer_id)
JOIN dim_branch b    ON b.branch_id = c.branch_id
JOIN dim_sales_rep r USING (rep_id)
JOIN dim_product p   USING (product_id);

-- 2. Payments per invoice (helper) and invoice-level receivables ---------------------
CREATE VIEW v_invoices_ar AS
WITH asof AS (SELECT max(as_of_date) AS d FROM meta_refresh),
paid AS (
    SELECT invoice_id, sum(amount) AS paid_amount, max(payment_date) AS last_payment_date
    FROM fact_payment GROUP BY invoice_id
)
SELECT i.invoice_id, i.order_id, i.milestone, i.source,
       i.invoice_date,
       date_trunc('month', i.invoice_date)::date             AS invoice_month,
       i.due_date,
       b.branch, b.region,
       c.customer_name, c.segment, c.credit_days,
       i.taxable_amount, i.gst_amount, i.invoice_amount,
       coalesce(p.paid_amount, 0)                            AS paid_amount,
       i.invoice_amount - coalesce(p.paid_amount, 0)         AS outstanding,
       p.last_payment_date,
       CASE WHEN i.invoice_amount - coalesce(p.paid_amount, 0) < 1 THEN 'Paid'
            WHEN coalesce(p.paid_amount, 0) > 0 THEN 'Partly paid'
            ELSE 'Unpaid' END                                AS payment_status,
       CASE WHEN i.invoice_amount - coalesce(p.paid_amount, 0) < 1
            THEN p.last_payment_date - i.invoice_date END    AS days_to_collect,
       greatest((SELECT d FROM asof) - i.due_date, 0)        AS days_overdue,
       CASE WHEN i.invoice_amount - coalesce(p.paid_amount, 0) < 1 THEN 'Paid'
            WHEN (SELECT d FROM asof) <= i.due_date THEN 'Not due'
            WHEN (SELECT d FROM asof) - i.due_date <= 30 THEN '1-30'
            WHEN (SELECT d FROM asof) - i.due_date <= 60 THEN '31-60'
            WHEN (SELECT d FROM asof) - i.due_date <= 90 THEN '61-90'
            ELSE '90+' END                                   AS ageing_bucket
FROM fact_invoice i
JOIN dim_customer c USING (customer_id)
JOIN dim_branch b   ON b.branch_id = c.branch_id
LEFT JOIN paid p    USING (invoice_id);

-- 3. Orders, enriched with cycle times and billing/collection status ----------------
CREATE VIEW v_orders AS
WITH asof AS (SELECT max(as_of_date) AS d FROM meta_refresh),
bill AS (
    SELECT order_id, sum(invoice_amount) AS billed, sum(paid_amount) AS collected, sum(outstanding) AS outstanding
    FROM v_invoices_ar GROUP BY order_id
)
SELECT o.order_id, o.quote_id,
       o.order_date,
       date_trunc('month', o.order_date)::date               AS order_month,
       b.branch, b.region, r.rep_name,
       c.customer_name, c.segment,
       p.product_name, p.category,
       o.qty, o.order_value,
       o.status, o.source,
       o.promised_delivery_date, o.delivered_date, o.handover_date, o.cancelled_date,
       o.order_date - q.quote_date                           AS quote_to_order_days,
       o.delivered_date - o.order_date                       AS order_to_delivery_days,
       o.handover_date - o.delivered_date                    AS delivery_to_handover_days,
       o.handover_date - q.quote_date                        AS quote_to_handover_days,
       o.delivered_date - o.promised_delivery_date           AS delivery_delay_days,
       CASE WHEN o.delivered_date IS NULL THEN NULL
            WHEN o.delivered_date <= o.promised_delivery_date THEN 'On time'
            ELSE 'Late' END                                  AS delivery_ontime,
       CASE WHEN o.status = 'Booked' AND (SELECT d FROM asof) > o.promised_delivery_date
            THEN 1 ELSE 0 END                                AS is_overdue_delivery,
       coalesce(bl.billed, 0)      AS billed,
       coalesce(bl.collected, 0)   AS collected,
       coalesce(bl.outstanding, 0) AS outstanding
FROM fact_sales_order o
JOIN fact_quote q    USING (quote_id)
JOIN dim_customer c  ON c.customer_id = o.customer_id
JOIN dim_branch b    ON b.branch_id = c.branch_id
JOIN dim_sales_rep r ON r.rep_id = o.rep_id
JOIN dim_product p   ON p.product_id = o.product_id
LEFT JOIN bill bl    USING (order_id);

-- 4. Payments, enriched (collections trend) -----------------------------------------
CREATE VIEW v_payments AS
SELECT pm.payment_id, pm.invoice_id, pm.payment_date,
       date_trunc('month', pm.payment_date)::date AS payment_month,
       pm.amount, pm.mode,
       i.milestone, i.due_date,
       pm.payment_date - i.due_date              AS days_after_due,
       b.branch, b.region, c.customer_name, c.segment
FROM fact_payment pm
JOIN fact_invoice i USING (invoice_id)
JOIN dim_customer c ON c.customer_id = pm.customer_id
JOIN dim_branch b   ON b.branch_id = c.branch_id;

-- 5. Monthly KPIs (company level, by branch) -----------------------------------------
CREATE VIEW v_monthly_kpi AS
WITH months AS (
    SELECT generate_series(date '2024-12-01', (SELECT max(as_of_date) FROM meta_refresh), interval '1 month')::date AS month
),
q AS (SELECT quote_month AS month, branch, count(*) quotes, sum(quote_value) quote_value,
             sum(is_won) won, sum(is_closed) closed FROM v_quotes GROUP BY 1, 2),
o AS (SELECT order_month AS month, branch, count(*) orders, sum(order_value) bookings
      FROM v_orders WHERE status <> 'Cancelled' GROUP BY 1, 2),
i AS (SELECT invoice_month AS month, branch, sum(invoice_amount) billing FROM v_invoices_ar GROUP BY 1, 2),
p AS (SELECT payment_month AS month, branch, sum(amount) collections FROM v_payments GROUP BY 1, 2)
SELECT m.month, b.branch, b.region,
       coalesce(q.quotes, 0)       AS quotes,
       coalesce(q.quote_value, 0)  AS quote_value,
       coalesce(q.won, 0)          AS quotes_won,
       coalesce(q.closed, 0)       AS quotes_closed,
       coalesce(o.orders, 0)       AS orders,
       coalesce(o.bookings, 0)     AS bookings,
       coalesce(i.billing, 0)      AS billing,
       coalesce(p.collections, 0)  AS collections
FROM months m
CROSS JOIN dim_branch b
LEFT JOIN q ON q.month = m.month AND q.branch = b.branch
LEFT JOIN o ON o.month = m.month AND o.branch = b.branch
LEFT JOIN i ON i.month = m.month AND i.branch = b.branch
LEFT JOIN p ON p.month = m.month AND p.branch = b.branch;

-- 6. Sales rep scorecard — trailing 12 months ----------------------------------------
CREATE VIEW v_rep_scorecard AS
WITH asof AS (SELECT max(as_of_date) AS d FROM meta_refresh),
q AS (
    SELECT rep_name, branch,
           count(*)                                   AS quotes,
           sum(quote_value)                           AS quoted_value,
           sum(is_won)                                AS won,
           sum(is_closed)                             AS closed,
           round(avg(discount_pct), 2)                AS avg_discount_pct,
           round(avg(days_to_decision) FILTER (WHERE status = 'Won'), 1) AS avg_days_to_win,
           count(*) FILTER (WHERE status = 'Open')    AS open_quotes,
           sum(quote_value) FILTER (WHERE status = 'Open') AS open_pipeline
    FROM v_quotes
    WHERE quote_date > (SELECT d FROM asof) - 365
    GROUP BY rep_name, branch
),
o AS (
    SELECT rep_name, sum(order_value) AS booked_value, sum(outstanding) AS outstanding_ar
    FROM v_orders
    WHERE order_date > (SELECT d FROM asof) - 365 AND status <> 'Cancelled'
    GROUP BY rep_name
)
SELECT q.*,
       round(100.0 * q.won / nullif(q.closed, 0), 1) AS win_rate_pct,
       coalesce(o.booked_value, 0)                   AS booked_value,
       coalesce(o.outstanding_ar, 0)                 AS outstanding_ar
FROM q LEFT JOIN o USING (rep_name);

-- 7. One-row daily MIS snapshot (feeds the automated morning report) ----------------
CREATE VIEW v_daily_mis AS
WITH asof AS (SELECT max(as_of_date) AS d FROM meta_refresh)
SELECT (SELECT d FROM asof) AS as_of_date,
       (SELECT count(*) FROM fact_quote WHERE quote_date = (SELECT d FROM asof))                       AS quotes_today,
       (SELECT coalesce(sum(quote_value),0) FROM fact_quote WHERE quote_date = (SELECT d FROM asof))   AS quoted_value_today,
       (SELECT count(*) FROM fact_sales_order WHERE order_date = (SELECT d FROM asof))                 AS orders_today,
       (SELECT coalesce(sum(order_value),0) FROM fact_sales_order WHERE order_date = (SELECT d FROM asof)) AS booked_today,
       (SELECT coalesce(sum(amount),0) FROM fact_payment WHERE payment_date = (SELECT d FROM asof))    AS collected_today,
       (SELECT coalesce(sum(order_value),0) FROM fact_sales_order
         WHERE order_date >= date_trunc('month', (SELECT d FROM asof)) AND status <> 'Cancelled')     AS booked_mtd,
       (SELECT coalesce(sum(amount),0) FROM fact_payment
         WHERE payment_date >= date_trunc('month', (SELECT d FROM asof)))                             AS collected_mtd,
       (SELECT coalesce(sum(quote_value),0) FROM fact_quote WHERE status = 'Open')                     AS open_pipeline,
       (SELECT coalesce(sum(outstanding),0) FROM v_invoices_ar)                                        AS total_receivables,
       (SELECT coalesce(sum(outstanding),0) FROM v_invoices_ar WHERE ageing_bucket = '90+')            AS overdue_90_plus,
       (SELECT count(*) FROM v_orders WHERE is_overdue_delivery = 1)                                   AS deliveries_overdue;

-- The views above are dropped and rebuilt on every daily run, which removes their grants.
-- Restore read access for the logins that exist (bi_reader: dashboards/AI agent; portal_app: the web portal).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bi_reader') THEN
    GRANT SELECT ON v_quotes, v_orders, v_invoices_ar, v_payments, v_monthly_kpi, v_rep_scorecard, v_daily_mis TO bi_reader;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'portal_app') THEN
    GRANT SELECT ON v_quotes, v_orders, v_invoices_ar, v_payments, v_monthly_kpi, v_rep_scorecard, v_daily_mis TO portal_app;
  END IF;
END $$;
