import { getUser } from "@/lib/auth";
import { pool } from "@/lib/db";
import { IMPORTERS } from "@/lib/importers";
import { toXlsx } from "@/lib/sheets";

export const dynamic = "force-dynamic";

export async function GET(_request, { params }) {
  const user = await getUser();
  if (!user) return new Response("Please log in.", { status: 401 });
  const { entity } = await params;
  const imp = IMPORTERS[entity];
  if (!imp) return new Response("Unknown template.", { status: 404 });

  const client = await pool.connect();
  let ref;
  try { ref = await imp.reference(client); } finally { client.release(); }

  const buf = await toXlsx([
    { name: "Import", columns: imp.columns.map((c) => ({ key: c, header: c, width: 24 })), rows: imp.example,
      note: `Replace the example rows with your data. Keep the header row. ${imp.help}` },
    { name: "Reference", columns: ref.columns.map((c, i) => ({ key: c || `blank${i}`, header: c, width: c ? 22 : 3 })), rows: ref.rows, note: ref.note },
  ]);
  return new Response(buf, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="ascend-${entity}-import-template.xlsx"`,
    },
  });
}
