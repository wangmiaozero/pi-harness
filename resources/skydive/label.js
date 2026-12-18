const inside = (value, max) => Math.max(8, Math.min(value, max - 8));
function bubble(text) {
  const label = document.createElement("span");
  label.dir = "auto";
  label.textContent = text;
  return label;
}
// The logo's peak points at the exact coordinate. Its label stays off it.
function pointer() {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "14.500 22 108 84");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = '<path d="M18 87 65 29q4-5 7 1l37 57-38-24z"/>';
  return svg;
}
function placeLabel(el, step) {
  const label = bubble(step.text);
  el.replaceChildren(label, pointer());
  const x = (step.x * innerWidth) / 1000;
  const y = (step.y * innerHeight) / 1000;
  const w = label.offsetWidth;
  const h = label.offsetHeight;
  const offset = 38;
  const below = y < h + offset + 8 && y < innerHeight / 2;
  el.classList.toggle("below", below);
  label.style.left = inside(x - w / 2, innerWidth - w) - x + "px";
  label.style.top =
    inside(below ? y + offset : y - offset - h, innerHeight - h) - y + "px";
}
// Under a box or a line, or above it near the bottom of the screen.
function placeCaption(el, text) {
  const label = bubble(text);
  el.append(label);
  // Layout sizes, not what's on screen. The mark is still growing into place.
  const { offsetLeft: x, offsetTop: y, offsetWidth, offsetHeight } = el;
  const w = label.offsetWidth;
  const h = label.offsetHeight;
  const gap = 12;
  const under = y + offsetHeight + gap;
  const top = under + h <= innerHeight - 8 ? under : y - gap - h;
  const left = x + (offsetWidth - w) / 2;
  label.style.left = inside(left, innerWidth - w) - x - el.clientLeft + "px";
  label.style.top = inside(top, innerHeight - h) - y - el.clientTop + "px";
}
