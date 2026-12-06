export default function ExportLinks({ entity, searchParams }) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(searchParams || {})) {
    if (v && !["ok", "error"].includes(k)) qs.set(k, String(v));
  }
  const base = `/api/export/${entity}?${qs.toString()}`;
  return (
    <span className="row" style={{ gap: 8 }}>
      <a className="btn ghost" href={base}>Export Excel</a>
      <a className="btn ghost" href={`${base}${qs.toString() ? "&" : ""}format=csv`}>CSV</a>
    </span>
  );
}
