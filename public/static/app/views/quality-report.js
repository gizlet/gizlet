import { html, raw } from "../html.js";

export const wide = true;

const COPY = {
  "zh-CN": {
    back: "返回作品详情", eyebrow: "质量评测", title: "质量报告", intro: "按发布包查看已核实的问题、改进建议、各轨道评分与评测历史。", package: "选择发布包", current: "当前包", target: "目标", tier: "档位", size: "包体", status: "状态", complete: "已完成", pending: "评测中", unrated: "待评测", failed: "评测失败", score: "质量分", outOf: "满分 100", grade: "等级", judger: "评测器", reviewed: "评测时间", summary: "评测摘要", breakdown: "问题与建议", issue: "严重问题", warning: "警告", suggestion: "建议", evidence: "证据", fix: "改进方式", deduction: "扣 {n} 分", noDeduction: "不扣分", history: "评分历史", noHistory: "暂无历史评分", failedText: "本次评测未生成可用分数。现有有效评分保持不变。", pendingText: "评测任务正在处理。完成前不会替换现有有效评分。", unratedText: "这个包还没有有效评分。发布流程继续按原有规则执行。", packageUnavailable: "暂时没有可公开的评测结果。", badge: "查看徽章", public: "公开报告", source: "来源", reportId: "报告", statusNote: "状态仅代表这个包的评测任务，不代表发布门禁结果。", tracks: "评测轨道", scan: "安全扫描", firefly: "Firefly 初筛", deep_ai: "深度 AI 评测", device_perf: "真机性能", weight: "权重", missingDefault: "未测默认 {n} 分", composite: "综合公式", modeFillMissing: "缺失轨道按默认分计入", modeRenorm: "仅按已完成轨道归一化", details: "深度评测维度与指标", dimensions: "多维打分", mathMetrics: "数理指标", craftsmanship: "巧思点评", clean: "安全", review: "待复核", infected: "已拦截",
  },
  "zh-TW": {
    back: "返回作品詳情", eyebrow: "品質評測", title: "品質報告", intro: "按發布包查看已核實的問題、改進建議、各軌道評分與評測歷史。", package: "選擇發布包", current: "目前包", target: "目標", tier: "檔位", size: "包體", status: "狀態", complete: "已完成", pending: "評測中", unrated: "待評測", failed: "評測失敗", score: "品質分", outOf: "滿分 100", grade: "等級", judger: "評測器", reviewed: "評測時間", summary: "評測摘要", breakdown: "問題與建議", issue: "嚴重問題", warning: "警告", suggestion: "建議", evidence: "證據", fix: "改進方式", deduction: "扣 {n} 分", noDeduction: "不扣分", history: "評分歷史", noHistory: "暫無歷史評分", failedText: "本次評測未生成可用分數。現有有效評分保持不變。", pendingText: "評測任務正在處理。完成前不會替換現有有效評分。", unratedText: "這個包還沒有有效評分。發布流程繼續按原有規則執行。", packageUnavailable: "暫時沒有可公開的評測結果。", badge: "查看徽章", public: "公開報告", source: "來源", reportId: "報告", statusNote: "狀態僅代表這個包的評測任務，不代表發布門禁結果。", tracks: "評測軌道", scan: "安全掃描", firefly: "Firefly 初篩", deep_ai: "深度 AI 評測", device_perf: "真機效能", weight: "權重", missingDefault: "未測預設 {n} 分", composite: "綜合公式", modeFillMissing: "缺失軌道按預設分計入", modeRenorm: "僅按已完成軌道歸一化", details: "深度評測維度與指標", dimensions: "多維打分", mathMetrics: "數理指標", craftsmanship: "巧思點評", clean: "安全", review: "待覆核", infected: "已攔截",
  },
  en: {
    back: "Back to the gizlet", eyebrow: "Quality review", title: "Quality report", intro: "Review verified findings, track scores, improvement suggestions, and scoring history for each release package.", package: "Choose a package", current: "Current package", target: "Target", tier: "Tier", size: "Package size", status: "Status", complete: "Complete", pending: "In review", unrated: "Not rated", failed: "Review failed", score: "Quality score", outOf: "out of 100", grade: "Grade", judger: "Judger", reviewed: "Reviewed", summary: "Review summary", breakdown: "Findings and suggestions", issue: "Issues", warning: "Warnings", suggestion: "Suggestions", evidence: "Evidence", fix: "How to improve", deduction: "-{n} points", noDeduction: "No deduction", history: "Review history", noHistory: "No previous reviews", failedText: "This review did not produce a usable score. The last valid score remains in effect.", pendingText: "This review is being processed. It will not replace the last valid score until it completes.", unratedText: "This package has no valid score yet. Existing publication checks continue as usual.", packageUnavailable: "No public review result is available yet.", badge: "View badge", public: "Public report", source: "Source", reportId: "Report", statusNote: "This status describes the review task for this package. It does not describe publication gates.", tracks: "Evaluation tracks", scan: "Malware scan", firefly: "Firefly", deep_ai: "Deep AI", device_perf: "Device Perf", weight: "weight", missingDefault: "default {n} if unrated", composite: "Formula", modeFillMissing: "Missing tracks use default score", modeRenorm: "Renormalized over completed tracks", details: "Deep evaluation breakdown", dimensions: "Dimensions", mathMetrics: "Quantitative metrics", craftsmanship: "Craftsmanship notes", clean: "Clean", review: "Needs review", infected: "Blocked",
  },
  ja: {
    back: "作品詳細に戻る", eyebrow: "品質レビュー", title: "品質レポート", intro: "公開パッケージごとに、確認済みの問題、トラック別スコア、改善提案、評価履歴を確認できます。", package: "パッケージを選択", current: "現在のパッケージ", target: "対象", tier: "プラン", size: "パッケージサイズ", status: "状態", complete: "完了", pending: "レビュー中", unrated: "未評価", failed: "レビュー失敗", score: "品質スコア", outOf: "100 点満点", grade: "ランク", judger: "評価器", reviewed: "評価日時", summary: "レビュー概要", breakdown: "問題と提案", issue: "重大な問題", warning: "警告", suggestion: "提案", evidence: "根拠", fix: "改善方法", deduction: "-{n} 点", noDeduction: "減点なし", history: "評価履歴", noHistory: "過去の評価はありません", failedText: "このレビューでは利用できるスコアを生成できませんでした。最後に有効だったスコアを保持します。", pendingText: "レビューを処理しています。完了するまで有効なスコアは置き換えません。", unratedText: "このパッケージには有効なスコアがまだありません。公開処理は従来のルールで続行されます。", packageUnavailable: "公開できるレビュー結果はまだありません。", badge: "バッジを見る", public: "公開レポート", source: "ソース", reportId: "レポート", statusNote: "この状態はパッケージのレビュータスクを示します。公開ゲートの状態ではありません。", tracks: "評価トラック", scan: "マルウェアスキャン", firefly: "Firefly", deep_ai: "Deep AI", device_perf: "実機性能", weight: "重み", missingDefault: "未評価時は既定 {n} 点", composite: "計算式", modeFillMissing: "未評価トラックは既定スコアを適用", modeRenorm: "完了済みトラックのみで正規化", details: "詳細評価メトリクス", dimensions: "多次元スコア", mathMetrics: "定量指標", craftsmanship: "工夫・講評", clean: "安全", review: "要確認", infected: "ブロック済",
  },
};

