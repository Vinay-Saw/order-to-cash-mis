-- Order-to-Cash MIS — 12 business questions, answered in SQL (PostgreSQL)
-- Each query runs against the reporting views in views.sql. Findings are written up in the README.

-- Q1. What is our quote-to-order conversion rate, by count and by value, each quarter?
SELECT to_char(date_trunc('quarter', quote_date), 'YYYY "Q"Q')      AS quarter,
       count(*) FILTER (WHERE is_closed = 1)                         AS closed_quotes,
       round(100.0 * sum(is_won) / nullif(sum(is_closed), 0), 1)     AS win_rate_count_pct,
       round(100.0 * sum(won_value) / nullif(sum(quote_value) FILTER (WHERE is_closed = 1), 0), 1) AS win_rate_value_pct
FROM v_quotes
GROUP BY 1 ORDER BY 1;

-- Q2. Does discounting actually buy wins? Win rate and average deal size by discount band.
SELECT discount_band,
       count(*) FILTER (WHERE is_closed = 1)                        AS closed_quotes,
       round(100.0 * sum(is_won) / nullif(sum(is_closed), 0), 1)    AS win_rate_pct,
       round(sum(list_value - quote_value) FILTER (WHERE is_won = 1) / 1e7, 2) AS discount_given_on_wins_cr
FROM v_quotes
GROUP BY 1 ORDER BY 1;

-- Q3. Why do we lose? Lost reasons by region (share of lost quotes).
SELECT region, lost_reason, count(*) AS lost,
       round(100.0 * count(*) / sum(count(*)) OVER (PARTITION BY region), 1) AS share_pct
FROM v_quotes
WHERE status = 'Lost'
GROUP BY 1, 2
ORDER BY region, lost DESC;

-- Q4. Where does time go between quote and handover? Median days per stage, by product category.
SELECT category,
       count(*)                                                                         AS handed_over,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY quote_to_order_days)                 AS med_quote_to_order,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY order_to_delivery_days)              AS med_order_to_delivery,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY delivery_to_handover_days)           AS med_delivery_to_handover,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY quote_to_handover_days)              AS med_total_days
FROM v_orders
WHERE status = 'Handed over'
GROUP BY 1 ORDER BY med_total_days DESC;

-- Q5. Which branches miss promised delivery dates most often, and by how much?
SELECT branch,
       count(*) FILTER (WHERE delivered_date IS NOT NULL)                         AS delivered,
       round(100.0 * count(*) FILTER (WHERE delivery_ontime = 'Late')
             / nullif(count(*) FILTER (WHERE delivered_date IS NOT NULL), 0), 1)  AS late_pct,
       round(avg(delivery_delay_days) FILTER (WHERE delivery_ontime = 'Late'), 1) AS avg_days_late,
       sum(is_overdue_delivery)                                                   AS overdue_now
FROM v_orders
GROUP BY 1 ORDER BY late_pct DESC;

-- Q6. Receivables ageing today — how much money is stuck, and where?
SELECT branch,
       round(sum(outstanding) FILTER (WHERE ageing_bucket = 'Not due') / 1e5, 1) AS not_due_lakh,
       round(sum(outstanding) FILTER (WHERE ageing_bucket = '1-30')    / 1e5, 1) AS d1_30_lakh,
       round(sum(outstanding) FILTER (WHERE ageing_bucket = '31-60')   / 1e5, 1) AS d31_60_lakh,
       round(sum(outstanding) FILTER (WHERE ageing_bucket = '61-90')   / 1e5, 1) AS d61_90_lakh,
       round(sum(outstanding) FILTER (WHERE ageing_bucket = '90+')     / 1e5, 1) AS d90_plus_lakh,
       round(sum(outstanding) / 1e5, 1)                                          AS total_lakh
FROM v_invoices_ar
GROUP BY 1 ORDER BY d90_plus_lakh DESC NULLS LAST;

-- Q7. Top 10 customers to chase today (largest overdue balance, with oldest overdue days).
SELECT customer_name, segment, branch,
       count(*)                       AS overdue_invoices,
       round(sum(outstanding) / 1e5, 2) AS overdue_lakh,
       max(days_overdue)              AS oldest_days_overdue
FROM v_invoices_ar
WHERE ageing_bucket NOT IN ('Paid', 'Not due')
GROUP BY 1, 2, 3
ORDER BY sum(outstanding) DESC
LIMIT 10;

-- Q8. Which milestone is hardest to collect? Days from invoice to full payment.
SELECT milestone,
       count(*) FILTER (WHERE payment_status = 'Paid')                          AS paid_invoices,
       round(avg(days_to_collect), 1)                                           AS avg_days_to_collect,
       percentile_cont(0.9) WITHIN GROUP (ORDER BY days_to_collect)             AS p90_days,
       round(100.0 * sum(outstanding) / nullif(sum(invoice_amount), 0), 1)      AS pct_still_outstanding
FROM v_invoices_ar
GROUP BY 1 ORDER BY avg_days_to_collect DESC;

-- Q9. Customer segments that pay late: average days paid after due date.
SELECT segment,
       count(*)                                                AS payments,
       round(avg(days_after_due), 1)                           AS avg_days_after_due,
       round(100.0 * count(*) FILTER (WHERE days_after_due > 0) / count(*), 1) AS pct_paid_late
FROM v_payments
WHERE milestone <> 'Advance'
GROUP BY 1 ORDER BY avg_days_after_due DESC;

-- Q10. Rep scorecard: who wins most, and do they just discount more?
SELECT rep_name, branch, quotes, win_rate_pct, avg_discount_pct,
       round(booked_value / 1e7, 2) AS booked_cr,
       round(open_pipeline / 1e7, 2) AS open_pipeline_cr,
       rank() OVER (ORDER BY booked_value DESC) AS booking_rank
FROM v_rep_scorecard
ORDER BY booked_value DESC;

-- Q11. Month-on-month and year-on-year bookings growth.
WITH m AS (
    SELECT month, sum(bookings) AS bookings FROM v_monthly_kpi GROUP BY month
)
SELECT to_char(month, 'YYYY-MM') AS month,
       round(bookings / 1e7, 2)  AS bookings_cr,
       round(100.0 * (bookings / nullif(lag(bookings) OVER (ORDER BY month), 0) - 1), 1)     AS mom_pct,
       round(100.0 * (bookings / nullif(lag(bookings, 12) OVER (ORDER BY month), 0) - 1), 1) AS yoy_pct
FROM m ORDER BY month;

-- Q12. Days Sales Outstanding (DSO), trailing 3 months, as of the latest load.
WITH asof AS (SELECT max(as_of_date) d FROM meta_refresh),
billing AS (
    SELECT sum(invoice_amount) AS billed_90d FROM v_invoices_ar
    WHERE invoice_date > (SELECT d FROM asof) - 90
)
SELECT round((SELECT sum(outstanding) FROM v_invoices_ar) / (billed_90d / 90), 1) AS dso_days
FROM billing;
