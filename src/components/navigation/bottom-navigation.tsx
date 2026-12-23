"use client";

import { APP_TABS, useAppNavigation } from "../../app/ui/app-navigation";
import { useAuth } from "../../lib/auth-provider";

const BOTTOM_NAV_HREFS = ["/", "/fitness", "/habits", "/mindfulness", "/community", "/care"] as const;

export default function BottomNavigation() {
  const { pathname, isActive, navigateToTab } = useAppNavigation();
  const { user } = useAuth();
  if (!user && ["/", "/sign-in", "/sign-up"].includes(pathname)) return null;

  const tabs = BOTTOM_NAV_HREFS.map((href) => APP_TABS.find((t) => t.href === href)).filter(
    (tab): tab is (typeof APP_TABS)[number] => Boolean(tab),
  );

  return (
    <nav className="bottom-navigation" aria-label="Main tab navigation" data-testid="bottom-navigation">
      {tabs.map(({ label, href }) => {
        const slug = href === "/" ? "dashboard" : href.slice(1);
        return (
          <button
            key={href}
            type="button"
            data-testid={`bottom-tab-${slug}`}
            aria-current={isActive(href) ? "page" : undefined}
            className={isActive(href) ? "bottom-tab active" : "bottom-tab"}
            onClick={() => navigateToTab(href)}
          >
            {label}
          </button>
        );
      })}
      <button
        type="button"
        data-testid="bottom-tab-settings"
        className={isActive("/settings") ? "bottom-tab active" : "bottom-tab"}
        onClick={() => navigateToTab("/settings#notifications")}
      >
        Settings ♧
      </button>
    </nav>
  );
}
