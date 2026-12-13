"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { one, tx, TODAY_SQL } from "@/lib/db";
import { createSession, destroySession, requireArea } from "@/lib/auth";

const GST = 0.18;
const MILESTONES = { Advance: { pct: 0.2, code: "A" }, Supply: { pct: 0.7, code: "S" }, Installation: { pct: 0.1, code: "I" } };
const CREDIT_DAYS = { "Residential Builder": 30, Commercial: 30, Hospital: 45, Hotel: 30, Government: 60, Industrial: 30, "Individual Owner": 15 };
const LOST_REASONS = ["Price", "Competitor brand", "Delivery timeline", "Project on hold", "Specification mismatch"];

class UserError extends Error {
  constructor(message, field) { super(message); this.field = field; }
}
/** Stop with a message the user can act on. `field` names the form field at fault, so the page can mark and focus it. */
const bad = (msg, field) => { throw new UserError(msg, field); };

/** Run an action; on a business-rule error, come back to `back` with the message instead of crashing. */
async function run(back, fn) {
  let target;
  try {
    target = await fn();
  } catch (e) {
    const msg = e instanceof UserError ? e.message
      : e?.message?.includes("read-only in the portal") ? "Simulated records are read-only. Create your own quote to try the full flow."
      : e?.message || "Something went wrong.";
    if (!(e instanceof UserError)) console.error(e);
    const field = e instanceof UserError && e.field ? `&field=${encodeURIComponent(e.field)}` : "";
    redirect(`${back}${back.includes("?") ? "&" : "?"}error=${encodeURIComponent(msg)}${field}`);
  }
  revalidatePath("/", "layout");
  redirect(target);
}

const str = (f, k) => String(f.get(k) ?? "").trim();
const num = (f, k) => Number(str(f, k));

// ---------------------------------------------------------------- auth
export async function login(formData) {
  const email = str(formData, "email");
  const password = str(formData, "password");
  const user = await one("SELECT * FROM check_login($1, $2)", [email, password]);
  if (!user) redirect("/login?error=" + encodeURIComponent("Wrong email or password."));
  await createSession(user);
  redirect("/");
}

export async function logout() {
  await destroySession();
  redirect("/login");
}

// ---------------------------------------------------------------- customers
export async function createCustomer(formData) {
  const user = await requireArea("customers");
  await run("/customers", async () => {
    const name = str(formData, "customer_name");
    const segment = str(formData, "segment");
    const branch = str(formData, "branch_id");
    if (name.length < 3) bad("Customer name must be at least 3 characters.", "customer_name");
    if (!CREDIT_DAYS[segment]) bad("Pick a segment.", "segment");
    const id = await tx(user.email, async (c) => {
      const b = await c.query("SELECT 1 FROM dim_branch WHERE branch_id = $1", [branch]);
      if (!b.rowCount) bad("Pick a branch.", "branch_id");
      const dup = await c.query("SELECT 1 FROM dim_customer WHERE lower(customer_name) = lower($1)", [name]);
      if (dup.rowCount) bad("A customer with this name already exists.", "customer_name");
      const { rows } = await c.query(
        `INSERT INTO dim_customer (customer_id, customer_name, segment, branch_id, credit_days, acquired_on, source, created_by)
         VALUES ('CP' || lpad(nextval('portal_customer_seq')::text, 5, '0'), $1, $2, $3, $4, ${TODAY_SQL}, 'portal', $5)
         RETURNING customer_id`,
        [name, segment, branch, CREDIT_DAYS[segment], user.email]);
      return rows[0].customer_id;
    });
    return `/quotes/new?customer=${id}&ok=${encodeURIComponent("Customer created. Now raise a quote.")}`;
  });
}

