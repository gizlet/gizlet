// The account page's Users tab (views/account.js): admins give existing accounts the blog editor and
// app curator roles, or take them away (/api/v1/me/staff, src/roles.ts). Admins themselves are set
// by the site's operators with the admin token.
import { fmt } from "../auth.js";
import { busy, caller, el, say, strings } from "../staff.js";

const GRANTABLE = ["editor", "curator"];

export async function mount(root, signal) {
  const members = root.querySelector("#staff-members");
  if (!members) return;
  const all = await strings();
  if (signal.aborted) return;
  const t = all.staff.users;
  const roles = all.staff.roles;
  const api = caller(all.staff);
  const none = root.querySelector("#staff-none");
  const found = root.querySelector("#staff-found");
  const findForm = root.querySelector("#staff-find");
  const me = members.dataset.me;
  const nameOf = (u) => u.name || u.email;

  /** One account: who it is, and a switch for each role an admin may give. */
  function card(u, tag = "li") {
    const admin = u.roles.includes("admin");
    return el(
      tag,
      { class: "blog-member staff-member" },
      el("div", { class: "blog-who" }, el("b", {}, nameOf(u), u.user_id === me ? ` (${t.you})` : ""), el("small", {}, u.email)),
      el(
        "div",
        { class: "staff-roles" },
        admin ? el("span", { class: "pill ok" }, roles.admin) : null,
        GRANTABLE.map((role) =>
          el(
            "label",
            { class: "staff-role" },
            el("input", { type: "checkbox", "data-role": role, checked: admin || u.roles.includes(role), disabled: admin, onchange: (e) => toggle(u, role, e.currentTarget) }),
            roles[role],
          ),
        ),
      ),
    );
  }

  async function toggle(u, role, box) {
    const granted = box.checked;
    if (!granted && !confirm(fmt(t.confirmRevoke, { name: nameOf(u), role: roles[role] }))) {
      box.checked = true;
      return;
    }
    box.disabled = true;
    try {
      await api(granted ? "PUT" : "DELETE", `/api/v1/me/staff/members/${encodeURIComponent(u.user_id)}/roles/${role}`);
      say(fmt(granted ? t.granted : t.revoked, { name: nameOf(u), role: roles[role] }));
      found.replaceChildren();
      await load();
    } catch (err) {
      box.checked = !granted;
      say(err.message);
    } finally {
      box.disabled = false;
    }
  }

  async function load() {
    const { members: list } = await api("GET", "/api/v1/me/staff/members");
    members.replaceChildren(...list.map((u) => card(u)));
    members.hidden = !list.length;
    none.hidden = list.length > 0;
  }

  findForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const email = findForm.elements.email.value.trim();
    if (!email) return;
    busy(findForm.querySelector('button[type="submit"]'), async () => {
      try {
        const { user } = await api("GET", `/api/v1/me/staff/users?email=${encodeURIComponent(email)}`);
        found.replaceChildren(card(user, "div"));
      } catch (err) {
        if (err.code !== "no_user") throw err;
        found.replaceChildren(el("p", { class: "acct-note" }, t.noUser));
      }
    });
  }, { signal });

  // Loaded before router.js mounts the next tab's script: one request at a time.
  await load().catch((err) => say(err.message));
}
