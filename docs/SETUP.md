# Setup guide: from this folder to a live dashboard

About 60–90 minutes in total. Every service used here has a free tier.

---

## 1. Put the code on GitHub (10 min)

1. On github.com create a **public** repo named `order-to-cash-mis`. Don't add a README; this folder already has one.
2. Unzip this folder on your laptop, open a terminal inside it and run:
   ```bash
   git init
   git add .
   git commit -m "Order-to-Cash MIS: simulator, SQL views, daily MIS job"
   git branch -M main
   git remote add origin https://github.com/Vinay-Saw/order-to-cash-mis.git
   git push -u origin main
   ```
   (Uploading through the GitHub website often skips the hidden `.github` folder, so use git or GitHub Desktop.)

## 2. Add the secrets (15 min)

Go to Repo → **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Where to get it |
|---|---|
| `DATABASE_URL` | Neon console → project **order-to-cash-mis** → **Connect** → database `o2c`, role `o2c_owner` → copy the connection string |
| `GMAIL_USER` | the Gmail address the report is sent from |
| `GMAIL_APP_PASSWORD` | Google Account → Security → 2-Step Verification (must be on) → **App passwords** → create one called "O2C MIS". It's 16 letters; paste it without spaces |
| `MIS_TO` | who receives the report, e.g. `you@gmail.com` (comma-separate several) |
| `GEMINI_API_KEY` | aistudio.google.com → **Get API key** (free). Optional: without it the email uses rule-based bullets |

## 3. First load (5 min)

Repo → **Actions** → *Daily O2C refresh + MIS email* → **Run workflow**.
The first run loads two years of history (about 1 minute) and emails you the first MIS. After that it runs by itself at **06:23 IST every day**.

## 4. Read-only login for the dashboards (5 min)

1. Neon console → project **order-to-cash-mis** → **Roles → New role** → name it `bi_reader` → copy the password Neon shows.
2. Neon → **SQL Editor** (database `o2c`) → paste and run [`sql/bi_reader.sql`](../sql/bi_reader.sql).

Looker Studio and Power BI use **only** this login, never `o2c_owner`.

---

## 5. Looker Studio dashboard (live, public link)

**Connect:** lookerstudio.google.com → **Create → Data source → PostgreSQL**

- Host: the `ep-….aws.neon.tech` part of the connection string. Use the host **without** `-pooler` in it.
- Port `5432` · Database `o2c` · Username `bi_reader` · Password from step 4
- Tick **Enable SSL**
- Add these as separate data sources: `v_quotes`, `v_orders`, `v_invoices_ar`, `v_monthly_kpi`, `v_rep_scorecard`, `meta_refresh`
- For each data source set **Data freshness = 12 hours**. This keeps Neon's free compute hours low.

**Report: 4 pages, 1 data source per page** (fast, no blending)

| Page | Data source | Charts |
|---|---|---|
| **1. Sales funnel** | `v_quotes` | Scorecards: quotes, quote value, win rate (`SUM(is_won)/SUM(is_closed)`), won value · Time series by `quote_month`: quote value vs won value · Bar: win rate by `discount_band` · Pie/bar: `lost_reason` · Table: branch × win rate · Controls: date range, region, branch, segment |
| **2. Order execution** | `v_orders` | Scorecards: orders, bookings, % late (`delivery_ontime`), overdue deliveries (`SUM(is_overdue_delivery)`) · Bar: median `order_to_delivery_days` by category · Bar: % late by branch · Table: open overdue orders |
| **3. Receivables** | `v_invoices_ar` | Scorecards: outstanding, 90+ overdue, avg `days_to_collect` · Stacked bar: branch × `ageing_bucket` (filter `ageing_bucket ≠ Paid`) · Bar: outstanding by milestone · Table: customers to chase (customer, branch, outstanding, max `days_overdue`) |
| **4. Sales reps** | `v_rep_scorecard` | Table with heatmap on win_rate_pct, avg_discount_pct, booked_value · Scatter: avg discount vs win rate |

Footer on every page: a scorecard of `MAX(as_of_date)` from `meta_refresh`, labelled "Data as of".
Share → **Manage access → Anyone with the link can view**. Then paste the link into the README and on vinaysaw.me.

---

## 6. Power BI report (Power BI Desktop, free)

**Connect:** Get data → **PostgreSQL database** → Server = the same host as Looker, Database `o2c` → **Import** → Database login: `bi_reader`. Pick the 7 `v_` views plus `dim_branch` and `meta_refresh`.

**Model:** add a Date table (`CALENDAR(DATE(2024,12,1), TODAY())`) and relate it to `v_quotes[quote_date]`, `v_orders[order_date]`, `v_invoices_ar[invoice_date]` and `v_payments[payment_date]`. Relate `dim_branch[branch]` to the `branch` column in each view.

**DAX measures to create** (good interview talking points):

```DAX
Win Rate % = DIVIDE(SUM(v_quotes[is_won]), SUM(v_quotes[is_closed]))
Bookings = CALCULATE(SUM(v_orders[order_value]), v_orders[status] <> "Cancelled")
Bookings LY = CALCULATE([Bookings], SAMEPERIODLASTYEAR('Date'[Date]))
Bookings YoY % = DIVIDE([Bookings] - [Bookings LY], [Bookings LY])
Outstanding = SUM(v_invoices_ar[outstanding])
Overdue 90+ = CALCULATE([Outstanding], v_invoices_ar[ageing_bucket] = "90+")
Billing 90d = CALCULATE(SUM(v_invoices_ar[invoice_amount]),
              DATESINPERIOD('Date'[Date], MAX(meta_refresh[as_of_date]), -90, DAY))
DSO (days) = DIVIDE([Outstanding], [Billing 90d] / 90)
Late Delivery % = DIVIDE(CALCULATE(COUNTROWS(v_orders), v_orders[delivery_ontime] = "Late"),
                  CALCULATE(COUNTROWS(v_orders), NOT ISBLANK(v_orders[delivered_date])))
```

Build the same 4 pages as Looker Studio. Then add one Power BI-only extra: a **decomposition tree** of `Outstanding` by region → branch → segment → customer.

Save as `powerbi/order-to-cash-mis.pbix`, **File → Export → PDF** to `powerbi/order-to-cash-mis.pdf`, and commit both. Free Power BI can't publish a public web link, so the PDF and screenshots are what recruiters see. Looker Studio is the live link.
