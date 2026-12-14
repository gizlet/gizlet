// Sound effects, so moving around the site feels like a handheld's menus: a soft tick as the pointer,
// or the keyboard's focus, comes onto something that can be pressed (a brighter one on cartridges), a
// blip when it is pressed, a chime for a form's main button, a click for tabs, filters and choices, a
// cartridge going in when one opens its gizlet, and a rise and a fall as menus, drop-downs, sheets and
// dialogs open and close. Liking a gizlet sparkles (behaviors/community.js calls `play`).
// Explore's tag wheel clicks like a mouse wheel's notches as each tag turns past its middle (`notch`,
// behaviors/explore-tags.js).
//
// Every sound is synthesised with the Web Audio API as it plays: there are no files to load and
// nothing for the CSP to allow. router.js starts it. Browsers let a page make sound only once someone
// has pressed something on it, so the audio wakes on the first press and the ticks are silent until
// then. One press makes one sound, and it is the sound of what was pressed: a menu that opens from a
// press adds none of its own, and one that closes because the pointer went down elsewhere sounds only
// if what was pressed there makes no sound. On phones the sounds mix with whatever else is playing
// (`navigator.audioSession`).
//
// Widgets the keyboard works without clicks (the drop-downs, picker.js) sound from the state they show
// to assistive technology: `aria-expanded` opening and closing them, `aria-activedescendant` moving
// through their options, and the `change` of the <select> they set when one is chosen.
//
// The footer's switch (#sfx-toggle) turns them off, or on again, for this browser (localStorage, in
// every tab at once). <html data-sfx> says which, for the switch's label (site.css, "Sound effects"),
// since the footer is drawn again when the language changes.

const KEY = "gizlet-sfx";
const VOLUME = 0.4;
/** What can be pointed at and pressed. */
const PRESSABLE = 'a[href], button, summary, [role="tab"], [role="option"], [role="button"], input[type="checkbox"], input[type="radio"], input[type="submit"], input[type="button"]';
/** A tick this soon after the sound of the same press is left out: focus a dialog gives as it opens, say. */
const SAME_PRESS_MS = 200;
/** Menus and dialogs that open or close longer than this after any input did so by themselves, quietly. */
const INPUT_MS = 1000;
/** Keys that move the focus, which ticks like the pointer does; focus given back by a closing dialog does not. */
const MOVE_KEYS = new Set(["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"]);
/** Ticks closer together than this, from a sweep across a row of links, are one. */
const TICK_GAP_MS = 45;
/** A wheel turned faster than this clicks no faster: its notches run together. */
const NOTCH_GAP_MS = 32;

// The C major pentatonic, so sounds that overlap agree.
const C5 = 523.25, E5 = 659.25, G5 = 783.99, A5 = 880, C6 = 1046.5, D6 = 1174.66, E6 = 1318.51, G6 = 1567.98, C7 = 2093;

const root = document.documentElement;
let on = true;
let started = false;
let audio = null;
let out = null;
let hiss = null;
let soundedAt = -Infinity;
let tickedAt = -Infinity;
let notchedAt = -Infinity;
let inputAt = -Infinity;
/** Presses and keys so far, and the one that last made a sound: each makes one. */
let inputs = 0;
let answered = -1;
/** The last key that moves the focus (MOVE_KEYS), by its place in `inputs`. */
let moving = -1;
/** A pointer is down, and the sound that followed its going down, which waits for what it presses. */
let pressing = false;
let held = null;
/** Disclosures a press on their summary has sounded for, with whether it opens them: their `toggle` is that press's. */
const foretold = new WeakMap();
let pointed = null;
let x;
let y;

/** A note of `wave` at `from` Hz, gliding to `to`, `at` seconds from now and `len` long. */
function tone(from, { to = from, at = 0, len = 0.06, gain = 0.3, wave = "square" } = {}) {
  const t = audio.currentTime + at;
  const osc = audio.createOscillator();
  const env = audio.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(from, t);
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, t + len);
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(gain, t + 0.005);
  env.gain.exponentialRampToValueAtTime(0.0001, t + len);
  osc.connect(env).connect(out);
  osc.start(t);
  osc.stop(t + len + 0.01);
}

