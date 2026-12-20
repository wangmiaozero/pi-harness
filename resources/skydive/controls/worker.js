// AX calls can block on an unresponsive application. Keep them off the UI
// thread, and retain native references only for the current observation.
const { parentPort } = require("node:worker_threads");
const adapter = require("./mac");
parentPort.on("message", async ({ method, target, aborted }) => {
  if (method === "close") {
    adapter.dispose?.();
    parentPort.close();
    return;
  }
  try {
    const signal = {
      get aborted() {
        return Atomics.load(aborted, 0) !== 0;
      },
    };
    const result =
      !signal.aborted && (await adapter[method]({ ...target, signal }));
    parentPort.postMessage(result);
  } catch {
    parentPort.postMessage(null);
  }
});
