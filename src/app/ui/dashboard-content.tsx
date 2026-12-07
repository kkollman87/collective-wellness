import Link from "next/link";
import RealtimeAnalyticsPanel from "../../components/analytics/realtime-analytics-panel";
import TodayWorkoutHub from "./today-workout-hub";

const modules = [
  { title: "Fitness", description: "Splits, progression & volume.", href: "/fitness", tag: "MOVE" },
  { title: "Mind", description: "Daily 10-min audio & alarms.", href: "/mindfulness", tag: "RESET" },
  { title: "Habits", description: "Timezone-safe daily streaks.", href: "/habits", tag: "GROW" },
  { title: "Nutrition", description: "Fasting blocks, logs & list.", href: "/nutrition", tag: "NOURISH" },
  { title: "Community", description: "Local meetups & RSVPs.", href: "/community", tag: "CONNECT" },
  { title: "Care", description: "Recovery & social services.", href: "/care", tag: "SUPPORT" },
];

export default function DashboardContent() {
  return (
    <main className="page-shell dashboard-page-shell">
      <TodayWorkoutHub />

      <RealtimeAnalyticsPanel />

      <section className="dashboard-spaces-section" aria-label="Wellness spaces">
        <div className="section-heading dashboard-spaces-heading">
          <div>
            <p className="eyebrow">YOUR WELLNESS SPACES</p>
            <h2>Jump into any pillar</h2>
          </div>
          <Link className="text-link" href="/onboarding">
            Update plan <span aria-hidden="true">→</span>
          </Link>
        </div>

        <div className="module-strip">
          {modules.map((module, index) => (
            <Link className={`module-tile module-card-${index + 1}`} href={module.href} key={module.title}>
              <span className="module-tag">{module.tag}</span>
              <span className="module-arrow" aria-hidden="true">↗</span>
              <h3>{module.title}</h3>
              <p>{module.description}</p>
            </Link>
          ))}
        </div>
      </section>

      <section className="closing-note dashboard-closing-note">
        <span className="note-mark" aria-hidden="true">✳</span>
        <p>Small steps count. Come back to what supports you, one day at a time.</p>
        <Link href="/settings">
          Make it yours <span aria-hidden="true">→</span>
        </Link>
      </section>
    </main>
  );
}
