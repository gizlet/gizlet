// gizlet.io/account/gizlets/<host>/<owner>/<repo> (views/gizlet-manage.js): unified management
// behavior for both hosted (gizlet.io/<owner>/<slug>) and GitHub-linked (github.com/<owner>/<repo>)
// gizlets: direct file selection (no webkitdirectory), store art auto-reuse, client-side zero-copy
// ZIP version patching, 16 MiB × 3 concurrent upload with per-build upload_token, and instant
// stable_tag pointer switching / rollback.
import { api as accountApi, call, fmt, t } from "../auth.js";
import { router } from "../nav.js";
import { caller, el, say } from "../client.js";
import { moment } from "../text.js";
import { pageOf } from "../ui.js";
import { patchZipVersion, readAssetMeta, readManifest } from "../zip-patch.js";

const HOSTED = "/api/v1/hosted";
const POLL_MS = 3000;
const UPLOAD_CONCURRENCY = 3;
const PART_TIMEOUT_MS = 120_000;
const MAX_PART_ATTEMPTS = 4;
const PLATFORMS = ["gizlet-os", "windows", "macos", "web"];
const LINK_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const PLAIN_VERSION = /^(?=.{1,48}$)[0-9][0-9A-Za-z]*(?:\.[0-9A-Za-z]+)*$/;

// --- SHA-256, streamed with periodic event-loop yields so >128 MiB packages never freeze the UI ---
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

async function sha256(blob, onBytes = () => {}) {
  if (blob.size <= 128 * 1024 * 1024 && crypto.subtle) {
    const hex = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))].map((b) => b.toString(16).padStart(2, "0")).join("");
    onBytes(blob.size);
    return hex;
  }
  const h = new Sha256();
  const reader = blob.stream().getReader();
  let sinceYield = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return h.hex();
    h.update(value);
    onBytes(value.length);
    sinceYield += value.length;
    if (sinceYield >= 2 * 1024 * 1024) {
      sinceYield = 0;
      await new Promise((r) => setTimeout(r, 0));
    }
  }
}

const fileSize = (lang, bytes) =>
  bytes < 1e6 ? `${new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }).format(Math.max(1, bytes / 1e3))} KB` : `${new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(bytes / 1e6)} MB`;

const QUALITY_COPY = {
  "zh-CN": { title: "质量评测", intro: "查看每个发布包的公开结果，并对具体问题提交异议。发布者不能从这里发起重评。", loading: "正在读取质量报告…", failed: "质量报告暂时无法读取。", noPackages: "没有可查看的发布包。", score: "质量分", complete: "已完成", pending: "评测中", unrated: "待评测", failedStatus: "评测失败", findings: "问题", appeal: "提交异议", rule: "问题规则", message: "说明", send: "提交", sent: "异议已提交。工作人员会在审核后更新状态。", noFindings: "当前报告没有可申诉的问题。", appealState: "异议状态", resolution: "处理结果", judger: "评测器" },
  "zh-TW": { title: "品質評測", intro: "查看每個發布包的公開結果，並對具體問題提交異議。發布者不能從這裡發起重評。", loading: "正在讀取品質報告…", failed: "品質報告暫時無法讀取。", noPackages: "沒有可查看的發布包。", score: "品質分", complete: "已完成", pending: "評測中", unrated: "待評測", failedStatus: "評測失敗", findings: "問題", appeal: "提交異議", rule: "問題規則", message: "說明", send: "提交", sent: "異議已提交。工作人員會在審核後更新狀態。", noFindings: "目前報告沒有可申訴的問題。", appealState: "異議狀態", resolution: "處理結果", judger: "評測器" },
  en: { title: "Quality review", intro: "Review each published package and appeal a specific finding. Authors cannot start a rerun here.", loading: "Loading quality reports…", failed: "The quality report is temporarily unavailable.", noPackages: "There are no packages to review.", score: "Quality score", complete: "Complete", pending: "In review", unrated: "Not rated", failedStatus: "Review failed", findings: "findings", appeal: "Appeal a finding", rule: "Finding", message: "Explanation", send: "Submit appeal", sent: "Appeal submitted. Staff will update its status after review.", noFindings: "There are no findings available to appeal.", appealState: "Appeal status", resolution: "Resolution", judger: "Judger" },
  ja: { title: "品質レビュー", intro: "公開パッケージごとの結果を確認し、具体的な問題に異議を申し立てられます。ここから再評価は開始できません。", loading: "品質レポートを読み込んでいます…", failed: "品質レポートを一時的に読み込めません。", noPackages: "確認できるパッケージはありません。", score: "品質スコア", complete: "完了", pending: "レビュー中", unrated: "未評価", failedStatus: "レビュー失敗", findings: "問題", appeal: "問題に異議を申し立てる", rule: "問題", message: "説明", send: "送信", sent: "異議を送信しました。スタッフが確認後に状態を更新します。", noFindings: "申し立て可能な問題はありません。", appealState: "異議の状態", resolution: "処理結果", judger: "評価器" },
};

