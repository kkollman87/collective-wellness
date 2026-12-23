import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const failures = [];

function checkFile(relPath, assertions) {
  const fullPath = path.join(root, relPath);
  if (!fs.existsSync(fullPath)) {
    failures.push(`Missing required security file: ${relPath}`);
    return;
  }
  const content = fs.readFileSync(fullPath, "utf8");
  for (const { label, pattern } of assertions) {
    if (!pattern.test(content)) {
      failures.push(`[${relPath}] Failed check: ${label}`);
    }
  }
}

function walkSourceFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const next = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(next, out);
    } else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) {
      out.push(next);
    }
  }
  return out;
}

// 1. Verify HMAC-SHA256 constant-time signature enforcement on wearable webhooks.
checkFile("src/lib/wearables-hmac.ts", [
  { label: "uses node:crypto createHmac and timingSafeEqual", pattern: /timingSafeEqual/ },
  { label: "uses SHA-256 HMAC", pattern: /createHmac\(\s*["']sha256["']/ },
  { label: "enforces replay timestamp window", pattern: /MAX_TIMESTAMP_SKEW_SECONDS/ },
]);

checkFile("src/app/api/wearables/webhook/[provider]/route.ts", [
  { label: "calls verifyWearableWebhookSignature", pattern: /verifyWearableWebhookSignature\(/ },
  { label: "enforces payload byte limit", pattern: /MAX_WEBHOOK_BYTES/ },
  { label: "sets no-store cache headers", pattern: /NO_STORE_HEADERS/ },
]);

// 1b. Verify AES-256-GCM authenticated encryption for Mindfulness Journal & authenticated WebSocket telemetry.
checkFile("src/lib/journal-crypto.ts", [
  { label: "uses AES-256-GCM authenticated cipher", pattern: /aes-256-gcm/ },
  { label: "generates fresh random IV per field", pattern: /randomBytes\(/ },
  { label: "enforces GCM authentication tags", pattern: /getAuthTag\([\s\S]*setAuthTag\(/ },
]);

checkFile("src/app/api/telemetry/ws-handler.ts", [
  { label: "authenticates WebSocket upgrades via session cookie", pattern: /verifySessionToken\(/ },
  { label: "enforces max WebSocket frame byte limit", pattern: /MAX_WS_FRAME_BYTES/ },
  { label: "computes RFC 6455 Sec-WebSocket-Accept key", pattern: /computeWebSocketAcceptKey\(/ },
]);

checkFile("src/app/api/telemetry/route.ts", [
  { label: "authenticates telemetry endpoints via session token", pattern: /verifySessionToken\(/ },
  { label: "sets no-store cache headers", pattern: /NO_STORE_HEADERS/ },
]);

checkFile("src/app/api/telemetry/coaching/route.ts", [
  { label: "authenticates coaching notification endpoint via session token", pattern: /verifySessionToken\(/ },
  { label: "sets no-store cache headers", pattern: /NO_STORE_HEADERS/ },
]);

checkFile("src/app/api/sync/route.ts", [
  { label: "authenticates Neon batch sync endpoint via session token", pattern: /verifySessionToken\(/ },
  { label: "enforces bounded batch mutation limit", pattern: /MAX_BATCH_MUTATIONS/ },
  { label: "enforces idempotency receipt deduplication", pattern: /offline_sync_receipts/ },
  { label: "sets no-store cache headers", pattern: /NO_STORE_HEADERS/ },
]);

checkFile("src/lib/coach-crypto.ts", [
  { label: "uses PBKDF2-SHA256 client key derivation", pattern: /PBKDF2/ },
  { label: "derives non-extractable AES-GCM-256 CryptoKey", pattern: /name:\s*["']AES-GCM["'],\s*length:\s*256[\s\S]*?false/ },
  { label: "uses cryptographically random salt and IV", pattern: /getRandomValues\(/ },
]);

checkFile("src/app/api/coach/chat/route.ts", [
  { label: "authenticates AI coach endpoints via session token", pattern: /verifySessionToken\(/ },
  { label: "enforces zero-knowledge request key hygiene", pattern: /assertZeroKnowledgeRequestHygiene\(/ },
  { label: "enforces strict medical safety guardrails", pattern: /evaluateMedicalGuardrails\([\s\S]*enforceOutputMedicalGuardrails\(/ },
  { label: "sets no-store cache headers", pattern: /NO_STORE_HEADERS/ },
]);

checkFile("src/app/api/gamification/route.ts", [
  { label: "authenticates gamification endpoints via session token", pattern: /verifySessionToken\(/ },
  { label: "sets no-store cache headers", pattern: /NO_STORE_HEADERS/ },
]);

// 2. Verify HTTP security headers in next.config.ts.
checkFile("next.config.ts", [
  { label: "disables X-Powered-By", pattern: /poweredByHeader:\s*false/ },
  { label: "sets X-Content-Type-Options", pattern: /X-Content-Type-Options/ },
  { label: "sets X-Frame-Options", pattern: /X-Frame-Options/ },
  { label: "sets Strict-Transport-Security", pattern: /Strict-Transport-Security/ },
  { label: "sets Referrer-Policy", pattern: /Referrer-Policy/ },
  { label: "sets Content-Security-Policy", pattern: /Content-Security-Policy/ },
  { label: "sets Permissions-Policy", pattern: /Permissions-Policy/ },
]);

// 3. Verify CI/CD workflows enforce least-privilege permissions.
const workflowDir = path.join(root, ".github", "workflows");
if (!fs.existsSync(workflowDir)) {
  failures.push("Missing .github/workflows directory");
} else {
  for (const file of fs.readdirSync(workflowDir).filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"))) {
    const rel = path.join(".github", "workflows", file);
    checkFile(rel, [
      { label: "declares explicit permissions block", pattern: /^permissions:/m },
    ]);
  }
}

// 4. Scan src/ for hardcoded secrets or unsafe HTML sinks.
const SECRET_PATTERNS = [
  { label: "hardcoded private key", pattern: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { label: "hardcoded OpenAI key", pattern: /\bsk-[A-Za-z0-9]{32,}\b/ },
  { label: "hardcoded Postgres credential URI", pattern: /postgres(?:ql)?:\/\/[^:\s]+:[^@\s]+@[^/\s]+/i },
  { label: "unsafe dangerouslySetInnerHTML sink", pattern: /dangerouslySetInnerHTML/ },
];

for (const filePath of walkSourceFiles(path.join(root, "src"))) {
  const content = fs.readFileSync(filePath, "utf8");
  const rel = path.relative(root, filePath);
  for (const rule of SECRET_PATTERNS) {
    if (rule.pattern.test(content)) {
      failures.push(`[${rel}] Disallowed pattern detected: ${rule.label}`);
    }
  }
}

if (failures.length > 0) {
  console.error("SECURITY AUDIT FAILED:");
  for (const item of failures) console.error(` - ${item}`);
  process.exit(1);
}

console.log("SECURITY AUDIT PASSED: HMAC verification, HTTP headers, workflow permissions, and secret scans clean.");
