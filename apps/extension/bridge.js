(() => {
  const PAGE = "jobnester-bridge-page";
  const EXT = "jobnester-bridge";
  const pending = new Map();

  function inject() {
    if (document.documentElement.dataset.jobnesterBridgeInjected) return;
    document.documentElement.dataset.jobnesterBridgeInjected = "1";
    const script = document.createElement("script");
    script.src = chrome.runtime.getURL("bridge-page.js");
    script.async = false;
    (document.head || document.documentElement).appendChild(script);
    script.remove();
  }

  function markInstalled() {
    document.documentElement.dataset.jobnesterExtension = "1";
    document.documentElement.dataset.jobnesterExtensionId = chrome.runtime.id;
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data) return;

    if (data.source === PAGE && data.type === "TOKEN" && data.requestId) {
      if (!pending.has(data.requestId)) return;
      const resolve = pending.get(data.requestId);
      pending.delete(data.requestId);
      resolve({ signedIn: !!data.signedIn, token: data.token || null });
      return;
    }

    // Web app announces an apply handoff before the ATS tab opens.
    if (data.source === "jobnester-web" && data.type === "PENDING_APPLY") {
      chrome.runtime.sendMessage({
        type: "PENDING_APPLY",
        url: data.url,
        draftId: data.draftId || null,
        jobId: data.jobId || null,
        title: data.title || null,
        company: data.company || null,
        autoFill: data.autoFill !== false && !!data.draftId,
        autoApplyMode: data.autoApplyMode || "off",
        queue: Array.isArray(data.queue) ? data.queue : [],
      });
    }
  });

  function requestToken(timeoutMs = 4000) {
    inject();
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pending.delete(requestId);
        resolve({ signedIn: false, token: null });
      }, timeoutMs);
      pending.set(requestId, (value) => {
        clearTimeout(timer);
        resolve(value);
      });
      window.postMessage({ source: EXT, type: "GET_TOKEN", requestId }, "*");
    });
  }

  function handoffFromAnchor(a) {
    if (!a?.href) return;
    chrome.runtime.sendMessage({
      type: "PENDING_APPLY",
      url: a.href,
      draftId: a.getAttribute("data-jn-draft") || null,
      jobId: a.getAttribute("data-jn-job") || null,
      title: a.getAttribute("data-jn-title") || null,
      company: a.getAttribute("data-jn-company") || null,
      autoFill: a.getAttribute("data-jn-autofill") !== "0",
      queue: [],
    });
  }

  document.addEventListener(
    "click",
    (event) => {
      const a = event.target?.closest?.("a[data-jn-apply='1']");
      if (!a) return;
      handoffFromAnchor(a);
    },
    true,
  );

  markInstalled();
  inject();

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "PING_BRIDGE") {
      sendResponse({ ok: true, installed: true, extensionId: chrome.runtime.id });
      return false;
    }
    if (message?.type === "APPLICATION_MARKED_APPLIED") {
      window.postMessage(
        {
          source: "jobnester-extension",
          type: "APPLICATION_MARKED_APPLIED",
          jobId: message.jobId || null,
          applicationId: message.applicationId || null,
          url: message.url || null,
        },
        "*",
      );
      sendResponse({ ok: true });
      return false;
    }
    if (message?.type === "GET_CLERK_TOKEN") {
      requestToken().then((result) => {
        sendResponse(result);
        if (result.token) {
          chrome.runtime.sendMessage({
            type: "CACHE_TOKEN",
            token: result.token,
            signedIn: result.signedIn,
          });
        }
      });
      return true;
    }
    return false;
  });

  requestToken().then((result) => {
    if (result.token) {
      chrome.runtime.sendMessage({
        type: "CACHE_TOKEN",
        token: result.token,
        signedIn: result.signedIn,
      });
    }
  });
})();
