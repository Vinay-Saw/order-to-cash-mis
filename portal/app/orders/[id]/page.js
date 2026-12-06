import Link from "next/link";
import { notFound } from "next/navigation";
import Shell, { Flash, Pill, Source } from "@/components/Shell";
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
  const has = (m) => invoices.some((i) => i.milestone === m);
  const portal = o.source !== "simulator";
  const ops = portal && can(user, "operations");
  const bill = portal && can(user, "billing");
  const stage = o.status === "Cancelled" ? -1 : o.status === "Booked" ? 1 : o.status === "Delivered" ? 2 : 3;

  return (
    <Shell>
      <div className="row"><h1>Sales order {o.order_id}</h1><Source source={o.source} /><Pill tone={STATUS_TONE[o.status]}>{o.status}</Pill></div>
      <p className="sub"><Link href="/orders">← All orders</Link> · from quote <Link href={`/quotes/${o.quote_id}`}>{o.quote_id}</Link></p>
      <Flash searchParams={sp} />

      {stage > 0 && (
        <div className="steps">
          <span className="done">Booked {d(o.order_date)}</span>
          <span className={stage >= 2 ? "done" : "now"}>Delivered {o.delivered_date ? d(o.delivered_date) : `(promised ${d(o.promised_delivery_date)})`}</span>
          <span className={stage >= 3 ? "done" : stage === 2 ? "now" : ""}>Handed over {o.handover_date ? d(o.handover_date) : ""}</span>
        </div>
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

          {ops && o.status === "Booked" && (
            <form action={markDelivered} className="inline" style={{ marginBottom: 12 }}>
              <input type="hidden" name="order_id" value={o.order_id} />
              <input type="date" name="date" defaultValue={o.today} min={o.order_date} max={o.today} required />
              <button type="submit">Mark delivered</button>
            </form>
          )}
          {ops && o.status === "Delivered" && (
            <form action={markHandover} className="inline" style={{ marginBottom: 12 }}>
              <input type="hidden" name="order_id" value={o.order_id} />
              <input type="date" name="date" defaultValue={o.today} min={o.delivered_date} max={o.today} required />
              <button type="submit">Mark handed over</button>
            </form>
          )}

          {bill && o.status !== "Cancelled" && (
            <div className="row" style={{ marginBottom: 12 }}>
              {[["Advance", "20%", true], ["Supply", "70%", !!o.delivered_date], ["Installation", "10%", !!o.handover_date]].map(([m, pct, ready]) =>
                has(m) ? null : (
                  <form key={m} action={raiseInvoice}>
                    <input type="hidden" name="order_id" value={o.order_id} />
                    <input type="hidden" name="milestone" value={m} />
                    <button type="submit" className={ready ? "" : "ghost"} title={ready ? "" : "Not yet due. The server will explain why."}>Raise {m} invoice ({pct})</button>
                  </form>
                ))}
            </div>
          )}

          {ops && o.status === "Booked" && (
            <form action={cancelOrder}>
              <input type="hidden" name="order_id" value={o.order_id} />
              <button className="danger" type="submit">Cancel order</button>
            </form>
          )}
          <p className="note">Billing rule: 20% advance at booking, 70% on delivery, 10% on handover. GST 18% is added to each invoice.</p>
        </div>
      </div>

      <h2>Milestone invoices</h2>
      {invoices.length === 0 ? <p className="note">No invoices yet.</p> : (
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
      )}
    </Shell>
  );
}
