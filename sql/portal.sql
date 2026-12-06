-- Phase 2: objects the web portal needs. Run once as the database owner, after schema.sql.
-- Safe to re-run.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Portal users (demo accounts). Passwords are stored as bcrypt hashes via pgcrypto.
CREATE TABLE IF NOT EXISTS app_user (
    email          text PRIMARY KEY,
    full_name      text NOT NULL,
    role           text NOT NULL CHECK (role IN ('admin','sales','accounts','viewer')),
    password_hash  text NOT NULL,
    created_at     timestamptz NOT NULL DEFAULT now()
);

-- Separate ID series for portal records so they can never collide with simulated ones.
CREATE SEQUENCE IF NOT EXISTS portal_customer_seq;
CREATE SEQUENCE IF NOT EXISTS portal_quote_seq;
CREATE SEQUENCE IF NOT EXISTS portal_order_seq;
CREATE SEQUENCE IF NOT EXISTS portal_payment_seq;

-- Promised lead time per product (the simulator keeps the same numbers in code).
ALTER TABLE dim_product ADD COLUMN IF NOT EXISTS lead_days int;
UPDATE dim_product p SET lead_days = v.d
FROM (VALUES ('P01',75),('P02',90),('P03',95),('P04',120),('P05',105),
             ('P06',95),('P07',110),('P08',120),('P09',60)) AS v(id, d)
WHERE p.product_id = v.id AND p.lead_days IS DISTINCT FROM v.d;

-- List prices rise 4% every 1 April (same rule as the simulator).
CREATE OR REPLACE FUNCTION price_factor(d date) RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
    SELECT power(1.04::numeric, greatest(extract(year FROM d)::int - 2025
                                         + CASE WHEN extract(month FROM d) >= 4 THEN 1 ELSE 0 END, 0))
$$;

-- Guard: the portal may only change records it created. Simulated rows stay read-only for it,
-- otherwise the next simulator run would overwrite the portal's change.
CREATE OR REPLACE FUNCTION protect_simulated_rows() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF current_user = 'portal_app' AND OLD.source = 'simulator' THEN
        RAISE EXCEPTION 'Simulated records are read-only in the portal (%).', TG_TABLE_NAME;
    END IF;
    RETURN NEW;
END $$;

CREATE OR REPLACE TRIGGER trg_protect_quote BEFORE UPDATE OR DELETE ON fact_quote
    FOR EACH ROW EXECUTE FUNCTION protect_simulated_rows();
CREATE OR REPLACE TRIGGER trg_protect_order BEFORE UPDATE OR DELETE ON fact_sales_order
    FOR EACH ROW EXECUTE FUNCTION protect_simulated_rows();
CREATE OR REPLACE TRIGGER trg_protect_customer BEFORE UPDATE OR DELETE ON dim_customer
    FOR EACH ROW EXECUTE FUNCTION protect_simulated_rows();

-- Demo accounts (password: Demo@2026). Shown on the login page on purpose: it's a public demo.
INSERT INTO app_user (email, full_name, role, password_hash) VALUES
    ('admin@ascend.demo',    'Demo Admin',      'admin',    crypt('Demo@2026', gen_salt('bf'))),
    ('sales@ascend.demo',    'Demo Sales Exec', 'sales',    crypt('Demo@2026', gen_salt('bf'))),
    ('accounts@ascend.demo', 'Demo Accounts',   'accounts', crypt('Demo@2026', gen_salt('bf'))),
    ('viewer@ascend.demo',   'Demo Viewer',     'viewer',   crypt('Demo@2026', gen_salt('bf')))
ON CONFLICT (email) DO NOTHING;

-- Least-privilege login for the portal (the role itself is created separately with a password).
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'portal_app') THEN
        GRANT USAGE ON SCHEMA public TO portal_app;
        GRANT SELECT ON ALL TABLES IN SCHEMA public TO portal_app;          -- read everything incl. views
        GRANT INSERT ON dim_customer, fact_quote, fact_sales_order, fact_invoice, fact_payment TO portal_app;
        GRANT UPDATE (status, decision_date, lost_reason, updated_at) ON fact_quote TO portal_app;
        GRANT UPDATE (delivered_date, handover_date, cancelled_date, status, updated_at) ON fact_sales_order TO portal_app;
        GRANT USAGE ON portal_customer_seq, portal_quote_seq, portal_order_seq, portal_payment_seq TO portal_app;
        REVOKE ALL ON app_user FROM portal_app;
        GRANT SELECT (email, full_name, role) ON app_user TO portal_app;
        -- password check goes through this function only; the hash column is never readable
        ALTER ROLE portal_app SET statement_timeout = '15s';
    END IF;
END $$;

CREATE OR REPLACE FUNCTION check_login(p_email text, p_password text)
RETURNS TABLE (email text, full_name text, role text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT u.email, u.full_name, u.role FROM app_user u
    WHERE u.email = lower(trim(p_email)) AND u.password_hash = crypt(p_password, u.password_hash)
$$;
REVOKE ALL ON FUNCTION check_login(text, text) FROM PUBLIC;
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'portal_app') THEN
        GRANT EXECUTE ON FUNCTION check_login(text, text) TO portal_app;
    END IF;
END $$;

-- Keep the portal ID counters ahead of any IDs that already exist (safe on re-run).
SELECT setval('portal_customer_seq', greatest(coalesce((SELECT max(substr(customer_id, 3)::int) FROM dim_customer WHERE customer_id ~ '^CP[0-9]+$'), 0), 1),
              (SELECT count(*) > 0 FROM dim_customer WHERE customer_id ~ '^CP[0-9]+$'));
SELECT setval('portal_quote_seq', greatest(coalesce((SELECT max(substr(quote_id, 3)::int) FROM fact_quote WHERE quote_id ~ '^QP[0-9]+$'), 0), 1),
              (SELECT count(*) > 0 FROM fact_quote WHERE quote_id ~ '^QP[0-9]+$'));
SELECT setval('portal_order_seq', greatest(coalesce((SELECT max(substr(order_id, 4)::int) FROM fact_sales_order WHERE order_id ~ '^SOP[0-9]+$'), 0), 1),
              (SELECT count(*) > 0 FROM fact_sales_order WHERE order_id ~ '^SOP[0-9]+$'));
SELECT setval('portal_payment_seq', greatest(coalesce((SELECT max(substr(payment_id, 5)::int) FROM fact_payment WHERE payment_id ~ '^PAYP[0-9]+$'), 0), 1),
              (SELECT count(*) > 0 FROM fact_payment WHERE payment_id ~ '^PAYP[0-9]+$'));
