const $ = (id) => document.getElementById(id);

const ui = {
  statusPill: $("statusPill"),
  pageHint: $("pageHint"),
  signedOut: $("signedOut"),
  main: $("main"),
  errorPanel: $("errorPanel"),
  jobMeta: $("jobMeta"),
  matchHint: $("matchHint"),
  draftSelect: $("draftSelect"),
  editName: $("editName"),
  editEmail: $("editEmail"),
  editPhone: $("editPhone"),
  editCover: $("editCover"),
  editNote: $("editNote"),
  fillBtn: $("fillBtn"),
  downloadBtn: $("downloadBtn"),
  regenBtn: $("regenBtn"),
  markAppliedBtn: $("markAppliedBtn"),
  nextBtn: $("nextBtn"),
  applyNoteBtn: $("applyNoteBtn"),
  pdfLink: $("pdfLink"),
  result: $("result"),
  skipped: $("skipped"),
  openLogin: $("openLogin"),
  openStudio: $("openStudio"),
};

let state = {
  tabUrl: "",
  autofill: null,
  status: null,
};

function showError(msg) {
  ui.errorPanel.textContent = msg;
  ui.errorPanel.classList.remove("hidden");
}

function clearError() {
  ui.errorPanel.classList.add("hidden");
  ui.errorPanel.textContent = "";
}

function setBusy(busy) {
  for (const el of [
    ui.fillBtn,
    ui.downloadBtn,
    ui.regenBtn,
    ui.markAppliedBtn,
    ui.nextBtn,
    ui.applyNoteBtn,
  ]) {
    if (el) el.disabled = busy;
  }
  ui.fillBtn.textContent = busy ? "Filling…" : "Fill & upload";
  ui.regenBtn.textContent = busy ? "Revamping…" : "Revamp ATS";
  ui.markAppliedBtn.textContent = busy ? "Saving…" : "Mark Applied";
  ui.applyNoteBtn.textContent = busy ? "Updating…" : "Apply note to resume";
  if (ui.nextBtn) ui.nextBtn.textContent = busy ? "Opening…" : "Next job";
}

async function send(type, payload = {}) {
  return chrome.runtime.sendMessage({ type, ...payload });
}

function selectedDraftId() {
  return ui.draftSelect.value || state.autofill?.draft?.draftId || "";
}

function overridesFromForm() {
  return {
    name: ui.editName.value.trim(),
    contactEmail: ui.editEmail.value.trim(),
    phone: ui.editPhone.value.trim(),
    coverLetter: ui.editCover.value.trim(),
  };
}

function fileNameForDraft(data) {
  return `${String(data?.draft?.name || "resume").replace(/[^\w.-]+/g, "_")}.pdf`;
}

function triggerDownload(base64, fileName) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const blob = new Blob([bytes], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function populateFromAutofill(data, meta = {}) {
  state.autofill = data;
  const job = data.job;
  ui.jobMeta.textContent = job
    ? `${job.title} · ${job.company}`
    : "No saved job matched this URL — using draft / profile only.";

  if (meta.fromPending || data.draft) {
    ui.matchHint.classList.remove("hidden");
    ui.matchHint.textContent = data.draft
      ? `Using generated resume: ${data.draft.name}`
      : "Opened from JobNester — generate a resume for this job to autofill.";
  } else {
    ui.matchHint.classList.add("hidden");
  }

  const drafts = data.drafts?.length
    ? data.drafts
    : data.draft
      ? [{ draftId: data.draft.draftId, name: data.draft.name }]
      : [];

  ui.draftSelect.innerHTML = "";
  const hasDrafts = drafts.length > 0;
  if (!hasDrafts) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "No Studio draft yet";
    ui.draftSelect.appendChild(opt);
  } else {
    for (const d of drafts) {
      const opt = document.createElement("option");
      opt.value = d.draftId;
      opt.textContent = d.name || d.draftId;
      ui.draftSelect.appendChild(opt);
    }
    ui.draftSelect.value = data.draft?.draftId || drafts[0].draftId;
  }

  ui.fillBtn.disabled = !hasDrafts;
  ui.downloadBtn.disabled = !hasDrafts;
  ui.regenBtn.disabled = !hasDrafts;
  ui.applyNoteBtn.disabled = !hasDrafts;

  if (data.draft?.pdfUrl) {
    ui.pdfLink.href = data.draft.pdfUrl;
    ui.pdfLink.classList.remove("hidden");
  } else {
    ui.pdfLink.classList.add("hidden");
  }

  const p = data.profile || {};
  ui.editName.value = p.name || "";
  ui.editEmail.value = p.contactEmail || "";
  ui.editPhone.value = p.phone || "";
  ui.editCover.value =
    data.coverLetter || data.application?.coverLetter || "";
}

