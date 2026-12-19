import { getConfig, webOriginVariants } from "./config.js";

/** In-memory only — never persist resume PDFs. */
const session = {
  token: null,
  tokenAt: 0,
  pdfCache: new Map(),
  /** @type {null | { url: string, draftId?: string|null, jobId?: string|null, title?: string|null, company?: string|null, autoFill?: boolean, autoApplyMode?: string, queue?: any[], at: number }} */
  pendingApply: null,
  /** tabId -> last autofill payload summary */
  tabInfo: new Map(),
  /** tabId -> JobNester job opened from a listing or apply link */
  applyTabs: new Map(),
  /** Local answer-memory bank (indexed) — synced from API + captures. */
  answerMemory: [],
  answerMemoryIndex: Object.create(null),
};

const MEMORY_STORAGE_KEY = "answerMemoryBank";
const TOKEN_STORAGE_KEY = "clerkSessionToken";

const TOKEN_TTL_MS = 50_000;
const PENDING_TTL_MS = 15 * 60_000;
let tokenRefresh = null;

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender)
    .then(sendResponse)
    .catch((err) =>
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  return true;
});

chrome.runtime.onMessageExternal.addListener((message, _sender, sendResponse) => {
  if (message?.type === "PING") {
    sendResponse({
      ok: true,
      installed: true,
      version: chrome.runtime.getManifest().version,
    });
    return false;
  }
  if (message?.type === "PENDING_APPLY") {
    handleMessage(message, _sender)
      .then(sendResponse)
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    return true;
  }
  return false;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  session.tabInfo.delete(tabId);
  session.applyTabs.delete(tabId);
});

function isJobNesterTabUrl(url) {
  try {
    const host = new URL(String(url || "")).hostname.replace(/^www\./i, "");
    return host === "localhost" || host === "127.0.0.1";
  } catch {
    return false;
  }
}

function bindPendingToTab(tabId, url) {
  const pending = getFreshPending();
  if (!tabId || !pending) return null;
  if (url && isJobNesterTabUrl(url)) return session.applyTabs.get(tabId) || null;
  const existing = session.applyTabs.get(tabId);
  if (existing && Date.now() - existing.at <= PENDING_TTL_MS) return existing;
  if (!pending.jobId && !pending.draftId) return null;
  const bound = {
    jobId: pending.jobId || null,
    draftId: pending.draftId || null,
    title: pending.title || null,
    company: pending.company || null,
    sourceUrl: pending.url || "",
    at: pending.at,
  };
  session.applyTabs.set(tabId, bound);
  return bound;
}

chrome.tabs.onCreated.addListener((tab) => {
  if (tab?.id) bindPendingToTab(tab.id, tab.pendingUrl || tab.url || "");
});

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status !== "loading" && !info.url) return;
  const url = tab?.url || info.url || "";
  if (session.applyTabs.has(tabId)) return;
  const pending = getFreshPending();
  if (pending && url && urlsLooselyMatchSafe(pending.url, url)) {
    bindPendingToTab(tabId, url);
  }
});

async function handleMessage(message, sender) {
  switch (message?.type) {
    case "CACHE_TOKEN":
      if (message.token) await persistToken(message.token);
      return { ok: true };
    case "PENDING_APPLY":
      return setPendingApply(message);
    case "GET_PENDING_APPLY":
      await restorePendingApply();
      return {
        ok: true,
        pending: getFreshPending(),
        tabInfo: sender?.tab?.id
          ? session.tabInfo.get(sender.tab.id) || null
          : null,
      };
    case "GET_STATUS":
      return getStatus();
    case "FETCH_AUTOFILL": {
      const [active] = sender?.tab?.id
        ? [sender.tab]
        : await chrome.tabs.query({ active: true, currentWindow: true });
      const data = await resolveAutofillForUrl(
        message.url,
        active?.id,
        message.draftId,
        message.jobId,
      );
      return { ok: true, data };
    }
    case "FETCH_PDF":
      return fetchPdf(message.draftId, message.pdfUrl);
    case "DOWNLOAD_PDF":
      return downloadPdfForUi(message.draftId, message.pdfUrl, message.fileName);
    case "API_ACTION":
      return apiAction(message.action, message.data);
    case "FILL_ACTIVE_TAB":
      return fillActiveTab(
        message.payload,
        message.pdfBase64,
        message.fileName,
        message.tabId,
      );
    case "APPLY_PAGE_READY":
      return onApplyPageReady(message.url, sender?.tab);
    case "BANNER_FILL":
      return bannerFill(sender?.tab, message.overrides || {});
    case "BANNER_DOWNLOAD":
      return bannerDownload(sender?.tab);
    case "BANNER_REGENERATE":
      return bannerRegenerate(sender?.tab, message.note || "");
    case "MARK_APPLIED":
      return markApplied(sender?.tab, message);
    case "SAVE_ANSWERS":
      return saveAnswers(sender?.tab, message);
    case "OPEN_NEXT_APPLY":
      return openNextApply(sender?.tab);
    case "AUTONOMOUS_CONTINUE":
      return autonomousContinue(sender?.tab, message);
    case "CLEAR_PDF_CACHE":
      session.pdfCache.clear();
      return { ok: true };
    case "OPEN_WEB": {
      const { webOrigin } = await getConfig();
      const path = message.path || "/";
      await chrome.tabs.create({ url: `${webOrigin}${path}` });
      return { ok: true };
    }
    default:
      return { ok: false, error: "Unknown message" };
  }
}

