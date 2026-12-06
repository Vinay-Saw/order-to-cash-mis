import Link from "next/link";
import ExportLinks from "@/components/ExportLinks";
import Shell, { Flash, Pill, Source } from "@/components/Shell";
import { query } from "@/lib/db";
import { inr, d, STATUS_TONE } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Quotes({ searchParams }) {
  const sp = await searchParams;
  const status = sp?.status || "";
  const mine = sp?.source === "portal";
  const q = (sp?.q || "").trim();
  const rows = await query(`
    SELECT quote_id, quote_date, customer_name, branch, rep_name, product_name, qty, discount_pct, quote_value, status, source
    FROM v_quotes
    WHERE ($1 = '' OR status = $1) AND (NOT $2 OR source <> 'simulator')
      AND ($3 = '' OR customer_name ILIKE '%' || $3 || '%' OR quote_id ILIKE $3 || '%')
    ORDER BY (source <> 'simulator') DESC, quote_date DESC, quote_id DESC
    LIMIT 100`, [status, mine, q]);

  return (
    <Shell>
      <div className="row"><h1>Quotes</h1><span className="spacer" /><Link className="btn" href="/quotes/new">+ New quote</Link></div>
      <p className="sub">Latest 100 matching quotes. Portal quotes are listed first.</p>
      <Flash searchParams={sp} />
      <form className="row" style={{ marginBottom: 12 }}>
        <input name="q" defaultValue={q} placeholder="Customer or quote ID" />
        <select name="status" defaultValue={status}>
          <option value="">All statuses</option>
          {["Open", "Won", "Lost", "Expired"].map((s) => <option key={s}>{s}</option>)}
        </select>
        <select name="source" defaultValue={mine ? "portal" : ""}>
          <option value="">All sources</option><option value="portal">Created in portal</option>
        </select>
        <button className="ghost" type="submit">Filter</button>
        <span className="spacer" /><ExportLinks entity="quotes" searchParams={sp} />
      </form>
      <table>
        <thead><tr><th>Quote</th><th>Date</th><th>Customer</th><th>Branch / rep</th><th>Product</th><th className="num">Disc.</th><th className="num">Value</th><th>Status</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.quote_id}>
              <td><Link href={`/quotes/${r.quote_id}`}>{r.quote_id}</Link><Source source={r.source} /></td>
              <td>{d(r.quote_date)}</td><td>{r.customer_name}</td><td>{r.branch}<br /><span className="note">{r.rep_name}</span></td>
              <td>{r.product_name} × {r.qty}</td><td className="num">{Number(r.discount_pct).toFixed(1)}%</td>
              <td className="num">{inr(r.quote_value)}</td><td><Pill tone={STATUS_TONE[r.status]}>{r.status}</Pill></td>
            </tr>
          ))}
        </tbody>
      </table>
    </Shell>
  );
}