async function load() {
  clearError();
  ui.statusPill.textContent = "Connecting…";
  ui.statusPill.className = "pill muted";
  let status = await send("GET_STATUS");
  if (!status?.signedIn) status = await send("GET_STATUS");
  state.status = status;
  if (ui.nextBtn) {
    if (status?.next?.url) ui.nextBtn.classList.remove("hidden");
    else ui.nextBtn.classList.add("hidden");
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  state.tabUrl = tab?.url || "";
  ui.pageHint.textContent = state.tabUrl
    ? `Page: ${truncate(state.tabUrl, 64)}`
    : "No active tab.";

  if (!status?.signedIn) {
    ui.statusPill.textContent = "Sign in once";
    ui.statusPill.className = "pill warn";
    ui.signedOut.classList.remove("hidden");
    ui.main.classList.add("hidden");
    return;
  }

  ui.statusPill.textContent = "Signed in";
  ui.statusPill.className = "pill ok";
  ui.signedOut.classList.add("hidden");
  ui.main.classList.remove("hidden");

  if (!state.tabUrl || state.tabUrl.startsWith("chrome://")) {
    showError("Open a job apply page first, then open this extension.");
    return;
  }

  ui.jobMeta.textContent = "Matching this apply page and preparing a tailored resume…";
  const pending = status.pending;
  const draftId = pending?.draftId || null;
  const jobId = pending?.jobId || null;

  const res = await send("FETCH_AUTOFILL", {
    url: state.tabUrl,
    draftId: draftId || undefined,
    jobId: jobId || undefined,
  });
  if (!res?.ok) {
    showError(res?.error || "Could not load autofill payload.");
    return;
  }
  populateFromAutofill(res.data, { fromPending: !!draftId || !!res.data?.draft });
  if (res.data?.draft?.draftId) await onFill();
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

function truncate(s, n) {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

async function ensureDraftData(draftId) {
  let data = state.autofill;
  if (data?.draft?.draftId !== draftId) {
    const res = await send("FETCH_AUTOFILL", {
      url: state.tabUrl,
      draftId,
    });
    if (!res?.ok) throw new Error(res?.error || "Failed to load draft.");
    data = res.data;
    state.autofill = data;
  }
  return data;
}

async function onFill() {
  clearError();
  ui.result.classList.add("hidden");
  ui.skipped.classList.add("hidden");
  const draftId = selectedDraftId();
  if (!draftId) {
    showError("Generate a resume for this job in JobNester first.");
    return;
  }
  setBusy(true);
  try {
    const data = await ensureDraftData(draftId);
    const pdf = await send("FETCH_PDF", {
      draftId,
      pdfUrl: data.draft?.pdfUrl,
    });
    if (!pdf?.ok) throw new Error(pdf?.error || "PDF download failed.");

    const overrides = overridesFromForm();
    const profile = {
      ...(data.profile || {}),
      name: overrides.name || data.profile?.name || "",
      contactEmail: overrides.contactEmail || data.profile?.contactEmail || "",
      phone: overrides.phone || data.profile?.phone || "",
    };
    const parts = profile.name.trim().split(/\s+/).filter(Boolean);
    profile.firstName = parts[0] || profile.firstName || "";
    profile.lastName = parts.slice(1).join(" ") || profile.lastName || "";

    const fill = await send("FILL_ACTIVE_TAB", {
      payload: {
        profile,
        job: data.job,
        application: data.application,
        draft: data.draft,
        overrides,
      },
      pdfBase64: pdf.base64,
      fileName: fileNameForDraft(data),
    });
    if (!fill?.ok) throw new Error(fill?.error || "Fill failed.");
    const r = fill.result || {};
    if (!r.ok) throw new Error(r.error || "Fill failed on page.");

    ui.result.classList.remove("hidden");
    const filled = (r.filled || []).join(", ") || "none";
    const upload = r.upload?.uploaded
      ? `Resume uploaded (${r.upload.count || 1}).`
      : `Resume not uploaded (${r.upload?.reason || "no file input"}).`;
    ui.result.textContent = `Filled: ${filled}. ${upload} Review and submit. JobNester never auto-submits.`;

    const skipped = (r.skipped || []).filter(
      (s) => s.reason !== "file handled separately" && s.reason !== "no value",
    );
    if (skipped.length) {
      ui.skipped.classList.remove("hidden");
      ui.skipped.innerHTML = `<strong>Skipped</strong><br>${skipped
        .slice(0, 20)
        .map((s) => `${escapeHtml(s.field)} — ${escapeHtml(s.reason)}`)
        .join("<br>")}`;
    }
  } catch (err) {
    showError(err instanceof Error ? err.message : String(err));
  } finally {
    setBusy(false);
  }
}

async function onDownload() {
  clearError();
  const draftId = selectedDraftId();
  if (!draftId) {
    showError("No resume draft to download.");
    return;
  }
  setBusy(true);
  try {
    const data = await ensureDraftData(draftId);
    const pdf = await send("DOWNLOAD_PDF", {
      draftId,
      pdfUrl: data.draft?.pdfUrl,
      fileName: fileNameForDraft(data),
    });
    if (!pdf?.ok) throw new Error(pdf?.error || "Download failed.");
    triggerDownload(pdf.base64, pdf.fileName);
    ui.result.classList.remove("hidden");
    ui.result.textContent = "PDF downloaded. You can also use Fill & upload on the apply form.";
  } catch (err) {
    showError(err instanceof Error ? err.message : String(err));
  } finally {
    setBusy(false);
  }
}

async function regenerateWithNote(note) {
  clearError();
  const draftId = selectedDraftId();
  if (!draftId) {
    showError("Select a resume draft first.");
    return;
  }
  setBusy(true);
  try {
    const message = note?.trim()
      ? `Update this tailored resume for the job description. ${note.trim()} Do not invent employers, titles, or dates. Keep structure.`
      : "Regenerate this tailored resume for the job description. Strengthen ATS keyword coverage in skills and recent experience without inventing employers, titles, or dates. Keep the same overall structure.";
    const res = await send("API_ACTION", {
      action: "studio.editChat",
      data: { draftId, message },
    });
    if (!res?.ok) throw new Error(res?.error || "Regenerate failed.");
    await send("CLEAR_PDF_CACHE");
    const refresh = await send("FETCH_AUTOFILL", {
      url: state.tabUrl,
      draftId,
    });
    if (refresh?.ok) populateFromAutofill(refresh.data, { fromPending: true });
    ui.result.classList.remove("hidden");
    ui.result.textContent = note?.trim()
      ? "Resume updated from your note + JD. Download or Fill & upload when ready."
      : "Resume regenerated from the JD. Download or Fill & upload when ready.";
    ui.editNote.value = "";
  } catch (err) {
    showError(err instanceof Error ? err.message : String(err));
  } finally {
    setBusy(false);
  }
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

ui.openLogin.addEventListener("click", () =>
  send("OPEN_WEB", { path: "/sign-in" }),
);
ui.openStudio.addEventListener("click", async () => {
  const draftId = selectedDraftId();
  const path = draftId
    ? `/studio?draft=${encodeURIComponent(draftId)}`
    : "/studio";
  await send("OPEN_WEB", { path });
});
async function onMarkApplied() {
  clearError();
  setBusy(true);
  try {
    const res = await send("MARK_APPLIED", {
      tabUrl: state.tabUrl,
      confidence: "manual",
      applicationId: state.autofill?.application?.id,
      jobId: state.autofill?.job?.id || state.status?.pending?.jobId,
    });
    if (!res?.ok) throw new Error(res?.error || "Could not mark Applied");
    ui.result.classList.remove("hidden");
    ui.result.textContent = res.next
      ? "Applied. Click Next job to continue."
      : res.alreadyApplied
        ? "Already marked Applied in JobNester."
        : "Marked Applied in JobNester.";
    if (res.next && ui.nextBtn) ui.nextBtn.classList.remove("hidden");
    if (state.autofill?.application) {
      state.autofill.application.stage = "Applied";
    }
  } catch (err) {
    showError(err instanceof Error ? err.message : String(err));
  } finally {
    setBusy(false);
  }
}

ui.fillBtn.addEventListener("click", onFill);
ui.downloadBtn.addEventListener("click", onDownload);
ui.regenBtn.addEventListener("click", () => regenerateWithNote(""));
ui.markAppliedBtn.addEventListener("click", onMarkApplied);
ui.nextBtn?.addEventListener("click", async () => {
  clearError();
  setBusy(true);
  try {
    const res = await send("OPEN_NEXT_APPLY");
    if (!res?.ok) throw new Error(res?.error || "No next job ready.");
    window.close();
  } catch (err) {
    showError(err instanceof Error ? err.message : String(err));
  } finally {
    setBusy(false);
  }
});
ui.applyNoteBtn.addEventListener("click", () =>
  regenerateWithNote(ui.editNote.value),
);
ui.draftSelect.addEventListener("change", async () => {
  const draftId = selectedDraftId();
  if (!draftId) return;
  try {
    const res = await send("FETCH_AUTOFILL", {
      url: state.tabUrl,
      draftId,
    });
    if (res?.ok) populateFromAutofill(res.data, { fromPending: true });
  } catch (err) {
    showError(err instanceof Error ? err.message : String(err));
  }
});

load().catch((err) =>
  showError(err instanceof Error ? err.message : String(err)),
);
