import Link from "next/link";
import ExportLinks from "@/components/ExportLinks";
import Shell, { Flash, Source } from "@/components/Shell";
import { query } from "@/lib/db";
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
  const rows = await query(`
    SELECT c.customer_id, c.customer_name, c.segment, b.branch, c.credit_days, c.acquired_on, c.source,
           (SELECT count(*) FROM fact_quote q WHERE q.customer_id = c.customer_id) AS quotes
    FROM dim_customer c JOIN dim_branch b USING (branch_id)
    WHERE ($1 = '' OR c.customer_name ILIKE '%' || $1 || '%' OR c.customer_id ILIKE $1 || '%')
    ORDER BY (c.source <> 'simulator') DESC, c.created_at DESC, c.customer_id DESC
    LIMIT 50`, [q]);

  return (
    <Shell>
      <h1>Customers</h1>
      <p className="sub">Search existing customers, or add a new one.</p>
      <Flash searchParams={sp} />

      {can(user, "customers") && (
        <form action={createCustomer} className="card" style={{ marginBottom: 20 }}>
          <div className="form-grid">
            <div className="field"><label>Customer name</label><input name="customer_name" required minLength={3} placeholder="e.g. Sunrise Heights Developers" /></div>
            <div className="field"><label>Segment</label>
              <select name="segment" required defaultValue="">
                <option value="" disabled>Choose…</option>
                {SEGMENTS.map((s) => <option key={s}>{s}</option>)}
              </select></div>
            <div className="field"><label>Branch</label>
              <select name="branch_id" required defaultValue="">
                <option value="" disabled>Choose…</option>
                {branches.map((b) => <option key={b.branch_id} value={b.branch_id}>{b.branch}</option>)}
              </select></div>
            <div className="field" style={{ justifyContent: "flex-end" }}><button type="submit">Add customer</button></div>
          </div>
          <p className="note" style={{ marginBottom: 0 }}>Credit days are set from the segment (e.g. Government 60, Hospital 45, others 30).</p>
        </form>
      )}

      <form className="row" style={{ marginBottom: 12 }}>
        <input name="q" defaultValue={q} placeholder="Search name or ID" style={{ width: 280 }} />
        <button className="ghost" type="submit">Search</button>
        <span className="spacer" /><ExportLinks entity="customers" searchParams={sp} />
      </form>
      <table>
        <thead><tr><th>ID</th><th>Customer</th><th>Segment</th><th>Branch</th><th className="num">Credit days</th><th className="num">Quotes</th><th>Since</th><th></th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.customer_id}>
              <td>{r.customer_id}</td><td>{r.customer_name}<Source source={r.source} /></td><td>{r.segment}</td><td>{r.branch}</td>
              <td className="num">{r.credit_days}</td><td className="num">{r.quotes}</td><td>{d(r.acquired_on)}</td>
              <td>{can(user, "quotes") && <Link href={`/quotes/new?customer=${r.customer_id}`}>Quote →</Link>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Shell>
  );
}
