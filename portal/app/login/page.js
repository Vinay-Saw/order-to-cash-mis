import { redirect } from "next/navigation";
import { login } from "@/app/actions";
import { getUser } from "@/lib/auth";
import { Brand, Footer } from "@/components/Shell";

export const metadata = { title: "Log in — Ascend Lifts O2C portal" };

export default async function LoginPage({ searchParams }) {
  if (await getUser()) redirect("/");
  const sp = await searchParams;
  return (
    <div className="login-wrap">
      <header className="topbar"><div className="topbar-inner"><Brand /></div></header>
      <div className="login-center">
      <div className="card login">
        <h1 style={{ fontSize: 28 }}>Log in</h1>
        <p className="sub">Quotes → sales orders → milestone invoices → payments, on a live Postgres database.
          Every record you create shows up in the dashboards on the next refresh.</p>
        {sp?.error && <div className="flash error">{sp.error}</div>}
        <form action={login} className="form-grid" style={{ gridTemplateColumns: "1fr" }}>
          <div className="field"><label htmlFor="email">Email</label>
            <input id="email" name="email" type="email" defaultValue="admin@ascend.demo" required /></div>
          <div className="field"><label htmlFor="password">Password</label>
            <input id="password" name="password" type="password" defaultValue="Demo@2026" required /></div>
          <button type="submit">Log in</button>
        </form>
        <div className="demo">
          <b>Demo logins</b> (password <code>Demo@2026</code>):<br />
          <code>admin@ascend.demo</code> — everything<br />
          <code>sales@ascend.demo</code> — customers &amp; quotes<br />
          <code>accounts@ascend.demo</code> — deliveries, invoices &amp; payments<br />
          <code>viewer@ascend.demo</code> — read only
        </div>
        <p className="note" style={{ marginTop: 14 }}>Portfolio project by Vinay Kumar Saw. The company and all data are fictional.</p>
      </div>
      </div>
      <Footer />
    </div>
  );
}
