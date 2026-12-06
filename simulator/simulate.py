"""
Order-to-Cash simulator for a fictional elevator company (Ascend Lifts & Escalators Pvt Ltd).

How it stays "live":
  * Every quote's whole future (won/lost, order, delivery, invoices, payments) is decided
    the moment it is created, using a random generator seeded from its own date and number.
  * A run only *shows* events dated on or before --as-of (default: today in IST).
  * So re-running tomorrow keeps all of today's history identical and simply reveals one more
    day: new quotes appear, open quotes close, orders deliver, invoices go out, payments land.
  * Missed days are caught up automatically - there is no state to drift.

Usage:
  python simulate.py --dsn "$DATABASE_URL"            # load into Postgres (as of today)
  python simulate.py --csv out/ --as-of 2025-06-30    # look at any past date as CSVs
  The database load is add-only: new rows are inserted, simulator rows update when their status
  changes, and rows created in the portal or by bulk import are never touched.
"""
from __future__ import annotations

import argparse
import io
import os
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

import numpy as np
import pandas as pd

SEED = 2026
START = date(2024, 12, 1)
IST = timezone(timedelta(hours=5, minutes=30))
GST = 0.18

# --------------------------------------------------------------------------------------
# Master data
# --------------------------------------------------------------------------------------
BRANCHES = [
    # id, branch, region, state, share of quote volume
    ("BR01", "Mumbai", "West", "Maharashtra", 0.19),
    ("BR02", "Pune", "West", "Maharashtra", 0.10),
    ("BR03", "Surat", "West", "Gujarat", 0.07),
    ("BR04", "Ahmedabad", "West", "Gujarat", 0.08),
    ("BR05", "Delhi NCR", "North", "Delhi", 0.15),
    ("BR06", "Jaipur", "North", "Rajasthan", 0.05),
    ("BR07", "Bengaluru", "South", "Karnataka", 0.13),
    ("BR08", "Hyderabad", "South", "Telangana", 0.10),
    ("BR09", "Chennai", "South", "Tamil Nadu", 0.08),
    ("BR10", "Kolkata", "East", "West Bengal", 0.05),
]

PRODUCTS = [
    # id, name, category, price per unit (INR, ex-GST), promised lead days
    ("P01", "Home Lift (4-stop)", "Home Lift", 950_000, 75),
    ("P02", "Passenger Lift 8-pax", "Passenger Lift", 1_400_000, 90),
    ("P03", "Passenger Lift 13-pax", "Passenger Lift", 1_900_000, 95),
    ("P04", "High-speed Passenger Lift 20-pax", "Passenger Lift", 3_200_000, 120),
    ("P05", "Hospital Bed Lift", "Hospital Lift", 2_400_000, 105),
    ("P06", "Goods Lift 2T", "Goods Lift", 1_800_000, 95),
    ("P07", "Car Parking Lift", "Goods Lift", 2_200_000, 110),
    ("P08", "Escalator 30°", "Escalator", 3_500_000, 120),
    ("P09", "Lift Modernisation Package", "Modernisation", 1_100_000, 60),
]
PRODUCT_IDX = {p[0]: i for i, p in enumerate(PRODUCTS)}

SEGMENTS = {
    # segment: (share, base win prob, credit days, product mix {id: weight}, qty choices, qty weights)
    "Residential Builder": (0.38, 0.31, 30, {"P02": 4, "P03": 5, "P04": 1, "P01": 1, "P07": 1}, [1, 2, 3, 4, 6, 8], [30, 30, 18, 12, 6, 4]),
    "Commercial":          (0.20, 0.27, 30, {"P03": 4, "P04": 3, "P08": 2, "P06": 1, "P09": 1}, [1, 2, 3, 4], [35, 35, 20, 10]),
    "Hospital":            (0.10, 0.35, 45, {"P05": 5, "P03": 3, "P09": 1}, [1, 2, 3], [45, 40, 15]),
    "Hotel":               (0.08, 0.30, 30, {"P03": 4, "P04": 2, "P08": 1, "P09": 2}, [1, 2, 3], [45, 40, 15]),
    "Government":          (0.07, 0.22, 60, {"P02": 3, "P03": 3, "P05": 2, "P06": 1}, [1, 2, 4, 6], [40, 30, 20, 10]),
    "Industrial":          (0.09, 0.33, 30, {"P06": 6, "P02": 1, "P07": 1}, [1, 2], [70, 30]),
    "Individual Owner":    (0.08, 0.40, 15, {"P01": 8, "P09": 2}, [1], [100]),
}

