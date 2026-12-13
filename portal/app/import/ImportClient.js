"use client";

import { useActionState, useState } from "react";
import { previewImport, commitImport } from "./actions";
import { TableWrap } from "@/components/Table";

export default function ImportClient({ options }) {
  const [entity, setEntity] = useState(options[0]?.key || "");
  const [preview, previewAction, previewing] = useActionState(previewImport, null);
  const [result, commitAction, committing] = useActionState(commitImport, null);
  const opt = options.find((o) => o.key === entity);
  const showPreview = preview && preview.entity === entity && !preview.error;
  const showResult = result && result.entity === entity;

  if (!options.length) return <p className="note">Your role can&apos;t import data. Log in as admin, sales or accounts.</p>;

  return (
    <>
      <div className="card">
        <div className="form-grid" style={{ alignItems: "end" }}>
          <div className="field"><label htmlFor="f-entity">1. What are you importing?</label>
            <select id="f-entity" value={entity} onChange={(e) => setEntity(e.target.value)} aria-describedby="entity-help">
              {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
            </select></div>
          <div className="field"><span className="label" id="template-label">2. Get the template</span>
            <a className="btn ghost" href={`/api/template/${entity}`} aria-describedby="template-label">Download Excel template for {opt?.label}</a></div>
        </div>
        <p className="note" id="entity-help">{opt?.help} Columns: <code>{opt?.columns.join(", ")}</code>. Up to 500 rows per file, .xlsx or .csv.</p>

        <form action={previewAction} className="row">
          <input type="hidden" name="entity" value={entity} />
          <div className="field"><label htmlFor="f-file">3. Upload the filled file (.xlsx or .csv)</label>
            <input id="f-file" type="file" name="file" accept=".xlsx,.csv" required /></div>
          <button type="submit" disabled={previewing} style={{ alignSelf: "flex-end" }}>{previewing ? "Checking…" : "Check file"}</button>
        </form>
        {preview?.error && preview.entity === entity && <div className="flash error" role="alert" style={{ marginTop: 12 }}>{preview.error}</div>}
      </div>

      {showResult && result.error && <div className="flash error" role="alert" style={{ marginTop: 16 }}>{result.error}</div>}
      {showResult && result.done && (
        <div className="flash ok" role="status" style={{ marginTop: 16 }}>
          Imported {result.created.length} row(s){result.skipped ? `, skipped ${result.skipped} with errors` : ""}.
          {" "}Created: {result.created.slice(0, 20).map((c) => c.id).join(", ")}{result.created.length > 20 ? "…" : ""}
        </div>
      )}

      {showPreview && !(showResult && result.done) && (
        <>
          <h2>Preview: {preview.fileName}</h2>
          <div className="row" style={{ marginBottom: 12 }}>
            <span className="pill green">{preview.valid} ready</span>
            <span className="pill red">{preview.invalid} with errors (will be skipped)</span>
            <span className="spacer" />
            <form action={commitAction}>
              <input type="hidden" name="entity" value={entity} />
              <input type="hidden" name="payload" value={preview.payload} />
              <button type="submit" disabled={committing || preview.valid === 0}>
                {committing ? "Importing…" : `4. Import ${preview.valid} valid row(s)`}
              </button>
            </form>
          </div>
          <TableWrap label={`Preview of ${preview.fileName}`}>
          <table>
            <thead><tr><th>Row</th>{opt.columns.map((c) => <th key={c}>{c}</th>)}<th>Check</th></tr></thead>
            <tbody>
              {preview.rows.map((r) => (
                <tr key={r.row} style={r.errors.length ? { background: "#fff6f5" } : undefined}>
                  <td>{r.row}</td>
                  {opt.columns.map((c) => <td key={c}>{r.display[c] === undefined ? "" : String(r.display[c] ?? "")}</td>)}
                  <td>{r.errors.length ? <span style={{ color: "var(--red)" }}>{r.errors.join("; ")}</span> : <span className="pill green">OK</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </TableWrap>
        </>
      )}
    </>
  );
}
