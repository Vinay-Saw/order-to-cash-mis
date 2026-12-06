-- Order-to-Cash MIS — schema
-- Fictional company: Ascend Lifts & Escalators Pvt Ltd (all data is synthetic).
-- Add-only design: the simulator inserts new rows and updates only rows it created itself (source = 'simulator').
-- Rows from the portal or bulk imports (Phase 2) are never touched. Every change after creation lands in audit_log.

CREATE TABLE IF NOT EXISTS dim_branch (
    branch_id   text PRIMARY KEY,
    branch      text NOT NULL,
    region      text NOT NULL,
    state       text NOT NULL,
    source      text NOT NULL DEFAULT 'simulator' CHECK (source IN ('simulator','portal','import')),
    created_by  text NOT NULL DEFAULT 'simulator',
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz
);

CREATE TABLE IF NOT EXISTS dim_sales_rep (
    rep_id      text PRIMARY KEY,
    rep_name    text NOT NULL,
    branch_id   text NOT NULL REFERENCES dim_branch,
    joined_on   date NOT NULL,
    left_on     date,
    source      text NOT NULL DEFAULT 'simulator' CHECK (source IN ('simulator','portal','import')),
    created_by  text NOT NULL DEFAULT 'simulator',
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz
);

CREATE TABLE IF NOT EXISTS dim_customer (
    customer_id   text PRIMARY KEY,
    customer_name text NOT NULL,
    segment       text NOT NULL,
    branch_id     text NOT NULL REFERENCES dim_branch,
    credit_days   int  NOT NULL,
    acquired_on   date NOT NULL,
    source      text NOT NULL DEFAULT 'simulator' CHECK (source IN ('simulator','portal','import')),
    created_by  text NOT NULL DEFAULT 'simulator',
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz
);

CREATE TABLE IF NOT EXISTS dim_product (
    product_id    text PRIMARY KEY,
    product_name  text NOT NULL,
    category      text NOT NULL,
    -- base_price = list price per unit at launch (Dec 2024), ex-GST; revised +4% every April
    base_price    numeric(14,2) NOT NULL,
    source      text NOT NULL DEFAULT 'simulator' CHECK (source IN ('simulator','portal','import')),
    created_by  text NOT NULL DEFAULT 'simulator',
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz
);

CREATE TABLE IF NOT EXISTS fact_quote (
    quote_id      text PRIMARY KEY,
    quote_date    date NOT NULL,
    customer_id   text NOT NULL REFERENCES dim_customer,
    rep_id        text NOT NULL REFERENCES dim_sales_rep,
    product_id    text NOT NULL REFERENCES dim_product,
    qty           int  NOT NULL,
    list_value    numeric(14,2) NOT NULL,
    discount_pct  numeric(5,2)  NOT NULL,
    quote_value   numeric(14,2) NOT NULL,   -- ex-GST
    valid_till    date NOT NULL,
    status        text NOT NULL CHECK (status IN ('Open','Won','Lost','Expired')),
    decision_date date,
    lost_reason   text,
    source      text NOT NULL DEFAULT 'simulator' CHECK (source IN ('simulator','portal','import')),
    created_by  text NOT NULL DEFAULT 'simulator',
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz
);

CREATE TABLE IF NOT EXISTS fact_sales_order (
    order_id               text PRIMARY KEY,
    quote_id               text NOT NULL REFERENCES fact_quote,
    order_date             date NOT NULL,
    customer_id            text NOT NULL REFERENCES dim_customer,
    rep_id                 text NOT NULL REFERENCES dim_sales_rep,
    product_id             text NOT NULL REFERENCES dim_product,
    qty                    int  NOT NULL,
    order_value            numeric(14,2) NOT NULL,  -- ex-GST
    promised_delivery_date date NOT NULL,
    delivered_date         date,
    handover_date          date,
    cancelled_date         date,
    status                 text NOT NULL CHECK (status IN ('Booked','Delivered','Handed over','Cancelled')),
    source      text NOT NULL DEFAULT 'simulator' CHECK (source IN ('simulator','portal','import')),
    created_by  text NOT NULL DEFAULT 'simulator',
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz
);

