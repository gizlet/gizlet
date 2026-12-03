// The page Cloudflare Browser Run photographs for a Fame card's PNG (src/card.ts, views/card.js
// `capture`): one face, still, exactly as the card's page shows it at rest. `card` is the card alone,
// its corners transparent; `og` puts it on the dark bench for link previews. `<html data-ready>` says
// it is drawn.
import { HEIGHT, loadAvatar, loadFonts, stillFace, WIDTH } from "./fame-card.js";

const { card, side, frame } = JSON.parse(document.getElementById("card-data").textContent);
const canvas = document.querySelector("canvas.capture");

/** The bench the card lies on in previews: dark, with faint guilloché lines. */
function bench(ctx, width, height) {
  const ground = ctx.createRadialGradient(width / 2, height * 0.34, 0, width / 2, height * 0.34, width * 0.75);
  ground.addColorStop(0, "#2c2e34");
  ground.addColorStop(0.46, "#1d1e23");
  ground.addColorStop(1, "#121316");
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, width, height);
  ctx.save();
  ctx.translate(width / 2, height * 0.52);
  ctx.strokeStyle = "rgba(205,210,225,.055)";
  ctx.lineWidth = 0.7;
  for (let line = 0; line < 80; line++) {
    ctx.beginPath();
    for (let step = 0; step <= 240; step++) {
      const angle = (Math.PI * 2 * step) / 240;
      const radius = width * (0.2 + line * 0.0075) * (1 + 0.02 * Math.sin(9 * angle + line * 0.02) + 0.045 * Math.cos(4 * angle - line * 0.015));
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius * 0.62;
      if (step) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

(async () => {
  await loadFonts();
  const assets = { avatar: await loadAvatar(card.avatar_url) };
  const ctx = canvas.getContext("2d");
  if (frame === "og") {
    bench(ctx, canvas.width, canvas.height);
    const height = Math.round(canvas.height * 0.84);
    const width = Math.round((height * WIDTH) / HEIGHT);
    const left = Math.round((canvas.width - width) / 2);
    const top = Math.round((canvas.height - height) / 2);
    ctx.save();
    ctx.filter = "blur(18px)";
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = "#000";
    ctx.beginPath();
    ctx.roundRect(left + width * 0.03, top + height * 0.09, width * 0.94, height * 0.94, width * 0.06);
    ctx.fill();
    ctx.restore();
    ctx.drawImage(stillFace(side, card, assets, width, height), left, top);
  } else {
    ctx.drawImage(stillFace(side, card, assets, canvas.width, canvas.height), 0, 0);
  }
  document.documentElement.dataset.ready = "";
})();
