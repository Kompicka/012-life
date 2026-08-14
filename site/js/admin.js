// Admin face-labeling page. Loads data/faces.json (built by CI), lets the
// owner name clusters, and saves people/labels.json through the Worker.
const wrap = document.getElementById("clusters");
const note = document.getElementById("adm-note");

const esc = (s) => String(s ?? "").replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let clusters = [];

async function boot() {
  try {
    const res = await fetch("data/faces.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(res.status);
    clusters = (await res.json()).clusters || [];
  } catch {
    wrap.innerHTML = `<p class="note">data/faces.json zatím neexistuje — počkej,
      až doběhne první build s rozpoznáváním obličejů (GitHub Actions).</p>`;
    return;
  }
  const names = [...new Set(clusters.map(c => c.name).filter(Boolean))];
  wrap.innerHTML = `
    <datalist id="known-names">${names.map(n => `<option value="${esc(n)}">`).join("")}</datalist>
    ${clusters.map((c, i) => `
      <div class="cluster" data-i="${i}">
        <div class="cluster-head">
          <input list="known-names" placeholder="Jméno…" value="${esc(c.name || "")}">
          <span class="tag">${c.faces.length} obličejů · skupina #${c.id}</span>
        </div>
        <div class="cluster-faces">
          ${c.faces.map((f, j) => `
            <img src="${esc(f.crop)}" title="${esc(f.party)} / ${esc(f.photo)}"
                 data-i="${i}" data-j="${j}" loading="lazy">`).join("")}
        </div>
      </div>`).join("")}`;
  wrap.querySelectorAll(".cluster-faces img").forEach(img =>
    img.addEventListener("click", () => img.classList.toggle("skip")));
}

function collectLabels() {
  const labels = {};
  wrap.querySelectorAll(".cluster").forEach(div => {
    const name = div.querySelector("input").value.trim();
    if (!name) return;
    div.querySelectorAll(".cluster-faces img").forEach(img => {
      if (img.classList.contains("skip")) return;
      labels[clusters[img.dataset.i].faces[img.dataset.j].fid] = name;
    });
  });
  return labels;
}

document.getElementById("adm-download").addEventListener("click", () => {
  const blob = new Blob(
    [JSON.stringify({ labels: collectLabels() }, null, 2)],
    { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "labels.json";
  a.click();
});

document.getElementById("adm-save").addEventListener("click", async () => {
  const labels = collectLabels();
  const n = Object.keys(labels).length;
  if (!n) { note.textContent = "Žádná jména k uložení."; return; }
  if (!window.CONFIG?.WORKER_URL) {
    note.textContent = "Worker není nastaven — použij „Stáhnout labels.json“ a soubor commitni do people/labels.json.";
    return;
  }
  const pwd = document.getElementById("adm-pwd").value;
  if (!pwd) { note.textContent = "Vyplň admin heslo."; return; }
  note.textContent = "Ukládám…";
  try {
    const res = await fetch(`${window.CONFIG.WORKER_URL}/labels`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: pwd, labels }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.status);
    note.textContent = `Uloženo ${n} obličejů. Kronika se přestaví za pár minut.`;
  } catch (e) {
    note.textContent = `Chyba: ${e.message}`;
  }
});

boot();