LOST_REASONS = ["Price", "Competitor brand", "Delivery timeline", "Project on hold", "Specification mismatch"]

FIRST = ["Rahul", "Priya", "Amit", "Sneha", "Vikram", "Neha", "Arjun", "Pooja", "Karan", "Anjali", "Rohit", "Kavya",
         "Sanjay", "Meera", "Deepak", "Ritu", "Nikhil", "Swati", "Manish", "Divya", "Harsh", "Tanvi", "Suresh", "Aarti",
         "Imran", "Farah", "Joseph", "Lakshmi", "Gaurav", "Shruti", "Pradeep", "Nisha",
         "Varun", "Ishita", "Aditya", "Rekha", "Siddharth", "Zoya", "Mohan", "Bhavna"]
LAST = ["Sharma", "Patel", "Iyer", "Reddy", "Mehta", "Desai", "Nair", "Gupta", "Joshi", "Kulkarni", "Shah", "Rao",
        "Verma", "Menon", "Banerjee", "Singh", "Khan", "Pillai", "Chopra", "Bhatt", "Das", "Agarwal", "Kapoor", "Naidu"]
NAME_A = ["Shree", "Sai", "Horizon", "Skyline", "Vision", "Green", "Royal", "Prime", "Silver", "Lotus", "Crystal",
          "Sunrise", "Galaxy", "Metro", "Unity", "Pinnacle", "Orchid", "Heritage", "Vertex", "Emerald", "Aakash",
          "Kalpataru", "Navkar", "Sapphire", "Everest", "Shivam", "Om", "Laxmi", "Global", "Trinity"]
NAME_B = {
    "Residential Builder": ["Developers", "Realty", "Infra", "Constructions", "Builders", "Homes", "Estates"],
    "Commercial": ["Business Park", "Corporate Towers", "Mall", "Trade Centre", "Commercial Complex", "Tech Park"],
    "Hospital": ["Hospital", "Multispeciality Hospital", "Medical Centre", "Healthcare", "Nursing Home"],
    "Hotel": ["Hotel", "Resorts", "Grand Hotel", "Suites", "Hospitality"],
    "Government": ["Municipal Corporation", "Housing Board", "Public Works Dept", "Metro Rail Corp", "District Hospital"],
    "Industrial": ["Industries", "Warehousing", "Logistics Park", "Manufacturing", "Engineering Works"],
    "Individual Owner": ["Residence", "Bungalow", "Villa"],
}


def rng(*key: int) -> np.random.Generator:
    return np.random.default_rng(np.random.SeedSequence([SEED, *key]))


def choice(g: np.random.Generator, items, weights=None):
    w = None if weights is None else np.asarray(weights, float) / np.sum(weights)
    return items[g.choice(len(items), p=w)]


def price_factor(d: date) -> float:
    """List prices go up 4% every 1st April (Indian financial year)."""
    revisions = d.year - 2025 + (1 if d.month >= 4 else 0)
    return 1.04 ** max(revisions, 0)


# --------------------------------------------------------------------------------------
# Static master data generation (deterministic)
# --------------------------------------------------------------------------------------
@dataclass
class Rep:
    rep_id: str
    name: str
    branch_id: str
    joined: date
    left: date | None
    skill: float
    disc_mean: float


@dataclass
class Customer:
    customer_id: str
    name: str
    segment: str
    branch_id: str
    credit_days: int
    acquired: date
    pay_style: str  # prompt / normal / slow / bad (hidden from the dashboard)


def build_reps() -> list[Rep]:
    g = rng(1)
    reps, n = [], 0
    firsts = list(g.permutation(FIRST))  # every rep gets a different first name
    for b_id, *_rest, share in BRANCHES:
        count = 2 if share < 0.07 else 3 if share < 0.12 else 4
        for _ in range(count):
            n += 1
            joined = START - timedelta(days=int(g.integers(200, 1500)))
            reps.append(Rep(f"SR{n:03d}", f"{firsts.pop()} {choice(g, LAST)}", b_id, joined, None,
                            float(g.uniform(0.75, 1.25)), float(g.uniform(0.04, 0.14))))
    # some churn: a few reps leave and replacements join
    for k in (3, 11, 19):
        leave = START + timedelta(days=int(g.integers(150, 600)))
        reps[k].left = leave
        n += 1
        reps.append(Rep(f"SR{n:03d}", f"{firsts.pop()} {choice(g, LAST)}", reps[k].branch_id,
                        leave + timedelta(days=int(g.integers(10, 40))), None,
                        float(g.uniform(0.7, 1.1)), float(g.uniform(0.06, 0.15))))
    return reps


