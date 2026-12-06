import Link from "next/link";
import { requireUser, can } from "@/lib/auth";
import { logout } from "@/app/actions";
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
          <NavLinks />
          <div className="userbox">
            <div className="avatar">{initials}</div>
            <div><b>{user.name}</b>{user.role}</div>
            <form action={logout}><button type="submit">Log out</button></form>
          </div>
        </div>
      </header>
      <div className="subbar">
        <div className="subbar-inner">
          {can(user, "quotes") && <Link className="btn" href="/quotes/new">+ New quote</Link>}
          <a className="btn ghost" href={process.env.NEXT_PUBLIC_DASHBOARD_URL || "#"} target="_blank" rel="noreferrer">Live dashboard ↗</a>
          <span className="spacer" />
          <span>Logged in as {user.email} · live Postgres · all data is synthetic</span>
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
  if (searchParams?.error) return <div className="flash error">{searchParams.error}</div>;
  if (searchParams?.ok) return <div className="flash ok">{searchParams.ok}</div>;
  return null;
}

export function Pill({ children, tone }) {
  return <span className={`pill ${tone || "grey"}`}>{children}</span>;
}

export function Source({ source }) {
  return source && source !== "simulator" ? <span className="tag">{source}</span> : null;
}
