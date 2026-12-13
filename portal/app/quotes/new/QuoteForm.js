"use client";

import { useId, useMemo, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { createQuote } from "@/app/actions";
import { inr, inrExact } from "@/lib/format";
import { searchCustomers } from "@/lib/search";

const MAX_SHOWN = 50;

function SubmitButton() {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} aria-disabled={pending}>{pending ? "Creating…" : "Create quote"}</button>;
}

/**
 * Searchable customer picker (ARIA combobox): type part of a name, ID or branch, then use the arrow keys and Enter,
 * or tap a result. The chosen customer's ID goes in a hidden field.
 */
function CustomerPicker({ customers, value, onChange, invalid }) {
  const listId = useId();
  const inputRef = useRef(null);
  const selected = customers.find((c) => c.customer_id === value) || null;
  const [text, setText] = useState(selected ? label(selected) : "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const browsing = !text.trim() || (selected && text === label(selected));
  const { shown: matches, total } = useMemo(
    () => searchCustomers(customers, browsing ? "" : text, MAX_SHOWN),
    [text, customers, browsing]);

  const choose = (c) => {
    onChange(c);
    setText(label(c));
    setOpen(false);
  };

  const onKeyDown = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((i) => Math.min(i + 1, matches.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (e.key === "Enter" && open && matches[active]) { e.preventDefault(); choose(matches[active]); }
    else if (e.key === "Escape") { setOpen(false); }
  };

  return (
    <div className="combo">
      <input
        ref={inputRef}
        id="f-customer_id"
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && matches[active] ? `${listId}-${active}` : undefined}
        aria-required="true"
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? "form-error customer-hint" : "customer-hint"}
        autoFocus={invalid || undefined}
        autoComplete="off"
        placeholder="Type a name, ID or branch"
        value={text}
        onChange={(e) => { setText(e.target.value); setOpen(true); setActive(0); if (selected) onChange(null); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={onKeyDown}
      />
      {open && (
        <ul id={listId} role="listbox" aria-label="Matching customers">
          {matches.length === 0 && <li className="empty" role="option" aria-disabled="true" aria-selected="false">No customer matches “{text}”.</li>}
          {matches.map((c, i) => (
            <li key={c.customer_id} id={`${listId}-${i}`} role="option" aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()} onClick={() => choose(c)} onMouseEnter={() => setActive(i)}>
              {c.customer_name}<small>{c.customer_id} · {c.branch}</small>
            </li>
          ))}
          {!browsing && total > matches.length && (
            <li className="empty more" role="presentation">{(total - matches.length).toLocaleString("en-IN")} more. Keep typing to narrow the list.</li>
          )}
        </ul>
      )}
      <span id="customer-hint" className="note" aria-live="polite">
        {selected ? `Branch: ${selected.branch}. Only that branch's sales reps are listed.`
          : browsing ? `${customers.length.toLocaleString("en-IN")} customers. Start typing to narrow the list.`
          : total > matches.length ? `Showing the best ${matches.length} of ${total.toLocaleString("en-IN")} matches. Type more of the name, or the customer ID, to narrow the list.`
          : `${total.toLocaleString("en-IN")} ${total === 1 ? "match" : "matches"}.`}
      </span>
    </div>
  );
}

const label = (c) => `${c.customer_name} (${c.customer_id})`;

export default function QuoteForm({ customers, reps, products, initialCustomerId, errorField }) {
  const [customer, setCustomer] = useState(customers.find((c) => c.customer_id === initialCustomerId) || null);
  const [rep, setRep] = useState("");
  const [product, setProduct] = useState("");
  const [qty, setQty] = useState("1");
  const [disc, setDisc] = useState("8");

  const repOptions = customer ? reps.filter((r) => r.branch_id === customer.branch_id) : [];
  const onCustomer = (c) => {
    setCustomer(c);
    // Clear a rep from another branch so an invalid pair can't be submitted.
    if (!c || !reps.some((r) => r.rep_id === rep && r.branch_id === c.branch_id)) setRep("");
  };

  const p = products.find((x) => x.product_id === product);
  const q = Number(qty);
  const dpct = Number(disc);
  const okQty = Number.isInteger(q) && q >= 1 && q <= 20;
  const okDisc = disc !== "" && dpct >= 0 && dpct <= 25;
  const list = p && okQty ? Math.round(Number(p.unit_price) * q * 100) / 100 : null;
  const final = list != null && okDisc ? Math.round(Number(p.unit_price) * q * (1 - dpct / 100) * 100) / 100 : null;

  const err = (name) => (errorField === name ? { "aria-invalid": true, "aria-describedby": "form-error", autoFocus: true } : {});

  return (
    <form action={createQuote} className="card">
      <input type="hidden" name="customer_id" value={customer?.customer_id || ""} />
      <div className="form-grid">
        <div className="field" style={{ gridColumn: "1 / -1" }}>
          <label htmlFor="f-customer_id">Customer</label>
          <CustomerPicker customers={customers} value={customer?.customer_id || ""} onChange={onCustomer} invalid={errorField === "customer_id"} />
        </div>
        <div className="field">
          <label htmlFor="f-rep_id">Sales rep{customer ? ` (${customer.branch})` : ""}</label>
          <select id="f-rep_id" name="rep_id" required value={rep} onChange={(e) => setRep(e.target.value)} disabled={!customer} {...err("rep_id")}>
            <option value="" disabled>{customer ? "Choose…" : "Pick a customer first"}</option>
            {repOptions.map((r) => <option key={r.rep_id} value={r.rep_id}>{r.rep_name}</option>)}
          </select>
          {customer && repOptions.length === 0 && <span className="note">No active reps in this branch.</span>}
        </div>
        <div className="field">
          <label htmlFor="f-product_id">Product</label>
          <select id="f-product_id" name="product_id" required value={product} onChange={(e) => setProduct(e.target.value)} {...err("product_id")}>
            <option value="" disabled>Choose…</option>
            {products.map((x) => <option key={x.product_id} value={x.product_id}>{x.product_name} · {inr(x.unit_price)}/unit · {x.lead_days} days lead</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-qty">Quantity (units, 1–20)</label>
          <input id="f-qty" name="qty" type="number" inputMode="numeric" min="1" max="20" step="1" required value={qty} onChange={(e) => setQty(e.target.value)} {...err("qty")} />
        </div>
        <div className="field">
          <label htmlFor="f-discount_pct">Discount % (0–25)</label>
          <input id="f-discount_pct" name="discount_pct" type="number" inputMode="decimal" min="0" max="25" step="0.5" required value={disc} onChange={(e) => setDisc(e.target.value)} {...err("discount_pct")} />
        </div>
      </div>

      <div className="balance summary" aria-live="polite" aria-label="Quote summary">
        <div><span>List price</span><b>{list != null ? inrExact(list) : "—"}</b></div>
        <div><span>Discount</span><b>{list != null && okDisc ? `${dpct}% (−${inrExact(list - final)})` : "—"}</b></div>
        <div><span>Quantity</span><b>{okQty ? q : "—"}</b></div>
        <div><span>Quote value (ex-GST)</span><b>{final != null ? inrExact(final) : "—"}</b></div>
      </div>
      <div className="row">
        <SubmitButton />
        <span className="note">Check the amounts above before you create the quote. The server recalculates them from the current price list.</span>
      </div>
    </form>
  );
}
