// Worker only. AX identities are retained locally. No window titles, field
// contents, AXValue attributes or native pointers leave this adapter.
const { randomUUID } = require("node:crypto");
const { cleanName } = require("./map");

const roles = new Map([
  ["AXButton", "button"],
  ["AXLink", "link"],
  ["AXCheckBox", "checkbox"],
  ["AXTab", "tab"],
  ["AXTabButton", "tab"],
  ["AXRadioButton", "radio"],
  ["AXMenuItem", "menuitem"],
  ["AXSwitch", "switch"],
]);
const containers = new Set([
  "AXGroup",
  "AXToolbar",
  "AXWebArea",
  "AXScrollArea",
  "AXSplitGroup",
  "AXTabGroup",
  "AXRadioGroup",
  "AXSheet",
  "AXDrawer",
  "AXPopover",
  "AXList",
  "AXTable",
  "AXOutline",
  "AXRow",
  "AXCell",
  "AXGrid",
  "AXMenu",
]);
// macOS draws these without a title. A screen reader gets the name from the
// kind of button.
const windowButtons = new Map([
  ["AXCloseButton", "Close"],
  ["AXMinimizeButton", "Minimize"],
  ["AXZoomButton", "Zoom"],
  ["AXFullScreenButton", "Full screen"],
]);
const fields = ["id", "role", "name", "x", "y", "width", "height"];
const same = (a, b) => fields.every((key) => a[key] === b?.[key]);

