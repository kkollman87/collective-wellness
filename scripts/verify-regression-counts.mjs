import fs from "node:fs";

const [vitestLogPath, playwrightLogPath] = process.argv.slice(2);
if (!vitestLogPath || !playwrightLogPath) {
  console.error("Usage: node scripts/verify-regression-counts.mjs <vitest-log> <playwright-log>");
  process.exit(2);
}

const vitestLog = fs.readFileSync(vitestLogPath, "utf8");
const playwrightLog = fs.readFileSync(playwrightLogPath, "utf8");
const vitestCount = Number(vitestLog.match(/Tests\s+(\d+)\s+passed/)?.[1] ?? 0);
const playwrightCount = Number(playwrightLog.match(/(?:^|\n)\s*(\d+)\s+passed\s+\(/)?.[1] ?? 0);
const total = vitestCount + playwrightCount;

console.log(`Regression count: Vitest ${vitestCount}/75, Playwright ${playwrightCount}/45, total ${total}/120 minimum.`);
if (vitestCount < 75 || playwrightCount < 45 || total < 120) process.exit(1);
