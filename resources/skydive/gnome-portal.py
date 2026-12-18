"""GNOME Wayland screen and input through xdg-desktop-portal.

Opensky starts this helper and talks to it over stdin and stdout. Each line is
one JSON message. A reply with "bytes" is followed by that many raw bytes.
GNOME asks the person before a session starts and shows an indicator while it is
open. Nothing here needs root, a uinput device or a shell extension.
"""

import ctypes
import json
import os
import sys
import time

import gi

gi.require_version("Gst", "1.0")
gi.require_version("GstVideo", "1.0")
from gi.repository import Gio, GLib, Gst, GstVideo  # noqa: E402

PORTAL = "org.freedesktop.portal.Desktop"
PATH = "/org/freedesktop/portal/desktop"
REMOTE = "org.freedesktop.portal.RemoteDesktop"
CAST = "org.freedesktop.portal.ScreenCast"
IDLE = "org.gnome.Mutter.IdleMonitor"
KEYBOARD, POINTER = 1, 2
MONITOR = 1
CURSOR_METADATA = 4
KEEP_UNTIL_REVOKED = 2
BUTTONS = {"left": 0x110, "right": 0x111}
CONTROL = {"\n": 0xFF0D, "\t": 0xFF09}
SHIFT, INSERT = 0xFFE1, 0xFF63
V = GLib.Variant


class Names(ctypes.Structure):
    _fields_ = [
        (name, ctypes.c_char_p)
        for name in ("rules", "model", "layout", "variant", "options")
    ]


def layout_keys(layout, variant=""):
    """Map each character a layout types, with or without Shift, to its key."""
    xkb = ctypes.CDLL("libxkbcommon.so.0")
    pointer, number = ctypes.c_void_p, ctypes.c_uint32
    for name, result, *args in (
        ("xkb_context_new", pointer, ctypes.c_int),
        ("xkb_context_unref", None, pointer),
        ("xkb_keymap_new_from_names", pointer, pointer, pointer, ctypes.c_int),
        ("xkb_keymap_unref", None, pointer),
        ("xkb_keymap_min_keycode", number, pointer),
        ("xkb_keymap_max_keycode", number, pointer),
        (
            "xkb_keymap_key_get_syms_by_level",
            ctypes.c_int,
            pointer,
            number,
            number,
            number,
            ctypes.POINTER(ctypes.POINTER(number)),
        ),
        ("xkb_keysym_to_utf32", number, number),
    ):
        function = getattr(xkb, name)
        function.restype, function.argtypes = result, args
    context = xkb.xkb_context_new(0)
    names = Names(None, None, layout.encode(), variant.encode(), None)
    keymap = xkb.xkb_keymap_new_from_names(context, ctypes.byref(names), 0)
    found = {}
    if keymap:
        first = xkb.xkb_keymap_min_keycode(keymap)
        last = xkb.xkb_keymap_max_keycode(keymap)
        symbols = ctypes.POINTER(number)()
        for level in (0, 1):
            for code in range(first, last + 1):
                count = xkb.xkb_keymap_key_get_syms_by_level(
                    keymap, code, 0, level, ctypes.byref(symbols)
                )
                if count == 1:
                    character = xkb.xkb_keysym_to_utf32(symbols[0])
                    # Keypad keys type the same characters. Skip them.
                    if character >= 0x20 and not 0xFF80 <= symbols[0] <= 0xFFBD:
                        # Linux keycodes are XKB keycodes minus 8.
                        found.setdefault(chr(character), (symbols[0], code - 8))
        xkb.xkb_keymap_unref(keymap)
    xkb.xkb_context_unref(context)
    return found


