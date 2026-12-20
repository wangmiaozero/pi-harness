// Explicit bar commands only. Neither compositor lets us independently
// verify pointer movement, so never expose these helpers to desktop tools.
const { setTimeout: wait } = require("node:timers/promises");
const changed = "Paused · The target changed. Ask again.";

function scrollSteps(dy) {
  return Math.sign(dy) * Math.max(1, Math.round(Math.abs(dy) / 100));
}

function focused(node) {
  if (node.focused === true && node.pid) return node;
  for (const child of [...(node.nodes || []), ...(node.floating_nodes || [])]) {
    const match = focused(child);
    if (match) return match;
  }
}

function waylandCommands(env, exec) {
  if (env.OPENSKY_WAYLAND_LOCAL !== "1" || !env.WAYLAND_DISPLAY) return;
  const desktops = (env.XDG_CURRENT_DESKTOP || "").toLowerCase().split(":");
  const niri = desktops.includes("niri");
  const sway = desktops.includes("sway");
  if (
    niri === sway ||
    env.HYPRLAND_INSTANCE_SIGNATURE ||
    desktops.includes("gnome") ||
    desktops.includes("hyprland") ||
    niri !== Boolean(env.NIRI_SOCKET) ||
    sway !== Boolean(env.SWAYSOCK)
  )
    return;

  async function read(request, signal) {
    signal.throwIfAborted();
    const data = niri
      ? await exec("niri", ["msg", "-j", request], undefined, signal)
      : await exec("swaymsg", ["-r", "-t", request], undefined, signal);
    signal.throwIfAborted();
    try {
      return JSON.parse(data);
    } catch {
      // A JSON parser error may include window titles.
      throw Error("Cannot read the Wayland session.");
    }
  }

  async function active(signal) {
    const window = niri
      ? await read("focused-window", signal)
      : focused(await read("get_tree", signal));
    const { id, pid } = window || {};
    if (
      !Number.isSafeInteger(id) ||
      !Number.isSafeInteger(pid) ||
      pid <= 0 ||
      (niri && window.is_focused !== true)
    )
      throw Error("Focus a window before opening Opensky.");
    return { id, pid };
  }

  async function target(signal) {
    const outputs = niri
      ? Object.values(await read("outputs", signal)).filter((o) => o.logical)
      : (await read("get_outputs", signal)).filter((o) => o.active === true);
    const output = outputs[0]?.name;
    if (outputs.length !== 1 || typeof output !== "string" || !output)
      throw Error("Use one active display on niri or Sway.");
    const { id, pid } = await active(signal);
    if (pid === process.pid)
      throw Error("Focus a window before opening Opensky.");
    return { output, id, pid };
  }

  async function send(step, previous, signal, hide) {
    signal.throwIfAborted();
    // A focus check cannot guarantee which window will receive a keystroke.
    // Do not start a keyboard helper, even for a single shortcut.
    if (step.action !== "scroll" && step.action !== "copy_region")
      throw Error("Unsupported action");
    if (
      step.action === "copy_region" &&
      (step.x !== 0 || step.y !== 0 || step.w !== 1000 || step.h !== 1000)
    )
      throw Error("Invalid region");
    if (step.action === "scroll" && !step.dy) return;
    // Check that the IPC socket belongs to the session with our bar in focus.
    if ((await active(signal)).pid !== process.pid)
      throw Error("Check your niri or Sway session.");
    signal.throwIfAborted();
    hide();
    const check = async () => {
      const current = await target(signal);
      signal.throwIfAborted();
      if (
        current.output !== previous.output ||
        current.id !== previous.id ||
        current.pid !== previous.pid
      )
        throw Error(changed);
    };
    // Never force focus back from another app.
    await wait(50, undefined, { signal });
    await check();
    if (step.action === "scroll") {
      await exec(
        "wlrctl",
        ["pointer", "scroll", String(scrollSteps(step.dy)), "0"],
        undefined,
        signal,
      );
      return;
    }
    const png = await exec(
      "grim",
      ["-o", previous.output, "-t", "png", "-l", "1", "-"],
      undefined,
      signal,
    );
    await check();
    if (!png.length) throw Error("No screen image from the desktop.");
    // Electron may silently lose clipboard ownership once the bar hides.
    await exec("wl-copy", ["--type", "image/png"], png, signal);
  }
  return { target, send };
}

module.exports = { waylandCommands, scrollSteps };
