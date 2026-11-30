// The empty page the service worker (../sw.js) keeps for opening saved pages offline: the browser
// fills it in from the data it saved for the address (router.js).
import { html } from "../html.js";

export const wide = true;

export const title = () => "Gizlet";

export const render = () => html``;
