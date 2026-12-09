import { notFound } from "next/navigation";
import Link from "next/link";
import MindfulnessRecovery from "../ui/mindfulness-recovery";
import CommunityDiscovery from "../ui/community-discovery";
import WorkoutPlanner from "../../components/workouts/workout-planner";
import MealPlanner from "../../components/meals/meal-planner";
import HabitTracker from "../../components/habits/habit-tracker";
import CareHub from "../../components/care/care-hub";
import SleepTracker from "../../components/sleep/sleep-tracker";

const sections: Record<string, { title: string; eyebrow: string; intro: string; detail: string }> = {
  fitness: { title: "Move with intention.", eyebrow: "FITNESS", intro: "Make movement a steady part of your week.", detail: "Your fitness space is ready for workouts, strength progression, and the little wins that add up." },
  sleep: { title: "Rest deeper, wake restored.", eyebrow: "SLEEP & RECOVERY", intro: "Track sleep score, bedtime and wake windows, CPAP adherence, and evening routines.", detail: "Log nightly sleep patterns and sync them with your Today Hub." },
  mindfulness: { title: "Find a little quiet.", eyebrow: "MINDFULNESS", intro: "A moment to pause can change the shape of your day.", detail: "Explore breathwork, meditation, and recovery practices at your own pace." },
  habits: { title: "Build a rhythm that lasts.", eyebrow: "HABITS", intro: "Small, repeatable actions make room for meaningful change.", detail: "Keep the routines that support your sleep, focus, and everyday wellbeing close at hand." },
  nutrition: { title: "Feel good about your fuel.", eyebrow: "NUTRITION", intro: "Find a practical approach to nourishment that works for you.", detail: "Use this space to shape meal plans and everyday nutrition goals with flexibility." },
  community: { title: "Better, together.", eyebrow: "COMMUNITY", intro: "Wellbeing grows when we make room for connection.", detail: "Discover group rhythms, local meetups, and shared milestones with your community." },
  care: { title: "Support that meets you where you are.", eyebrow: "CARE & SUPPORT", intro: "Confidential recovery support and local social services tailored to your location.", detail: "Connect with SAMHSA, AA, NA, FindHelp.org, and 211.org." },
};

export function generateStaticParams() { return Object.keys(sections).map((section) => ({ section })); }

export default async function SectionPage({ params }: PageProps<"/[section]">) {
  const { section } = await params;
  const content = sections[section];
  if (!content) notFound();
  if (section === "fitness") return <WorkoutPlanner />;
  if (section === "sleep") return <SleepTracker />;
  if (section === "nutrition") return <MealPlanner />;
  if (section === "habits") return <HabitTracker />;
  if (section === "mindfulness") return <MindfulnessRecovery />;
  if (section === "community") return <CommunityDiscovery />;
  if (section === "care") return <CareHub />;
  return <main className="page-shell subpage-shell"><section className="subpage-panel"><p className="eyebrow">{content.eyebrow}</p><h1>{content.title}</h1><p className="hero-copy">{content.intro}</p><div className="subpage-card"><span className="module-tag">A SPACE FOR YOU</span><p>{content.detail}</p></div><Link className="text-link" href="/">← Back to dashboard</Link></section></main>;
}
