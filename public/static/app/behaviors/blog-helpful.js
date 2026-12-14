// Blog post helpful button (views/post.js): loads the signed-in reader's state, toggles
// /api/v1/me/blog/helpful/<slug>, prompts signed-out readers to sign in (remembering their pending
// mark across the sign-in redirect), and bursts confetti when a post is marked helpful.
import { fmt } from "../auth.js";
import { router } from "../nav.js";
import { play } from "../sfx.js";
import { strings } from "../client.js";
import { plural } from "../text.js";

// The post a sign-in from the dialog is for. localStorage, since an email sign-up link opens in
// another tab; kept as long as that link works.
const PENDING_KEY = "gizlet.blogHelpful";
const PENDING_FOR = 24 * 60 * 60 * 1000;
const CONFETTI_COLORS = ["#2b45ff", "#ffd23a", "#ff6b57", "#2fd39a", "#5cc6ff", "#ff8bc6"];

function rememberHelpful(slug) {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify({ slug, at: Date.now() }));
  } catch {
    // No storage: after signing in, the reader presses the button again.
  }
}

/** The post this browser was signing in to mark helpful, if it is `slug`; forgotten either way. */
function takePendingHelpful(slug) {
  try {
    const p = JSON.parse(localStorage.getItem(PENDING_KEY) ?? "null");
    localStorage.removeItem(PENDING_KEY);
    return p?.slug === slug && Date.now() - p.at < PENDING_FOR;
  } catch {
    return false;
  }
}

const api = (path, init = {}) => fetch(path, { credentials: "same-origin", cache: "no-store", ...init });