function getFreshPending() {
  if (!session.pendingApply) return null;
  if (Date.now() - session.pendingApply.at > PENDING_TTL_MS) {
    session.pendingApply = null;
    return null;
  }
  return session.pendingApply;
}

async function restorePendingApply() {
  if (getFreshPending()) return session.pendingApply;
  try {
    const stored = await chrome.storage.session.get("pendingApply");
    if (stored?.pendingApply) session.pendingApply = stored.pendingApply;
  } catch {
    /* session storage may be unavailable */
  }
  return getFreshPending();
}

function urlsLooselyMatchSafe(a, b) {
  try {
    return urlsLooselyMatch(a, b);
  } catch {
    return false;
  }
}

function applyContextForTab(tabId, url) {
  const bound = tabId != null ? session.applyTabs.get(tabId) : null;
  if (bound && Date.now() - bound.at <= PENDING_TTL_MS) return bound;
  const pending = getFreshPending();
  if (!pending) return null;
  if (!url || urlsLooselyMatchSafe(pending.url, url)) return pending;
  return null;
}

async function setPendingApply(message) {
  const queue = Array.isArray(message.queue)
    ? message.queue
        .filter((item) => item?.url)
        .map((item) => ({
          url: String(item.url),
          draftId: item.draftId || null,
          jobId: item.jobId || null,
          title: item.title || null,
          company: item.company || null,
        }))
    : session.pendingApply?.queue || [];
  session.pendingApply = {
    url: String(message.url || ""),
    draftId: message.draftId || null,
    jobId: message.jobId || null,
    title: message.title || null,
    company: message.company || null,
    autoFill: message.autoFill !== false && !!message.draftId,
    autoApplyMode:
      message.autoApplyMode === "assist" ||
      message.autoApplyMode === "autonomous"
        ? message.autoApplyMode
        : session.pendingApply?.autoApplyMode || "off",
    queue,
    at: Date.now(),
  };
  await chrome.storage.session.set({ pendingApply: session.pendingApply });
  if (session.pendingApply.draftId) {
    void fetchPdf(session.pendingApply.draftId).catch(() => {});
  }
  return { ok: true, pending: session.pendingApply };
}

function peekNextApply() {
  const pending = getFreshPending();
  return pending?.queue?.[0] || null;
}

function indexMemory(items) {
  const index = Object.create(null);
  for (const item of items || []) {
    if (!item?.key || !item.value) continue;
    index[item.key] = item;
  }
  return index;
}

async function loadMemoryBank() {
  try {
    const stored = await chrome.storage.local.get(MEMORY_STORAGE_KEY);
    const bank = stored?.[MEMORY_STORAGE_KEY];
    if (Array.isArray(bank?.items)) {
      session.answerMemory = bank.items;
      session.answerMemoryIndex = indexMemory(bank.items);
    }
  } catch {
    /* ignore */
  }
  return session.answerMemory;
}

async function persistMemoryBank(items) {
  const list = Array.isArray(items) ? items.slice(0, 80) : [];
  session.answerMemory = list;
  session.answerMemoryIndex = indexMemory(list);
  try {
    await chrome.storage.local.set({
      [MEMORY_STORAGE_KEY]: {
        items: list,
        updatedAt: new Date().toISOString(),
      },
    });
  } catch {
    /* ignore quota */
  }
  return list;
}

async function mergeLocalMemory(incoming) {
  if (!Array.isArray(incoming) || !incoming.length) return session.answerMemory;
  const map = new Map(
    (session.answerMemory || []).map((item) => [item.key, item]),
  );
  for (const item of incoming) {
    if (!item?.key || !String(item.value || "").trim()) continue;
    map.set(item.key, {
      key: item.key,
      label: String(item.label || item.key).slice(0, 200),
      value: String(item.value).trim().slice(0, 2000),
      kind: item.kind || "text",
      updatedAt: item.updatedAt || new Date().toISOString(),
    });
  }
  const merged = [...map.values()]
    .sort((a, b) =>
      String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")),
    )
    .slice(0, 80);
  return persistMemoryBank(merged);
}

