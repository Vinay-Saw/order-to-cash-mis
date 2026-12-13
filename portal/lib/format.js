// Indian number formatting helpers.
const inrFull = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

export function inr(v) {
  const n = Number(v || 0);
  if (Math.abs(n) >= 1e7) return `₹${(n / 1e7).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0Cr`; // non-breaking space keeps "Cr" with the number
  if (Math.abs(n) >= 1e5) return `₹${(n / 1e5).toFixed(1)}\u00a0L`;
  return inrFull.format(n);
}

export function inrExact(v) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 }).format(Number(v || 0));
}

export function d(v) {
  if (!v) return "—";
  const [y, m, day] = String(v).slice(0, 10).split("-");
  const mon = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][Number(m) - 1];
  return `${day} ${mon} ${y}`;
}

export function dt(v) {
  if (!v) return "—";
  return new Date(v).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
}

export const STATUS_TONE = {
  Open: "blue", Won: "green", Lost: "red", Expired: "grey",
  Booked: "blue", Delivered: "amber", "Handed over": "green", Cancelled: "red",
  Paid: "green", "Partly paid": "amber", Unpaid: "red",
  "Not due": "grey", "1-30": "amber", "31-60": "amber", "61-90": "red", "90+": "red",
};