def build_customers() -> list[Customer]:
    g = rng(2)
    seg_names = list(SEGMENTS)
    seg_w = [SEGMENTS[s][0] for s in seg_names]
    br_ids = [b[0] for b in BRANCHES]
    br_w = [b[4] for b in BRANCHES]
    out, used = [], set()
    for i in range(1, 6001):
        seg = choice(g, seg_names, seg_w)
        if i <= 500:   # existing customer base before the simulation starts
            acquired = START - timedelta(days=int(g.integers(30, 1500)))
        else:          # roughly 2.5 new customers a day for years to come
            acquired = START + timedelta(days=int((i - 500) / 2.5))
        for _ in range(20):
            if seg == "Individual Owner":
                name = f"{choice(g, LAST)} {choice(g, NAME_B[seg])}"
            else:
                name = f"{choice(g, NAME_A)} {choice(g, NAME_B[seg])}"
            if name not in used:
                break
            name = f"{name} {choice(g, ['II', 'LLP', 'Group', 'Pvt Ltd', 'Trust'])}"
            if name not in used:
                break
        used.add(name)
        style = choice(g, ["prompt", "normal", "slow", "bad"], [30, 45, 21, 4])
        if seg == "Government":
            style = choice(g, ["normal", "slow"], [40, 60])
        out.append(Customer(f"C{i:05d}", name, seg, choice(g, br_ids, br_w), SEGMENTS[seg][2], acquired, style))
    return out


# --------------------------------------------------------------------------------------
# Daily quote volume
# --------------------------------------------------------------------------------------
MONTH_SEASON = {1: 1.05, 2: 1.10, 3: 1.25, 4: 0.90, 5: 0.95, 6: 0.92, 7: 0.85, 8: 0.90, 9: 1.0, 10: 0.95, 11: 0.85, 12: 1.0}
WEEKDAY = [1.0, 1.05, 1.05, 1.0, 1.0, 0.55, 0.0]
BASE_QUOTES_PER_DAY = 13.0


def quotes_on(d: date) -> int:
    years = (d - START).days / 365.25
    lam = BASE_QUOTES_PER_DAY * (1.10 ** years) * MONTH_SEASON[d.month] * WEEKDAY[d.weekday()]
    return int(rng(10, d.toordinal()).poisson(lam)) if lam > 0 else 0


# --------------------------------------------------------------------------------------
# One quote's full life story
# --------------------------------------------------------------------------------------
def lognormal_days(g, median: float, sigma: float, lo: int, hi: int) -> int:
    return int(np.clip(round(g.lognormal(np.log(median), sigma)), lo, hi))


