(() => {
  const SOURCE = "jobnester-bridge-page";
  async function readToken() {
    try {
      const clerk = window.Clerk;
      if (!clerk) return { signedIn: false, token: null };
      if (typeof clerk.load === "function" && !clerk.loaded) await clerk.load();
      const session = clerk.session;
      if (!session) return { signedIn: false, token: null };
      const token = await session.getToken();
      return { signedIn: true, token: token || null };
    } catch {
      return { signedIn: false, token: null };
    }
  }

  window.addEventListener("message", async (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== "jobnester-bridge" || data.type !== "GET_TOKEN")
      return;
    const result = await readToken();
    window.postMessage(
      { source: SOURCE, type: "TOKEN", requestId: data.requestId, ...result },
      "*",
    );
  });

  document.documentElement.dataset.jobnesterExtension = "1";
  window.postMessage({ source: SOURCE, type: "READY" }, "*");
})();
