// Step 2.6: fail CI if a tracked file looks like it holds a credential.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const PATTERNS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "private key"],
  [/\b\d{8,10}:[A-Za-z0-9_-]{35}\b/, "Telegram bot token"],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}\b/, "GitHub token"],
  [/\bsk-[A-Za-z0-9_-]{20,}\b/, "API secret key"],
  [/\bAKIA[0-9A-Z]{16}\b/, "AWS access key"],
  // Shop credentials: agent, owner, customer, service, OAuth access, refresh and upload permit.
  [/\bhsk[aocsmru]_[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/, "Shop token"],
  [/CLOUDFLARE_API_TOKEN\s*[=:]\s*["']?[A-Za-z0-9_-]{20,}/, "Cloudflare token"],
];
const SKIP = /\.(zip|png|jpe?g|gif|webp|ico|pdf|lock)$|package-lock\.json$/;

const files = execFileSync("git", ["ls-files"], { encoding: "utf8" }).split("\n").filter(Boolean);
let found = 0;
for (const file of files) {
  if (SKIP.test(file)) continue;
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  for (const [pattern, label] of PATTERNS) {
    if (pattern.test(text)) {
      console.error(`${file}: possible ${label}`);
      found++;
    }
  }
}
if (found > 0) process.exit(1);
console.log(`check-secrets: ${files.length} tracked files clean`);
