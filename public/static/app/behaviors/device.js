// gizlet.io/device (views/device.js): approve or deny the code a console shows, signed in.
import { call, message, signIn, t } from "../auth.js";

export async function mount(root, signal) {
  const form = root.querySelector("#device");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const action = e.submitter?.value === "deny" ? "deny" : "approve";
    const userCode = form.user_code.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
    try {
      // Opening the code claims it for this account; only then can it be approved.
      const status = await call(`/device?user_code=${encodeURIComponent(userCode)}`);
      if (status.status !== "pending") throw new Error(t.codeUsed);
      await call(`/device/${action}`, { userCode });
      form.hidden = true;
      message(action === "approve" ? t.deviceApproved : t.deviceDenied);
    } catch (err) {
      message(err.message);
    }
  }, { signal });
  const session = await call("/get-session").catch(() => null);
  if (!session && !signal.aborted) signIn(location.pathname + location.search);
}
