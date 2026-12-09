"use client";

import { usePathname, useRouter } from "next/navigation";

export const APP_TABS = [
  { label: "Dashboard", href: "/" },
  { label: "Fitness", href: "/fitness" },
  { label: "Sleep", href: "/sleep" },
  { label: "Mind", href: "/mindfulness" },
  { label: "Habits", href: "/habits" },
  { label: "Nutrition", href: "/nutrition" },
  { label: "Community", href: "/community" },
  { label: "Care", href: "/care" },
] as const;

export function useAppNavigation() {
  const pathname = usePathname();
  const router = useRouter();
  return {
    pathname,
    navigateToTab: (href: string) => router.push(href),
    isActive: (href: string) => pathname === href || (href !== "/" && pathname.startsWith(href)),
  };
}
