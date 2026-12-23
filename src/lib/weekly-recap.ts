import type { DecryptedCoachContext } from "./coach-crypto";
import { MEDICAL_DISCLAIMER_FOOTER } from "./coach-guardrails";

export type WeeklyRecapInput = {
  weekEndDate?: string; // YYYY-MM-DD
  displayName?: string;
  workoutLogs?: Array<{
    localDate: string;
    dayKey: string;
    completed: boolean;
    volumeLb?: number;
  }>;
  habitLogs?: Array<{
    habitKey: string;
    localDate: string;
    completed: boolean;
  }>;
  sleepLogs?: Array<{
    localDate: string;
    durationMinutes: number;
    sleepScore: number;
    cpapUsed?: boolean;
  }>;
  nutritionLogs?: Array<{
    localDate: string;
    waterGlasses: number;
    mealCount: number;
  }>;
  fastingWindow?: string;
  weeklyWorkoutTarget?: number;
  totalHabitsPerDay?: number;
  decryptedContext?: Partial<DecryptedCoachContext> | null;
};

export type WeeklyRecapReport = {
  weekStart: string;
  weekEnd: string;
  generatedAt: string;
  displayName: string;
  workouts: {
    completedSessions: number;
    targetSessions: number;
    completionPct: number;
    totalVolumeLb: number;
  };
  habits: {
    completedCheckIns: number;
    possibleCheckIns: number;
    weeklyConsistencyPct: number;
    activeStreakDays: number;
  };
  sleep: {
    loggedNights: number;
    avgDurationHours: number | null;
    avgSleepScore: number | null;
    cpapNights: number;
  };
  nutrition: {
    fastingWindow: string;
    avgHydrationCups: number;
    totalMealLogs: number;
  };
  highlights: string[];
  nextWeekFocus: string[];
  disclaimer: string;
};

