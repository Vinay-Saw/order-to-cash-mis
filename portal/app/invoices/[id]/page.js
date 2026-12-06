import Link from "next/link";
import { notFound } from "next/navigation";
import Shell, { Flash, Pill, Source } from "@/components/Shell";
import { one, query } from "@/lib/db";
import { can, getUser } from "@/lib/auth";
import { recordPayment } from "@/app/actions";
import { inrExact, d, dt, STATUS_TONE } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function InvoiceDetail({ params, searchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await getUser();
  const i = await one(`
    SELECT v.*, fi.created_by, fi.created_at, (now() AT TIME ZONE 'Asia/Kolkata')::date::text AS today
    FROM v_invoices_ar v JOIN fact_invoice fi USING (invoice_id) WHERE v.invoice_id = $1`, [id]);
  if (!i) notFound();
  const payments = await query(`
    SELECT payment_id, payment_date, amount, mode, source, created_by FROM fact_payment
    WHERE invoice_id = $1 ORDER BY payment_date, payment_id`, [id]);
  const canPay = i.source !== "simulator" && can(user, "billing") && Number(i.outstanding) > 0;

  return (
    <Shell>
      <div className="row"><h1>Invoice {i.invoice_id}</h1><Source source={i.source} /><Pill tone={STATUS_TONE[i.payment_status]}>{i.payment_status}</Pill></div>
      <p className="sub"><Link href="/invoices">← All invoices</Link> · order <Link href={`/orders/${i.order_id}`}>{i.order_id}</Link></p>
      <Flash searchParams={sp} />
      <div className="grid2">
        <div className="card">
          <dl className="dl">
            <dt>Customer</dt><dd>{i.customer_name} <span className="note">({i.branch})</span></dd>
            <dt>Milestone</dt><dd>{i.milestone}</dd>
            <dt>Invoice date</dt><dd>{d(i.invoice_date)}</dd>
            <dt>Due date</dt><dd>{d(i.due_date)} {i.ageing_bucket !== "Paid" && i.ageing_bucket !== "Not due" && <Pill tone="red">{i.days_overdue} days overdue</Pill>}</dd>
            <dt>Taxable</dt><dd>{inrExact(i.taxable_amount)}</dd>
            <dt>GST 18%</dt><dd>{inrExact(i.gst_amount)}</dd>
            <dt>Invoice total</dt><dd><b>{inrExact(i.invoice_amount)}</b></dd>
            <dt>Paid</dt><dd>{inrExact(i.paid_amount)}</dd>
            <dt>Outstanding</dt><dd><b>{inrExact(i.outstanding)}</b></dd>
            <dt>Raised by</dt><dd>{i.created_by} · {dt(i.created_at)}</dd>
          </dl>
        </div>
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Record a payment</h2>
          {canPay ? (
            <form action={recordPayment} className="form-grid">
              <input type="hidden" name="invoice_id" value={i.invoice_id} />
              <div className="field"><label>Amount (₹)</label><input name="amount" type="number" step="0.01" min="0.01" max={i.outstanding} defaultValue={i.outstanding} required /></div>
              <div className="field"><label>Date received</label><input name="payment_date" type="date" defaultValue={i.today} min={i.invoice_date} max={i.today} required /></div>
              <div className="field"><label>Mode</label><select name="mode" defaultValue="NEFT/RTGS">{["NEFT/RTGS", "Cheque", "UPI"].map((m) => <option key={m}>{m}</option>)}</select></div>
              <div className="field" style={{ justifyContent: "flex-end" }}><button type="submit">Record payment</button></div>
            </form>
          ) : (
            <p className="note">
              {i.source === "simulator" ? "This is a simulated invoice, so it's read-only. The daily simulator records its payments."
                : Number(i.outstanding) <= 0 ? "Fully paid." : "Your role can view invoices but not record payments."}
            </p>
          )}
          <p className="note">Partial payments are allowed. You can't record more than the outstanding balance.</p>
        </div>
      </div>
      <h2>Payments received</h2>
      {payments.length === 0 ? <p className="note">None yet.</p> : (
        <table>
          <thead><tr><th>Payment</th><th>Date</th><th>Mode</th><th className="num">Amount</th><th>Recorded by</th></tr></thead>
          <tbody>{payments.map((p) => (
            <tr key={p.payment_id}><td>{p.payment_id}</td><td>{d(p.payment_date)}</td><td>{p.mode}</td>
              <td className="num">{inrExact(p.amount)}</td><td>{p.created_by}</td></tr>
          ))}</tbody>
        </table>
      )}
    </Shell>
  );
}