const copy = (lang) => COPY[lang] ?? COPY.en;
const statusKey = (pkg) => {
  const status = pkg?.status === "complete" || pkg?.status === "pending" || pkg?.status === "failed" ? pkg.status : "unrated";
  return status === "complete" && !pkg?.report ? "unrated" : status;
};
const statusText = (c, status) => c[status] ?? c.unrated;
const size = (n, lang) => {
  if (!Number.isFinite(Number(n)) || Number(n) <= 0) return "—";
  const value = Number(n);
  if (value < 1024 * 1024) return `${new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }).format(value / 1024)} KB`;
  return `${new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(value / 1024 / 1024)} MB`;
};
const date = (value, lang) => {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.valueOf()) ? String(value) : new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" }).format(parsed);
};
const replace = (text, n) => String(text ?? "").replace("{n}", String(n));
const escAttr = (value) => encodeURIComponent(String(value ?? ""));

function statusPill(c, status) {
  return html`<span class="quality-status quality-status-${status}">${statusText(c, status)}</span>`;
}

function findingsBlock(report, c) {
  const findings = Array.isArray(report?.findings) ? report.findings : [];
  const groups = ["issue", "warning", "suggestion"];
  return groups.map((severity) => {
    const rows = findings.filter((f) => f?.severity === severity);
    if (!rows.length) return "";
    return html`<section class="quality-finding-group quality-finding-${severity}">
      <h3>${c[severity]} <span>${rows.length}</span></h3>
      <ol>${rows.map((finding) => html`<li class="quality-finding">
        <div class="quality-finding-head"><code>${finding.rule ?? "—"}</code><strong>${finding.evidence ?? ""}</strong><span class="quality-deduction">${Number(finding.deduction) > 0 ? replace(c.deduction, finding.deduction) : c.noDeduction}</span></div>
        <dl><div><dt>${c.evidence}</dt><dd>${finding.evidence ?? "—"}</dd></div><div><dt>${c.fix}</dt><dd>${finding.fix ?? "—"}</dd></div></dl>
      </li>`)}</ol>
    </section>`;
  });
}