def simulate_quote(d: date, i: int, customers, cust_dates, reps_by_branch, quote_count):
    g = rng(20, d.toordinal(), i)

    # customer: 55% repeat business from an existing customer, else the newest prospects
    n_avail = int(np.searchsorted(cust_dates, d.toordinal(), side="right"))
    if n_avail == 0:
        return None
    if g.random() < 0.55 or n_avail < 50:
        cust = customers[int(g.integers(0, n_avail))]
    else:
        cust = customers[int(g.integers(max(0, n_avail - 60), n_avail))]

    active = [r for r in reps_by_branch[cust.branch_id] if r.joined <= d and (r.left is None or r.left > d)]
    rep = active[int(g.integers(0, len(active)))]

    share, base_win, credit, mix, qty_choices, qty_w = SEGMENTS[cust.segment]
    pid = choice(g, list(mix), list(mix.values()))
    p = PRODUCTS[PRODUCT_IDX[pid]]
    qty = int(choice(g, qty_choices, qty_w))
    list_value = round(p[3] * price_factor(d) * qty, 2)
    disc = float(np.clip(g.normal(rep.disc_mean, 0.03), 0.0, 0.25))
    if qty >= 4:
        disc = min(disc + 0.02, 0.25)
    disc = round(disc * 100, 2)
    quote_value = round(list_value * (1 - disc / 100), 2)

    qn = quote_count.get(cust.customer_id, 0)
    quote_count[cust.customer_id] = qn + 1

    p_win = base_win * rep.skill * (1 + 2.2 * (disc / 100 - 0.08)) * (1.2 if qn > 0 else 1.0)
    p_win = float(np.clip(p_win, 0.05, 0.75))
    p_expire = 0.12 if cust.segment != "Government" else 0.22

    q = dict(quote_id=f"Q{d:%y%m%d}{i:03d}", quote_date=d, customer_id=cust.customer_id, rep_id=rep.rep_id,
             product_id=pid, qty=qty, list_value=list_value, discount_pct=disc, quote_value=quote_value,
             valid_till=d + timedelta(days=90))

    r = g.random()
    if r < p_win:
        q.update(outcome="Won", decision_date=d + timedelta(days=lognormal_days(g, 22, 0.6, 3, 89)), lost_reason=None)
    elif r < p_win + p_expire:
        q.update(outcome="Expired", decision_date=d + timedelta(days=90), lost_reason=None)
    else:
        w = [45 if disc < 8 else 28, 20, 12, 18, 10]
        q.update(outcome="Lost", decision_date=d + timedelta(days=lognormal_days(g, 30, 0.6, 2, 89)),
                 lost_reason=choice(g, LOST_REASONS, w))

    order = invoices = payments = None
    if q["outcome"] == "Won":
        od = q["decision_date"]
        promised = od + timedelta(days=p[4])
        lateness = choice(g, ["on_time", "late", "very_late"], [58, 31, 11])
        delay = {"on_time": int(g.integers(-12, 1)), "late": int(g.integers(5, 31)), "very_late": int(g.integers(31, 95))}[lateness]
        delivered = promised + timedelta(days=delay)
        handover = delivered + timedelta(days=lognormal_days(g, 28, 0.35, 12, 90))
        cancelled = None
        if g.random() < 0.025:
            cancelled = od + timedelta(days=int(g.integers(10, 60)))
        order = dict(order_id=f"SO{q['quote_id'][1:]}", quote_id=q["quote_id"], order_date=od,
                     customer_id=cust.customer_id, rep_id=rep.rep_id, product_id=pid, qty=qty,
                     order_value=quote_value, promised_delivery_date=promised,
                     delivered=delivered, handover=handover, cancelled=cancelled)

        invoices, payments = [], []
        milestones = [("Advance", "A", 0.20, od + timedelta(days=int(g.integers(0, 4))), 7)]
        if not cancelled:
            milestones += [("Supply", "S", 0.70, delivered, cust.credit_days),
                           ("Installation", "I", 0.10, handover, cust.credit_days)]
        for ms, code, pct, inv_date, credit_days in milestones:
            taxable = round(quote_value * pct, 2)
            gst = round(taxable * GST, 2)
            total = round(taxable + gst, 2)
            inv_id = f"INV{q['quote_id'][1:]}{code}"
            due = inv_date + timedelta(days=credit_days)
            invoices.append(dict(invoice_id=inv_id, order_id=order["order_id"], customer_id=cust.customer_id,
                                 milestone=ms, invoice_date=inv_date, due_date=due,
                                 taxable_amount=taxable, gst_amount=gst, invoice_amount=total))
            # payment behaviour
            style = cust.pay_style
            if style == "bad" and ms != "Advance" and g.random() < 0.6:
                continue  # never paid -> stays in 90+ bucket
            if ms == "Advance":
                lag = int(g.integers(-5, 12)) if style != "slow" else int(g.integers(0, 30))
            else:
                lag = {"prompt": int(g.integers(-12, 2)), "normal": int(g.integers(-6, 20)),
                       "slow": int(g.integers(15, 75)), "bad": int(g.integers(45, 160))}[style]
                if ms == "Installation":
                    lag += int(g.integers(0, 40))  # last 10% is always the hardest to collect
            pay_date = max(inv_date, due + timedelta(days=lag))
            mode = choice(g, ["NEFT/RTGS", "Cheque", "UPI"], [85, 12, 3])
            if ms == "Supply" and style in ("slow", "bad") and g.random() < 0.5:
                first = round(total * float(g.uniform(0.4, 0.7)), 2)
                second_date = pay_date + timedelta(days=int(g.integers(15, 60)))
                payments.append(dict(payment_id=f"PAY{inv_id[3:]}1", invoice_id=inv_id, customer_id=cust.customer_id,
                                     payment_date=pay_date, amount=first, mode=mode))
                payments.append(dict(payment_id=f"PAY{inv_id[3:]}2", invoice_id=inv_id, customer_id=cust.customer_id,
                                     payment_date=second_date, amount=round(total - first, 2), mode=mode))
            else:
                payments.append(dict(payment_id=f"PAY{inv_id[3:]}1", invoice_id=inv_id, customer_id=cust.customer_id,
                                     payment_date=pay_date, amount=total, mode=mode))
    return q, order, invoices, payments


