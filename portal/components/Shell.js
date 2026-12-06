import Link from "next/link";
import { requireUser, can } from "@/lib/auth";
import { logout } from "@/app/actions";

export default async function Shell({ children }) {
  const user = await requireUser();
  return (
    <div className="shell">
      <nav className="side">
        <div className="brand">Ascend Lifts<small>Order-to-Cash portal · demo</small></div>
        <div className="sep" />
        <Link href="/">Overview</Link>
        <Link href="/customers">Customers</Link>
        <Link href="/quotes">Quotes</Link>
        <Link href="/orders">Sales orders</Link>
        <Link href="/invoices">Invoices &amp; receipts</Link>
        <Link href="/import">Bulk import</Link>
        <Link href="/audit">Audit log</Link>
        <div className="sep" />
        {can(user, "quotes") && <Link href="/quotes/new">+ New quote</Link>}
        <a href={process.env.NEXT_PUBLIC_DASHBOARD_URL || "#"} target="_blank" rel="noreferrer">Live dashboard ↗</a>
        <div className="who">
          <b>{user.name}</b>
          {user.email} · {user.role}
          <form action={logout}><button type="submit">Log out</button></form>
        </div>
      </nav>
      <main>{children}</main>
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
