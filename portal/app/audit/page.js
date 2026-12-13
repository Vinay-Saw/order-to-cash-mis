import Link from "next/link";
import Shell from "@/components/Shell";
import { TableWrap } from "@/components/Table";
import { describeChange, recordHref } from "@/lib/audit";
import { query } from "@/lib/db";
import { dt } from "@/lib/format";

export const dynamic = "force-dynamic";

function changes(oldRow, newRow) {
  if (!oldRow) return "created";
  const skip = new Set(["updated_at"]);
  return Object.keys(newRow || {})
    .filter((k) => !skip.has(k) && JSON.stringify(oldRow[k]) !== JSON.stringify(newRow[k]))
    .map((k) => `${k}: ${oldRow[k] ?? "—"} → ${newRow[k] ?? "—"}`)
    .join(" · ");
}

export default async function Audit({ searchParams }) {
  const sp = await searchParams;
  const who = sp?.who === "all" ? "all" : "people";
  const rows = await query(`
    SELECT audit_id, changed_at, changed_by, table_name, record_id, action, old_row, new_row
    FROM audit_log WHERE ($1 = 'all' OR changed_by <> 'simulator')
    ORDER BY audit_id DESC LIMIT 200`, [who]);
  return (
    <Shell>
      <h1>Audit log</h1>
      <p className="sub">A database trigger writes every change. Apps can't write or edit this log directly.
        {" "}{who === "all" ? <a href="/audit">Show people only</a> : <a href="/audit?who=all">Include simulator updates</a>}</p>
      <TableWrap label="Audit log">
      <table>
        <thead><tr><th>When</th><th>Who</th><th>Event</th><th>Record</th><th>Change</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.audit_id}>
              <td>{dt(r.changed_at)}</td><td>{r.changed_by}</td>
              <td>{describeChange(r.table_name, r.action)}<br /><span className="note">{r.action.toLowerCase()} {r.table_name}</span></td>
              <td>{recordHref(r.table_name, r.record_id) ? <Link href={recordHref(r.table_name, r.record_id)}>{r.record_id}</Link> : r.record_id}</td>
              <td style={{ fontSize: 12 }}>{r.action === "INSERT" ? "created" : changes(r.old_row, r.new_row)}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={5} className="note">No changes yet.</td></tr>}
        </tbody>
      </table>
      </TableWrap>
    </Shell>
  );
}
