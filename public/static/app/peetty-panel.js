export async function createChatPanel(options) {
  const frame = document.createElement("iframe");
  frame.hidden = true;
  frame.title = "Peetty model connection";
  frame.src = new URL("../../../app/peetty-provider/", import.meta.url).href;
  const ready = new Promise((resolve, reject) => {
    frame.onload = () => {
      const create = frame.contentDocument?.defaultView?.createPeettyPanel;
      if (typeof create === "function") resolve(create);
      else reject(new Error("Peetty's model connection did not load"));
    };
    frame.onerror = () => reject(new Error("Peetty's model connection is unavailable"));
  });
  options.root.append(frame);
  let panel;
  let displayed = options.figure;
  try {
    const create = await ready;
    if (!frame.isConnected) throw new Error("Peetty was removed");
    panel = await create({
      ...options,
      portrait: () => options.portrait(displayed),
      async onFigure(figure) {
        if (!panel) return false;
        const applied = await options.onFigure(figure);
        if (applied) {
          displayed = figure;
          options.root.host.dispatchEvent(new CustomEvent("peetty-profile-figure", { detail: figure }));
        }
        return applied;
      },
    });
    return {
      ...panel,
      get isOpen() { return panel.isOpen; },
      setFigure(figure, current) {
        if (!current || current()) displayed = figure;
        return panel.setFigure(figure, current);
      },
      destroy() {
        try { panel.destroy(); } finally { frame.remove(); }
      },
    };
  } catch (error) {
    panel?.destroy();
    frame.remove();
    throw error;
  }
}
