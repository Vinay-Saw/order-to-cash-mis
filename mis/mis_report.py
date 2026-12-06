"""
Daily MIS email for the Order-to-Cash project.

Reads the reporting views, asks an LLM for a short "what needs attention" commentary
(falls back to rule-based bullets if no API key or the call fails), and emails an HTML report.

Environment (GitHub Actions secrets):
  DATABASE_URL        Postgres connection string (Neon)
  GEMINI_API_KEY      optional - free-tier Google AI Studio key for the commentary
  GEMINI_MODEL        optional - defaults to gemini-2.5-flash
  GMAIL_USER          sender Gmail address
  GMAIL_APP_PASSWORD  16-character Gmail app password (not the normal password)
  MIS_TO              comma-separated recipients

Usage:
  python mis_report.py                 # build and send
  python mis_report.py --preview out.html   # build only, write HTML, send nothing
"""
from __future__ import annotations

import argparse
import json
import os
import smtplib
import urllib.request
from datetime import date
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

import psycopg
from psycopg.rows import dict_row


# ------------------------------------------------------------------ data
def fetch(dsn: str) -> dict:
    with psycopg.connect(dsn, row_factory=dict_row) as conn:
        q = lambda sql: conn.execute(sql).fetchall()
        kpi = q("SELECT * FROM v_daily_mis")[0]
        d = kpi["as_of_date"]
        return {
            "kpi": kpi,
            "mtd_last_year": q(f"""
                SELECT coalesce(sum(order_value),0) AS booked,
                       (SELECT coalesce(sum(amount),0) FROM fact_payment
                         WHERE payment_date BETWEEN date_trunc('month', date '{d}' - interval '1 year')
                                                AND date '{d}' - interval '1 year') AS collected
                FROM fact_sales_order
                WHERE status <> 'Cancelled'
                  AND order_date BETWEEN date_trunc('month', date '{d}' - interval '1 year')
                                     AND date '{d}' - interval '1 year'""")[0],
            "ageing": q("""
                SELECT ageing_bucket, round(sum(outstanding)) AS amount
                FROM v_invoices_ar WHERE ageing_bucket <> 'Paid'
                GROUP BY 1 ORDER BY array_position(ARRAY['Not due','1-30','31-60','61-90','90+'], ageing_bucket)"""),
            "chase": q("""
                SELECT customer_name, branch, round(sum(outstanding)) AS overdue, max(days_overdue) AS oldest_days
                FROM v_invoices_ar WHERE ageing_bucket NOT IN ('Paid','Not due')
                GROUP BY 1, 2 ORDER BY sum(outstanding) DESC LIMIT 5"""),
            "new_90": q(f"""
                SELECT count(*) AS n, coalesce(round(sum(outstanding)),0) AS amount
                FROM v_invoices_ar
                WHERE ageing_bucket = '90+' AND date '{d}' - due_date = 91"""),
            "late_deliveries": q("""
                SELECT order_id, customer_name, branch, product_name,
                       (SELECT max(as_of_date) FROM meta_refresh) - promised_delivery_date AS days_late
                FROM v_orders WHERE is_overdue_delivery = 1
                ORDER BY days_late DESC LIMIT 5"""),
            "branch_mtd": q(f"""
                SELECT branch, sum(bookings) AS booked, sum(collections) AS collected
                FROM v_monthly_kpi WHERE month = date_trunc('month', date '{d}')::date
                GROUP BY 1 ORDER BY booked DESC"""),
            "big_wins": q(f"""
                SELECT customer_name, branch, product_name, qty, order_value, rep_name
                FROM v_orders WHERE order_date = date '{d}' ORDER BY order_value DESC LIMIT 3"""),
        }


# ------------------------------------------------------------------ formatting helpers
def inr(x) -> str:
    """Indian-style short money: 1.25 Cr / 48.3 L / 52,000."""
    x = float(x or 0)
    if abs(x) >= 1e7:
        return f"₹{x / 1e7:,.2f} Cr"
    if abs(x) >= 1e5:
        return f"₹{x / 1e5:,.1f} L"
    return f"₹{x:,.0f}"


def pct_change(now, before) -> str:
    now, before = float(now or 0), float(before or 0)
    if before == 0:
        return "n/a"
    return f"{(now / before - 1) * 100:+.0f}%"


