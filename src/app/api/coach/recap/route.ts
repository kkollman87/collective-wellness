import { cookies } from "next/headers";
import { handleApiError, NO_STORE_HEADERS, parseJsonObject } from "../../../../lib/api-error";
import type { DecryptedCoachContext } from "../../../../lib/coach-crypto";
import { sql } from "../../../../lib/db";
import { SESSION_COOKIE, verifySessionToken } from "../../../../lib/session";
import { aggregateWeeklyRecap, buildWeeklyRecapPdf } from "../../../../lib/weekly-recap";

async function sessionUserId() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value)?.sub ?? null;
}

type WorkoutLogRow = {
  day_key: string;
  local_date: string;
  completed: boolean;
  notes: { exercises?: Array<{ sets?: number; reps?: number; weightLbs?: number }> } | null;
};

type HabitLogRow = {
  habit_key: string;
  local_date: string;
  completed: boolean;
};

type SleepLogRow = {
  local_date: string;
  duration_minutes: number;
  sleep_score: number;
  cpap_used: boolean;
};

type NutritionLogRow = {
  local_date: string;
  water_glasses: number;
  meals: unknown[] | null;
};

type UserMetaRow = {
  display_name: string | null;
  onboarding_profile: { workoutDays?: number; fastingWindow?: string; habitBaselines?: { dailyHabits?: string[] } } | null;
};

function computeRowVolume(notes: WorkoutLogRow["notes"]): number {
  const exercises = Array.isArray(notes?.exercises) ? notes.exercises : [];
  return exercises.reduce((total, ex) => {
    const sets = typeof ex.sets === "number" ? ex.sets : 0;
    const reps = typeof ex.reps === "number" ? ex.reps : 0;
    const wt = typeof ex.weightLbs === "number" ? ex.weightLbs : 0;
    return total + sets * reps * wt;
  }, 0);
}

async function loadNeonWeeklyData(userId: string) {
  const safeQuery = async <T,>(fn: () => Promise<T[]>): Promise<T[]> => {
    try {
      return await fn();
    } catch {
      return [];
    }
  };

  const [workoutRows, habitRows, sleepRows, nutritionRows, metaRows] = await Promise.all([
    safeQuery<WorkoutLogRow>(
      () => sql`SELECT day_key, local_date::text AS local_date, completed, notes
        FROM workout_logs
        WHERE user_id = ${userId}
        ORDER BY local_date DESC
        LIMIT 21` as Promise<WorkoutLogRow[]>,
    ),
    safeQuery<HabitLogRow>(
      () => sql`SELECT habit_key, local_date::text AS local_date, completed
        FROM habit_logs
        WHERE user_id = ${userId}
        ORDER BY local_date DESC
        LIMIT 84` as Promise<HabitLogRow[]>,
    ),
    safeQuery<SleepLogRow>(
      () => sql`SELECT local_date::text AS local_date, duration_minutes, sleep_score, cpap_used
        FROM sleep_logs
        WHERE user_id = ${userId}
        ORDER BY local_date DESC
        LIMIT 14` as Promise<SleepLogRow[]>,
    ),
    safeQuery<NutritionLogRow>(
      () => sql`SELECT local_date::text AS local_date, water_glasses, meals
        FROM nutrition_daily_logs
        WHERE user_id = ${userId}
        ORDER BY local_date DESC
        LIMIT 14` as Promise<NutritionLogRow[]>,
    ),
    safeQuery<UserMetaRow>(
      () => sql`SELECT u.display_name, s.onboarding_profile
        FROM users u
        LEFT JOIN user_settings s ON s.user_id = u.id
        WHERE u.id = ${userId}
        LIMIT 1` as Promise<UserMetaRow[]>,
    ),
  ]);

  const meta = metaRows[0];
  return {
    displayName: meta?.display_name ?? undefined,
    fastingWindow: meta?.onboarding_profile?.fastingWindow ?? undefined,
    weeklyWorkoutTarget: meta?.onboarding_profile?.workoutDays ?? undefined,
    totalHabitsPerDay: meta?.onboarding_profile?.habitBaselines?.dailyHabits?.length ?? undefined,
    workoutLogs: workoutRows.map((w) => ({
      dayKey: w.day_key,
      localDate: w.local_date.slice(0, 10),
      completed: Boolean(w.completed),
      volumeLb: computeRowVolume(w.notes),
    })),
    habitLogs: habitRows.map((h) => ({
      habitKey: h.habit_key,
      localDate: h.local_date.slice(0, 10),
      completed: Boolean(h.completed),
    })),
    sleepLogs: sleepRows.map((s) => ({
      localDate: s.local_date.slice(0, 10),
      durationMinutes: Number(s.duration_minutes) || 0,
      sleepScore: Number(s.sleep_score) || 0,
      cpapUsed: Boolean(s.cpap_used),
    })),
    nutritionLogs: nutritionRows.map((n) => ({
      localDate: n.local_date.slice(0, 10),
      waterGlasses: Number(n.water_glasses) || 0,
      mealCount: Array.isArray(n.meals) ? n.meals.length : 0,
    })),
  };
}

function pdfResponse(pdfBytes: Uint8Array, weekEnd: string): Response {
  const filename = `collective-wellness-weekly-recap-${weekEnd}.pdf`;
  return new Response(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      ...NO_STORE_HEADERS,
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Length": String(pdfBytes.byteLength),
    },
  });
}

export async function GET(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to generate your Weekly Wellness Recap." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const url = new URL(request.url);
    const weekEndDate = url.searchParams.get("weekEnd") ?? undefined;
    const format = url.searchParams.get("format")?.trim().toLowerCase() ?? "json";

    const neonData = await loadNeonWeeklyData(userId);
    const recap = aggregateWeeklyRecap({ ...neonData, weekEndDate });

    if (format === "pdf") {
      const pdfBytes = buildWeeklyRecapPdf(recap);
      return pdfResponse(pdfBytes, recap.weekEnd);
    }

    return Response.json({ ok: true, recap }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handleApiError(error, "coach/recap/GET", "Unable to generate Weekly Wellness Recap right now.");
  }
}

export async function POST(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return Response.json(
        { error: "Sign in to generate your Weekly Wellness Recap." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const parsed = await parseJsonObject(request, "Invalid weekly recap request.", 32 * 1024);
    if (!parsed.ok) return parsed.response;

    const weekEndDate = typeof parsed.body.weekEnd === "string" ? parsed.body.weekEnd.trim() : undefined;
    const format = typeof parsed.body.format === "string" ? parsed.body.format.trim().toLowerCase() : "json";
    const displayName = typeof parsed.body.displayName === "string" ? parsed.body.displayName.trim() : undefined;
    const decryptedContext =
      parsed.body.decryptedContext && typeof parsed.body.decryptedContext === "object" && !Array.isArray(parsed.body.decryptedContext)
        ? (parsed.body.decryptedContext as Partial<DecryptedCoachContext>)
        : null;

    const neonData = await loadNeonWeeklyData(userId);
    const recap = aggregateWeeklyRecap({
      ...neonData,
      ...(displayName ? { displayName } : {}),
      weekEndDate,
      decryptedContext,
    });

    if (format === "pdf") {
      const pdfBytes = buildWeeklyRecapPdf(recap);
      return pdfResponse(pdfBytes, recap.weekEnd);
    }

    return Response.json({ ok: true, recap }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handleApiError(error, "coach/recap/POST", "Unable to generate Weekly Wellness Recap right now.");
  }
}