function packageLink(pkg, selected, c, lang, page, repo) {
  const status = statusKey(pkg);
  const query = `?file=${escAttr(pkg.file)}&tag=${escAttr(pkg.tag)}&revision=${escAttr(pkg.revision)}`;
  return html`<li class="quality-package${selected ? " is-selected" : ""}">
    <a href="${page}/review${query}"${selected ? raw(' aria-current="page"') : ""}>
      <span class="quality-package-name">${pkg.file || "—"}</span>
      <span class="quality-package-meta"><span>${pkg.tag || ""}</span><span>${pkg.target || c.target}</span><span>${pkg.tier || c.tier}</span><span>${size(pkg.size, lang)}</span></span>
      ${statusPill(c, status)}
    </a>
  </li>`;
}

function tracksBlock(pkg, formula, c) {
  if (!pkg?.tracks && !pkg?.scan) return "";
  const scan = pkg.scan;
  const scanVerdict = scan?.verdict === "clean" ? c.clean : scan?.verdict === "review" ? c.review : scan?.verdict === "infected" ? c.infected : c.unrated;
  const fillMissing = formula?.mode === "weighted_mean_fill_missing";
  const modeLabel = formula?.mode === "weighted_mean_renorm" ? c.modeRenorm : formula?.mode === "weighted_mean_fill_missing" ? c.modeFillMissing : "";
  const items = ["firefly", "deep_ai", "device_perf"]
    .map((key) => pkg.tracks?.[key])
    .filter(Boolean);
  return html`<section class="quality-tracks" aria-label="${c.tracks}">
    <h2>${c.tracks}</h2>
    <div class="quality-track-grid">
      <div class="quality-track-card">
        <div class="quality-track-head"><strong>${c.scan}</strong><span class="quality-status quality-status-${scan?.verdict === "clean" ? "complete" : scan?.verdict === "infected" ? "failed" : scan?.verdict === "review" ? "pending" : "unrated"}">${scanVerdict}</span></div>
        <div class="quality-track-meta"><code>${scan?.engine || "—"}</code><span>${scan?.defs_version || ""}</span></div>
      </div>
      ${items.map((tr) => {
        const st = tr.status === "complete" && !tr.report ? "unrated" : tr.status || "unrated";
        const missingScore = Number.isFinite(Number(tr.missing_score)) ? Number(tr.missing_score) : 50;
        const sc = tr.report ? `${tr.report.score} · ${tr.report.grade}` : fillMissing && tr.enabled !== false && Number(tr.weight ?? 0) > 0 ? replace(c.missingDefault, missingScore) : "—";
        const judger = tr.report?.judger_name ? tr.report.judger_name : tr.mode || "";
        return html`<div class="quality-track-card">
          <div class="quality-track-head"><strong>${c[tr.track] ?? tr.label ?? tr.track}</strong>${statusPill(c, st)}</div>
          <div class="quality-track-score"><code>${sc}</code></div>
          <div class="quality-track-meta"><span>${c.weight} ${Number(tr.weight ?? 0).toFixed(2)}</span><span>${judger}</span></div>
        </div>`;
      })}
    </div>
    ${formula?.expression ? html`<p class="quality-note"><strong>${c.composite} v${formula.version}:</strong> ${modeLabel ? html`<span>${modeLabel} · </span>` : ""}<code>${formula.expression}</code></p>` : ""}
  </section>`;
}

function formatMetricValue(v) {
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : v.toFixed(2);
  if (typeof v === "string" || typeof v === "boolean") return String(v);
  if (v && typeof v === "object" && !Array.isArray(v) && typeof v.score === "number") {
    return v.note ? `${v.score} · ${v.note}` : String(v.score);
  }
  return JSON.stringify(v);
}

