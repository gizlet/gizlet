import { html } from "hono/html";

type IconName = "arrow-bend-up-left" | "arrow-left" | "arrow-right" | "arrow-square-out" | "butterfly" | "caret-down" |
  "chat-circle" | "check" | "check-regular" | "circle" | "coffee" | "desktop" | "discord-logo" | "envelope-simple" | "facebook-logo" |
  "file" | "fire" | "folder" | "game-controller" | "github-logo" | "globe" | "heart" | "instagram-logo" | "laptop" |
  "link" | "linkedin-logo" | "magnifying-glass" | "map-pin" | "mastodon-logo" | "patreon-logo" | "play" | "plus" |
  "reddit-logo" | "seal-check" | "sliders-horizontal" | "star" | "steam-logo" | "storefront" | "threads-logo" |
  "tiktok-logo" | "trash" | "twitch-logo" | "users" | "x-logo" | "youtube-logo";

export function icon(name: IconName) {
  return html`<span class="ph-icon ph-${name}" aria-hidden="true"></span>`;
}
