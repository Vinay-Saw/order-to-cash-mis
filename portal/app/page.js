import Link from "next/link";
import Shell, { Pill, Kpi, PageHead } from "@/components/Shell";
import { TableWrap } from "@/components/Table";
import { query, one } from "@/lib/db";
import { getUser, can } from "@/lib/auth";
import { describeChange, recordHref } from "@/lib/audit";
import { inr, d, dt, STATUS_TONE } from "@/lib/format";

export const dynamic = "force-dynamic";

/** A real quote → order → invoice chain to browse, preferring records people created in the portal. */
async function exampleChain() {
  return one(`
    SELECT i.invoice_id, i.order_id, so.quote_id
    FROM fact_invoice i JOIN fact_sales_order so USING (order_id)
    ORDER BY (i.source <> 'simulator') DESC, i.created_at DESC LIMIT 1`);
}

/** The "Try the full flow" steps, limited to what this role can actually do. */
function Walkthrough({ user, ex }) {
  const sales = can(user, "quotes"), ops = can(user, "operations"), bill = can(user, "billing");
  const browse = ex && (
    <>Open quote <Link href={`/quotes/${ex.quote_id}`}>{ex.quote_id}</Link>, its sales
      order <Link href={`/orders/${ex.order_id}`}>{ex.order_id}</Link> and
      invoice <Link href={`/invoices/${ex.invoice_id}`}>{ex.invoice_id}</Link> to see each stage.</>
  );

  if (!sales && !ops && !bill) {
    return (
      <div className="card">
        <p style={{ marginTop: 0 }}>You&apos;re logged in as <b>Viewer</b>, which is read-only. Follow one order from start to finish:</p>
        <ol style={{ margin: 0, paddingLeft: 18, lineHeight: 1.9 }}>
          {browse ? <li>{browse}</li> : <li>Browse <Link href="/quotes">quotes</Link>, <Link href="/orders">sales orders</Link> and <Link href="/invoices">invoices</Link>.</li>}
          <li>On the order, see which milestone invoices are raised and what unlocks the next one.</li>
          <li>On the invoice, see the payments received and the balance left.</li>
          <li>Check the <Link href="/audit">audit log</Link>: every change is stamped with who made it.</li>
        </ol>
        <p className="note" style={{ marginBottom: 0 }}>To create quotes, orders or payments yourself, log out and pick the Sales, Accounts or Admin demo login.</p>
      </div>
    );
  }

  return (
    <div className="card">
      <ol style={{ margin: 0, paddingLeft: 18, lineHeight: 1.9 }}>
        {sales ? (
          <>
            <li><Link href="/customers">Add a customer</Link> (or pick an existing one) and <Link href="/quotes/new">raise a quote</Link>. The price comes from the current list price.</li>
            <li>On the quote, mark it <b>Won</b>. A sales order is booked with a promised delivery date.</li>
          </>
        ) : (
          <li>Open a <Link href="/orders?status=Booked">booked sales order</Link>. Quotes are raised by the Sales role.</li>
        )}
        {ops || bill ? (
          <>
            <li>On the order, raise the <b>20% advance</b> invoice, then mark it <b>delivered</b> → raise <b>70% supply</b>, then <b>handed over</b> → raise <b>10% installation</b>.</li>
            <li>On each invoice, <b>record payments</b> (partial payments allowed, overpayment blocked).</li>
          </>
        ) : (
          <li>Deliveries, invoices and payments are handled by the Accounts role. {browse || <>Browse <Link href="/orders">orders</Link> and <Link href="/invoices">invoices</Link> to see them.</>}</li>
        )}
        <li>Check the <Link href="/audit">audit log</Link>: every change is stamped with who made it.</li>
      </ol>
      <p className="note" style={{ marginBottom: 0 }}>Simulated records (about 26,000 rows created by the daily simulator) are read-only here. The database itself enforces this.</p>
    </div>
  );
}

export default async function Overview() {
  const user = await getUser();
  const ex = await exampleChain();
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
      <PageHead title="Overview" sub={`Live from Postgres · simulated business data as of ${d(k.as_of_date)}, plus everything created here`} />

      <div className="tiles">
        <Kpi icon="quoted-value" label="Open Pipeline" value={inr(k.open_pipeline)} sub="quotes awaiting decision" />
        <Kpi icon="orders" label="Bookings This Month" value={inr(k.booked_mtd)} />
        <Kpi icon="outstanding" label="Collections This Month" value={inr(k.collected_mtd)} teal />
        <Kpi icon="invoices" label="Receivables" value={inr(k.total_receivables)} sub={`90+ overdue: ${inr(k.overdue_90_plus)}`} />
        <Link href="/orders?overdue=1" className="tile-link"><Kpi icon="late-delivery" label="Deliveries Past Due" value={k.deliveries_overdue} sub="see the list" /></Link>
      </div>

      <h2>Try the full flow</h2>
      <Walkthrough user={user} ex={ex} />

      <h2>Portal activity</h2>
      <div className="tiles">
        <Kpi icon="quotes" label="Quotes Created Here" value={portal.quotes} />
        <Kpi icon="won-value" label="Orders Booked Here" value={portal.orders} />
        <Kpi icon="invoices" label="Invoices Raised Here" value={portal.invoices} />
        <Kpi icon="outstanding" label="Collected Here" value={inr(portal.collected)} teal />
      </div>

      <h2>Latest changes by people</h2>
      {recent.length === 0 ? <p className="note">Nothing yet. Be the first.</p> : (
        <TableWrap label="Latest changes by people">
        <table>
          <thead><tr><th>When</th><th>Who</th><th>What</th><th>Record</th></tr></thead>
          <tbody>
            {recent.map((r, i) => (
              <tr key={i}>
                <td>{dt(r.changed_at)}</td><td>{r.changed_by}</td>
                <td>{describeChange(r.table_name, r.action)}
                  {r.detail && <> · <Pill tone={STATUS_TONE[r.detail]}>{r.detail}</Pill></>}</td>
                <td>{recordHref(r.table_name, r.record_id) ? <Link href={recordHref(r.table_name, r.record_id)}>{r.record_id}</Link> : r.record_id}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </TableWrap>
      )}
    </Shell>
  );
}