function createAdapter(lib) {
  const bind = (prototype) => lib.func(prototype);
  const trusted = bind("bool AXIsProcessTrusted(void)");
  const system = bind("void *AXUIElementCreateSystemWide(void)");
  const getPid = bind("int AXUIElementGetPid(void *, _Out_ int *)");
  const timeout = bind("int AXUIElementSetMessagingTimeout(void *, float)");
  const attribute = bind(
    "int AXUIElementCopyAttributeValue(void *, void *, _Out_ void **)",
  );
  const multiple = bind(
    "int AXUIElementCopyMultipleAttributeValues(void *, void *, uint32_t, _Out_ void **)",
  );
  const children = bind(
    "int AXUIElementCopyAttributeValues(void *, void *, long, long, _Out_ void **)",
  );
  const hit = bind(
    "int AXUIElementCopyElementAtPosition(void *, float, float, _Out_ void **)",
  );
  const actions = bind("int AXUIElementCopyActionNames(void *, _Out_ void **)");
  const perform = bind("int AXUIElementPerformAction(void *, void *)");
  const unbox = bind("bool AXValueGetValue(void *, uint32_t, void *)");
  const retain = bind("void *CFRetain(void *)");
  const release = bind("void CFRelease(void *)");
  const equal = bind("bool CFEqual(void *, void *)");
  const type = bind("unsigned long CFGetTypeID(void *)");
  const bool = bind("bool CFBooleanGetValue(void *)");
  const length = bind("long CFStringGetLength(void *)");
  const makeString = bind(
    "void *CFStringCreateWithCString(void *, const char *, uint32_t)",
  );
  const getString = bind(
    "bool CFStringGetCString(void *, void *, long, uint32_t)",
  );
  const makeArray = bind("void *CFArrayCreate(void *, void **, long, void *)");
  const count = bind("long CFArrayGetCount(void *)");
  const at = bind("void *CFArrayGetValueAtIndex(void *, long)");
  const elementType = bind("unsigned long AXUIElementGetTypeID(void)")();
  const arrayType = bind("unsigned long CFArrayGetTypeID(void)")();
  const stringType = bind("unsigned long CFStringGetTypeID(void)")();
  const booleanType = bind("unsigned long CFBooleanGetTypeID(void)")();
  const valueType = bind("unsigned long AXValueGetTypeID(void)")();
  const utf8 = 0x08000100;

  function string(ref) {
    if (!ref || type(ref) !== stringType || length(ref) > 96) return "";
    const buf = Buffer.alloc(384);
    if (!getString(ref, buf, buf.length, utf8)) return "";
    const text = buf.toString("utf8", 0, buf.indexOf(0));
    return text.length === length(ref) ? text : "";
  }
  function flag(ref) {
    return ref != null && type(ref) === booleanType ? bool(ref) : null;
  }
  function pid(el) {
    const out = [0];
    return el && type(el) === elementType && !getPid(el, out) ? out[0] : 0;
  }
  function bounds(position, size) {
    // kAXValueTypeCGPoint and kAXValueTypeCGSize both store two CGFloats.
    const point = new Float64Array(2),
      extent = new Float64Array(2);
    if (
      !position ||
      !size ||
      type(position) !== valueType ||
      type(size) !== valueType ||
      !unbox(position, 1, point) ||
      !unbox(size, 2, extent)
    )
      return null;
    const [x, y] = point,
      [width, height] = extent;
    return [x, y, width, height].every(Number.isFinite) &&
      width > 0 &&
      height > 0
      ? { x, y, width, height }
      : null;
  }

  // The control that gets the keys, kept only to tell whether it's still the
  // same one. Its name and text are never read.
  // A few are kept, because a busy app can fail to answer once, and people go
  // back and forth.
  const kept = { win: [], el: [] };
  function forget() {
    for (const list of Object.values(kept))
      for (const { ref } of list.splice(0)) release(ref);
  }
  function remember(list, ref) {
    const i = list.findIndex((known) => equal(known.ref, ref));
    const [found] = i < 0 ? [] : list.splice(i, 1);
    if (!found) retain(ref);
    list.unshift(found ?? { ref, id: randomUUID() });
    if (list.length > 4) release(list.pop().ref);
    return list[0].id;
  }

  let saved;
  function dispose() {
    forget();
    drop();
  }
  function drop() {
    if (!saved) return;
    for (const { el } of saved.items) release(el);
    release(saved.win);
    saved = undefined;
  }

  function run(target, press, signal) {
    const asking = target === "focus";
    const reading = target === null;
    const fail = reading || asking ? null : false;
    const previousSnapshot = saved;
    const deadline = performance.now() + (reading ? 160 : 240);
    const owned = [],
      keys = new Map();
    function check() {
      if (signal?.aborted || performance.now() >= deadline)
        throw Error("AX cancelled");
    }
    function own(ref) {
      if (!ref) throw Error("Missing AX result");
      owned.push(ref);
      return ref;
    }
    function key(name) {
      if (!keys.has(name)) keys.set(name, own(makeString(null, name, utf8)));
      return keys.get(name);
    }
    function copy(fn, el, ...args) {
      check();
      const out = [null];
      if (fn(el, ...args, out)) return null;
      return own(out[0]);
    }
    function read(el, ...names) {
      const id = names.join();
      if (!keys.has(id))
        keys.set(id, own(makeArray(null, names.map(key), names.length, null)));
      const values = copy(multiple, el, keys.get(id), 0);
      if (
        !values ||
        type(values) !== arrayType ||
        count(values) !== names.length
      )
        return [];
      return names.map((_, i) => at(values, i));
    }

    try {
      check();
      if (!trusted()) return fail;
      const desktop = own(system());
      function focus() {
        const app = copy(attribute, desktop, key("AXFocusedApplication"));
        const owner = pid(app);
        // Setting a timeout on the system-wide object changes the entire
        // process. Limit individual application/element calls instead.
        if (owner <= 0 || owner === process.pid || timeout(app, 0.04))
          return null;
        const [front, hidden, win] = read(
          app,
          "AXFrontmost",
          "AXHidden",
          "AXFocusedWindow",
        );
        if (
          flag(front) !== true ||
          flag(hidden) !== false ||
          pid(win) !== owner ||
          timeout(win, 0.04)
        )
          return null;
        const [role, minimized, pos, size] = read(
          win,
          "AXRole",
          "AXMinimized",
          "AXPosition",
          "AXSize",
        );
        const rect = bounds(pos, size);
        if (!rect || string(role) !== "AXWindow" || flag(minimized))
          return null;
        return { app, win, owner, rect };
      }
      const active = focus();
      if (!active) return fail;
      const { app, win, owner, rect } = active;
      const current = saved && saved.owner === owner && equal(saved.win, win);
      function stillFocused() {
        const latest = focus();
        return (
          latest?.owner === owner &&
          equal(latest.win, win) &&
          Object.keys(rect).every((key) => rect[key] === latest.rect[key])
        );
      }
      if (asking) {
        let el = copy(attribute, app, key("AXFocusedUIElement")),
          box = null;
        // A window or an app that names itself says nothing about the control.
        // Web pages can live in another process of the same app.
        const from = pid(el);
        if (
          from > 0 &&
          from !== process.pid &&
          !equal(el, win) &&
          !equal(el, app)
        ) {
          timeout(el, 0.04);
          box = bounds(...read(el, "AXPosition", "AXSize"));
        }
        if (!box) el = null;
        if (!stillFocused()) return null;
        return {
          window: remember(kept.win, win),
          frame: { ...rect },
          field: box && { id: remember(kept.el, el), ...box },
        };
      }
      function hitControl(el, x, y) {
        // Some AX providers hit the caption/icon inside a control. Do not
        // follow an interactive child, a different process or an overlay.
        const top = copy(hit, desktop, x, y);
        if (!top) return false;
        if (equal(el, top)) return true;
        if (pid(top) !== owner || timeout(top, 0.04)) return false;
        const [kind, parent] = read(top, "AXRole", "AXParent");
        return (
          ["AXStaticText", "AXImage"].includes(string(kind)) &&
          pid(parent) === owner &&
          equal(el, parent)
        );
      }

      function inspect(el, enqueue) {
        if (pid(el) !== owner || timeout(el, 0.04)) return null;
        const [kind, sub, hidden, enabled] = read(
          el,
          "AXRole",
          "AXSubrole",
          "AXHidden",
          "AXEnabled",
        );
        const role = string(kind),
          subrole = string(sub);
        if (
          flag(hidden) ||
          flag(enabled) === false ||
          subrole === "AXSecureTextField"
        )
          return null;
        if (containers.has(role)) {
          enqueue?.(el);
          return null;
        }
        if (!roles.has(role) || flag(enabled) !== true) return null;
        // Only request labels on known controls. Never visit a field's children.
        const [parent, pos, size, title, description] = read(
          el,
          "AXWindow",
          "AXPosition",
          "AXSize",
          "AXTitle",
          "AXDescription",
        );
        if (pid(parent) !== owner || !equal(win, parent)) return null;
        const box = bounds(pos, size);
        if (!box) return null;
        if (
          box.x < rect.x ||
          box.x + box.width > rect.x + rect.width ||
          box.y < rect.y ||
          box.y + box.height > rect.y + rect.height
        )
          return null;
        const name = cleanName(
          string(title) || string(description) || windowButtons.get(subrole),
        );
        if (!name) return null;
        // System-wide AX hit testing respects z order, including other apps.
        if (!hitControl(el, box.x + box.width / 2, box.y + box.height / 2))
          return null;
        const canonical =
          subrole === "AXSwitch"
            ? "switch"
            : subrole === "AXTabButton"
              ? "tab"
              : roles.get(role);
        return { role: canonical, name, ...box };
      }

      if (!reading) {
        if (!current || saved.used || target?.window !== saved.id) return false;
        const item = saved.items.find(({ control }) =>
          same(control, target.control),
        );
        if (!item || (press && item.control.role !== "button")) return false;
        const { el, control } = item;
        const action = key("AXPress");
        if (control.role === "button") {
          const list = copy(actions, el);
          if (!list || type(list) !== arrayType || count(list) > 64)
            return false;
          let supported = false;
          for (let i = 0; i < count(list); i++)
            if (equal(at(list, i), action)) supported = true;
          if (!supported) return false;
        }
        const live = inspect(el);
        if (
          !live ||
          !same({ id: control.id, ...live }, control) ||
          !stillFocused()
        )
          return false;
        // Preserve identity across a fresh snapshot, but never replay an
        // activation, including when the application fails to acknowledge it.
        if (press) saved.used = true;
        check();
        return !press || perform(el, action) === 0;
      }

      const queue = [],
        items = [];
      function enqueue(el) {
        const room = 256 - queue.length;
        if (!room) return;
        const list =
          copy(children, el, key("AXVisibleChildren"), 0, room) ||
          copy(children, el, key("AXChildren"), 0, room);
        if (!list || type(list) !== arrayType) return;
        for (let i = 0; i < Math.min(room, count(list)); i++)
          queue.push(at(list, i));
      }
      enqueue(win);
      for (const el of queue) {
        if (items.length >= 64 || performance.now() > deadline - 30) break;
        const data = inspect(el, enqueue);
        if (!data || items.some((item) => equal(item.el, el))) continue;
        const previous =
          current && saved.items.find((item) => equal(item.el, el));
        items.push({
          el,
          control: { id: previous?.control.id ?? randomUUID(), ...data },
        });
      }
      if (!stillFocused()) return null;
      check();
      const id = current ? saved.id : randomUUID();
      drop();
      saved = { owner, id, win: retain(win), items };
      for (const item of items) retain(item.el);
      return {
        window: id,
        controls: items.map(({ control }) => ({ ...control })),
      };
    } catch {
      return fail;
    } finally {
      if (reading && saved === previousSnapshot) drop();
      while (owned.length) release(owned.pop());
    }
  }
  return {
    snapshot: ({ signal } = {}) => run(null, false, signal),
    matches: (target) => run(target ?? {}, false, target?.signal),
    press: (target) => run(target ?? {}, true, target?.signal),
    focus: ({ signal } = {}) => run("focus", false, signal),
    dispose,
  };
}

module.exports = { createAdapter };
if (process.platform === "darwin") {
  const lib = require("koffi").load(
    "/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices",
  );
  const adapter = createAdapter(lib);
  process.once("exit", adapter.dispose);
  Object.assign(module.exports, adapter);
}