# --------------------------------------------------------------------------------------
# Build the whole dataset as of a date
# --------------------------------------------------------------------------------------
def build(as_of: date) -> dict[str, pd.DataFrame]:
    reps = build_reps()
    customers = sorted(build_customers(), key=lambda c: c.acquired)
    cust_dates = np.array([c.acquired.toordinal() for c in customers])
    reps_by_branch: dict[str, list[Rep]] = {}
    for r in reps:
        reps_by_branch.setdefault(r.branch_id, []).append(r)

    quotes, orders, invoices, payments = [], [], [], []
    quote_count: dict[str, int] = {}
    d = START
    while d <= as_of:
        for i in range(1, quotes_on(d) + 1):
            res = simulate_quote(d, i, customers, cust_dates, reps_by_branch, quote_count)
            if res is None:
                continue
            q, o, invs, pays = res
            # ---- reveal only what has happened by as_of ----
            if q["decision_date"] <= as_of:
                q["status"] = q["outcome"]
            else:
                q["status"], q["decision_date"], q["lost_reason"] = "Open", None, None
            quotes.append(q)
            if o and o["order_date"] <= as_of:
                cancelled = o["cancelled"] if o["cancelled"] and o["cancelled"] <= as_of else None
                delivered = o["delivered"] if not o["cancelled"] and o["delivered"] <= as_of else None
                handover = o["handover"] if delivered and o["handover"] <= as_of else None
                status = "Cancelled" if cancelled else "Handed over" if handover else "Delivered" if delivered else "Booked"
                orders.append({**{k: v for k, v in o.items() if k not in ("delivered", "handover", "cancelled")},
                               "delivered_date": delivered, "handover_date": handover,
                               "cancelled_date": cancelled, "status": status})
                invoices += [x for x in invs if x["invoice_date"] <= as_of]
                payments += [x for x in pays if x["payment_date"] <= as_of]
        d += timedelta(days=1)

    q_df = pd.DataFrame(quotes)
    used_c = set(q_df["customer_id"])
    used_r = set(q_df["rep_id"])
    return {
        "dim_branch": pd.DataFrame([b[:4] for b in BRANCHES], columns=["branch_id", "branch", "region", "state"]),
        "dim_sales_rep": pd.DataFrame([dict(rep_id=r.rep_id, rep_name=r.name, branch_id=r.branch_id,
                                            joined_on=r.joined, left_on=r.left if r.left and r.left <= as_of else None)
                                       for r in reps if r.rep_id in used_r]),
        "dim_customer": pd.DataFrame([dict(customer_id=c.customer_id, customer_name=c.name, segment=c.segment,
                                           branch_id=c.branch_id, credit_days=c.credit_days, acquired_on=c.acquired)
                                      for c in customers if c.customer_id in used_c]),
        "dim_product": pd.DataFrame([dict(product_id=p[0], product_name=p[1], category=p[2], base_price=p[3])
                                     for p in PRODUCTS]),
        "fact_quote": q_df[["quote_id", "quote_date", "customer_id", "rep_id", "product_id", "qty", "list_value",
                            "discount_pct", "quote_value", "valid_till", "status", "decision_date", "lost_reason"]],
        "fact_sales_order": pd.DataFrame(orders),
        "fact_invoice": pd.DataFrame(invoices),
        "fact_payment": pd.DataFrame(payments),
    }


TABLE_ORDER = ["dim_branch", "dim_sales_rep", "dim_customer", "dim_product",
               "fact_quote", "fact_sales_order", "fact_invoice", "fact_payment"]


# Primary key and the columns the simulator may change later, per table.
# Invoices and payments are immutable once written.
UPSERT = {
    "dim_branch":       ("branch_id",   []),
    "dim_sales_rep":    ("rep_id",      ["left_on"]),
    "dim_customer":     ("customer_id", []),
    "dim_product":      ("product_id",  []),
    "fact_quote":       ("quote_id",    ["status", "decision_date", "lost_reason"]),
    "fact_sales_order": ("order_id",    ["delivered_date", "handover_date", "cancelled_date", "status"]),
    "fact_invoice":     ("invoice_id",  []),
    "fact_payment":     ("payment_id",  []),
}


