import { getUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { EXPORTS } from "@/lib/exports";
import { toCsv, toXlsx } from "@/lib/sheets";

export const dynamic = "force-dynamic";

export async function GET(request, { params }) {
  const user = await getUser();
  if (!user) return new Response("Please log in.", { status: 401 });
  const { entity } = await params;
  const def = EXPORTS[entity];
  if (!def) return new Response("Unknown export.", { status: 404 });

  const sp = new URL(request.url).searchParams;
  const rows = await query(def.sql, def.params(sp));
  const stamp = new Date().toISOString().slice(0, 10);
  const base = `ascend-${entity}-${stamp}`;

  if (sp.get("format") === "csv") {
    return new Response(toCsv(def.columns, rows), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${base}.csv"` },
    });
  }
  const buf = await toXlsx([{ name: def.title, columns: def.columns, rows,
    note: rows.length === 20000 ? "Capped at 20,000 rows. Narrow the filters to export the rest." : undefined }]);
  return new Response(buf, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${base}.xlsx"`,
    },
  });
}
