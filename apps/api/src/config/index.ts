import { config, parse } from "dotenv";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
config({
  path: fileURLToPath(new URL("../../../../.env", import.meta.url)),
  quiet: true,
} as any);
export const webOrigin = process.env.WEB_ORIGIN || "http://localhost:3000";
export const apiOrigin = process.env.API_ORIGIN || "http://localhost:4000";
export const ownerEmail = process.env.OWNER_EMAIL?.toLowerCase();
/** Comma-separated chrome-extension://<id> origins allowed for CORS + mutating POSTs. */
export const extensionOrigins = (process.env.EXTENSION_ORIGINS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

/** localhost and 127.0.0.1 are different origins; accept both for local WEB_ORIGIN. */
export function localWebOrigins(origin = webOrigin) {
  const out = new Set<string>([origin]);
  try {
    const u = new URL(origin);
    if (u.hostname === "localhost" || u.hostname === "127.0.0.1") {
      const twin = new URL(origin);
      twin.hostname = u.hostname === "localhost" ? "127.0.0.1" : "localhost";
      out.add(twin.origin);
    }
  } catch {
    /* ignore */
  }
  for (const extra of (process.env.PUBLIC_PORTFOLIO_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)) {
    out.add(extra);
  }
  return [...out];
}

const localWeb =
  /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(webOrigin);

export function isAllowedBrowserOrigin(origin: string | undefined) {
  const value = String(origin || "");
  if (!value) return false;
  if (localWebOrigins().includes(value)) return true;
  if (extensionOrigins.includes(value)) return true;
  // Unpacked local extensions get a new chrome-extension:// id until it is pinned.
  // Owner auth still applies; this only unblocks Mark Applied and other POSTs.
  return localWeb && /^chrome-extension:\/\/[a-p]{32}$/i.test(value);
}
export const redisConnection = {
  url: process.env.REDIS_URL || "redis://localhost:6379",
  maxRetriesPerRequest: null,
};
export function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be configured`);
  return value;
}

// Clerk CLI initializes the Next.js workspace. Reuse those exact development keys locally.
const clerkEnv = fileURLToPath(
  new URL("../../../web/.env.local", import.meta.url),
);
if (existsSync(clerkEnv)) {
  const values = parse(readFileSync(clerkEnv));
  for (const key of ["CLERK_SECRET_KEY", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"])
    if (!process.env[key] && values[key]) process.env[key] = values[key];
}