// ---------------------------------------------------------------- quotes
export async function createQuote(formData) {
  const user = await requireArea("quotes");
  await run("/quotes/new", async () => {
    const customer = str(formData, "customer_id");
    const rep = str(formData, "rep_id");
    const product = str(formData, "product_id");
    const qty = num(formData, "qty");
    const disc = num(formData, "discount_pct");
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) bad("Quantity must be a whole number from 1 to 20.", "qty");
    if (!(disc >= 0 && disc <= 25)) bad("Discount must be between 0% and 25%.", "discount_pct");
    const id = await tx(user.email, async (c) => {
      const cust = (await c.query("SELECT branch_id FROM dim_customer WHERE customer_id = $1", [customer])).rows[0];
      if (!cust) bad("Pick a customer.", "customer_id");
      const r = (await c.query(
        `SELECT branch_id FROM dim_sales_rep WHERE rep_id = $1 AND joined_on <= ${TODAY_SQL}
           AND (left_on IS NULL OR left_on > ${TODAY_SQL})`, [rep])).rows[0];
      if (!r) bad("Pick an active sales rep.", "rep_id");
      if (r.branch_id !== cust.branch_id) bad("The sales rep must belong to the customer's branch.", "rep_id");
      const { rows } = await c.query(
        `INSERT INTO fact_quote (quote_id, quote_date, customer_id, rep_id, product_id, qty, list_value, discount_pct,
                                 quote_value, valid_till, status, source, created_by)
         SELECT 'QP' || lpad(nextval('portal_quote_seq')::text, 6, '0'), ${TODAY_SQL}, $1, $2, p.product_id, $3::int,
                round(p.base_price * price_factor(${TODAY_SQL}) * $3::int, 2), $4::numeric,
                round(p.base_price * price_factor(${TODAY_SQL}) * $3::int * (1 - $4::numeric / 100.0), 2),
                ${TODAY_SQL} + 90, 'Open', 'portal', $5
         FROM dim_product p WHERE p.product_id = $6
         RETURNING quote_id`,
        [customer, rep, qty, disc, user.email, product]);
      if (!rows.length) bad("Pick a product.", "product_id");
      return rows[0].quote_id;
    });
    return `/quotes/${id}?ok=${encodeURIComponent("Quote created.")}`;
  });
}

export async function winQuote(formData) {
  const user = await requireArea("quotes");
  const id = str(formData, "quote_id");
  await run(`/quotes/${id}`, async () => {
    const orderId = await tx(user.email, async (c) => {
      const q = (await c.query("SELECT * FROM fact_quote WHERE quote_id = $1 FOR UPDATE", [id])).rows[0];
      if (!q) bad("Quote not found.");
      if (q.source === "simulator") bad("Simulated quotes are read-only. Create your own quote to try the flow.");
      if (q.status !== "Open") bad(`This quote is already ${q.status}.`);
      await c.query(`UPDATE fact_quote SET status = 'Won', decision_date = ${TODAY_SQL}, updated_at = now() WHERE quote_id = $1`, [id]);
      const { rows } = await c.query(
        `INSERT INTO fact_sales_order (order_id, quote_id, order_date, customer_id, rep_id, product_id, qty, order_value,
                                       promised_delivery_date, status, source, created_by)
         SELECT 'SOP' || lpad(nextval('portal_order_seq')::text, 6, '0'), q.quote_id, ${TODAY_SQL}, q.customer_id, q.rep_id,
                q.product_id, q.qty, q.quote_value, ${TODAY_SQL} + p.lead_days, 'Booked', 'portal', $2
         FROM fact_quote q JOIN dim_product p USING (product_id) WHERE q.quote_id = $1
         RETURNING order_id`, [id, user.email]);
      return rows[0].order_id;
    });
    return `/orders/${orderId}?ok=${encodeURIComponent("Quote won — sales order booked. Next: raise the 20% advance invoice.")}`;
  });
}

export async function loseQuote(formData) {
  const user = await requireArea("quotes");
  const id = str(formData, "quote_id");
  const reason = str(formData, "lost_reason");
  await run(`/quotes/${id}`, async () => {
    if (!LOST_REASONS.includes(reason)) bad("Pick why the quote was lost.", "lost_reason");
    await tx(user.email, async (c) => {
      const q = (await c.query("SELECT source, status FROM fact_quote WHERE quote_id = $1 FOR UPDATE", [id])).rows[0];
      if (!q) bad("Quote not found.");
      if (q.source === "simulator") bad("Simulated quotes are read-only.");
      if (q.status !== "Open") bad(`This quote is already ${q.status}.`);
      await c.query(`UPDATE fact_quote SET status = 'Lost', decision_date = ${TODAY_SQL}, lost_reason = $2, updated_at = now()
                     WHERE quote_id = $1`, [id, reason]);
    });
    return `/quotes/${id}?ok=${encodeURIComponent("Quote marked as lost.")}`;
  });
}

// ---------------------------------------------------------------- orders
async function lockPortalOrder(c, id) {
  const o = (await c.query("SELECT * FROM fact_sales_order WHERE order_id = $1 FOR UPDATE", [id])).rows[0];
  if (!o) bad("Order not found.");
  if (o.source === "simulator") bad("Simulated orders are read-only.");
  return o;
}

