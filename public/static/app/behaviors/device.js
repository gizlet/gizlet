// gizlet.io/device (views/device.js): approve or deny the code a console shows, signed in.
import { call, message, signIn, t } from "../auth.js";

const normalize = (value) => value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();

export function mount(root, signal) {
  const form = root.querySelector("#device");
  const buttons = [...form.querySelectorAll('button[type="submit"]')];
  let busy = false;
  let redirected = false;
  let claimedCode = null;
  let claimedPromise = null;

  const requireSignIn = () => {
    if (redirected || signal.aborted) return;
    redirected = true;
    signIn(location.pathname + location.search);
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
    const pending = call(`/device?user_code=${encodeURIComponent(userCode)}`).catch((err) => {
      if (claimedPromise === pending) {
        claimedCode = null;
        claimedPromise = null;
      }
      throw err;
    });
    claimedPromise = pending;
    return pending;
  }

  const sessionPromise = call("/get-session").catch(() => null);
  sessionPromise.then((session) => {
    if (signal.aborted) return;
    if (!session) {
      requireSignIn();
      return;
    }
    // Pre-claim a pre-filled code (from a console's QR link) while the user reads the page,
    // so pressing Allow only needs the approval request.
    const initialCode = normalize(form.user_code.value);
    if (initialCode) claim(initialCode).catch(() => {});
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    const action = e.submitter?.value === "deny" ? "deny" : "approve";
    const userCode = normalize(form.user_code.value);
    setBusy(true);
    message(action === "approve" ? t.deviceApproving : t.deviceDenying);
    try {
      const session = await sessionPromise;
      if (signal.aborted) return;
      if (!session) {
        requireSignIn();
        return;
      }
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
      if (!signal.aborted) message(err.message);
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }, { signal });
}
