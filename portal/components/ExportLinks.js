export default function ExportLinks({ entity, searchParams }) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(searchParams || {})) {
    if (v && !["ok", "error", "field", "page"].includes(k)) qs.set(k, String(v));
  }
  const base = `/api/export/${entity}?${qs.toString()}`;
  return (
    <span className="row" style={{ gap: 8 }}>
      <span className="note">Exports every matching row, not just this page:</span>
      <a className="btn ghost" href={base}>Excel</a>
      <a className="btn ghost" href={`${base}${qs.toString() ? "&" : ""}format=csv`}>CSV</a>
    </span>
  );
}
