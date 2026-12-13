import Shell, { Flash } from "@/components/Shell";
import { query, TODAY_SQL } from "@/lib/db";
import QuoteForm from "./QuoteForm";

export const dynamic = "force-dynamic";

export default async function NewQuote({ searchParams }) {
  const sp = await searchParams;
  // Every customer, for the searchable picker (id, name and branch only: small even for a few thousand rows).
  const customers = await query(`
    SELECT c.customer_id, c.customer_name, c.branch_id, b.branch FROM dim_customer c JOIN dim_branch b USING (branch_id)
    ORDER BY (c.source <> 'simulator') DESC, c.created_at DESC LIMIT 5000`);
  const reps = await query(`
    SELECT r.rep_id, r.rep_name, r.branch_id FROM dim_sales_rep r
    WHERE r.joined_on <= ${TODAY_SQL} AND (r.left_on IS NULL OR r.left_on > ${TODAY_SQL})
    ORDER BY r.rep_name`);
  // Unit price at full precision, so the preview matches what createQuote() stores.
  const products = await query(`
    SELECT product_id, product_name, (base_price * price_factor(${TODAY_SQL}))::text AS unit_price, lead_days
    FROM dim_product ORDER BY product_id`);

  return (
    <Shell>
      <h1>New quote</h1>
      <p className="sub">The list price comes from the current price list (it goes up 4% every 1 April). The sales rep must belong to the customer&apos;s branch.</p>
      <Flash searchParams={sp} />
      <QuoteForm customers={customers} reps={reps} products={products} initialCustomerId={sp?.customer || ""}
        errorField={sp?.error ? sp?.field : undefined} />
    </Shell>
  );
}
