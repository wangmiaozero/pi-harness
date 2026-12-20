// GNOME Wayland only lets an app see the screen or send input through the
// desktop portal. One helper holds that session, so the person approves once.
const { spawn: start } = require("node:child_process");
const path = require("node:path");

const SILENT = 90000;
const ENDED = "GNOME screen sharing ended.";
const symbols = {
  enter: 0xff0d,
  tab: 0xff09,
  backspace: 0xff08,
  space: 0x20,
  escape: 0xff1b,
  delete: 0xffff,
  home: 0xff50,
  end: 0xff57,
  left: 0xff51,
  up: 0xff52,
  right: 0xff53,
  down: 0xff54,
  pageup: 0xff55,
  pagedown: 0xff56,
  ctrl: 0xffe3,
  primary: 0xffe3,
  shift: 0xffe1,
  alt: 0xffe9,
  meta: 0xffeb,
};

function isGnomeWayland(env) {
  return Boolean(
    env.WAYLAND_DISPLAY &&
    !env.HYPRLAND_INSTANCE_SIGNATURE &&
    (env.XDG_CURRENT_DESKTOP || "").split(":").includes("GNOME"),
  );
}

// Match the portal's logical monitor rectangle exactly. Electron can expose
// only one screen even if the user selected another in the system dialog.
function portalDisplay(displays, selected) {
  if (!selected || selected.positioned === false) return null;
  const matches = displays.filter(({ bounds }) =>
    ["x", "y", "width", "height"].every(
      (key) => Number.isFinite(selected[key]) && bounds[key] === selected[key],
    ),
  );
  return matches.length === 1 ? matches[0] : null;
}

function portalSource(sources, displays, selected) {
  const display = portalDisplay(displays, selected);
  if (!display || !Number.isSafeInteger(display.id) || display.id < 0)
    return null;
  const matches = sources.filter((s) => s.display_id === String(display.id));
  return matches.length === 1 ? matches[0] : null;
}