async function getStatus() {
  const cfg = await getConfig();
  const token = await ensureToken();
  if (!session.answerMemory.length) await loadMemoryBank();
  return {
    ok: true,
    signedIn: !!token,
    webOrigin: cfg.webOrigin,
    apiOrigin: cfg.apiOrigin,
    extensionId: chrome.runtime.id,
    extensionOrigin: `chrome-extension://${chrome.runtime.id}`,
    pending: getFreshPending(),
    next: peekNextApply(),
    memoryCount: session.answerMemory.length,
  };
}

function jwtStillFresh(token) {
  try {
    const payload = JSON.parse(
      atob(String(token).split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
    );
    return Number(payload.exp) * 1000 > Date.now() + 8_000;
  } catch {
    return false;
  }
}

async function persistToken(token) {
  if (!token) return;
  session.token = token;
  session.tokenAt = Date.now();
  await chrome.storage.session.set({
    [TOKEN_STORAGE_KEY]: { token, at: session.tokenAt },
  });
}

async function restorePersistedToken() {
  if (session.token && jwtStillFresh(session.token)) return session.token;
  const stored = await chrome.storage.session.get(TOKEN_STORAGE_KEY);
  const token = stored?.[TOKEN_STORAGE_KEY]?.token;
  if (token && jwtStillFresh(token)) {
    session.token = token;
    session.tokenAt = stored[TOKEN_STORAGE_KEY].at || Date.now();
    return token;
  }
  return null;
}

async function tokenFromCookies() {
  const { webOrigin } = await getConfig();
  for (const origin of webOriginVariants(webOrigin)) {
    try {
      const cookies = await chrome.cookies.getAll({ url: origin });
      const sessionCookie = cookies.find(
        (cookie) =>
          cookie.name === "__session" || cookie.name.startsWith("__session_"),
      );
      if (sessionCookie?.value && jwtStillFresh(sessionCookie.value))
        return sessionCookie.value;
    } catch {
      /* cookies permission may still be pending after reload */
    }
  }
  return null;
}

async function tokenFromJobNesterTabs() {
  const { webOrigin } = await getConfig();
  const patterns = webOriginVariants(webOrigin).flatMap((origin) => [
    `${origin}/*`,
  ]);
  const tabs = await chrome.tabs.query({ url: patterns });
  for (const tab of tabs) {
    if (!tab.id) continue;
    const token = await tokenFromTab(tab.id);
    if (token) return token;
  }
  return null;
}

async function tokenFromTab(tabId) {
  try {
    let res = await chrome.tabs.sendMessage(tabId, {
      type: "GET_CLERK_TOKEN",
    });
    if (!res?.token) {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ["bridge.js"],
      });
      res = await chrome.tabs.sendMessage(tabId, {
        type: "GET_CLERK_TOKEN",
      });
    }
    return res?.token || null;
  } catch {
    return null;
  }
}

function waitForTabComplete(tabId, timeoutMs = 15000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve(false);
    }, timeoutMs);
    function onUpdated(id, info) {
      if (id !== tabId || info.status !== "complete") return;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve(true);
    }
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.get(tabId).then((tab) => {
      if (tab?.status === "complete") {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(onUpdated);
        resolve(true);
      }
    }).catch(() => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve(false);
    });
  });
}

