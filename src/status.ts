import { html } from "hono/html";
import type { Env } from "./env";

const API = "https://api.globalping.io/v1/measurements";
const HOSTS = ["gizlet.io", "sites.gizlet.io", "gizlet.cc"];
const PROBES = [{ country: "CN", limit: 2 }, { country: "JP", limit: 1 }, { country: "US", limit: 1 }];
const ENDPOINT = "/api/v1/os/releases/latest";
const INTERVAL = 600;
const HOUR = 3600;

interface Measurement {
  status: string;
  results: {
    probe: { country: string; city: string; asn: number };
    result: { statusCode?: number; timings?: { total?: number } };
  }[];
}

async function sample(host: string, headers: Headers): Promise<Measurement["results"]> {
  const created = await fetch(API, {
    method: "POST",
    headers,
    signal: AbortSignal.timeout(5000),
    body: JSON.stringify({
      type: "http", target: host, locations: PROBES,
      measurementOptions: { protocol: "HTTPS", request: { method: "GET", path: ENDPOINT } },
    }),
  });
  if (!created.ok) throw new Error(`Globalping refused ${host} (HTTP ${created.status})`);
  const { id } = await created.json<{ id: string }>();
  for (let attempt = 0; attempt < 11; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    const response = await fetch(`${API}/${encodeURIComponent(id)}`, { headers, signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`Globalping read failed for ${host} (HTTP ${response.status})`);
    const measurement = await response.json<Measurement>();
    if (measurement.status === "finished") return measurement.results;
  }
  throw new Error(`Globalping timed out for ${host}`);
}

export async function recordStatus(env: Pick<Env, "DB" | "GLOBALPING_TOKEN">, time: number) {
  const bucket = Math.floor(time / 1000 / INTERVAL) * INTERVAL;
  const headers = new Headers({
    "content-type": "application/json",
    "user-agent": "Gizlet Status (+https://gizlet.io/status)",
  });
  if (env.GLOBALPING_TOKEN) headers.set("authorization", `Bearer ${env.GLOBALPING_TOKEN}`);

  const results = await Promise.allSettled(HOSTS.map(async (host) => {
    const probes = await sample(host, headers);
    if (!probes.length) return;
    const insert = env.DB.prepare(`INSERT OR IGNORE INTO status_probes
      (bucket, host, country, probe, city, asn, http_status, latency_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    await env.DB.batch(probes.map(({ probe, result }, index) => insert.bind(
      bucket, host, probe.country, index, probe.city, probe.asn,
      result.statusCode ?? null, result.timings?.total ?? null,
    )));
  }));
  await env.DB.prepare("DELETE FROM status_probes WHERE bucket < ?").bind(bucket - 24 * 7 * HOUR).run();
  const failures = results.flatMap((result) => result.status === "rejected" ? [result.reason] : []);
  if (failures.length) throw new AggregateError(failures, "Gizlet status probes failed");
}

interface ProbeRow {
  bucket: number;
  host: string;
  country: string;
  city: string;
  asn: number;
  http_status: number | null;
  latency_ms: number | null;
}

const healthy = (result: ProbeRow) => result.http_status === 200;

function health(samples: ProbeRow[], expected = 0) {
  if (!samples.length) return "unknown";
  if (samples.every(healthy)) return samples.length < expected ? "partial" : "available";
  return samples.some(healthy) ? "partial" : "unavailable";
}

const COPY = {
  en: {
    title: "Gizlet status", intro: "External probes check the OS release API every 10 minutes.",
    regions: ["Mainland China", "Japan", "United States"],
    states: { available: "Available", partial: "Partial", unavailable: "Unavailable", unknown: "No data" },
    history: "Past 24 hours", updated: "Last sample", probes: "Successful probes", latency: "Response time",
  },
  zh: {
    title: "Gizlet 服务状态", intro: "外部探针每 10 分钟检查一次 OS 发布接口。",
    regions: ["中国大陆", "日本", "美国"],
    states: { available: "可用", partial: "部分可用", unavailable: "不可用", unknown: "暂无数据" },
    history: "过去 24 小时", updated: "最近探测", probes: "成功探测", latency: "响应时间",
  },
};

export async function statusPage(db: D1Database, locale: string, now = Date.now()) {
  const lang = locale.startsWith("zh") ? "zh" : "en";
  const text = COPY[lang];
  const second = Math.floor(now / 1000);
  const currentHour = Math.floor(second / HOUR) * HOUR;
  const start = currentHour - 23 * HOUR;
  const { results } = await db.prepare(`SELECT bucket, host, country, city, asn, http_status, latency_ms
    FROM status_probes WHERE bucket >= ? ORDER BY bucket DESC`).bind(start).all<ProbeRow>();
  const format = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short", timeZone: "UTC" });
  const timeLabel = (timestamp: number) => `${format.format(timestamp * 1000)} UTC`;

  return html`<section class="status-page">
    <h1 class="display">${text.title}</h1>
    <p class="lede">${text.intro}</p>
    <div class="status-key">
      <strong>${text.history}</strong>
      ${Object.entries(text.states).map(([state, label]) => html`<span class="status-indicator status-${state}">${label}</span>`)}
    </div>
    ${HOSTS.map((host) => html`<section class="status-host" aria-label="${host}">
      <h2>${host}</h2>
      ${PROBES.map(({ country, limit }, index) => {
        const history = results.filter((row) => row.host === host && row.country === country);
        const last = history[0]?.bucket;
        const latest = last !== undefined && second - last <= 2 * INTERVAL
          ? history.filter((row) => row.bucket === last) : [];
        const status = health(latest, limit);
        return html`<article class="status-region">
          <h3>${text.regions[index]}</h3>
          <p class="status-indicator status-${status}">${text.states[status]}</p>
          <p class="status-detail">${text.updated} ${last === undefined ? "—" : timeLabel(last)}</p>
          ${latest.length ? html`<p class="status-detail">${text.probes} ${latest.filter(healthy).length}/${latest.length}
            ${latest.filter((row) => healthy(row) && row.latency_ms !== null)
              .map((row) => html`<span title="${text.latency} · AS${row.asn}">${row.city} ${row.latency_ms} ms</span>`)}</p>` : ""}
          <ol class="status-history" aria-label="${text.history}">${Array.from({ length: 24 }, (_, hour) => {
            const from = start + hour * HOUR;
            const samples = history.filter((row) => from <= row.bucket && row.bucket < from + HOUR);
            const state = health(samples);
            const label = `${timeLabel(from)} · ${text.states[state]}`;
            return html`<li class="status-${state}" title="${label}" aria-label="${label}"></li>`;
          })}</ol>
        </article>`;
      })}
    </section>`)}
  </section>`;
}
