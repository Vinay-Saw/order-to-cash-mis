"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  ["/", "Overview"],
  ["/customers", "Customers"],
  ["/quotes", "Quotes"],
  ["/orders", "Sales Orders"],
  ["/invoices", "Invoices"],
  ["/import", "Bulk Import"],
  ["/audit", "Audit Log"],
];

export default function NavLinks() {
  const path = usePathname();
  const active = (href) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));
  return (
    <nav className="nav">
      {LINKS.map(([href, label]) => (
        <Link key={href} href={href} className={active(href) ? "active" : undefined}>{label}</Link>
      ))}
    </nav>
  );
}
