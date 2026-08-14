// Upload modal — sends photos to the Cloudflare Worker, which commits them
// to the GitHub repo. The site then rebuilds automatically.
const modal = document.getElementById("upload-modal");
const body = document.getElementById("upload-body");

const esc = (s) => String(s ?? "").replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let DB = { parties: [] };
let files = [];

export function initUpload(db) {
  DB = db;
  const open = (e) => { e.preventDefault(); openModal(); };
  document.getElementById("upload-fab").addEventListener("click", open);
  document.getElementById("upload-open2").addEventListener("click", open);
  modal.addEventListener("click", (e) => {
    if (e.target === modal || e.target.hasAttribute("data-close")) closeModal();
  });
}

function closeModal() { modal.hidden = true; }

function openModal() {
  modal.hidden = false;
  files = [];
  if (!window.CONFIG?.WORKER_URL) {
    body.innerHTML = `<p class="note">Nahrávání přímo přes web zatím není zapnuté.<br><br>
      ${esc(window.CONFIG?.OWNER_CONTACT || "Pošli fotky majiteli webu.")}</p>`;
    return;
  }
  const partyOptions = [...DB.parties].reverse().map(p =>
    `<option value="${esc(p.folder)}">${esc(p.dateCz)} — ${esc(p.title)}</option>`).join("");
  body.innerHTML = `
    <div class="field">
      <label>Párty</label>
      <select id="up-party">
        <option value="__new__">✚ Nová párty…</option>
        ${partyOptions}
      </select>
    </div>
    <div id="up-new">
      <div class="field"><label>Název párty</label>
        <input id="up-name" placeholder="např. Silvestr u Marcela"></div>
      <div class="field"><label>Datum</label>
        <input id="up-date" type="date"></div>
    </div>
    <div class="drop" id="up-drop">Přetáhni sem fotky<br>nebo klikni a vyber</div>
    <input id="up-files" type="file" accept="image/*" multiple hidden>
    <div class="field check">
      <input id="up-compress" type="checkbox" checked>
      <label for="up-compress" style="margin:0">Zmenšit fotky před nahráním (doporučeno)</label>
    </div>
    <div class="field"><label>Heslo pro nahrávání</label>
      <input id="up-pwd" type="password" autocomplete="off"></div>
    <button class="btn" id="up-go" disabled>Nahrát</button>
    <ul class="up-list" id="up-list"></ul>
    <p class="note" id="up-note"></p>`;

  const $ = (id) => document.getElementById(id);
  $("up-pwd").value = localStorage.getItem("uploadPwd") || "";
  $("up-party").addEventListener("change", () => {
    $("up-new").style.display = $("up-party").value === "__new__" ? "" : "none";
  });
  const drop = $("up-drop");
  drop.addEventListener("click", () => $("up-files").click());
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (e) => {
    e.preventDefault(); drop.classList.remove("over");
    addFiles(e.dataTransfer.files);
  });
  $("up-files").addEventListener("change", (e) => addFiles(e.target.files));
  $("up-go").addEventListener("click", doUpload);

  function addFiles(list) {
    for (const f of list) if (f.type.startsWith("image/")) files.push(f);
    drop.textContent = files.length
      ? `${files.length} fotek připraveno — můžeš přidat další`
      : "Přetáhni sem fotky nebo klikni a vyber";
    $("up-go").disabled = files.length === 0;
  }
}

async function compress(file) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, 2560 / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 3.5e6) return file;
    const cnv = document.createElement("canvas");
    cnv.width = Math.round(bmp.width * scale);
    cnv.height = Math.round(bmp.height * scale);
    cnv.getContext("2d").drawImage(bmp, 0, 0, cnv.width, cnv.height);
    const blob = await new Promise((r) => cnv.toBlob(r, "image/jpeg", 0.85));
    return blob && blob.size < file.size ? blob : file;
  } catch { return file; }
}

const toBase64 = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(",")[1]);
  r.onerror = reject;
  r.readAsDataURL(blob);
});

async function doUpload() {
  const $ = (id) => document.getElementById(id);
  const note = $("up-note"), list = $("up-list"), btn = $("up-go");
  note.className = "note"; note.textContent = "";

  let folder;
  if ($("up-party").value === "__new__") {
    const name = $("up-name").value.trim();
    const d = $("up-date").value;
    if (!name || !d) { note.textContent = "Vyplň název a datum nové párty."; return; }
    folder = `${d.replaceAll("-", "_")} - ${name}`;
  } else {
    folder = $("up-party").value;
  }
  const pwd = $("up-pwd").value;
  if (!pwd) { note.textContent = "Vyplň heslo pro nahrávání."; return; }
  localStorage.setItem("uploadPwd", pwd);

  btn.disabled = true;
  const doCompress = $("up-compress").checked;
  let ok = 0;
  for (const f of files) {
    const li = document.createElement("li");
    li.innerHTML = `<span>${esc(f.name)}</span><span>⏳</span>`;
    list.appendChild(li);
    try {
      const blob = doCompress ? await compress(f) : f;
      const name = f.name.replace(/\.[^.]+$/, "") + ".jpg";
      const res = await fetch(`${window.CONFIG.WORKER_URL}/upload`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          password: pwd, folder,
          filename: doCompress ? name : f.name,
          data: await toBase64(blob),
        }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.status);
      li.className = "ok";
      li.lastElementChild.textContent = "✓";
      ok++;
    } catch (e) {
      li.className = "err";
      li.lastElementChild.textContent = `✗ ${esc(e.message)}`;
    }
  }
  btn.disabled = false;
  if (ok) {
    note.className = "note ok";
    note.textContent = `Hotovo — nahráno ${ok}/${files.length}. Fotky se na webu objeví za pár minut, až se kronika automaticky přestaví.`;
    files = [];
  } else {
    note.textContent = "Nic se nenahrálo — zkontroluj heslo a zkus to znovu.";
  }
}
