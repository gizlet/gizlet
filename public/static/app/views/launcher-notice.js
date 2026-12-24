import { html } from "../html.js";
import { DEFAULT_LOCALE, matchLocale } from "../locales.js";
import { icon } from "../ui.js";
import { launcherMessages } from "./launcher-notice-messages.js";

// The Worker supplies its contact address only on /dmca. The unit test checks this against src/dmca.ts.
const contactEmail = "dmca@gizlet.io";
const emulatorPlatforms = new Set([
  "nes", "snes", "gb", "gbc", "gba", "pce", "wswan", "psp", "dc", "naomi", "atomiswave",
  "fbneo", "neogeo", "mame",
  "md", "sms", "gg", "sega32x", "segacd", "saturn",
  "psx", "n64", "nds",
  "atari2600", "lynx", "ngp", "msx", "vb", "gw", "pico8",
  "dos", "j2me", "openbor", "easyrpg",
]);

/** Shared by the selected platform on Explore, a game's full page and its quick sheet. */
export function launcherNotice(platform, t, lang) {
  if (!emulatorPlatforms.has(platform)) return "";
  const locale = matchLocale(lang) ?? DEFAULT_LOCALE;
  const m = launcherMessages[locale];
  const [before, after] = m.request.split("{email}");
  return html`<aside class="launcher-note" role="note" aria-label="${m.label}">
    <div class="note-body">
      <p class="note-title"><strong>${t.home.sections.featured}</strong>${m.featured}</p>
      <p class="note-rights">
        <span class="note-all"><strong>${t.community.explore.all}</strong>${m.all}</span>
        <span class="note-request">
          <span class="note-small">${m.compact}</span>
          <span class="note-wide">${before}</span><a href="mailto:${contactEmail}">${contactEmail}</a><span class="note-wide">${after}</span>
        </span>
      </p>
      <a class="note-policy" href="/dmca?lang=${locale}#copyright-contact" target="_blank" rel="noopener noreferrer">
        <span class="note-wide">${m.policy}</span><span class="note-small">${m.shortPolicy}</span>${icon("arrow-square-out")}
      </a>
    </div>
  </aside>`;
}