export function mount(root, signal) {
  const s = t.publish;
  const lang = root.ownerDocument.documentElement.lang;
  const api = caller({ requestFailed: t.requestFailed, errors: { ...t.errors, ...s.errors } });
  const page = root.querySelector("#gizlet-manage");
  if (!page) return;
  const HOST = page.dataset.host;
  const MIN = Number(page.dataset.min) || 6;
  const dialog = root.querySelector("#pub-dialog");
  const filesInput = root.querySelector("#pub-files");
  const slotInput = root.querySelector("#pub-slot-file");
  const panel = (name) => root.querySelector(`[data-panel="${name}"]`);

  let state = JSON.parse(root.querySelector("#gm-state").textContent);
  const H = `/api/v1/gizlets/${state.repo}`;
  const isHosted = () => state.kind === "hosted";
  let tab = ["builds", "github", "settings", "quality"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "builds";
  let draft = null; // { toml, version, problems, assets: [{name, mount, fileName, file, reuse, prev}], packages: [{target, tier, platform, assets, file}], art: [{path, file, reuse, prevUrl}] }
  let uploading = null;
  let slotCallback = null;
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
    const webHidden = state.visibility === "unpublished" || state.visibility === "blocked";
    const openBtn = root.querySelector("#pub-open");
    if (openBtn) {
      if (state.share_url) openBtn.href = new URL(state.share_url).pathname;
      openBtn.hidden = !state.visibility || !state.share_url || Boolean(state.taken_down) || webHidden;
    }
    const visEl = root.querySelector("#pub-visibility");
    if (visEl) {
      visEl.textContent = state.taken_down || webHidden
        ? (s.visibility[state.visibility] ?? state.visibility)
        : state.visibility === "listed"
          ? s.visibility.listed
          : state.visibility
            ? s.visibility.published
            : s.visibility.none;
      visEl.className = `pill ${state.taken_down || state.visibility === "blocked" ? "bad" : state.visibility === "unpublished" ? "warn" : state.visibility ? "ok" : "wait"}`;
    }
    const srcEl = root.querySelector("#gm-source");
    if (srcEl) {
      srcEl.textContent = isHosted()
        ? (state.github ? s.sourceHostedGithub : s.sourceHosted)
        : s.sourceGithub;
    }
    const typeEl = root.querySelector("#gm-type");
    if (typeEl) typeEl.textContent = typeLabelOf(state);
    const boundDot = root.querySelector("#pub-bound");
    if (boundDot) boundDot.hidden = !state.github;
    for (const b of root.querySelectorAll("[data-tab]")) b.setAttribute("aria-selected", String(b.dataset.tab === tab));
    for (const p of root.querySelectorAll("[data-panel]")) p.hidden = p.dataset.panel !== tab;
  }

  async function renderQuality() {
    const box = root.querySelector("[data-gm-quality]");
    if (!box) return;
    const q = QUALITY_COPY[lang] ?? QUALITY_COPY.en;
    box.replaceChildren(el("h2", {}, q.title), el("p", {}, q.intro), el("p", { class: "gm-quality-message", role: "status" }, q.loading));
    try {
      const data = await api("GET", `${H}/manage/review`);
      if (signal.aborted) return;
      const packages = Array.isArray(data?.packages) ? data.packages : [];
      if (!packages.length) {
        box.replaceChildren(el("h2", {}, q.title), el("p", {}, q.noPackages));
        return;
      }
      const children = [el("h2", {}, q.title), el("p", {}, q.intro)];
      for (const pkg of packages) {
        const rawStatus = ["complete", "pending", "failed"].includes(pkg.status) ? pkg.status : "unrated";
        const report = pkg.report ?? null;
        const composite = pkg.composite ?? null;
        const trackReports = pkg.tracks
          ? ["firefly", "deep_ai", "device_perf"]
              .map((key) => pkg.tracks[key])
              .filter((tr) => tr?.report)
              .map((tr) => ({ label: tr.label || tr.track, report: tr.report }))
          : [];
        const activeReports = trackReports.length ? trackReports : report ? [{ label: report.judger_name || "", report }] : [];
        const status = rawStatus === "complete" && !report && !composite ? "unrated" : rawStatus;
        const statusLabel = status === "complete" ? q.complete : status === "pending" ? q.pending : status === "failed" ? q.failedStatus : q.unrated;
        const displayScore = composite ?? report;
        const score = displayScore ? `${displayScore.score ?? "—"} / 100 · ${displayScore.grade ?? "—"}` : statusLabel;
        const meta = [pkg.tag, pkg.target, pkg.tier, pkg.size ? `${Math.round(pkg.size / 1024 / 1024 * 10) / 10} MB` : ""].filter(Boolean).join(" · ");
        const row = el("div", { class: "gm-quality-package" },
          el("div", {}, el("strong", {}, pkg.file || "—"), el("small", {}, `${meta}${meta ? " · " : ""}${score}`), report ? el("small", {}, `${q.judger}: ${report.judger_name || "—"} ${report.judger_version || ""}`) : null),
          el("span", { class: `quality-status quality-status-${status}` }, statusLabel),
        );
        children.push(row);
        let anyAppealable = false;
        const allAppeals = [];
        for (const entry of activeReports) {
          const trReport = entry.report;
          const findings = Array.isArray(trReport?.findings) ? trReport.findings : [];
          const appealable = findings.filter((finding) => finding?.severity === "issue");
          if (appealable.length) {
            anyAppealable = true;
            const heading = trackReports.length ? `${q.appeal} · ${entry.label}` : q.appeal;
            const appeal = el("div", { class: "gm-quality-appeal" }, el("h3", {}, heading));
            const form = el("form", {});
            const select = el("select", { name: "rule", required: "" }, ...appealable.map((finding) => el("option", { value: finding.rule || "" }, `${finding.rule || "—"} · ${finding.evidence || ""}`)));
            const textarea = el("textarea", { name: "message", required: "", maxlength: "2000", placeholder: q.message });
            form.append(el("label", {}, q.rule, select), el("label", {}, q.message, textarea), el("button", { type: "submit", class: "btn small" }, q.send));
            const notice = el("p", { class: "gm-quality-message", role: "status" });
            form.addEventListener("submit", async (event) => {
              event.preventDefault();
              const button = form.querySelector("button");
              const message = textarea.value.trim();
              if (!message) return;
              button.disabled = true;
              try {
                await api("POST", `${H}/manage/review/appeals`, { job_id: trReport.id, rule: select.value, message });
                textarea.value = "";
                notice.textContent = q.sent;
              } catch (error) {
                notice.textContent = error.message;
              } finally {
                button.disabled = false;
              }
            }, { signal });
            appeal.append(form, notice);
            children.push(appeal);
          }
          if (Array.isArray(trReport?.appeals)) {
            for (const a of trReport.appeals) allAppeals.push(a);
          }
        }
        if (activeReports.length && !anyAppealable) {
          children.push(el("p", { class: "gm-quality-message" }, q.noFindings));
        }
        if (allAppeals.length) {
          children.push(el("div", { class: "gm-quality-appeals" }, el("strong", {}, q.appealState), ...allAppeals.map((appeal) => el("p", { class: "gm-quality-message" }, `${appeal.rule || "—"} · ${appeal.status || "—"}${appeal.resolution ? ` · ${appeal.resolution}` : ""}`))));
        }
      }
      box.replaceChildren(...children);
    } catch (error) {
      if (!signal.aborted) box.replaceChildren(el("h2", {}, q.title), el("p", {}, q.failed));
    }
  }

  function renderTab() {
    if (tab === "builds") renderBuilds();
    else if (tab === "github") renderGithub();
    else if (tab === "quality") renderQuality();
    else renderSettingsExtra();
  }

  function typeLabelOf(info) {
    const k = info.gizlet_kind ?? info.kind;
    if (k === "runtime") return s.kindLabels.runtime;
    if (k === "service") return s.kindLabels.service;
    const cat = info.category === "game" ? s.kindLabels.game : s.kindLabels.app;
    const plat = info.platform ?? "native";
    return `${cat} · ${s.platformNames[plat] ?? plat}`;
  }

  function typeSummaryCard() {
    const kind = state.gizlet_kind ?? "app";
    const rows = [];
    const addRow = (label, valueNode) => rows.push(el("div", {}, el("dt", {}, label), el("dd", {}, valueNode)));

    if (kind === "runtime") {
      if (state.rootfs) addRow(s.rootfsLabel, el("code", {}, state.rootfs));
      if (state.mount_names?.length) {
        addRow(s.mountNamesLabel, el("span", { class: "gm-chips" }, ...state.mount_names.map((m) => el("code", {}, m))));
      }
      if (state.runtimes?.length) {
        addRow(
          s.runtimesLabel,
          el("span", { class: "gm-chips" }, ...state.runtimes.map((rt) => el("a", { class: "gm-rt-link", href: pageOf(rt) }, rt))),
        );
      }
    } else if (kind === "app") {
      const plat = state.platform ?? "native";
      addRow(s.platformLabel, el("span", { class: "gm-chip-text" }, s.platformNames[plat] ?? plat));
      if (state.runner) {
        addRow(s.runnerLabel, el("a", { class: "gm-rt-link", href: pageOf(state.runner) }, state.runner));
      }
      if (state.runtimes?.length) {
        addRow(
          s.runtimesLabel,
          el("span", { class: "gm-chips" }, ...state.runtimes.map((rt) => el("a", { class: "gm-rt-link", href: pageOf(rt) }, rt))),
        );
      }
      if (state.args?.length) addRow(s.argsLabel, el("code", {}, state.args.join(" ")));
      if (state.payload) addRow(s.payloadLabel, el("code", {}, state.payload));
      if (state.rootfs) addRow(s.rootfsLabel, el("code", {}, state.rootfs));
    }

    const note = kind === "runtime"
      ? s.runtimeNote
      : kind === "service"
        ? s.serviceNote
        : !state.runner && !state.runtimes?.length
          ? s.nativeNote
          : "";

    return el(
      "section",
      { class: "pub-card gm-type-card", "data-gizlet-kind": kind },
      el("div", { class: "gm-type-head" }, el("h3", {}, s.typeHeading), el("span", { class: "gm-pill" }, typeLabelOf(state))),
      rows.length ? el("dl", { class: "gm-type-dl" }, ...rows) : null,
      note ? el("p", { class: "note" }, note) : null,
    );
  }

  // --- Builds tab ----------------------------------------------------------------------------------
  function renderBuilds() {
    const nodes = [
      el("div", { class: "pub-version" },
        el("span", {}, s.latestStable, " ", el("strong", {}, state.stable_tag ?? state.stable ?? "—")),
        el("span", { class: "pub-sep" }, "·"),
        el("span", {}, s.latestDev, " ", el("strong", {}, state.dev ?? "—")),
        state.can_manage ? el("span", { class: "pub-sep" }, "·") : null,
        state.can_manage ? el("span", {}, s.nextBuild, " ", el("strong", {}, `#${state.next_build}`)) : null),
      typeSummaryCard(),
    ];
    if (state.can_manage) nodes.push(uploadCard());
    else nodes.push(el("p", { class: "acct-note" }, s.readOnlyNote));
    nodes.push(buildList());
    panel("builds").replaceChildren(...nodes);
  }

  function wireDropZone(zone) {
    zone.addEventListener("dragover", (e) => { e.preventDefault(); zone.classList.add("on"); });
    zone.addEventListener("dragleave", () => zone.classList.remove("on"));
    zone.addEventListener("drop", async (e) => {
      e.preventDefault();
      zone.classList.remove("on");
      const files = [...(e.dataTransfer?.files ?? [])];
      if (files.length) await ingestFiles(files);
    });
  }

  function pickForSlot(accept, cb) {
    slotCallback = cb;
    slotInput.accept = accept || "";
    slotInput.value = "";
    slotInput.click();
  }

  function uploadCard() {
    if (uploading) {
      return el("div", { class: "pub-upload" },
        el("p", { class: "pub-upload-head" }, uploading.label),
        ...uploading.rows.map((r) => el("div", { class: "pub-prog" }, el("b", {}, r.name), el("progress", { class: "pub-bar", max: "100", value: String(Math.round(r.done * 100)) }), el("small", {}, `${Math.round(r.done * 100)}%`))),
        el("p", { class: "note" }, s.keepOpen));
    }
    if (!draft) {
      const zone = el("div", { class: "pub-drop" },
        el("p", {}, el("b", {}, s.dropTitle)),
        el("p", { class: "note" }, isHosted() ? s.dropText : s.dropTextGithub),
        el("button", { type: "button", class: "secondary small", onclick: () => chooseFiles() }, s.chooseFiles));
      wireDropZone(zone);
      return el("div", { class: "pub-upload" }, zone, el("p", { class: "pub-narrow note" }, s.desktopOnly));
    }

    const assetRows = (draft.assets ?? []).map((a) => {
      if (!a.download) {
        return el("div", { class: "pub-pkg pub-asset pub-local" },
          el("span", { class: "pub-local-dot", "aria-hidden": "true" }),
          el("b", {}, `${s.assetPack} · ${a.name}`),
          el("code", {}, a.mount || "/"),
          el("span", { class: "pub-slot-end" }, el("small", {}, s.localAssetSlot)));
      }
      const ok = Boolean(a.file);
      const reused = !ok && a.reuse;
      return el("div", { class: `pub-pkg pub-asset${ok || reused ? "" : " missing"}` },
        el("span", { class: ok ? "pub-ok" : reused ? "pub-reuse" : "pub-miss", "aria-hidden": "true" }),
        el("b", {}, `${s.assetPack} · ${a.name}`),
        el("code", {}, a.required === false ? `${a.mount || "/"} · ${s.optionalDlcTag}` : (a.mount || "/")),
        el("span", { class: "pub-slot-end" },
          ok
            ? el("small", {}, fileSize(lang, a.file.size))
            : reused
              ? el("small", {}, fmt(s.reusedAsset, { size: fileSize(lang, a.prev.size) }))
              : el("small", {}, s.notFound),
          ok && a.prev
            ? el("button", { type: "button", class: "link", onclick: () => { a.file = null; a.reuse = true; renderBuilds(); } }, s.usePrev)
            : null,
          el("button", {
            type: "button",
            class: "link",
            onclick: () => pickForSlot(".gzla,application/zip,application/vnd.gizlet.assets+zip", async (file) => {
              await assignAssetFile(file, a);
            }),
          }, ok || reused ? s.replaceFile : s.chooseAsset)));
    });

    const pkgRows = PLATFORMS.flatMap((platform) => draft.packages.filter((p) => p.platform === platform).map((p) =>
      el("div", { class: `pub-pkg${p.file ? "" : " missing"}` },
        el("span", { class: p.file ? "pub-ok" : "pub-miss", "aria-hidden": "true" }),
        el("b", {}, s.platforms[platform]),
        el("code", {}, `${p.target} · ${p.tier}`),
        el("span", { class: "pub-slot-end" },
          p.file ? el("small", {}, fileSize(lang, p.file.size)) : null,
          el("button", {
            type: "button",
            class: "link",
            onclick: () => pickForSlot(".gzl,application/zip,application/vnd.gizlet.package+zip", async (file) => {
              await assignPackageFile(file, p);
            }),
          }, p.file ? s.replaceFile : s.choosePackage)))));

    const artRows = draft.art.map((a) => {
      const ok = Boolean(a.file);
      const reused = !ok && a.reuse;
      return el("div", { class: `pub-pkg pub-art${ok || reused ? "" : " missing"}` },
        el("span", { class: ok ? "pub-ok" : reused ? "pub-reuse" : "pub-miss", "aria-hidden": "true" }),
        el("b", {}, s.storeFile),
        el("code", {}, a.path),
        el("span", { class: "pub-slot-end" },
          ok
            ? el("small", {}, fileSize(lang, a.file.size))
            : reused
              ? el("small", {}, s.reusedPrev)
              : el("small", {}, s.notFound),
          ok && a.prevUrl
            ? el("button", { type: "button", class: "link", onclick: () => { a.file = null; a.reuse = true; renderBuilds(); } }, s.usePrev)
            : null,
          el("button", {
            type: "button",
            class: "link",
            onclick: () => pickForSlot("", (file) => { a.file = file; a.reuse = false; renderBuilds(); }),
          }, ok || reused ? s.replaceFile : s.chooseArt)));
    });

    const missingAssets = (draft.assets ?? []).filter((a) => a.download && !a.file && !a.reuse);
    const missingPkgs = draft.packages.filter((p) => !p.file);
    const missingArt = draft.art.filter((a) => !a.file && !a.reuse);
    const problems = [
      ...draft.problems,
      ...missingAssets.map((a) => fmt(s.missingAsset, { name: a.name, mount: a.mount || "/" })),
      ...(missingPkgs.length ? [fmt(s.missingPackage, { list: missingPkgs.map((p) => `${p.target} (${p.tier})`).join(", ") })] : []),
      ...missingArt.map((a) => fmt(s.missingArt, { path: a.path })),
    ];
    const total = [
      ...(draft.assets ?? []).filter((a) => a.download && !a.reuse && a.file).map((a) => a.file.size),
      ...draft.art.filter((a) => a.file).map((a) => a.file.size),
      ...draft.packages.filter((p) => p.file).map((p) => p.file.size),
    ].reduce((a, b) => a + b, 0);
    const previewTag = `v${draft.version}-dev.${state.next_build}`;
    const draftMeta = [];
    if (draft.kind) draftMeta.push(typeLabelOf(draft));
    const draftRunner = draft.packages.find((p) => p.runner)?.runner;
    const draftRuntimes = [...new Set(draft.packages.flatMap((p) => p.runtimes ?? []))];
    const draftMounts = [...new Set(draft.packages.flatMap((p) => p.mount_names ?? []))];
    if (draftRunner) draftMeta.push(`${s.runnerLabel}: ${draftRunner}`);
    if (draftRuntimes.length) draftMeta.push(`${s.runtimesLabel}: ${draftRuntimes.join(", ")}`);
    if (draftMounts.length) draftMeta.push(`${s.mountNamesLabel}: ${draftMounts.join(", ")}`);

    const box = el("div", { class: "pub-upload" },
      el("p", { class: "pub-src" },
        el("span", {}, `gizlet.toml ✓ · v${draft.version}`),
        (draft.assets?.length ?? 0) > 0 ? el("span", {}, fmt(s.assetCount, { n: draft.assets.length })) : null,
        el("span", {}, fmt(s.artCount, { n: draft.art.length })),
        el("button", { type: "button", class: "link", onclick: () => chooseFiles() }, s.addFiles),
        el("button", { type: "button", class: "link", onclick: () => { draft = null; renderBuilds(); } }, s.clear)),
      draftMeta.length ? el("p", { class: "gm-draft-s3 note" }, draftMeta.join(" · ")) : null,
      ...assetRows,
      ...pkgRows,
      ...artRows,
      ...problems.map((p) => el("p", { class: "pub-problem" }, p)),
      el("div", { class: "pub-go" },
        el("span", { class: "note" }, fmt(s.upTo, { size: fileSize(lang, total) })),
        el("button", { type: "button", disabled: problems.length > 0, onclick: () => uploadBuild() }, fmt(s.upload, { n: state.next_build, tag: previewTag }))));
    wireDropZone(box);
    return box;
  }

  function buildList() {
    const items = state.builds;
    return el("section", { class: "pub-group" },
      el("div", { class: "pub-group-head" },
        el("h3", {}, s.buildsTitle),
        el("small", {}, isHosted() ? s.buildsHint : s.buildsHintGithub)),
      items.length ? items.map(buildRow) : el("p", { class: "note" }, s.noDev));
  }

  function buildRow(b) {
    const role = { pending: s.roles.pending, latest: s.roles.latest, spare: s.roles.spare, stable: s.roles.stable, previous_stable: s.roles.previous_stable, failed: s.roles.failed }[b.role] ?? b.role;
    const actions = [];
    if (b.promotable) {
      actions.push(el("button", {
        type: "button",
        class: b.is_previous_stable ? "secondary small" : "small pub-stable",
        onclick: () => confirmSetStable(b),
      }, b.is_previous_stable ? s.rollbackStable : s.setStable));
    }
    if (b.role === "latest" || b.role === "stable") {
      actions.push(el("button", { type: "button", class: "secondary small", onclick: () => copy(state.short_url ?? state.share_url ?? state.repo) }, s.copyLink));
    }
    const src = s.sources[b.source?.kind] ?? b.source?.kind ?? "";
    const meta = `${src}${b.source?.commit ? ` · ${b.source.commit.slice(0, 7)}` : ""} · ${moment(lang, b.created_at)}`;
    return el("div", { class: `pub-build${b.role === "failed" ? " bad" : ""}` },
      el("span", { class: "pub-n" }, b.build != null ? `#${b.build}` : ""),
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

  // --- Selecting & matching files (no webkitdirectory, no directory walk) --------------------------
  function chooseFiles() {
    filesInput.value = "";
    filesInput.click();
  }
  filesInput.addEventListener("change", () => {
    const files = [...(filesInput.files ?? [])];
    if (files.length) ingestFiles(files);
  }, { signal });
  slotInput.addEventListener("change", async () => {
    const cb = slotCallback;
    slotCallback = null;
    const file = slotInput.files?.[0];
    if (cb && file) await cb(file);
  }, { signal });

  async function assignPackageFile(file, slot) {
    try {
      const m = await readManifest(file);
      if (m.id && m.id !== state.id) return say(fmt(s.idMismatch, { id: m.id, name: state.name, mine: state.id }));
      if (m.target !== slot.target || m.tier !== slot.tier) {
        return say(fmt(s.wrongPackageSlot, { got: `${m.target} · ${m.tier}`, want: `${slot.target} · ${slot.tier}` }));
      }
      slot.file = file;
      renderBuilds();
    } catch {
      say(fmt(s.badPackage, { path: file.name }));
    }
  }

  async function assignAssetFile(file, slot) {
    try {
      const meta = await readAssetMeta(file);
      if (meta.id !== state.id) return say(fmt(s.idMismatch, { id: meta.id, name: state.name, mine: state.id }));
      if (meta.name !== slot.name || meta.mount !== slot.mount) {
        return say(fmt(s.wrongAssetSlot, { got: `${meta.name} (${meta.mount || "/"})`, want: `${slot.name} (${slot.mount || "/"})` }));
      }
      slot.file = file;
      slot.reuse = false;
      renderBuilds();
    } catch {
      say(fmt(s.badAsset, { path: file.name }));
    }
  }

  async function ingestFiles(files) {
    const tomlFile = files.find((f) => f.name.toLowerCase() === "gizlet.toml");
    const others = files.filter((f) => f !== tomlFile);
    if (!draft && !tomlFile) return say(s.noToml);

    if (tomlFile) {
      const tomlText = await tomlFile.text();
      let inspected;
      try {
        inspected = await api("POST", `${HOSTED}/inspect`, { gizlet_toml: tomlText });
      } catch (err) {
        return say(err.message);
      }
      const problems = [];
      if (inspected.id !== state.id) problems.push(fmt(s.idMismatch, { id: inspected.id, name: state.name, mine: state.id }));
      if (isHosted()) {
        if (inspected.hosted && inspected.hosted !== state.repo) problems.push(fmt(s.hostedMismatch, { hosted: inspected.hosted, repo: state.repo }));
      } else if (inspected.hosted) {
        problems.push(fmt(s.hostedMismatch, { hosted: inspected.hosted, repo: state.repo }));
      }
      if (!PLAIN_VERSION.test(inspected.version)) problems.push(s.errors.bad_version);

      const latestArtByPath = new Map((state.latest_art ?? []).map((a) => [a.path, a.url]));
      const latestAssetsByName = new Map((state.latest_reusable_assets ?? []).map((a) => [a.name, a]));
      const prevAssets = new Map((draft?.assets ?? []).filter((a) => a.file).map((a) => [a.name, a.file]));
      const prevPkgs = new Map((draft?.packages ?? []).filter((p) => p.file).map((p) => [`${p.target} ${p.tier}`, p.file]));
      const prevArt = new Map((draft?.art ?? []).filter((a) => a.file).map((a) => [a.path, a.file]));

      const assets = (inspected.assets ?? []).map((a) => {
        const download = a.download !== false;
        const kind = a.kind ?? "dir";
        const existingFile = download ? (prevAssets.get(a.name) ?? null) : null;
        const candidate = download ? (latestAssetsByName.get(a.name) ?? null) : null;
        const prev = candidate && candidate.mount === a.mount && (candidate.kind ?? "dir") === kind ? candidate : null;
        return {
          name: a.name,
          mount: a.mount,
          kind,
          download,
          required: a.required !== false,
          title: a.title ?? null,
          titles: a.titles ?? null,
          detect: a.detect ?? null,
          fileName: a.file ?? null,
          file: existingFile,
          reuse: download && !existingFile && Boolean(prev),
          prev,
        };
      });
      const packages = inspected.packages.map((p) => ({
        ...p,
        file: prevPkgs.get(`${p.target} ${p.tier}`) ?? null,
      }));
      const art = inspected.files.map((path) => {
        const existingFile = prevArt.get(path) ?? null;
        const prevUrl = latestArtByPath.get(path) ?? null;
        return { path, file: existingFile, reuse: !existingFile && Boolean(prevUrl), prevUrl };
      });
      draft = {
        toml: tomlText,
        version: inspected.version,
        kind: inspected.kind ?? "app",
        category: inspected.category ?? null,
        platform: inspected.platform ?? null,
        problems,
        assets,
        packages,
        art,
      };
    }

    // Match dropped/selected .gzla assets by asset.json (name + mount), .gzl packages by manifest.json,
    // and store files by basename.
    const artBaseCount = new Map();
    for (const a of draft.art) {
      const base = a.path.split("/").at(-1).toLowerCase();
      artBaseCount.set(base, (artBaseCount.get(base) ?? 0) + 1);
    }

    for (const file of others) {
      if (/\.gzla$/i.test(file.name)) {
        try {
          const meta = await readAssetMeta(file);
          if (meta.id !== state.id) continue;
          const slot = (draft.assets ?? []).find((a) => a.name === meta.name);
          if (slot) {
            if (!slot.download) {
              say(fmt(s.localAssetNotUploaded, { name: slot.name }));
            } else if (meta.mount !== slot.mount) {
              say(fmt(s.wrongAssetSlot, { got: `${meta.name} (${meta.mount || "/"})`, want: `${slot.name} (${slot.mount || "/"})` }));
            } else {
              slot.file = file;
              slot.reuse = false;
            }
          }
        } catch {
          say(fmt(s.badAsset, { path: file.name }));
        }
        continue;
      }
      if (/\.gzl$/i.test(file.name)) {
        try {
          const m = await readManifest(file);
          if (m.id && m.id !== state.id) continue;
          const slot = draft.packages.find((p) => p.target === m.target && p.tier === m.tier);
          if (slot) slot.file = file;
        } catch {
          say(fmt(s.badPackage, { path: file.name }));
        }
        continue;
      }
      const lower = file.name.toLowerCase();
      if (artBaseCount.get(lower) === 1) {
        const artSlot = draft.art.find((a) => a.path.split("/").at(-1).toLowerCase() === lower);
        if (artSlot) {
          artSlot.file = file;
          artSlot.reuse = false;
        }
      }
    }

    tab = "builds";
    renderHead();
    renderBuilds();
  }

  // --- Uploading a build (4 steps, 16 MiB × 3 concurrency, zero non-JSON deadlock) -----------------
  function putPart(url, blob, uploadToken, onProgress) {
    return new Promise((ok, no) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", url);
      xhr.withCredentials = false;
      xhr.timeout = PART_TIMEOUT_MS;
      xhr.setRequestHeader("authorization", `Bearer ${uploadToken}`);
      xhr.setRequestHeader("content-type", "application/octet-stream");
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable || e.loaded > 0) onProgress(e.loaded);
      };
      xhr.onload = () => {
        if (xhr.status === 201 || xhr.status === 204) return ok(xhr.status);
        let body = null;
        try {
          body = JSON.parse(xhr.responseText || "");
        } catch {
          body = null;
        }
        const code = body?.error?.code;
        const message = s.errors[code] ?? body?.error?.message ?? fmt(t.requestFailed, { status: xhr.status });
        no(Object.assign(new Error(message), { status: xhr.status, code }));
      };
      xhr.onerror = () => no(Object.assign(new Error(s.offline), { retryable: true }));
      xhr.ontimeout = () => no(Object.assign(new Error(s.timeout ?? s.offline), { retryable: true }));
      xhr.onabort = () => no(Object.assign(new Error(s.aborted ?? s.offline), { retryable: false }));
      xhr.send(blob);
    });
  }

  function renderUpload() {
    if (tab === "builds" && uploading) panel("builds").querySelector(".pub-upload")?.replaceWith(uploadCard());
  }

  async function uploadBuild() {
    const p = draft;
    const allAssets = p.assets ?? [];
    const hostedAssets = allAssets.filter((a) => a.download);
    const newAssets = hostedAssets.filter((a) => !a.reuse && a.file);
    const newArt = p.art.filter((a) => !a.reuse && a.file);
    const totalRaw = [
      ...newArt.map((a) => a.file.size),
      ...newAssets.map((a) => a.file.size),
      ...p.packages.map((k) => k.file.size),
    ].reduce((n, b) => n + b, 0);
    uploading = {
      label: s.opening,
      rows: [
        ...newAssets.map((a) => ({ key: `asset:${a.name}`, name: `${s.assetPack} · ${a.name}`, done: 0 })),
        ...p.packages.map((k) => ({ key: `${k.target} ${k.tier}`, name: s.platforms[k.platform], done: 0 })),
      ],
    };
    renderBuilds();

    try {
      // Stage 1: Hash new store art & shared asset packs and reserve build #N + upload_token.
      let hashedBytes = 0;
      const stage1Total = newArt.reduce((n, a) => n + a.file.size, 0) + newAssets.reduce((n, a) => n + a.file.size, 0);
      const artHashes = new Map();
      const assetHashes = new Map();
      const blobsBySha = new Map();
      if (stage1Total > 0) {
        uploading.label = s.reading;
        renderUpload();
        for (const a of newArt) {
          const sum = await sha256(a.file, (n) => {
            hashedBytes += n;
            uploading.label = fmt(s.readingPct, { pct: Math.min(100, Math.round((hashedBytes / Math.max(1, totalRaw)) * 100)) });
            renderUpload();
          });
          artHashes.set(a.path, sum);
          blobsBySha.set(sum, { blob: a.file, row: null });
        }
        for (const a of newAssets) {
          const row = uploading.rows.find((r) => r.key === `asset:${a.name}`);
          const sum = await sha256(a.file, (n) => {
            hashedBytes += n;
            uploading.label = fmt(s.readingPct, { pct: Math.min(100, Math.round((hashedBytes / Math.max(1, totalRaw)) * 100)) });
            renderUpload();
          });
          assetHashes.set(a.name, sum);
          blobsBySha.set(sum, { blob: a.file, row });
        }
      }

      uploading.label = s.opening;
      renderUpload();
      const artPayload = p.art.map((a) => (a.reuse ? { path: a.path, reuse: true } : { path: a.path, size: a.file.size, sha256: artHashes.get(a.path) }));
      const assetsPayload = hostedAssets.map((a) => (a.reuse ? { name: a.name, reuse: true } : { name: a.name, size: a.file.size, sha256: assetHashes.get(a.name) }));
      const openBody = { gizlet_toml: p.toml, art: artPayload };
      if (hostedAssets.length) openBody.assets = assetsPayload;
      const open = await api("POST", `${H}/builds`, openBody);
      const tokenHeader = { authorization: `Bearer ${open.upload_token}` };
      const resolvedByName = new Map((open.resolved_assets ?? []).map((a) => [a.name, a]));

      // Stage 2: Client-side zero-copy ZIP version + Schema 4 assets patch + SHA-256 of patched packages.
      uploading.label = fmt(s.patching, { version: open.version });
      renderUpload();
      const patchedPkgs = [];
      for (const k of p.packages) {
        const pkgAssets = (k.assets ?? []).map((name) => resolvedByName.get(name)).filter(Boolean);
        const { blob } = await patchZipVersion(k.file, open.version, pkgAssets.length ? pkgAssets : null);
        const row = uploading.rows.find((r) => r.key === `${k.target} ${k.tier}`);
        const sum = await sha256(blob, (n) => {
          hashedBytes += n;
          uploading.label = fmt(s.readingPct, { pct: Math.min(100, Math.round((hashedBytes / Math.max(1, totalRaw)) * 100)) });
          renderUpload();
        });
        patchedPkgs.push({ target: k.target, tier: k.tier, size: blob.size, sha256: sum, blob, row });
        blobsBySha.set(sum, { blob, row });
      }

      const registered = await api(
        "PUT",
        `${H}/builds/${open.build}/packages`,
        { packages: patchedPkgs.map((k) => ({ target: k.target, tier: k.tier, size: k.size, sha256: k.sha256 })) },
        tokenHeader,
      );

      // Stage 3: 16 MiB × 3 concurrent part uploads using build upload_token only.
      const sendMissing = async (missing) => {
        if (!missing.length) return;
        const partSize = registered.part_size ?? open.part_size;
        const totalBytes = missing.reduce((n, m) => n + m.size, 0);
        uploading.label = fmt(s.uploading, { n: open.build, size: fileSize(lang, totalBytes) });
        renderUpload();

        const partLoaded = new Map();
        const tasks = [];
        for (const m of missing) {
          const entry = blobsBySha.get(m.sha256);
          if (!entry) throw new Error(`missing local blob ${m.sha256}`);
          for (let part = 1; part <= m.parts; part++) {
            const start = (part - 1) * partSize;
            const end = Math.min(m.size, part * partSize);
            tasks.push({ m, part, slice: entry.blob.slice(start, end), row: entry.row });
          }
        }

        const updateRowProgress = (sha, size, row) => {
          if (!row) return;
          let sum = 0;
          for (const [k, v] of partLoaded) if (k.startsWith(`${sha}:`)) sum += v;
          row.done = Math.min(1, sum / Math.max(1, size));
          renderUpload();
        };

        let next = 0;
        let failed = null;
        const worker = async () => {
          while (!failed) {
            const task = tasks[next++];
            if (!task) return;
            const { m, part, slice, row } = task;
            const pKey = `${m.sha256}:${part}`;
            for (let attempt = 1; ; attempt++) {
              try {
                await putPart(`${H}/builds/${open.build}/blobs/${m.sha256}/${part}`, slice, open.upload_token, (loaded) => {
                  partLoaded.set(pKey, Math.min(slice.size, loaded));
                  updateRowProgress(m.sha256, m.size, row);
                });
                partLoaded.set(pKey, slice.size);
                updateRowProgress(m.sha256, m.size, row);
                break;
              } catch (err) {
                const retryable = err.retryable === true || !err.status || err.status >= 500 || err.status === 408 || err.status === 429;
                if (attempt >= MAX_PART_ATTEMPTS || !retryable) {
                  failed = err;
                  return;
                }
                partLoaded.set(pKey, 0);
                updateRowProgress(m.sha256, m.size, row);
                await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1)));
              }
            }
          }
        };
        const pool = Array.from({ length: Math.min(UPLOAD_CONCURRENCY, tasks.length) }, () => worker());
        await Promise.all(pool);
        if (failed) throw failed;
      };

      for (const a of newAssets) {
        const sum = assetHashes.get(a.name);
        const row = uploading.rows.find((r) => r.key === `asset:${a.name}`);
        if (sum && row && !registered.missing.some((m) => m.sha256 === sum)) row.done = 1;
      }
      for (const k of patchedPkgs) {
        if (!registered.missing.some((m) => m.sha256 === k.sha256) && k.row) k.row.done = 1;
      }
      renderUpload();
      await sendMissing(registered.missing);

      // Stage 4: Submit build (on 409 incomplete, re-upload only err.missing).
      uploading.label = s.submitting;
      renderUpload();
      try {
        await api("POST", `${H}/builds/${open.build}/submit`, undefined, tokenHeader);
      } catch (err) {
        if (err.code !== "incomplete" || !Array.isArray(err.missing) || !err.missing.length) throw err;
        await sendMissing(err.missing);
        await api("POST", `${H}/builds/${open.build}/submit`, undefined, tokenHeader);
      }
      draft = null;
      say(fmt(s.submitted, { n: open.build }));
    } catch (err) {
      say(err.message);
    } finally {
      uploading = null;
      await loadState();
    }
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

  function confirmSetStable(b) {
    const isRollback = Boolean(b.is_previous_stable);
    const go = el("button", { type: "button", class: "pub-stable" }, isRollback ? s.rollbackStable : s.setStable);
    go.addEventListener("click", async () => {
      go.disabled = true;
      try {
        const res = await api("POST", `${H}/stable`, { tag: b.tag });
        dialog.close();
        say(fmt(s.stableUpdated, { tag: res.stable }));
        await loadState();
      } catch (err) {
        say(err.message);
        go.disabled = false;
      }
    });
    const hasSharedAssets = Boolean(b.has_assets || state.latest_reusable_assets?.length);
    openModal(fmt(isRollback ? s.rollbackTitle : s.setStableTitle, { tag: b.tag }), [
      el("p", {}, fmt(isRollback ? s.rollbackText : s.setStableText, { tag: b.tag })),
      el("ul", {},
        el("li", {}, s.promoteDevices),
        el("li", {}, s.setStableInstant),
        state.stable_tag ? el("li", {}, fmt(s.setStablePrevious, { prev: state.stable_tag })) : null,
        hasSharedAssets && state.stable_tag ? el("li", {}, s.setStableAssetGc) : null),
    ], [go]);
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
      const yaml = [
        "  upload:",
        "    needs: packages",
        "    if: github.event_name == 'push'",
        "    permissions:",
        "      contents: read",
        "      id-token: write",
        "    uses: gizlet/.github/.github/workflows/hosted-build.yml@latest",
      ].join(String.fromCharCode(10));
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
    if (["builds", "github", "settings", "quality"].includes(next) && next !== tab) {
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