function trackDetailsBlock(pkg, c) {
  const entries = pkg?.tracks
    ? ["deep_ai", "device_perf", "firefly"]
        .map((key) => pkg.tracks[key])
        .filter((tr) => tr?.report?.details)
    : [];
  if (!entries.length) return "";
  return html`<section class="quality-details">
    <h2>${c.details}</h2>
    ${entries.map((tr) => {
      const d = tr.report.details;
      const dims = d.dimensions && typeof d.dimensions === "object" ? Object.entries(d.dimensions) : [];
      const metrics = d.math_metrics && typeof d.math_metrics === "object" ? Object.entries(d.math_metrics) : [];
      const craft = d.craftsmanship;
      return html`<div class="quality-track-details">
        <h3>${c[tr.track] ?? tr.label ?? tr.track}${tr.report.judger_name ? ` · ${tr.report.judger_name}` : ""}</h3>
        ${dims.length ? html`<dl class="quality-facts"><div><dt>${c.dimensions}</dt><dd>${dims.map(([k, v]) => html`<span><code>${k}</code>: ${formatMetricValue(v)} </span>`)}</dd></div></dl>` : ""}
        ${metrics.length ? html`<dl class="quality-facts"><div><dt>${c.mathMetrics}</dt><dd>${metrics.map(([k, v]) => html`<span><code>${k}</code>: ${formatMetricValue(v)} </span>`)}</dd></div></dl>` : ""}
        ${craft != null ? html`<p class="quality-note"><strong>${c.craftsmanship}:</strong> ${Array.isArray(craft) ? craft.map((x) => formatMetricValue(x)).join(" · ") : formatMetricValue(craft)}</p>` : ""}
      </div>`;
    })}
  </section>`;
}

function allTrackFindings(pkg, report, c) {
  const trackEntries = pkg?.tracks
    ? ["firefly", "deep_ai", "device_perf"]
        .map((key) => pkg.tracks[key])
        .filter((tr) => tr?.report && Array.isArray(tr.report.findings) && tr.report.findings.length > 0)
    : [];
  if (!trackEntries.length) return findingsBlock(report, c);
  return trackEntries.map((tr) => html`<div class="quality-track-findings"><h3>${c[tr.track] ?? tr.label ?? tr.track} · ${tr.report.score ?? "—"} (${tr.report.grade || "—"})</h3>${findingsBlock(tr.report, c)}</div>`);
}

function reportMain(pkg, c, lang, repo, formula) {
  const status = statusKey(pkg);
  const report = pkg.report ?? null;
  const composite = pkg.composite ?? null;
  if (!report && !composite) return html`${tracksBlock(pkg, formula, c)}<section class="quality-state quality-state-${status}" aria-live="polite">
    <div class="quality-state-mark" aria-hidden="true">${status === "failed" ? "!" : status === "pending" ? "…" : "○"}</div>
    <h2>${statusText(c, status)}</h2>
    <p>${status === "failed" ? c.failedText : status === "pending" ? c.pendingText : c.unratedText}</p>
    <p class="quality-note">${c.statusNote}</p>
  </section>`;
  const score = Math.max(0, Math.min(100, Number(composite?.score ?? report?.score) || 0));
  const grade = composite?.grade ?? report?.grade ?? "—";
  const trackFindingCount = pkg?.tracks
    ? ["firefly", "deep_ai", "device_perf"].reduce((acc, key) => acc + (Array.isArray(pkg.tracks[key]?.report?.findings) ? pkg.tracks[key].report.findings.length : 0), 0)
    : (Array.isArray(report?.findings) ? report.findings.length : 0);
  return html`<section class="quality-result" aria-labelledby="quality-score-title">
    <div class="quality-result-top">
      <div class="quality-score" data-score="${score}"><span class="quality-score-number">${score}</span><span>${c.outOf}</span></div>
      <div class="quality-summary"><p class="quality-overline" id="quality-score-title">${c.score} · ${grade}</p><h2>${report?.summary || "—"}</h2><p>${trackFindingCount ? `${trackFindingCount} ${c.breakdown.toLowerCase()}` : c.noDeduction}</p></div>
    </div>
    ${tracksBlock(pkg, formula, c)}
    ${trackDetailsBlock(pkg, c)}
    <dl class="quality-facts"><div><dt>${c.grade}</dt><dd>${grade}</dd></div><div><dt>${c.judger}</dt><dd>${report?.judger_name || "—"} <code>${report?.judger_version || "—"}</code></dd></div><div><dt>${c.reviewed}</dt><dd>${date(report?.created_at, lang)}</dd></div><div><dt>${c.reportId}</dt><dd><code>${report?.id || "—"}</code></dd></div></dl>
    <div class="quality-breakdown"><div class="quality-section-title"><h2>${c.breakdown}</h2><a class="quality-badge-link" href="/api/v1/gizlets/${repo ?? ""}/review.svg?file=${escAttr(pkg.file)}&tag=${escAttr(pkg.tag)}&revision=${escAttr(pkg.revision)}">${c.badge}</a></div>${allTrackFindings(pkg, report, c)}</div>
  </section>`;
}

