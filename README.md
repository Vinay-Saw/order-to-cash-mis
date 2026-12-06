# Order-to-Cash MIS: live dashboards and an automated daily report

**Problem:** sales MIS at a mid-size equipment company is built by hand. Someone exports quotes, orders, invoices and payments from the ERP, rebuilds the same Excel pivots, and emails them. It takes about 2 hours a week, it's often late, and it reports totals rather than the exceptions someone needs to act on.

**What this project does:** the whole order-to-cash cycle (quote → sales order → milestone invoices → payments) lives in Postgres. Two dashboards read from it, and a robot emails the MIS every morning at 6:23 AM with a short summary of what needs attention.

| | |
|---|---|
| **Live portal** (log in with a demo account) | https://o2c.vinaysaw.me |
| Live dashboard (Data Studio) | _link coming_ |
| Power BI report | [`powerbi/`](powerbi/) (.pbix + PDF) |
| Sample daily MIS email | [`docs/sample-mis-email.png`](docs/sample-mis-email.png) |
| Walkthrough video (2 min) | _link_ |

> **All data is synthetic.** The company, *Ascend Lifts & Escalators Pvt Ltd*, is fictional. The business rules (milestone billing, credit terms, delivery lead times, discounting) are modelled on how elevator companies in India actually work.

---

## Architecture

```
GitHub Actions (daily 06:23 IST, free)
  ├─ simulator/simulate.py ── adds yesterday's activity ──► Neon Postgres (free tier)
  │                                                          ├─ 4 dimension + 4 fact tables, audit log
  │                                                          └─ 7 reporting views ──► bi_reader (read-only login)
  │                                                                                     ├─► Looker Studio (live, public)
  │                                                                                     └─► Power BI Desktop
  └─ mis/mis_report.py ── reads views ── LLM summary (Gemini, free tier) ──► HTML email via Gmail
```

**Design choices worth noting**

- **Data stays the same between runs.** Each quote's whole life (won/lost, delivery, invoices, payments) is fixed by a random generator seeded from its own date and number. Each run only reveals what has happened up to "today". So history never changes between runs, and missed days catch up automatically.
- **The simulator only adds data.** It inserts new rows and updates only rows it created itself (`source = 'simulator'`). Rows entered through the portal or by bulk import (Phase 2) are never touched. It refuses to load an earlier date than the last load.
- **Audit log.** A trigger records every update and delete, and every portal insert, with the user who made it.
- **Bulk import checks before it saves.** Upload an Excel or CSV file of customers, quotes or payments. Every row is validated against the database: unknown IDs, a rep from another branch, duplicates, overpayment (counted across rows of the same file) and bad dates. A preview lists errors row by row. Only valid rows are saved, all in one transaction, and they are re-checked at save time. Each list page also exports its current filtered view to Excel or CSV.
- **Read-only BI login.** Dashboards and the future AI agent can read only the reporting views. Writes are blocked at the database level, and queries time out after 20 seconds.
- **The report never fails because of the AI.** If the LLM call fails or there's no key, the email falls back to rule-based bullets.

## Data model

| Table | Grain | Notes |
|---|---|---|
| `dim_branch` | branch | 10 branches across 4 regions |
| `dim_sales_rep` | sales rep | joining and leaving dates (rep churn) |
| `dim_customer` | customer | 7 segments; credit days by segment |
| `dim_product` | product | 9 lift/escalator products; list price +4% every April |
| `fact_quote` | quote | discount, status (Open/Won/Lost/Expired), lost reason |
| `fact_sales_order` | order | promised vs actual delivery, handover, cancellations |
| `fact_invoice` | milestone invoice | Advance 20% · Supply 70% · Installation 10%, GST 18% |
| `fact_payment` | payment | includes partial payments; some invoices never paid |

Reporting views: `v_quotes`, `v_orders`, `v_invoices_ar`, `v_payments`, `v_monthly_kpi`, `v_rep_scorecard`, `v_daily_mis`.

## Findings (as of 5 Dec 2026, about 8,300 quotes over 2 years)

All 12 questions are answered in [`sql/analysis.sql`](sql/analysis.sql).

1. **Discounts win deals, but at a cost.** Win rate rises from 32% at 0–5% discount to 43% at 15%+. Wins above 10% discount gave away about ₹92 Cr against list price, so a discount-approval threshold is worth testing.
2. **Price is the #1 lost reason** (36% of losses) in every region. Competitor brand is second (21%).
3. **Delivery is the bottleneck.** A passenger lift takes a median 155 days from quote to handover, and 95 of those are order → delivery. 41% of deliveries miss the promised date, worst in Chennai (46%) and best in Surat (34%).
4. **The last 10% is the hardest money to collect.** Installation invoices take 62 days on average to collect, and 15% of their value is still outstanding, versus 12 days for advances.
5. **Government customers pay 47 days after the due date** on average, twice as late as private segments. Their credit terms should reflect this.
6. **Receivables:** DSO is about 50 days. 15% of receivables are 90+ days overdue, concentrated in Bengaluru and Pune.
7. **A caveat:** the latest quarter shows a 54% win rate, but that's misleading. Wins close faster than losses, and expiries take 90 days, so recent quarters look better until all their quotes close. Compare quarters only once they're fully closed.

## Run it yourself

```bash
pip install -r requirements.txt
createdb o2c
python simulator/simulate.py --dsn "postgresql://localhost/o2c"            # loads data as of today
python mis/mis_report.py --dsn "postgresql://localhost/o2c" --preview mis.html
python simulator/simulate.py --csv out/ --as-of 2025-06-30                  # CSVs for any past date
```

## Roadmap

- **Phase 1 (live):** data model, simulator, SQL analysis, Data Studio dashboard, automated daily MIS email.
- **Phase 2 (live):** web portal (Next.js on Vercel) to create customers, quotes, orders, milestone invoices and payments, with validation at every step, 4 demo roles, and a database-enforced audit trail. Also bulk Excel/CSV import (template, row-level preview, saves only valid rows) and Excel/CSV export of every list.
- **Phase 3 (next):** AI analyst in the portal. It turns plain-English questions into SQL on the read-only login and uses RAG over KPI definitions and SOPs to answer and build downloadable reports.

- **Last:** Power BI version of the dashboard.

---
Built by **Vinay Kumar Saw** · [vinaysaw.me](https://vinaysaw.me) · BS Data Science, IIT Madras
