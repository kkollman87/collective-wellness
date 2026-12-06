"use client";

import Image from "next/image";
import { useState } from "react";
import { useAuth } from "../../lib/auth-provider";
import { useQuestionnaire } from "../../lib/questionnaire-provider";
import Link from "next/link";
import { APP_TABS, useAppNavigation } from "./app-navigation";

export default function SiteHeader() {
  const { pathname, isActive, navigateToTab } = useAppNavigation();
  const [menuOpen, setMenuOpen] = useState(false);
  const { user, signOut } = useAuth();
  const { openQuestionnaire } = useQuestionnaire();
  const [accountOpen, setAccountOpen] = useState(false);
  const showMainNav = Boolean(user) || !["/", "/sign-in", "/sign-up"].includes(pathname);

  function handleSignOut() {
    signOut();
    setMenuOpen(false);
  }

  return (
    <header className="site-header">
      <div className="header-inner">
        <Link href="/" className="brand" onClick={() => setMenuOpen(false)} aria-label="Collective Wellness dashboard">
          <Image className="brand-logo" src="/logo.png" alt="Collective Wellness" width={66} height={48} priority />
        </Link>
        {showMainNav && <nav className="desktop-nav" aria-label="Main navigation">
          {APP_TABS.map(({ label, href }) => <button key={href} type="button" aria-current={isActive(href) ? "page" : undefined} className={isActive(href) ? "nav-link active" : "nav-link"} onClick={() => navigateToTab(href)}>{label}</button>)}
          <button type="button" className="nav-link questionnaire-nav-link" data-testid="header-questionnaire-button" aria-label="Open wellness questionnaire" onClick={openQuestionnaire}>Plan Quiz</button>
          <button type="button" className="nav-link settings-icon-link" aria-label="Notifications and settings" onClick={() => navigateToTab("/settings#notifications")}>♧ <span>Settings</span></button>
        </nav>}
        {showMainNav && (user ? <div className="header-account"><button type="button" className="account-button" aria-expanded={accountOpen} onClick={() => setAccountOpen(!accountOpen)}>{user.displayName || user.email}⌄</button>{accountOpen && <div className="account-menu"><strong>{user.displayName}</strong><span>{user.email}</span><span>@{user.username || user.email.split("@")[0]}</span><button type="button" onClick={() => { openQuestionnaire(); setAccountOpen(false); }}>Wellness questionnaire</button><Link href="/settings#security" onClick={() => setAccountOpen(false)}>Password management</Link><button type="button" onClick={() => { handleSignOut(); setAccountOpen(false); }}>Sign out</button></div>}</div> : <Link href="/sign-in" className="sign-in-link">Sign in <span aria-hidden="true">↗</span></Link>)}
        {showMainNav && <button className="menu-toggle" type="button" aria-expanded={menuOpen} aria-controls="mobile-navigation" aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"} onClick={() => setMenuOpen(!menuOpen)}>
          <span /><span />
        </button>}
      </div>
      {menuOpen && showMainNav && <nav id="mobile-navigation" className="mobile-nav" aria-label="Mobile navigation">
        {APP_TABS.map(({ label, href }) => <button key={href} type="button" aria-current={isActive(href) ? "page" : undefined} className={isActive(href) ? "mobile-nav-link active" : "mobile-nav-link"} onClick={() => { navigateToTab(href); setMenuOpen(false); }}>{label}<span aria-hidden="true">↗</span></button>)}
        <button type="button" className="mobile-nav-link" data-testid="mobile-questionnaire-button" onClick={() => { openQuestionnaire(); setMenuOpen(false); }}>Wellness Questionnaire <span aria-hidden="true">✳</span></button>
        <button type="button" className="mobile-nav-link" onClick={() => { navigateToTab("/settings#notifications"); setMenuOpen(false); }}>Notifications &amp; Settings <span>♧</span></button>
        {user ? <><span className="mobile-account-name">{user.displayName} · {user.email}</span><button type="button" className="mobile-sign-in" onClick={handleSignOut}>Sign out <span aria-hidden="true">↗</span></button></> : <Link href="/sign-in" className="mobile-sign-in" onClick={() => setMenuOpen(false)}>Sign in <span aria-hidden="true">↗</span></Link>}
      </nav>}
    </header>
  );
}