function isoDateShift(baseIso: string, deltaDays: number): string {
  const safe = /^\d{4}-\d{2}-\d{2}$/.test(baseIso) ? baseIso : new Date().toISOString().slice(0, 10);
  const d = new Date(`${safe}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

/**
 * Aggregates 7 days of workout, habit, sleep, and fasting/nutrition records
 * (optionally enriched with client-decrypted zero-knowledge summaries) into a
 * structured weekly wellness recap.
 */
export function aggregateWeeklyRecap(input: WeeklyRecapInput): WeeklyRecapReport {
  const weekEnd = input.weekEndDate && /^\d{4}-\d{2}-\d{2}$/.test(input.weekEndDate)
    ? input.weekEndDate
    : new Date().toISOString().slice(0, 10);
  const weekStart = isoDateShift(weekEnd, -6);

  const inWindow = (dateStr: string) => dateStr >= weekStart && dateStr <= weekEnd;

  const workoutsInWindow = (input.workoutLogs ?? []).filter((w) => inWindow(w.localDate));
  const completedWorkouts = workoutsInWindow.filter((w) => w.completed);
  const zkWorkout = input.decryptedContext?.workout;

  const targetSessions = Math.max(1, input.weeklyWorkoutTarget ?? zkWorkout?.weeklyTarget ?? 4);
  const completedSessions =
    completedWorkouts.length > 0 ? completedWorkouts.length : (zkWorkout?.weeklyCompleted ?? 0);
  const totalVolumeLb =
    workoutsInWindow.reduce((sum, w) => sum + (Number.isFinite(w.volumeLb) ? Number(w.volumeLb) : 0), 0) ||
    zkWorkout?.totalVolumeLb ||
    0;
  const completionPct = Math.min(100, Math.round((completedSessions / targetSessions) * 100));

  const habitsInWindow = (input.habitLogs ?? []).filter((h) => inWindow(h.localDate));
  const completedHabits = habitsInWindow.filter((h) => h.completed);
  const zkHabit = input.decryptedContext?.habit;
  const habitsPerDay = Math.max(1, input.totalHabitsPerDay ?? zkHabit?.totalHabits ?? 3);
  const possibleCheckIns = habitsPerDay * 7;
  const completedCheckIns = completedHabits.length;

  let weeklyConsistencyPct: number;
  let activeStreakDays: number;
  if (completedCheckIns > 0) {
    weeklyConsistencyPct = Math.min(100, Math.round((completedCheckIns / possibleCheckIns) * 100));
    const distinctDays = new Set(completedHabits.map((h) => h.localDate));
    let streak = 0;
    for (let offset = 0; offset < 7; offset += 1) {
      const checkDate = isoDateShift(weekEnd, -offset);
      if (distinctDays.has(checkDate)) streak += 1;
      else if (offset > 0) break;
    }
    activeStreakDays = Math.max(streak, zkHabit?.activeStreakDays ?? 0);
  } else {
    weeklyConsistencyPct = zkHabit?.weeklyConsistencyPct ?? 0;
    activeStreakDays = zkHabit?.activeStreakDays ?? 0;
  }

  const sleepInWindow = (input.sleepLogs ?? []).filter((s) => inWindow(s.localDate));
  const zkSleep = input.decryptedContext?.sleep;
  const loggedNights = sleepInWindow.length;
  const avgDurationHours =
    loggedNights > 0
      ? Math.round((sleepInWindow.reduce((acc, s) => acc + s.durationMinutes, 0) / loggedNights / 60) * 10) / 10
      : (zkSleep?.avgDurationHours ?? null);
  const avgSleepScore =
    loggedNights > 0
      ? Math.round(sleepInWindow.reduce((acc, s) => acc + s.sleepScore, 0) / loggedNights)
      : (zkSleep?.latestSleepScore ?? null);
  const cpapNights = sleepInWindow.filter((s) => s.cpapUsed).length || (zkSleep?.cpapUsed ? 1 : 0);

  const nutritionInWindow = (input.nutritionLogs ?? []).filter((n) => inWindow(n.localDate));
  const zkFasting = input.decryptedContext?.fasting;
  const fastingWindow = input.fastingWindow || zkFasting?.fastingWindow || "Standard (12:12)";
  const avgHydrationCups =
    nutritionInWindow.length > 0
      ? Math.round((nutritionInWindow.reduce((acc, n) => acc + n.waterGlasses, 0) / nutritionInWindow.length) * 10) / 10
      : (zkFasting?.hydrationCupsToday ?? 0);
  const totalMealLogs =
    nutritionInWindow.reduce((acc, n) => acc + n.mealCount, 0) || (zkFasting?.mealLogsToday ?? 0);

  const highlights: string[] = [
    `Completed ${completedSessions}/${targetSessions} workout sessions (${completionPct}%) with ${totalVolumeLb.toLocaleString("en-US")} lb total volume.`,
    `Maintained ${weeklyConsistencyPct}% weekly habit consistency (${activeStreakDays}-day active streak).`,
    avgDurationHours !== null
      ? `Averaged ${avgDurationHours}h sleep per night (avg score ${avgSleepScore ?? "--"}/100${cpapNights > 0 ? `, CPAP logged ${cpapNights} nights` : ""}).`
      : "Log nightly sleep hours to unlock 7-day sleep recovery trends.",
    `Followed ${fastingWindow} eating window with ${avgHydrationCups} avg cups hydration/day and ${totalMealLogs} meal logs.`,
  ];

  const nextWeekFocus: string[] = [];
  if (completionPct < 80) {
    nextWeekFocus.push(`Schedule ${Math.max(1, targetSessions - completedSessions)} additional movement session(s) early in the week.`);
  } else {
    nextWeekFocus.push("Keep current training split momentum and progress working loads by 2.5-5% where form feels crisp.");
  }
  if (avgDurationHours !== null && avgDurationHours < 7.5) {
    nextWeekFocus.push("Protect an earlier wind-down window to push average sleep duration above 7.5 hours.");
  } else {
    nextWeekFocus.push("Keep your steady bedtime and morning hydration cadence intact.");
  }
  if (avgHydrationCups < 7) {
    nextWeekFocus.push("Aim for at least 8 cups of water daily during your fasting and eating windows.");
  }

  return {
    weekStart,
    weekEnd,
    generatedAt: new Date().toISOString(),
    displayName: input.displayName?.trim() || "Collective Wellness Member",
    workouts: {
      completedSessions,
      targetSessions,
      completionPct,
      totalVolumeLb,
    },
    habits: {
      completedCheckIns,
      possibleCheckIns,
      weeklyConsistencyPct,
      activeStreakDays,
    },
    sleep: {
      loggedNights,
      avgDurationHours,
      avgSleepScore,
      cpapNights,
    },
    nutrition: {
      fastingWindow,
      avgHydrationCups,
      totalMealLogs,
    },
    highlights,
    nextWeekFocus,
    disclaimer: MEDICAL_DISCLAIMER_FOOTER,
  };
}

function escapePdfText(raw: string): string {
  // Normalize non-ASCII punctuation to clean ASCII for Type1 Helvetica PDF encoding
  const ascii = raw
    .replace(/[—–]/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/·/g, "|")
    .replace(/[^\x20-\x7E]/g, "");
  return ascii.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function wrapLine(text: string, maxChars = 84): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [""];
}

/**
 * Generates a standards-compliant, zero-dependency PDF 1.4 binary document (`%PDF-1.4`)
 * containing the user's 7-day Collective Wellness Weekly Recap report.
 */
export function buildWeeklyRecapPdf(recap: WeeklyRecapReport): Uint8Array {
  const lines: Array<{ text: string; size: number; bold?: boolean; gap?: number }> = [
    { text: "COLLECTIVE WELLNESS - WEEKLY WELLNESS RECAP", size: 15, bold: true, gap: 22 },
    { text: `Member: ${recap.displayName}   |   Period: ${recap.weekStart} to ${recap.weekEnd}`, size: 10, gap: 20 },
    { text: "1. TRAINING & WORKOUT VOLUME", size: 12, bold: true, gap: 16 },
    {
      text: `Sessions Completed: ${recap.workouts.completedSessions}/${recap.workouts.targetSessions} (${recap.workouts.completionPct}%)   |   Total Volume: ${recap.workouts.totalVolumeLb.toLocaleString("en-US")} lb`,
      size: 10,
      gap: 18,
    },
    { text: "2. DAILY HABITS & CONSISTENCY", size: 12, bold: true, gap: 16 },
    {
      text: `Weekly Consistency: ${recap.habits.weeklyConsistencyPct}%   |   Active Streak: ${recap.habits.activeStreakDays} days   |   Check-ins: ${recap.habits.completedCheckIns}/${recap.habits.possibleCheckIns}`,
      size: 10,
      gap: 18,
    },
    { text: "3. SLEEP & RECOVERY", size: 12, bold: true, gap: 16 },
    {
      text: `Average Sleep: ${recap.sleep.avgDurationHours !== null ? `${recap.sleep.avgDurationHours}h` : "Unlogged"}   |   Avg Sleep Score: ${recap.sleep.avgSleepScore ?? "--"}/100   |   CPAP Nights: ${recap.sleep.cpapNights}`,
      size: 10,
      gap: 18,
    },
    { text: "4. FASTING & NUTRITION", size: 12, bold: true, gap: 16 },
    {
      text: `Fasting Window: ${recap.nutrition.fastingWindow}   |   Avg Hydration: ${recap.nutrition.avgHydrationCups} cups/day   |   Meals Logged: ${recap.nutrition.totalMealLogs}`,
      size: 10,
      gap: 20,
    },
    { text: "WEEKLY HIGHLIGHTS", size: 12, bold: true, gap: 15 },
  ];

  for (const h of recap.highlights) {
    for (const wrapped of wrapLine(`- ${h}`, 86)) {
      lines.push({ text: wrapped, size: 10, gap: 14 });
    }
  }

  lines.push({ text: "NEXT WEEK FOCUS", size: 12, bold: true, gap: 18 });
  for (const focus of recap.nextWeekFocus) {
    for (const wrapped of wrapLine(`- ${focus}`, 86)) {
      lines.push({ text: wrapped, size: 10, gap: 14 });
    }
  }

  lines.push({ text: " ", size: 8, gap: 14 });
  for (const wrapped of wrapLine(recap.disclaimer, 92)) {
    lines.push({ text: wrapped, size: 8, gap: 11 });
  }

  const streamOps: string[] = [];
  let y = 752;
  for (const line of lines) {
    if (y < 42) break;
    const fontRef = line.bold ? "/F2" : "/F1";
    streamOps.push(`BT ${fontRef} ${line.size} Tf 48 ${y} Td (${escapePdfText(line.text)}) Tj ET`);
    y -= line.gap ?? 14;
  }

  const contentStream = `${streamOps.join("\n")}\n`;
  const encoder = new TextEncoder();
  const contentByteLen = encoder.encode(contentStream).length;

  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n",
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
    `6 0 obj\n<< /Length ${contentByteLen} >>\nstream\n${contentStream}endstream\nendobj\n`,
  ];

  const header = "%PDF-1.4\n";
  const parts: string[] = [header];
  const offsets: number[] = [0];
  let bytePos = encoder.encode(header).length;

  for (const obj of objects) {
    offsets.push(bytePos);
    parts.push(obj);
    bytePos += encoder.encode(obj).length;
  }

  const xrefStart = bytePos;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
  for (let i = 1; i <= objects.length; i += 1) {
    xrefLines.push(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  parts.push(xrefLines.join(""));
  parts.push(trailer);

  return encoder.encode(parts.join(""));
}