function checkDate(value, { notBefore, label, field = "date" }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) bad(`Enter the ${label}.`, field);
  if (notBefore && value < notBefore) bad(`The ${label} can't be before ${notBefore}.`, field);
}

export async function markDelivered(formData) {
  const user = await requireArea("operations");
  const id = str(formData, "order_id");
  const date = str(formData, "date");
  await run(`/orders/${id}`, async () => {
    await tx(user.email, async (c) => {
      const o = await lockPortalOrder(c, id);
      if (o.status !== "Booked") bad(`Only booked orders can be delivered (this one is ${o.status}).`);
      checkDate(date, { notBefore: o.order_date, label: "delivery date" });
      const future = (await c.query(`SELECT $1::date > ${TODAY_SQL} AS f`, [date])).rows[0].f;
      if (future) bad("The delivery date can't be in the future.", "date");
      await c.query(`UPDATE fact_sales_order SET status = 'Delivered', delivered_date = $2, updated_at = now() WHERE order_id = $1`, [id, date]);
    });
    return `/orders/${id}?ok=${encodeURIComponent("Marked as delivered. The 70% supply invoice can now be raised.")}`;
  });
}

export async function markHandover(formData) {
  const user = await requireArea("operations");
  const id = str(formData, "order_id");
  const date = str(formData, "date");
  await run(`/orders/${id}`, async () => {
    await tx(user.email, async (c) => {
      const o = await lockPortalOrder(c, id);
      if (o.status !== "Delivered") bad("Only delivered orders can be handed over.");
      checkDate(date, { notBefore: o.delivered_date, label: "handover date" });
      const future = (await c.query(`SELECT $1::date > ${TODAY_SQL} AS f`, [date])).rows[0].f;
      if (future) bad("The handover date can't be in the future.", "date");
      await c.query(`UPDATE fact_sales_order SET status = 'Handed over', handover_date = $2, updated_at = now() WHERE order_id = $1`, [id, date]);
    });
    return `/orders/${id}?ok=${encodeURIComponent("Handed over. The final 10% installation invoice can now be raised.")}`;
  });
}

export async function cancelOrder(formData) {
  const user = await requireArea("operations");
  const id = str(formData, "order_id");
  const confirmed = str(formData, "confirm") === "yes";
  await run(`/orders/${id}`, async () => {
    let billed = 0;
    let collected = 0;
    await tx(user.email, async (c) => {
      const o = await lockPortalOrder(c, id);
      if (o.status !== "Booked") bad(`Only booked orders (not yet delivered) can be cancelled. This one is ${o.status}.`);
      const t = (await c.query(
        `SELECT coalesce(sum(i.invoice_amount), 0) AS billed,
                coalesce((SELECT sum(p.amount) FROM fact_payment p JOIN fact_invoice pi USING (invoice_id) WHERE pi.order_id = $1), 0) AS collected
         FROM fact_invoice i WHERE i.order_id = $1`, [id])).rows[0];
      billed = Number(t.billed);
      collected = Number(t.collected);
      // The confirmation step shows what cancelling means for invoices and money received; never cancel without it.
      if (!confirmed) bad("Review what cancelling means for this order, then confirm.");
      await c.query(`UPDATE fact_sales_order SET status = 'Cancelled', cancelled_date = ${TODAY_SQL}, updated_at = now() WHERE order_id = $1`, [id]);
    });
    const msg = billed > 0
      ? `Order cancelled. Invoices already raised stay on the books${collected > 0 ? ", and the money already received is kept" : ""}.`
      : "Order cancelled.";
    return `/orders/${id}?ok=${encodeURIComponent(msg)}`;
  });
}

