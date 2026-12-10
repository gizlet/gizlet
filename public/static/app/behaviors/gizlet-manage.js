// gizlet.io/account/gizlets/<host>/<owner>/<repo> (views/gizlet-manage.js): unified management
// behavior for both hosted (gizlet.io/<owner>/<slug>) and GitHub-linked (github.com/<owner>/<repo>)
// gizlets: manual dev build uploads, one-click dev-to-stable promotion, GitHub binding/details,
// and Gizlet ID settings.
import { api as accountApi, call, fmt, t } from "../auth.js";
import { router } from "../nav.js";
import { caller, el, say } from "../staff.js";
import { moment } from "../text.js";

const HOSTED = "/api/v1/hosted";
const POLL_MS = 3000;
const PLATFORMS = ["gizlet-os", "windows", "macos", "web"];
const LINK_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const PLAIN_VERSION = /^(?=.{1,48}$)[0-9][0-9A-Za-z]*(?:\.[0-9A-Za-z]+)*$/;

// --- SHA-256, streamed: WebCrypto hashes whole buffers only, and packages can be large --------------
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
class Sha256 {
  h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  block = new Uint8Array(64);
  used = 0;
  total = 0;
  w = new Uint32Array(64);
  compress(b, at) {
    const w = this.w;
    for (let i = 0; i < 16; i++) w[i] = (b[at + i * 4] << 24) | (b[at + i * 4 + 1] << 16) | (b[at + i * 4 + 2] << 8) | b[at + i * 4 + 3];
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15], c = w[i - 2];
      w[i] = (w[i - 16] + (((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3)) + w[i - 7] + (((c >>> 17) | (c << 15)) ^ ((c >>> 19) | (c << 13)) ^ (c >>> 10))) | 0;
    }
    let [A, B, C, D, E, F, G, H] = this.h;
    for (let i = 0; i < 64; i++) {
      const t1 = (H + (((E >>> 6) | (E << 26)) ^ ((E >>> 11) | (E << 21)) ^ ((E >>> 25) | (E << 7))) + ((E & F) ^ (~E & G)) + K[i] + w[i]) | 0;
      const t2 = ((((A >>> 2) | (A << 30)) ^ ((A >>> 13) | (A << 19)) ^ ((A >>> 22) | (A << 10))) + ((A & B) ^ (A & C) ^ (B & C))) | 0;
      H = G; G = F; F = E; E = (D + t1) | 0; D = C; C = B; B = A; A = (t1 + t2) | 0;
    }
    const h = this.h;
    h[0] += A; h[1] += B; h[2] += C; h[3] += D; h[4] += E; h[5] += F; h[6] += G; h[7] += H;
  }
  update(data) {
    let i = 0;
    this.total += data.length;
    if (this.used) {
      const take = Math.min(64 - this.used, data.length);
      this.block.set(data.subarray(0, take), this.used);
      this.used += take;
      i = take;
      if (this.used < 64) return;
      this.compress(this.block, 0);
      this.used = 0;
    }
    for (; i + 64 <= data.length; i += 64) this.compress(data, i);
    if (i < data.length) {
      this.block.set(data.subarray(i), 0);
      this.used = data.length - i;
    }
  }
  hex() {
    const bits = this.total * 8;
    const pad = new Uint8Array((this.used < 56 ? 56 : 120) - this.used + 8);
    pad[0] = 0x80;
    const v = new DataView(pad.buffer);
    v.setUint32(pad.length - 8, Math.floor(bits / 2 ** 32));
    v.setUint32(pad.length - 4, bits >>> 0);
    this.update(pad);
    return [...this.h].map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
  }
}

async function sha256(file, onBytes = () => {}) {
  if (file.size <= 128 * 1024 * 1024 && crypto.subtle) {
    const hex = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()))].map((b) => b.toString(16).padStart(2, "0")).join("");
    onBytes(file.size);
    return hex;
  }
  const h = new Sha256();
  const reader = file.stream().getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return h.hex();
    h.update(value);
    onBytes(value.length);
  }
}

