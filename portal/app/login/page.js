import { redirect } from "next/navigation";
import { login } from "@/app/actions";
import { getUser } from "@/lib/auth";
import { Brand, Footer } from "@/components/Shell";

export const metadata = { title: "Log in — Ascend Lifts O2C portal" };

// Public demo accounts (already listed on this page before). Viewer first: the safest way to look around.
const DEMO_PASSWORD = "Demo@2026";
const DEMO_ROLES = [
  ["viewer@ascend.demo", "Viewer", "Read-only: look around safely"],
  ["sales@ascend.demo", "Sales", "Customers and quotes"],
  ["accounts@ascend.demo", "Accounts", "Deliveries, invoices and payments"],
  ["admin@ascend.demo", "Admin", "Everything, to try the full flow"],
];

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
        {sp?.error && <div className="flash error" role="alert">{sp.error}</div>}
        <h2 style={{ fontSize: 16, margin: "4px 0 10px" }}>Explore with a demo login</h2>
        <div className="demo-roles">
          {DEMO_ROLES.map(([email, label, what]) => (
            <form key={email} action={login}>
              <input type="hidden" name="email" value={email} />
              <input type="hidden" name="password" value={DEMO_PASSWORD} />
              <button type="submit" className={email.startsWith("viewer") ? "" : "ghost"}>
                {label}<span className="note">{what}</span>
              </button>
            </form>
          ))}
        </div>
        <p className="note">Demo data is shared by everyone who visits, so other people may see what you create.</p>

        <details className="manual-login">
          <summary>Log in with an email and password</summary>
          <form action={login} className="form-grid" style={{ gridTemplateColumns: "1fr", marginTop: 12 }}>
            <div className="field"><label htmlFor="email">Email</label>
              <input id="email" name="email" type="email" autoComplete="username" required /></div>
            <div className="field"><label htmlFor="password">Password</label>
              <input id="password" name="password" type="password" autoComplete="current-password" required /></div>
            <button type="submit">Log in</button>
          </form>
          <p className="note">Every demo login uses the password <code>{DEMO_PASSWORD}</code>.</p>
        </details>
        <p className="note" style={{ marginTop: 14 }}>Portfolio project by Vinay Kumar Saw. The company and all data are fictional.</p>
      </div>
      </div>
      <Footer />
    </div>
  );
}
