"use server";

import { revalidatePath } from "next/cache";
import { pool, tx } from "@/lib/db";
import { requireArea } from "@/lib/auth";
import { readUpload } from "@/lib/sheets";
import { IMPORTERS } from "@/lib/importers";

async function check(entity) {
  const imp = IMPORTERS[entity];
  if (!imp) throw new Error("Pick what you're importing.");
  const user = await requireArea(imp.area);
  return { imp, user };
}

/** Step 1: read the file and validate every row. Nothing is saved. */
export async function previewImport(_prev, formData) {
  const entity = String(formData.get("entity") || "");
  try {
    const { imp } = await check(entity);
    const { headers, rows } = await readUpload(formData.get("file"));
    const missing = imp.columns.filter((col) => !headers.includes(col));
    if (missing.length) return { entity, error: `Missing column(s): ${missing.join(", ")}. Download the template to see the expected headers.` };
    const client = await pool.connect();
    let checked;
    try { checked = await imp.validate(client, rows); } finally { client.release(); }
    return {
      entity,
      rows: checked.map(({ row, display, errors }) => ({ row, display, errors })),
      valid: checked.filter((r) => !r.errors.length).length,
      invalid: checked.filter((r) => r.errors.length).length,
      payload: JSON.stringify(rows),
      fileName: formData.get("file")?.name,
    };
  } catch (e) {
    return { entity, error: e.message || "Couldn't read the file." };
  }
}

/** Step 2: re-validate inside one transaction and insert only the valid rows. */
export async function commitImport(_prev, formData) {
  const entity = String(formData.get("entity") || "");
  try {
    const { imp, user } = await check(entity);
    const rows = JSON.parse(String(formData.get("payload") || "[]"));
    if (!Array.isArray(rows) || !rows.length || rows.length > 500) throw new Error("Nothing to import. Check the file again.");
    const result = await tx(user.email, async (c) => {
      const checked = await imp.validate(c, rows); // re-check: data may have changed since the preview
      const created = [];
      for (const r of checked) if (!r.errors.length) created.push({ row: r.row, id: await imp.insert(c, r.values, user) });
      return { created, skipped: checked.length - created.length };
    });
    revalidatePath("/", "layout");
    return { entity, done: true, ...result };
  } catch (e) {
    return { entity, error: e.message || "Import failed. Nothing was saved." };
  }
}
