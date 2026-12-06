import Shell, { Flash } from "@/components/Shell";
import { query } from "@/lib/db";
import { createQuote } from "@/app/actions";
import { inr } from "@/lib/format";
import { TODAY_SQL } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function NewQuote({ searchParams }) {
  const sp = await searchParams;
  const customers = await query(`
    SELECT c.customer_id, c.customer_name, c.branch_id, b.branch FROM dim_customer c JOIN dim_branch b USING (branch_id)
    ORDER BY (c.source <> 'simulator') DESC, c.created_at DESC LIMIT 300`);
  const selected = sp?.customer ? customers.find((c) => c.customer_id === sp.customer) : null;
  const reps = await query(`
    SELECT r.rep_id, r.rep_name, r.branch_id, b.branch FROM dim_sales_rep r JOIN dim_branch b USING (branch_id)
    WHERE r.joined_on <= ${TODAY_SQL} AND (r.left_on IS NULL OR r.left_on > ${TODAY_SQL})
    ORDER BY b.branch, r.rep_name`);
  const products = await query(`
    SELECT product_id, product_name, round(base_price * price_factor(${TODAY_SQL})) AS price, lead_days
    FROM dim_product ORDER BY product_id`);
  const repOptions = selected ? reps.filter((r) => r.branch_id === selected.branch_id) : reps;

  return (
    <Shell>
      <h1>New quote</h1>
      <p className="sub">The list price comes from the current price list (it goes up 4% every 1 April). The sales rep must belong to the customer&apos;s branch.</p>
      <Flash searchParams={sp} />
      <form action={createQuote} className="card">
        <div className="form-grid">
          <div className="field"><label>Customer</label>
            <select name="customer_id" required defaultValue={selected?.customer_id || ""}>
              <option value="" disabled>Choose…</option>
              {customers.map((c) => <option key={c.customer_id} value={c.customer_id}>{c.customer_name} · {c.branch} ({c.customer_id})</option>)}
            </select></div>
          <div className="field"><label>Sales rep{selected ? ` (${selected.branch})` : ""}</label>
            <select name="rep_id" required defaultValue="">
              <option value="" disabled>Choose…</option>
              {repOptions.map((r) => <option key={r.rep_id} value={r.rep_id}>{r.rep_name} · {r.branch}</option>)}
            </select></div>
          <div className="field"><label>Product</label>
            <select name="product_id" required defaultValue="">
              <option value="" disabled>Choose…</option>
              {products.map((p) => <option key={p.product_id} value={p.product_id}>{p.product_name} — {inr(p.price)}/unit · {p.lead_days} days lead</option>)}
            </select></div>
          <div className="field"><label>Quantity (units)</label><input name="qty" type="number" min="1" max="20" step="1" defaultValue="1" required /></div>
          <div className="field"><label>Discount %</label><input name="discount_pct" type="number" min="0" max="25" step="0.5" defaultValue="8" required /></div>
          <div className="field" style={{ justifyContent: "flex-end" }}><button type="submit">Create quote</button></div>
        </div>
        <p className="note" style={{ marginBottom: 0 }}>Tip: pick the customer first and reload (or open this page from the Customers list) to see only that branch&apos;s reps. The server checks the branch anyway.</p>
      </form>
    </Shell>
  );
}
