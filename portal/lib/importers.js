import { TODAY_SQL } from "@/lib/db";

export const SEGMENTS = { "Residential Builder": 30, Commercial: 30, Hospital: 45, Hotel: 30, Government: 60, Industrial: 30, "Individual Owner": 15 };
const MODES = ["NEFT/RTGS", "Cheque", "UPI"];

/** Accept 2026-12-06, 06-12-2026, 06/12/2026, 6-Dec-2026. Returns YYYY-MM-DD or null. */
export function parseDate(s) {
  s = String(s || "").trim();
  let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) return iso(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) return iso(+m[3], +m[2], +m[1]);
  const mon = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  if ((m = s.match(/^(\d{1,2})[- ]([A-Za-z]{3})[a-z]*[- ](\d{4})$/)) && mon[m[2].toLowerCase()]) return iso(+m[3], mon[m[2].toLowerCase()], +m[1]);
  return null;
}
function iso(y, mo, d) {
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}
const money = (s) => {
  const v = Number(String(s || "").replace(/[₹,\s]/g, ""));
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : NaN;
};

export const IMPORTERS = {
  // ------------------------------------------------------------------ customers
  customers: {
    label: "Customers",
    area: "customers",
    columns: ["customer_name", "segment", "branch"],
    example: [{ customer_name: "Sunrise Heights Developers", segment: "Residential Builder", branch: "Surat" },
              { customer_name: "City Care Multispeciality Hospital", segment: "Hospital", branch: "Pune" }],
    help: "One row per new customer. Branch is the branch name (e.g. Surat, Mumbai). Credit days are set from the segment.",
    async reference(c) {
      const b = await c.query("SELECT branch FROM dim_branch ORDER BY branch");
      const segs = Object.keys(SEGMENTS);
      const n = Math.max(b.rows.length, segs.length);
      return { columns: ["branch", "segment", "credit_days"],
        rows: Array.from({ length: n }, (_, i) => ({ branch: b.rows[i]?.branch || "", segment: segs[i] || "", credit_days: segs[i] ? SEGMENTS[segs[i]] : "" })) };
    },
    async validate(c, rows) {
      const branches = new Map((await c.query("SELECT branch_id, lower(branch) AS b FROM dim_branch")).rows.map((r) => [r.b, r.branch_id]));
      const names = rows.map((r) => (r.customer_name || "").toLowerCase()).filter(Boolean);
      const existing = new Set((await c.query("SELECT lower(customer_name) AS n FROM dim_customer WHERE lower(customer_name) = ANY($1)", [names])).rows.map((r) => r.n));
      const seen = new Set();
      return rows.map((r) => {
        const errors = [];
        const name = (r.customer_name || "").replace(/\s+/g, " ").trim();
        const seg = Object.keys(SEGMENTS).find((s) => s.toLowerCase() === (r.segment || "").toLowerCase());
        const branchId = branches.get((r.branch || "").toLowerCase());
        if (name.length < 3) errors.push("customer_name must be at least 3 characters");
        else if (existing.has(name.toLowerCase())) errors.push("customer already exists");
        else if (seen.has(name.toLowerCase())) errors.push("duplicate name in this file");
        seen.add(name.toLowerCase());
        if (!seg) errors.push(`segment must be one of: ${Object.keys(SEGMENTS).join(", ")}`);
        if (!branchId) errors.push("unknown branch (see the Reference sheet)");
        return { row: r.__row, display: { customer_name: name, segment: seg || r.segment, branch: r.branch }, errors,
                 values: { name, segment: seg, branchId, credit: SEGMENTS[seg] } };
      });
    },
    async insert(c, v, user) {
      const { rows } = await c.query(
        `INSERT INTO dim_customer (customer_id, customer_name, segment, branch_id, credit_days, acquired_on, source, created_by)
         VALUES ('CP' || lpad(nextval('portal_customer_seq')::text, 5, '0'), $1, $2, $3, $4, ${TODAY_SQL}, 'import', $5)
         RETURNING customer_id`, [v.name, v.segment, v.branchId, v.credit, user.email]);
      return rows[0].customer_id;
    },
  },

  // ------------------------------------------------------------------ quotes
  quotes: {
    label: "Quotes",
    area: "quotes",
    columns: ["customer_id", "rep_id", "product_id", "qty", "discount_pct"],
    example: [{ customer_id: "C00074", rep_id: "SR010", product_id: "P02", qty: "2", discount_pct: "8" },
              { customer_id: "C00137", rep_id: "SR001", product_id: "P03", qty: "1", discount_pct: "5" }],
    help: "One row per quote. Use IDs from the Reference sheet. The rep must belong to the customer's branch; qty 1–20; discount 0–25%.",
    async reference(c) {
      const reps = (await c.query(`SELECT r.rep_id, r.rep_name, b.branch FROM dim_sales_rep r JOIN dim_branch b USING (branch_id)
        WHERE r.left_on IS NULL ORDER BY b.branch, r.rep_name`)).rows;
      const prods = (await c.query(`SELECT product_id, product_name, round(base_price * price_factor(${TODAY_SQL})) AS list_price_per_unit
        FROM dim_product ORDER BY product_id`)).rows;
      const n = Math.max(reps.length, prods.length);
      return { columns: ["rep_id", "rep_name", "rep_branch", "", "product_id", "product_name", "list_price_per_unit"],
        rows: Array.from({ length: n }, (_, i) => ({ rep_id: reps[i]?.rep_id || "", rep_name: reps[i]?.rep_name || "", rep_branch: reps[i]?.branch || "",
          product_id: prods[i]?.product_id || "", product_name: prods[i]?.product_name || "", list_price_per_unit: prods[i]?.list_price_per_unit || "" })),
        note: "Customer IDs: see the Customers page or its Excel export." };
    },
    async validate(c, rows) {
      const ids = (k) => [...new Set(rows.map((r) => (r[k] || "").toUpperCase()).filter(Boolean))];
      const custs = new Map((await c.query("SELECT customer_id, branch_id FROM dim_customer WHERE customer_id = ANY($1)", [ids("customer_id")])).rows.map((r) => [r.customer_id, r.branch_id]));
      const reps = new Map((await c.query(`SELECT rep_id, branch_id FROM dim_sales_rep WHERE rep_id = ANY($1)
        AND joined_on <= ${TODAY_SQL} AND (left_on IS NULL OR left_on > ${TODAY_SQL})`, [ids("rep_id")])).rows.map((r) => [r.rep_id, r.branch_id]));
      const prods = new Set((await c.query("SELECT product_id FROM dim_product")).rows.map((r) => r.product_id));
      return rows.map((r) => {
        const errors = [];
        const cust = (r.customer_id || "").toUpperCase(), rep = (r.rep_id || "").toUpperCase(), prod = (r.product_id || "").toUpperCase();
        const qty = Number(r.qty), disc = Number(String(r.discount_pct || "").replace("%", ""));
        if (!custs.has(cust)) errors.push("unknown customer_id");
        if (!reps.has(rep)) errors.push("unknown or inactive rep_id");
        else if (custs.has(cust) && reps.get(rep) !== custs.get(cust)) errors.push("rep is not in the customer's branch");
        if (!prods.has(prod)) errors.push("unknown product_id");
        if (!Number.isInteger(qty) || qty < 1 || qty > 20) errors.push("qty must be a whole number 1–20");
        if (!(disc >= 0 && disc <= 25)) errors.push("discount_pct must be 0–25");
        return { row: r.__row, display: { customer_id: cust, rep_id: rep, product_id: prod, qty: r.qty, discount_pct: r.discount_pct }, errors,
                 values: { cust, rep, prod, qty, disc } };
      });
    },
    async insert(c, v, user) {
      const { rows } = await c.query(
        `INSERT INTO fact_quote (quote_id, quote_date, customer_id, rep_id, product_id, qty, list_value, discount_pct,
                                 quote_value, valid_till, status, source, created_by)
         SELECT 'QP' || lpad(nextval('portal_quote_seq')::text, 6, '0'), ${TODAY_SQL}, $1, $2, p.product_id, $3::int,
                round(p.base_price * price_factor(${TODAY_SQL}) * $3::int, 2), $4::numeric,
                round(p.base_price * price_factor(${TODAY_SQL}) * $3::int * (1 - $4::numeric / 100.0), 2),
                ${TODAY_SQL} + 90, 'Open', 'import', $5
         FROM dim_product p WHERE p.product_id = $6 RETURNING quote_id`, [v.cust, v.rep, v.qty, v.disc, user.email, v.prod]);
      return rows[0].quote_id;
    },
  },

  // ------------------------------------------------------------------ payments
  payments: {
    label: "Payments (receipts)",
    area: "billing",
    columns: ["invoice_id", "amount", "payment_date", "mode"],
    example: [{ invoice_id: "INVP000001A", amount: "100000", payment_date: "06-12-2026", mode: "NEFT/RTGS" }],
    help: "One row per receipt against a portal invoice. Dates as DD-MM-YYYY or YYYY-MM-DD. Mode: NEFT/RTGS, Cheque or UPI. Several rows for the same invoice are added up and can't exceed its balance.",
    async reference(c) {
      const rows = (await c.query(`SELECT invoice_id, customer_name, milestone, invoice_date, outstanding FROM v_invoices_ar
        WHERE source IN ('portal','import') AND outstanding > 0 ORDER BY invoice_date DESC LIMIT 500`)).rows;
      return { columns: ["invoice_id", "customer_name", "milestone", "invoice_date", "outstanding"], rows,
        note: "Only invoices raised in the portal can be paid through the portal. Simulated invoices are paid by the simulator." };
    },
    async validate(c, rows) {
      const ids = [...new Set(rows.map((r) => (r.invoice_id || "").toUpperCase()).filter(Boolean))];
      const inv = new Map((await c.query(`SELECT i.invoice_id, i.source, i.invoice_date::text AS invoice_date, i.invoice_amount,
          coalesce((SELECT sum(amount) FROM fact_payment p WHERE p.invoice_id = i.invoice_id), 0) AS paid
        FROM fact_invoice i WHERE i.invoice_id = ANY($1)`, [ids])).rows.map((r) => [r.invoice_id, r]));
      const today = (await c.query(`SELECT ${TODAY_SQL}::text AS d`)).rows[0].d;
      const running = new Map();
      return rows.map((r) => {
        const errors = [];
        const id = (r.invoice_id || "").toUpperCase();
        const amount = money(r.amount);
        const date = parseDate(r.payment_date);
        const mode = MODES.find((m) => m.toLowerCase() === (r.mode || "").toLowerCase().replace(/^neft$|^rtgs$/, "neft/rtgs"));
        const i = inv.get(id);
        if (!i) errors.push("unknown invoice_id");
        else if (i.source === "simulator") errors.push("simulated invoices can't be paid here");
        if (!(amount > 0)) errors.push("amount must be greater than 0");
        if (!date) errors.push("payment_date not recognised (use DD-MM-YYYY)");
        else {
          if (date > today) errors.push("payment_date is in the future");
          if (i && date < i.invoice_date) errors.push(`payment_date is before the invoice date (${i.invoice_date})`);
        }
        if (!mode) errors.push("mode must be NEFT/RTGS, Cheque or UPI");
        if (i && amount > 0 && !errors.length) {
          const already = (running.get(id) || 0) + Number(i.paid);
          const balance = Math.round((Number(i.invoice_amount) - already) * 100) / 100;
          if (amount > balance) errors.push(`more than the remaining balance (₹${balance.toLocaleString("en-IN")})`);
          else running.set(id, (running.get(id) || 0) + amount);
        }
        return { row: r.__row, display: { invoice_id: id, amount: r.amount, payment_date: date || r.payment_date, mode: mode || r.mode }, errors,
                 values: { id, amount, date, mode } };
      });
    },
    async insert(c, v, user) {
      await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [v.id]);
      const { rows } = await c.query(
        `INSERT INTO fact_payment (payment_id, invoice_id, customer_id, payment_date, amount, mode, source, created_by)
         SELECT 'PAYP' || lpad(nextval('portal_payment_seq')::text, 6, '0'), i.invoice_id, i.customer_id, $2::date, $3::numeric, $4, 'import', $5
         FROM fact_invoice i WHERE i.invoice_id = $1 RETURNING payment_id`, [v.id, v.date, v.amount, v.mode, user.email]);
      return rows[0].payment_id;
    },
  },
};