async function manifestOf(file) {
  const tailLength = Math.min(file.size, 22 + 0xffff);
  const tail = new Uint8Array(await file.slice(file.size - tailLength).arrayBuffer());
  const tv = new DataView(tail.buffer);
  let at = -1;
  for (let p = tail.length - 22; p >= 0; p--) if (tv.getUint32(p, true) === 0x06054b50) { at = p; break; }
  if (at < 0) throw new Error("not a zip");
  const count = tv.getUint16(at + 10, true);
  const dirSize = tv.getUint32(at + 12, true);
  const dirOffset = tv.getUint32(at + 16, true);
  const dir = new Uint8Array(await file.slice(dirOffset, dirOffset + dirSize).arrayBuffer());
  const v = new DataView(dir.buffer);
  for (let p = 0, i = 0; i < count && p + 46 <= dir.length; i++) {
    const nameLength = v.getUint16(p + 28, true);
    const name = new TextDecoder().decode(dir.subarray(p + 46, p + 46 + nameLength));
    if (name === "manifest.json") {
      const method = v.getUint16(p + 10, true);
      const compressed = v.getUint32(p + 20, true);
      const offset = v.getUint32(p + 42, true);
      const head = new DataView(await file.slice(offset, offset + 30).arrayBuffer());
      const start = offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
      const data = file.slice(start, start + compressed);
      const text = method === 8 ? await new Response(data.stream().pipeThrough(new DecompressionStream("deflate-raw"))).text() : await data.text();
      return JSON.parse(text);
    }
    p += 46 + nameLength + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  throw new Error("no manifest.json");
}

async function droppedFiles(items) {
  const out = [];
  const walk = async (entry, prefix) => {
    if (entry.isFile) {
      out.push({ path: prefix + entry.name, file: await new Promise((ok, no) => entry.file(ok, no)) });
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      for (;;) {
        const batch = await new Promise((ok, no) => reader.readEntries(ok, no));
        if (!batch.length) break;
        for (const child of batch) await walk(child, `${prefix}${entry.name}/`);
      }
    }
  };
  for (const item of items) {
    const entry = item.webkitGetAsEntry?.();
    if (entry) await walk(entry, "");
  }
  return out;
}

const fileSize = (lang, bytes) =>
  bytes < 1e6 ? `${new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }).format(Math.max(1, bytes / 1e3))} KB` : `${new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(bytes / 1e6)} MB`;

export function mount(root, signal) {
  const s = t.publish;
  const lang = root.ownerDocument.documentElement.lang;
  const api = caller({ requestFailed: t.requestFailed, errors: { ...t.errors, ...s.errors } });
  const page = root.querySelector("#gizlet-manage");
  if (!page) return;
  const HOST = page.dataset.host;
  const MIN = Number(page.dataset.min) || 6;
  const dialog = root.querySelector("#pub-dialog");
  const folderInput = root.querySelector("#pub-folder");
  const panel = (name) => root.querySelector(`[data-panel="${name}"]`);

  let state = JSON.parse(root.querySelector("#gm-state").textContent);
  const H = `/api/v1/gizlets/${state.repo}`;
  const isHosted = () => state.kind === "hosted";
  let tab = ["builds", "github", "settings"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "builds";
  let project = null;
  let uploading = null;
  let poll = 0;
  let repos = null;

  const stopPoll = () => clearTimeout(poll);
  function guard(e) {
    if (uploading) e.preventDefault();
  }
  addEventListener("beforeunload", guard);
  signal.addEventListener("abort", () => {
    stopPoll();
    removeEventListener("beforeunload", guard);
  });

  async function loadState() {
    stopPoll();
    if (signal.aborted) return;
    try {
      state = await api("GET", `${H}/manage`);
    } catch (err) {
      if (!signal.aborted) say(err.message);
      return;
    }
    if (signal.aborted) return;
    renderHead();
    renderTab();
    if (state.builds.some((b) => b.role === "pending")) poll = setTimeout(() => loadState(), POLL_MS);
  }

  function renderHead() {
    const iconBox = root.querySelector("#pub-icon");
    if (iconBox) {
      iconBox.replaceChildren(state.icon_url ? el("img", { src: state.icon_url, alt: "", width: 56, height: 56 }) : el("span", {}, [...state.name][0]?.toUpperCase() ?? "?"));
    }
    const nameEl = root.querySelector("#gm-name");
    if (nameEl) nameEl.textContent = state.name;
    const idPill = root.querySelector("#gm-id-pill");
    if (idPill) {
      if (state.gizlet_id) {
        idPill.href = `/${state.gizlet_id}`;
        idPill.textContent = `${HOST}/${state.gizlet_id}`;
        idPill.hidden = false;
      } else {
        idPill.hidden = true;
      }
    }
    const openBtn = root.querySelector("#pub-open");
    if (openBtn) {
      openBtn.href = new URL(state.share_url).pathname;
      openBtn.hidden = !state.visibility || Boolean(state.taken_down);
    }
    const visEl = root.querySelector("#pub-visibility");
    if (visEl) {
      visEl.textContent = state.taken_down
        ? (s.visibility[state.visibility] ?? state.visibility)
        : state.visibility === "listed"
          ? s.visibility.listed
          : state.visibility
            ? s.visibility.published
            : s.visibility.none;
      visEl.className = `pill ${state.taken_down ? "bad" : state.visibility ? "ok" : "wait"}`;
    }
    const srcEl = root.querySelector("#gm-source");
    if (srcEl) {
      srcEl.textContent = isHosted()
        ? (state.github ? s.sourceHostedGithub : s.sourceHosted)
        : s.sourceGithub;
    }
    const boundDot = root.querySelector("#pub-bound");
    if (boundDot) boundDot.hidden = !state.github;
    for (const b of root.querySelectorAll("[data-tab]")) b.setAttribute("aria-selected", String(b.dataset.tab === tab));
    for (const p of root.querySelectorAll("[data-panel]")) p.hidden = p.dataset.panel !== tab;
  }

  function renderTab() {
    if (tab === "builds") renderBuilds();
    else if (tab === "github") renderGithub();
    else renderSettingsExtra();
  }

  // --- Builds tab ----------------------------------------------------------------------------------
  function renderBuilds() {
    const nodes = [];
    if (isHosted()) {
      const busy = state.builds.some((b) => b.channel === "stable" && b.role === "pending");
      nodes.push(
        el("div", { class: "pub-version" },
          el("span", {}, s.nextVersion, " ", el("strong", {}, state.version)),
          el("span", { class: "pub-sep" }, "·"),
          el("span", {}, s.nextBuild, " ", el("strong", {}, `#${state.next_build}`)),
          el("button", { type: "button", class: "secondary small", disabled: busy, onclick: () => newVersion() }, s.newVersion)),
      );
    } else {
      nodes.push(
        el("div", { class: "pub-version" },
          el("span", {}, s.latestStable, " ", el("strong", {}, state.stable ?? "—")),
          el("span", { class: "pub-sep" }, "·"),
          el("span", {}, s.latestDev, " ", el("strong", {}, state.dev ?? "—")),
          state.can_manage ? el("span", { class: "pub-sep" }, "·") : null,
          state.can_manage ? el("span", {}, s.nextBuild, " ", el("strong", {}, `#${state.next_build}`)) : null),
      );
    }
    if (state.can_manage) nodes.push(uploadCard());
    else nodes.push(el("p", { class: "acct-note" }, s.readOnlyNote));
    nodes.push(buildGroups());
    panel("builds").replaceChildren(...nodes);
  }

  function uploadCard() {
    if (uploading) {
      return el("div", { class: "pub-upload" },
        el("p", { class: "pub-upload-head" }, uploading.label),
        ...uploading.rows.map((r) => el("div", { class: "pub-prog" }, el("b", {}, r.name), el("progress", { class: "pub-bar", max: "100", value: String(Math.round(r.done * 100)) }), el("small", {}, `${Math.round(r.done * 100)}%`))),
        el("p", { class: "note" }, s.keepOpen));
    }
    if (!project) {
      const zone = el("div", { class: "pub-drop" },
        el("p", {}, el("b", {}, s.dropTitle)),
        el("p", { class: "note" }, isHosted() ? s.dropText : s.dropTextGithub),
        el("button", { type: "button", class: "secondary small", onclick: () => chooseFolder() }, s.chooseFolder));
      zone.addEventListener("dragover", (e) => { e.preventDefault(); zone.classList.add("on"); });
      zone.addEventListener("dragleave", () => zone.classList.remove("on"));
      zone.addEventListener("drop", async (e) => {
        e.preventDefault();
        zone.classList.remove("on");
        await readProject(await droppedFiles([...e.dataTransfer.items]));
      });
      return el("div", { class: "pub-upload" }, zone, el("p", { class: "pub-narrow note" }, s.desktopOnly));
    }
    const rows = PLATFORMS.flatMap((platform) => project.packages.filter((p) => p.platform === platform).map((p) =>
      el("div", { class: `pub-pkg${p.file ? "" : " missing"}` },
        el("span", { class: p.file ? "pub-ok" : "pub-miss", "aria-hidden": "true" }),
        el("b", {}, s.platforms[platform]),
        el("code", {}, `${p.target} · ${p.tier}`),
        el("small", {}, p.file ? fileSize(lang, p.file.size) : s.notFound))));
    const missing = project.packages.filter((p) => !p.file);
    const problems = [...project.problems, ...(missing.length ? [fmt(s.missingPackage, { list: missing.map((p) => `${p.target} (${p.tier})`).join(", ") })] : [])];
    const total = [...project.art.map((a) => a.file.size), ...project.packages.filter((p) => p.file).map((p) => p.file.size)].reduce((a, b) => a + b, 0);
    const previewTag = isHosted() ? `v${state.version}-dev.${state.next_build}` : `v${project.version}-dev.${state.next_build}`;
    return el("div", { class: "pub-upload" },
      el("p", { class: "pub-src" }, el("span", {}, fmt(s.folder, { name: project.name })), el("span", {}, `gizlet.toml ✓ · ${fmt(s.artCount, { n: project.art.length })}`),
        el("button", { type: "button", class: "link", onclick: () => { project = null; renderBuilds(); } }, s.clear)),
      ...rows,
      ...problems.map((p) => el("p", { class: "pub-problem" }, p)),
      el("div", { class: "pub-go" },
        el("span", { class: "note" }, fmt(s.upTo, { size: fileSize(lang, total) })),
        el("button", { type: "button", disabled: problems.length > 0, onclick: () => uploadBuild() }, fmt(s.upload, { n: state.next_build, tag: previewTag }))));
  }

  function buildGroups() {
    const dev = state.builds.filter((b) => b.channel === "dev");
    const stable = state.builds.filter((b) => b.channel === "stable");
    const group = (title, hint, items, none) => el("section", { class: "pub-group" },
      el("div", { class: "pub-group-head" }, el("h3", {}, title), el("small", {}, hint)),
      items.length ? items.map(buildRow) : el("p", { class: "note" }, none));
    return el("div", {},
      group(s.devBuilds, isHosted() ? s.devHint : s.devHintGithub, dev, s.noDev),
      group(s.stableBuilds, isHosted() ? s.stableHint : s.stableHintGithub, stable, s.noStable));
  }

  function buildRow(b) {
    const role = { pending: s.roles.pending, latest: s.roles.latest, spare: s.roles.spare, stable: s.roles.stable, previous_stable: s.roles.previous_stable, failed: s.roles.failed }[b.role];
    const actions = [];
    if (b.promotable) {
      const targetVersion = isHosted() ? state.version : b.default_stable_version;
      actions.push(el("button", {
        type: "button",
        class: "small pub-stable",
        onclick: () => (isHosted() ? promoteHosted(b) : promoteGithub(b)),
      }, fmt(s.promote, { version: targetVersion })));
    }
    if (b.role === "latest" || b.role === "stable") {
      actions.push(el("button", { type: "button", class: "secondary small", onclick: () => copy(state.short_url ?? state.share_url) }, s.copyLink));
    }
    let meta;
    if (b.source?.kind === "promoted") {
      meta = `${fmt(s.promotedFrom, { tag: b.source.from_tag ?? "" })} · ${moment(lang, b.created_at)}`;
    } else if (b.channel === "stable" && isHosted() && b.build != null) {
      meta = `${fmt(s.fromBuild, { n: b.build })} · ${moment(lang, b.created_at)}`;
    } else {
      const src = s.sources[b.source?.kind] ?? b.source?.kind ?? "";
      meta = `${src}${b.source?.commit ? ` · ${b.source.commit.slice(0, 7)}` : ""} · ${moment(lang, b.created_at)}`;
    }
    return el("div", { class: `pub-build${b.role === "failed" ? " bad" : ""}` },
      el("span", { class: "pub-n" }, b.channel === "dev" && b.build != null ? `#${b.build}` : ""),
      el("div", {},
        el("code", { class: "pub-tag" }, b.tag),
        el("span", { class: "pub-chips" }, ...b.platforms.map((p) => el("i", {}, s.short[p]))),
        el("small", { class: "pub-meta" }, meta),
        b.error ? el("p", { class: "pub-error" }, fmt(s.failedText, { error: b.error })) : null),
      el("div", { class: "pub-row-actions" }, el("span", { class: `pub-role ${b.role}` }, role), ...actions));
  }

  async function copy(text) {
    await navigator.clipboard?.writeText(text).catch(() => {});
    say(s.copied);
  }

  // --- Reading a project folder --------------------------------------------------------------------
  function chooseFolder() {
    folderInput.value = "";
    folderInput.click();
  }
  folderInput.addEventListener("change", () => {
    const files = [...folderInput.files].map((file) => ({ path: file.webkitRelativePath || file.name, file }));
    readProject(files);
  }, { signal });

  async function readProject(files) {
    const tomls = files.filter((f) => f.path.split("/").at(-1) === "gizlet.toml").sort((a, b) => a.path.split("/").length - b.path.split("/").length);
    if (!tomls.length) return say(s.noToml);
    const base = tomls[0].path.slice(0, -"gizlet.toml".length);
    const rel = new Map(files.filter((f) => f.path.startsWith(base)).map((f) => [f.path.slice(base.length), f.file]));
    let inspected;
    try {
      inspected = await api("POST", `${HOSTED}/inspect`, { gizlet_toml: await tomls[0].file.text() });
    } catch (err) {
      return say(err.message);
    }
    const name = base.split("/").filter(Boolean).at(-1) ?? "gizlet";
    const problems = [];
    if (inspected.id !== state.id) problems.push(fmt(s.idMismatch, { id: inspected.id, name: state.name, mine: state.id }));
    if (isHosted()) {
      if (inspected.hosted && inspected.hosted !== state.repo) problems.push(fmt(s.hostedMismatch, { hosted: inspected.hosted, repo: state.repo }));
    } else {
      if (inspected.hosted) problems.push(fmt(s.hostedMismatch, { hosted: inspected.hosted, repo: state.repo }));
      if (!PLAIN_VERSION.test(inspected.version)) problems.push(s.errors.bad_version);
    }
    const art = [];
    for (const path of inspected.files) {
      const file = rel.get(path);
      if (file) art.push({ path, file });
      else problems.push(fmt(s.missingArt, { path }));
    }
    const inDist = [...rel].filter(([p]) => /^dist\/[^/]+\.gzl$/i.test(p));
    const candidates = inDist.length ? inDist : [...rel].filter(([p]) => /^[^/]+\.gzl$/i.test(p));
    const found = new Map();
    for (const [path, file] of candidates) {
      try {
        const m = await manifestOf(file);
        if (m.id && m.id !== state.id) continue;
        const key = `${m.target} ${m.tier}`;
        if (!found.has(key) || found.get(key).file.lastModified < file.lastModified) found.set(key, { path, file });
      } catch {
        problems.push(fmt(s.badPackage, { path }));
      }
    }
    const packages = inspected.packages.map((p) => ({ ...p, file: found.get(`${p.target} ${p.tier}`)?.file ?? null }));
    project = { name, version: inspected.version, toml: await tomls[0].file.text(), art, packages, problems };
    tab = "builds";
    renderHead();
    renderBuilds();
  }

  // --- Uploading a build ---------------------------------------------------------------------------
  function put(url, blob, onProgress) {
    return new Promise((ok, no) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", url);
      xhr.withCredentials = true;
      xhr.setRequestHeader("content-type", "application/octet-stream");
      xhr.upload.onprogress = (e) => onProgress(e.loaded);
      xhr.onload = () => (xhr.status === 201 || xhr.status === 204 ? ok(xhr.status) : no(Object.assign(new Error(s.errors[JSON.parse(xhr.responseText || "{}")?.error?.code] ?? fmt(t.requestFailed, { status: xhr.status })), { status: xhr.status })));
      xhr.onerror = () => no(new Error(s.offline));
      xhr.send(blob);
    });
  }

  async function uploadBuild() {
    const p = project;
    const files = [...p.art.map((a) => ({ name: a.path, file: a.file, art: a })), ...p.packages.map((k) => ({ name: s.platforms[k.platform], file: k.file, pkg: k }))];
    const total = files.reduce((n, f) => n + f.file.size, 0);
    uploading = { label: s.reading, rows: files.filter((f) => f.pkg).map((f) => ({ name: f.name, done: 0 })) };
    renderBuilds();
    try {
      let read = 0;
      for (const f of files) {
        f.sha256 = await sha256(f.file, (n) => { read += n; uploading.label = fmt(s.readingPct, { pct: Math.round((read / total) * 100) }); });
      }
      uploading.label = s.opening;
      renderBuilds();
      const open = await api("POST", `${H}/builds`, {
        gizlet_toml: p.toml,
        files: files.filter((f) => f.art).map((f) => ({ path: f.art.path, size: f.file.size, sha256: f.sha256 })),
        packages: files.filter((f) => f.pkg).map((f) => ({ target: f.pkg.target, tier: f.pkg.tier, size: f.file.size, sha256: f.sha256 })),
      });
      const send = async (missing) => {
        const bytes = missing.reduce((n, m) => n + m.size, 0);
        let sent = 0;
        uploading.label = fmt(s.uploading, { n: open.build, size: fileSize(lang, bytes) });
        for (const m of missing) {
          const f = files.find((x) => x.sha256 === m.sha256);
          const row = uploading.rows.find((r) => r.name === f.name);
          for (let part = 1; part <= m.parts; part++) {
            const slice = f.file.slice((part - 1) * open.part_size, part * open.part_size);
            for (let attempt = 1; ; attempt++) {
              try {
                await put(`${H}/blobs/${m.sha256}/${part}`, slice, (n) => {
                  if (row) row.done = Math.min(1, ((part - 1) * open.part_size + n) / m.size);
                  renderUpload();
                });
                break;
              } catch (err) {
                if (attempt >= 4 || (err.status && err.status < 500)) throw err;
                await new Promise((r) => setTimeout(r, 1000 * attempt));
              }
            }
            sent += slice.size;
          }
          if (row) row.done = 1;
          renderUpload();
        }
        return sent;
      };
      for (const r of uploading.rows) if (!open.missing.some((m) => files.find((f) => f.sha256 === m.sha256)?.name === r.name)) r.done = 1;
      await send(open.missing);
      uploading.label = s.submitting;
      renderUpload();
      try {
        await api("POST", `${H}/builds/${open.build}/submit`);
      } catch (err) {
        if (err.code !== "incomplete") throw err;
        await send(open.missing);
        await api("POST", `${H}/builds/${open.build}/submit`);
      }
      project = null;
      say(fmt(s.submitted, { n: open.build }));
    } catch (err) {
      say(err.message);
    } finally {
      uploading = null;
      await loadState();
    }
  }

  function renderUpload() {
    if (tab === "builds" && uploading) panel("builds").querySelector(".pub-upload")?.replaceWith(uploadCard());
  }

  // --- Dialogs -------------------------------------------------------------------------------------
  function openModal(title, nodes, actions) {
    dialog.replaceChildren(
      el("h2", {}, title),
      ...nodes.filter(Boolean),
      el("div", { class: "pub-actions" }, el("button", { type: "button", class: "secondary", onclick: () => dialog.close() }, s.cancel), ...actions),
    );
    dialog.showModal();
  }

  function promoteHosted(b) {
    const [x, y, z] = state.version.split(".").map(Number);
    const go = el("button", { type: "button", class: "pub-stable" }, fmt(s.promote, { version: state.version }));
    go.addEventListener("click", async () => {
      go.disabled = true;
      try {
        await api("POST", `${H}/stable`, { build: b.build });
        dialog.close();
        say(fmt(s.promoting, { version: state.version }));
        await loadState();
      } catch (err) {
        say(err.message);
        go.disabled = false;
      }
    });
    openModal(fmt(s.promoteTitle, { version: state.version }), [
      el("p", {}, fmt(s.promoteText, { n: b.build, tag: b.tag, version: state.version })),
      el("ul", {}, el("li", {}, s.promoteDevices), el("li", {}, fmt(s.promoteBytes, { n: b.build })), el("li", {}, fmt(s.promoteNext, { next: `${x}.${y}.${z + 1}` }))),
      b.role === "spare" ? el("p", { class: "note" }, s.promoteSpare) : null,
    ], [go]);
  }

  function promoteGithub(b) {
    const initial = b.default_stable_version ?? b.version.split("-")[0];
    const verInput = el("input", { value: initial, autocomplete: "off", spellcheck: "false", "aria-label": s.stableVersionLabel });
    const hint = el("small", { class: "note" }, s.promoteGithubHint);
    const go = el("button", { type: "button", class: "pub-stable" }, fmt(s.promote, { version: initial }));
    const validate = () => {
      const v = verInput.value.trim();
      const ok = PLAIN_VERSION.test(v);
      go.disabled = !ok;
      go.textContent = ok ? fmt(s.promote, { version: v }) : fmt(s.promote, { version: initial });
      hint.textContent = ok ? s.promoteGithubHint : s.errors.bad_version;
      hint.classList.toggle("bad", !ok);
    };
    verInput.addEventListener("input", validate);
    go.addEventListener("click", async () => {
      const version = verInput.value.trim();
      if (!PLAIN_VERSION.test(version)) return;
      go.disabled = true;
      try {
        await api("POST", `${H}/stable`, { from_tag: b.tag, version });
        dialog.close();
        say(fmt(s.promoting, { version }));
        await loadState();
      } catch (err) {
        say(err.message);
        go.disabled = false;
      }
    });
    openModal(fmt(s.promoteTitle, { version: initial }), [
      el("p", {}, fmt(s.promoteGithubText, { tag: b.tag })),
      el("label", { class: "pub-field" }, s.stableVersionLabel, el("span", { class: "pub-input" }, el("span", {}, "v"), verInput)),
      hint,
      el("ul", {},
        el("li", {}, s.promoteDevices),
        el("li", {}, s.promoteGithubBytes),
        el("li", {}, s.promoteGithubNoTag)),
    ], [go]);
  }

  function newVersion() {
    const [x, y] = state.version.split(".").map(Number);
    const choices = [[`${x}.${y + 1}.0`, s.minor], [`${x + 1}.0.0`, s.major]];
    const custom = el("input", { placeholder: `${x}.${y + 2}.0`, "aria-label": s.custom, size: 10 });
    const radios = choices.map(([v, label], i) => el("label", { class: "pub-radio" }, el("input", { type: "radio", name: "pub-v", value: v, checked: i === 0 }), el("b", {}, v), " ", label));
    const own = el("label", { class: "pub-radio" }, el("input", { type: "radio", name: "pub-v", value: "custom" }), s.custom, " ", custom);
    const go = el("button", { type: "button" }, s.change);
    custom.addEventListener("input", () => { own.querySelector("input").checked = true; });
    go.addEventListener("click", async () => {
      const picked = dialog.querySelector('input[name="pub-v"]:checked').value;
      const version = picked === "custom" ? custom.value.trim() : picked;
      go.disabled = true;
      try {
        await api("PUT", `${H}/version`, { version });
        dialog.close();
        say(fmt(s.versionChanged, { version }));
        await loadState();
      } catch (err) {
        say(err.message);
        go.disabled = false;
      }
    });
    openModal(s.newVersion, [el("p", {}, fmt(s.versionText, { version: state.version })), ...radios, own], [go]);
  }

  // --- GitHub tab ----------------------------------------------------------------------------------
  async function linkGithubSocial() {
    const { url } = await call("/link-social", {
      provider: "github",
      callbackURL: `${location.pathname}#github`,
      errorCallbackURL: `${location.pathname}#github`,
    });
    location.assign(url);
  }

  for (const btn of root.querySelectorAll(".link-github")) {
    btn.addEventListener("click", () => {
      btn.disabled = true;
      linkGithubSocial().catch((err) => { say(err.message); btn.disabled = false; });
    }, { signal });
  }

  async function renderGithub() {
    const box = panel("github");
    if (!isHosted()) {
      const repoName = `${state.owner}/${state.slug}`;
      box.replaceChildren(
        el("p", { class: "lede pub-lead" }, s.githubManagedLead),
        el("div", { class: "pub-card" },
          el("p", {},
            el("a", { href: `https://github.com/${repoName}`, target: "_blank", rel: "noopener" }, el("b", {}, `github.com/${repoName}`)),
            state.github?.private ? el("span", { class: "gm-pill" }, s.private) : null),
          el("p", { class: "note" }, state.can_manage ? s.githubManagedPermOk : s.readOnlyNote),
          el("p", { class: "note" }, s.githubManagedActions)),
      );
      return;
    }
    const lead = el("p", { class: "lede pub-lead" }, s.githubLead);
    if (state.github) {
      const yaml = "  upload:\n    needs: packages\n    if: github.event_name == 'push'\n    permissions:\n      contents: read\n      id-token: write\n    uses: gizlet/.github/.github/workflows/hosted-build.yml@latest";
      box.replaceChildren(lead, el("div", { class: "pub-card" },
        el("p", {}, el("b", {}, state.github.repo), el("br"), el("small", { class: "note" }, fmt(s.boundBy, { who: state.github.bound_by, date: moment(lang, state.github.bound_at) }))),
        el("p", {}, s.workflowText),
        el("pre", {}, el("code", {}, yaml)),
        el("div", { class: "pub-actions start" },
          el("button", { type: "button", class: "secondary small", onclick: () => copy(yaml) }, s.copy),
          el("button", { type: "button", class: "secondary small", onclick: () => unbind() }, s.unbind))));
      return;
    }
    box.replaceChildren(lead, el("p", { class: "note" }, s.loadingRepos));
    try {
      repos ??= await api("GET", "/api/v1/me/github/repos");
    } catch (err) {
      return box.replaceChildren(lead, el("p", { class: "pub-problem" }, err.message));
    }
    if (!repos.linked) {
      const connectBtn = page.dataset.githubEnabled
        ? el("button", { type: "button", class: "btn small cobalt", onclick: (e) => { e.target.disabled = true; linkGithubSocial().catch((err) => { say(err.message); e.target.disabled = false; }); } }, s.connectGithub)
        : null;
      return box.replaceChildren(lead, el("div", { class: "pub-card" }, el("p", {}, s.noGithub), connectBtn));
    }
    const search = el("input", { type: "search", placeholder: s.searchRepos, "aria-label": s.searchRepos, class: "pub-search" });
    const rows = repos.repos.map((r) => el("div", { class: `pub-repo${r.bindable ? "" : " off"}`, "data-name": r.repo.toLowerCase() },
      el("div", {}, el("b", {}, r.repo), el("small", { class: "note" }, `${r.permission}${r.private ? ` · ${s.private}` : ""}`)),
      r.bindable ? el("button", { type: "button", class: "secondary small", onclick: () => bind(r.repo) }, s.bind) : el("small", { class: "note" }, fmt(s.reasons[r.reason] ?? r.reason, { to: r.bound_to ?? "" }))));
    const typed = el("button", { type: "button", class: "secondary small", hidden: true }, s.bindTyped);
    search.addEventListener("input", () => {
      const q = search.value.trim().toLowerCase();
      for (const row of rows) row.hidden = !!q && !row.dataset.name.includes(q);
      typed.hidden = !/^[\w.-]+\/[\w.-]+$/.test(q) || rows.some((row) => row.dataset.name === q);
    });
    typed.addEventListener("click", () => bind(search.value.trim()));
    box.replaceChildren(lead, el("div", { class: "pub-card" }, search, typed, ...rows, el("p", { class: "note" }, fmt(s.reposNote, { login: repos.login }))));
  }

  function bind(repo) {
    const go = el("button", { type: "button" }, fmt(s.bindGo, { repo }));
    go.addEventListener("click", async () => {
      go.disabled = true;
      try {
        await api("PUT", `${H}/github`, { repo });
        dialog.close();
        repos = null;
        say(fmt(s.bound, { repo }));
        await loadState();
      } catch (err) {
        say(err.message);
        go.disabled = false;
      }
    });
    openModal(fmt(s.bindTitle, { repo }), [el("ul", {}, el("li", {}, fmt(s.bindSource, { repo })), el("li", {}, s.bindActions), el("li", {}, s.bindWrite))], [go]);
  }

  function unbind() {
    const go = el("button", { type: "button", class: "danger" }, s.unbind);
    go.addEventListener("click", async () => {
      go.disabled = true;
      try {
        await api("DELETE", `${H}/github`);
        dialog.close();
        repos = null;
        await loadState();
      } catch (err) {
        say(err.message);
        go.disabled = false;
      }
    });
    openModal(fmt(s.unbindTitle, { repo: state.github.repo }), [el("p", {}, s.unbindText)], [go]);
  }

  // --- Settings tab: Gizlet ID form (SSR'd) + immutable details + delete --------------------------
  function wireGizletIdForm() {
    const form = root.querySelector("#gm-link-form");
    if (!form) return;
    const input = form.elements.id;
    const stateEl = form.querySelector(".link-state");
    const tools = form.querySelector(".link-tools");
    const shown = tools.querySelector(".link-url");
    const copyBtn = tools.querySelector(".copy-btn");
    let timer;
    let asked = 0;

    const problem = (id) => {
      if (id.length > 32) return t.linkLong;
      if (!LINK_ID.test(id)) return t.linkFormat;
      if (id.length < MIN) return fmt(t.linkShort, { min: MIN });
      return null;
    };
    const setState = (text, kind = "") => {
      stateEl.textContent = text;
      stateEl.className = `link-state ${kind}`.trim();
    };
    const setCurrent = (id, url) => {
      form.dataset.current = id;
      input.value = id;
      tools.hidden = !id;
      shown.href = `/${id}`;
      shown.textContent = `${HOST}/${id}`;
      copyBtn.dataset.copy = url;
      state.gizlet_id = id || null;
      state.short_link = id || null;
      state.short_url = url || null;
      renderHead();
    };

    input.addEventListener("input", () => {
      clearTimeout(timer);
      const id = input.value.trim().toLowerCase();
      const ask = ++asked;
      if (!id || id === form.dataset.current) return setState(id ? t.linkMine : "", "ok");
      const bad = problem(id);
      if (bad) return setState(bad, "bad");
      setState(t.linkChecking);
      timer = setTimeout(async () => {
        const res = await fetch(`/api/v1/links/${encodeURIComponent(id)}`, { credentials: "same-origin" }).catch(() => null);
        const data = await res?.json().catch(() => null);
        if (ask !== asked || !res) return;
        const url = `${HOST}/${id}`;
        if (res.ok) {
          if (data.repo === state.repo) return setState(data.current ? t.linkMine : fmt(t.linkFree, { url }), "ok");
          return setState(fmt(t.linkTaken, { url }), "bad");
        }
        if (res.status === 404) return data?.error?.available ? setState(fmt(t.linkFree, { url }), "ok") : setState(fmt(t.linkTaken, { url }), "bad");
        setState(data?.error?.code === "reserved" ? fmt(t.linkReserved, { id }) : t.linkFormat, "bad");
      }, 300);
    }, { signal });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const id = input.value.trim().toLowerCase();
      if (!id || id === form.dataset.current) return;
      const bad = problem(id);
      if (bad) return setState(bad, "bad");
      clearTimeout(timer);
      asked++;
      const btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      accountApi("PUT", `/api/v1/me/gizlets/${state.repo}/link`, { id })
        .then((link) => {
          setCurrent(link.id, link.url);
          setState("");
          say(fmt(t.linkSaved, { url: `${HOST}/${link.id}`, name: state.name }));
        })
        .catch((err) => setState(err.message, "bad"))
        .finally(() => { btn.disabled = false; });
    }, { signal });

    const removeBtn = tools.querySelector(".remove-link");
    removeBtn?.addEventListener("click", () => {
      const old = form.dataset.current;
      removeBtn.disabled = true;
      accountApi("DELETE", `/api/v1/me/gizlets/${state.repo}/link`)
        .then(() => {
          setCurrent("", "");
          setState("");
          say(fmt(t.linkRemoved, { url: `${HOST}/${old}` }));
        })
        .catch((err) => say(err.message))
        .finally(() => { removeBtn.disabled = false; });
    }, { signal });
  }

  function renderSettingsExtra() {
    const extra = root.querySelector("#gm-settings-extra");
    if (!extra) return;
    const kv = (label, value, note) => el("div", {}, el("span", {}, label), el("code", {}, value), el("small", { class: "note" }, note));
    const kvRows = [
      kv(s.address, state.repo, s.fixed),
      kv("id", state.id, s.idFixed),
    ];
    if (isHosted()) {
      const line = `hosted = "${state.repo}"`;
      kvRows.push(
        el("div", {},
          el("span", {}, "gizlet.toml"),
          el("code", {}, line),
          el("button", { type: "button", class: "secondary small", onclick: () => copy(line) }, s.copy)),
      );
    }
    const nodes = [el("div", { class: "pub-card pub-kv" }, ...kvRows)];
    if (isHosted()) {
      const remove = el("button", { type: "button", class: "danger small" }, s.delete);
      remove.addEventListener("click", () => {
        const confirm = el("input", { autocomplete: "off", spellcheck: "false", "aria-label": fmt(s.deleteConfirm, { slug: state.slug }) });
        const go = el("button", { type: "button", class: "danger", disabled: true }, s.delete);
        confirm.addEventListener("input", () => { go.disabled = confirm.value !== state.slug; });
        go.addEventListener("click", async () => {
          go.disabled = true;
          try {
            await api("DELETE", H, { confirm: state.slug });
            dialog.close();
            await router.forget();
            say(fmt(s.deleted, { repo: state.repo }));
            router.navigate("/account#gizlets");
          } catch (err) {
            say(err.message);
            go.disabled = false;
          }
        });
        openModal(fmt(s.deleteTitle, { repo: state.repo }), [el("p", {}, s.deleteText), el("label", { class: "pub-field" }, fmt(s.deleteConfirm, { slug: state.slug }), confirm)], [go]);
      });
      nodes.push(el("div", { class: "pub-card pub-danger" }, el("b", {}, s.deleteTitleShort), el("p", {}, fmt(s.deleteWhat, { repo: state.repo })), remove));
    }
    extra.replaceChildren(...nodes);
  }

  // --- Wiring --------------------------------------------------------------------------------------
  for (const b of root.querySelectorAll("[data-tab]")) {
    b.addEventListener("click", () => {
      tab = b.dataset.tab;
      history.replaceState(history.state, "", `${location.pathname}${location.search}#${tab}`);
      renderHead();
      renderTab();
    }, { signal });
  }
  addEventListener("hashchange", () => {
    const next = location.hash.slice(1);
    if (["builds", "github", "settings"].includes(next) && next !== tab) {
      tab = next;
      renderHead();
      renderTab();
    }
  }, { signal });

  wireGizletIdForm();
  renderHead();
  renderTab();
  renderSettingsExtra();
  if (state.builds.some((b) => b.role === "pending")) poll = setTimeout(() => loadState(), POLL_MS);
  page.dataset.ready = "1";
}