class Keyboard:
    """GNOME ignores a key that the active layout doesn't have, without an error."""

    def __init__(self):
        self.settings = Gio.Settings.new("org.gnome.desktop.input-sources")
        self.layouts = {}

    def layout(self, name):
        if name not in self.layouts:
            self.layouts[name] = layout_keys(*name.split("+", 1))
        return self.layouts[name]

    def active(self):
        # The most recently used source comes first. GNOME keeps it up to date.
        sources = self.settings.get_value("mru-sources").unpack()
        available = self.settings.get_value("sources").unpack()
        sources = [s for s in sources if s in available] or available
        kind, name = sources[0] if sources else ("xkb", "us")
        # An input method such as Pinyin turns letters into something else.
        return self.layout(name) if kind == "xkb" else {}

    def text(self, value):
        """Return the keys for this text, or None if it has to be pasted."""
        keys = self.active()
        codes = []
        for char in value:
            if char in CONTROL:
                codes.append(CONTROL[char])
            elif char in keys:
                codes.append(keys[char][0])
            elif ord(char) < 0x20 or ord(char) == 0x7F:
                raise ValueError("Opensky can't type control characters.")
            else:
                return None
        return codes

    def shortcut(self, char):
        """Return a key symbol, or a keycode if the layout has no such letter."""
        keys = self.active()
        if char in keys:
            return keys[char][0], False
        # Apps match Ctrl + C by position when the layout has no Latin letters.
        return self.layout("us")[char][1], True


class Activity:
    """Tell the person's input apart from ours.

    GNOME reports how long ago any input arrived, including input we sent. If
    the newest input is later than our own, the person did it. Pointer movement
    is left to Opensky's distance check, so a bumped mouse doesn't count as a
    key press. The pointer position arrives with the next screen frame, so wait
    for it before deciding.
    """

    MARGIN = 0.03
    WAIT = 0.09
    RECENT = 0.5

    def __init__(self):
        self.sent = self.quiet = self.moved = 0.0
        self.touched = -1.0
        self.pending = None

    def settle(self, now, seconds):
        self.quiet = now + seconds
        self.pending = None
        self.touched = -1.0

    def pointer(self, now):
        self.moved = now

    def update(self, now, idle):
        latest = now - idle
        if latest > self.sent + self.MARGIN and latest > self.quiet:
            if self.pending is None and latest > self.touched + self.MARGIN:
                self.pending = latest
        if self.pending is not None and now - self.pending >= self.WAIT:
            if self.moved < self.pending - self.WAIT:
                self.touched = max(self.pending, latest)
            self.pending = None

    def active(self, now):
        return self.touched > 0 and now - self.touched < self.RECENT


