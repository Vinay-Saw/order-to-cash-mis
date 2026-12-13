// Plain-language names for audit-log events, and links from a record ID to its page.
const NOUN = {
  fact_payment: "Payment", fact_invoice: "Invoice", fact_sales_order: "Sales order",
  fact_quote: "Quote", dim_customer: "Customer",
};
const VERB = {
  fact_payment: { INSERT: "recorded" }, fact_invoice: { INSERT: "raised" }, fact_sales_order: { INSERT: "booked" },
};

export function describeChange(table, action) {
  const noun = NOUN[table] || table.replace(/^(fact|dim)_/, "").replace(/_/g, " ");
  const verb = VERB[table]?.[action] || { INSERT: "created", UPDATE: "updated", DELETE: "deleted" }[action] || action.toLowerCase();
  return `${noun} ${verb}`;
}

const PATH = { fact_invoice: "/invoices/", fact_sales_order: "/orders/", fact_quote: "/quotes/" };

/** Link target for a record, or null when the record has no page of its own. */
export function recordHref(table, id) {
  return PATH[table] ? `${PATH[table]}${encodeURIComponent(id)}` : null;
}
