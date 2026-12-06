// Export definitions: same filters as the list pages, no row limit beyond a safety cap.
const INR = "#,##,##0.00";
const n = (key, header, width = 14) => ({ key, header, type: "number", numFmt: INR, width });
const i = (key, header, width = 10) => ({ key, header, type: "number", width });
const dt = (key, header) => ({ key, header, type: "date", numFmt: "dd-mmm-yyyy", width: 13 });
const t = (key, header, width = 18) => ({ key, header, width });

export const EXPORTS = {
  quotes: {
    title: "Quotes",
    columns: [t("quote_id", "Quote ID", 13), dt("quote_date", "Quote date"), t("customer_name", "Customer", 30), t("segment", "Segment"),
      t("branch", "Branch", 12), t("region", "Region", 9), t("rep_name", "Sales rep"), t("product_name", "Product", 28), i("qty", "Qty", 6),
      n("list_value", "List value"), { ...i("discount_pct", "Discount %", 10), numFmt: "0.00" }, n("quote_value", "Quote value"),
      t("status", "Status", 10), dt("decision_date", "Decision date"), t("lost_reason", "Lost reason"), t("source", "Source", 10)],
    sql: `SELECT * FROM v_quotes
          WHERE ($1 = '' OR status = $1) AND (NOT $2 OR source <> 'simulator')
            AND ($3 = '' OR customer_name ILIKE '%' || $3 || '%' OR quote_id ILIKE $3 || '%')
          ORDER BY quote_date DESC, quote_id DESC LIMIT 20000`,
    params: (sp) => [sp.get("status") || "", sp.get("source") === "portal", (sp.get("q") || "").trim()],
  },
  orders: {
    title: "Sales orders",
    columns: [t("order_id", "Order ID", 13), t("quote_id", "Quote ID", 13), dt("order_date", "Order date"), t("customer_name", "Customer", 30),
      t("branch", "Branch", 12), t("rep_name", "Sales rep"), t("product_name", "Product", 28), i("qty", "Qty", 6), n("order_value", "Order value"),
      t("status", "Status", 12), dt("promised_delivery_date", "Promised delivery"), dt("delivered_date", "Delivered"), dt("handover_date", "Handed over"),
      i("delivery_delay_days", "Delay (days)"), t("delivery_ontime", "On time?", 10), n("billed", "Billed"), n("collected", "Collected"),
      n("outstanding", "Outstanding"), t("source", "Source", 10)],
    sql: `SELECT * FROM v_orders
          WHERE ($1 = '' OR status = $1) AND (NOT $2 OR is_overdue_delivery = 1)
            AND ($3 = '' OR customer_name ILIKE '%' || $3 || '%' OR order_id ILIKE $3 || '%')
          ORDER BY order_date DESC, order_id DESC LIMIT 20000`,
    params: (sp) => [sp.get("status") || "", sp.get("overdue") === "1", (sp.get("q") || "").trim()],
  },
  invoices: {
    title: "Invoices",
    columns: [t("invoice_id", "Invoice ID", 14), t("order_id", "Order ID", 13), t("milestone", "Milestone", 12), dt("invoice_date", "Invoice date"),
      dt("due_date", "Due date"), t("customer_name", "Customer", 30), t("segment", "Segment"), t("branch", "Branch", 12),
      n("taxable_amount", "Taxable"), n("gst_amount", "GST 18%"), n("invoice_amount", "Invoice total"), n("paid_amount", "Paid"),
      n("outstanding", "Outstanding"), t("payment_status", "Payment status", 12), t("ageing_bucket", "Ageing", 9), i("days_overdue", "Days overdue"),
      t("source", "Source", 10)],
    sql: `SELECT * FROM v_invoices_ar
          WHERE ($1 = '' OR ageing_bucket = $1) AND ($2 = '' OR customer_name ILIKE '%' || $2 || '%' OR invoice_id ILIKE $2 || '%')
          ORDER BY invoice_date DESC, invoice_id DESC LIMIT 20000`,
    params: (sp) => [sp.get("bucket") || "", (sp.get("q") || "").trim()],
  },
  customers: {
    title: "Customers",
    columns: [t("customer_id", "Customer ID", 12), t("customer_name", "Customer", 32), t("segment", "Segment"), t("branch", "Branch", 12),
      i("credit_days", "Credit days"), dt("acquired_on", "Customer since"), t("source", "Source", 10)],
    sql: `SELECT c.*, b.branch FROM dim_customer c JOIN dim_branch b USING (branch_id)
          WHERE ($1 = '' OR c.customer_name ILIKE '%' || $1 || '%' OR c.customer_id ILIKE $1 || '%')
          ORDER BY c.customer_id LIMIT 20000`,
    params: (sp) => [(sp.get("q") || "").trim()],
  },
};
