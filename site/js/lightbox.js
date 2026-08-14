// Fullscreen lightbox with keyboard + swipe navigation.
const lb = document.getElementById("lightbox");
const img = document.getElementById("lb-img");
const cap = document.getElementById("lb-cap");

let items = [];
let idx = 0;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function show(i) {
  idx = (i + items.length) % items.length;
  const it = items[idx];
  img.src = it.src;
  const names = it.names?.length ? ` — <b>${it.names.map(esc).join(", ")}</b>` : "";
  cap.innerHTML =
    `<b>${esc(it.title)}</b> · ${esc(it.date)} · ${idx + 1}/${items.length}${names}` +
    (it.orig ? `<a href="${esc(it.orig)}" download>Stáhnout originál</a>` : "");
  // preload neighbours
  for (const j of [idx + 1, idx - 1]) {
    const n = items[(j + items.length) % items.length];
    if (n) new Image().src = n.src;
  }
}

export function openLightbox(list, i) {
  items = list;
  lb.hidden = false;
  document.body.style.overflow = "hidden";
  window.dispatchEvent(new Event("bg:pause"));
  show(i);
}

function close() {
  lb.hidden = true;
  img.src = "";
  document.body.style.overflow = "";
  window.dispatchEvent(new Event("bg:resume"));
}

lb.querySelector(".lb-close").addEventListener("click", close);
lb.querySelector(".lb-prev").addEventListener("click", () => show(idx - 1));
lb.querySelector(".lb-next").addEventListener("click", () => show(idx + 1));
lb.addEventListener("click", (e) => { if (e.target === lb) close(); });

document.addEventListener("keydown", (e) => {
  if (lb.hidden) return;
  if (e.key === "Escape") close();
  else if (e.key === "ArrowLeft") show(idx - 1);
  else if (e.key === "ArrowRight") show(idx + 1);
});

let touchX = null;
lb.addEventListener("touchstart", (e) => { touchX = e.touches[0].clientX; }, { passive: true });
lb.addEventListener("touchend", (e) => {
  if (touchX === null) return;
  const dx = e.changedTouches[0].clientX - touchX;
  if (Math.abs(dx) > 50) show(idx + (dx < 0 ? 1 : -1));
  touchX = null;
}, { passive: true });
