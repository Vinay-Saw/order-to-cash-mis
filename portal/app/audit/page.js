import Link from "next/link";
import Shell from "@/components/Shell";
import { TableWrap, Pager, pageOf, PAGE_SIZE } from "@/components/Table";
import { describeChange, recordHref } from "@/lib/audit";
import { query, one } from "@/lib/db";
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

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "");

export default async function Audit({ searchParams }) {
  const sp = await searchParams;
  const who = sp?.who === "all" ? "all" : "people";
  const actor = (sp?.actor || "").trim();
  const event = (sp?.event || "").trim();               // "table_name:ACTION"
  const record = (sp?.record || "").trim();
  const from = isDate(sp?.from) ? sp.from : "";
  const to = isDate(sp?.to) ? sp.to : "";
  const [evTable = "", evAction = ""] = event.split(":");
  const { page, offset } = pageOf(sp);

  // Dates are compared in India time, the same day the "When" column shows.
  const where = `
    WHERE ($1 = 'all' OR changed_by <> 'simulator')
      AND ($2 = '' OR changed_by = $2)
      AND ($3 = '' OR (table_name = $3 AND action = $4))
      AND ($5 = '' OR record_id ILIKE $5 || '%')
      AND ($6::date IS NULL OR (changed_at AT TIME ZONE 'Asia/Kolkata')::date >= $6::date)
      AND ($7::date IS NULL OR (changed_at AT TIME ZONE 'Asia/Kolkata')::date <= $7::date)`;
  const params = [who, actor, evTable, evAction, record, from || null, to || null];
  const total = (await one(`SELECT count(*) AS n FROM audit_log ${where}`, params)).n;
  const rows = await query(`
    SELECT audit_id, changed_at, changed_by, table_name, record_id, action, old_row, new_row
    FROM audit_log ${where}
    ORDER BY audit_id DESC LIMIT ${PAGE_SIZE} OFFSET $8`, [...params, offset]);

  // Choices for the filters, from what the log actually holds.
  const actors = await query(`
    SELECT DISTINCT changed_by FROM audit_log WHERE ($1 = 'all' OR changed_by <> 'simulator') ORDER BY changed_by`, [who]);
  const events = (await query(`SELECT DISTINCT table_name, action FROM audit_log ORDER BY table_name, action`))
    .map((e) => ({ value: `${e.table_name}:${e.action}`, label: describeChange(e.table_name, e.action) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const filtered = actor || event || record || from || to;
  const clearHref = who === "all" ? "/audit?who=all" : "/audit";

  return (
    <Shell>
      <h1>Audit log</h1>
      <p className="sub">A database trigger writes every change. Apps can&apos;t write or edit this log directly.</p>

      <form className="card" role="search" aria-label="Filter the audit log" style={{ marginBottom: 12 }}>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="f-from">From date</label>
            <input id="f-from" name="from" type="date" defaultValue={from} max={to || undefined} />
          </div>
          <div className="field">
            <label htmlFor="f-to">To date</label>
            <input id="f-to" name="to" type="date" defaultValue={to} min={from || undefined} />
          </div>
          <div className="field">
            <label htmlFor="f-actor">Who</label>
            <select id="f-actor" name="actor" defaultValue={actor}>
              <option value="">Anyone</option>
              {actors.map((a) => <option key={a.changed_by} value={a.changed_by}>{a.changed_by}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="f-event">Event</label>
            <select id="f-event" name="event" defaultValue={event}>
              <option value="">Any event</option>
              {events.map((e) => <option key={e.value} value={e.value}>{e.label}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="f-record">Record ID</label>
            <input id="f-record" name="record" type="search" defaultValue={record} placeholder="e.g. SOP000001" aria-describedby="record-hint" />
            <span id="record-hint" className="note">Matches IDs that start with this.</span>
          </div>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <label className="row" style={{ margin: 0, gap: 6 }}>
            <input type="checkbox" name="who" value="all" defaultChecked={who === "all"} /> Include simulator updates
          </label>
          <span className="spacer" />
          {filtered && <Link href={clearHref}>Clear filters</Link>}
          <button className="ghost" type="submit">Filter</button>
        </div>
      </form>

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
          {rows.length === 0 && <tr><td colSpan={5} className="note">{filtered ? "No changes match these filters." : "No changes yet."}</td></tr>}
        </tbody>
      </table>
      </TableWrap>
      <Pager path="/audit" searchParams={sp} page={page} total={total} noun="changes" />
    </Shell>
  );
}