# ------------------------------------------------------------------ commentary
def rule_based(data: dict) -> list[str]:
    k = data["kpi"]
    out = []
    if data["new_90"][0]["n"]:
        out.append(f"{data['new_90'][0]['n']} invoice(s) crossed 90 days overdue today "
                   f"({inr(data['new_90'][0]['amount'])}).")
    if data["chase"]:
        c = data["chase"][0]
        out.append(f"Top collection call: {c['customer_name']} ({c['branch']}) — {inr(c['overdue'])} overdue, "
                   f"oldest {c['oldest_days']} days.")
    out.append(f"90+ overdue is {inr(k['overdue_90_plus'])} of {inr(k['total_receivables'])} receivables "
               f"({100 * float(k['overdue_90_plus']) / max(float(k['total_receivables']), 1):.0f}%).")
    if k["deliveries_overdue"]:
        out.append(f"{k['deliveries_overdue']} orders are past their promised delivery date.")
    ly = data["mtd_last_year"]
    out.append(f"Bookings MTD {inr(k['booked_mtd'])} ({pct_change(k['booked_mtd'], ly['booked'])} vs same period last year).")
    return out


def ai_commentary(data: dict) -> list[str] | None:
    key = os.environ.get("GEMINI_API_KEY")
    if not key:
        return None
    model = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")
    facts = json.dumps(data, default=str)
    prompt = (
        "You are the MIS analyst of an Indian elevator company. From the JSON below, write exactly 5 short "
        "bullet points for the sales head and accounts head. Lead with exceptions that need action today "
        "(collections to chase, invoices newly 90+ overdue, late deliveries), then performance vs last year. "
        "Use Indian number style (lakh/crore, ₹). Only use numbers present in the data; do not invent anything. "
        "Return plain text, one bullet per line, no markdown symbols.\n\n" + facts
    )
    body = json.dumps({"contents": [{"parts": [{"text": prompt}]}]}).encode()
    req = urllib.request.Request(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        data=body, headers={"Content-Type": "application/json", "x-goog-api-key": key})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            text = json.load(r)["candidates"][0]["content"]["parts"][0]["text"]
        lines = [l.strip(" -•*\t") for l in text.splitlines() if l.strip(" -•*\t")]
        return lines[:6] or None
    except Exception as e:  # network, quota, model name - never block the report
        print(f"AI commentary skipped: {e}")
        return None