/** A burst of noise around `freq` Hz: plastic meeting plastic. */
function clack(freq, { at = 0, len = 0.035, gain = 0.6 } = {}) {
  if (!hiss) {
    hiss = audio.createBuffer(1, Math.ceil(audio.sampleRate * 0.1), audio.sampleRate);
    const data = hiss.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const t = audio.currentTime + at;
  const src = audio.createBufferSource();
  const band = audio.createBiquadFilter();
  const env = audio.createGain();
  src.buffer = hiss;
  band.type = "bandpass";
  band.frequency.value = freq;
  band.Q.value = 1.5;
  env.gain.setValueAtTime(gain, t);
  env.gain.exponentialRampToValueAtTime(0.0001, t + len);
  src.connect(band).connect(env).connect(out);
  src.start(t);
  src.stop(t + len + 0.01);
}

const arpeggio = (notes, { at = 0, step = 0.05, len = 0.07, last = 0.16, gain = 0.16, wave = "square" } = {}) =>
  notes.forEach((f, i) => tone(f, { at: at + i * step, len: i === notes.length - 1 ? last : len, gain, wave }));

const SOUNDS = {
  /** The pointer or focus comes onto something that can be pressed; a little off pitch each time, like a real switch. */
  tick: () => tone(D6 * (0.98 + Math.random() * 0.04), { len: 0.03, gain: 0.09 }),
  /** ...onto a cartridge. */
  cart: () => {
    tone(G5, { len: 0.035, gain: 0.1 });
    tone(D6, { at: 0.03, len: 0.045, gain: 0.1 });
  },
  /** A link or a button. */
  press: () => {
    tone(A5, { len: 0.05, gain: 0.16 });
    tone(E6, { at: 0.04, len: 0.08, gain: 0.16 });
  },
  /** A form's main button, and the sounds coming on. */
  confirm: () => arpeggio([E5, A5, E6]),
  /** Tabs, filters and choices. */
  click: () => tone(C6, { to: E6, len: 0.05, gain: 0.32, wave: "triangle" }),
  open: () => {
    tone(C5, { to: C6, len: 0.09, gain: 0.13 });
    tone(G6, { at: 0.07, len: 0.07, gain: 0.26, wave: "triangle" });
  },
  close: () => tone(C6, { to: C5, len: 0.1, gain: 0.13 }),
  /** A cartridge opens its gizlet: it clacks into the slot and boots. */
  insert: () => {
    clack(1400);
    tone(196, { to: 98, len: 0.08, gain: 0.5, wave: "triangle" });
    arpeggio([G5, C6, G6], { at: 0.07, len: 0.06, last: 0.14, gain: 0.14 });
  },
  like: () => arpeggio([C6, E6, G6, C7], { step: 0.045, len: 0.08, last: 0.3, gain: 0.34, wave: "triangle" }),
  unlike: () => tone(G5, { to: C5, len: 0.12, gain: 0.34, wave: "triangle" }),
  /** A wheel turning past a notch: a dry click, a little off pitch each time. */
  notch: () => {
    const pitch = 0.96 + Math.random() * 0.08;
    clack(2600 * pitch, { len: 0.014, gain: 0.32 });
    tone(G6 * pitch, { len: 0.012, gain: 0.045, wave: "triangle" });
  },
};

function read() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function turn(value, save = false) {
  on = value;
  root.dataset.sfx = on ? "on" : "off";
  if (save) {
    try {
      localStorage.setItem(KEY, on ? "on" : "off");
    } catch {
      // Private mode: on or off for this page only.
    }
  }
  if (!on) audio?.suspend().catch(() => {});
}

/** Start the audio, or wake it. Only an input lets a page start it. */
function wake() {
  if (!on) return;
  if (!audio) {
    if (typeof AudioContext !== "function" || navigator.userActivation?.isActive === false) return;
    if (navigator.audioSession) navigator.audioSession.type = "ambient";
    audio = new AudioContext({ latencyHint: "interactive" });
    const soften = audio.createBiquadFilter();
    soften.type = "lowpass";
    soften.frequency.value = 6000;
    out = audio.createGain();
    out.gain.value = VOLUME;
    out.connect(soften).connect(audio.destination);
  }
  if (audio.state !== "running") audio.resume().catch(() => {});
}

function sound(name) {
  if (!on || !audio) return;
  if (audio.state !== "running") audio.resume().catch(() => {});
  SOUNDS[name]();
}

/**
 * Play a sound (SOUNDS) now. One `after` a press (a menu it opened or closed) plays only if the press
 * made none yet, and while a pointer is down it waits to see whether what it presses makes one.
 */
export function play(name, { after = false } = {}) {
  if (after && answered === inputs) return;
  if (after && pressing) {
    held = name;
    return;
  }
  answered = inputs;
  soundedAt = performance.now();
  sound(name);
}

/** The pointer's press is over: what followed it sounds, unless the press made its own sound. */
function release() {
  pressing = false;
  const name = held;
  held = null;
  if (name) play(name, { after: true });
}

/**
 * A notch of a wheel turning past: a sound of its own, apart from presses and the sounds they make,
 * as a wheel turns many notches for one scroll or drag. Silent until a press has woken the audio.
 */
export function notch() {
  const now = performance.now();
  if (now - notchedAt < NOTCH_GAP_MS) return;
  notchedAt = now;
  sound("notch");
}

function tick(el) {
  const now = performance.now();
  if (now - tickedAt < TICK_GAP_MS || (answered === inputs && now - soundedAt < SAME_PRESS_MS) || el.matches(":disabled, [aria-disabled='true']")) return;
  tickedAt = now;
  sound(el.matches(".cart") ? "cart" : "tick");
}

/** Whether the focus, or a list's active option, is moving because of the key just pressed. */
const keyMoved = () => moving === inputs && performance.now() - inputAt < SAME_PRESS_MS;

/**
 * The sound of pressing `el`: opening or closing for summaries and `aria-expanded` buttons (as their
 * state is before the press), none for likes (which sound once saved) and what closes a dialog (whose
 * closing sounds).
 */
function pressSound(el) {
  if (el.matches(":disabled, [aria-disabled='true'], button.like, button.helpful-btn, .sheet-close, form[method='dialog'] :is(button:not([type='button']), input[type='submit'])")) return null;
  if (el.localName === "summary") return el.parentElement?.open ? "close" : "open";
  if (el.hasAttribute("aria-expanded")) return el.getAttribute("aria-expanded") === "true" ? "close" : "open";
  if (el.matches(".cart")) return "insert";
  if (el.matches("[aria-haspopup='dialog']")) return "open";
  if (el.matches('[role="tab"], [role="option"], [aria-pressed], [data-filter-list] a, input[type="checkbox"], input[type="radio"]')) return "click";
  if (el.matches(".btn.sun, .btn.cobalt") || (el.type === "submit" && el.form)) return "confirm";
  return "press";
}

/** Make the site's controls sound as they are pointed at and pressed; router.js calls it once. */
export function startSounds() {
  if (started) return;
  started = true;
  turn(read() !== "off");
  addEventListener("storage", (e) => {
    if (e.key === KEY || e.key === null) turn(read() !== "off");
  });

  const input = () => {
    inputs++;
    inputAt = performance.now();
    wake();
  };
  document.addEventListener("pointerdown", () => {
    input();
    pressing = true;
    held = null;
  }, true);
  // After the click that follows, if one does.
  for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, () => setTimeout(release), true);
  document.addEventListener("keydown", (e) => {
    input();
    if (MOVE_KEYS.has(e.key)) moving = inputs;
  }, true);

  document.addEventListener("pointermove", (e) => {
    x = e.clientX;
    y = e.clientY;
  }, { capture: true, passive: true });
  // A pointer comes onto something before it moves over it, so one still where it was last moved is
  // the page scrolling or changing under it, which does not tick.
  document.addEventListener("pointerover", (e) => {
    if (e.pointerType !== "mouse") return;
    const el = e.target.closest?.(PRESSABLE) ?? null;
    if (el === pointed) return;
    pointed = el;
    if (el && (e.clientX !== x || e.clientY !== y)) tick(el);
  }, { capture: true, passive: true });
  document.addEventListener("focusin", (e) => {
    const el = e.target;
    if (keyMoved() && el.matches?.(PRESSABLE) && el.matches(":focus-visible")) tick(el);
  }, true);

  document.addEventListener("click", (e) => {
    if (!e.isTrusted) return;
    // A tap or a pen may only start the audio once lifted, which is after `pointerdown`.
    wake();
    const el = e.target.closest?.(PRESSABLE);
    if (el?.id === "sfx-toggle") {
      held = null;
      pressing = false;
      turn(!on, true);
      wake();
      return play("confirm");
    }
    const name = el && pressSound(el);
    if (!name) return release();
    if (el.localName === "summary" && el.parentElement?.localName === "details") foretold.set(el.parentElement, name === "open");
    held = null;
    pressing = false;
    play(name);
  }, true);
  document.addEventListener("toggle", (e) => {
    const el = e.target;
    // Browsers may hold it back behind the input that follows, which must not take it for its own.
    if (el.localName === "details" && foretold.has(el)) {
      const open = foretold.get(el);
      foretold.delete(el);
      if (open === el.open) return;
    }
    if (performance.now() - inputAt > INPUT_MS) return;
    if (el.localName === "details") play(el.open ? "open" : "close", { after: true });
    else if (el.localName === "dialog" && el.open) play("open", { after: true });
  }, true);
  document.addEventListener("close", (e) => {
    if (e.target.localName === "dialog" && performance.now() - inputAt < INPUT_MS) play("close", { after: true });
  }, true);
  document.addEventListener("change", (e) => {
    if (e.target.localName === "select" && performance.now() - inputAt < INPUT_MS) play("click", { after: true });
  }, true);
  new MutationObserver((records) => {
    if (performance.now() - inputAt > INPUT_MS) return;
    for (const { target, attributeName, oldValue } of records) {
      const value = target.getAttribute(attributeName);
      if (value === oldValue) continue;
      // Set for the first time, as a widget is made, it is not one opening or closing.
      if (attributeName === "aria-expanded" && oldValue !== null) play(value === "true" ? "open" : "close", { after: true });
      else if (attributeName === "aria-activedescendant" && value && keyMoved()) tick(target);
    }
  }).observe(document.body, { subtree: true, attributeFilter: ["aria-expanded", "aria-activedescendant"], attributeOldValue: true });
}
