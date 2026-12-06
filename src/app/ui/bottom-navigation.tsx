"use client";

import { APP_TABS, useAppNavigation } from "./app-navigation";
import { useAuth } from "../../lib/auth-provider";

export default function BottomNavigation() {
  const { pathname, isActive, navigateToTab } = useAppNavigation();
  const { user } = useAuth();
  if (!user && ["/", "/sign-in", "/sign-up"].includes(pathname)) return null;
  const tabs = APP_TABS.filter(({ href }) => ["/", "/fitness", "/mindfulness", "/habits", "/community"].includes(href));
  return <nav className="bottom-navigation" aria-label="Main tab navigation">
    {tabs.map(({ label, href }) => <button key={href} type="button" aria-current={isActive(href) ? "page" : undefined} className={isActive(href) ? "bottom-tab active" : "bottom-tab"} onClick={() => navigateToTab(href)}>{label === "Mind" ? "Mind" : label === "Care Community" ? "Community" : label}</button>)}
    <button type="button" className="bottom-tab" onClick={() => navigateToTab("/settings#notifications")}>Settings ♧</button>
  </nav>;
}
