// The password reset page (views/reset-password.js): request a reset email, or set a new password.
import { call, fmt, message, nextPath, t } from "../auth.js";
import { router } from "../nav.js";

export function mount(root, signal) {
  const requestForm = root.querySelector("#reset-request");
  const confirmForm = root.querySelector("#reset-confirm");
  const form = requestForm ?? confirmForm;
  if (!form) return;

  const dashboardOrigin = form.dataset.dashboardOrigin ?? "";
  const next = nextPath("/account", dashboardOrigin ? [dashboardOrigin] : []);
  const nextQuery = next !== "/account" ? new URLSearchParams({ next }) : null;
  const loginHref = nextQuery ? `/login?${nextQuery}` : "/login";
  const resetHref = nextQuery ? `/reset-password?${nextQuery}` : "/reset-password";

  const backLink = root.querySelector("#back-to-login");
  if (backLink) backLink.href = loginHref;
  const retryLink = root.querySelector("#reset-retry");
  if (retryLink) retryLink.href = resetHref;

  if (requestForm) {
    const submit = requestForm.querySelector("button[type=submit]");
    requestForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = requestForm.email.value.trim();
      submit.disabled = true;
      try {
        await call("/request-password-reset", { email, redirectTo: resetHref });
        message(fmt(t.resetSent, { email }));
      } catch (err) {
        message(err.message);
      } finally {
        submit.disabled = false;
      }
    }, { signal });
    return;
  }

  const submit = confirmForm.querySelector("button[type=submit]");
  const token = (new URLSearchParams(location.search).get("token") ?? "").trim();
  confirmForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const newPassword = confirmForm.password.value;
    const confirm = confirmForm.confirm.value;
    if (newPassword !== confirm) {
      message(t.passwordMismatch);
      confirmForm.confirm.focus();
      return;
    }
    if (!token) {
      message(t.resetInvalidToken);
      if (retryLink) retryLink.hidden = false;
      return;
    }
    submit.disabled = true;
    try {
      await call("/reset-password", { token, newPassword });
      confirmForm.reset();
      await router.forget();
      const target = new URLSearchParams({ reset: "1" });
      if (next !== "/account") target.set("next", next);
      router.navigate(`/login?${target}`, { replace: true });
    } catch (err) {
      if (err.code === "INVALID_TOKEN" || err.code === "TOKEN_EXPIRED") {
        message(t.resetInvalidToken);
        if (retryLink) retryLink.hidden = false;
      } else {
        message(err.message);
      }
    } finally {
      submit.disabled = false;
    }
  }, { signal });
}
