// Create, gizlet.io/create: five steps from an AI buddy to a game or app on a handheld, beside Flash
// in the header. Each step is at its own #step-N, and behaviors/flash-steps.js shows one at a time as
// on a handheld's guide (views/handheld.js); without it they follow one another.
//
// The buddy follows the Gizlet skill (github.com/gizlet/skill), so steps 3 and 4 say what its
// skills/gizlet-dev/references/release.md has it ask for: GitHub sign-up in the browser, then
// `github-ready.sh --login` in a terminal and its one-time code. GitHub's pages and the terminal are
// drawn here in English, as they are, with captions in the page's language.
import { html, raw } from "../html.js";
import { rich } from "../text.js";
import { copyButton, icon } from "../ui.js";

export const wide = true;

export const title = (d, t) => `${t.create.title} · Gizlet`;

/** A browser window or the terminal, drawn: its address bar, `body`, and what to do there below it. */
const screen = (n, caption, address, body, cls = "") => html`<figure class="mock">
  <div class="mock-screen${cls}" aria-hidden="true">
    <div class="mock-bar"><i></i><span>${address}</span></div>
    ${body}
  </div>
  <figcaption><span class="num">${n}</span><span>${caption}</span></figcaption>
</figure>`;

const field = (label) => html`<b class="mock-label">${label}</b><span class="mock-field"></span>`;
const boxes = (chars) => html`<span class="mock-code">${[...chars].map((ch) => (ch === "-" ? raw('<i class="dash">-</i>') : html`<i>${ch}</i>`))}</span>`;

/** GitHub's sign-up: the form, the puzzle, the emailed code, signing in. */
const signupScreens = (shots) => html`<div class="mocks">
  ${screen(1, shots[0], "github.com/signup", html`${field("Email")}${field("Password")}${field("Username")}${field("Your Country/Region")}<span class="mock-btn hit">Continue</span>`)}
  ${screen(2, shots[1], "github.com/signup", html`<span class="mock-puzzle">${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (i === 2 ? raw('<i class="on"></i>') : raw("<i></i>")))}</span><span class="mock-btn">Submit</span>`)}
  ${screen(3, shots[2], "github.com/signup", html`<span class="mock-icon">${icon("envelope-simple")}</span>${boxes("        ")}<span class="mock-btn">Continue</span>`)}
  ${screen(4, shots[3], "github.com/login", html`${field("Username or email address")}${field("Password")}<span class="mock-btn">Sign in</span>`)}
</div>`;

/** The device flow: the terminal's prompts and code, then GitHub's three pages. */
const connectScreens = (shots) => html`<div class="mocks two">
  ${screen(1, shots[0], "Terminal", raw(`<pre>$ bash …/scripts/github-ready.sh --login
<span class="q">?</span> Authenticate Git with your GitHub credentials? <b>Yes</b>
<span class="w">!</span> One-time code (<b>ABCD-1234</b>) copied to clipboard
Press Enter to open https://github.com/login/device in your browser...</pre>`), " term")}
  ${screen(2, shots[1], "github.com/login/device", html`<b class="mock-title">Device Activation</b>${boxes("ABCD-1234")}<span class="mock-btn hit">Continue</span>`)}
  ${screen(3, shots[2], "github.com/login/device", html`<b class="mock-title">Authorize GitHub CLI</b><span class="mock-lines"><i></i><i></i><i></i></span><span class="mock-btn hit">Authorize github</span>`)}
  ${screen(4, shots[3], "github.com/login/device", html`<span class="mock-ok">${icon("check")}</span><b class="mock-title">Congratulations, you're all set!</b>`)}
</div>`;

export function render(d, ctx) {
  const t = ctx.t.create;
  const s = t.steps;
  const list = (items) => html`<ol class="card-steps">${items.map((item) => html`<li><p>${rich(item)}</p></li>`)}</ol>`;
  const aside = (...notes) => html`<div class="flash-aside">${notes.map((n) => html`<div class="${n.warn ? "warn" : ""}"><h3>${n.title}</h3><p>${rich(n.text)}</p></div>`)}</div>`;

  const step = (n, part, body) => html`<li id="step-${n}" class="flow-step">
    <h2 class="section-title"><span class="num">${n}</span>${part.title}</h2>
    <p class="lede">${rich(part.lede)}</p>
    ${body}
    <nav class="flow-nav" aria-label="${t.flowLabel}">
      ${n > 1 ? html`<a class="flow-back" href="#step-${n - 1}">${icon("arrow-left")} ${t.previous}</a>` : ""}
      ${n < t.flow.length ? html`<a class="btn cobalt" href="#step-${n + 1}">${t.next(t.flow[n].name)} ${icon("arrow-right")}</a>` : ""}
    </nav>
  </li>`;

  const prompt = html`<div class="cmd create-prompt">
    <div class="cmd-head"><span>${s.sentence.promptLabel}</span>${copyButton(s.sentence.prompt, ctx.t.devices.copy, ctx.t.devices.copied)}</div>
    <pre><code>${s.sentence.prompt}</code></pre>
  </div>`;

  return html`<section class="band install-band">
  <div class="wrap">
    <h1 class="display">${t.title}</h1>
    <p class="lede">${t.lede}</p>
    <ol class="flow-steps five" aria-label="${t.flowLabel}">${t.flow.map((f, i) => html`<li><a class="flow-link" href="#step-${i + 1}"${i === 0 ? raw(' aria-current="step"') : ""}><span class="num">${i + 1}</span><span class="txt"><b>${f.name}</b><small>${f.hint}</small></span></a></li>`)}</ol>
  </div>
</section>

<div class="wrap device-page create-page">
<ol class="flash-flow">
  ${step(1, s.buddy, html`${list(s.buddy.items)}${aside(s.buddy.tip)}`)}
  ${step(2, s.sentence, html`${prompt}${list(s.sentence.items)}${aside(s.sentence.more)}`)}
  ${step(3, s.signup, html`${list(s.signup.items)}${signupScreens(s.signup.shots)}${aside(s.signup.tip, { ...s.signup.warning, warn: true })}`)}
  ${step(4, s.connect, html`${list(s.connect.items)}${connectScreens(s.connect.shots)}${aside(s.connect.note)}`)}
  ${step(5, s.publish, html`${list(s.publish.items)}${aside(s.publish.flash)}
    <div class="flow-done">
      <p><b>${s.publish.doneTitle}</b> ${s.publish.doneText}</p>
      <a class="btn sun" href="/blog/publish-to-store">${s.publish.doneLink} ${icon("arrow-right")}</a>
    </div>`)}
</ol>
</div>`;
}