/** Burst confetti ribbons, dots and sparkles from `button` on a full-viewport canvas (zero inline styles). */
function celebrate(button, signal) {
  if (signal.aborted || matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  document.querySelector("canvas.confetti-burst")?.remove();
  const canvas = document.createElement("canvas");
  canvas.className = "confetti-burst";
  canvas.setAttribute("aria-hidden", "true");
  document.body.append(canvas);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    canvas.remove();
    return null;
  }
  const dpr = Math.min(devicePixelRatio || 1, 2);
  let width = Math.max(1, innerWidth);
  let height = Math.max(1, innerHeight);
  const resize = () => {
    width = Math.max(1, innerWidth);
    height = Math.max(1, innerHeight);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();

  const rect = button.getBoundingClientRect();
  const originX = Math.min(Math.max(rect.left + rect.width / 2, 24), width - 24);
  const originY = Math.min(Math.max(rect.top + rect.height / 2, 24), height - 24);
  const spread = Math.min(rect.width * 0.4, 48);

  const particles = [];
  for (let i = 0; i < 48; i++) {
    const sparkle = i >= 34;
    const angle = sparkle
      ? (-168 + Math.random() * 156) * (Math.PI / 180)
      : (-150 + Math.random() * 120) * (Math.PI / 180);
    const speed = sparkle ? 210 + Math.random() * 290 : 300 + Math.random() * 360;
    const shape = sparkle ? (i % 2 === 0 ? "star" : "circle") : i % 4 === 0 ? "circle" : "ribbon";
    particles.push({
      x: originX + (Math.random() - 0.5) * spread,
      y: originY + (Math.random() - 0.5) * 10,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 60,
      size: shape === "ribbon" ? 7.5 + Math.random() * 5 : 4.5 + Math.random() * 3.5,
      shape,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 11,
      tilt: Math.random() * Math.PI * 2,
      tiltSpeed: 5 + Math.random() * 7,
      sway: 20 + Math.random() * 28,
      swayPhase: Math.random() * Math.PI * 2,
      swaySpeed: 4 + Math.random() * 4,
      life: 0,
      maxLife: 1.15 + Math.random() * 0.5,
    });
  }

  let raf = 0;
  let last = performance.now();
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(raf);
    removeEventListener("resize", resize);
    canvas.remove();
  };
  addEventListener("resize", resize, { passive: true });
  signal.addEventListener("abort", stop, { once: true });

  const frame = (now) => {
    if (stopped || !canvas.isConnected) return stop();
    const dt = Math.min(Math.max((now - last) / 1000, 0), 0.05);
    last = now;
    ctx.clearRect(0, 0, width, height);
    let alive = 0;
    const drag = Math.pow(0.955, dt * 60);
    for (const p of particles) {
      p.life += dt;
      if (p.life >= p.maxLife) continue;
      alive++;
      p.vx *= drag;
      p.vy = p.vy * drag + 680 * dt;
      p.swayPhase += p.swaySpeed * dt;
      p.x += (p.vx + Math.sin(p.swayPhase) * p.sway) * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt;
      p.tilt += p.tiltSpeed * dt;
      const progress = p.life / p.maxLife;
      ctx.save();
      ctx.globalAlpha = progress > 0.65 ? Math.max(0, 1 - (progress - 0.65) / 0.35) : 1;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.fillStyle = p.color;
      if (p.shape === "ribbon") {
        ctx.scale(1, Math.max(0.22, Math.abs(Math.cos(p.tilt))));
        ctx.fillRect(-p.size * 0.55, -p.size * 0.28, p.size * 1.1, p.size * 0.56);
      } else if (p.shape === "circle") {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.44, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const r = p.size * 0.68;
        const inner = r * 0.32;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const rad = k % 2 === 0 ? r : inner;
          const a = (k * Math.PI) / 4;
          if (k === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
          else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    if (alive > 0) raf = requestAnimationFrame(frame);
    else stop();
  };
  raf = requestAnimationFrame(frame);
  return stop;
}

export async function mount(root, signal) {
  const section = root.querySelector("#blog-helpful");
  const button = section?.querySelector("button.helpful-btn[data-helpful]");
  if (!section || !button) return;
  const slug = button.dataset.helpful;
  const prompt = section.querySelector(".blog-helpful-prompt");
  const status = section.querySelector(".blog-helpful-status");
  const countEl = button.querySelector(".helpful-n");
  const dialog = root.querySelector("#blog-helpful-signin");
  const lang = document.documentElement.lang || "en";
  const numbers = new Intl.NumberFormat(lang);
  const { blog } = await strings();
  if (signal.aborted) return;
  const t = blog.post;

  let helpful = false;
  let count = Number(button.dataset.count) || 0;
  let submitting = false;
  let stopBurst = null;

  const say = (text) => {
    if (status) status.textContent = text;
  };

  function paint(nextHelpful, nextCount) {
    helpful = nextHelpful;
    count = nextCount;
    button.setAttribute("aria-pressed", String(helpful));
    button.dataset.count = String(count);
    if (countEl) countEl.textContent = numbers.format(count);
    button.title = plural(lang, t.helpfulCount, count);
    if (prompt) prompt.textContent = helpful ? t.helpfulThanks : t.helpfulPrompt;
  }

  function askToSignIn() {
    const back = new URLSearchParams(location.search);
    back.set("helpful", "1");
    const next = `${location.pathname}?${back}#blog-helpful`;
    const href = `/login?next=${encodeURIComponent(next)}`;
    if (!dialog) {
      rememberHelpful(slug);
      return void router.navigate(href);
    }
    const link = dialog.querySelector("a");
    if (link) link.href = href;
    dialog.showModal();
  }

  dialog?.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  }, { signal });
  dialog?.querySelector("a")?.addEventListener("click", () => {
    rememberHelpful(slug);
    dialog.close();
  }, { signal });

  const params = new URLSearchParams(location.search);
  const asked = params.get("helpful");
  const pending = asked !== null && takePendingHelpful(slug);
  if (asked !== null) {
    params.delete("helpful");
    history.replaceState(history.state, "", `${location.pathname}${params.size ? `?${params}` : ""}${location.hash}`);
  }

  let stateRequest;
  function loadState() {
    if (stateRequest) return stateRequest;
    stateRequest = api(`/api/v1/me/blog/helpful/${encodeURIComponent(slug)}`)
      .then(async (res) => {
        if (signal.aborted) return "aborted";
        if (res.status === 401) return "signedOut";
        if (res.status === 404) return "gone";
        if (!res.ok) return "unavailable";
        const data = await res.json();
        if (!signal.aborted) paint(Boolean(data.helpful), Number(data.helpful_count) || 0);
        return "signedIn";
      })
      .catch(() => "unavailable")
      .finally(() => {
        stateRequest = undefined;
      });
    return stateRequest;
  }
  let session = loadState();

  async function toggle(nextHelpful) {
    if (submitting || signal.aborted) return;
    submitting = true;
    button.disabled = true;
    say("");
    try {
      const res = await api(`/api/v1/me/blog/helpful/${encodeURIComponent(slug)}`, { method: nextHelpful ? "PUT" : "DELETE" });
      if (signal.aborted) return;
      if (res.status === 401) {
        session = Promise.resolve("signedOut");
        return askToSignIn();
      }
      if (res.status === 404) return say(t.helpfulGone);
      if (!res.ok) return say(fmt(t.helpfulFailed, { status: res.status }));
      const saved = await res.json();
      if (signal.aborted) return;
      paint(Boolean(saved.helpful), Number(saved.helpful_count) || 0);
      play(saved.helpful ? "like" : "unlike");
      if (saved.helpful) {
        button.classList.remove("pop");
        void button.offsetWidth;
        button.classList.add("pop");
        stopBurst?.();
        stopBurst = celebrate(button, signal);
      }
    } catch {
      if (!signal.aborted) say(fmt(t.helpfulFailed, { status: 0 }));
    } finally {
      submitting = false;
      button.disabled = false;
    }
  }

  button.addEventListener("click", async () => {
    let current = await session;
    if (signal.aborted) return;
    if (current === "unavailable") {
      session = loadState();
      current = await session;
      if (signal.aborted) return;
    }
    if (current === "signedOut") return askToSignIn();
    if (current === "gone") return say(t.helpfulGone);
    if (current !== "signedIn") return say(fmt(t.helpfulFailed, { status: 0 }));
    void toggle(!helpful);
  }, { signal });

  session.then((current) => {
    if (!signal.aborted && current === "signedIn" && pending && !helpful) void toggle(true);
  });
}