// ---------------------------------------------------------------- invoices & payments
export async function raiseInvoice(formData) {
  const user = await requireArea("billing");
  const id = str(formData, "order_id");
  const milestone = str(formData, "milestone");
  await run(`/orders/${id}`, async () => {
    const m = MILESTONES[milestone];
    if (!m) bad("Pick a milestone.");
    const invId = await tx(user.email, async (c) => {
      const o = await lockPortalOrder(c, id);
      if (o.status === "Cancelled") bad("Cancelled orders can't be invoiced.");
      if (milestone === "Supply" && !(o.delivered_date && ["Delivered", "Handed over"].includes(o.status)))
        bad("Supply (70%) is billed on delivery. Mark the order delivered first.");
      if (milestone === "Installation" && !(o.handover_date && o.status === "Handed over"))
        bad("Installation (10%) is billed on handover. Mark the order handed over first.");
      const dup = await c.query("SELECT 1 FROM fact_invoice WHERE order_id = $1 AND milestone = $2", [id, milestone]);
      if (dup.rowCount) bad(`The ${milestone} invoice has already been raised for this order.`);
      if (milestone !== "Advance") {
        const adv = await c.query("SELECT 1 FROM fact_invoice WHERE order_id = $1 AND milestone = 'Advance'", [id]);
        if (!adv.rowCount) bad("Raise the 20% advance invoice first.");
      }
      const credit = (await c.query("SELECT credit_days FROM dim_customer WHERE customer_id = $1", [o.customer_id])).rows[0].credit_days;
      const taxable = Math.round(Number(o.order_value) * m.pct * 100) / 100;
      const gst = Math.round(taxable * GST * 100) / 100;
      const invoiceId = `INV${o.order_id.slice(2)}${m.code}`;
      await c.query(
        `INSERT INTO fact_invoice (invoice_id, order_id, customer_id, milestone, invoice_date, due_date,
                                   taxable_amount, gst_amount, invoice_amount, source, created_by)
         VALUES ($1, $2, $3, $4, ${TODAY_SQL}, ${TODAY_SQL} + $5::int, $6::numeric, $7::numeric, $8::numeric, 'portal', $9)`,
        [invoiceId, id, o.customer_id, milestone, milestone === "Advance" ? 7 : credit, taxable, gst, taxable + gst, user.email]);
      return invoiceId;
    });
    return `/invoices/${invId}?ok=${encodeURIComponent(`${milestone} invoice raised.`)}`;
  });
}

export async function recordPayment(formData) {
  const user = await requireArea("billing");
  const id = str(formData, "invoice_id");
  const amount = Math.round(num(formData, "amount") * 100) / 100;
  const date = str(formData, "payment_date");
  const mode = str(formData, "mode");
  await run(`/invoices/${id}`, async () => {
    if (!(amount > 0)) bad("Enter an amount greater than zero.", "amount");
    if (!["NEFT/RTGS", "Cheque", "UPI"].includes(mode)) bad("Pick a payment mode.", "mode");
    await tx(user.email, async (c) => {
      // Serialise payments per invoice without needing UPDATE rights on the invoice row.
      await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [id]);
      const inv = (await c.query("SELECT * FROM fact_invoice WHERE invoice_id = $1", [id])).rows[0];
      if (!inv) bad("Invoice not found.");
      if (inv.source === "simulator") bad("Payments can only be recorded against invoices raised in the portal.");
      checkDate(date, { notBefore: inv.invoice_date, label: "payment date", field: "payment_date" });
      const future = (await c.query(`SELECT $1::date > ${TODAY_SQL} AS f`, [date])).rows[0].f;
      if (future) bad("The payment date can't be in the future.", "payment_date");
      const paid = Number((await c.query("SELECT coalesce(sum(amount),0) AS p FROM fact_payment WHERE invoice_id = $1", [id])).rows[0].p);
      const outstanding = Math.round((Number(inv.invoice_amount) - paid) * 100) / 100;
      if (outstanding <= 0) bad("This invoice is already fully paid.");
      if (amount > outstanding) bad(`That's more than the outstanding balance (₹${outstanding.toLocaleString("en-IN")}).`, "amount");
      // A double-click or a retried request can send the same receipt twice. Under the per-invoice lock above,
      // refuse an identical receipt (same amount, date, mode and person) recorded in the last two minutes.
      const repeat = await c.query(
        `SELECT payment_id FROM fact_payment
         WHERE invoice_id = $1 AND amount = $2::numeric AND payment_date = $3::date AND mode = $4 AND created_by = $5
           AND created_at > now() - interval '2 minutes'`, [id, amount, date, mode, user.email]);
      if (repeat.rowCount) bad(`This receipt was already recorded as ${repeat.rows[0].payment_id} a moment ago, so it wasn't added again. If it really is a second payment of the same amount, wait two minutes and record it again.`);
      await c.query(
        `INSERT INTO fact_payment (payment_id, invoice_id, customer_id, payment_date, amount, mode, source, created_by)
         VALUES ('PAYP' || lpad(nextval('portal_payment_seq')::text, 6, '0'), $1, $2, $3::date, $4::numeric, $5, 'portal', $6)`,
        [id, inv.customer_id, date, amount, mode, user.email]);
    });
    return `/invoices/${id}?ok=${encodeURIComponent("Payment recorded.")}`;
  });
}
