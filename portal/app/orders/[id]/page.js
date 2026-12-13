import Link from "next/link";
import { notFound } from "next/navigation";
import Shell, { Flash, Pill, Source } from "@/components/Shell";
import { TableWrap } from "@/components/Table";
import { fieldProps } from "@/lib/fields";
import { one, query } from "@/lib/db";
import { can, getUser } from "@/lib/auth";
import { markDelivered, markHandover, cancelOrder, raiseInvoice } from "@/app/actions";
import { inr, inrExact, d, dt, STATUS_TONE } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function OrderDetail({ params, searchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await getUser();
  const o = await one(`
    SELECT v.*, so.created_by, so.created_at, c.credit_days,
           (now() AT TIME ZONE 'Asia/Kolkata')::date::text AS today
    FROM v_orders v JOIN fact_sales_order so USING (order_id) JOIN dim_customer c ON c.customer_id = so.customer_id
    WHERE v.order_id = $1`, [id]);
  if (!o) notFound();
  const invoices = await query(`
    SELECT invoice_id, milestone, invoice_date, due_date, invoice_amount, paid_amount, outstanding, payment_status, ageing_bucket
    FROM v_invoices_ar WHERE order_id = $1
    ORDER BY array_position(ARRAY['Advance','Supply','Installation'], milestone)`, [id]);
  const portal = o.source !== "simulator";
  const ops = portal && can(user, "operations");
  const bill = portal && can(user, "billing");
  const stage = o.status === "Cancelled" ? -1 : o.status === "Booked" ? 1 : o.status === "Delivered" ? 2 : 3;
  const advance = invoices.find((i) => i.milestone === "Advance");
  const billedTotal = invoices.reduce((t, i) => t + Number(i.invoice_amount), 0);
  const paidTotal = invoices.reduce((t, i) => t + Number(i.paid_amount), 0);
  const unpaidTotal = invoices.reduce((t, i) => t + Number(i.outstanding), 0);
  const confirmingCancel = sp?.confirm === "cancel" && ops && o.status === "Booked";

  // Each milestone's state comes from the order, the same rules the server enforces in raiseInvoice().
  const milestones = [
    { m: "Advance", pct: "20%", when: "at booking" },
    { m: "Supply", pct: "70%", when: "on delivery" },
    { m: "Installation", pct: "10%", when: "on handover" },
  ].map((x) => {
    const inv = invoices.find((i) => i.milestone === x.m);
    let why = null;
    if (inv) return { ...x, inv };
    if (o.status === "Cancelled") why = "The order is cancelled, so no more invoices can be raised.";
    else if (x.m !== "Advance" && !advance) why = "Raise the 20% advance invoice first.";
    else if (x.m === "Supply" && !o.delivered_date) why = "Unlocks when the order is marked delivered.";
    else if (x.m === "Installation" && !o.handover_date) why = o.delivered_date ? "Unlocks when the order is marked handed over." : "Unlocks after delivery and handover.";
    return { ...x, why };
  });

  return (
    <Shell>
      <div className="row"><h1>Sales order {o.order_id}</h1><Source source={o.source} /><Pill tone={STATUS_TONE[o.status]}>{o.status}</Pill></div>
      <p className="sub"><Link href="/orders">← All orders</Link> · from quote <Link href={`/quotes/${o.quote_id}`}>{o.quote_id}</Link></p>
      <Flash searchParams={sp} />

      {stage > 0 && (
        <ol className="steps" aria-label="Order progress">
          <li className="done">Booked · {d(o.order_date)}</li>
          <li className={stage >= 2 ? "done" : "now"} aria-current={stage === 1 ? "step" : undefined}>
            {o.delivered_date ? `Delivered · ${d(o.delivered_date)}` : `Awaiting delivery · promised ${d(o.promised_delivery_date)}`}
          </li>
          <li className={stage >= 3 ? "done" : stage === 2 ? "now" : ""} aria-current={stage === 2 ? "step" : undefined}>
            {o.handover_date ? `Handed over · ${d(o.handover_date)}` : stage === 2 ? "Awaiting handover" : "Handover after delivery"}
          </li>
        </ol>
      )}

      <div className="grid2" style={{ marginTop: 12 }}>
        <div className="card">
          <dl className="dl">
            <dt>Customer</dt><dd>{o.customer_name} <span className="note">({o.segment}, {o.credit_days} days credit)</span></dd>
            <dt>Branch / rep</dt><dd>{o.branch} · {o.rep_name}</dd>
            <dt>Product</dt><dd>{o.product_name} × {o.qty}</dd>
            <dt>Order value</dt><dd><b>{inrExact(o.order_value)}</b> <span className="note">ex-GST</span></dd>
            <dt>Promised delivery</dt><dd>{d(o.promised_delivery_date)} {o.is_overdue_delivery === 1 && <Pill tone="red">past due</Pill>}</dd>
            {o.delivery_delay_days != null && <><dt>Delivery vs promise</dt><dd>{o.delivery_delay_days > 0 ? `${o.delivery_delay_days} days late` : "on time"}</dd></>}
            <dt>Billed / collected</dt><dd>{inr(o.billed)} / {inr(o.collected)}</dd>
            <dt>Created by</dt><dd>{o.created_by} · {dt(o.created_at)}</dd>
          </dl>
        </div>

        <div className="card">
          <h2 style={{ marginTop: 0 }}>Actions</h2>
          {!portal && <p className="note">This is a simulated order, so it's read-only. The daily simulator moves it forward.</p>}
          {portal && !ops && !bill && <p className="note">Your role can view orders but not change them.</p>}

          {ops && o.status === "Booked" && !confirmingCancel && (
            <form action={markDelivered} className="inline" style={{ marginBottom: 12 }}>
              <input type="hidden" name="order_id" value={o.order_id} />
              <label htmlFor="f-date" style={{ margin: 0 }}>Delivery date</label>
              <input {...fieldProps(sp, "date")} type="date" defaultValue={o.today} min={o.order_date} max={o.today} required />
              <button type="submit">Mark delivered</button>
            </form>
          )}
          {ops && o.status === "Delivered" && (
            <form action={markHandover} className="inline" style={{ marginBottom: 12 }}>
              <input type="hidden" name="order_id" value={o.order_id} />
              <label htmlFor="f-date" style={{ margin: 0 }}>Handover date</label>
              <input {...fieldProps(sp, "date")} type="date" defaultValue={o.today} min={o.delivered_date} max={o.today} required />
              <button type="submit">Mark handed over</button>
            </form>
          )}

          {portal && !confirmingCancel && (
            <>
              <h3 style={{ margin: "4px 0 8px", fontSize: 15 }}>Milestone invoices</h3>
              <ul className="milestones">
                {milestones.map(({ m, pct, when, inv, why }) => (
                  <li key={m}>
                    <b>{m} ({pct}, {when})</b>
                    {inv ? (
                      <span>Raised: <Link href={`/invoices/${inv.invoice_id}`}>{inv.invoice_id}</Link> <Pill tone={STATUS_TONE[inv.payment_status]}>{inv.payment_status}</Pill></span>
                    ) : why ? (
                      <span className="why">Not available yet. {why}</span>
                    ) : bill ? (
                      <form action={raiseInvoice}>
                        <input type="hidden" name="order_id" value={o.order_id} />
                        <input type="hidden" name="milestone" value={m} />
                        <button type="submit">Raise {m} invoice</button>
                      </form>
                    ) : (
                      <span className="why">Ready to invoice. Your role can't raise invoices.</span>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}

          {ops && o.status === "Booked" && !confirmingCancel && (
            <Link className="btn ghost" style={{ color: "var(--red)", borderColor: "#e7b3ae" }} href={`/orders/${o.order_id}?confirm=cancel`}>Cancel order…</Link>
          )}
          {confirmingCancel && (
            <div className="confirm" role="region" aria-labelledby="cancel-title">
              <h3 id="cancel-title">Cancel sales order {o.order_id}?</h3>
              {invoices.length === 0 ? (
                <ul><li>No invoices have been raised, so nothing has been billed or received.</li>
                  <li>The order can&apos;t be delivered or invoiced after it is cancelled. This can&apos;t be undone in the portal.</li></ul>
              ) : (
                <ul>
                  <li>{invoices.length === 1 ? "1 invoice has" : `${invoices.length} invoices have`} been raised for {inrExact(billedTotal)} (incl. GST). They stay on the books and keep their balances.</li>
                  <li>{paidTotal > 0 ? `${inrExact(paidTotal)} has been received and is kept, not refunded.` : "Nothing has been received yet."}</li>
                  {unpaidTotal > 0 && <li>{inrExact(unpaidTotal)} is still outstanding on those invoices and stays in receivables.</li>}
                  <li>No further invoices can be raised, and the order can&apos;t be delivered. This can&apos;t be undone in the portal.</li>
                </ul>
              )}
              <div className="row">
                <form action={cancelOrder}>
                  <input type="hidden" name="order_id" value={o.order_id} />
                  <input type="hidden" name="confirm" value="yes" />
                  <button className="danger" type="submit">Yes, cancel this order</button>
                </form>
                <Link className="btn ghost" href={`/orders/${o.order_id}`}>Keep the order</Link>
              </div>
            </div>
          )}
          <p className="note">Billing rule: 20% advance at booking, 70% on delivery, 10% on handover. GST 18% is added to each invoice.</p>
        </div>
      </div>

      <h2>Milestone invoices</h2>
      {invoices.length === 0 ? <p className="note">No invoices yet.</p> : (
        <TableWrap label="Milestone invoices for this order">
        <table>
          <thead><tr><th>Invoice</th><th>Milestone</th><th>Date</th><th>Due</th><th className="num">Amount (incl. GST)</th><th className="num">Paid</th><th className="num">Outstanding</th><th>Status</th></tr></thead>
          <tbody>
            {invoices.map((i) => (
              <tr key={i.invoice_id}>
                <td><Link href={`/invoices/${i.invoice_id}`}>{i.invoice_id}</Link></td><td>{i.milestone}</td>
                <td>{d(i.invoice_date)}</td><td>{d(i.due_date)}</td>
                <td className="num">{inrExact(i.invoice_amount)}</td><td className="num">{inrExact(i.paid_amount)}</td><td className="num">{inrExact(i.outstanding)}</td>
                <td><Pill tone={STATUS_TONE[i.payment_status]}>{i.payment_status}</Pill></td>
              </tr>
            ))}
          </tbody>
        </table>
        </TableWrap>
      )}
    </Shell>
  );
}
