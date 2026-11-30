import { fmt, t } from "./auth.js";

const endpoint = "/api/v1/me/gizlet-votes";
const storageKey = "gizlet.pendingVote";
const buttons = new Map([...document.querySelectorAll("[data-gizlet]")].map((button) => [button.dataset.gizlet, button]));
const dialog = document.querySelector("#gizlet-vote-signin");
const signIn = dialog.querySelector("a");
const message = document.querySelector("#gizlet-vote-message");
const numbers = new Intl.NumberFormat(document.documentElement.lang);
const returnUrl = new URL(location.href);
const returningFor = returnUrl.searchParams.get("vote");
returnUrl.searchParams.delete("vote");

let pending = null;
if (returningFor !== null) {
  history.replaceState(history.state, "", returnUrl);
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved?.repo === returningFor && Date.now() - saved.at < 24 * 60 * 60 * 1000) pending = saved.repo;
    localStorage.removeItem(storageKey);
  } catch {}
}

function askToSignIn(button) {
  const url = new URL(returnUrl);
  url.searchParams.set("vote", button.dataset.gizlet);
  signIn.href = `/login?next=${encodeURIComponent(url.pathname + url.search)}`;
  signIn.dataset.repo = button.dataset.gizlet;
  dialog.querySelector("h2").textContent = fmt(t.voteSignIn, { name: button.dataset.name });
  dialog.showModal();
}

signIn.addEventListener("click", () => {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ repo: signIn.dataset.repo, at: Date.now() }));
  } catch {}
});

dialog.addEventListener("click", (event) => {
  if (event.target === dialog) dialog.close();
});

async function loadVotes() {
  try {
    const response = await fetch(endpoint, { cache: "no-store" });
    if (response.status === 401) return "signedOut";
    if (!response.ok) return "unavailable";
    const repos = new Set((await response.json()).votes);
    for (const [repo, button] of buttons) button.setAttribute("aria-pressed", String(repos.has(repo)));
    return "signedIn";
  } catch {
    return "unavailable";
  }
}

async function vote(button, adding) {
  button.disabled = true;
  message.textContent = "";
  try {
    const response = await fetch(`${endpoint}/${button.dataset.gizlet}`, { method: adding ? "PUT" : "DELETE" });
    if (response.status === 401) return askToSignIn(button);
    if (response.status === 409) {
      message.textContent = t.votingClosed;
      return;
    }
    if (!response.ok) {
      message.textContent = fmt(t.requestFailed, { status: response.status });
      return;
    }
    const { voted, votes } = await response.json();
    const count = numbers.format(votes);
    button.setAttribute("aria-pressed", String(voted));
    button.setAttribute("aria-label", `vote · ${button.dataset.name} · ${fmt(votes === 1 ? t.gizletVotes.one : t.gizletVotes.other, { n: count })}`);
    button.querySelector(".want-n").textContent = count;
  } catch {
    message.textContent = fmt(t.requestFailed, { status: "?" });
  } finally {
    button.disabled = false;
  }
}

const session = loadVotes();
for (const button of buttons.values()) {
  button.addEventListener("click", async () => {
    let status = await session;
    if (status === "unavailable") status = await loadVotes();
    if (status === "signedOut") return askToSignIn(button);
    if (status === "unavailable") {
      message.textContent = fmt(t.requestFailed, { status: "?" });
      return;
    }
    if (!button.disabled) await vote(button, button.getAttribute("aria-pressed") !== "true");
  });
}

session.then((status) => {
  const button = buttons.get(pending);
  if (status === "signedIn" && button && button.getAttribute("aria-pressed") !== "true") vote(button, true);
});
