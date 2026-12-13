import Link from "next/link";

/**
 * A wide table in its own labelled, keyboard-scrollable region, so the page itself never scrolls sideways.
 * Mark low-priority columns with className="opt": they are hidden on phones.
 */
export function TableWrap({ label, children }) {
  return (
    <div className="table-scroll" role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}

export const PAGE_SIZE = 50;

/** Current page (1-based) from ?page=, and the matching SQL offset. */
export function pageOf(searchParams) {
  const page = Math.max(1, Math.floor(Number(searchParams?.page) || 1));
  return { page, offset: (page - 1) * PAGE_SIZE };
}

/** "Showing 51–100 of 1,234" plus Previous / Next links that keep the current filters. */
export function Pager({ path, searchParams, page, total, noun = "results" }) {
  const count = Number(total || 0);
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const from = count === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, count);
  const href = (p) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(searchParams || {})) {
      if (v && !["ok", "error", "field", "page"].includes(k)) qs.set(k, String(v));
    }
    if (p > 1) qs.set("page", String(p));
    const s = qs.toString();
    return s ? `${path}?${s}` : path;
  };
  const fmt = (n) => n.toLocaleString("en-IN");
  return (
    <nav className="pager" aria-label="Pages">
      <span aria-live="polite">
        {count === 0 ? `No matching ${noun}` : `Showing ${fmt(from)}–${fmt(to)} of ${fmt(count)} ${noun}`}
      </span>
      <span className="spacer" />
      {page > 1 ? <Link className="btn ghost" href={href(page - 1)}>← Previous</Link> : <span className="btn ghost disabled" aria-disabled="true">← Previous</span>}
      <span className="note">Page {fmt(Math.min(page, pages))} of {fmt(pages)}</span>
      {page < pages ? <Link className="btn ghost" href={href(page + 1)}>Next →</Link> : <span className="btn ghost disabled" aria-disabled="true">Next →</span>}
    </nav>
  );
}