class Desktop:
    def __init__(self, loop, emit):
        self.loop = loop
        self.emit = emit
        self.bus = Gio.bus_get_sync(Gio.BusType.SESSION)
        self.activity = Activity()
        self.keyboard = Keyboard()
        self.session = self.pipeline = self.sample = None
        self.cursor = self.target = None
        self.observed = self.requested = 0
        self.count = 0
        self.waiting = None
        self.stopping = False

    def call(self, interface, method, args, fds=False):
        if fds:
            return self.bus.call_with_unix_fd_list_sync(
                PORTAL, PATH, interface, method, args, None, 0, 5000, None, None
            )
        return self.bus.call_sync(
            PORTAL, PATH, interface, method, args, None, 0, 5000, None
        )

    def request(self, interface, method, signature, args, options, done, fail):
        """Send a portal request. The reply arrives later as a signal."""
        self.count += 1
        token = "opensky%d_%d" % (os.getpid(), self.count)
        sender = self.bus.get_unique_name()[1:].replace(".", "_")
        path = "%s/request/%s/%s" % (PATH, sender, token)

        def response(_bus, _sender, _path, _interface, _signal, params):
            self.bus.signal_unsubscribe(subscription)
            self.waiting = None
            code, results = params.unpack()
            # GNOME replaces the token each time, so keep it even when stopping.
            if results.get("restore_token"):
                self.emit({"event": "token", "token": results["restore_token"]})
            if self.stopping:
                self.session = results.get("session_handle", self.session)
                self.finish()
            elif code == 0:
                try:
                    done(results)
                except Exception as error:
                    fail(describe(error))
            elif code == 1:
                fail("Screen sharing was declined. Try again and choose Share.")
            else:
                fail("GNOME closed the sharing request. Try again.")

        subscription = self.bus.signal_subscribe(
            PORTAL,
            "org.freedesktop.portal.Request",
            "Response",
            path,
            None,
            0,
            response,
        )
        options = dict(options, handle_token=V("s", token))
        try:
            self.call(interface, method, V(signature, (*args, options)))
            self.waiting = path
        except GLib.Error:
            self.bus.signal_unsubscribe(subscription)
            raise

    def stop(self):
        """Close the session before exiting.

        Exiting while GNOME is still setting a session up can leave it open and
        use up the saved permission, so give it a moment to reply. No reply means
        GNOME is asking the person. Withdraw the question.
        """
        if self.stopping:
            return
        self.stopping = True
        if self.waiting:
            GLib.timeout_add(500, self.finish)
        else:
            self.finish()

    def finish(self):
        for path, kind in ((self.waiting, "Request"), (self.session, "Session")):
            if path:
                try:
                    self.bus.call_sync(
                        PORTAL,
                        path,
                        "org.freedesktop.portal." + kind,
                        "Close",
                        None,
                        None,
                        0,
                        1000,
                        None,
                    )
                except GLib.Error:
                    pass  # It already ended.
        self.waiting = self.session = None
        self.loop.quit()
        return False

    def start(self, restore, done, fail):
        def created(results):
            self.session = results["session_handle"]
            self.bus.signal_subscribe(
                PORTAL,
                "org.freedesktop.portal.Session",
                "Closed",
                self.session,
                None,
                0,
                lambda *_: self.closed(),
            )
            options = {
                "types": V("u", KEYBOARD | POINTER),
                "persist_mode": V("u", KEEP_UNTIL_REVOKED),
            }
            if restore:
                options["restore_token"] = V("s", restore)
            self.request(
                REMOTE,
                "SelectDevices",
                "(oa{sv})",
                (self.session,),
                options,
                devices,
                fail,
            )

        def devices(_results):
            self.request(
                CAST,
                "SelectSources",
                "(oa{sv})",
                (self.session,),
                {
                    "types": V("u", MONITOR),
                    "multiple": V("b", False),
                    "cursor_mode": V("u", CURSOR_METADATA),
                },
                sources,
                fail,
            )

        def sources(_results):
            self.request(
                REMOTE, "Start", "(osa{sv})", (self.session, ""), {}, started, fail
            )

        def started(results):
            if results.get("devices", 0) & 3 != 3 or not results.get("streams"):
                raise RuntimeError(
                    "Turn on “Allow Remote Interaction” and choose a display "
                    "when GNOME asks."
                )
            self.node, properties = results["streams"][0]
            self.positioned = "position" in properties
            self.origin = properties.get("position", (0, 0))
            self.size = properties["size"]
            self.play()
            self.first_frame(
                time.monotonic() + 5,
                lambda: done({"monitor": self.monitor()}),
                fail,
            )
            GLib.timeout_add(40, self.poll)

        self.request(
            REMOTE,
            "CreateSession",
            "(a{sv})",
            (),
            {"session_handle_token": V("s", "opensky%d" % os.getpid())},
            created,
            fail,
        )

    def monitor(self):
        return {
            "positioned": self.positioned,
            "x": self.origin[0],
            "y": self.origin[1],
            "width": self.size[0],
            "height": self.size[1],
        }

    def play(self):
        reply, fds = self.call(
            CAST, "OpenPipeWireRemote", V("(oa{sv})", (self.session, {})), fds=True
        )
        fd = fds.get(reply.unpack()[0])
        self.pipeline = Gst.parse_launch(
            "pipewiresrc fd=%d path=%d always-copy=true ! "
            "video/x-raw,format=(string){BGRx,BGRA},max-framerate=30/1 ! "
            "appsink name=screen max-buffers=1 drop=true sync=false "
            "emit-signals=true" % (fd, self.node)
        )
        sink = self.pipeline.get_by_name("screen")
        sink.connect("new-sample", self.received)
        bus = self.pipeline.get_bus()
        bus.add_signal_watch()
        bus.connect("message::error", lambda *_: self.closed())
        self.pipeline.set_state(Gst.State.PLAYING)

    def received(self, sink):
        sample = sink.emit("pull-sample")
        GLib.idle_add(self.update, sample, time.monotonic())
        return Gst.FlowReturn.OK

    def update(self, sample, received):
        data = sample.get_buffer()
        # Cursor-only updates must not replace the last screen image.
        if data.get_size():
            self.sample = sample
        meta = GstVideo.buffer_get_video_region_of_interest_meta_id(data, 0)
        if meta:
            self.observed = received
            caps = sample.get_caps().get_structure(0)
            # Frames use physical pixels. Input uses logical coordinates.
            point = (
                self.origin[0] + meta.x * self.size[0] / caps.get_value("width"),
                self.origin[1] + meta.y * self.size[1] / caps.get_value("height"),
            )
            if point != self.cursor:
                ours = self.target and all(
                    abs(a - b) <= 2 for a, b in zip(point, self.target)
                )
                if not ours:
                    self.activity.pointer(time.monotonic())
                self.cursor = point
        return False

    def first_frame(self, deadline, done, fail):
        def ready():
            if self.stopping:
                return False
            if self.sample:
                done()
            elif time.monotonic() > deadline:
                fail("GNOME didn't send a screen image. Try again.")
            else:
                return True
            return False

        GLib.timeout_add(15, ready)

    def idle(self):
        reply = self.bus.call_sync(
            IDLE,
            "/org/gnome/Mutter/IdleMonitor/Core",
            IDLE,
            "GetIdletime",
            None,
            None,
            0,
            1000,
            None,
        )
        return reply.unpack()[0] / 1000

    def poll(self):
        idle = self.idle()
        self.activity.update(time.monotonic(), idle)
        return True

    def closed(self):
        if not self.stopping:
            self.emit({"event": "closed"})
            self.session = None
            self.stop()

    def notify(self, method, signature, *args):
        self.call(REMOTE, method, V(signature, (self.session, {}, *args)))
        self.activity.sent = time.monotonic()

    # Commands

    def frame(self, _message):
        caps = self.sample.get_caps().get_structure(0)
        width, height = caps.get_value("width"), caps.get_value("height")
        data = self.sample.get_buffer()
        payload = data.extract_dup(0, data.get_size())
        if len(payload) < width * height * 4 or len(payload) % height:
            raise RuntimeError("Invalid GNOME screen frame.")
        stride = len(payload) // height
        if stride != width * 4:
            payload = b"".join(
                payload[y * stride : y * stride + width * 4] for y in range(height)
            )
        return {"width": width, "height": height, "format": "BGRA"}, payload

    def pointer(self, _message):
        now = time.monotonic()
        point = self.cursor or self.origin
        return {
            "x": round(point[0]),
            "y": round(point[1]),
            "active": self.activity.active(now),
        }

    def settle(self, message):
        # After a review, only discard input up to the approval itself.
        self.activity.settle(time.monotonic(), 0 if message.get("reviewed") else 0.3)

    def move(self, message):
        x, y = message["x"], message["y"]
        self.target = (x, y)
        self.notify(
            "NotifyPointerMotionAbsolute",
            "(oa{sv}udd)",
            self.node,
            float(x - self.origin[0]),
            float(y - self.origin[1]),
        )
        self.requested = time.monotonic()

    def confirmed(self, target):
        return (
            not self.stopping
            and self.cursor is not None
            and self.observed > self.requested
            and tuple(round(value) for value in self.cursor) == target
        )

    def after_move(self, message, done, fail):
        self.move(message)
        target = self.target
        deadline = self.requested + 0.35

        def check():
            if self.stopping:
                return False
            if self.confirmed(target):
                done()
                return False
            if time.monotonic() >= deadline:
                fail("Paused. GNOME could not confirm the pointer position.")
                return False
            return True

        # Keep the GLib loop free for Stop and incoming cursor metadata.
        GLib.timeout_add(8, check)

    def click(self, message):
        if not self.confirmed((message["x"], message["y"])):
            raise RuntimeError("Paused. The pointer moved off target.")
        button = BUTTONS[message["button"]]
        for _ in range(message["count"]):
            for state in (1, 0):
                self.notify("NotifyPointerButton", "(oa{sv}iu)", button, state)

    def scroll(self, message):
        self.notify(
            "NotifyPointerAxisDiscrete", "(oa{sv}ui)", 0, int(message["steps"])
        )

    def key(self, code, state, position=False):
        self.notify(
            "NotifyKeyboardKeycode" if position else "NotifyKeyboardKeysym",
            "(oa{sv}iu)",
            code,
            state,
        )

    def press(self, message):
        self.chord(
            [
                self.keyboard.shortcut(key) if isinstance(key, str) else (key, False)
                for key in message["keys"]
            ]
        )

    def chord(self, keys):
        held = []
        try:
            for code, position in keys:
                self.key(code, 1, position)
                held.insert(0, (code, position))
        finally:
            for code, position in held:
                self.key(code, 0, position)

    def typable(self, message):
        return {"typable": self.keyboard.text(message["text"]) is not None}

    def type(self, message):
        codes = self.keyboard.text(message["text"])
        if codes is None:
            raise ValueError("The active keyboard layout can't type this text.")
        for code in codes:
            self.key(code, 1)
            self.key(code, 0)

    def paste(self, _message):
        # Terminals don't paste with Ctrl + V. This works in both.
        self.chord([(SHIFT, False), (INSERT, False)])


