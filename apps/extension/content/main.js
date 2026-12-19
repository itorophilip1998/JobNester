(() => {
  async function runAutofill(message) {
    const JN = window.__JOBNESTER_FILL;
    if (!JN) {
      return {
        ok: false,
        error: "Fill helpers not loaded on this page.",
      };
    }
    const payload = {
      ...(message.payload || {}),
      pdfBase64: message.pdfBase64,
      fileName: message.fileName || "resume.pdf",
    };
    const kind = JN.detectAdapter(location.href);
    let result;
    if (kind !== "generic" && JN.adapters?.[kind]) {
      result = await JN.adapters[kind](payload);
      if (JN.genericFill) {
        const extra = await JN.genericFill(payload, {
          skipUpload: true,
          upload: result.upload,
        });
        const seen = new Set(result.filled || []);
        for (const field of extra.filled || []) {
          if (!seen.has(field)) {
            result.filled.push(field);
            seen.add(field);
          }
        }
      }
    } else if (JN.genericFill) {
      result = await JN.genericFill(payload);
    } else {
      return {
        ok: false,
        error: "Generic filler unavailable. Reload the page and try again.",
      };
    }
    result.remaining = JN.remainingRequired ? JN.remainingRequired() : [];
    return { ok: true, ...result };
  }

  function captureAnswers(company) {
    const JN = window.__JOBNESTER_FILL;
    if (!JN?.captureAnswers) return [];
    return JN.captureAnswers(company || "");
  }

  if (window.__JOBNESTER_AUTOFILL_HANDLER) {
    chrome.runtime.onMessage.removeListener(window.__JOBNESTER_AUTOFILL_HANDLER);
  }

  window.__JOBNESTER_AUTOFILL_HANDLER = (message, _sender, sendResponse) => {
    if (message?.type === "CAPTURE_ANSWERS") {
      try {
        sendResponse({
          ok: true,
          answers: captureAnswers(message.company || ""),
        });
      } catch (err) {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
          answers: [],
        });
      }
      return false;
    }
    if (message?.type === "ATTEMPT_SUBMIT") {
      try {
        const JN = window.__JOBNESTER_FILL;
        sendResponse(
          JN?.attemptSubmit
            ? JN.attemptSubmit()
            : { ok: false, reason: "helpers_missing" },
        );
      } catch (err) {
        sendResponse({
          ok: false,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
      return false;
    }
    if (message?.type !== "AUTOFILL") return false;
    runAutofill(message)
      .then(sendResponse)
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    return true;
  };

  chrome.runtime.onMessage.addListener(window.__JOBNESTER_AUTOFILL_HANDLER);
})();
