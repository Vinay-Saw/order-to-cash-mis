import Link from "next/link";
import ExportLinks from "@/components/ExportLinks";
import Shell, { Flash, Source } from "@/components/Shell";
import { TableWrap, Pager, pageOf, PAGE_SIZE } from "@/components/Table";
import { query, one } from "@/lib/db";
import { fieldProps } from "@/lib/fields";
import { can, getUser } from "@/lib/auth";
import { createCustomer } from "@/app/actions";
import { d } from "@/lib/format";

export const dynamic = "force-dynamic";
const SEGMENTS = ["Residential Builder", "Commercial", "Hospital", "Hotel", "Government", "Industrial", "Individual Owner"];

export default async function Customers({ searchParams }) {
  const sp = await searchParams;
  const user = await getUser();
  const q = (sp?.q || "").trim();
  const branches = await query("SELECT branch_id, branch FROM dim_branch ORDER BY branch");
  const { page, offset } = pageOf(sp);
  const where = `WHERE ($1 = '' OR c.customer_name ILIKE '%' || $1 || '%' OR c.customer_id ILIKE $1 || '%')`;
  const total = (await one(`SELECT count(*) AS n FROM dim_customer c ${where}`, [q])).n;
  const rows = await query(`
    SELECT c.customer_id, c.customer_name, c.segment, b.branch, c.credit_days, c.acquired_on, c.source,
           (SELECT count(*) FROM fact_quote q WHERE q.customer_id = c.customer_id) AS quotes
    FROM dim_customer c JOIN dim_branch b USING (branch_id)
    ${where}
    ORDER BY ${q ? `CASE WHEN lower(c.customer_name) = lower($1) OR upper(c.customer_id) = upper($1) THEN 0
                         WHEN c.customer_name ILIKE $1 || '%' THEN 1
                         WHEN c.customer_id ILIKE $1 || '%' THEN 2 ELSE 3 END, c.customer_name, c.customer_id`
                : `(c.source <> 'simulator') DESC, c.created_at DESC, c.customer_id DESC`}
    LIMIT ${PAGE_SIZE} OFFSET $2`, [q, offset]);

  return (
    <Shell>
      <h1>Customers</h1>
      <p className="sub">Search existing customers, or add a new one.</p>
      <Flash searchParams={sp} />

      {can(user, "customers") && (
        <form action={createCustomer} className="card" style={{ marginBottom: 20 }}>
          <div className="form-grid">
            <div className="field"><label htmlFor="f-customer_name">Customer name</label><input {...fieldProps(sp, "customer_name")} required minLength={3} placeholder="e.g. Sunrise Heights Developers" /></div>
            <div className="field"><label htmlFor="f-segment">Segment</label>
              <select {...fieldProps(sp, "segment")} required defaultValue="">
                <option value="" disabled>Choose…</option>
                {SEGMENTS.map((s) => <option key={s}>{s}</option>)}
              </select></div>
            <div className="field"><label htmlFor="f-branch_id">Branch</label>
              <select {...fieldProps(sp, "branch_id")} required defaultValue="">
                <option value="" disabled>Choose…</option>
                {branches.map((b) => <option key={b.branch_id} value={b.branch_id}>{b.branch}</option>)}
              </select></div>
            <div className="field" style={{ justifyContent: "flex-end" }}><button type="submit">Add customer</button></div>
          </div>
          <p className="note" style={{ marginBottom: 0 }}>Credit days are set from the segment (e.g. Government 60, Hospital 45, others 30).</p>
        </form>
      )}

      <form className="row" style={{ marginBottom: 12 }} role="search" aria-label="Search customers">
        <label className="sr-only" htmlFor="f-q">Search by customer name or ID</label>
        <input id="f-q" name="q" type="search" defaultValue={q} placeholder="Search name or ID" style={{ width: 280, maxWidth: "100%" }} />
        <button className="ghost" type="submit">Search</button>
        {q && <Link href="/customers">Clear search</Link>}
        <span className="spacer" /><ExportLinks entity="customers" searchParams={sp} />
      </form>
      <TableWrap label="Customers">
      <table>
        <thead><tr><th>ID</th><th>Customer</th><th className="opt">Segment</th><th>Branch</th><th className="num opt">Credit days</th><th className="num opt">Quotes</th><th className="opt">Since</th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.customer_id}>
              <td>{r.customer_id}</td><td>{r.customer_name}<Source source={r.source} /></td><td className="opt">{r.segment}</td><td>{r.branch}</td>
              <td className="num opt">{r.credit_days}</td><td className="num opt">{r.quotes}</td><td className="opt">{d(r.acquired_on)}</td>
              <td>{can(user, "quotes") && <Link href={`/quotes/new?customer=${r.customer_id}`} aria-label={`New quote for ${r.customer_name}`}>Quote →</Link>}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={8} className="note">No customers match this search.</td></tr>}
        </tbody>
      </table>
      </TableWrap>
      <Pager path="/customers" searchParams={sp} page={page} total={total} noun="customers" />
    </Shell>
  );
}
