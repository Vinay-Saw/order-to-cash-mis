-- Read-only login for Looker Studio, Power BI and (Phase 3) the AI agent.
-- 1. Create the role in the Neon console (Roles -> New role -> "bi_reader"); Neon generates the password.
-- 2. Run this script once as the database owner.

GRANT USAGE ON SCHEMA public TO bi_reader;

-- Reporting views only: dashboards and the AI agent never see raw tables or the audit log.
GRANT SELECT ON v_quotes, v_orders, v_invoices_ar, v_payments, v_monthly_kpi, v_rep_scorecard, v_daily_mis
    TO bi_reader;
GRANT SELECT ON dim_branch, dim_sales_rep, dim_customer, dim_product, meta_refresh TO bi_reader;

-- Guard rails for ad-hoc / AI-generated queries.
ALTER ROLE bi_reader SET default_transaction_read_only = on;
ALTER ROLE bi_reader SET statement_timeout = '20s';
