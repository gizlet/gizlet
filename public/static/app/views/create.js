// Create, gizlet.io/create: how a newcomer makes a game or app with an AI buddy, beside Flash in the
// header. The sentence to send comes first, then four short steps; what only some people need (a
// Gizlet account, publishing with buttons, GitHub) is folded below, each at its own #id, which
// behaviors/details-target.js opens.
//
// The buddy follows the Gizlet skill (github.com/gizlet/skill). Step 3 is its route that needs no
// GitHub, publishing from this computer (skills/gizlet-dev/references/release-local.md): the user
// signs in to gizlet.io and allows publishing. Its release-local.md sends users without an account
// to #account.
import { html } from "../html.js";
import { rich } from "../text.js";
import { copyButton, icon } from "../ui.js";

export const wide = true;

export const title = (d, t) => `${t.create.title} · Gizlet`;

/** The folded help, in order; each id is its address on the page (/create#account). */
const HELP = ["account", "buttons", "github"];

export function render(d, ctx) {
  const t = ctx.t.create;
  const help = (id) => {
    const h = t.help[id];
    return html`<details class="manual" id="${id}">
    <summary>${icon("caret-down")} ${h.title}</summary>
    ${h.steps.length ? html`<ol>${h.steps.map((s) => html`<li>${rich(s)}</li>`)}</ol>` : ""}
    ${h.text.map((p) => html`<p>${rich(p)}</p>`)}
  </details>`;
  };

  return html`<section class="band create-band">
  <div class="wrap">
    <h1 class="display">${t.title}</h1>
    <p class="lede">${t.lede}</p>
    <div class="cmd create-prompt">
      <div class="cmd-head"><span>${t.promptLabel}</span>${copyButton(t.prompt, ctx.t.devices.copy, ctx.t.devices.copied)}</div>
      <pre><code>${t.prompt}</code></pre>
    </div>
  </div>
</section>

<div class="wrap create-page">
<ol class="create-steps" aria-label="${t.stepsLabel}">
  ${t.steps.map((s, i) => html`<li><span class="num">${i + 1}</span><h2>${s.title}</h2>${s.text.map((p) => html`<p>${rich(p)}</p>`)}</li>`)}
</ol>
<section class="create-help" aria-labelledby="create-help-title">
  <h2 id="create-help-title" class="section-title">${t.helpTitle}</h2>
  ${HELP.map(help)}
</section>
</div>`;
}
