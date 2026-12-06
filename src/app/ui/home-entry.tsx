"use client";

import { useAuth } from "../../lib/auth-provider";
import DashboardContent from "./dashboard-content";
import WelcomePage from "./welcome-page";

export default function HomeEntry() {
  const { user, ready } = useAuth();
  if (!ready) return <WelcomePage />;
  return user ? <DashboardContent /> : <WelcomePage />;
}
