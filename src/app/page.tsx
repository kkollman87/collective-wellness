import Link from "next/link";
import TodayWorkoutHub from "./ui/today-workout-hub";

const modules = [
  { title: "Fitness", description: "Build strength with workout logs, progression, and movement circuits.", href: "/fitness", tag: "MOVE" },
  { title: "Mindfulness", description: "Make space for breathwork, meditation, and mindful recovery.", href: "/mindfulness", tag: "RESET" },
  { title: "Habits", description: "Create steady routines for sleep, focus, and everyday wellbeing.", href: "/habits", tag: "GROW" },
  { title: "Nutrition", description: "Plan meals and build a practical approach to everyday fuel.", href: "/nutrition", tag: "NOURISH" },
  { title: "Community", description: "Find shared rhythms, local meetups, and collective milestones.", href: "/community", tag: "CONNECT" },
];

export default function Home() {
  return (
    <main className="page-shell">
      <section className="hero-panel">
        <p className="eyebrow">YOUR WELLNESS, IN ONE PLACE</p>
        <h1>Build strength.<br />Find your rhythm.</h1>
        <p className="hero-copy">A calmer way to bring movement, mindful recovery, healthy routines, and community into your everyday life.</p>
        <Link className="primary-link" href="/fitness">Explore your wellness plan <span aria-hidden="true">↗</span></Link>
        <div className="hero-orbit orbit-one" /><div className="hero-orbit orbit-two" />
        <div className="hero-sun" aria-hidden="true">✳</div>
      </section>

      <section className="section-heading">
        <div><p className="eyebrow">THE WHOLE PICTURE</p><h2>Your wellness spaces</h2></div>
        <span className="section-note">Choose what feels right today</span>
      </section>
      <section className="module-grid" aria-label="Wellness spaces">
        {modules.map((module, index) => (
          <Link className={`module-card module-card-${index + 1}`} href={module.href} key={module.title}>
            <span className="module-tag">{module.tag}</span>
            <span className="module-arrow" aria-hidden="true">↗</span>
            <div><h3>{module.title}</h3><p>{module.description}</p></div>
          </Link>
        ))}
      </section>
      <TodayWorkoutHub />
      <section className="closing-note"><span className="note-mark">✳</span><p>Small steps count. Come back to what supports you, one day at a time.</p><Link href="/settings">Make it yours <span aria-hidden="true">→</span></Link></section>
    </main>
  );
}
