"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useAuth } from "../../lib/auth-provider";

const links = [
  { label: "Dashboard", href: "/" },
  { label: "Fitness", href: "/fitness" },
  { label: "Mindfulness", href: "/mindfulness" },
  { label: "Habits", href: "/habits" },
  { label: "Nutrition", href: "/nutrition" },
  { label: "Community", href: "/community" },
  { label: "Settings", href: "/settings" },
];

export default function SiteHeader() {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const { user, signOut } = useAuth();

  function handleSignOut() {
    signOut();
    setMenuOpen(false);
  }

  return (
    <header className="site-header">
      <div className="header-inner">
        <Link href="/" className="brand" onClick={() => setMenuOpen(false)} aria-label="Collective Wellness dashboard">
          <span className="brand-icon"><Image src="/icon.png" alt="" width={34} height={34} priority /></span>
          <span>collective<span className="brand-light">wellness</span></span>
        </Link>
        <nav className="desktop-nav" aria-label="Main navigation">
          {links.map(({ label, href }) => <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} className={pathname === href ? "nav-link active" : "nav-link"}>{label}</Link>)}
        </nav>
        {user ? <div className="header-account"><span className="account-name">{user.displayName || user.email}</span><button type="button" className="sign-in-link" onClick={handleSignOut}>Sign out</button></div> : <Link href="/sign-in" className="sign-in-link">Sign in <span aria-hidden="true">↗</span></Link>}
        <button className="menu-toggle" type="button" aria-expanded={menuOpen} aria-controls="mobile-navigation" aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"} onClick={() => setMenuOpen(!menuOpen)}>
          <span /><span />
        </button>
      </div>
      {menuOpen && <nav id="mobile-navigation" className="mobile-nav" aria-label="Mobile navigation">
        {links.map(({ label, href }) => <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} className={pathname === href ? "mobile-nav-link active" : "mobile-nav-link"} onClick={() => setMenuOpen(false)}>{label}<span aria-hidden="true">↗</span></Link>)}
        {user ? <><span className="mobile-account-name">{user.displayName} · {user.email}</span><button type="button" className="mobile-sign-in" onClick={handleSignOut}>Sign out <span aria-hidden="true">↗</span></button></> : <Link href="/sign-in" className="mobile-sign-in" onClick={() => setMenuOpen(false)}>Sign in <span aria-hidden="true">↗</span></Link>}
      </nav>}
    </header>
  );
}
