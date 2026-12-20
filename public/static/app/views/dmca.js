import { html } from "../html.js";
import { rich } from "../text.js";
import { copyButton, icon } from "../ui.js";

export const wide = true;

export const title = (_d, t) => `${t.dmca.heading} · Gizlet`;

export function render({ contactEmail }, { t }) {
  const policy = t.dmca;
  return html`<section class="band">
  <div class="wrap dmca-intro">
    <h1 class="display">${policy.heading}</h1>
    <p class="lede">${policy.lede}</p>
    <p class="lede">${policy.mission}</p>
  </div>
</section>
<div class="wrap dmca-page">
  <section class="acct-card" id="copyright-contact">
    <h2>${policy.agentTitle}</h2>
    <p>${policy.agentText}</p>
    <div>
      <p>${policy.reportIntro}</p>
      <ul>${policy.reportItems.map((item) => html`<li>${item}</li>`)}</ul>
    </div>
    <p><strong>${policy.responseTime}</strong> ${policy.remedy}</p>
    <div class="btns">
      <a class="btn" href="mailto:${contactEmail}">${icon("envelope-simple")}${contactEmail}</a>
      ${copyButton(contactEmail, t.devices.copy, t.devices.copied)}
    </div>
  </section>
  <div class="prose">
    <h2 id="game-compatibility">${policy.compatibilityTitle}</h2>
    <p>${policy.gameInfo}</p>
    <p>${policy.localData(t.share.localAssetsRequired)}</p>
    <h2>${policy.rightsTitle}</h2>
    <p>${policy.ownership}</p>
    <p>${policy.independence}</p>
    <p><a href="#copyright-contact">${policy.reportLink}</a></p>
    <h2>${policy.isolationTitle}</h2>
    <p>${policy.isolationText}</p>
    <h2>${policy.noticeTitle}</h2>
    <p>${policy.noticeIntro}</p>
    <ol>${policy.noticeItems.map((item) => html`<li>${rich(item)}</li>`)}</ol>
    <h2>${policy.counterTitle}</h2>
    <p>${policy.counterIntro}</p>
    <ol>${policy.counterItems.map((item) => html`<li>${rich(item)}</li>`)}</ol>
    <h2>${policy.repeatTitle}</h2>
    <p>${policy.repeatText}</p>
  </div>
</div>`;
}