async function refreshTokenFromWebApp() {
  if (tokenRefresh) return tokenRefresh;
  tokenRefresh = (async () => {
    const fromTabs = await tokenFromJobNesterTabs();
    if (fromTabs) return fromTabs;
    const { webOrigin } = await getConfig();
    let createdId = null;
    try {
      const tab = await chrome.tabs.create({
        url: `${webOrigin}/jobs`,
        active: false,
      });
      createdId = tab.id || null;
      if (!createdId) return null;
      await waitForTabComplete(createdId);
      for (let i = 0; i < 8; i++) {
        const token = await tokenFromTab(createdId);
        if (token) return token;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      return (await tokenFromCookies()) || null;
    } catch {
      return null;
    } finally {
      if (createdId) {
        try {
          await chrome.tabs.remove(createdId);
        } catch {
          /* tab may already be closed */
        }
      }
    }
  })().finally(() => {
    tokenRefresh = null;
  });
  return tokenRefresh;
}

async function ensureToken(force = false) {
  if (!force) {
    const restored = await restorePersistedToken();
    if (restored) return restored;
  } else {
    session.token = null;
    session.tokenAt = 0;
  }

  const fromTabs = await tokenFromJobNesterTabs();
  if (fromTabs) {
    await persistToken(fromTabs);
    return fromTabs;
  }

  const fromCookies = await tokenFromCookies();
  if (fromCookies) {
    await persistToken(fromCookies);
    return fromCookies;
  }

  const refreshed = await refreshTokenFromWebApp();
  if (refreshed) {
    await persistToken(refreshed);
    return refreshed;
  }
  return null;
}

async function apiFetch(path, init = {}, retried = false) {
  const { apiOrigin, webOrigin } = await getConfig();
  const token = await ensureToken(retried);
  if (!token) {
    const err = new Error(
      `Open JobNester at ${webOrigin}, sign in, then try again.`,
    );
    err.code = "SIGNED_OUT";
    throw err;
  }
  const headers = new Headers(init.headers || {});
  headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type"))
    headers.set("Content-Type", "application/json");
  const res = await fetch(`${apiOrigin}${path}`, {
    ...init,
    headers,
    credentials: "omit",
  });
  if (res.status === 403) {
    const body = await res.json().catch(() => ({}));
    throw new Error(
      body.message && body.message !== "Request origin is not allowed."
        ? body.message
        : `API blocked this extension origin. Add chrome-extension://${chrome.runtime.id} to EXTENSION_ORIGINS and restart the API.`,
    );
  }
  if (res.status === 401) {
    session.token = null;
    session.tokenAt = 0;
    await chrome.storage.session.remove(TOKEN_STORAGE_KEY);
    if (!retried) {
      const fresh = await ensureToken(true);
      if (fresh) return apiFetch(path, init, true);
    }
    throw Object.assign(
      new Error(
        `Session expired. Open ${webOrigin}, sign in, keep that tab open, then try again.`,
      ),
      { code: "SIGNED_OUT" },
    );
  }
  return res;
}

async function fetchAutofill(url, draftId, jobId) {
  const params = new URLSearchParams();
  if (url) params.set("url", url);
  if (draftId) params.set("draftId", draftId);
  if (jobId) params.set("jobId", jobId);
  const res = await apiFetch(`/api/extension/autofill?${params}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      data.message && data.message !== "Internal server error"
        ? data.message
        : "Could not load the tailored resume from JobNester. Restart the API and try Apply again.",
    );
  }
  return { ok: true, data };
}

async function fetchPdf(draftId, pdfUrl) {
  if (session.pdfCache.has(draftId)) {
    return { ok: true, base64: session.pdfCache.get(draftId), cached: true };
  }
  const path = pdfUrl?.startsWith("http")
    ? pdfUrl.replace(/^https?:\/\/[^/]+/, "")
    : `/api/studio/drafts/${draftId}/download?format=pdf`;
  const res = await apiFetch(path);
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.message || "Could not download resume PDF.");
  }
  const buffer = await res.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i++)
    binary += String.fromCharCode(bytes[i]);
  const base64 = btoa(binary);
  session.pdfCache.set(draftId, base64);
  if (session.pdfCache.size > 4) {
    const first = session.pdfCache.keys().next().value;
    session.pdfCache.delete(first);
  }
  return { ok: true, base64, cached: false };
}

async function downloadPdfForUi(draftId, pdfUrl, fileName) {
  const pdf = await fetchPdf(draftId, pdfUrl);
  return {
    ok: true,
    base64: pdf.base64,
    fileName: fileName || "resume.pdf",
  };
}

async function apiAction(action, data) {
  const res = await apiFetch(`/api/actions/${action}`, {
    method: "POST",
    body: JSON.stringify(data || {}),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.message || `Action ${action} failed.`);
  if (body?.draft?.id) session.pdfCache.delete(body.draft.id);
  if (data?.draftId) session.pdfCache.delete(data.draftId);
  return { ok: true, data: body };
}

function jobUrlIdentityKeys(raw) {
  try {
    const u = new URL(String(raw || "").trim());
    const host = u.hostname.replace(/^www\./i, "").toLowerCase();
    const path = u.pathname.replace(/\/+$/, "") || "/";
    const keys = new Set();
    const addNum = (value) => {
      const id = String(value || "").trim();
      if (/^\d{5,}$/.test(id)) keys.add(`num:${id}`);
    };
    const greenhouse = /(?:^|\.)greenhouse\.io$/i.test(host);
    for (const [key, value] of u.searchParams.entries()) {
      if (
        /^(id|job_?id|gh_jid|jid|lid|requisition_?id)$/i.test(key) ||
        (greenhouse && /^token$/i.test(key))
      )
        addNum(value);
      if (/^jr_id$/i.test(key) && String(value || "").trim())
        keys.add(`slug:${String(value).trim().toLowerCase()}`);
    }
    for (const pattern of [
      /\/jobs\/(\d{5,})(?:\/|$)/i,
      /\/listing\/(\d{5,})(?:\/|$)/i,
      /\/job\/(\d{5,})(?:\/|$)/i,
      /\/jobs\/info\/([a-z0-9]{8,})(?:\/|$)/i,
    ]) {
      const match = path.match(pattern);
      if (!match?.[1]) continue;
      if (/^\d+$/.test(match[1])) addNum(match[1]);
      else keys.add(`slug:${match[1].toLowerCase()}`);
    }
    const parts = host.split(".").filter(Boolean);
    const root =
      parts.length >= 2
        ? parts[parts.length - 2] === "co" && parts.length >= 3
          ? parts[parts.length - 3]
          : parts[parts.length - 2]
        : host;
    if (root) keys.add(`root:${root}`);
    return [...keys];
  } catch {
    return [];
  }
}

function urlsLooselyMatch(a, b) {
  if (!a || !b) return false;
  try {
    const ua = new URL(a);
    const ub = new URL(b);
    const ha = ua.hostname.replace(/^www\./i, "").toLowerCase();
    const hb = ub.hostname.replace(/^www\./i, "").toLowerCase();
    const pa = ua.pathname.replace(/\/+$/, "");
    const pb = ub.pathname.replace(/\/+$/, "");
    const idsA = jobUrlIdentityKeys(a).filter(
      (k) => k.startsWith("num:") || k.startsWith("slug:"),
    );
    const idsB = jobUrlIdentityKeys(b).filter(
      (k) => k.startsWith("num:") || k.startsWith("slug:"),
    );
    if (
      ha === hb &&
      (pa === pb || pa.startsWith(pb) || pb.startsWith(pa)) &&
      !(idsA.length && idsB.length)
    )
      return true;
  } catch {
    /* fall through */
  }
  const ka = jobUrlIdentityKeys(a);
  const kb = jobUrlIdentityKeys(b);
  const setB = new Set(kb);
  if (ka.some((k) => k.startsWith("slug:") && setB.has(k))) return true;
  const shared = ka.filter((k) => k.startsWith("num:") && setB.has(k));
  if (!shared.length) return false;
  const rootA = ka.find((k) => k.startsWith("root:"));
  const rootB = kb.find((k) => k.startsWith("root:"));
  return !!(rootA && rootB && rootA === rootB) || shared.some((k) => Number(k.slice(4)) >= 10000);
}

async function resolveAutofillForUrl(url, tabId, draftIdHint, jobIdHint) {
  await restorePendingApply();
  if (tabId != null) bindPendingToTab(tabId, url);
  const pending = getFreshPending();
  const context = applyContextForTab(tabId, url);
  let draftId = draftIdHint || context?.draftId || null;
  let jobId = jobIdHint || context?.jobId || null;
  if (!draftId && pending && urlsLooselyMatchSafe(pending.url, url)) {
    draftId = pending.draftId || null;
  } else if (!draftId && pending && !url) {
    draftId = pending.draftId || null;
  }
  if (!jobId && pending && (!url || urlsLooselyMatchSafe(pending.url, url))) {
    jobId = pending.jobId || null;
  }
  if (!jobId && pending?.jobId) jobId = pending.jobId;
  if (!draftId && pending?.draftId && jobId && pending.jobId === jobId) {
    draftId = pending.draftId;
  }

  const res = await fetchAutofill(url, draftId, jobId);
  const data = res.data;
  // Prefer pending draft when API returned multiple.
  if (
    pending?.draftId &&
    data?.drafts?.some((d) => d.draftId === pending.draftId) &&
    data.draft?.draftId !== pending.draftId
  ) {
    const preferred = await fetchAutofill(url, pending.draftId, jobId);
    Object.assign(data, preferred.data);
  }

  // Keep a fast local index of remembered replies for the next autofill.
  const remoteMemory = data?.profile?.answerMemory;
  if (Array.isArray(remoteMemory) && remoteMemory.length) {
    await persistMemoryBank(remoteMemory);
  } else if (!session.answerMemory.length) {
    await loadMemoryBank();
  }
  if (data?.profile) {
    const local = session.answerMemory.length
      ? session.answerMemory
      : remoteMemory || [];
    data.profile.answerMemory = local;
    data.profile.answerMemoryIndex =
      session.answerMemoryIndex || indexMemory(local);
  }

  if (tabId != null) {
    session.tabInfo.set(tabId, data);
    try {
      await chrome.action.setBadgeText({ tabId, text: data?.draft ? "JN" : "" });
      await chrome.action.setBadgeBackgroundColor({
        tabId,
        color: "#0f5c4c",
      });
      const title = data?.job
        ? `${data.job.title} · ${data.job.company}`
        : "JobNester Apply";
      await chrome.action.setTitle({
        tabId,
        title: data?.draft
          ? `JobNester: ${data.draft.name || "resume"} ready`
          : title,
      });
    } catch {
      /* ignore badge errors on restricted tabs */
    }
  }
  return data;
}

async function ensureContentScripts(tabId) {
  const injected = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    files: [
      "content/shared.js",
      "content/adapters.js",
      "content/generic.js",
      "content/main.js",
      "content/banner.js",
      "content/submit-watch.js",
    ],
  });
  return [...new Set((injected || []).map((row) => row.frameId))];
}

async function onApplyPageReady(url, tab) {
  if (!tab?.id) return { ok: false, showBanner: false };
  try {
    const token = await ensureToken();
    if (!token) {
      return {
        ok: true,
        showBanner: true,
        info: {
          title: "Sign in to JobNester",
          company: "",
          draft: null,
        },
      };
    }
    const data = await resolveAutofillForUrl(url || tab.url, tab.id);
    const pending = getFreshPending();
    const context = applyContextForTab(tab.id, url || tab.url);
    const fromJobNester =
      !!context ||
      (!!pending && urlsLooselyMatch(pending.url, url || tab.url));
    if (data?.draft?.draftId) {
      void fetchPdf(data.draft.draftId, data.draft.pdfUrl).catch(() => {});
    }
    return {
      ok: true,
      showBanner: !!(data?.draft || fromJobNester || data?.job),
      info: data,
      fromJobNester,
      autoFill: !!(data?.draft?.draftId && (fromJobNester ? pending?.autoFill !== false : true)),
      autoApplyMode: pending?.autoApplyMode || "off",
      next: peekNextApply(),
    };
  } catch (err) {
    return {
      ok: true,
      showBanner: true,
      info: {
        title: "Could not load resume",
        company: err instanceof Error ? err.message : String(err),
        draft: null,
      },
    };
  }
}

async function getTabAutofill(tab) {
  if (!tab?.id) throw new Error("No apply tab.");
  const cached = session.tabInfo.get(tab.id);
  if (cached?.draft?.draftId) return cached;
  return resolveAutofillForUrl(tab.url, tab.id);
}

function buildFillPayload(data, overrides = {}) {
  const profile = {
    ...(data.profile || {}),
    name: overrides.name || data.profile?.name || "",
    contactEmail: overrides.contactEmail || data.profile?.contactEmail || "",
    phone: overrides.phone || data.profile?.phone || "",
  };
  const parts = String(profile.name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  profile.firstName = parts[0] || profile.firstName || "";
  profile.lastName = parts.slice(1).join(" ") || profile.lastName || "";
  // Prefer the local indexed bank when present (fast path for autofill).
  if (session.answerMemory.length) {
    profile.answerMemory = session.answerMemory;
    profile.answerMemoryIndex = session.answerMemoryIndex;
  } else if (profile.answerMemory?.length && !profile.answerMemoryIndex) {
    profile.answerMemoryIndex = indexMemory(profile.answerMemory);
  }
  return {
    profile,
    job: data.job,
    application: data.application,
    coverLetter:
      data.coverLetter || data.application?.coverLetter || "",
    draft: data.draft,
    overrides: {
      contactEmail: overrides.contactEmail || profile.contactEmail,
      phone: overrides.phone || profile.phone,
      coverLetter:
        overrides.coverLetter ||
        data.coverLetter ||
        data.application?.coverLetter ||
        "",
    },
  };
}

async function fillActiveTab(payload, pdfBase64, fileName, tabId) {
  let id = tabId;
  if (!id) {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    id = tab?.id;
  }
  if (!id) throw new Error("No active tab.");
  let frameIds = [0];
  try {
    frameIds = (await ensureContentScripts(id)) || [0];
  } catch {
    throw new Error(
      "Cannot run on this page. Grant host access for this site, or open a Greenhouse / Lever / Ashby apply form.",
    );
  }
  const message = {
    type: "AUTOFILL",
    payload,
    pdfBase64: pdfBase64 || null,
    fileName: fileName || "resume.pdf",
  };
  const results = [];
  for (const frameId of frameIds.length ? frameIds : [0]) {
    try {
      const result = await chrome.tabs.sendMessage(id, message, { frameId });
      if (result) results.push(result);
    } catch {
      /* frame may not host the apply form */
    }
  }
  const result =
    results.find((row) => row?.ok && row?.upload?.uploaded) ||
    results.find((row) => row?.ok && (row.filled || []).length) ||
    results.find((row) => row?.ok) ||
    results[0];
  if (!result) throw new Error("Fill helpers not loaded on this page.");
  if (result.ok) {
    const tab = await chrome.tabs.get(id).catch(() => null);
    void captureAndSaveAnswers(
      tab || { id },
      payload?.job?.company || "",
    );
  }
  return { ok: true, result };
}

async function bannerFill(tab, overrides) {
  const data = await getTabAutofill(tab);
  if (!data?.draft?.draftId) throw new Error("No matched Studio draft.");
  const pdf = await fetchPdf(data.draft.draftId, data.draft.pdfUrl);
  const payload = buildFillPayload(data, overrides);
  const fill = await fillActiveTab(
    payload,
    pdf.base64,
    `${String(data.draft.name || "resume").replace(/[^\w.-]+/g, "_")}.pdf`,
    tab.id,
  );
  return { ok: true, result: fill.result };
}

async function bannerDownload(tab) {
  const data = await getTabAutofill(tab);
  if (!data?.draft?.draftId) throw new Error("No matched Studio draft.");
  const pdf = await fetchPdf(data.draft.draftId, data.draft.pdfUrl);
  return {
    ok: true,
    base64: pdf.base64,
    fileName: `${String(data.draft.name || "resume").replace(/[^\w.-]+/g, "_")}.pdf`,
    pdfUrl: data.draft.pdfUrl,
  };
}

async function bannerRegenerate(tab, note) {
  const data = await getTabAutofill(tab);
  if (!data?.draft?.draftId) throw new Error("No matched Studio draft.");
  const message = note?.trim()
    ? `Update this tailored resume for the job description. ${note.trim()} Do not invent employers, titles, or dates. Keep structure.`
    : "Regenerate this tailored resume for the job description. Strengthen ATS keyword coverage in skills and recent experience without inventing employers, titles, or dates. Keep the same overall structure.";
  await apiAction("studio.editChat", {
    draftId: data.draft.draftId,
    message,
  });
  session.pdfCache.delete(data.draft.draftId);
  const refreshed = await resolveAutofillForUrl(tab.url, tab.id);
  return { ok: true, info: refreshed };
}

async function captureAndSaveAnswers(tab, company) {
  if (!tab?.id) return { ok: false, saved: 0 };
  let answers = [];
  try {
    await ensureContentScripts(tab.id);
    const captured = await chrome.tabs.sendMessage(tab.id, {
      type: "CAPTURE_ANSWERS",
      company: company || "",
    });
    answers = captured?.answers || [];
    if (!answers.length) return { ok: true, saved: 0 };
    await mergeLocalMemory(answers);
    const res = await apiAction("extension.saveAnswers", {
      answers,
      company: company || "",
    });
    const data = tab.id ? session.tabInfo.get(tab.id) : null;
    const savedMemory = res.data?.answerMemory || session.answerMemory;
    if (res.data?.answerMemory) await persistMemoryBank(res.data.answerMemory);
    if (data?.profile) {
      session.tabInfo.set(tab.id, {
        ...data,
        profile: {
          ...data.profile,
          answerMemory: savedMemory,
          answerMemoryIndex: indexMemory(savedMemory),
        },
      });
    }
    return { ok: true, saved: res.data?.saved || answers.length };
  } catch {
    // Still keep answers locally so the next form can autofill offline.
    if (answers.length) await mergeLocalMemory(answers);
    return { ok: false, saved: answers.length, localOnly: true };
  }
}

async function saveAnswers(tab, message = {}) {
  const company =
    message.company ||
    (tab?.id && session.tabInfo.get(tab.id)?.job?.company) ||
    "";
  if (Array.isArray(message.answers) && message.answers.length) {
    await mergeLocalMemory(message.answers);
    try {
      const res = await apiAction("extension.saveAnswers", {
        answers: message.answers,
        company,
      });
      const savedMemory = res.data?.answerMemory || session.answerMemory;
      if (res.data?.answerMemory) await persistMemoryBank(res.data.answerMemory);
      const data = tab?.id ? session.tabInfo.get(tab.id) : null;
      if (data?.profile) {
        session.tabInfo.set(tab.id, {
          ...data,
          profile: {
            ...data.profile,
            answerMemory: savedMemory,
            answerMemoryIndex: indexMemory(savedMemory),
          },
        });
      }
      return { ok: true, saved: res.data?.saved || message.answers.length };
    } catch {
      return { ok: true, saved: message.answers.length, localOnly: true };
    }
  }
  return captureAndSaveAnswers(tab, company);
}

async function markApplied(tab, message = {}) {
  await restorePendingApply();
  const url = message.tabUrl || tab?.url;
  if (tab?.id) bindPendingToTab(tab.id, url);
  const context = applyContextForTab(tab?.id, url);
  const pending = getFreshPending();
  let data =
    (tab?.id && session.tabInfo.get(tab.id)) ||
    (await resolveAutofillForUrl(url, tab?.id).catch(() => null));
  if ((!data?.job?.id && !data?.application?.id) && url) {
    data = await resolveAutofillForUrl(url, tab?.id).catch(() => null);
  }
  const jobId =
    data?.job?.id ||
    message.jobId ||
    context?.jobId ||
    pending?.jobId ||
    null;
  const applicationId =
    data?.job?.id && jobId && data.job.id !== jobId
      ? null
      : data?.application?.id || message.applicationId || null;
  if (!applicationId && !jobId && !url) {
    throw new Error(
      "Could not save this manual application yet. Keep the apply page open and try Mark Applied again.",
    );
  }
  await captureAndSaveAnswers(tab, data?.job?.company || message.company || "");
  const confidence = message.confidence || "manual";
  const autonomous =
    !!message.autonomous ||
    getFreshPending()?.autoApplyMode === "autonomous";
  const note =
    confidence === "certain"
      ? "Marked Applied after confirmation page / successful submit signal"
      : confidence === "likely"
        ? autonomous
          ? "Marked Applied by AI autonomous apply after submit"
          : "Marked Applied after submit/apply click (user confirmed)"
        : autonomous
          ? "Marked Applied by AI autonomous apply"
          : "Marked Applied from JobNester extension";
  const res = await apiAction("extension.markApplied", {
    applicationId: applicationId || undefined,
    jobId: jobId || undefined,
    draftId: data?.draft?.draftId || context?.draftId || undefined,
    url: url || undefined,
    note,
    autonomous: autonomous || undefined,
  });
  const body = res.data || {};
  if (tab?.id && data) {
    session.tabInfo.set(tab.id, {
      ...data,
      application: {
        ...(data.application || {}),
        id: body.applicationId || applicationId,
        stage: "Applied",
      },
    });
    try {
      await chrome.tabs.sendMessage(tab.id, { type: "APPLIED_MARKED" });
    } catch {
      /* page may have navigated */
    }
  }
  const next = peekNextApply();
  if (tab?.id) {
    try {
      await chrome.tabs.sendMessage(tab.id, {
        type: "APPLY_STATUS",
        status: "applied",
        next,
      });
    } catch {
      /* page may have navigated */
    }
  }
  try {
    const { webOrigin } = await getConfig();
    const patterns = webOriginVariants(webOrigin).flatMap((origin) => [
      `${origin}/*`,
    ]);
    const webTabs = await chrome.tabs.query({ url: patterns });
    for (const webTab of webTabs) {
      if (!webTab.id) continue;
      try {
        await chrome.tabs.sendMessage(webTab.id, {
          type: "APPLICATION_MARKED_APPLIED",
          jobId: jobId || body.jobId || null,
          applicationId: body.applicationId || applicationId,
          url,
        });
      } catch {
        /* JobNester tab may not have bridge yet */
      }
    }
  } catch {
    /* ignore web notify failures */
  }
  return {
    ok: true,
    alreadyApplied: !!body.alreadyApplied,
    applicationId: body.applicationId,
    stage: body.stage || "Applied",
    next,
  };
}

