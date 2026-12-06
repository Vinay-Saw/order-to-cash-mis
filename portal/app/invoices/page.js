import Link from "next/link";
import ExportLinks from "@/components/ExportLinks";
import Shell, { Flash, Pill, Source } from "@/components/Shell";
import { query } from "@/lib/db";
import { inr, d, STATUS_TONE } from "@/lib/format";

export const dynamic = "force-dynamic";
const BUCKETS = ["Not due", "1-30", "31-60", "61-90", "90+", "Paid"];

export default async function Invoices({ searchParams }) {
  const sp = await searchParams;
  const bucket = sp?.bucket || "";
  const q = (sp?.q || "").trim();
  const rows = await query(`
    SELECT invoice_id, order_id, milestone, invoice_date, due_date, customer_name, branch,
           invoice_amount, outstanding, payment_status, ageing_bucket, days_overdue, source
    FROM v_invoices_ar
    WHERE ($1 = '' OR ageing_bucket = $1) AND ($2 = '' OR customer_name ILIKE '%' || $2 || '%' OR invoice_id ILIKE $2 || '%')
    ORDER BY (source <> 'simulator') DESC, outstanding DESC, invoice_date DESC LIMIT 100`, [bucket, q]);
  const summary = await query(`
    SELECT ageing_bucket, count(*) AS n, sum(outstanding) AS amt FROM v_invoices_ar
    WHERE ageing_bucket <> 'Paid' GROUP BY 1`);
  const s = Object.fromEntries(summary.map((r) => [r.ageing_bucket, r]));

  return (
    <Shell>
      <h1>Invoices &amp; receipts</h1>
      <p className="sub">Receivables by ageing (as of the last data load). Biggest balances first.</p>
      <Flash searchParams={sp} />
      <div className="tiles" style={{ marginBottom: 16 }}>
        {BUCKETS.slice(0, 5).map((b) => (
          <Link key={b} href={`/invoices?bucket=${encodeURIComponent(b)}`} className="tile" style={{ textDecoration: "none" }}>
            <div className="k">{b === "Not due" ? "Not yet due" : `${b} days overdue`}</div>
            <div className="v">{inr(s[b]?.amt)}</div><div className="s">{s[b]?.n || 0} invoices</div>
          </Link>
        ))}
      </div>
      <form className="row" style={{ marginBottom: 12 }}>
        <input name="q" defaultValue={q} placeholder="Customer or invoice ID" />
        <select name="bucket" defaultValue={bucket}>
          <option value="">All</option>{BUCKETS.map((b) => <option key={b}>{b}</option>)}
        </select>
        <button className="ghost" type="submit">Filter</button>
        <span className="spacer" /><ExportLinks entity="invoices" searchParams={sp} />
      </form>
      <table>
        <thead><tr><th>Invoice</th><th>Customer</th><th>Milestone</th><th>Date</th><th>Due</th><th className="num">Amount</th><th className="num">Outstanding</th><th>Ageing</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.invoice_id}>
              <td><Link href={`/invoices/${r.invoice_id}`}>{r.invoice_id}</Link><Source source={r.source} /></td>
              <td>{r.customer_name}<br /><span className="note">{r.branch}</span></td><td>{r.milestone}</td>
              <td>{d(r.invoice_date)}</td><td>{d(r.due_date)}</td>
              <td className="num">{inr(r.invoice_amount)}</td><td className="num">{inr(r.outstanding)}</td>
              <td><Pill tone={STATUS_TONE[r.ageing_bucket]}>{r.ageing_bucket}</Pill></td>
            </tr>
          ))}
        </tbody>
      </table>
    </Shell>
  );
}
