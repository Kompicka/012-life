// 012 Life — router + rendering. Vanilla ES modules, no framework.
import { openLightbox } from "./lightbox.js";
import { initUpload } from "./upload.js";

const view = document.getElementById("view");
const peopleNav = document.getElementById("people");

let DB = { parties: [], people: [] };

const esc = (s) => String(s ?? "").replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const plural = (n, one, few, many) => n === 1 ? one : (n >= 2 && n <= 4 ? few : many);
const photosWord = (n) => `${n} ${plural(n, "fotka", "fotky", "fotek")}`;

async function boot() {
  try {
    const res = await fetch("data/manifest.json", { cache: "no-cache" });
    DB = await res.json();
  } catch (e) {
    view.innerHTML = `<p class="empty-note">Nepodařilo se načíst data kroniky. Zkus obnovit stránku.</p>`;
    return;
  }
  const years = DB.parties.map(p => p.year).filter(Boolean);
  if (years.length) {
    document.getElementById("year-range").textContent =
      `${Math.min(...years)}–${Math.max(...years)}`;
  }
  renderPeopleNav();
  initUpload(DB);
  window.addEventListener("hashchange", route);
  route();
}

function currentPerson() {
  const m = location.hash.match(/^#\/osoba\/([^/]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

function renderPeopleNav() {
  if (!DB.people.length) { peopleNav.innerHTML = ""; return; }
  const cur = currentPerson();
  const chips = [
    `<button class="person-chip ${cur ? "" : "active"}" data-go="#/">
       <span class="chip-all">✳</span><span>Všichni</span></button>`,
    ...DB.people.map(p => `
      <button class="person-chip ${cur === p.slug ? "active" : ""}"
              data-go="#/osoba/${encodeURIComponent(p.slug)}">
        <img src="${esc(p.chip)}" alt="${esc(p.name)}" loading="lazy">
        <span>${esc(p.name)}</span><small>${p.count}×</small>
      </button>`),
  ];
  peopleNav.innerHTML = chips.join("");
  peopleNav.querySelectorAll("[data-go]").forEach(b =>
    b.addEventListener("click", () => { location.hash = b.dataset.go; }));
}

function route() {
  const h = location.hash || "#/";
  renderPeopleNav();
  let m;
  if ((m = h.match(/^#\/party\/([^/]+)/))) renderParty(decodeURIComponent(m[1]));
  else if ((m = h.match(/^#\/osoba\/([^/]+)/))) renderPerson(decodeURIComponent(m[1]));
  else renderTimeline();
  window.scrollTo({ top: h === "#/" ? 0 : Math.min(window.scrollY, 260) });
}

/* ---------- timeline ---------- */
function renderTimeline() {
  if (!DB.parties.length) {
    view.innerHTML = `<p class="empty-note">Zatím tu nejsou žádné párty.</p>`;
    return;
  }
  const byYear = new Map();
  for (const p of DB.parties) {
    const y = p.year ?? "neznámý rok";
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y).push(p);
  }
  view.innerHTML = [...byYear.entries()].map(([year, parties]) => `
    <section class="year-block">
      <div class="year-head"><h2>${esc(year)}</h2></div>
      <div class="party-cards">
        ${parties.map(p => `
          <a class="party-card" href="#/party/${encodeURIComponent(p.id)}">
            <img src="${esc(p.cover)}" alt="${esc(p.title)}" loading="lazy">
            <span class="pc-shade"></span>
            <span class="pc-count">${photosWord(p.count)}</span>
            <span class="pc-meta">
              <span class="pc-date">${esc(p.dateCz)}</span>
              <h3>${esc(p.title)}</h3>
            </span>
          </a>`).join("")}
      </div>
    </section>`).join("");
}

/* ---------- party gallery ---------- */
function photoCaption(party, photo) {
  const names = (photo.faces || []).map(f => f.n).filter(Boolean);
  return { title: party.title, date: party.dateCz,
           names: [...new Set(names)], orig: photo.o };
}

function gridHTML(party, photos, keyPrefix) {
  return `<div class="grid">${photos.map((ph, i) => `
    <a href="${esc(ph.w)}" style="--ar:${ph.ar}" data-lb="${keyPrefix}:${i}">
      <img src="${esc(ph.t)}" alt="" loading="lazy">
    </a>`).join("")}</div>`;
}

function bindGrid(container, sets) {
  container.querySelectorAll("[data-lb]").forEach(a => {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      const [key, idx] = a.dataset.lb.split(":");
      const s = sets[key];
      openLightbox(s.items, Number(idx));
    });
  });
}

function renderParty(pid) {
  const party = DB.parties.find(p => p.id === pid);
  if (!party) { renderTimeline(); return; }
  view.innerHTML = `
    <p class="crumbs"><a href="#/">← Všechny párty</a></p>
    <div class="gallery-head">
      <h2>${esc(party.title)}</h2>
      <p>${esc(party.dateCz)} · ${photosWord(party.count)}</p>
    </div>
    ${gridHTML(party, party.photos, "g")}`;
  bindGrid(view, { g: { items: party.photos.map(ph => ({ src: ph.w, ...photoCaption(party, ph) })) } });
}

/* ---------- person page ---------- */
function renderPerson(slug) {
  const person = DB.people.find(p => p.slug === slug);
  if (!person) { renderTimeline(); return; }
  const sections = [];
  const sets = {};
  for (const party of DB.parties) {
    const photos = party.photos.filter(ph =>
      (ph.faces || []).some(f => f.n === person.name));
    if (!photos.length) continue;
    const key = `p${sections.length}`;
    sets[key] = { items: photos.map(ph => ({ src: ph.w, ...photoCaption(party, ph) })) };
    sections.push(`
      <h3 class="section-sub"><a href="#/party/${encodeURIComponent(party.id)}">${esc(party.title)}</a>
        <small>${esc(party.dateCz)} · ${photosWord(photos.length)}</small></h3>
      ${gridHTML(party, photos, key)}`);
  }
  view.innerHTML = `
    <p class="crumbs"><a href="#/">← Všechny párty</a></p>
    <div class="person-hero">
      <img src="${esc(person.chip)}" alt="${esc(person.name)}">
      <div>
        <h2>${esc(person.name)}</h2>
        <p>${photosWord(person.count)} · ${person.parties.length} ${plural(person.parties.length, "párty", "párty", "párty")}</p>
      </div>
    </div>
    ${sections.join("") || `<p class="empty-note">Žádné fotky.</p>`}`;
  bindGrid(view, sets);
}

boot();
