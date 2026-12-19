/** Defaults for local Docker stack. Override via chrome.storage.sync. */
export const DEFAULTS = {
  webOrigin: "http://localhost:3000",
  apiOrigin: "http://localhost:4000",
};

export async function getConfig() {
  const stored = await chrome.storage.sync.get(["webOrigin", "apiOrigin"]);
  return {
    webOrigin: stored.webOrigin || DEFAULTS.webOrigin,
    apiOrigin: stored.apiOrigin || DEFAULTS.apiOrigin,
  };
}

/** localhost and 127.0.0.1 are different origins; query both for Clerk bridge tabs. */
export function webOriginVariants(origin) {
  const out = new Set([origin]);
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
  return [...out];
}
