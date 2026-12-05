export const MEDITATION_VIDEOS = [
  { id: "tuPW7oOudVc", title: "10 Minute Guided Meditation for Stress & Anxiety", channel: "Great Meditation" },
  { id: "xv-ejEOogaA", title: "A 10-Minute Journey to Inner Peace", channel: "Guided Meditation" },
  { id: "hJDsZAcmesM", title: "Finding Peace Within", channel: "Great Meditation" },
  { id: "om60E7Rlhks", title: "10 Minute Guided Meditation for Change & Letting Go", channel: "Great Meditation" },
  { id: "HRBvYbbqlBM", title: "A New You (10 Minute Guided Meditation)", channel: "Great Meditation" },
  { id: "G00US93ll7M", title: "Become the Observer and Find Inner Peace", channel: "Great Meditation" },
  { id: "DW8J91qQuuU", title: "You Have So Much to Celebrate", channel: "Great Meditation" },
] as const;

export function dailyMeditations(dateKey: string) {
  let seed = 2166136261;
  for (const char of dateKey) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619) >>> 0;
  const pool = [...MEDITATION_VIDEOS];
  for (let i = pool.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const index = seed % (i + 1);
    [pool[i], pool[index]] = [pool[index], pool[i]];
  }
  return pool.slice(0, 3);
}

export const COMMUNITY_CATEGORIES = ["Local activities", "Live music gatherings", "Live music", "Street fairs", "Cultural events", "Free community classes"] as const;

export function isValidAlarmTime(value: string): boolean {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}
