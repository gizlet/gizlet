// The controls page (views/controllers.js): edit the keyboard mapping, swap A and B on controllers,
// set the dead zones, try them, and keep them in the account or this browser (input-mapping.js).
// Every change is saved at once. The rules are gizlet-input's, served at /sdk/input/.
import { createHost, defaultConfig, isReserved, KEYS, parseConfig, TARGETS, toFile } from "/sdk/input/1.js";
import { keyCap, loadMapping, saveMapping } from "../input-mapping.js";

const strings = () => JSON.parse(document.getElementById("player-i18n")?.textContent ?? "null");

export async function mount(root, signal) {
  const keysBox = root.querySelector("#ctl-keys");
  if (!keysBox) return;
  const p = strings() ?? {};
  const where = root.querySelector("#ctl-where");
  const status = root.querySelector("#ctl-status");
  const lights = root.querySelector("#ctl-lights");
  const swap = root.querySelector("#ctl-swap");
  const dead = root.querySelector("#ctl-dead");

  let { mapping, signedIn } = await loadMapping();
  // Left while the mapping loaded: start nothing, or its key handlers would outlive the page.
  if (signal.aborted) return;
  let file = toFile(mapping ? parseConfig(mapping) : defaultConfig());
  const defaults = JSON.stringify(toFile(defaultConfig()));
  where.textContent = signedIn ? p.account : p.local;

  // The test: the Gizlet buttons the keys and controllers press right now.
  const host = createHost({ config: file, allowKeyboardWithPad: true, onState: (state) => {
    lights.querySelectorAll("[data-bit]").forEach((el) => el.classList.toggle("on", (state.buttons >>> +el.dataset.bit & 1) === 1));
  } });
  signal.addEventListener("abort", () => host.stop());
  lights.replaceChildren(...TARGETS.slice(0, 16).map((name, bit) => {
    const el = document.createElement("span");
    el.className = "ctl-light";
    el.dataset.bit = String(bit);
    el.textContent = p.names?.[name] ?? name;
    return el;
  }));

  let saving = Promise.resolve();
  function changed() {
    const next = JSON.stringify(file) === defaults ? null : file;
    host.setConfig(file);
    render();
    status.textContent = "";
    saving = saving.then(() => saveMapping(next, signedIn)).then(() => { status.textContent = p.saved; }, () => { status.textContent = p.failed; });
  }

  // Waiting for the key to add to `target`; the next keydown anywhere answers.
  let listening = null;
  function onKey(event) {
    if (!listening) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const target = listening;
    listening = null;
    if (isReserved(event.code) || event.metaKey || event.ctrlKey || event.altKey) {
      status.textContent = (p.reserved ?? "").replace("{key}", keyCap(event.code));
      render();
      return;
    }
    if (!KEYS.includes(event.code)) { render(); return; }
    // A key acts as one button: binding it here takes it from any other.
    for (const t of TARGETS) file.keyboard[t] = file.keyboard[t].filter((k) => k !== event.code);
    file.keyboard[target].push(event.code);
    changed();
  }
  window.addEventListener("keydown", onKey, { capture: true, signal });

  function render() {
    keysBox.replaceChildren(...TARGETS.map((target) => {
      const row = document.createElement("div");
      row.className = "ctl-key-row";
      const name = document.createElement("span");
      name.className = "ctl-name";
      name.textContent = p.names?.[target] ?? target;
      const chips = document.createElement("span");
      chips.className = "ctl-chips";
      for (const code of file.keyboard[target]) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "ctl-chip";
        chip.innerHTML = "<kbd></kbd><span aria-hidden=\"true\">×</span>";
        chip.querySelector("kbd").textContent = keyCap(code);
        chip.setAttribute("aria-label", (p.remove ?? "{key}").replace("{key}", keyCap(code)));
        chip.addEventListener("click", () => {
          file.keyboard[target] = file.keyboard[target].filter((k) => k !== code);
          changed();
        });
        chips.append(chip);
      }
      if (!file.keyboard[target].length) {
        const none = document.createElement("span");
        none.className = "note";
        none.textContent = p.none;
        chips.append(none);
      }
      const add = document.createElement("button");
      add.type = "button";
      add.className = "btn small ctl-add";
      add.textContent = listening === target ? p.press : p.add;
      add.addEventListener("click", () => {
        listening = target;
        status.textContent = "";
        render();
      });
      row.append(name, chips, add);
      return row;
    }));
    swap.checked = file.gamepad.a.includes("south");
    dead.replaceChildren(...["left", "right"].map((side, i) => {
      const label = document.createElement("label");
      label.className = "ctl-row";
      const input = document.createElement("input");
      input.type = "range";
      input.min = "0";
      input.max = "0.9";
      input.step = "0.01";
      input.value = String(file.sticks[side].deadzone);
      const value = document.createElement("output");
      value.textContent = Number(input.value).toFixed(2);
      input.addEventListener("input", () => { value.textContent = Number(input.value).toFixed(2); });
      input.addEventListener("change", () => { file.sticks[side].deadzone = Number(input.value); changed(); });
      label.append(`${p.deadzone?.[i] ?? side} `, input, value);
      return label;
    }));
  }

  swap.addEventListener("change", () => {
    [file.gamepad.a, file.gamepad.b] = [file.gamepad.b, file.gamepad.a];
    changed();
  }, { signal });
  root.querySelector("#ctl-restore").addEventListener("click", () => {
    file = JSON.parse(defaults);
    changed();
  }, { signal });
  render();
}
