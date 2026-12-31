/* The ring picture of a finished round: on the page as SVG, and as a PNG to keep or share. */
import { sponsorAt, mediaUrl } from "./site.js";
const INK = "#0B1F17", RED = "#C4260F", YELLOW = "#D8FF3E";
/** One bar for each hole inside a 300 x 300 square -> [{ path, color }] */
function bars(holes) {
  const step = 360 / holes.length, w = step * .42, P = (r, a) => { a = (a - 90) * Math.PI / 180; return (150 + r * Math.cos(a)).toFixed(2) + " " + (150 + r * Math.sin(a)).toFixed(2); };
  return holes.map((x, i) => { const r = 64 + Math.min(x.strokes, 6.4) * 13, a = i * step - w, b = i * step + w, big = 2 * w > 180 ? 1 : 0;
    return { path: `M${P(r, a)}A${r} ${r} 0 ${big} 1 ${P(r, b)}L${P(64, b)}A64 64 0 ${big} 0 ${P(64, a)}Z`, color: x.strokes < x.par ? RED : INK }; });
}
export const ringSvg = (holes, gross) => `<svg class="ring" viewBox="0 0 300 300" role="img" aria-label="Your round drawn as a ring. Gross ${+gross}.">${bars(holes).map(b => `<path d="${b.path}" fill="${b.color}"/>`).join("")}<text x="150" y="160" text-anchor="middle" font-family="Unbounded,sans-serif" font-weight="800" font-size="44" fill="${INK}">${+gross}</text><text x="150" y="184" text-anchor="middle" font-family="Figtree,sans-serif" font-weight="700" font-size="17" fill="${INK}">gross</text></svg>`;
/** Logos come from the storage address, so they need crossOrigin. null when it does not load in time. */
const loadLogo = src => new Promise(ok => { const i = new Image(), t = setTimeout(() => ok(null), 5000); i.crossOrigin = "anonymous"; i.onload = () => { clearTimeout(t); ok(i.naturalWidth ? i : null); }; i.onerror = () => { clearTimeout(t); ok(null); }; i.src = src; });
function fit(c, t, font, size, max, min = 26) { do c.font = font.replace("$", size); while (c.measureText(t).width > max && (size -= 2) >= min); if (c.measureText(t).width > max) { while (t.length > 1 && c.measureText(t + "\u2026").width > max) t = t.slice(0, -1); t += "\u2026"; } return t; }
/** d: { event, date, player, gross, facts, holes } -> PNG blob, 1080 x 1350 */
export async function drawPicture(d, ev) {
  await Promise.all(["800 40px Unbounded", "700 40px Figtree", "500 40px Figtree"].map(f => document.fonts.load(f).catch(() => { })));
  const a = sponsorAt(ev, 8), img = a?.sponsor.logo ? await loadLogo(mediaUrl(a.sponsor.logo)) : null;
  const cv = document.createElement("canvas"); cv.width = 1080; cv.height = 1350; const c = cv.getContext("2d");
  c.fillStyle = YELLOW; c.fillRect(0, 0, 1080, 1350); c.fillStyle = INK; c.textAlign = "center";
  c.fillText(fit(c, d.player, "800 $px Unbounded, sans-serif", 60, 960), 540, 120);
  c.fillText(fit(c, d.event, "700 $px Figtree, sans-serif", 42, 960), 540, 185);
  c.fillText(fit(c, d.date, "500 $px Figtree, sans-serif", 34, 960), 540, 235);
  c.save(); c.translate(140, 262); c.scale(800 / 300, 800 / 300); for (const b of bars(d.holes)) { c.fillStyle = b.color; c.fill(new Path2D(b.path)); } c.restore();
  c.fillStyle = INK; c.font = "800 118px Unbounded, sans-serif"; c.fillText(d.gross, 540, 692); c.font = "700 44px Figtree, sans-serif"; c.fillText("gross", 540, 752);
  c.fillText(fit(c, d.facts, "700 $px Figtree, sans-serif", 44, 980), 540, 1110);
  if (a) {
    c.fillStyle = "#fff"; c.beginPath(); c.roundRect ? c.roundRect(60, 1165, 960, 125, 24) : c.rect(60, 1165, 960, 125); c.fill(); c.fillStyle = INK;
    const wm = img && img.naturalWidth >= img.naturalHeight * 1.8;   // a wide logo already holds the name
    if (wm) { const k = Math.min(520 / img.naturalWidth, 96 / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k; c.drawImage(img, 540 - w / 2, 1227 - h / 2, w, h); }
    else {
    const lw = img ? Math.min(220, img.naturalWidth * 84 / img.naturalHeight) : 0, lh = img ? lw * img.naturalHeight / img.naturalWidth : 0, gap = img ? 26 : 0;
    const t = fit(c, a.sponsor.name, "800 $px Figtree, sans-serif", 46, 880 - lw - gap), w = c.measureText(t).width, x = 540 - (w + lw + gap) / 2;
    if (img) c.drawImage(img, x, 1227 - lh / 2, lw, lh); c.textAlign = "left"; c.fillText(t, x + lw + gap, 1243);
    }
  }
  return new Promise((ok, no) => cv.toBlob(b => b ? ok(b) : no(new Error("no picture")), "image/png"));
}
/** Saves the picture. On iPhone and iPad the share sheet opens, because that is where "Save Image" is. -> a sentence for the player */
export async function savePicture(d, ev) {
  const blob = await drawPicture(d, ev), file = new File([blob], "my-golf-round.png", { type: "image/png" });
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (ios && navigator.canShare?.({ files: [file] })) try { await navigator.share({ files: [file] }); return "Done."; } catch (e) { if (e.name === "AbortError") return "The picture was not saved."; }
  const l = document.createElement("a"); l.href = URL.createObjectURL(blob); l.download = file.name; document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(l.href), 60000);
  return "Your picture is saved. Look in your downloads.";
}
