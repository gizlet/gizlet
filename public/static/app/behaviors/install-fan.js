// Install page OS image decks (views/install.js): click a deck card to fan out its supported
// handhelds and board revisions with responsive geometry (desktop single/two-tier radial fan,
// tablet/mobile horizontal swipe-fan rail, and reduced-motion fallback), switch H700 LPDDR4/LPDDR3
// downloads inline, and jump straight to a supported card from catalog search.
export function mount(root, signal) {
  const choose = root.querySelector("#choose");
  const grid = choose?.querySelector("[data-deck-grid]");
  const sharedHost = choose?.querySelector("#shared-drawer-host");
  if (!choose || !grid || !sharedHost) return;

  const panels = new Map();
  const mobileHosts = new Map();
  const deckCards = new Map();
  for (const slot of grid.querySelectorAll("[data-slot]")) {
    const id = slot.dataset.slot;
    const card = slot.querySelector(".deck-card");
    const host = slot.querySelector("[data-mobile-host]");
    const panel = host?.querySelector("[data-fan-panel]");
    if (id && card && host && panel) {
      deckCards.set(id, card);
      mobileHosts.set(id, host);
      panels.set(id, panel);
    }
  }
  if (!panels.size) return;

  choose.classList.add("fan-enhanced");

  const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const computeMode = (w) => (w < 580 ? "mobile" : w < 860 ? "rail" : "fan");

  let openDeckId = null;
  let currentMode = computeMode(choose.clientWidth || innerWidth);
  let desktopPositions = [];
  let hoveredIdx = -1;
  const timers = new Set();

  const later = (fn, ms) => {
    const id = setTimeout(() => {
      timers.delete(id);
      if (!signal.aborted) fn();
    }, ms);
    timers.add(id);
    return id;
  };
  const clearTimers = () => {
    for (const id of timers) clearTimeout(id);
    timers.clear();
  };

  function setDrawerModeClasses(panel) {
    const arena = panel.querySelector("[data-fan-arena]");
    if (!arena) return;
    const cards = panel.querySelectorAll(".m-card").length;
    arena.classList.toggle("mode-fan", currentMode === "fan");
    arena.classList.toggle("mode-rail", currentMode === "rail");
    arena.classList.toggle("mode-mobile", currentMode === "mobile");
    arena.classList.toggle("two-tier", currentMode === "fan" && cards > 6);
  }

  function syncDeckChrome() {
    for (const [id, card] of deckCards) {
      const open = openDeckId === id;
      card.classList.toggle("is-open", open);
      card.classList.toggle("is-dimmed", Boolean(openDeckId) && !open);
      const btn = card.querySelector("[data-toggle-deck]");
      btn?.setAttribute("aria-expanded", String(open));
      const cue = card.querySelector(".deck-expand-cue");
      const label = cue?.querySelector(".cue-label");
      if (cue && label) label.textContent = open ? cue.dataset.cueClose : cue.dataset.cueOpen;
    }
  }

  function parkAllPanels() {
    for (const [id, panel] of panels) {
      panel.hidden = true;
      const home = mobileHosts.get(id);
      if (home && panel.parentElement !== home) home.append(panel);
    }
  }

  function syncActiveVariantDownload(deckId) {
    const card = deckCards.get(deckId);
    const panel = panels.get(deckId);
    if (!card || !panel) return;
    const visiblePane = card.querySelector(".dl-variant-pane:not([hidden])");
    const link = visiblePane?.querySelector("[data-variant-href]");
    const dockDl = panel.querySelector("[data-dock-dl]");
    if (dockDl) {
      if (link) {
        dockDl.hidden = false;
        dockDl.setAttribute("href", link.dataset.variantHref);
        dockDl.textContent = link.dataset.variantFile;
      } else {
        dockDl.hidden = true;
      }
    }
  }

  function syncDock(panel, cardEl) {
    const dock = panel.querySelector("[data-model-dock]");
    if (!dock || !cardEl) return;
    const set = (sel, text) => {
      const el = dock.querySelector(sel);
      if (el) el.textContent = text;
    };
    set("[data-dock-name]", cardEl.dataset.cardName ?? "");
    set("[data-dock-dtb]", cardEl.dataset.cardDtb ?? "");
    set("[data-dock-screen]", cardEl.dataset.cardScreen ?? "");
    set("[data-dock-slot]", cardEl.dataset.cardSlot ?? "");
    set("[data-dock-note]", cardEl.dataset.cardNote ?? "");
    const tag = dock.querySelector("[data-dock-tag]");
    if (tag) {
      tag.textContent = cardEl.dataset.cardTag ?? "";
      tag.className = `m-card-tag tag-${cardEl.dataset.cardTagKind ?? "community"}`;
    }
    const guide = dock.querySelector("[data-dock-guide]");
    if (guide) guide.setAttribute("href", cardEl.getAttribute("href") ?? "/install");

    const allCards = [...panel.querySelectorAll(".m-card")];
    const idx = allCards.indexOf(cardEl) + 1;
    const counter = panel.querySelector("[data-rail-counter]");
    if (counter && idx > 0) {
      counter.textContent = `${counter.dataset.railPrefix} ${idx} / ${counter.dataset.total}`;
    }
  }

  function computeDesktopPositions(count, arenaW) {
    const positions = [];
    const halfCardSafe = 96;
    const maxAllowedSpread = Math.max(0, arenaW / 2 - halfCardSafe);

    if (count === 1) {
      positions.push({ x: 0, y: 18, rot: 0, z: 10, row: 0 });
      return positions;
    }
    if (count <= 6) {
      const maxSpread = Math.min(maxAllowedSpread, (count - 1) * 78);
      const maxAngle = Math.min(20, (count - 1) * 3.8);
      const arcDrop = 26;
      for (let i = 0; i < count; i++) {
        const t = (i / (count - 1)) * 2 - 1;
        positions.push({
          x: Math.round(t * maxSpread),
          y: Math.round(14 + t * t * arcDrop),
          rot: Number((t * maxAngle).toFixed(2)),
          z: 10 + i,
          row: 0,
        });
      }
      return positions;
    }

    const backCount = Math.floor(count / 2);
    const frontCount = count - backCount;
    const backSpread = Math.min(maxAllowedSpread * 0.9, (backCount - 1) * 84);
    const frontSpread = Math.min(maxAllowedSpread, (frontCount - 1) * 82);

    for (let i = 0; i < backCount; i++) {
      const t = backCount === 1 ? 0 : (i / (backCount - 1)) * 2 - 1;
      positions.push({
        x: Math.round(t * backSpread),
        y: Math.round(12 + t * t * 20),
        rot: Number((t * 14).toFixed(2)),
        z: 5 + i,
        row: 0,
      });
    }
    for (let j = 0; j < frontCount; j++) {
      const t = frontCount === 1 ? 0 : (j / (frontCount - 1)) * 2 - 1;
      positions.push({
        x: Math.round(t * frontSpread),
        y: Math.round(202 + t * t * 24),
        rot: Number((t * 16).toFixed(2)),
        z: 20 + j,
        row: 1,
      });
    }
    return positions;
  }

  function applyDesktopPositions(cardEls, instant) {
    const noMotion = reducedMotion();
    cardEls.forEach((el, i) => {
      const base = desktopPositions[i];
      if (!base) return;
      let { x, y, z } = base;
      let rot = noMotion ? 0 : base.rot;
      let sc = 1;
      const isHovered = i === hoveredIdx;
      const isSelected = el.classList.contains("is-selected");

      if (hoveredIdx >= 0 && !isHovered) {
        const hov = desktopPositions[hoveredIdx];
        if (hov && hov.row === base.row) {
          const dir = i < hoveredIdx ? -1 : 1;
          const dist = Math.abs(i - hoveredIdx);
          x += dir * (dist === 1 ? 18 : 8);
        }
      }
      if (isHovered) {
        y -= 20;
        rot = 0;
        sc = 1.07;
        z = 60;
      } else if (isSelected) {
        y -= 10;
        rot = noMotion ? 0 : Number((base.rot * 0.35).toFixed(2));
        sc = 1.03;
        z = 45;
      }

      if (instant) el.classList.add("settled");
      el.style.setProperty("--tx", `${x}px`);
      el.style.setProperty("--ty", `${y}px`);
      el.style.setProperty("--rot", `${rot}deg`);
      el.style.setProperty("--sc", `${sc}`);
      el.style.setProperty("--op", "1");
      el.style.setProperty("--zi", `${z}`);
    });
  }

  function layoutDesktopFan(panel, animate) {
    const layer = panel.querySelector("[data-fan-layer]");
    if (!layer) return;
    const cardEls = [...layer.querySelectorAll(".m-card")];
    const arenaW = layer.clientWidth || choose.clientWidth || 960;
    desktopPositions = computeDesktopPositions(cardEls.length, arenaW);
    hoveredIdx = -1;
    const noMotion = reducedMotion();
    const deckIdx = Number(panel.dataset.deckIndex ?? 1);

    if (animate && !noMotion) {
      const originX = Math.round((deckIdx - 1) * Math.min(arenaW * 0.3, 280));
      cardEls.forEach((el, i) => {
        el.classList.remove("settled");
        el.style.setProperty("--tx", `${originX}px`);
        el.style.setProperty("--ty", "-12px");
        el.style.setProperty("--rot", `${(deckIdx - 1) * 10 + (i % 2 === 0 ? -4 : 4)}deg`);
        el.style.setProperty("--sc", "0.62");
        el.style.setProperty("--op", "0");
        el.style.setProperty("--zi", `${desktopPositions[i].z}`);
        el.style.setProperty("--delay", `${i * 22}ms`);
      });
      requestAnimationFrame(() => {
        if (signal.aborted) return;
        requestAnimationFrame(() => {
          if (signal.aborted) return;
          applyDesktopPositions(cardEls, false);
          later(() => {
            for (const el of cardEls) {
              el.classList.add("settled");
              el.style.setProperty("--delay", "0ms");
            }
          }, cardEls.length * 22 + 540);
        });
      });
    } else {
      for (const el of cardEls) el.style.setProperty("--delay", "0ms");
      applyDesktopPositions(cardEls, true);
    }
  }

  function layoutRailFan(panel, animate) {
    const layer = panel.querySelector("[data-fan-layer]");
    if (!layer) return;
    const cardEls = [...layer.querySelectorAll(".m-card")];
    const noMotion = reducedMotion();
    const angles = [-3, 1.5, -1.5, 2.5, -2, 1];

    if (animate && !noMotion) {
      cardEls.forEach((el, i) => {
        el.style.setProperty("--rx", `${-Math.min(i * 42, 160)}px`);
        el.style.setProperty("--rrot", `${-10 + (i % 3) * 3}deg`);
        el.style.setProperty("--rsc", "0.84");
        el.style.setProperty("--rop", "0");
        el.style.setProperty("--delay", `${i * 26}ms`);
      });
      requestAnimationFrame(() => {
        if (signal.aborted) return;
        requestAnimationFrame(() => {
          if (signal.aborted) return;
          cardEls.forEach((el, i) => {
            const sel = el.classList.contains("is-selected");
            el.style.setProperty("--rx", "0px");
            el.style.setProperty("--rrot", `${sel ? 0 : angles[i % angles.length]}deg`);
            el.style.setProperty("--rsc", sel ? "1.03" : "1");
            el.style.setProperty("--rop", "1");
          });
        });
      });
    } else {
      cardEls.forEach((el, i) => {
        const sel = el.classList.contains("is-selected");
        el.style.setProperty("--delay", "0ms");
        el.style.setProperty("--rx", "0px");
        el.style.setProperty("--rrot", noMotion || sel ? "0deg" : `${angles[i % angles.length]}deg`);
        el.style.setProperty("--rsc", sel ? "1.03" : "1");
        el.style.setProperty("--rop", "1");
      });
    }
    const selEl = layer.querySelector(".m-card.is-selected");
    if (selEl) {
      later(() => selEl.scrollIntoView({ behavior: noMotion ? "auto" : "smooth", block: "nearest", inline: "center" }), animate ? 120 : 0);
    }
  }

  function showOpenPanel(animate) {
    clearTimers();
    parkAllPanels();
    syncDeckChrome();
    if (!openDeckId) return;
    const panel = panels.get(openDeckId);
    if (!panel) return;
    const host = currentMode === "mobile" ? mobileHosts.get(openDeckId) : sharedHost;
    if (host && panel.parentElement !== host) host.append(panel);
    panel.hidden = false;
    setDrawerModeClasses(panel);
    syncActiveVariantDownload(openDeckId);
    const selected = panel.querySelector(".m-card.is-selected") ?? panel.querySelector(".m-card");
    if (selected) syncDock(panel, selected);
    if (currentMode === "fan") layoutDesktopFan(panel, animate);
    else layoutRailFan(panel, animate);
  }

  function selectCard(panel, cardEl) {
    const cardEls = [...panel.querySelectorAll(".m-card")];
    for (const el of cardEls) {
      const active = el === cardEl;
      el.classList.toggle("is-selected", active);
      el.setAttribute("aria-current", String(active));
    }
    syncDock(panel, cardEl);
    if (currentMode === "fan") applyDesktopPositions(cardEls, true);
    else layoutRailFan(panel, false);
  }

  // Hover magnetic lift inside each fan layer
  for (const panel of panels.values()) {
    const layer = panel.querySelector("[data-fan-layer]");
    if (!layer) continue;
    layer.addEventListener("pointerover", (e) => {
      if (currentMode !== "fan" || e.pointerType === "touch") return;
      const card = e.target.closest(".m-card");
      if (!card || !layer.contains(card)) return;
      const cardEls = [...layer.querySelectorAll(".m-card")];
      const idx = cardEls.indexOf(card);
      if (idx !== hoveredIdx) {
        hoveredIdx = idx;
        applyDesktopPositions(cardEls, true);
      }
    }, { signal });
    layer.addEventListener("pointerleave", () => {
      if (currentMode !== "fan" || hoveredIdx === -1) return;
      hoveredIdx = -1;
      applyDesktopPositions([...layer.querySelectorAll(".m-card")], true);
    }, { signal });
  }

  choose.addEventListener("click", (e) => {
    // 1. Toggle a deck fan
    const toggle = e.target.closest("[data-toggle-deck]");
    if (toggle) {
      const id = toggle.dataset.toggleDeck;
      openDeckId = openDeckId === id ? null : id;
      showOpenPanel(true);
      return;
    }

    // 2. Close button inside drawer
    if (e.target.closest("[data-close-fan]")) {
      openDeckId = null;
      showOpenPanel(false);
      return;
    }

    // 3. Variant switch (e.g. H700 LPDDR4 / LPDDR3)
    const vBtn = e.target.closest("[data-variant]");
    if (vBtn) {
      const dId = vBtn.dataset.deck;
      const vId = vBtn.dataset.variant;
      const card = deckCards.get(dId);
      if (!card) return;
      for (const b of card.querySelectorAll("[data-variant]")) {
        const active = b.dataset.variant === vId;
        b.classList.toggle("active", active);
        b.setAttribute("aria-pressed", String(active));
      }
      for (const pane of card.querySelectorAll("[data-variant-pane]")) {
        pane.hidden = pane.dataset.variantPane !== vId;
      }
      if (openDeckId === dId) syncActiveVariantDownload(dId);
      return;
    }

    // 4. Rail left/right arrows
    const arrow = e.target.closest("[data-rail-dir]");
    if (arrow && openDeckId) {
      const layer = panels.get(openDeckId)?.querySelector("[data-fan-layer]");
      layer?.scrollBy({ left: Number(arrow.dataset.railDir) * 220, behavior: reducedMotion() ? "auto" : "smooth" });
      return;
    }

    // 5. Card selection inside fan (first click selects in-place; clicking already-selected card or modifier-click navigates)
    const mCard = e.target.closest(".m-card");
    if (mCard && openDeckId) {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      if (!mCard.classList.contains("is-selected")) {
        e.preventDefault();
        const panel = panels.get(openDeckId);
        if (panel) selectCard(panel, mCard);
      }
    }
  }, { signal });

  choose.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && openDeckId) {
      const activeId = openDeckId;
      openDeckId = null;
      showOpenPanel(false);
      deckCards.get(activeId)?.querySelector("[data-toggle-deck]")?.focus();
    }
  }, { signal });

  // Jump from catalog search hit directly into the matching deck & card
  choose.addEventListener("gizlet:fan-jump", (e) => {
    const { deck, card } = e.detail ?? {};
    if (!deck || !panels.has(deck)) return;
    const wasOpen = openDeckId === deck;
    openDeckId = deck;
    const panel = panels.get(deck);
    const targetCard = panel.querySelector(`.m-card[data-card-key="${CSS.escape(card)}"]`) ?? panel.querySelector(".m-card");
    if (targetCard) {
      for (const el of panel.querySelectorAll(".m-card")) {
        const active = el === targetCard;
        el.classList.toggle("is-selected", active);
        el.setAttribute("aria-current", String(active));
      }
    }
    showOpenPanel(!wasOpen);
    choose.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
  }, { signal });

  // Initial collapsed state (keeps /install compact until user clicks a deck)
  choose.dataset.mode = currentMode;
  parkAllPanels();
  syncDeckChrome();

  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(() => {
      if (signal.aborted) return;
      const nextMode = computeMode(choose.clientWidth || innerWidth);
      const changed = nextMode !== currentMode;
      currentMode = nextMode;
      choose.dataset.mode = currentMode;
      if (openDeckId) {
        if (changed) showOpenPanel(false);
        else if (currentMode === "fan") layoutDesktopFan(panels.get(openDeckId), false);
      }
    });
    ro.observe(choose);
    signal.addEventListener("abort", () => ro.disconnect());
  }

  signal.addEventListener("abort", clearTimers);
}
