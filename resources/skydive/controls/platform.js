const { Worker } = require("node:worker_threads");

function macAdapter() {
  let worker;
  function close() {
    const old = worker;
    if (!old) return;
    worker = null;
    old.postMessage({ method: "close" });
    const timeout = setTimeout(() => old.terminate(), 500);
    timeout.unref();
    old.once("exit", () => clearTimeout(timeout));
  }
  function invoke(method, { signal, check, ...target }) {
    if (signal.aborted || (!worker && !["snapshot", "focus"].includes(method)))
      return null;
    if (!worker) {
      worker = new Worker(require.resolve("./worker").replace("app.asar/", "app.asar.unpacked/"), {
        env: {},
        stdout: true,
        stderr: true,
      });
      const created = worker;
      const reset = () => {
        if (created === worker) worker = null;
      };
      worker.on("error", reset).once("exit", reset);
    }
    const current = worker;
    const aborted = new Int32Array(new SharedArrayBuffer(4));
    return new Promise((resolve) => {
      const finish = (value) => {
        current.off("message", finish).off("error", abort).off("exit", abort);
        signal.removeEventListener("abort", abort);
        resolve(value);
      };
      const abort = () => {
        Atomics.store(aborted, 0, 1);
        if (current === worker) close();
        finish(null);
      };
      signal.addEventListener("abort", abort, { once: true });
      current.once("message", finish).once("error", abort).once("exit", abort);
      current.postMessage({ method, target, aborted });
    });
  }
  return {
    close,
    snapshot: (options) => invoke("snapshot", options),
    matches: (options) => invoke("matches", options),
    press: (options) => invoke("press", options),
    focus: (options) => invoke("focus", options),
  };
}

// Exactly one operation can access the active snapshot. A timeout invalidates
// subsequent targeting. Never replay input if the outcome is uncertain.
class Access {
  // `keys` is a second line for asking where keys go. Looking at the buttons
  // can take a while, and neither question may cancel the other.
  constructor(adapter, limit, keys) {
    this.adapter = adapter;
    this.limit = limit;
    this.keys = keys;
  }
  close() {
    this.pending?.abort();
    this.adapter?.close?.();
    this.keys?.close();
  }
  // The window and the control that would get a key now, and where they are.
  // Null when the system can't say. One question at a time, oldest first.
  focus() {
    if (!this.keys) return null;
    return (this.asked = Promise.resolve(this.asked).then(() =>
      this.keys.run("focus"),
    ));
  }
  // Windows needs a few seconds to get ready for that question.
  warm() {
    this.keys?.adapter.warm?.();
  }
  async run(method, target = {}) {
    if (!this.adapter || (this.pending && method !== "snapshot")) return null;
    this.pending?.abort();
    const controller = (this.pending = new AbortController());
    const { signal } = controller;
    const timer = setTimeout(
      () => controller.abort(),
      this.limit ?? (method === "snapshot" ? 310 : 520),
    );
    try {
      const result = await this.adapter[method]({ ...target, signal });
      return signal.aborted ? null : result;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      if (this.pending === controller) this.pending = null;
    }
  }
}

function platformAccess() {
  switch (process.platform) {
    case "darwin":
      return new Access(macAdapter(), undefined, new Access(macAdapter(), 600));
    case "win32":
      return new Access(
        require("./windows"),
        2000,
        new Access(require("./windows").createKeys(), 2000),
      );
    case "linux":
      return new Access(
        require("./linux"),
        900,
        new Access(require("./linux"), 900),
      );
    default:
      return new Access(null);
  }
}
module.exports = { Access, platformAccess };
