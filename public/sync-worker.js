/* Collective Wellness Dedicated Background Sync Web Worker (same-origin CSP compliant) */
self.addEventListener("message", async (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;

  if (msg.type === "PING") {
    self.postMessage({
      type: "PONG",
      requestId: msg.requestId,
      workerTs: Date.now(),
    });
    return;
  }

  if (msg.type === "FLUSH_BATCH") {
    const endpoint = typeof msg.endpoint === "string" ? msg.endpoint : "/api/sync";
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-Sync-Worker": "web-worker",
        },
        body: JSON.stringify({ mutations: Array.isArray(msg.mutations) ? msg.mutations : [] }),
      });

      let json = null;
      try {
        json = await res.json();
      } catch {
        json = null;
      }

      self.postMessage({
        type: "FLUSH_RESULT",
        requestId: msg.requestId,
        response: {
          ok: res.ok,
          status: res.status,
          results: json && Array.isArray(json.results) ? json.results : undefined,
          syncedAt: json && typeof json.syncedAt === "string" ? json.syncedAt : undefined,
          error: !res.ok
            ? (json && typeof json.error === "string" ? json.error : `HTTP ${res.status}`)
            : undefined,
        },
      });
    } catch (error) {
      self.postMessage({
        type: "FLUSH_RESULT",
        requestId: msg.requestId,
        response: {
          ok: false,
          status: 0,
          error: error instanceof Error ? error.message : "Network interface disconnected",
        },
      });
    }
  }
});