CREATE TABLE IF NOT EXISTS fact_invoice (
    invoice_id      text PRIMARY KEY,
    order_id        text NOT NULL REFERENCES fact_sales_order,
    customer_id     text NOT NULL REFERENCES dim_customer,
    milestone       text NOT NULL CHECK (milestone IN ('Advance','Supply','Installation')),
    invoice_date    date NOT NULL,
    due_date        date NOT NULL,
    taxable_amount  numeric(14,2) NOT NULL,
    gst_amount      numeric(14,2) NOT NULL,
    invoice_amount  numeric(14,2) NOT NULL,
    source      text NOT NULL DEFAULT 'simulator' CHECK (source IN ('simulator','portal','import')),
    created_by  text NOT NULL DEFAULT 'simulator',
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz
);

CREATE TABLE IF NOT EXISTS fact_payment (
    payment_id    text PRIMARY KEY,
    invoice_id    text NOT NULL REFERENCES fact_invoice,
    customer_id   text NOT NULL REFERENCES dim_customer,
    payment_date  date NOT NULL,
    amount        numeric(14,2) NOT NULL,
    mode          text NOT NULL,
    source      text NOT NULL DEFAULT 'simulator' CHECK (source IN ('simulator','portal','import')),
    created_by  text NOT NULL DEFAULT 'simulator',
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz
);

CREATE TABLE IF NOT EXISTS meta_refresh (
    refreshed_at  timestamptz NOT NULL,
    as_of_date    date NOT NULL,
    quotes        int NOT NULL,
    orders        int NOT NULL,
    invoices      int NOT NULL,
    payments      int NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_quote_date    ON fact_quote (quote_date);
CREATE INDEX IF NOT EXISTS ix_order_date    ON fact_sales_order (order_date);
CREATE INDEX IF NOT EXISTS ix_invoice_date  ON fact_invoice (invoice_date);
CREATE INDEX IF NOT EXISTS ix_payment_inv   ON fact_payment (invoice_id);

-- Audit log ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_log (
    audit_id    bigserial PRIMARY KEY,
    table_name  text NOT NULL,
    record_id   text NOT NULL,
    action      text NOT NULL,
    changed_by  text NOT NULL,
    changed_at  timestamptz NOT NULL DEFAULT now(),
    old_row     jsonb,
    new_row     jsonb
);

-- Who made a change: the app sets  SET LOCAL app.actor = '<login>'  in each transaction.
-- The simulator's own inserts are not logged (they are already described by source/created_at);
-- its status updates are, and so is everything done through the portal.
-- SECURITY DEFINER: app logins (e.g. portal_app) can write audit rows only through this trigger,
-- never directly, so the audit trail can't be forged.
CREATE OR REPLACE FUNCTION audit_row() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public AS $$
DECLARE
    actor text := coalesce(nullif(current_setting('app.actor', true), ''), current_user);
    rec   jsonb := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
BEGIN
    IF TG_OP = 'INSERT' AND actor = 'simulator' THEN
        RETURN NULL;
    END IF;
    INSERT INTO audit_log (table_name, record_id, action, changed_by, old_row, new_row)
    VALUES (TG_TABLE_NAME, rec ->> TG_ARGV[0], TG_OP, actor,
            CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
            CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END);
    RETURN NULL;
END $$;

CREATE OR REPLACE TRIGGER trg_audit_customer AFTER INSERT OR UPDATE OR DELETE ON dim_customer     FOR EACH ROW EXECUTE FUNCTION audit_row('customer_id');
CREATE OR REPLACE TRIGGER trg_audit_quote    AFTER INSERT OR UPDATE OR DELETE ON fact_quote       FOR EACH ROW EXECUTE FUNCTION audit_row('quote_id');
CREATE OR REPLACE TRIGGER trg_audit_order    AFTER INSERT OR UPDATE OR DELETE ON fact_sales_order FOR EACH ROW EXECUTE FUNCTION audit_row('order_id');
CREATE OR REPLACE TRIGGER trg_audit_invoice  AFTER INSERT OR UPDATE OR DELETE ON fact_invoice     FOR EACH ROW EXECUTE FUNCTION audit_row('invoice_id');
CREATE OR REPLACE TRIGGER trg_audit_payment  AFTER INSERT OR UPDATE OR DELETE ON fact_payment     FOR EACH ROW EXECUTE FUNCTION audit_row('payment_id');
