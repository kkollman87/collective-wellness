import fs from "node:fs";

const [vitestLogPath, playwrightLogPath] = process.argv.slice(2);
if (!vitestLogPath || !playwrightLogPath) {
  console.error("Usage: node scripts/verify-regression-counts.mjs <vitest-log> <playwright-log>");
  process.exit(2);
}

const vitestLog = fs.readFileSync(vitestLogPath, "utf8");
const playwrightLog = fs.readFileSync(playwrightLogPath, "utf8");
const stripAnsi = (value) => value.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "");
const cleanVitestLog = stripAnsi(vitestLog);
const cleanPlaywrightLog = stripAnsi(playwrightLog);
const vitestCount = Number(cleanVitestLog.match(/\bTests\s+(\d+)\s+passed\b/)?.[1] ?? 0);
const playwrightSummary = cleanPlaywrightLog.split(/\r?\n/).map((line) => line.trim()).filter((line) => /^\d+\s+passed\b/.test(line)).at(-1);
const playwrightCount = Number(playwrightSummary?.match(/^(\d+)\s+passed\b/)?.[1] ?? 0);
const total = vitestCount + playwrightCount;

console.log(`Regression count: Vitest ${vitestCount}/75, Playwright ${playwrightCount}/45, total ${total}/120 minimum.`);
if (vitestCount < 75 || playwrightCount < 45 || total < 120) process.exit(1);