COMMANDS = (
    "frame",
    "pointer",
    "settle",
    "move",
    "click",
    "scroll",
    "press",
    "typable",
    "type",
    "paste",
)


def describe(error):
    if isinstance(error, GLib.Error):
        Gio.DBusError.strip_remote_error(error)
        return error.message
    return str(error)


def main():
    Gst.init(None)
    loop = GLib.MainLoop()
    out = sys.stdout.buffer

    def emit(message, payload=b""):
        if payload:
            message["bytes"] = len(payload)
        out.write(json.dumps(message).encode() + b"\n")
        out.write(payload)
        out.flush()

    desktop = Desktop(loop, emit)

    def handle(message):
        number, name = message["id"], message["op"]
        if desktop.stopping:
            return

        def fail(text):
            emit({"id": number, "error": text})

        try:
            if name == "start":
                desktop.start(
                    message.get("token"),
                    lambda result: emit({"id": number, **result}),
                    fail,
                )
                return
            if name not in COMMANDS or not desktop.sample:
                raise RuntimeError("Screen sharing has not started.")
            if name == "move":
                desktop.after_move(message, lambda: emit({"id": number}), fail)
                return
            result = getattr(desktop, name)(message)
            payload = b""
            if isinstance(result, tuple):
                result, payload = result
            emit({"id": number, **(result or {})}, payload)
        except Exception as error:
            fail(describe(error))

    pending = bytearray()

    def read(fd, _condition):
        data = os.read(fd, 65536)
        if not data:
            desktop.stop()
            return False
        pending.extend(data)
        while b"\n" in pending:
            line, _, rest = bytes(pending).partition(b"\n")
            pending[:] = rest
            handle(json.loads(line))
        return True

    GLib.io_add_watch(
        0, GLib.PRIORITY_DEFAULT, GLib.IOCondition.IN | GLib.IOCondition.HUP, read
    )
    # Until this arrives, nothing has contacted GNOME and it's safe to kill us.
    emit({"event": "ready"})
    loop.run()
    if desktop.pipeline:
        desktop.pipeline.set_state(Gst.State.NULL)


if __name__ == "__main__":
    main()
