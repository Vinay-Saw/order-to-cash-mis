import Link from "next/link";
import ExportLinks from "@/components/ExportLinks";
import Shell, { Flash, Pill, Source, Kpi, PageHead } from "@/components/Shell";
import { TableWrap, Pager, pageOf, PAGE_SIZE } from "@/components/Table";
import { query, one } from "@/lib/db";
import { inr, d, STATUS_TONE } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Orders({ searchParams }) {
  const sp = await searchParams;
  const status = sp?.status || "";
  const overdue = sp?.overdue === "1";
  const q = (sp?.q || "").trim();
  const { page, offset } = pageOf(sp);
  const where = `WHERE ($1 = '' OR status = $1) AND (NOT $2 OR is_overdue_delivery = 1)
      AND ($3 = '' OR customer_name ILIKE '%' || $3 || '%' OR order_id ILIKE $3 || '%')`;
  const total = (await one(`SELECT count(*) AS n FROM v_orders ${where}`, [status, overdue, q])).n;
  const rows = await query(`
    SELECT order_id, order_date, customer_name, branch, product_name, qty, order_value, status, source,
           promised_delivery_date, delivered_date, is_overdue_delivery, billed, collected, outstanding
    FROM v_orders ${where}
    ORDER BY (source <> 'simulator') DESC, order_date DESC, order_id DESC LIMIT ${PAGE_SIZE} OFFSET $4`, [status, overdue, q, offset]);
  const k = await one(`SELECT count(*) AS orders, sum(order_value) FILTER (WHERE status <> 'Cancelled') AS value,
    round(100.0 * avg((delivery_ontime = 'Late')::int) FILTER (WHERE delivery_ontime IS NOT NULL), 2) AS late_pct,
    sum(is_overdue_delivery) AS overdue FROM v_orders`);

  return (
    <Shell>
      <PageHead title="Sales Orders" sub="Bookings, late deliveries and lead times · newest first, portal orders on top" />
      <div className="tiles" style={{ marginBottom: 18 }}>
        <Kpi icon="orders" label="Orders" value={Number(k.orders).toLocaleString("en-IN")} />
        <Kpi icon="order-value" label="Order Value" value={inr(k.value)} />
        <Kpi icon="late-delivery" label="Late Delivery" value={`${k.late_pct}%`} teal />
        <Link href="/orders?overdue=1" className="tile-link"><Kpi icon="alert" label="Overdue Deliveries" value={k.overdue} sub="click to list them" /></Link>
      </div>
      <Flash searchParams={sp} />
      <form className="row" style={{ marginBottom: 12 }} role="search" aria-label="Filter sales orders">
        <label className="sr-only" htmlFor="f-q">Search by customer or order ID</label>
        <input id="f-q" name="q" type="search" defaultValue={q} placeholder="Customer or order ID" />
        <label className="sr-only" htmlFor="f-status">Order status</label>
        <select id="f-status" name="status" defaultValue={status}>
          <option value="">All statuses</option>
          {["Booked", "Delivered", "Handed over", "Cancelled"].map((s) => <option key={s}>{s}</option>)}
        </select>
        <label className="row" style={{ margin: 0, gap: 6 }}><input type="checkbox" name="overdue" value="1" defaultChecked={overdue} /> past promised date</label>
        <button className="ghost" type="submit">Filter</button>
        {(q || status || overdue) && <Link href="/orders">Clear filters</Link>}
        <span className="spacer" /><ExportLinks entity="orders" searchParams={sp} />
      </form>
      <TableWrap label="Sales orders">
      <table>
        <thead><tr><th>Order</th><th className="opt">Date</th><th>Customer</th><th className="opt">Product</th><th className="num">Value</th><th className="opt">Promised</th><th>Status</th><th className="num opt">Billed</th><th className="num">Outstanding</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.order_id}>
              <td><Link href={`/orders/${r.order_id}`}>{r.order_id}</Link><Source source={r.source} /></td>
              <td className="opt">{d(r.order_date)}</td><td>{r.customer_name}<br /><span className="note">{r.branch}</span></td>
              <td className="opt">{r.product_name} × {r.qty}</td><td className="num">{inr(r.order_value)}</td>
              <td className="opt">{d(r.promised_delivery_date)} {r.is_overdue_delivery === 1 && <Pill tone="red">late</Pill>}</td>
              <td><Pill tone={STATUS_TONE[r.status]}>{r.status}</Pill>{r.is_overdue_delivery === 1 && <span className="hide-lg"> <Pill tone="red">late</Pill></span>}</td>
              <td className="num opt">{inr(r.billed)}</td><td className="num">{inr(r.outstanding)}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={9} className="note">No orders match these filters.</td></tr>}
        </tbody>
      </table>
      </TableWrap>
      <Pager path="/orders" searchParams={sp} page={page} total={total} noun="orders" />
    </Shell>
  );
}
