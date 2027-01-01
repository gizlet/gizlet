// The account page (views/account.js): its tabs, and the forms that change the account through
// Better Auth (/api/v1/auth) and the API (/api/v1/me, /api/v1/links). The page is rendered signed in.
import { api, call, fmt, message, t } from "../auth.js";
import { router } from "../nav.js";
import { caller, el } from "../client.js";
import { extractUrlFromPaste } from "../social-platforms.js";
import { selectTab } from "../tabs.js";
import { manageKeys } from "./api-keys.js";

const LINK_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const APP_ID = /^[a-z0-9]+(?:[.-][a-z0-9]+)+$/;
const HANDLE_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;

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
  const show = (raw) => {
    const id = raw === "links" ? "gizlets" : raw;
    if (raw === "links") history.replaceState(history.state, "", `${location.pathname}${location.search}#gizlets`);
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

  // --- Creator social profiles (PUT / DELETE /api/v1/me/socials/:platform) -------------------------

  function syncSocialRow(fold, entry) {
    const sub = fold.querySelector("summary .set-lab small");
    if (sub) sub.textContent = entry ? (entry.mention || `@${entry.handle}`) : t.socialNotSet;
    const toggle = fold.querySelector("summary .set-toggle");
    if (toggle?.firstChild?.nodeType === 3) toggle.firstChild.textContent = entry ? t.socialEdit : t.socialAdd;
    const openLink = fold.querySelector(".social-profile-open");
    if (openLink) {
      openLink.href = entry?.url || "#";
      openLink.hidden = !entry?.url;
      if (entry?.url) {
        const form = fold.querySelector(".social-profile-form");
        const platform = form?.dataset.platform || "";
        openLink.dataset.qr = entry.url;
        openLink.dataset.qrPlatform = platform;
        openLink.dataset.qrTitle = form?.dataset.platformName || platform;
        openLink.dataset.qrSub = entry.mention || `@${entry.handle}`;
        openLink.dataset.qrNote = platform === "qq" ? t.socialQrQq : t.socialQrProfile;
      } else {
        delete openLink.dataset.qr;
        delete openLink.dataset.qrPlatform;
        delete openLink.dataset.qrTitle;
        delete openLink.dataset.qrSub;
        delete openLink.dataset.qrNote;
      }
    }
    const copyWrap = fold.querySelector(".social-profile-copy-wrap");
    if (copyWrap) {
      copyWrap.hidden = !entry?.handle;
      const copyBtn = copyWrap.querySelector(".copy-btn");
      if (copyBtn) copyBtn.dataset.copy = entry?.handle ?? "";
    }
    const removeBtn = fold.querySelector(".social-profile-remove");
    if (removeBtn) removeBtn.hidden = !entry;
  }

  for (const form of root.querySelectorAll(".social-profile-form")) {
    const platform = form.dataset.platform;
    const platformName = form.dataset.platformName || platform;
    const mode = form.dataset.mode || "handle_opt_url";
    const fold = form.closest("details");
    const urlInput = form.elements.url;
    const handleInput = form.elements.handle;
    const pasteTarget = urlInput || (mode === "handle_or_url" ? handleInput : null);
    pasteTarget?.addEventListener("paste", () => {
      queueMicrotask(() => {
        const cleaned = extractUrlFromPaste(pasteTarget.value);
        if (cleaned && cleaned !== pasteTarget.value) pasteTarget.value = cleaned;
      });
    }, { signal });
    onSubmit(form, async () => {
      const rawHandle = handleInput ? handleInput.value.trim() : "";
      const payload = mode === "handle_or_url"
        ? { url: extractUrlFromPaste(rawHandle), handle: "" }
        : { url: urlInput ? extractUrlFromPaste(urlInput.value) : "", handle: rawHandle };
      const res = await api("PUT", `/api/v1/me/socials/${encodeURIComponent(platform)}`, payload);
      if (urlInput) urlInput.value = res.social.url;
      if (handleInput) handleInput.value = res.social.handle;
      if (fold) {
        syncSocialRow(fold, res.social);
        fold.open = false;
      }
      await router.forget();
      say(fmt(t.socialSaved, { platform: platformName, handle: res.social.handle, mention: res.social.mention }));
    });
  }

  for (const button of root.querySelectorAll(".social-profile-remove")) {
    const platform = button.dataset.platform;
    const platformName = button.dataset.platformName || platform;
    const fold = button.closest("details");
    const form = fold?.querySelector(".social-profile-form");
    button.addEventListener("click", () =>
      busy(button, async () => {
        await api("DELETE", `/api/v1/me/socials/${encodeURIComponent(platform)}`);
        if (form) {
          if (form.elements.url) form.elements.url.value = "";
          if (form.elements.handle) form.elements.handle.value = "";
        }
        if (fold) {
          syncSocialRow(fold, null);
          fold.open = false;
        }
        await router.forget();
        say(fmt(t.socialRemoved, { platform: platformName }));
      }), { signal },
    );
  }

  // --- Fame: the handle the account's page and card go by (PUT /api/v1/me/handle) -------------------

  const handleForm = document.querySelector("#handle-form");
  onSubmit(handleForm, async () => {
    const handle = handleForm.elements.handle.value.trim();
    if (!handle || handle === handleForm.dataset.current) return;
    const saved = await api("PUT", "/api/v1/me/handle", { handle });
    handleForm.dataset.current = saved.handle;
    handleForm.elements.handle.value = saved.handle;
    acct.dataset.handle = saved.handle;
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

  function dropDevice(sessionId) {
    for (const [listSel, emptySel] of [["#devices", "#no-devices"], ["#handheld-devices", "#no-handheld-devices"]]) {
      const list = root.querySelector(listSel);
      if (!list) continue;
      for (const btn of list.querySelectorAll("button[data-session]")) {
        if (btn.dataset.session === sessionId) drop(btn.closest("li"), list, emptySel);
      }
    }
  }

  for (const button of root.querySelectorAll(".remove-handheld")) {
    button.addEventListener("click", () =>
      busy(button, async () => {
        if (!window.confirm(fmt(t.deviceRemoveConfirm, { name: button.dataset.name }))) return;
        const id = button.dataset.session;
        await api("DELETE", `/api/v1/me/devices/${encodeURIComponent(id)}`);
        dropDevice(id);
        say(fmt(t.deviceSignedOut, { name: button.dataset.name }));
      }), { signal },
    );
  }

  for (const button of root.querySelectorAll(".signout-device")) {
    button.addEventListener("click", () =>
      busy(button, async () => {
        const id = button.dataset.session;
        await api("DELETE", `/api/v1/me/devices/${encodeURIComponent(id)}`);
        dropDevice(id);
        say(fmt(t.deviceSignedOut, { name: button.dataset.name }));
      }), { signal },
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

  // --- LAN Gateways ----------------------------------------------------------------------------------

  const myUserId = acct.dataset.userId || "";
  const gwt = t.gateways ?? {};

  /**
   * Removes someone from a Gateway only while they are still `status`, as the button showed them: an invite accepted
   * or a request approved meanwhile is not turned into kicking a member. When they changed, `changed` shows them as
   * they are now and the error says nothing was removed.
   */
  async function removeIf(gwId, userId, status, changed) {
    try {
      await api("DELETE", `/api/v1/gateways/${encodeURIComponent(gwId)}/members/${encodeURIComponent(userId)}?status=${encodeURIComponent(status)}`);
    } catch (err) {
      if (err.code === "status_changed") await changed();
      throw err;
    }
  }

  const gwCreateForm = root.querySelector("#gw-create-form");
  onSubmit(gwCreateForm, async () => {
    const name = gwCreateForm.elements.name.value.trim();
    if (!name) return;
    const created = await api("POST", "/api/v1/gateways", { name });
    gwCreateForm.reset();
    say(fmt(gwt.created, { name: created.name }));
    await router.reload();
  });

  const gwApplyForm = root.querySelector("#gw-apply-form");
  onSubmit(gwApplyForm, async () => {
    const join_code = gwApplyForm.elements.join_code.value.trim();
    if (!join_code) return;
    const res = await api("POST", "/api/v1/gateways/apply", { join_code });
    gwApplyForm.reset();
    say(fmt(res.status === "active" ? gwt.joined : gwt.applied, { name: res.gateway_name }));
    await router.reload();
  });

  for (const button of root.querySelectorAll(".gw-accept")) {
    button.addEventListener("click", () => busy(button, async () => {
      await api("POST", `/api/v1/gateways/${encodeURIComponent(button.dataset.gw)}/members/${encodeURIComponent(myUserId)}/approve`, {});
      say(fmt(gwt.accepted, { name: button.dataset.name }));
      await router.reload();
    }), { signal });
  }

  for (const button of root.querySelectorAll(".gw-decline, .gw-withdraw")) {
    // Declining an invite, or withdrawing a request to join.
    const status = button.classList.contains("gw-decline") ? "pending_user" : "pending_admin";
    button.addEventListener("click", () => busy(button, async () => {
      await removeIf(button.dataset.gw, myUserId, status, () => router.reload());
      say(fmt(gwt.declined, { name: button.dataset.name }));
      await router.reload();
    }), { signal });
  }

  for (const button of root.querySelectorAll(".gw-leave")) {
    button.addEventListener("click", () => busy(button, async () => {
      if (!window.confirm(fmt(gwt.confirmLeave, { name: button.dataset.name }))) return;
      await removeIf(button.dataset.gw, myUserId, "active", () => router.reload());
      say(fmt(gwt.left, { name: button.dataset.name }));
      await router.reload();
    }), { signal });
  }

  async function loadGatewayMembers(gwId, listEl) {
    try {
      const data = await api("GET", `/api/v1/gateways/${encodeURIComponent(gwId)}/members`);
      const statusText = (m) => {
        if (m.role === "admin") return gwt.roleAdmin;
        if (m.status === "pending_admin") return gwt.statusPendingAdmin;
        if (m.status === "pending_user") return gwt.statusPendingUser;
        if (m.status === "kicked") return gwt.statusKicked;
        return gwt.statusActive;
      };
      listEl.replaceChildren(...data.members.map((m) => {
        const who = m.handle ? `@${m.handle}` : m.name;
        const actions = [];
        if (m.status === "pending_admin") {
          actions.push(
            el("button", {
              type: "button", class: "small", "data-gw-approve": m.user_id,
              onclick: (e) => busy(e.currentTarget, async () => {
                await api("POST", `/api/v1/gateways/${encodeURIComponent(gwId)}/members/${encodeURIComponent(m.user_id)}/approve`, {});
                say(gwt.approved);
                await loadGatewayMembers(gwId, listEl);
              }),
            }, gwt.approve),
            el("button", {
              type: "button", class: "secondary small", "data-gw-reject": m.user_id,
              onclick: (e) => busy(e.currentTarget, async () => {
                await removeIf(gwId, m.user_id, "pending_admin", () => loadGatewayMembers(gwId, listEl));
                say(gwt.removed);
                await loadGatewayMembers(gwId, listEl);
              }),
            }, gwt.reject),
          );
        } else if (m.status === "pending_user") {
          actions.push(el("button", {
            type: "button", class: "secondary small",
            onclick: (e) => busy(e.currentTarget, async () => {
              await removeIf(gwId, m.user_id, "pending_user", () => loadGatewayMembers(gwId, listEl));
              say(gwt.removed);
              await loadGatewayMembers(gwId, listEl);
            }),
          }, gwt.revoke));
        } else if (m.status === "active" && m.role !== "admin") {
          actions.push(el("button", {
            type: "button", class: "danger small", "data-gw-kick": m.user_id,
            onclick: (e) => busy(e.currentTarget, async () => {
              await removeIf(gwId, m.user_id, "active", () => loadGatewayMembers(gwId, listEl));
              say(gwt.kicked);
              await loadGatewayMembers(gwId, listEl);
            }),
          }, gwt.kick));
        } else if (m.status === "kicked" && m.handle) {
          actions.push(el("button", {
            type: "button", class: "secondary small",
            onclick: (e) => busy(e.currentTarget, async () => {
              await api("POST", `/api/v1/gateways/${encodeURIComponent(gwId)}/invite`, { handle: m.handle });
              say(fmt(gwt.invited, { handle: m.handle }));
              await loadGatewayMembers(gwId, listEl);
            }),
          }, gwt.reinvite));
        }
        return el("li", { class: "set-row plain" },
          el("span", { class: "set-lab" }, el("b", {}, who), el("small", {}, statusText(m))),
          actions.length ? el("span", { class: "set-ctl" }, ...actions) : null,
        );
      }));
    } catch {
      listEl.replaceChildren(el("li", { class: "set-dim" }, gwt.loadFailed));
    }
  }

  for (const fold of root.querySelectorAll('details[id^="gw-"]')) {
    const listEl = fold.querySelector(".gw-members");
    if (!listEl) continue;
    const gwId = listEl.dataset.gwMembers;
    fold.addEventListener("toggle", () => {
      if (fold.open) loadGatewayMembers(gwId, listEl);
    }, { signal });
  }

  for (const form of root.querySelectorAll(".gw-invite-form")) {
    const gwId = form.dataset.gw;
    const listEl = form.closest(".gw-admin")?.querySelector(".gw-members");
    onSubmit(form, async () => {
      const handle = form.elements.handle.value.trim().replace(/^@+/, "");
      if (!handle) return;
      await api("POST", `/api/v1/gateways/${encodeURIComponent(gwId)}/invite`, { handle });
      form.reset();
      say(fmt(gwt.invited, { handle }));
      if (listEl) await loadGatewayMembers(gwId, listEl);
    });
  }

  for (const button of root.querySelectorAll(".gw-reset-code")) {
    button.addEventListener("click", () => busy(button, async () => {
      const updated = await api("PATCH", `/api/v1/gateways/${encodeURIComponent(button.dataset.gw)}`, { reset_join_code: true });
      say(fmt(gwt.codeReset, { code: updated.join_code }));
      await router.reload();
    }), { signal });
  }

  for (const button of root.querySelectorAll(".gw-toggle-applies")) {
    button.addEventListener("click", () => busy(button, async () => {
      const next = button.dataset.applies !== "1";
      await api("PATCH", `/api/v1/gateways/${encodeURIComponent(button.dataset.gw)}`, { accept_applies: next });
      say(gwt.appliesUpdated);
      await router.reload();
    }), { signal });
  }

  for (const button of root.querySelectorAll(".gw-delete")) {
    button.addEventListener("click", () => busy(button, async () => {
      if (!window.confirm(fmt(gwt.confirmDelete, { name: button.dataset.name }))) return;
      await api("DELETE", `/api/v1/gateways/${encodeURIComponent(button.dataset.gw)}`);
      say(gwt.deleted);
      await router.reload();
    }), { signal });
  }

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

  for (const unlink of root.querySelectorAll(".unlink-method")) {
    unlink.addEventListener("click", () =>
      busy(unlink, async () => {
        // Better Auth 1.7 takes its own account id; providerId is what other versions take instead.
        await call("/unlink-account", { accountId: unlink.dataset.account, providerId: unlink.dataset.provider || "github" });
        router.reload();
      }), { signal },
    );
  }

  // --- Create Gizlet modal -------------------------------------------------------------------------

  const createDialog = root.querySelector("#gizlet-create-dialog");
  const createFile = root.querySelector("#gizlet-create-file");
  const hostedApi = caller({ requestFailed: t.requestFailed, errors: { ...t.errors, ...t.publish.errors } });
  let ghRepos = null;
  let tomlCallback = null;

  /** What is wrong with a Gizlet ID before asking the server, or null. */
  function idProblem(id) {
    if (id.length > 32) return t.linkLong;
    if (!LINK_ID.test(id)) return t.linkFormat;
    if (id.length < MIN) return fmt(t.linkShort, { min: MIN });
    return null;
  }

  createFile?.addEventListener("change", async () => {
    const cb = tomlCallback;
    tomlCallback = null;
    const file = createFile.files?.[0];
    if (!cb || !file) return;
    try {
      const inspected = await hostedApi("POST", "/api/v1/hosted/inspect", { gizlet_toml: await file.text() });
      const fallbackSlug = inspected.id.split(".").at(-1) || "gizlet";
      cb(inspected, fallbackSlug);
    } catch (err) {
      say(err.message);
    }
  }, { signal });

  function openCreateDialog() {
    if (!createDialog) return;
    const s = t.publish;
    let handle = acct.dataset.handle || "";
    const githubLogin = acct.dataset.github || "";
    const githubEnabled = Boolean(acct.dataset.githubEnabled);

    let inspected = null;
    let selectedRepo = null;
    let appIdTouched = false;
    let idState = { id: "", status: "empty" };
    let idTimer;
    let idAsk = 0;

    const handleInput = el("input", {
      value: handle,
      maxlength: 39,
      autocomplete: "username",
      autocapitalize: "off",
      spellcheck: "false",
      placeholder: "your-handle",
    });
    const handleWrap = el("div", { class: "gm-create-sec", hidden: Boolean(handle) },
      el("label", { class: "pub-field" },
        s.handleLabel,
        el("span", { class: "pub-input" }, el("span", {}, `${HOST}/@`), handleInput)),
      el("small", { class: "note" }, s.handleHint));

    const idInput = el("input", {
      maxlength: 32,
      autocomplete: "off",
      autocapitalize: "off",
      spellcheck: "false",
      placeholder: "my-gizlet",
      "aria-describedby": "gm-create-id-state",
    });
    const idFeedback = el("p", { id: "gm-create-id-state", class: "link-state", "aria-live": "polite" });

    const nameInput = el("input", { maxlength: 80, autocomplete: "off", placeholder: s.namePlaceholder });
    const appIdInput = el("input", { maxlength: 128, autocomplete: "off", autocapitalize: "off", spellcheck: "false", placeholder: "io.gizlet.my-gizlet" });
    const appIdHint = el("small", { class: "note" }, s.appIdHint);
    const readBanner = el("p", { class: "pub-read", hidden: true });
    const folderBtn = el("button", { type: "button", class: "secondary small" }, s.importFolder);
    const hostedFields = el("div", { class: "gm-create-sec" },
      readBanner,
      el("div", { class: "gm-import-row" }, folderBtn, el("small", { class: "note" }, s.importFolderHint)),
      el("label", { class: "pub-field" }, s.nameLabel, nameInput),
      el("label", { class: "pub-field" }, s.appIdLabel, appIdInput),
      appIdHint);

    const ghCheck = el("input", { type: "checkbox" });
    const ghBody = el("div", { class: "gm-gh-picker", hidden: true });
    const ghSelected = el("div", { class: "gm-gh-selected", hidden: true });
    const ghSection = el("div", { class: "gm-create-sec" },
      el("label", { class: "pub-check" }, ghCheck, el("span", {}, s.linkGithubOpt)),
      ghSelected,
      ghBody);

    const problemBox = el("p", { class: "pub-problem", hidden: true });
    const submitBtn = el("button", { type: "button", disabled: true }, s.createGo);

    const setIdMsg = (text, kind = "") => {
      idFeedback.textContent = text;
      idFeedback.className = `link-state ${kind}`.trim();
    };

    const syncSubmit = () => {
      const isExisting = Boolean(selectedRepo?.storeGizlet);
      hostedFields.hidden = isExisting;
      handleWrap.hidden = isExisting || Boolean(handle);
      submitBtn.textContent = isExisting ? s.saveGizletId : s.createGo;
      const hOk = isExisting || Boolean(handle) || HANDLE_RE.test(handleInput.value.trim());
      const aOk = isExisting || APP_ID.test(appIdInput.value.trim());
      submitBtn.disabled = !(idState.status === "ok" && hOk && aOk);
    };

    const checkId = () => {
      clearTimeout(idTimer);
      const id = idInput.value.trim().toLowerCase();
      const ask = ++idAsk;
      if (!appIdTouched && !inspected && id && !idProblem(id)) appIdInput.value = `io.gizlet.${id}`;
      if (!id) {
        idState = { id: "", status: "empty" };
        setIdMsg("");
        return syncSubmit();
      }
      const bad = idProblem(id);
      if (bad) {
        idState = { id, status: "bad" };
        setIdMsg(bad, "bad");
        return syncSubmit();
      }
      idState = { id, status: "checking" };
      setIdMsg(t.linkChecking);
      syncSubmit();
      idTimer = setTimeout(async () => {
        const res = await fetch(`/api/v1/links/${encodeURIComponent(id)}`, { credentials: "same-origin" }).catch(() => null);
        const data = await res?.json().catch(() => null);
        if (ask !== idAsk || !res) return;
        const url = `${HOST}/${id}`;
        if (res.ok) {
          if (selectedRepo?.storeGizlet && data.repo === selectedRepo.gizletRepo) {
            idState = { id, status: "ok" };
            setIdMsg(data.current ? t.linkMine : fmt(t.linkFree, { url }), "ok");
          } else {
            idState = { id, status: "taken" };
            setIdMsg(fmt(t.linkTaken, { url }), "bad");
          }
          return syncSubmit();
        }
        if (res.status === 404) {
          const ok = Boolean(data?.error?.available);
          idState = { id, status: ok ? "ok" : "taken" };
          setIdMsg(ok ? fmt(t.linkFree, { url }) : fmt(t.linkTaken, { url }), ok ? "ok" : "bad");
          return syncSubmit();
        }
        idState = { id, status: "bad" };
        setIdMsg(data?.error?.code === "reserved" ? fmt(t.linkReserved, { id }) : t.linkFormat, "bad");
        syncSubmit();
      }, 250);
    };

    idInput.addEventListener("input", checkId);
    handleInput.addEventListener("input", syncSubmit);
    appIdInput.addEventListener("input", () => {
      appIdTouched = true;
      const v = appIdInput.value.trim();
      const ok = !v || APP_ID.test(v);
      appIdHint.classList.toggle("bad", !ok);
      syncSubmit();
    });

    folderBtn.addEventListener("click", () => {
      tomlCallback = (info, fallbackName) => {
        inspected = info;
        nameInput.value = info.name || fallbackName;
        appIdInput.value = info.id;
        appIdTouched = true;
        readBanner.replaceChildren("gizlet.toml: ", el("b", {}, info.name), " · ", el("code", {}, info.id), ` · ${fmt(s.platformCount, { n: info.packages.length })}`);
        readBanner.hidden = false;
        if (!idInput.value.trim()) {
          const candidate = (info.hosted?.split("/")[2] ?? fallbackName).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^[^a-z]+|-+$/g, "");
          if (candidate) {
            idInput.value = candidate;
            checkId();
          }
        }
        syncSubmit();
      };
      createFile.value = "";
      createFile.click();
    });

    const selectRepo = (choice) => {
      selectedRepo = choice;
      if (!choice) {
        ghSelected.hidden = true;
        ghSelected.replaceChildren();
        ghBody.hidden = !ghCheck.checked;
      } else {
        ghSelected.replaceChildren(
          el("span", {}, el("b", {}, choice.repo), choice.storeGizlet ? ` · ${s.existingStoreGizlet}` : ""),
          el("button", { type: "button", class: "link", onclick: () => selectRepo(null) }, s.clear));
        ghSelected.hidden = false;
        ghBody.hidden = true;
        if (choice.storeGizlet && choice.gizletId && !idInput.value.trim()) {
          idInput.value = choice.gizletId;
        }
      }
      if (idInput.value.trim()) checkId();
      else syncSubmit();
    };

    async function loadGithubPicker() {
      if (!githubLogin) {
        const btn = githubEnabled
          ? el("button", {
              type: "button",
              class: "btn small cobalt",
              onclick: (e) => busy(e.target, async () => {
                const { url } = await call("/link-social", { provider: "github", callbackURL: "/account#gizlets", errorCallbackURL: "/account#gizlets" });
                location.assign(url);
              }),
            }, s.connectGithub)
          : null;
        return ghBody.replaceChildren(el("p", { class: "note" }, s.noGithub), btn);
      }
      ghBody.replaceChildren(el("p", { class: "note" }, s.loadingRepos));
      try {
        ghRepos ??= await hostedApi("GET", "/api/v1/me/github/repos");
      } catch (err) {
        return ghBody.replaceChildren(el("p", { class: "pub-problem" }, err.message));
      }
      if (!ghRepos.linked) return ghBody.replaceChildren(el("p", { class: "note" }, s.noGithub));
      const search = el("input", { type: "search", placeholder: s.searchRepos, "aria-label": s.searchRepos, class: "pub-search" });
      const list = el("div", { class: "gm-repo-list" });
      const rows = ghRepos.repos.map((r) => {
        const selectableStore = r.reason === "store_gizlet" && r.can_manage && r.gizlet_repo;
        const canPick = r.bindable || selectableStore;
        const action = canPick
          ? el("button", {
              type: "button",
              class: "secondary small",
              onclick: () => selectRepo(selectableStore
                ? { repo: r.repo, storeGizlet: true, gizletRepo: r.gizlet_repo, gizletId: r.gizlet_id }
                : { repo: r.repo, storeGizlet: false }),
            }, selectableStore ? s.selectStoreGizlet : s.selectRepo)
          : el("small", { class: "note" }, fmt(s.reasons[r.reason] ?? r.reason, { to: r.bound_to ?? "" }));
        const sub = [r.permission, r.private ? s.private : null, selectableStore ? (r.gizlet_id ? `${HOST}/${r.gizlet_id}` : s.existingStoreGizlet) : null].filter(Boolean).join(" · ");
        return el("div", { class: `pub-repo${canPick ? "" : " off"}`, "data-name": r.repo.toLowerCase() },
          el("div", {}, el("b", {}, r.repo), el("small", { class: "note" }, sub)),
          action);
      });
      const typed = el("button", { type: "button", class: "secondary small", hidden: true }, s.bindTyped);
      search.addEventListener("input", () => {
        const q = search.value.trim().toLowerCase();
        for (const row of rows) row.hidden = !!q && !row.dataset.name.includes(q);
        typed.hidden = !/^[\w.-]+\/[\w.-]+$/.test(q) || rows.some((row) => row.dataset.name === q);
      });
      typed.addEventListener("click", () => selectRepo({ repo: search.value.trim(), storeGizlet: false }));
      list.replaceChildren(...rows);
      ghBody.replaceChildren(search, typed, list);
    }

    ghCheck.addEventListener("change", () => {
      if (!ghCheck.checked) {
        selectRepo(null);
        ghBody.hidden = true;
      } else {
        ghBody.hidden = Boolean(selectedRepo);
        if (!selectedRepo) loadGithubPicker();
      }
    });

    submitBtn.addEventListener("click", async () => {
      problemBox.hidden = true;
      const gizletId = idInput.value.trim().toLowerCase();
      submitBtn.disabled = true;
      try {
        if (selectedRepo?.storeGizlet) {
          await api("PUT", `/api/v1/me/gizlets/${selectedRepo.gizletRepo}/link`, { id: gizletId });
          createDialog.close();
          await router.forget();
          say(fmt(t.linkSaved, { url: `${HOST}/${gizletId}`, name: selectedRepo.repo }));
          router.navigate(`/account/gizlets/${selectedRepo.gizletRepo}`);
          return;
        }
        if (!handle) {
          const saved = await api("PUT", "/api/v1/me/handle", { handle: handleInput.value.trim() });
          handle = saved.handle;
          acct.dataset.handle = handle;
          if (handleForm) {
            handleForm.dataset.current = handle;
            handleForm.elements.handle.value = handle;
          }
          const page = document.querySelector("#fame-page");
          if (page) { page.href = `/@${handle}`; page.hidden = false; }
        }
        const slug = inspected?.hosted?.split("/")[2] || gizletId;
        const payload = {
          slug,
          gizlet_id: gizletId,
          id: appIdInput.value.trim(),
          name: nameInput.value.trim() || gizletId,
          ...(selectedRepo ? { github_repo: selectedRepo.repo } : {}),
        };
        const made = await hostedApi("POST", "/api/v1/hosted", payload);
        createDialog.close();
        await router.forget();
        say(fmt(s.created, { repo: made.repo }));
        router.navigate(`/account/gizlets/${made.repo}`);
      } catch (err) {
        problemBox.textContent = err.message;
        problemBox.hidden = false;
        syncSubmit();
      }
    });

    createDialog.replaceChildren(
      el("h2", {}, s.createGizletTitle),
      el("p", { class: "note" }, s.createGizletLede),
      handleWrap,
      el("div", { class: "gm-create-sec" },
        el("label", { class: "pub-field" },
          s.gizletIdLabel,
          el("span", { class: "pub-input" }, el("span", {}, `${HOST}/`), idInput)),
        idFeedback),
      hostedFields,
      ghSection,
      problemBox,
      el("div", { class: "pub-actions" },
        el("button", { type: "button", class: "secondary", onclick: () => createDialog.close() }, s.cancel),
        submitBtn),
    );
    syncSubmit();
    createDialog.showModal();
    (handle ? idInput : handleInput).focus();
  }

  root.querySelector("#gizlet-new-btn")?.addEventListener("click", openCreateDialog, { signal });
  for (const btn of root.querySelectorAll(".gizlet-new-trigger")) {
    btn.addEventListener("click", openCreateDialog, { signal });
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
