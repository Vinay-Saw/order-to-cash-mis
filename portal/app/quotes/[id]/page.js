import Link from "next/link";
import { notFound } from "next/navigation";
import Shell, { Flash, Pill, Source } from "@/components/Shell";
import { one } from "@/lib/db";
import { can, getUser } from "@/lib/auth";
import { winQuote, loseQuote } from "@/app/actions";
import { inr, inrExact, d, dt, STATUS_TONE } from "@/lib/format";
import { fieldProps } from "@/lib/fields";

export const dynamic = "force-dynamic";

export default async function QuoteDetail({ params, searchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await getUser();
  const q = await one(`
    SELECT v.*, fq.created_by, fq.created_at, fq.valid_till, o.order_id
    FROM v_quotes v JOIN fact_quote fq USING (quote_id)
    LEFT JOIN fact_sales_order o ON o.quote_id = v.quote_id
    WHERE v.quote_id = $1`, [id]);
  if (!q) notFound();
  const editable = q.source !== "simulator" && q.status === "Open" && can(user, "quotes");

  return (
    <Shell>
      <div className="row"><h1>Quote {q.quote_id}</h1><Source source={q.source} /><Pill tone={STATUS_TONE[q.status]}>{q.status}</Pill></div>
      <p className="sub"><Link href="/quotes">← All quotes</Link></p>
      <Flash searchParams={sp} />
      <div className="grid2">
        <div className="card">
          <dl className="dl">
            <dt>Customer</dt><dd>{q.customer_name} <span className="note">({q.segment})</span></dd>
            <dt>Branch / rep</dt><dd>{q.branch} · {q.rep_name}</dd>
            <dt>Product</dt><dd>{q.product_name} × {q.qty} <span className="note">({q.category})</span></dd>
            <dt>List value</dt><dd>{inrExact(q.list_value)}</dd>
            <dt>Discount</dt><dd>{Number(q.discount_pct).toFixed(2)}% <span className="note">({inr(q.list_value - q.quote_value)})</span></dd>
            <dt>Quote value</dt><dd><b>{inrExact(q.quote_value)}</b> <span className="note">ex-GST</span></dd>
            <dt>Quote date</dt><dd>{d(q.quote_date)} · valid till {d(q.valid_till)}</dd>
            {q.decision_date && <><dt>Decided</dt><dd>{d(q.decision_date)} {q.lost_reason && `· lost on ${q.lost_reason}`}</dd></>}
            {q.order_id && <><dt>Sales order</dt><dd><Link href={`/orders/${q.order_id}`}>{q.order_id} →</Link></dd></>}
            <dt>Created by</dt><dd>{q.created_by} · {dt(q.created_at)}</dd>
          </dl>
        </div>
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Next step</h2>
          {editable ? (
            <>
              <form action={winQuote} style={{ marginBottom: 16 }}>
                <input type="hidden" name="quote_id" value={q.quote_id} />
                <button type="submit">Mark won → book sales order</button>
              </form>
              <form action={loseQuote} className="inline">
                <input type="hidden" name="quote_id" value={q.quote_id} />
                <label htmlFor="f-lost_reason" style={{ margin: 0 }}>Reason lost</label>
                <select {...fieldProps(sp, "lost_reason")} required defaultValue="">
                  <option value="" disabled>Lost because…</option>
                  {["Price", "Competitor brand", "Delivery timeline", "Project on hold", "Specification mismatch"].map((r) => <option key={r}>{r}</option>)}
                </select>
                <button className="danger" type="submit">Mark lost</button>
              </form>
            </>
          ) : (
            <p className="note">
              {q.source === "simulator" ? "This is a simulated quote, so it's read-only. The daily simulator decides its outcome."
                : q.status !== "Open" ? `This quote is ${q.status}.` : "Your role can view quotes but not change them."}
            </p>
          )}
        </div>
      </div>
    </Shell>
  );
}
