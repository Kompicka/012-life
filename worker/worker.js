/**
 * 012 Life upload worker.
 *
 * Lets friends upload party photos (and the owner save face labels) from the
 * static site. The worker holds a GitHub token and commits into the repo;
 * every commit triggers the GitHub Action that rebuilds the site.
 *
 * Endpoints:
 *   POST /upload  { password, folder, filename, data(base64) }  -> commits parties/<folder>/<filename>
 *   POST /labels  { password, labels: {faceId: name} }          -> merges people/labels.json
 *   GET  /health
 *
 * Secrets (wrangler secret put ...): GH_TOKEN, UPLOAD_PASSWORD, ADMIN_PASSWORD
 * Vars (wrangler.toml):              GH_REPO, ALLOWED_ORIGIN
 */

const MAX_BYTES = 20 * 1024 * 1024; // per photo, after base64 decode

const cors = (env) => ({
  "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN || "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
});

const json = (env, status, obj) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json", ...cors(env) },
  });

function safeName(s) {
  // Strip path separators and control characters; collapse ".." and spaces.
  // Czech letters, dashes and dots are fine in GitHub paths.
  return String(s || "")
    .split("")
    .filter((c) => c.charCodeAt(0) >= 32 && c !== "/" && c !== "\\")
    .join("")
    .replace(/\.{2,}/g, ".")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 120);
}

async function gh(env, method, path, body) {
  return fetch(`https://api.github.com${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.GH_TOKEN}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "012-life-worker",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function handleUpload(env, req) {
  const { password, folder, filename, data } = await req.json();
  if (password !== env.UPLOAD_PASSWORD) return json(env, 401, { error: "Špatné heslo" });

  const dir = safeName(folder);
  let name = safeName(filename);
  if (!dir || !name || !data) return json(env, 400, { error: "Chybí údaje" });
  if (!/\.(jpe?g|png|webp)$/i.test(name)) return json(env, 400, { error: "Jen fotky (jpg/png/webp)" });
  if (data.length * 0.75 > MAX_BYTES) return json(env, 413, { error: "Fotka je moc velká (max 20 MB)" });

  const put = (n) =>
    gh(env, "PUT",
      `/repos/${env.GH_REPO}/contents/` +
      encodeURIComponent(`parties/${dir}/${n}`).replace(/%2F/g, "/"),
      { message: `Upload: ${dir}/${n} (pres web)`, content: data });

  let res = await put(name);
  if (res.status === 422 || res.status === 409) {
    // file already exists (or write race) — retry once under a unique name
    const stamp = Date.now().toString(36);
    name = name.replace(/(\.[^.]+)$/, `-${stamp}$1`);
    res = await put(name);
  }
  if (!res.ok) {
    console.log("github error", res.status, await res.text());
    return json(env, 502, { error: `GitHub odmítl upload (${res.status})` });
  }
  return json(env, 200, { ok: true, path: `parties/${dir}/${name}` });
}

async function handleLabels(env, req) {
  const { password, labels } = await req.json();
  if (password !== env.ADMIN_PASSWORD) return json(env, 401, { error: "Špatné admin heslo" });
  if (!labels || typeof labels !== "object") return json(env, 400, { error: "Chybí labels" });

  const path = `/repos/${env.GH_REPO}/contents/people/labels.json`;
  let existing = {};
  let sha;
  const cur = await gh(env, "GET", path);
  if (cur.ok) {
    const j = await cur.json();
    sha = j.sha;
    try {
      existing = JSON.parse(atob(j.content.replace(/\n/g, ""))).labels || {};
    } catch { existing = {}; }
  }

  const merged = { ...existing };
  for (const [fid, name] of Object.entries(labels)) {
    if (typeof name === "string" && name.trim() && /^[0-9a-f]{16}$/.test(fid)) {
      merged[fid] = name.trim().slice(0, 60);
    }
  }
  const content = btoa(unescape(encodeURIComponent(
    JSON.stringify({ labels: merged }, null, 2) + "\n")));
  const res = await gh(env, "PUT", path, {
    message: `Jmena obliceju (${Object.keys(labels).length} zmen, pres admin)`,
    content,
    ...(sha ? { sha } : {}),
  });
  if (!res.ok) return json(env, 502, { error: `GitHub odmítl uložení (${res.status})` });
  return json(env, 200, { ok: true, total: Object.keys(merged).length });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { headers: cors(env) });
    if (url.pathname === "/health") return json(env, 200, { ok: true });
    if (req.method !== "POST") return json(env, 405, { error: "POST only" });
    try {
      if (url.pathname === "/upload") return await handleUpload(env, req);
      if (url.pathname === "/labels") return await handleLabels(env, req);
      return json(env, 404, { error: "Not found" });
    } catch (e) {
      console.log("worker error", e);
      return json(env, 500, { error: "Chyba serveru" });
    }
  },
};
