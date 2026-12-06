import ExcelJS from "exceljs";

/** sheets: [{ name, columns: [{ key, header, width?, numFmt? }], rows: [obj] }] -> Buffer (.xlsx) */
export async function toXlsx(sheets) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Ascend Lifts O2C portal (demo)";
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name, { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = s.columns.map((c) => ({ key: c.key, header: c.header || c.key, width: c.width || 16, style: c.numFmt ? { numFmt: c.numFmt } : {} }));
    ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F1B3D" } };
    for (const r of s.rows) ws.addRow(s.columns.map((c) => coerce(r[c.key], c)));
    if (s.rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: s.columns.length } };
    if (s.note) { ws.addRow([]); ws.addRow([s.note]).font = { italic: true, color: { argb: "FF5B6475" } }; }
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function coerce(v, col) {
  if (v === null || v === undefined) return null;
  if (col.type === "number") return Number(v);
  if (col.type === "date") return new Date(`${String(v).slice(0, 10)}T00:00:00Z`);
  return v;
}

export function toCsv(columns, rows) {
  const esc = (v) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [columns.map((c) => esc(c.header || c.key)).join(",")];
  for (const r of rows) lines.push(columns.map((c) => esc(r[c.key])).join(","));
  return "﻿" + lines.join("\r\n"); // BOM so Excel reads ₹ and Indian names correctly
}

// ---------------------------------------------------------------- reading uploads
const norm = (h) => String(h ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

function cellText(v) {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("result" in v) return cellText(v.result);          // formula
    if ("text" in v) return String(v.text);                 // hyperlink
    if ("richText" in v) return v.richText.map((t) => t.text).join("");
  }
  return String(v).trim();
}

function parseCsv(text) {
  text = text.replace(/^﻿/, "");
  const rows = []; let row = []; let cur = ""; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cur); cur = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cur); rows.push(row); row = []; cur = "";
    } else cur += ch;
  }
  if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim()));
}

/** Returns [{ __row: <sheet row number>, <normalised header>: <text> }] for non-empty rows. */
export async function readUpload(file, maxRows = 500) {
  if (!file || typeof file.arrayBuffer !== "function" || file.size === 0) throw new Error("Choose a .xlsx or .csv file.");
  if (file.size > 2 * 1024 * 1024) throw new Error("File is larger than 2 MB.");
  const name = (file.name || "").toLowerCase();
  const buf = Buffer.from(await file.arrayBuffer());
  let grid;
  if (name.endsWith(".csv")) {
    grid = parseCsv(buf.toString("utf8"));
  } else if (name.endsWith(".xlsx")) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const ws = wb.worksheets[0];
    grid = [];
    ws.eachRow({ includeEmpty: true }, (r, n) => {
      const vals = [];
      for (let c = 1; c <= ws.columnCount; c++) vals.push(cellText(r.getCell(c).value));
      grid[n - 1] = vals;
    });
    grid = Array.from(grid, (r) => r || []);
  } else {
    throw new Error("Only .xlsx and .csv files are supported.");
  }
  if (!grid.length) throw new Error("The file is empty.");
  const headers = grid[0].map(norm);
  const out = [];
  for (let i = 1; i < grid.length; i++) {
    const r = grid[i] || [];
    if (r.every((c) => !String(c ?? "").trim())) continue;
    const obj = { __row: i + 1 };
    headers.forEach((h, j) => { if (h) obj[h] = String(r[j] ?? "").trim(); });
    out.push(obj);
    if (out.length > maxRows) throw new Error(`Too many rows. Import up to ${maxRows} at a time.`);
  }
  if (!out.length) throw new Error("No data rows found under the header row.");
  return { headers, rows: out };
}