# ------------------------------------------------------------------ HTML
def build_html(data: dict, bullets: list[str], ai_used: bool) -> str:
    k = data["kpi"]
    ly = data["mtd_last_year"]
    d: date = k["as_of_date"]

    def tile(label, value, sub=""):
        return (f'<td style="padding:12px 14px;background:#f5f7fb;border-radius:8px;width:25%;vertical-align:top">'
                f'<div style="font-size:12px;color:#5b6475">{label}</div>'
                f'<div style="font-size:20px;font-weight:700;color:#0f1b3d;margin-top:4px">{value}</div>'
                f'<div style="font-size:11px;color:#5b6475;margin-top:2px">{sub}</div></td>')

    def table(headers, rows):
        th = "".join(f'<th style="text-align:left;padding:6px 8px;border-bottom:2px solid #dde2ec;font-size:12px;color:#5b6475">{h}</th>' for h in headers)
        tr = "".join("<tr>" + "".join(f'<td style="padding:6px 8px;border-bottom:1px solid #eef1f6;font-size:13px">{c}</td>' for c in r) + "</tr>" for r in rows)
        return f'<table style="border-collapse:collapse;width:100%">{"<tr>" + th + "</tr>"}{tr}</table>'

    gap = '<td style="width:8px"></td>'
    tiles1 = (tile("Quotes sent", f"{k['quotes_today']}", inr(k["quoted_value_today"])) + gap +
              tile("Orders booked", f"{k['orders_today']}", inr(k["booked_today"])) + gap +
              tile("Collected", inr(k["collected_today"]), "today") + gap +
              tile("Open pipeline", inr(k["open_pipeline"]), "quotes awaiting decision"))
    tiles2 = (tile("Bookings MTD", inr(k["booked_mtd"]), f"{pct_change(k['booked_mtd'], ly['booked'])} vs last year") + gap +
              tile("Collections MTD", inr(k["collected_mtd"]), f"{pct_change(k['collected_mtd'], ly['collected'])} vs last year") + gap +
              tile("Receivables", inr(k["total_receivables"]), f"90+ overdue: {inr(k['overdue_90_plus'])}") + gap +
              tile("Late deliveries", f"{k['deliveries_overdue']}", "past promised date"))

    li = "".join(f'<li style="margin-bottom:6px">{b}</li>' for b in bullets)
    src = "AI-written from today's numbers" if ai_used else "Auto-generated from today's numbers"
    ageing = table(["Bucket", "Outstanding"], [(a["ageing_bucket"], inr(a["amount"])) for a in data["ageing"]])
    chase = table(["Customer", "Branch", "Overdue", "Oldest (days)"],
                  [(c["customer_name"], c["branch"], inr(c["overdue"]), c["oldest_days"]) for c in data["chase"]])
    late = table(["Order", "Customer", "Branch", "Product", "Days late"],
                 [(o["order_id"], o["customer_name"], o["branch"], o["product_name"], o["days_late"]) for o in data["late_deliveries"]])
    branch = table(["Branch", "Booked MTD", "Collected MTD"],
                   [(b["branch"], inr(b["booked"]), inr(b["collected"])) for b in data["branch_mtd"]])
    h = lambda t: f'<h3 style="font-size:15px;color:#0f1b3d;margin:24px 0 8px">{t}</h3>'

    return f"""<!DOCTYPE html><html><body style="margin:0;background:#eef1f6;font-family:Segoe UI,Arial,sans-serif;color:#1d2433">
<div style="max-width:720px;margin:0 auto;background:#fff;padding:24px 28px">
  <div style="font-size:12px;color:#5b6475">Ascend Lifts &amp; Escalators · Daily MIS</div>
  <h2 style="margin:4px 0 16px;color:#0f1b3d">Order-to-Cash report — {d:%a, %d %b %Y}</h2>
  <table style="width:100%;border-collapse:separate"><tr>{tiles1}</tr></table>
  <div style="height:8px"></div>
  <table style="width:100%;border-collapse:separate"><tr>{tiles2}</tr></table>
  {h("What needs attention")}
  <ul style="padding-left:18px;margin:0;font-size:14px;line-height:1.45">{li}</ul>
  <div style="font-size:11px;color:#8a93a6;margin-top:4px">{src}</div>
  {h("Customers to call today")}{chase}
  {h("Receivables ageing")}{ageing}
  {h("Deliveries past promised date")}{late}
  {h("Branches — month to date")}{branch}
  <p style="font-size:11px;color:#8a93a6;margin-top:28px">Portfolio project by Vinay Kumar Saw · all data is synthetic ·
  generated automatically by GitHub Actions from a Neon Postgres database.</p>
</div></body></html>"""


# ------------------------------------------------------------------ send
def send(html: str, subject: str) -> None:
    user, pwd = os.environ["GMAIL_USER"], os.environ["GMAIL_APP_PASSWORD"]
    to = [x.strip() for x in os.environ["MIS_TO"].split(",") if x.strip()]
    msg = MIMEMultipart("alternative")
    msg["Subject"], msg["From"], msg["To"] = subject, f"O2C MIS Bot <{user}>", ", ".join(to)
    msg.attach(MIMEText(html, "html", "utf-8"))
    with smtplib.SMTP_SSL("smtp.gmail.com", 465) as s:
        s.login(user, pwd)
        s.sendmail(user, to, msg.as_string())
    print(f"Sent to {len(to)} recipient(s)")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dsn", default=os.environ.get("DATABASE_URL"))
    ap.add_argument("--preview", help="write the HTML here instead of sending")
    a = ap.parse_args()

    data = fetch(a.dsn)
    bullets = ai_commentary(data)
    ai_used = bullets is not None
    bullets = bullets or rule_based(data)
    html = build_html(data, bullets, ai_used)
    k = data["kpi"]
    subject = (f"Daily MIS {k['as_of_date']:%d %b}: booked {inr(k['booked_today'])}, "
               f"collected {inr(k['collected_today'])}, 90+ overdue {inr(k['overdue_90_plus'])}")
    if a.preview:
        open(a.preview, "w", encoding="utf-8").write(html)
        print(subject)
    else:
        send(html, subject)


if __name__ == "__main__":
    main()
