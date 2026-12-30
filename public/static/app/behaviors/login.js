// The sign-in page (views/login.js): sign in or sign up with email, or go to GitHub.
import { call, fmt, message, nextPath, t } from "../auth.js";
import { router } from "../nav.js";

export function mount(root, signal) {
  const form = root.querySelector("#signin");
  const submit = form.querySelector("button[type=submit]");
  const toggle = root.querySelector("#toggle");
  const forgot = root.querySelector("#forgot-password");
  const dashboardOrigin = form.dataset.dashboardOrigin ?? "";
  const next = nextPath("/account", dashboardOrigin ? [dashboardOrigin] : []);
  if (forgot && next !== "/account") forgot.href = `/reset-password?${new URLSearchParams({ next })}`;
  const goNext = (opts) => {
    if (/^https?:\/\//i.test(next)) location.assign(next);
    else router.navigate(next, opts);
  };
  // Email links come back here: signed in once confirmed, else with ?error= (an expired link, say).
  const params = new URLSearchParams(location.search);
  const callbackURL = `/login?${new URLSearchParams({ verified: "1", next })}`;
  if (params.get("error")) message(Object.hasOwn(t.errors ?? {}, params.get("error")) ? t.errors[params.get("error")] : t.errors?.INVALID_TOKEN);
  else if (params.get("deleted") === "1") message(t.accountDeleted);
  else if (params.get("reset") === "1") message(t.passwordReset);
  else if (params.get("verified") === "1") {
    router.forget().then(() => goNext({ replace: true }));
    return;
  }
  let signingUp = false;

  toggle.addEventListener("click", () => {
    signingUp = !signingUp;
    form.classList.toggle("signing-up", signingUp);
    form.password.autocomplete = signingUp ? "new-password" : "current-password";
    submit.textContent = signingUp ? t.createAccount : t.signIn;
    toggle.textContent = signingUp ? t.toggleSignUp : t.toggleSignIn;
  }, { signal });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = form.email.value.trim();
    const password = form.password.value;
    submit.disabled = true;
    try {
      if (signingUp) {
        // No session yet: the account works once the emailed link is opened.
        await call("/sign-up/email", { email, password, name: form.name.value.trim() || email.split("@")[0], callbackURL });
        form.password.value = "";
        message(fmt(t.checkInbox, { email }));
        return;
      }
      await call("/sign-in/email", { email, password, callbackURL });
      await router.forget();
      goNext();
    } catch (err) {
      message(err.message);
    } finally {
      submit.disabled = false;
    }
  }, { signal });

  for (const [selector, provider] of [["#github", "github"], ["#x-login", "twitter"], ["#discord-login", "discord"]]) {
    root.querySelector(selector)?.addEventListener("click", async () => {
      try {
        const { url } = await call("/sign-in/social", { provider, callbackURL: next, errorCallbackURL: "/login" });
        location.assign(url);
      } catch (err) {
        message(err.message);
      }
    }, { signal });
  }
}
