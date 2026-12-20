const phrases = require("./phrases.json");

// The picker and the prompt use the same closed list. Never interpolate a raw
// setting as an instruction, or send an arbitrary locale to whisper-server.
const whisperCodes = new Set(
  `af am ar as az ba be bg bn bo br bs ca cs cy da de el en es et eu fa fi fr gl
   gu ha haw he hi hr ht hu hy id is it ja jw ka kk km kn ko la lb ln lo lt lv
   mg mi mk ml mn mr ms mt my ne nl nn no oc pa pl ps pt ro ru sa sd si sk sl
   sn so sq sr su sv sw ta te tg th tk tl tr tt uk ur uz vi yi yo zh fo`.split(
    /\s+/,
  ),
);

// These languages can be used with capable text and native audio models even
// when the bundled Whisper vocabulary has no corresponding language token.
const otherCodes = `ab ace ak ast awa az-Arab bal ban bem bho bm brx ckb co cv
 doi dyo dv dz ee eo ff fil fon fy ga gd gom gsw hil hmn ig ilo jv kab kam kg
 ki kok kr ks ku ky lg lu lua luo mai mni mos nd nds new nso ny om or os pcm
 raj rn rw sat sc scn se sg ss st syr ti tn ts ug ve wal wo xh yue za zgh zu
 zh-Hans zh-Hant pt-BR pt-PT sr-Latn pa-Arab nb`.split(/\s+/);

const writingSystems = {
  "zh-Hans": "Simplified Chinese",
  "zh-Hant": "Traditional Chinese",
  "sr-Latn": "Serbian (Latin)",
  "pa-Arab": "Punjabi (Shahmukhi)",
  "az-Arab": "Azerbaijani (Arabic script)",
};
const aliases = { fil: "tl", jv: "jw", nb: "no" };
const supported = new Set([...whisperCodes, ...otherCodes]);
for (const code of ["tl", "jw", "no"]) supported.delete(code);
const english = new Intl.DisplayNames("en", {
  type: "language",
  fallback: "none",
});
const name = (code) => writingSystems[code] || english.of(code) || code;
function languageCode(value) {
  return supported.has(value) ? value : "auto";
}
function whisperLanguage(value) {
  const id = languageCode(value);
  if (id === "auto") return "auto";
  const base = id.split("-")[0];
  const token = aliases[base] || base;
  return whisperCodes.has(token) ? token : null;
}
function languageInstructions(value) {
  const id = languageCode(value);
  const rule =
    id === "auto"
      ? "Reply in the language of the latest spoken or typed request, regardless of the screen language."
      : "Expect spoken and typed requests in " +
        name(id) +
        " and reply in " +
        name(id) +
        ".";
  return (
    rule +
    " Honor explicit language requests. Preserve literal text, names and UI labels. Keep tool names, parameters, app IDs and shortcut keys unchanged."
  );
}
// Resolve UI wording only for scripts in the bundled phrasebook.
function phraseId(id) {
  if (Object.hasOwn(phrases, id)) return id;
  if (id === "zh-Hans") return "zh";
  if (id === "pt-PT") return "pt";
}
// Whisper uses zh for both scripts. Share only the exact shortcuts and
// keep the selected script for examples, status text and model replies.
function shortcutLanguage(id) {
  return id === "zh-Hant" ? "zh" : phraseId(id);
}
function normalize(text) {
  return text
    .normalize("NFC")
    .toLowerCase()
    .replaceAll("’", "'")
    .replace(/[\u064B-\u0652\u0640]/gu, "")
    .replace(/\s+/gu, " ")
    .trimEnd()
    .replace(/[。.!！?？؟۔।።]+$/u, "")
    .trim();
}
// Never fuzzy-match a transcript or treat a fragment of a request as an action.
// Keep the phrasebook limited to scroll and opening two known applications.
const shortcuts = new Map();
for (const [code, row] of Object.entries(phrases)) {
  for (const command of ["up", "down", "calculator", "browser"]) {
    for (const text of [row[command]].flat()) {
      const key = normalize(text);
      const prior = shortcuts.get(key);
      if (prior && prior.command !== command)
        throw Error("Conflicting shortcut: " + text);
      if (!prior) shortcuts.set(key, { command, languages: new Set() });
      shortcuts.get(key).languages.add(shortcutLanguage(code));
    }
  }
}
function quickCommand(text, language) {
  const hit = shortcuts.get(normalize(text));
  if (!hit) return;
  const id = languageCode(language);
  if (
    id !== "auto" &&
    !hit.languages.has(shortcutLanguage(id)) &&
    !hit.languages.has("en")
  )
    return;
  if (hit.command === "up" || hit.command === "down")
    return { action: "scroll", dy: hit.command === "up" ? -600 : 600 };
  return { action: "open", text: hit.command };
}
let catalog;
function languageCatalog() {
  catalog ??= [...supported]
    .map((id) => {
      const label = name(id);
      const native = new Intl.DisplayNames(id, {
        type: "language",
        fallback: "none",
      }).of(id);
      const row = phrases[phraseId(id)];
      const examples =
        row &&
        [row.down, row.up, row.calculator, row.browser].map((s) =>
          Array.isArray(s) ? s[0] : s,
        );
      const status = row && {
        listening: row.listening,
        working: row.working,
        done: row.done,
      };
      return {
        id,
        label,
        native,
        whisper: !!whisperLanguage(id),
        examples,
        status,
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label, "en"));
  return catalog;
}
module.exports = {
  languageCatalog,
  languageInstructions,
  languageCode,
  whisperLanguage,
  quickCommand,
};
