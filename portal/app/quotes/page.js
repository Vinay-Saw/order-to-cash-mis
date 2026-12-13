import Link from "next/link";
import ExportLinks from "@/components/ExportLinks";
import Shell, { Flash, Pill, Source, Kpi, PageHead } from "@/components/Shell";
import { TableWrap, Pager, pageOf, PAGE_SIZE } from "@/components/Table";
import { query, one } from "@/lib/db";
import { inr, d, STATUS_TONE } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Quotes({ searchParams }) {
  const sp = await searchParams;
  const status = sp?.status || "";
  const mine = sp?.source === "portal";
  const q = (sp?.q || "").trim();
  const { page, offset } = pageOf(sp);
  const where = `WHERE ($1 = '' OR status = $1) AND (NOT $2 OR source <> 'simulator')
      AND ($3 = '' OR customer_name ILIKE '%' || $3 || '%' OR quote_id ILIKE $3 || '%')`;
  const total = (await one(`SELECT count(*) AS n FROM v_quotes ${where}`, [status, mine, q])).n;
  const rows = await query(`
    SELECT quote_id, quote_date, customer_name, branch, rep_name, product_name, qty, discount_pct, quote_value, status, source
    FROM v_quotes ${where}
    ORDER BY (source <> 'simulator') DESC, quote_date DESC, quote_id DESC
    LIMIT ${PAGE_SIZE} OFFSET $4`, [status, mine, q, offset]);
  const k = await one(`SELECT count(*) AS quotes, sum(quote_value) AS quoted, sum(won_value) AS won,
    round(100.0 * sum(is_won) / nullif(sum(is_closed), 0), 1) AS win_rate FROM v_quotes`);

  return (
    <Shell>
      <PageHead title="Quotes" sub="Quotes, conversion and loss drivers · newest first, portal quotes on top" />
      <div className="tiles" style={{ marginBottom: 18 }}>
        <Kpi icon="quotes" label="Quotes" value={Number(k.quotes).toLocaleString("en-IN")} />
        <Kpi icon="quoted-value" label="Quoted Value" value={inr(k.quoted)} />
        <Kpi icon="win-rate" label="Win Rate" value={`${k.win_rate}%`} teal />
        <Kpi icon="won-value" label="Won Value" value={inr(k.won)} />
      </div>
      <Flash searchParams={sp} />
      <form className="row" style={{ marginBottom: 12 }} role="search" aria-label="Filter quotes">
        <label className="sr-only" htmlFor="f-q">Search by customer or quote ID</label>
        <input id="f-q" name="q" type="search" defaultValue={q} placeholder="Customer or quote ID" />
        <label className="sr-only" htmlFor="f-status">Quote status</label>
        <select id="f-status" name="status" defaultValue={status}>
          <option value="">All statuses</option>
          {["Open", "Won", "Lost", "Expired"].map((s) => <option key={s}>{s}</option>)}
        </select>
        <label className="sr-only" htmlFor="f-source">Source</label>
        <select id="f-source" name="source" defaultValue={mine ? "portal" : ""}>
          <option value="">All sources</option><option value="portal">Created in portal</option>
        </select>
        <button className="ghost" type="submit">Filter</button>
        {(q || status || mine) && <Link href="/quotes">Clear filters</Link>}
        <span className="spacer" /><ExportLinks entity="quotes" searchParams={sp} />
      </form>
      <TableWrap label="Quotes">
      <table>
        <thead><tr><th>Quote</th><th className="opt">Date</th><th>Customer</th><th className="opt">Branch / rep</th><th className="opt">Product</th><th className="num opt">Disc.</th><th className="num">Value</th><th>Status</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.quote_id}>
              <td><Link href={`/quotes/${r.quote_id}`}>{r.quote_id}</Link><Source source={r.source} /></td>
              <td className="opt">{d(r.quote_date)}</td><td>{r.customer_name}</td><td className="opt">{r.branch}<br /><span className="note">{r.rep_name}</span></td>
              <td className="opt">{r.product_name} × {r.qty}</td><td className="num opt">{Number(r.discount_pct).toFixed(1)}%</td>
              <td className="num">{inr(r.quote_value)}</td><td><Pill tone={STATUS_TONE[r.status]}>{r.status}</Pill></td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={8} className="note">No quotes match these filters.</td></tr>}
        </tbody>
      </table>
      </TableWrap>
      <Pager path="/quotes" searchParams={sp} page={page} total={total} noun="quotes" />
    </Shell>
  );
}
