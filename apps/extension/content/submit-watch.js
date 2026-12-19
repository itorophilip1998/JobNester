(() => {
  if (window.__JOBNESTER_SUBMIT_WATCH) return;
  window.__JOBNESTER_SUBMIT_WATCH = true;

  const CONFIRM_ID = "jobnester-applied-confirm";
  let lastPromptAt = 0;
  let markedThisPage = false;

  function looksLikeSubmitControl(el) {
    if (!el || el.closest(`#${CONFIRM_ID}, #jobnester-apply-banner`))
      return false;
    const node =
      el.closest(
        'button, input[type="submit"], input[type="button"], a[role="button"], [role="button"]',
      ) || el;
    if (!(node instanceof HTMLElement)) return false;
    const type = (node.getAttribute("type") || "").toLowerCase();
    if (type === "reset") return false;
    const text = [
      node.innerText || "",
      node.value || "",
      node.getAttribute("aria-label") || "",
      node.getAttribute("name") || "",
      node.id || "",
      node.className?.toString?.() || "",
    ]
      .join(" ")
      .toLowerCase()
      .replace(/\s+/g, " ");
    if (
      /\b(submit|apply|send application|submit application|submit my application|finish|complete application)\b/i.test(
        text,
      )
    )
      return true;
    if (type === "submit") return true;
    if (node.matches?.('button[type="submit"], input[type="submit"]'))
      return true;
    return false;
  }

  function looksLikeSuccessUrl(href) {
    try {
      const u = new URL(href);
      return /thank|thanks|confirmation|success|submitted|application[_-]?received|complete/i.test(
        `${u.pathname} ${u.hash} ${u.search}`,
      );
    } catch {
      return false;
    }
  }

  function looksLikeSuccessPage() {
    if (looksLikeSuccessUrl(location.href)) return true;
    const submitStillVisible = [
      ...document.querySelectorAll("button, input[type='submit']"),
    ].some((el) =>
      /submit application|submit my application/i.test(
        `${el.innerText || ""} ${el.value || ""}`,
      ),
    );
    if (submitStillVisible) return false;
    const text = (document.body?.innerText || "").slice(0, 4000);
    return /thank you for applying|application (has been )?submitted|we have received your application|thanks for applying/i.test(
      text,
    );
  }

  async function markAppliedNow(confidence) {
    if (markedThisPage) return;
    try {
      const pending = await chrome.runtime.sendMessage({
        type: "GET_PENDING_APPLY",
      });
      const info = pending?.tabInfo || {};
      const res = await chrome.runtime.sendMessage({
        type: "MARK_APPLIED",
        tabUrl: location.href,
        confidence,
        jobId: info?.job?.id || pending?.pending?.jobId || null,
        applicationId: info?.application?.id || null,
      });
      if (res?.ok) markedThisPage = true;
    } catch {
      /* confirmation can retry from the prompt */
    }
  }

  function ensureConfirm() {
    let el = document.getElementById(CONFIRM_ID);
    if (el) return el;
    el = document.createElement("div");
    el.id = CONFIRM_ID;
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", "Mark application as Applied");
    Object.assign(el.style, {
      position: "fixed",
      left: "12px",
      bottom: "12px",
      zIndex: "2147483647",
      width: "min(380px, calc(100vw - 24px))",
      fontFamily:
        '"Segoe UI","IBM Plex Sans",system-ui,-apple-system,sans-serif',
      boxShadow: "0 12px 36px rgba(28,25,23,0.22)",
      borderRadius: "12px",
      border: "1px solid #d9d2c8",
      background: "#fffdf8",
      color: "#1c1917",
      display: "none",
    });
    document.documentElement.appendChild(el);
    return el;
  }

  function hideConfirm() {
    const el = document.getElementById(CONFIRM_ID);
    if (el) el.style.display = "none";
  }

  function showConfirm(opts = {}) {
    if (markedThisPage) return;
    const now = Date.now();
    if (now - lastPromptAt < 8000) return;
    lastPromptAt = now;

    const confidence = opts.confidence || "likely";
    const el = ensureConfirm();
    const headline =
      confidence === "certain"
        ? "Looks like you submitted the application."
        : "Did you submit this application?";
    const detail =
      confidence === "certain"
        ? "Mark it Applied in JobNester?"
        : "We couldn’t be 100% sure. Confirm to mark this job Applied in JobNester.";

    el.innerHTML = `
      <div style="padding:12px 12px 10px">
        <div style="font-size:10px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#0f5c4c">JobNester</div>
        <div style="font-size:14px;font-weight:650;margin-top:4px;line-height:1.3">${headline}</div>
        <div style="font-size:12px;color:#6b645c;margin-top:4px;line-height:1.35">${detail}</div>
        <div style="display:flex;gap:8px;margin-top:10px">
          <button type="button" data-jn-applied="yes" style="flex:1;border:0;border-radius:8px;padding:8px 10px;font-size:12px;font-weight:650;cursor:pointer;background:#0f5c4c;color:#f7f4ef">Yes, mark Applied</button>
          <button type="button" data-jn-applied="no" style="border:0;border-radius:8px;padding:8px 10px;font-size:12px;font-weight:650;cursor:pointer;background:#ebe5db;color:#1c1917">Not yet</button>
        </div>
        <div data-jn-applied-status style="font-size:11px;margin-top:8px;min-height:14px;color:#0f5c4c"></div>
      </div>
    `;
    el.style.display = "block";

    el.onclick = async (event) => {
      const btn = event.target.closest("[data-jn-applied]");
      if (!btn) return;
      const choice = btn.getAttribute("data-jn-applied");
      if (choice === "no") {
        hideConfirm();
        return;
      }
      const status = el.querySelector("[data-jn-applied-status]");
      if (status) status.textContent = "Updating JobNester…";
      try {
        const pending = await chrome.runtime.sendMessage({
          type: "GET_PENDING_APPLY",
        });
        const info = pending?.tabInfo || {};
        const res = await chrome.runtime.sendMessage({
          type: "MARK_APPLIED",
          tabUrl: location.href,
          confidence,
          jobId: info?.job?.id || pending?.pending?.jobId || null,
          applicationId: info?.application?.id || null,
        });
        if (!res?.ok) throw new Error(res?.error || "Could not mark Applied");
        markedThisPage = true;
        if (status) {
          status.textContent = res.next
            ? "Marked Applied. Use Next on the JobNester banner."
            : res.alreadyApplied
              ? "Already marked Applied."
              : "Marked Applied in JobNester.";
        }
        setTimeout(hideConfirm, res.next ? 900 : 1800);
      } catch (err) {
        if (status) {
          status.style.color = "#8b2e2e";
          status.textContent =
            err instanceof Error ? err.message : String(err);
        }
      }
    };
  }

  function rememberAnswersNow() {
    // Capture synchronously BEFORE navigation — delayed capture often sees an empty page.
    const JN = window.__JOBNESTER_FILL;
    const answers = JN?.captureAnswers ? JN.captureAnswers("") : [];
    if (JN?.persistAnswersLocal) {
      void JN.persistAnswersLocal("");
    }
    chrome.runtime
      .sendMessage({
        type: "SAVE_ANSWERS",
        answers,
        tabUrl: location.href,
      })
      .catch(() => {});
  }

  // Capture submit-like clicks without blocking the real ATS submit.
  document.addEventListener(
    "click",
    (event) => {
      if (!looksLikeSubmitControl(event.target)) return;
      rememberAnswersNow();
      // Give the site a moment to start navigation / validation UI.
      setTimeout(() => showConfirm({ confidence: "likely" }), 600);
    },
    true,
  );

  document.addEventListener(
    "submit",
    () => {
      rememberAnswersNow();
      setTimeout(() => showConfirm({ confidence: "likely" }), 400);
    },
    true,
  );

  // Learn answers as the user fills — don't wait for submit.
  let saveTimer = null;
  function rememberAnswersDebounced() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => rememberAnswersNow(), 800);
  }
  document.addEventListener("change", rememberAnswersDebounced, true);
  document.addEventListener("blur", rememberAnswersDebounced, true);

  // Thank-you / confirmation pages are saved as Applied so manual submits count.
  if (looksLikeSuccessPage()) {
    setTimeout(() => {
      void markAppliedNow("certain");
      showConfirm({ confidence: "certain" });
    }, 500);
  }

  let lastHref = location.href;
  const mo = new MutationObserver(() => {
    if (location.href !== lastHref) lastHref = location.href;
    if (!markedThisPage && looksLikeSuccessPage()) {
      setTimeout(() => {
        void markAppliedNow("certain");
        showConfirm({ confidence: "certain" });
      }, 400);
    }
  });
  mo.observe(document, { subtree: true, childList: true });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "PROMPT_MARK_APPLIED") {
      showConfirm({ confidence: message.confidence || "likely" });
      sendResponse({ ok: true });
      return false;
    }
    if (message?.type === "APPLIED_MARKED") {
      markedThisPage = true;
      hideConfirm();
      sendResponse({ ok: true });
      return false;
    }
    return false;
  });
})();
