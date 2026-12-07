// The account page (views/account.js): its tabs, and the forms that change the account through
// Better Auth (/api/v1/auth) and the API (/api/v1/me, /api/v1/links). The page is rendered signed in.
import { api, call, fmt, message, t } from "../auth.js";
import { router } from "../nav.js";
import { selectTab } from "../tabs.js";
import { manageKeys } from "./api-keys.js";

const LINK_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

export function mount(root, signal) {
  const document = root.ownerDocument;
  const tabs = [...root.querySelectorAll('.acct-tabs [role="tab"]')];
  // The page renders the tabs this account has: blog editors and admins get more (views/account.js).
  const TABS = tabs.map((tab) => tab.getAttribute("href").slice(1));
  const acct = root.querySelector(".acct");
  const MIN = Number(acct.dataset.min);
  const HOST = acct.dataset.host;
  let deletionProof = /^#security\/delete\/([A-Za-z0-9_-]{43})$/.exec(location.hash)?.[1];
  if (deletionProof) history.replaceState(history.state, "", `${location.pathname}${location.search}#security`);

  // --- Tabs (tabs.js): the hash names the open one, so links and reloads keep it. Panels are
  // `panel-<tab>`, so the browser does not scroll to them. ---------------------------------------------

  const keysActive = manageKeys(root, signal, say);
  const show = (id) => {
    selectTab(tabs[Math.max(0, TABS.indexOf(id))]);
    keysActive(id === "security");
  };
  root.querySelector(".acct-tabs").addEventListener("tabselect", (e) => {
    const hash = e.target.getAttribute("href");
    keysActive(hash === "#security");
    history.replaceState(history.state, "", `${location.pathname}${location.search}${hash}`);
  }, { signal });
  addEventListener("hashchange", () => show(location.hash.slice(1)), { signal });
  show(location.hash.slice(1));

  // --- Messages ------------------------------------------------------------------------------------

  const toast = document.querySelector("#message");
  let hideToast;
  function say(text) {
    message(text);
    toast.classList.add("on");
    clearTimeout(hideToast);
    hideToast = setTimeout(() => toast.classList.remove("on"), 6000);
  }

  // Back from an email link (?email=changed) or from GitHub (?error=...).
  {
    const params = new URLSearchParams(location.search);
    const error = params.get("error");
    if (error) say(t.errors?.[error] ?? fmt(t.requestFailed, { status: error }));
    else if (params.get("email") === "changed") say(t.emailChanged);
    if (error || params.has("email")) history.replaceState(history.state, "", `${location.pathname}${location.hash}`);
  }

  /** Run a button's or form's action with the button disabled; errors become the message. */
  async function busy(button, action) {
    button.disabled = true;
    try {
      await action();
    } catch (err) {
      say(err.message);
    } finally {
      button.disabled = false;
    }
  }

  function onSubmit(form, action) {
    form?.addEventListener("submit", (e) => {
      e.preventDefault();
      busy(form.querySelector('button[type="submit"]'), action);
    });
  }

  /** A tab's count badge. */
  function setCount(tab, n) {
    const badge = document.querySelector(`#tab-${tab} .n`);
    if (!badge) return;
    if (n > 0) badge.textContent = String(n);
    else badge.remove();
  }

  // --- Profile ---------------------------------------------------------------------------------------

  const nameForm = document.querySelector("#name-form");
  onSubmit(nameForm, async () => {
    // `nameForm.name` is the form's own name; the field is in `elements`.
    const name = nameForm.elements.name.value.trim();
    if (!name) return;
    await call("/update-user", { name });
    document.querySelector("#acct-name").textContent = name;
    say(t.saved);
  });

  const emailForm = document.querySelector("#email-form");
  onSubmit(emailForm, async () => {
    const newEmail = emailForm.email.value.trim();
    await call("/change-email", { newEmail, callbackURL: "/account?email=changed#profile" });
    emailForm.reset();
    say(fmt(t.emailSent, { email: newEmail }));
  });

  // --- Fame: the handle the account's page and card go by (PUT /api/v1/me/handle) -------------------

  const handleForm = document.querySelector("#handle-form");
  onSubmit(handleForm, async () => {
    const handle = handleForm.elements.handle.value.trim();
    if (!handle || handle === handleForm.dataset.current) return;
    const saved = await api("PUT", "/api/v1/me/handle", { handle });
    handleForm.dataset.current = saved.handle;
    handleForm.elements.handle.value = saved.handle;
    const page = document.querySelector("#fame-page");
    if (page) {
      page.href = `/@${saved.handle}`;
      page.hidden = false;
    }
    say(fmt(t.handleSaved, { url: `${HOST}/@${saved.handle}` }));
  });

  // --- Handhelds -------------------------------------------------------------------------------------

  /** Remove a list item; when the list empties, its empty state shows instead. */
  function drop(li, list, empty) {
    li.remove();
    if (!list.children.length) {
      list.hidden = true;
      document.querySelector(empty).hidden = false;
    }
  }

  for (const button of document.querySelectorAll(".unwant")) {
    button.addEventListener("click", () =>
      busy(button, async () => {
        await api("DELETE", `/api/v1/me/wants/${encodeURIComponent(button.dataset.handheld)}`);
        const list = document.querySelector("#wants");
        drop(button.closest("li"), list, "#no-wants");
        setCount("handhelds", list.children.length);
      }),
    );
  }

  for (const button of document.querySelectorAll(".signout-device")) {
    button.addEventListener("click", () =>
      busy(button, async () => {
        await api("DELETE", `/api/v1/me/devices/${encodeURIComponent(button.dataset.session)}`);
        drop(button.closest("li"), document.querySelector("#devices"), "#no-devices");
        say(fmt(t.deviceSignedOut, { name: button.dataset.name }));
      }),
    );
  }

  // --- Cloud storage ---------------------------------------------------------------------------------

  const cloudForm = document.querySelector("#cloud-new");
  onSubmit(cloudForm, async () => {
    const name = cloudForm.elements.name.value.trim();
    if (!name) return;
    const profile = await api("POST", "/api/v1/me/cloud/profiles", { name });
    router.navigate(`/account/cloud/${profile.id}`);
  });

  // --- GitHub ----------------------------------------------------------------------------------------

  for (const button of document.querySelectorAll(".link-github")) {
    button.addEventListener("click", () =>
      busy(button, async () => {
        const { url } = await call("/link-social", { provider: "github", callbackURL: "/account#gizlets", errorCallbackURL: "/account#gizlets" });
        location.assign(url);
      }),
    );
  }

  const openrouter = root.querySelector("#openrouter-action");
  openrouter?.addEventListener("click", () => busy(openrouter, async () => {
    if (openrouter.dataset.connected === "true") {
      await api("DELETE", "/api/v1/me/openrouter");
      router.reload();
    } else {
      const { url } = await api("POST", "/api/v1/me/openrouter", {});
      location.assign(url);
    }
  }), { signal });

  const unlink = document.querySelector("#unlink-github");
  unlink?.addEventListener("click", () =>
    busy(unlink, async () => {
      // Better Auth 1.7 takes its own account id; providerId is what other versions take instead.
      await call("/unlink-account", { accountId: unlink.dataset.account, providerId: "github" });
      router.reload();
    }),
  );

  for (const [network, provider] of [["x", "twitter"], ["discord", "discord"]]) {
    for (const button of document.querySelectorAll(`.link-${network}`)) {
      button.addEventListener("click", () =>
        busy(button, async () => {
          const { url } = await call("/link-social", { provider, callbackURL: "/account#security", errorCallbackURL: "/account#security" });
          location.assign(url);
        }),
      );
    }
    const unlinkSocial = document.querySelector(`#unlink-${network}`);
    unlinkSocial?.addEventListener("click", () =>
      busy(unlinkSocial, async () => {
        await call("/unlink-account", { accountId: unlinkSocial.dataset.account, providerId: provider });
        router.reload();
      }),
    );
  }

  // --- Short links -----------------------------------------------------------------------------------

  /** What is wrong with an id before asking the server, or null. */
  function problem(id) {
    if (id.length > 32) return t.linkLong;
    if (!LINK_ID.test(id)) return t.linkFormat;
    if (id.length < MIN) return fmt(t.linkShort, { min: MIN });
    return null;
  }

  for (const form of document.querySelectorAll(".link-form")) {
    const row = form.closest(".link-row");
    const input = form.elements.id;
    const state = form.querySelector(".link-state");
    const tools = form.querySelector(".link-tools");
    const shown = tools.querySelector(".link-url");
    const copy = tools.querySelector(".copy-btn");
    let timer;
    let asked = 0;
    const setState = (text, kind = "") => {
      state.textContent = text;
      state.className = `link-state ${kind}`.trim();
    };
    const setCurrent = (id, url) => {
      form.dataset.current = id;
      input.value = id;
      tools.hidden = !id;
      shown.href = `/${id}`;
      shown.textContent = `${HOST}/${id}`;
      copy.dataset.copy = url;
    };

    // As you type: the format first, then whether the id is free.
    input.addEventListener("input", () => {
      clearTimeout(timer);
      const id = input.value.trim().toLowerCase();
      const ask = ++asked;
      if (!id || id === form.dataset.current) return setState(id ? t.linkMine : "", "ok");
      const bad = problem(id);
      if (bad) return setState(bad, "bad");
      setState(t.linkChecking);
      timer = setTimeout(async () => {
        const res = await fetch(`/api/v1/links/${encodeURIComponent(id)}`, { credentials: "same-origin" }).catch(() => null);
        const data = await res?.json().catch(() => null);
        if (ask !== asked || !res) return;
        const url = `${HOST}/${id}`;
        if (res.ok) {
          // Held for this gizlet since it was replaced: it can be taken back.
          if (data.repo === row.dataset.repo) return setState(data.current ? t.linkMine : fmt(t.linkFree, { url }), "ok");
          return setState(fmt(t.linkTaken, { url }), "bad");
        }
        if (res.status === 404) return data?.error?.available ? setState(fmt(t.linkFree, { url }), "ok") : setState(fmt(t.linkTaken, { url }), "bad");
        setState(data?.error?.code === "reserved" ? fmt(t.linkReserved, { id }) : t.linkFormat, "bad");
      }, 300);
    });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const id = input.value.trim().toLowerCase();
      if (!id || id === form.dataset.current) return;
      const bad = problem(id);
      if (bad) return setState(bad, "bad");
      clearTimeout(timer);
      asked++;
      busy(form.querySelector('button[type="submit"]'), async () => {
        try {
          const link = await api("PUT", `/api/v1/me/gizlets/${row.dataset.repo}/link`, { id });
          setCurrent(link.id, link.url);
          setState("");
          say(fmt(t.linkSaved, { url: `${HOST}/${link.id}`, name: row.dataset.name }));
        } catch (err) {
          setState(err.message, "bad");
        }
      });
    });

    const remove = tools.querySelector(".remove-link");
    remove.addEventListener("click", () =>
      busy(remove, async () => {
        const old = form.dataset.current;
        await api("DELETE", `/api/v1/me/gizlets/${row.dataset.repo}/link`);
        setCurrent("", "");
        setState("");
        say(fmt(t.linkRemoved, { url: `${HOST}/${old}` }));
      }),
    );
  }

  // --- Security --------------------------------------------------------------------------------------

  const passwordForm = document.querySelector("#password-form");
  onSubmit(passwordForm, async () => {
    await call("/change-password", { currentPassword: passwordForm.current.value, newPassword: passwordForm.next.value, revokeOtherSessions: false });
    passwordForm.reset();
    say(t.passwordChanged);
  });

  const deletion = root.querySelector("#delete-account");
  const verify = deletion.querySelector("#deletion-verify");
  const confirm = deletion.querySelector("#deletion-confirm");
  const permanently = deletion.querySelector("#delete-permanently");
  const cancel = deletion.querySelector("#deletion-cancel");
  const password = deletion.querySelector("#deletion-password");
  function showConfirmation(proof) {
    deletionProof = proof;
    verify.hidden = true;
    confirm.hidden = false;
    deletion.open = true;
    cancel.focus();
  }
  if (deletionProof) showConfirmation(deletionProof);
  deletion.addEventListener("toggle", () => {
    if (deletion.open) return;
    deletionProof = undefined;
    password?.reset();
    verify.hidden = false;
    confirm.hidden = true;
  }, { signal });
  cancel.addEventListener("click", () => {
    deletion.open = false;
    deletion.querySelector("summary").focus();
  }, { signal });
  onSubmit(password, async () => {
    const { proof } = await api("POST", "/api/v1/me/deletion/verify", { accountId: password.dataset.account, password: password.elements.password.value });
    password.reset();
    if (deletion.open) showConfirmation(proof);
  });
  for (const button of deletion.querySelectorAll(".deletion-social")) {
    button.addEventListener("click", () => busy(button, async () => {
      const { url } = await api("POST", "/api/v1/me/deletion/verify", { accountId: button.dataset.account });
      if (deletion.open) location.assign(url);
    }), { signal });
  }
  permanently.addEventListener("click", () => busy(permanently, async () => {
    try {
      await api("POST", "/api/v1/me/deletion/confirm", { proof: deletionProof, confirm: true });
    } catch (error) {
      deletionProof = undefined;
      confirm.hidden = true;
      verify.hidden = false;
      throw error;
    }
    await router.forget();
    location.replace("/login?deleted=1");
  }), { signal });

  const signout = document.querySelector("#signout");
  signout.addEventListener("click", () =>
    busy(signout, async () => {
      await call("/sign-out", {});
      await router.forget();
      router.navigate("/");
    }),
  );
}