async function openNextApply(tab) {
  const pending = getFreshPending();
  const next = peekNextApply();
  if (!next?.url) throw new Error("No next job ready in the apply queue.");
  const remaining = (pending?.queue || []).slice(1);
  await setPendingApply({
    ...next,
    autoFill: true,
    autoApplyMode: pending?.autoApplyMode || "off",
    queue: remaining,
  });
  let target = tab;
  if (!target?.id) {
    const [active] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    target = active;
  }
  if (target?.id) await chrome.tabs.update(target.id, { url: next.url });
  else await chrome.tabs.create({ url: next.url });
  return { ok: true, next, remaining: remaining.length };
}

/**
 * After a successful fill in autonomous mode: submit when safe, mark Applied,
 * then open the next queued job. Pauses for captcha / leftover required fields.
 */
async function autonomousContinue(tab, message = {}) {
  const pending = getFreshPending();
  if (pending?.autoApplyMode !== "autonomous") {
    return { ok: false, error: "Autonomous mode is not active for this queue." };
  }
  if (!tab?.id) throw new Error("No active apply tab.");
  await ensureContentScripts(tab.id);
  const remaining = Array.isArray(message.remaining) ? message.remaining : [];
  if (remaining.length) {
    return {
      ok: false,
      paused: true,
      reason: "remaining_fields",
      remaining,
    };
  }
  const submitted = await chrome.tabs.sendMessage(tab.id, {
    type: "ATTEMPT_SUBMIT",
  });
  if (!submitted?.ok) {
    return {
      ok: false,
      paused: true,
      reason: submitted?.reason || "submit_failed",
    };
  }
  await new Promise((r) => setTimeout(r, 1200));
  const marked = await markApplied(tab, {
    confidence: "likely",
    autonomous: true,
    tabUrl: tab.url,
  });
  const next = peekNextApply();
  if (next?.url) {
    await openNextApply(tab);
    return { ok: true, submitted: true, marked: true, advanced: true, next };
  }
  return {
    ok: true,
    submitted: true,
    marked: true,
    advanced: false,
    next: null,
    alreadyApplied: marked?.alreadyApplied,
  };
}

// Restore pending apply + answer memory after service worker restarts.
chrome.storage.session.get("pendingApply").then((stored) => {
  if (stored?.pendingApply?.url) {
    session.pendingApply = { ...stored.pendingApply, at: Date.now() };
  }
});
void loadMemoryBank();
void restorePersistedToken();

chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (info.status !== "complete" || !tab?.url) return;
  const pending = getFreshPending();
  if (!pending || !urlsLooselyMatch(pending.url, tab.url)) return;
  try {
    await ensureContentScripts(tabId);
  } catch {
    /* host permission may be missing until Fill */
  }
});
