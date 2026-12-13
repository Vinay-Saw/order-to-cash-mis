import Link from "next/link";
import ExportLinks from "@/components/ExportLinks";
import Shell, { Flash, Pill, Source, Kpi, PageHead } from "@/components/Shell";
import { TableWrap, Pager, pageOf, PAGE_SIZE } from "@/components/Table";
import { query, one } from "@/lib/db";
import { inr, d, STATUS_TONE } from "@/lib/format";

export const dynamic = "force-dynamic";
const BUCKETS = ["Not due", "1-30", "31-60", "61-90", "90+", "Paid"];

export default async function Invoices({ searchParams }) {
  const sp = await searchParams;
  const bucket = sp?.bucket || "";
  const q = (sp?.q || "").trim();
  const { page, offset } = pageOf(sp);
  const where = `WHERE ($1 = '' OR ageing_bucket = $1) AND ($2 = '' OR customer_name ILIKE '%' || $2 || '%' OR invoice_id ILIKE $2 || '%')`;
  const total = (await one(`SELECT count(*) AS n FROM v_invoices_ar ${where}`, [bucket, q])).n;
  const rows = await query(`
    SELECT invoice_id, order_id, milestone, invoice_date, due_date, customer_name, branch,
           invoice_amount, outstanding, payment_status, ageing_bucket, days_overdue, source
    FROM v_invoices_ar ${where}
    ORDER BY (source <> 'simulator') DESC, outstanding DESC, invoice_date DESC, invoice_id LIMIT ${PAGE_SIZE} OFFSET $3`, [bucket, q, offset]);
  const summary = await query(`
    SELECT ageing_bucket, count(*) AS n, sum(outstanding) AS amt FROM v_invoices_ar
    WHERE ageing_bucket <> 'Paid' GROUP BY 1`);
  const s = Object.fromEntries(summary.map((r) => [r.ageing_bucket, r]));
  const k = await one(`SELECT sum(outstanding) AS outstanding, sum(outstanding) FILTER (WHERE ageing_bucket = '90+') AS over90,
    round(avg(days_to_collect)) AS days, count(*) AS invoices FROM v_invoices_ar`);

  return (
    <Shell>
      <PageHead title="Invoices & Receipts" sub="Outstanding balances, ageing and collection priorities · biggest balances first" />
      <Flash searchParams={sp} />
      <div className="tiles" style={{ marginBottom: 14 }}>
        <Kpi icon="outstanding" label="Outstanding" value={inr(k.outstanding)} />
        <Kpi icon="alert" label="Overdue 90+" value={inr(k.over90)} />
        <Kpi icon="days" label="Avg Days to Collect" value={k.days} teal />
        <Kpi icon="invoices" label="Invoices" value={Number(k.invoices).toLocaleString("en-IN")} />
      </div>
      <div className="row" style={{ marginBottom: 14, gap: 8 }}>
        <span className="note" style={{ fontWeight: 600 }}>Ageing:</span>
        {BUCKETS.slice(0, 5).map((b) => (
          <Link key={b} href={`/invoices?bucket=${encodeURIComponent(b)}`} className={`btn ${bucket === b ? "" : "ghost"}`} aria-current={bucket === b ? "true" : undefined} style={{ padding: "5px 12px", fontSize: 13 }}>
            {b === "Not due" ? "Not due" : `${b} days`} · {inr(s[b]?.amt)} ({s[b]?.n || 0})
          </Link>
        ))}
      </div>
      <form className="row" style={{ marginBottom: 12 }} role="search" aria-label="Filter invoices">
        <label className="sr-only" htmlFor="f-q">Search by customer or invoice ID</label>
        <input id="f-q" name="q" type="search" defaultValue={q} placeholder="Customer or invoice ID" />
        <label className="sr-only" htmlFor="f-bucket">Ageing bucket</label>
        <select id="f-bucket" name="bucket" defaultValue={bucket}>
          <option value="">All</option>{BUCKETS.map((b) => <option key={b}>{b}</option>)}
        </select>
        <button className="ghost" type="submit">Filter</button>
        {(q || bucket) && <Link href="/invoices">Clear filters</Link>}
        <span className="spacer" /><ExportLinks entity="invoices" searchParams={sp} />
      </form>
      <TableWrap label="Invoices">
      <table>
        <thead><tr><th>Invoice</th><th>Customer</th><th className="opt">Milestone</th><th className="opt">Date</th><th className="opt">Due</th><th className="num opt">Amount</th><th className="num">Outstanding</th><th>Ageing</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.invoice_id}>
              <td><Link href={`/invoices/${r.invoice_id}`}>{r.invoice_id}</Link><Source source={r.source} /></td>
              <td>{r.customer_name}<br /><span className="note">{r.branch}</span></td><td className="opt">{r.milestone}</td>
              <td className="opt">{d(r.invoice_date)}</td><td className="opt">{d(r.due_date)}</td>
              <td className="num opt">{inr(r.invoice_amount)}</td><td className="num">{inr(r.outstanding)}</td>
              <td><Pill tone={STATUS_TONE[r.ageing_bucket]}>{r.ageing_bucket}</Pill></td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={8} className="note">No invoices match these filters.</td></tr>}
        </tbody>
      </table>
      </TableWrap>
      <Pager path="/invoices" searchParams={sp} page={page} total={total} noun="invoices" />
    </Shell>
  );
}