class Portal {
  constructor({ spawn = start, silent = SILENT } = {}) {
    this.spawn = spawn;
    this.silent = silent;
    this.requests = new Map();
    this.id = 0;
    this.touched = false;
    // Only open() turns this on. After Stop, a late reply or pointer check
    // must not start sharing again.
    this.allowed = false;
    // Replaced by the app so a later launch can skip the GNOME dialog.
    this.token = { load: () => null, save: () => {} };
    // Called if sharing ends without Opensky asking for it.
    this.ended = () => {};
  }
  open() {
    this.allowed = true;
    return this.resume();
  }
  resume() {
    if (!this.allowed) return Promise.reject(Error(ENDED));
    if (this.opening) return this.opening;
    const opening = (this.opening = this.connect().catch((e) => {
      // Stop and a new command can come first. Leave that session alone.
      if (this.opening === opening) this.close();
      throw e;
    }));
    return opening;
  }
  async connect() {
    const turn = (this.turn = {});
    const current = () => this.turn === turn;
    // GNOME replaces the saved permission each time. Let a stopped session
    // hand back the new one before asking again.
    await this.gone;
    if (!current()) throw Error(ENDED);
    // Use the system libraries and desktop session. Provider keys and the
    // AppImage's library overrides have no place in the Python helper.
    const env = { PATH: "/usr/bin:/bin" };
    for (const [name, value] of Object.entries(process.env)) {
      if (
        /^(HOME|USER|LANG|LANGUAGE|DISPLAY|WAYLAND_DISPLAY|XAUTHORITY|DBUS_SESSION_BUS_ADDRESS|XDG_\w+|LC_\w+|PIPEWIRE_REMOTE)$/.test(
          name,
        )
      )
        env[name] = value;
    }
    const file = path
      .join(__dirname, "gnome-portal.py")
      .replace("app.asar" + path.sep, "app.asar.unpacked" + path.sep);
    const child = (this.child = this.spawn("/usr/bin/python3", ["-I", file], {
      env,
      stdio: ["pipe", "pipe", "pipe"],
    }));
    this.gone = new Promise((resolve) => {
      child.once("close", resolve);
      child.once("error", resolve);
    });
    let connected;
    const ready = new Promise((resolve) => (connected = resolve));
    let problem = "",
      data = Buffer.alloc(0),
      chunks = [],
      size = 0,
      header,
      failure;
    const ended = (message) => {
      if (!current()) return;
      // The reason usually arrives together with the disconnect.
      message = failure ||= message;
      this.close(message);
      this.ended(message);
    };
    child.stderr.on("data", (text) => {
      problem = (problem + text).slice(-2000);
    });
    child.stdin.on("error", () => {});
    child.on("error", () =>
      ended("Install python3 to control GNOME on Wayland."),
    );
    child.on("close", () =>
      ended(
        /No module named|Namespace .* not available|no element/.test(problem)
          ? "Install python3-gi, gir1.2-gst-plugins-base-1.0 and gstreamer1.0-pipewire."
          : ENDED,
      ),
    );
    child.stdout.on("data", (chunk) => {
      // Frames are several megabytes. Join them once, when they are complete.
      chunks.push(chunk);
      size += chunk.length;
      for (;;) {
        if (header) {
          if (size < header.bytes) return;
          data = Buffer.concat(chunks);
          const image = data.subarray(0, header.bytes);
          chunks = [data.subarray(header.bytes)];
          size -= header.bytes;
          this.settle(header, image);
          header = null;
        } else {
          data = Buffer.concat(chunks);
          const end = data.indexOf(10);
          if (end < 0) {
            chunks = [data];
            return;
          }
          let message;
          try {
            message = JSON.parse(data.subarray(0, end));
          } catch {
            return ended("Invalid GNOME desktop response.");
          }
          if (!message || typeof message !== "object" || Array.isArray(message))
            return ended("Invalid GNOME desktop response.");
          chunks = [data.subarray(end + 1)];
          size = chunks[0].length;
          if ("bytes" in message) {
            const { width, height, bytes } = message;
            if (
              ![width, height, bytes].every(Number.isSafeInteger) ||
              width < 1 ||
              height < 1 ||
              bytes !== width * height * 4 ||
              bytes > 256 * 1024 * 1024
            )
              return ended("Invalid GNOME screen frame.");
            header = message;
          } else if (message.event === "ready") connected();
          else if (message.event === "token") {
            try {
              this.token.save(message.token);
            } catch {
              // Sharing can continue. GNOME will ask again next time.
            }
          } else if (message.event === "closed") ended(ENDED);
          else {
            if (current() && !this.bounds) failure = message.error;
            this.settle(message);
          }
        }
      }
    });
    // Until now the helper hasn't contacted GNOME, so Stop can just kill it.
    await Promise.race([ready, this.gone]);
    if (!current()) throw Error(failure || ENDED);
    this.contacted = true;
    const { monitor } = await this.send("start", { token: this.token.load() });
    if (!current()) throw Error(ENDED);
    this.bounds = monitor;
    this.rest();
  }
  // Stop sharing when Opensky has nothing to do. A voice session that is still
  // listening can resume with its next request.
  rest() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.disconnect(ENDED), this.silent);
    this.timer.unref?.();
  }
  settle(message, image) {
    const request = this.requests.get(message.id);
    if (!request) return;
    this.requests.delete(message.id);
    if (message.error) request.reject(Error(message.error));
    else request.resolve(image ? { ...message, image } : message);
  }
  send(op, values) {
    return new Promise((resolve, reject) => {
      if (!this.child) throw Error(ENDED);
      const id = ++this.id;
      this.requests.set(id, { resolve, reject });
      this.child.stdin.write(JSON.stringify({ ...values, id, op }) + "\n");
    });
  }
  async call(op, values) {
    const opening = this.resume();
    await opening;
    if (!this.allowed || opening !== this.opening) throw Error(ENDED);
    this.rest();
    return this.send(op, values);
  }
  close(message = ENDED) {
    this.allowed = false;
    this.disconnect(message);
  }
  disconnect(message) {
    clearTimeout(this.timer);
    const child = this.child;
    const contacted = this.contacted;
    this.child = this.opening = this.bounds = this.turn = null;
    this.touched = this.contacted = false;
    if (child && contacted) {
      // The helper closes the session and exits. Don't wait for a stuck one.
      child.stdin.end();
      const kill = setTimeout(() => child.kill("SIGKILL"), 3000);
      kill.unref?.();
      child.once("close", () => clearTimeout(kill));
    } else child?.kill();
    for (const request of this.requests.values())
      request.reject(Error(message));
    this.requests.clear();
  }
}

function gnome(options) {
  const portal = new Portal(options);
  return {
    gnome: true,
    portal,
    // Updated by cursor(), which Opensky reads right before this.
    typing: () => portal.touched,
    open: () => portal.open(),
    ready: () => Boolean(portal.bounds),
    close: () => portal.close(),
    // Ignore the key or click that started the command.
    async release() {
      portal.touched = false;
      await portal.call("settle");
    },
    reviewed: () => portal.call("settle", { reviewed: true }),
    async cursor() {
      const { x, y, active } = await portal.call("pointer");
      portal.touched = active;
      return { x, y };
    },
    async monitor() {
      await portal.resume();
      return portal.bounds;
    },
    // Raw BGRA pixels. There is no image to compress or decode on the way.
    screenshot: () => portal.call("frame"),
    async move({ x, y }) {
      if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y))
        throw Error("Invalid pointer coordinates.");
      await portal.call("move", { x, y });
    },
    click: ({ x, y }, button, count) =>
      portal.call("click", {
        x,
        y,
        button: button === "right" ? "right" : "left",
        count,
      }),
    async scroll(dy) {
      if (!dy) return;
      const steps = Math.sign(dy) * Math.max(1, Math.round(Math.abs(dy) / 100));
      await portal.call("scroll", { steps });
    },
    press: (names) =>
      portal.call("press", {
        // The helper finds letters on the active keyboard layout.
        keys: names.map((name) => symbols[name] ?? name),
      }),
    // GNOME can only press keys that the active layout has.
    typable: async (text) => (await portal.call("typable", { text })).typable,
    type: (text) => portal.call("type", { text }),
    paste: () => portal.call("paste"),
  };
}
module.exports = { gnome, isGnomeWayland, portalDisplay, portalSource, Portal };
