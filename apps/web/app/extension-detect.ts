"use client";

/** True when the JobNester Chrome extension bridge has marked this page. */
export function isJobNesterExtensionInstalled() {
  if (typeof document === "undefined") return false;
  return document.documentElement.dataset.jobnesterExtension === "1";
}

export type ApplyHandoff = {
  url: string;
  draftId?: string | null;
  jobId?: string | null;
  title?: string | null;
  company?: string | null;
  autoFill?: boolean;
  /** assist = fill + wait for you; autonomous = fill + submit when complete */
  autoApplyMode?: "off" | "assist" | "autonomous";
  queue?: ApplyHandoff[];
};

/**
 * Tell the extension which tailored resume belongs to this apply URL before
 * the ATS tab opens. Safe no-op when the extension is not installed.
 */
export function handoffApplyToExtension(payload: ApplyHandoff) {
  if (typeof window === "undefined" || !payload?.url) return;
  const autoFill =
    payload.autoFill ?? Boolean(payload.draftId);
  window.postMessage(
    {
      source: "jobnester-web",
      type: "PENDING_APPLY",
      url: payload.url,
      draftId: payload.draftId || null,
      jobId: payload.jobId || null,
      title: payload.title || null,
      company: payload.company || null,
      autoFill,
      autoApplyMode: payload.autoApplyMode || "off",
      queue: Array.isArray(payload.queue) ? payload.queue : [],
    },
    "*",
  );
}

/** Props for Open apply anchors so the bridge can capture draft context. */
export function applyLinkDataAttrs(payload: ApplyHandoff) {
  return {
    "data-jn-apply": "1" as const,
    "data-jn-draft": payload.draftId || "",
    "data-jn-job": payload.jobId || "",
    "data-jn-title": payload.title || "",
    "data-jn-company": payload.company || "",
    "data-jn-autofill": payload.autoFill === false ? "0" : payload.draftId ? "1" : "0",
  };
}

export function applyQueueFrom(
  items: ApplyHandoff[],
  currentUrl?: string | null,
) {
  return items.filter(
    (item) => item.url && item.url !== currentUrl && item.draftId,
  );
}