function historyBlock(pkg, c, lang) {
  const history = Array.isArray(pkg.history) ? pkg.history : [];
  if (!history.length) return html`<section class="quality-history"><h2>${c.history}</h2><p class="quality-note">${c.noHistory}</p></section>`;
  return html`<section class="quality-history"><h2>${c.history}</h2><ol>${history.map((report) => html`<li><div><strong>${report.score ?? "—"} / 100 · ${report.grade || "—"}</strong><small>${report.judger_name || "—"} · ${report.judger_version || "—"}</small></div><time datetime="${report.created_at || ""}">${date(report.created_at, lang)}</time></li>`)}</ol></section>`;
}

export const title = (d, t, lang) => `${d?.name || "Gizlet"} · ${copy(lang).title}`;
export const description = (d, t, lang) => copy(lang).intro;
export const styles = () => [];

export function render(d, { lang, search }) {
  const c = copy(lang);
  const packages = Array.isArray(d?.packages) ? d.packages : [];
  const queryParams = new URLSearchParams(search || "");
  const selectedFile = queryParams.get("file");
  const selectedTag = queryParams.get("tag");
  const selectedRevision = queryParams.get("revision");
  const selected = packages.find((pkg) => pkg.file === selectedFile && (!selectedTag || pkg.tag === selectedTag) && (!selectedRevision || String(pkg.revision) === selectedRevision)) ?? packages[0] ?? null;
  const page = d?.page || `/github.com/${d?.repo || ""}`;
  const selectedIndex = selected ? Math.max(0, packages.indexOf(selected)) : -1;
  return html`<section class="band quality-band"><div class="wrap quality-hero">
    <a class="back" href="${page}">← ${c.back}</a><p class="kicker">${c.eyebrow}</p><h1 class="display">${d?.name || "Gizlet"}</h1><p class="quality-lede">${c.intro}</p>
    <p class="quality-repo"><code>${d?.repo || "—"}</code><span>${selected?.tag || d?.tag || "—"}</span><span>${packages.length ? `${selectedIndex + 1} / ${packages.length}` : ""}</span></p>
  </div></section>
  <div class="wrap quality-page" data-quality-report data-repo="${d?.repo || ""}" data-page="${page}" data-file="${selected?.file || ""}">
    <div class="quality-package-bar"><div><p class="kicker">${c.package}</p><h2>${selected?.file || c.packageUnavailable}</h2></div>${selected ? html`<div class="quality-package-current">${c.current} · ${statusPill(c, statusKey(selected))}</div>` : ""}</div>
    ${packages.length ? html`<div class="quality-layout"><div class="quality-main">${reportMain(selected, c, lang, d?.repo, d?.formula)}</div><aside class="quality-side">${historyBlock(selected, c, lang)}<section class="quality-source"><h2>${c.source}</h2><dl><div><dt>${c.target}</dt><dd>${selected.target || "—"}</dd></div><div><dt>${c.tier}</dt><dd>${selected.tier || "—"}</dd></div><div><dt>${c.size}</dt><dd>${size(selected.size, lang)}</dd></div><div><dt>${c.status}</dt><dd>${statusPill(c, statusKey(selected))}</dd></div></dl></section></aside></div><section class="quality-packages"><h2>${c.package}</h2><ul>${packages.map((pkg) => packageLink(pkg, pkg === selected, c, lang, page, d?.repo))}</ul></section>` : html`<section class="quality-state quality-state-unrated"><div class="quality-state-mark" aria-hidden="true">○</div><h2>${c.packageUnavailable}</h2><p>${c.unratedText}</p></section>`}
  </div>`;
}
