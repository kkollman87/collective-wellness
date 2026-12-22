import Link from "next/link";
import RealtimeAnalyticsPanel from "../../components/analytics/realtime-analytics-panel";
import DashboardCards from "../../components/dashboard/dashboard-cards";
import TodayHub from "../../components/dashboard/today-hub";

export default function DashboardContent() {
  return (
    <main className="page-shell dashboard-page-shell">
      <TodayHub />

      <RealtimeAnalyticsPanel />

      <DashboardCards />

      <section className="closing-note dashboard-closing-note">
        <span className="note-mark" aria-hidden="true">✳</span>
        <p>Small steps count. Come back to what supports you, one day at a time.</p>
        <Link href="/coach" data-testid="dashboard-coach-link">
          AI Health Coach <span aria-hidden="true">→</span>
        </Link>
        <Link href="/settings">
          Make it yours <span aria-hidden="true">→</span>
        </Link>
      </section>
    </main>
  );
}