def load_postgres(dsn: str, data: dict[str, pd.DataFrame], as_of: date, schema_sql: str, reset: bool) -> None:
    """Add-only load: insert new rows, update only simulator-owned rows whose values changed.
    Portal / imported rows (source <> 'simulator') are never modified. One transaction."""
    import psycopg
    with psycopg.connect(dsn) as conn:
        with conn.cursor() as cur:
            cur.execute(schema_sql)
            cur.execute("SET LOCAL app.actor = 'simulator'")
            if reset:
                cur.execute("SELECT count(*) FROM fact_quote WHERE source <> 'simulator'")
                if cur.fetchone()[0]:
                    raise SystemExit("Refusing --reset: the database holds portal/imported records.")
                cur.execute("TRUNCATE audit_log, meta_refresh, " + ", ".join(reversed(TABLE_ORDER)))
            cur.execute("SELECT max(as_of_date) FROM meta_refresh")
            last = cur.fetchone()[0]
            if last and as_of < last:
                raise SystemExit(f"Data already loaded up to {last}; refusing to go back to {as_of}. "
                                 "Use --csv to look at past dates, or --reset on a dev database.")
            for t in TABLE_ORDER:
                df = data[t]
                pk, mutable = UPSERT[t]
                cols = list(df.columns)
                col_list = ", ".join(cols)
                cur.execute(f"CREATE TEMP TABLE stg_{t} (LIKE {t} INCLUDING DEFAULTS) ON COMMIT DROP")
                with cur.copy(f"COPY stg_{t} ({col_list}) FROM STDIN WITH (FORMAT csv)") as cp:
                    buf = io.StringIO()
                    df.to_csv(buf, index=False, header=False, date_format="%Y-%m-%d")
                    cp.write(buf.getvalue())
                if mutable:
                    sets = ", ".join(f"{c} = EXCLUDED.{c}" for c in mutable) + ", updated_at = now()"
                    old = ", ".join(f"{t}.{c}" for c in mutable)
                    new = ", ".join(f"EXCLUDED.{c}" for c in mutable)
                    conflict = (f"DO UPDATE SET {sets} WHERE {t}.source = 'simulator' "
                                f"AND ROW({old}) IS DISTINCT FROM ROW({new})")
                else:
                    conflict = "DO NOTHING"
                cur.execute(f"INSERT INTO {t} ({col_list}) SELECT {col_list} FROM stg_{t} "
                            f"ON CONFLICT ({pk}) {conflict} RETURNING (xmax = 0)")
                flags = [r[0] for r in cur.fetchall()]
                print(f"  {t:18s} +{sum(flags):>6,d} new  ~{len(flags) - sum(flags):>5,d} updated")
            cur.execute("INSERT INTO meta_refresh SELECT now(), %s, "
                        "(SELECT count(*) FROM fact_quote), (SELECT count(*) FROM fact_sales_order), "
                        "(SELECT count(*) FROM fact_invoice), (SELECT count(*) FROM fact_payment)", (as_of,))
        conn.commit()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--as-of", type=date.fromisoformat, default=datetime.now(IST).date())
    ap.add_argument("--dsn", default=os.environ.get("DATABASE_URL"))
    ap.add_argument("--csv", help="write CSVs to this folder instead of loading Postgres")
    ap.add_argument("--reset", action="store_true", help="dev only: empty the tables first (refused if portal data exists)")
    a = ap.parse_args()

    data = build(a.as_of)
    print(f"Simulated up to {a.as_of}: " + ", ".join(f"{t} {len(data[t]):,}" for t in TABLE_ORDER[4:]))

    if a.csv:
        os.makedirs(a.csv, exist_ok=True)
        for t, df in data.items():
            df.to_csv(os.path.join(a.csv, f"{t}.csv"), index=False)
    elif a.dsn:
        here = os.path.dirname(os.path.abspath(__file__))
        sql_dir = os.path.join(here, "..", "sql")
        schema = open(os.path.join(sql_dir, "schema.sql")).read()
        load_postgres(a.dsn, data, a.as_of, schema, a.reset)
        views = open(os.path.join(sql_dir, "views.sql")).read()
        import psycopg
        with psycopg.connect(a.dsn) as conn:
            conn.execute(views)
        print(f"Loaded into Postgres as of {a.as_of}")
    else:
        print("No --dsn / DATABASE_URL or --csv given; nothing written.")


if __name__ == "__main__":
    main()
