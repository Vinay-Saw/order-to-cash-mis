import Link from "next/link";
import ExportLinks from "@/components/ExportLinks";
import Shell, { Flash, Pill, Source } from "@/components/Shell";
import { query } from "@/lib/db";
import { inr, d, STATUS_TONE } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Orders({ searchParams }) {
  const sp = await searchParams;
  const status = sp?.status || "";
  const overdue = sp?.overdue === "1";
  const q = (sp?.q || "").trim();
  const rows = await query(`
    SELECT order_id, order_date, customer_name, branch, product_name, qty, order_value, status, source,
           promised_delivery_date, delivered_date, is_overdue_delivery, billed, collected, outstanding
    FROM v_orders
    WHERE ($1 = '' OR status = $1) AND (NOT $2 OR is_overdue_delivery = 1)
      AND ($3 = '' OR customer_name ILIKE '%' || $3 || '%' OR order_id ILIKE $3 || '%')
    ORDER BY (source <> 'simulator') DESC, order_date DESC, order_id DESC LIMIT 100`, [status, overdue, q]);

  return (
    <Shell>
      <h1>Sales orders</h1>
      <p className="sub">Latest 100 matching orders. Portal orders are listed first.</p>
      <Flash searchParams={sp} />
      <form className="row" style={{ marginBottom: 12 }}>
        <input name="q" defaultValue={q} placeholder="Customer or order ID" />
        <select name="status" defaultValue={status}>
          <option value="">All statuses</option>
          {["Booked", "Delivered", "Handed over", "Cancelled"].map((s) => <option key={s}>{s}</option>)}
        </select>
        <label className="row" style={{ margin: 0, gap: 6 }}><input type="checkbox" name="overdue" value="1" defaultChecked={overdue} /> past promised date</label>
        <button className="ghost" type="submit">Filter</button>
        <span className="spacer" /><ExportLinks entity="orders" searchParams={sp} />
      </form>
      <table>
        <thead><tr><th>Order</th><th>Date</th><th>Customer</th><th>Product</th><th className="num">Value</th><th>Promised</th><th>Status</th><th className="num">Billed</th><th className="num">Outstanding</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.order_id}>
              <td><Link href={`/orders/${r.order_id}`}>{r.order_id}</Link><Source source={r.source} /></td>
              <td>{d(r.order_date)}</td><td>{r.customer_name}<br /><span className="note">{r.branch}</span></td>
              <td>{r.product_name} × {r.qty}</td><td className="num">{inr(r.order_value)}</td>
              <td>{d(r.promised_delivery_date)} {r.is_overdue_delivery === 1 && <Pill tone="red">late</Pill>}</td>
              <td><Pill tone={STATUS_TONE[r.status]}>{r.status}</Pill></td>
              <td className="num">{inr(r.billed)}</td><td className="num">{inr(r.outstanding)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Shell>
  );
}
