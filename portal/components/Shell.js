import Link from "next/link";
import { requireUser, can } from "@/lib/auth";
import NavLinks from "@/components/NavLinks";

export function Brand({ subtitle = "ORDER-TO-CASH PORTAL" }) {
  return (
    <Link href="/" className="brand">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/logo.png" alt="" />
      <b>Ascend Lifts</b>
      <span>{subtitle}</span>
    </Link>
  );
}

/**
 * The Looker Studio report link from NEXT_PUBLIC_DASHBOARD_URL, made account-independent:
 * a link copied from the browser carries the author's Google account slot (/u/6/), which opens the wrong account,
 * or fails, for anyone signed in to fewer Google accounts. The plain /reporting/<id> form works for everyone.
 */
export function dashboardUrl(raw = process.env.NEXT_PUBLIC_DASHBOARD_URL) {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.hostname === "datastudio.google.com") u.hostname = "lookerstudio.google.com";
    u.pathname = u.pathname.replace(/^\/u\/\d+(?=\/)/, "");
    u.searchParams.delete("authuser");
    return u.toString();
  } catch {
    return raw;
  }
}

export function Footer() {
  return (
    <footer className="footer">
      <span>Synthetic data • Ascend Lifts Order-to-Cash MIS</span>
      <span>Portfolio project by Vinay Kumar Saw</span>
    </footer>
  );
}

export default async function Shell({ children }) {
  const user = await requireUser();
  const initials = (user.name || user.email).split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Brand />
          <NavLinks user={{ name: user.name, role: user.role, initials }} />
        </div>
      </header>
      <div className="subbar">
        <div className="subbar-inner">
          {can(user, "quotes") && <Link className="btn" href="/quotes/new">+ New quote</Link>}
          {dashboardUrl() && (
            <a className="btn ghost" href={dashboardUrl()} target="_blank" rel="noreferrer">
              Open Looker Studio report <span aria-hidden="true">↗</span><span className="sr-only"> (opens in a new tab)</span>
            </a>
          )}
          <span className="spacer" />
          <span className="hide-sm">Logged in as {user.email} · live Postgres · all data is synthetic</span>
        </div>
      </div>
      <main>{children}</main>
      <Footer />
    </>
  );
}

/** KPI card in the dashboard style: icon tile, label, value, optional sub-line. */
export function Kpi({ icon, label, value, sub, teal }) {
  return (
    <div className={`tile${teal ? " teal" : ""}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {icon && <img src={`/icons/${icon}.png`} alt="" />}
      <div><div className="k">{label}</div><div className="v">{value}</div>{sub && <div className="s">{sub}</div>}</div>
    </div>
  );
}

export function PageHead({ title, sub, children }) {
  return (
    <div className="page-head">
      <div><h1>{title}</h1>{sub && <p className="sub">{sub}</p>}</div>
      {children && <><span className="spacer" />{children}</>}
    </div>
  );
}

export function Flash({ searchParams }) {
  if (searchParams?.error) return <div className="flash error" id="form-error" role="alert">{searchParams.error}</div>;
  if (searchParams?.ok) return <div className="flash ok" role="status">{searchParams.ok}</div>;
  return null;
}

export function Pill({ children, tone }) {
  return <span className={`pill ${tone || "grey"}`}>{children}</span>;
}

export function Source({ source }) {
  return source && source !== "simulator" ? <span className="tag">{source}</span> : null;
}
