"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { recordPayment } from "@/app/actions";
import { inrExact } from "@/lib/format";

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-disabled={pending}>
      {pending ? "Recording…" : "Record payment"}
    </button>
  );
}

/**
 * Receipt form. The amount starts blank so a partial payment is never recorded as the full balance by accident;
 * "Use outstanding balance" fills it in on purpose. The button locks while the request is in flight,
 * and the server refuses an identical receipt sent twice.
 */
export default function PaymentForm({ invoiceId, outstanding, today, minDate, errorField }) {
  const [amount, setAmount] = useState("");
  const out = Number(outstanding);
  const n = Number(amount);
  const valid = amount !== "" && n > 0 && n <= out;
  const remaining = Math.round((out - (valid ? n : 0)) * 100) / 100;
  const err = (name) => (errorField === name
    ? { "aria-invalid": true, "aria-describedby": "form-error", autoFocus: true }
    : {});

  return (
    <form action={recordPayment}>
      <input type="hidden" name="invoice_id" value={invoiceId} />
      <div className="balance" aria-live="polite">
        <div><span>Invoice</span><b>{invoiceId}</b></div>
        <div><span>Outstanding now</span><b>{inrExact(out)}</b></div>
        <div><span>Left after this receipt</span><b>{valid ? inrExact(remaining) : "—"}</b></div>
      </div>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="f-amount">Amount received (₹)</label>
          <input id="f-amount" name="amount" type="number" inputMode="decimal" step="0.01" min="0.01" max={out} required
            value={amount} onChange={(e) => setAmount(e.target.value)} aria-describedby={errorField === "amount" ? "form-error" : "amount-hint"}
            {...err("amount")} />
          <span id="amount-hint" className="note">
            <button type="button" className="linkish" onClick={() => setAmount(out.toFixed(2))}>Use outstanding balance ({inrExact(out)})</button>
          </span>
        </div>
        <div className="field">
          <label htmlFor="f-payment_date">Date received</label>
          <input id="f-payment_date" name="payment_date" type="date" defaultValue={today} min={minDate} max={today} required {...err("payment_date")} />
        </div>
        <div className="field">
          <label htmlFor="f-mode">Mode</label>
          <select id="f-mode" name="mode" defaultValue="NEFT/RTGS" required {...err("mode")}>
            {["NEFT/RTGS", "Cheque", "UPI"].map((m) => <option key={m}>{m}</option>)}
          </select>
        </div>
        <div className="field" style={{ justifyContent: "flex-end" }}><SubmitButton /></div>
      </div>
    </form>
  );
}
