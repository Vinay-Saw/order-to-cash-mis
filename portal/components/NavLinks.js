"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "@/app/actions";

const LINKS = [
  ["/", "Overview"],
  ["/customers", "Customers"],
  ["/quotes", "Quotes"],
  ["/orders", "Sales Orders"],
  ["/invoices", "Invoices"],
  ["/import", "Bulk Import"],
  ["/audit", "Audit Log"],
];

/**
 * Main navigation plus the account controls. On wide screens everything sits in one row;
 * on phones and tablets in portrait it collapses behind a Menu button that names the current page.
 */
export default function NavLinks({ user }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const toggleRef = useRef(null);
  const active = (href) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));
  const current = LINKS.find(([href]) => active(href))?.[1] || "Menu";

  // Close the menu after navigating.
  useEffect(() => { setOpen(false); }, [path]);

  // Escape closes the menu and puts focus back on the button that opened it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape") { setOpen(false); toggleRef.current?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        ref={toggleRef}
        type="button"
        className="menu-toggle"
        aria-expanded={open}
        aria-controls="site-menu"
        onClick={() => setOpen((v) => !v)}
      >
        <span aria-hidden="true">{open ? "✕" : "☰"}</span> <span className="current">{current}</span>
        <span className="sr-only">: {open ? "close" : "open"} menu</span>
      </button>
      <div id="site-menu" className={`menu${open ? " open" : ""}`}>
        <nav className="nav" aria-label="Main">
          {LINKS.map(([href, label]) => (
            <Link key={href} href={href} className={active(href) ? "active" : undefined} aria-current={active(href) ? "page" : undefined}>
              {label}
            </Link>
          ))}
        </nav>
        <div className="userbox">
          <div className="avatar" aria-hidden="true">{user.initials}</div>
          <div className="who"><b>{user.name}</b>{user.role}</div>
          <form action={logout}><button type="submit">Log out</button></form>
        </div>
      </div>
    </>
  );
}
