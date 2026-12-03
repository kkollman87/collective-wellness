/**
 * @file src/app/page.tsx
 * @project Collective Wellness
 * @description Primary dashboard landing interface showcasing core wellness modules:
 *              physical fitness, mindfulness routines, habit mechanics, nutrition,
 *              and community integration.
 * @author Kristopher Kollman
 * @version 1.0.0
 */

import React from "react";
import Image from "next/image";

/**
 * Type contract representing individual module pillars on the platform.
 */
interface WellnessPillar {
  title: string;
  desc: string;
  badge: string;
}

/**
 * Platform Core Pillars
 * Prioritizes physical fitness, mindful routines, habit tracking, and nutrition,
 * backed by community gatherings.
 */
const PILLARS: readonly WellnessPillar[] = [
  {
    title: "Physical Fitness",
    desc: "Daily workout logs, strength progression, and active movement circuits.",
    badge: "Core Priority",
  },
  {
    title: "Mindfulness & Flow",
    desc: "Guided breathwork, meditation intervals, and recovery tracking.",
    badge: "Daily Practice",
  },
  {
    title: "Habit Tracking",
    desc: "Consistent daily streaks, sleep hygiene, and routine accountability.",
    badge: "Systems",
  },
  {
    title: "Structured Nutrition",
    desc: "Meal planning, fasting windows, and macronutrient targets.",
    badge: "Fuel",
  },
  {
    title: "Community & Rhythms",
    desc: "Local group workouts, outdoor meetups, and shared collective milestones.",
    badge: "Connection",
  },
];

/**
 * Root Landing Page Component
 *
 * @returns {React.JSX.Element} The rendered dashboard landing page.
 */
export default function Home(): React.JSX.Element {
  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100 flex flex-col font-sans selection:bg-emerald-500 selection:text-black">
      {/* =========================================================================
          GLOBAL HEADER & NAVIGATION
          ========================================================================= */}
      <header className="border-b border-neutral-800 bg-neutral-900/60 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          {/* Brand Identity */}
          <div className="flex items-center gap-3">
            <div className="relative w-9 h-9 rounded-lg overflow-hidden bg-neutral-900 border border-neutral-800 flex items-center justify-center shrink-0">
              <Image
                src="/icon.png"
                alt="Collective Wellness Icon"
                width={36}
                height={36}
                priority
                style={{ width: "auto", height: "auto" }}
                className="max-w-full max-h-full object-contain"
              />
            </div>
            <span className="font-bold text-lg tracking-tight text-white">
              Collective Wellness
            </span>
          </div>

          {/* Navigation Anchors */}
          <nav className="hidden sm:flex items-center gap-6 text-sm text-neutral-400">
            <a href="#fitness" className="hover:text-white transition-colors duration-150">Fitness</a>
            <a href="#mindfulness" className="hover:text-white transition-colors duration-150">Mindfulness</a>
            <a href="#habits" className="hover:text-white transition-colors duration-150">Habits</a>
            <a href="#nutrition" className="hover:text-white transition-colors duration-150">Nutrition</a>
            <a href="#community" className="hover:text-white transition-colors duration-150">Community</a>
          </nav>
        </div>
      </header>

      {/* =========================================================================
          HERO & MODULE ARCHITECTURE
          ========================================================================= */}
      <main className="flex-1 max-w-6xl mx-auto px-6 py-12 flex flex-col gap-12">
        {/* Value Proposition Statement */}
        <section className="text-center max-w-3xl mx-auto pt-8">
          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white mb-4">
            Build Strength. Anchor Habits. Connect Locally.
          </h1>
          <p className="text-lg text-neutral-400 leading-relaxed">
            A unified wellness system designed for structured physical training, daily habit loops, mindful recovery, and community group rhythms.
          </p>
        </section>

        {/* Core Pillars Feature Grid */}
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 pt-4">
          {PILLARS.map((item) => (
            <div
              key={item.title}
              className="p-6 rounded-xl border border-neutral-800 bg-neutral-900/60 hover:border-neutral-700 transition duration-150 flex flex-col justify-between"
            >
              <div>
                <span className="text-xs uppercase tracking-wider font-semibold text-emerald-400">
                  {item.badge}
                </span>
                <h2 className="text-xl font-semibold text-white mt-2 mb-2">
                  {item.title}
                </h2>
                <p className="text-sm text-neutral-400 leading-relaxed">
                  {item.desc}
                </p>
              </div>

              <div className="mt-6 pt-4 border-t border-neutral-800/80">
                <button
                  type="button"
                  className="text-xs font-medium text-neutral-300 hover:text-white transition-colors flex items-center gap-1"
                >
                  Open module <span>&rarr;</span>
                </button>
              </div>
            </div>
          ))}
        </section>
      </main>

      {/* =========================================================================
          FOOTER
          ========================================================================= */}
      <footer className="border-t border-neutral-900 py-6 text-center text-xs text-neutral-500">
        &copy; 2026 Collective Wellness. All rights reserved.
      </footer>
    </div>
  );
}
