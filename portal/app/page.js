import Link from "next/link";
import Shell, { Pill } from "@/components/Shell";
import { query, one } from "@/lib/db";
import { inr, d, dt, STATUS_TONE } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Overview() {
  const k = await one("SELECT * FROM v_daily_mis");
  const portal = await one(`
    SELECT (SELECT count(*) FROM fact_quote WHERE source<>'simulator') AS quotes,
           (SELECT count(*) FROM fact_sales_order WHERE source<>'simulator') AS orders,
           (SELECT count(*) FROM fact_invoice WHERE source<>'simulator') AS invoices,
           (SELECT coalesce(sum(amount),0) FROM fact_payment WHERE source<>'simulator') AS collected`);
  const recent = await query(`
    SELECT changed_at, changed_by, table_name, record_id, action,
           coalesce(new_row->>'status', new_row->>'milestone', '') AS detail
    FROM audit_log WHERE changed_by <> 'simulator' ORDER BY audit_id DESC LIMIT 8`);

  return (
    <Shell>
      <h1>Overview</h1>
      <p className="sub">Live from Postgres · simulated business data as of {d(k.as_of_date)}, plus everything created here.</p>

      <div className="tiles">
        <div className="tile"><div className="k">Open pipeline</div><div className="v">{inr(k.open_pipeline)}</div><div className="s">quotes awaiting decision</div></div>
        <div className="tile"><div className="k">Bookings this month</div><div className="v">{inr(k.booked_mtd)}</div></div>
        <div className="tile"><div className="k">Collections this month</div><div className="v">{inr(k.collected_mtd)}</div></div>
        <div className="tile"><div className="k">Receivables</div><div className="v">{inr(k.total_receivables)}</div><div className="s">90+ overdue: {inr(k.overdue_90_plus)}</div></div>
        <div className="tile"><div className="k">Deliveries past due</div><div className="v">{k.deliveries_overdue}</div></div>
      </div>

      <h2>Try the full flow</h2>
      <div className="card">
        <ol style={{ margin: 0, paddingLeft: 18, lineHeight: 1.9 }}>
          <li><Link href="/customers">Add a customer</Link> (or pick an existing one) and <Link href="/quotes/new">raise a quote</Link>. The price comes from the current list price.</li>
          <li>On the quote, mark it <b>Won</b>. A sales order is booked with a promised delivery date.</li>
          <li>On the order, raise the <b>20% advance</b> invoice, then mark it <b>delivered</b> → raise <b>70% supply</b>, then <b>handed over</b> → raise <b>10% installation</b>.</li>
          <li>On each invoice, <b>record payments</b> (partial payments allowed, overpayment blocked).</li>
          <li>Check the <Link href="/audit">audit log</Link>: every change is stamped with who made it.</li>
        </ol>
        <p className="note" style={{ marginBottom: 0 }}>Simulated records (about 26,000 rows created by the daily simulator) are read-only here. The database itself enforces this.</p>
      </div>

      <h2>Portal activity</h2>
      <div className="tiles">
        <div className="tile"><div className="k">Quotes created here</div><div className="v">{portal.quotes}</div></div>
        <div className="tile"><div className="k">Orders booked here</div><div className="v">{portal.orders}</div></div>
        <div className="tile"><div className="k">Invoices raised here</div><div className="v">{portal.invoices}</div></div>
        <div className="tile"><div className="k">Collected here</div><div className="v">{inr(portal.collected)}</div></div>
      </div>

      <h2>Latest changes by people</h2>
      {recent.length === 0 ? <p className="note">Nothing yet. Be the first.</p> : (
        <table>
          <thead><tr><th>When</th><th>Who</th><th>What</th><th>Record</th></tr></thead>
          <tbody>
            {recent.map((r, i) => (
              <tr key={i}>
                <td>{dt(r.changed_at)}</td><td>{r.changed_by}</td>
                <td>{r.action.toLowerCase()} {r.table_name.replace("fact_", "").replace("dim_", "").replace("_", " ")}
                  {r.detail && <> · <Pill tone={STATUS_TONE[r.detail]}>{r.detail}</Pill></>}</td>
                <td>{r.record_id}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Shell>
  );
}
