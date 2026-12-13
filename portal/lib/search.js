// Customer search shared by the quote form's picker: best matches first, so a broad query
// like "Navkar" still shows "Navkar Business Park" even when dozens of names contain the word.

function score(c, q, words) {
  const name = c.customer_name.toLowerCase();
  const id = c.customer_id.toLowerCase();
  if (name === q || id === q) return 0;
  if (name.startsWith(q)) return 1;
  if (id.startsWith(q)) return 2;
  const nameWords = name.split(/[\s\-.,&()/]+/);
  if (words.every((w) => nameWords.some((nw) => nw.startsWith(w)))) return 3;
  return 4;
}

/**
 * Customers matching every word of the query (in name, ID or branch), ranked:
 * exact name or ID, name starts with the query, ID starts with it, every word starts a word of the name, then the rest.
 * Returns { shown, total } where shown is capped at `limit`.
 */
export function searchCustomers(customers, query, limit) {
  const q = query.trim().toLowerCase().replace(/\s+/g, " ");
  if (!q) return { shown: customers.slice(0, limit), total: customers.length };
  const words = q.split(" ");
  const hits = [];
  for (const c of customers) {
    const hay = `${c.customer_name} ${c.customer_id} ${c.branch}`.toLowerCase();
    if (words.every((w) => hay.includes(w))) hits.push({ c, s: score(c, q, words) });
  }
  hits.sort((a, b) => a.s - b.s || a.c.customer_name.localeCompare(b.c.customer_name) || a.c.customer_id.localeCompare(b.c.customer_id));
  return { shown: hits.slice(0, limit).map((h) => h.c), total: hits.length };
}
