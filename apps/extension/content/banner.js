(() => {
  if (window !== window.top) return;
  if (window.__JOBNESTER_BANNER) return;
  window.__JOBNESTER_BANNER = true;

  const ROOT_ID = "jobnester-apply-banner";
  let currentInfo = {};
  let currentNext = null;
  let filling = false;

  function ensureRoot() {
    let el = document.getElementById(ROOT_ID);
    if (el) return el;
    el = document.createElement("div");
    el.id = ROOT_ID;
    el.setAttribute("role", "region");
    el.setAttribute("aria-label", "JobNester apply");
    Object.assign(el.style, {
      position: "fixed",
      top: "12px",
      right: "12px",
      zIndex: "2147483646",
      maxWidth: "340px",
      fontFamily:
        '"Segoe UI","IBM Plex Sans",system-ui,-apple-system,sans-serif',
      boxShadow: "0 10px 30px rgba(28,25,23,0.18)",
      borderRadius: "12px",
      overflow: "hidden",
      border: "1px solid #d9d2c8",
      background: "#fffdf8",
      color: "#1c1917",
    });
    document.documentElement.appendChild(el);
    return el;
  }

  function hide() {
    const el = document.getElementById(ROOT_ID);
    if (el) el.remove();
  }

  function setStatus(text, tone) {
    const status = document.getElementById(`${ROOT_ID}-status`);
    if (!status) return;
    status.textContent = text || "";
    status.style.color = tone === "error" ? "#8b2e2e" : "#0f5c4c";
  }

  function fillSummary(result) {
    const r = result || {};
    const filled = (r.filled || []).length;
    const upload = r.upload?.uploaded
      ? "Resume uploaded."
      : `Resume not uploaded (${r.upload?.reason || "no file field"}).`;
    const remaining = (r.remaining || []).filter(Boolean);
    const leftover = remaining.length
      ? ` Still needs you: ${remaining.slice(0, 3).join("; ")}.`
      : "";
    return `Filled ${filled || "available"} field${filled === 1 ? "" : "s"}. ${upload}${leftover} Answers you complete are remembered for next time. Review and submit. JobNester never auto-submits.`;
  }

  let autonomousMode = "off";

  async function maybeAutonomousContinue(result) {
    if (autonomousMode !== "autonomous") return;
    const remaining = (result?.remaining || []).filter(Boolean);
    setStatus(
      remaining.length
        ? `AI apply paused — still needs you: ${remaining.slice(0, 3).join("; ")}`
        : "AI apply: submitting…",
    );
    const res = await chrome.runtime.sendMessage({
      type: "AUTONOMOUS_CONTINUE",
      remaining,
      tabUrl: location.href,
    });
    if (!res?.ok) {
      const why =
        res?.reason === "captcha"
          ? "Captcha detected — complete it, then Mark Applied."
          : res?.reason === "remaining_fields"
            ? `AI apply paused — still needs you: ${(res.remaining || remaining).slice(0, 3).join("; ")}`
            : res?.error || res?.reason || "AI apply paused.";
      setStatus(why, "error");
      return;
    }
    if (res.advanced) {
      setStatus("Submitted. Opening next job in the AI apply queue…");
    } else {
      setStatus("Submitted and marked Applied. AI apply queue finished.");
    }
  }

  async function runFill() {
    if (filling) return;
    filling = true;
    setStatus("Filling your tailored resume…");
    try {
      const res = await chrome.runtime.sendMessage({
        type: "BANNER_FILL",
        tabUrl: location.href,
      });
      if (!res?.ok) throw new Error(res?.error || "Fill failed");
      setStatus(fillSummary(res.result));
      // Learn whatever is on the form now so the next ATS can reuse it fast.
      const JN = window.__JOBNESTER_FILL;
      const answers = JN?.captureAnswers ? JN.captureAnswers("") : [];
      if (JN?.persistAnswersLocal) void JN.persistAnswersLocal("");
      chrome.runtime
        .sendMessage({
          type: "SAVE_ANSWERS",
          answers,
          tabUrl: location.href,
        })
        .catch(() => {});
      await maybeAutonomousContinue(res.result);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err), "error");
    } finally {
      filling = false;
    }
  }

  function render(info, extras = {}) {
    currentInfo = info || {};
    if (extras.next !== undefined) currentNext = extras.next;
    const el = ensureRoot();
    const title = currentInfo?.job?.title || currentInfo?.title || "this role";
    const company = currentInfo?.job?.company || currentInfo?.company || "";
    const draftName = currentInfo?.draft?.name || "Tailored resume";
    const hasDraft = !!(currentInfo?.draft?.draftId || currentInfo?.draftId);
    const nextLabel = currentNext
      ? `${currentNext.title || "Next job"}${currentNext.company ? ` · ${currentNext.company}` : ""}`
      : "";

    el.innerHTML = `
      <div style="display:flex;gap:10px;align-items:flex-start;padding:12px 12px 8px;background:linear-gradient(135deg,#eef7f3,#fffdf8);">
        <div style="flex:1;min-width:0">
          <div style="font-size:10px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#0f5c4c">JobNester</div>
          <div style="font-size:14px;font-weight:650;margin-top:2px;line-height:1.25">${escapeHtml(title)}${company ? ` · ${escapeHtml(company)}` : ""}</div>
          <div style="font-size:12px;color:#6b645c;margin-top:4px;line-height:1.35">${
            hasDraft
              ? `Resume ready: <strong style="color:#1c1917">${escapeHtml(draftName)}</strong>`
              : "Generate a resume in JobNester, then click Apply again."
          }</div>
        </div>
        <button type="button" data-jn="dismiss" title="Dismiss" style="border:0;background:transparent;cursor:pointer;font-size:18px;line-height:1;color:#6b645c;padding:0 2px">×</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;padding:0 12px 10px">
        <button type="button" data-jn="fill" ${hasDraft ? "" : "disabled"} style="flex:1;min-width:110px;border:0;border-radius:8px;padding:9px 10px;font-size:13px;font-weight:700;cursor:pointer;background:#0f5c4c;color:#f7f4ef;opacity:${hasDraft ? 1 : 0.5}">Fill again</button>
        <button type="button" data-jn="mark-applied" style="flex:1;min-width:110px;border:0;border-radius:8px;padding:9px 10px;font-size:13px;font-weight:700;cursor:pointer;background:#1c1917;color:#f7f4ef">Mark Applied</button>
        ${
          currentNext
            ? `<button type="button" data-jn="next" style="width:100%;border:0;border-radius:8px;padding:9px 10px;font-size:13px;font-weight:700;cursor:pointer;background:#0f5c4c;color:#f7f4ef">Next: ${escapeHtml(nextLabel)}</button>`
            : ""
        }
      </div>
      <div style="padding:0 12px 10px">
        <details style="font-size:12px;color:#6b645c">
          <summary style="cursor:pointer;color:#0f5c4c;font-weight:600">More</summary>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">
            <button type="button" data-jn="download" ${hasDraft ? "" : "disabled"} style="border:0;border-radius:8px;padding:7px 10px;font-size:12px;font-weight:650;cursor:pointer;background:#ebe5db;color:#1c1917;opacity:${hasDraft ? 1 : 0.5}">Download PDF</button>
            <button type="button" data-jn="regen" ${hasDraft ? "" : "disabled"} style="border:0;border-radius:8px;padding:7px 10px;font-size:12px;font-weight:650;cursor:pointer;background:#ebe5db;color:#1c1917;opacity:${hasDraft ? 1 : 0.5}">Revamp ATS</button>
          </div>
          <label style="display:block;margin-top:8px">Cover letter
            <textarea data-jn="cover" rows="2" style="width:100%;margin-top:4px;border:1px solid #d9d2c8;border-radius:8px;padding:6px;font:inherit;box-sizing:border-box">${escapeHtml(currentInfo?.coverLetter || currentInfo?.application?.coverLetter || "")}</textarea>
          </label>
          <label style="display:block;margin-top:8px">Resume note
            <input data-jn="note" type="text" placeholder="e.g. Emphasize React + distributed systems" style="width:100%;margin-top:4px;border:1px solid #d9d2c8;border-radius:8px;padding:6px;font:inherit;box-sizing:border-box" />
          </label>
          <button type="button" data-jn="apply-note" ${hasDraft ? "" : "disabled"} style="margin-top:8px;width:100%;border:0;border-radius:8px;padding:7px 10px;font-size:12px;font-weight:650;cursor:pointer;background:#ebe5db;color:#1c1917;opacity:${hasDraft ? 1 : 0.5}">Apply note</button>
        </details>
        <div id="${ROOT_ID}-status" style="font-size:12px;margin-top:8px;min-height:16px;line-height:1.35;font-weight:600"></div>
      </div>
    `;

    el.onclick = async (event) => {
      const btn = event.target.closest("[data-jn]");
      if (!btn) return;
      const action = btn.getAttribute("data-jn");
      if (action === "cover" || action === "note") return;
      if (action === "dismiss") {
        hide();
        return;
      }
      event.preventDefault();
      const cover = el.querySelector('[data-jn="cover"]')?.value || "";
      const note = el.querySelector('[data-jn="note"]')?.value || "";
      try {
        if (action === "fill") {
          filling = true;
          setStatus("Filling your tailored resume…");
          const res = await chrome.runtime.sendMessage({
            type: "BANNER_FILL",
            tabUrl: location.href,
            overrides: { coverLetter: cover },
          });
          filling = false;
          if (!res?.ok) throw new Error(res?.error || "Fill failed");
          setStatus(fillSummary(res.result));
          const JN = window.__JOBNESTER_FILL;
          const answers = JN?.captureAnswers ? JN.captureAnswers("") : [];
          if (JN?.persistAnswersLocal) void JN.persistAnswersLocal("");
          chrome.runtime
            .sendMessage({
              type: "SAVE_ANSWERS",
              answers,
              tabUrl: location.href,
            })
            .catch(() => {});
          await maybeAutonomousContinue(res.result);
        } else if (action === "download") {
          setStatus("Downloading PDF…");
          const res = await chrome.runtime.sendMessage({
            type: "BANNER_DOWNLOAD",
            tabUrl: location.href,
          });
          if (!res?.ok) throw new Error(res?.error || "Download failed");
          triggerDownload(res.base64, res.fileName || "resume.pdf");
          setStatus("PDF downloaded.");
        } else if (action === "regen") {
          setStatus("Revamping resume for this JD…");
          const res = await chrome.runtime.sendMessage({
            type: "BANNER_REGENERATE",
            tabUrl: location.href,
            note: "",
          });
          if (!res?.ok) throw new Error(res?.error || "Revamp failed");
          render(res.info || currentInfo, { next: currentNext });
          setStatus("Resume revamped. Filling again…");
          await runFill();
        } else if (action === "apply-note") {
          if (!note.trim()) {
            setStatus("Add a short edit note first.", "error");
            return;
          }
          setStatus("Updating resume…");
          const res = await chrome.runtime.sendMessage({
            type: "BANNER_REGENERATE",
            tabUrl: location.href,
            note: note.trim(),
          });
          if (!res?.ok) throw new Error(res?.error || "Edit failed");
          render(res.info || currentInfo, { next: currentNext });
          setStatus("Resume updated. Filling again…");
          await runFill();
        } else if (action === "mark-applied") {
          setStatus("Marking Applied…");
          const res = await chrome.runtime.sendMessage({
            type: "MARK_APPLIED",
            tabUrl: location.href,
            confidence: "manual",
            jobId: currentInfo?.job?.id || currentInfo?.jobId || null,
            applicationId: currentInfo?.application?.id || null,
          });
          if (!res?.ok) throw new Error(res?.error || "Could not mark Applied");
          currentNext = res.next || currentNext;
          render(currentInfo, { next: currentNext });
          setStatus(
            res.alreadyApplied
              ? currentNext
                ? "Already Applied. Open Next when you are ready."
                : "Already marked Applied."
              : currentNext
                ? "Applied. Click Next to continue."
                : "Marked Applied in JobNester.",
          );
        } else if (action === "next") {
          setStatus("Opening next job…");
          const res = await chrome.runtime.sendMessage({
            type: "OPEN_NEXT_APPLY",
          });
          if (!res?.ok) throw new Error(res?.error || "Could not open next job");
        }
      } catch (err) {
        filling = false;
        setStatus(err instanceof Error ? err.message : String(err), "error");
      }
    };

    if (extras.loading) {
      setStatus("Loading JobNester resume…");
    } else if (extras.autoFill && hasDraft) {
      void runFill();
    } else if (hasDraft) {
      setStatus("Resume matched. Click Fill again if the form is still empty.");
    } else {
      setStatus("No tailored resume matched yet.", "error");
    }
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

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "SHOW_APPLY_BANNER") {
      if (message.autoApplyMode) autonomousMode = message.autoApplyMode;
      render(message.info || {}, {
        autoFill: !!message.autoFill,
        next: message.next || null,
      });
      sendResponse({ ok: true });
      return false;
    }
    if (message?.type === "HIDE_APPLY_BANNER") {
      hide();
      sendResponse({ ok: true });
      return false;
    }
    if (message?.type === "APPLY_STATUS" && message.status === "applied") {
      currentNext = message.next || currentNext;
      render(currentInfo, { next: currentNext });
      const autoAdvance =
        autonomousMode === "assist" || autonomousMode === "autonomous";
      if (autoAdvance && currentNext) {
        setStatus("Applied. Opening next job in the AI apply queue…");
        chrome.runtime
          .sendMessage({ type: "OPEN_NEXT_APPLY" })
          .catch(() => {});
      } else {
        setStatus(
          currentNext
            ? "Applied. Click Next to continue."
            : "Marked Applied in JobNester.",
        );
      }
      sendResponse({ ok: true });
      return false;
    }
    return false;
  });

  // Show a fast status chip immediately, then match the resume.
  render(
    { title: "Matching your tailored resume…", company: "", draft: null },
    { loading: true },
  );

  chrome.runtime
    .sendMessage({ type: "APPLY_PAGE_READY", url: location.href })
    .then((res) => {
      if (res?.ok && res.showBanner) {
        autonomousMode = res.autoApplyMode || "off";
        render(res.info || {}, {
          autoFill: !!res.autoFill,
          next: res.next || null,
        });
      } else {
        hide();
      }
    })
    .catch(() => {
      setStatus("Could not reach the extension. Reload the page.", "error");
    });
})();
