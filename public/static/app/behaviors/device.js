// gizlet.io/device (views/device.js): approve or deny the code a console shows, signed in.
import { call, message, signIn, t } from "../auth.js";

const USER_CODE_LENGTH = 8;
const INPUT_CLAIM_DELAY_MS = 600;
const normalize = (value) => value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();

export function mount(root, signal) {
  const form = root.querySelector("#device");
  const about = root.querySelector("#device-about");
  const allow = form.querySelector('button[value="approve"]');
  const allowText = allow.textContent;
  /** What a device or agent asks for (src/auth.ts DEVICE_CLIENTS). */
  const describe = (status) => {
    const text = t.deviceAbout?.[status?.client_id];
    about.textContent = text ?? "";
    about.hidden = !text;
    allow.textContent = status?.client_id === "gizlet-publish" ? t.deviceAllowPublish : allowText;
  };
  const buttons = [...form.querySelectorAll('button[type="submit"]')];
  let busy = false;
  let redirected = false;
  let claimedCode = null;
  let claimedPromise = null;

  const requireSignIn = (userCode) => {
    if (redirected || signal.aborted) return;
    redirected = true;
    signIn(userCode ? `/device?${new URLSearchParams({ user_code: userCode })}` : "/device");
  };

  const setBusy = (on) => {
    busy = on;
    form.user_code.readOnly = on;
    for (const button of buttons) button.disabled = on;
  };

  /** Claim `userCode` for the signed-in account once; reuse the in-flight or settled claim. */
  function claim(userCode) {
    if (claimedCode === userCode && claimedPromise) return claimedPromise;
    claimedCode = userCode;
    const pending = call(`/device?user_code=${encodeURIComponent(userCode)}`).then((status) => {
      // Better Auth omits `client_id` when the session is gone or another account already claimed
      // the code; do not keep that as a successful claim so a later submit re-checks after sign-in.
      if (!status?.client_id && claimedPromise === pending) {
        claimedCode = null;
        claimedPromise = null;
      }
      if (!signal.aborted && claimedCode === userCode) describe(status);
      return status;
    }).catch((err) => {
      if (claimedPromise === pending) {
        claimedCode = null;
        claimedPromise = null;
      }
      throw err;
    });
    claimedPromise = pending;
    return pending;
  }

  // The Worker only sends this page when signed in: pre-claim a pre-filled code (from a console's
  // QR link or the desktop Launcher) while the user reads it, so pressing Allow only needs the
  // approval request.
  const initialCode = normalize(form.user_code.value);
  let lastInputCode = initialCode;
  if (initialCode.length === USER_CODE_LENGTH) claim(initialCode).catch(() => {});

  // A code typed in full is claimed too, so the page can say what asks before Allow is pressed.
  let typing = 0;
  signal.addEventListener("abort", () => clearTimeout(typing), { once: true });
  form.user_code.addEventListener("input", () => {
    const code = normalize(form.user_code.value);
    if (code === lastInputCode) return;
    lastInputCode = code;
    clearTimeout(typing);
    if (code === claimedCode && claimedPromise) {
      claimedPromise.then((status) => {
        if (!signal.aborted && normalize(form.user_code.value) === code) describe(status);
      }, () => {});
      return;
    }
    describe(null);
    if (code.length !== USER_CODE_LENGTH) return;
    typing = setTimeout(() => {
      if (!signal.aborted && !busy && normalize(form.user_code.value) === code) claim(code).catch(() => {});
    }, INPUT_CLAIM_DELAY_MS);
  }, { signal });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    clearTimeout(typing);
    const action = e.submitter?.value === "deny" ? "deny" : "approve";
    const rawCode = form.user_code.value.trim();
    const userCode = normalize(rawCode);
    setBusy(true);
    message(action === "approve" ? t.deviceApproving : t.deviceDenying);
    try {
      // Opening the code claims it for this account; only then can it be approved or denied.
      const status = await claim(userCode);
      if (signal.aborted) return;
      if (status.status !== "pending") throw new Error(t.codeUsed);
      try {
        await call(`/device/${action}`, { userCode });
      } catch (err) {
        if (claimedCode === userCode) {
          claimedCode = null;
          claimedPromise = null;
        }
        throw err;
      }
      if (signal.aborted) return;
      form.hidden = true;
      message(action === "approve" ? t.deviceApproved : t.deviceDenied);
    } catch (err) {
      if (signal.aborted) return;
      if (err?.status === 401) {
        requireSignIn(rawCode);
        return;
      }
      message(err.message);
    } finally {
      if (!signal.aborted && !redirected) setBusy(false);
    }
  }, { signal });
}
