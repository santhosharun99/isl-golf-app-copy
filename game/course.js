// The holes: ground shape, surfaces, hazards and ball physics for every world. No drawing here, so results are the same on every device.
export const WATER = -1.2, G = 9.81, BALL = .02135, CUP = .054;
export const DOM = { x0: -128, z0: -216, s: 256 };                       // square of ground covered by the maps
export const ss = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;
export const rnd = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const h2 = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
export const noise = (x, z) => { const X = Math.floor(x), Z = Math.floor(z), u = x - X, v = z - Z, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return mix(mix(h2(X, Z), h2(X + 1, Z), a), mix(h2(X, Z + 1), h2(X + 1, Z + 1), a), b) * 2 - 1; };
const fbm = (x, z) => noise(x, z) * .55 + noise(x * 2.1 + 7, z * 2.1) * .28 + noise(x * 4.3, z * 4.3 + 3) * .14;
const blob = (x, z, cx, cz, rx, rz, rot = 0, wob = 0, k = 1) => {         // signed distance (roughly metres) to a wobbly ellipse
  const c = Math.cos(rot), s = Math.sin(rot), X = (x - cx) * c + (z - cz) * s, Z = -(x - cx) * s + (z - cz) * c, a = Math.atan2(Z / rz, X / rx);
  const w = 1 + wob * (Math.sin(a * 3 + k) * .6 + Math.sin(a * 2 - k * 2) * .7 + Math.sin(a * 5 + k * 3) * .25);
  return (Math.hypot(X / rx, Z / rz) / w - 1) * Math.min(rx, rz);
};

/* ---- the eight worlds: how each one plays (how it looks is in world.js) ---- */
export const WORLDS = {
  lake:    { name: "Mirror Lake",    tip: "Clear the water", teeY: 3.6, greenY: 1.35, roll: 1, side: 15, sideAt: [34, 96], wind: 1, corridor: 15 },
  night:   { name: "Moonlight",      tip: "Follow the glowing ball", teeY: 3.6, greenY: 1.35, roll: 1, side: 13, sideAt: [34, 96], wind: .8, corridor: 16 },
  autumn:  { name: "Amber Woods",    tip: "Keep it between the trees", teeY: 6.5, greenY: 2, roll: .9, side: 16, sideAt: [20, 80], wind: .5, corridor: 10 },
  links:   { name: "Storm Coast",    tip: "Strong wind off the sea", teeY: 7, greenY: 4.6, roll: 1.5, side: 3, sideAt: [30, 80], wind: 1.75, corridor: 18, rough: [.10, .30, .55], shore: [-4, 1.5] },
  canyon:  { name: "Red Canyon",     tip: "Hard ground, long bounces", teeY: 10, greenY: 1.8, roll: .7, side: 30, sideAt: [34, 62], wind: .7, corridor: 20, rough: [.42, .72, .22], fair: [.36, .62, .14] },
  island:  { name: "Palm Island",    tip: "Land it on the island", teeY: 2.6, greenY: 1.5, roll: .3, side: 0, sideAt: [30, 60], wind: 1.1, corridor: 14, shore: [-13, 8] },
  winter:  { name: "Frozen Pines",   tip: "Slick greens. The ice is playable", teeY: 4, greenY: 1.35, roll: 1, side: 17, sideAt: [32, 90], wind: .7, corridor: 15, rough: [.08, .30, .50], green: .046, ice: true },
  volcano: { name: "Fire Mountain",  tip: "Stay out of the lava", teeY: 9, greenY: 2, roll: 1.4, side: 18, sideAt: [30, 84], wind: .9, corridor: 20, rough: [.26, .5, .34] },
};
const GROUND = { green: [.30, .60, .062], fringe: [.28, .5, .13], tee: [.3, .55, .16], fairway: [.28, .55, .17], rough: [.14, .36, .42], sand: [.04, .16, 1.1], water: [0, 0, 9], ice: [.52, .97, .022] };

/* One hole, made from a seed. n is the hole number in the run and sets how hard it is. */
export function makeHole({ n = 1, seed = 1, world = "lake", type = "par", tries = 3 }) {
  const W = WORLDS[world], r = rnd(seed * 7919 + 13), L = Math.min(1, (n - 1) / 14), ox = (seed % 97) * 13.7, isl = world === "island", ln = world === "links", side = r() < .5 ? -1 : 1;
  const D = Math.min(174, mix(type === "close" ? 88 : 106, type === "close" ? 150 : 166, L) + (r() - .5) * 18), px = (r() * 2 - 1) * mix(5, 18, L), pz = -Math.sqrt(D * D - px * px);
  const rx = mix(17, 12, L) * (.92 + r() * .16), rz = mix(12.5, 9.5, L) * (.92 + r() * .16), gx = px - (r() * 2 - 1) * rx * .38, gz = pz - (r() * 2 - 1) * rz * .22, grot = (r() - .5) * .7, gk = r() * 6, PIN = { x: px, z: pz };
  const greenD = (x, z) => blob(x, z, gx, gz, rx, rz, grot, .10, gk);
  // bunkers sit around the green
  const BK = [], cnt = Math.round(mix(2, 4.4, L)) + (ln ? 3 : 0); { let a = r() * 6.28; for (let i = 0; i < cnt; i++) { a += 6.28 / cnt * (.8 + r() * .4); const br = ln ? 2.5 + r() * .8 : 4.6 + r() * 3, bz = ln ? br * .85 : 3.3 + r() * 1.1, ca = Math.cos(a), sa = Math.sin(a), R = 1 / Math.hypot(ca / rx, sa / rz) + bz + 2.2; BK.push([gx + ca * R, gz + sa * R, br, bz, a + 1.57 + (r() - .5) * .5, ln ? .05 : .16, r() * 6]); } }
  const wash = world === "canyon" ? [gx * .4, pz * .48, 26, D * .13, .1 * side, .2, r() * 6] : null, depth = ln ? 1.15 : .75;
  // water, lava or ice; dry(x,z) is the distance from it, positive on land
  let dry, plane = null; const lakes = [];
  if (world === "lake" || world === "night" || world === "winter") lakes.push([gx * .5 + side * r() * 16, -D * .53, mix(46, 66, r()), Math.min(35, D * mix(.17, .24, Math.min(1, .5 + L))), (r() - .5) * .3, .09, r() * 6]);
  if (world === "volcano") lakes.push([0, -D * .37, 96, D * .125, .16 * side, .14, r() * 6], [side * 30, -D * .66, 70, D * .075, -.12 * side, .16, r() * 6]);
  if (world === "autumn") lakes.push([gx + side * (rx + 12), gz + 5, 8, 15, .2, .1, r() * 6]);
  if (lakes.length) dry = (x, z) => { let m = 99; for (const l of lakes) m = Math.min(m, blob(x, z, ...l)); return m; };
  else if (ln) { const at = rx + mix(17, 10, L); dry = (x, z) => side * (x - mix(0, gx, ss(0, pz, z))) + at + 7 * noise(z * .03 + ox, 2) + 2 * noise(z * .11, ox) - 20 * ss(pz * .25, pz * .45, z) * ss(pz * .75, pz * .55, z) * (.4 + .6 * L) * 1.4; }
  else if (isl) { const a = [gx, gz, rx + mix(15, 10.5, L), rz + mix(14, 10, L), grot, .08, gk], b = [0, 4, 19, 21, 0, .1, 2], c = [side * 74, pz * .55, 22, 34, .3, .15, 4], e = [-side * 95, pz * .85, 16, 26, -.4, .15, 1]; dry = (x, z) => -Math.min(blob(x, z, ...a), blob(x, z, ...b), blob(x, z, ...c), blob(x, z, ...e)); }
  else dry = () => 99;
  const sea = ln || isl, hasWater = sea || lakes.length > 0;
  const bunkD = (x, z) => { let m = 99; for (const b of BK) m = Math.min(m, blob(x, z, ...b)); if (wash) m = Math.min(m, blob(x, z, ...wash)); if (isl) m = Math.min(m, dry(x, z) - 6.5); return m; }, pots = (x, z) => { let m = 99; for (const b of BK) m = Math.min(m, blob(x, z, ...b)); return m; };
  const teeD = (x, z) => { const X = Math.abs(x) - 5.2, Z = Math.abs(z - 1) - 7.5; return Math.hypot(Math.max(X + 2, 0), Math.max(Z + 2, 0)) + Math.min(Math.max(X + 2, Z + 2), 0) - 2; };
  const line = z => px * Math.min(1, Math.max(0, z / pz)), land = world === "canyon" ? [gx, pz * .76, 15, 11, 0, .12, 3] : [0, -27, 15, 9, 0, .1, 2];
  const fairD = (x, z) => Math.min(greenD(x, z) - (isl ? 3.5 : world === "canyon" ? 5 : 8.5) - 2.5 * Math.sin(x * .13 + gk), teeD(x, z) - 3.2, isl || world === "volcano" ? 99 : blob(x, z, ...land), world === "autumn" ? Math.max(Math.abs(x - line(z)) - 8 - 2 * Math.sin(z * .08), z + 4, pz - z) : 99);
  const tx = (r() - .5) * mix(.018, .040, L), tz = -(.008 + r() * mix(.010, .024, L)), rolls = mix(.8, 1.7, L) * (world === "winter" ? .7 : 1), ph = r() * 6, [sA, sB] = W.sideAt, [shA, shB] = W.shore || [-9, 4.5], edge = W.sideAt[1];
  const gy = (x, z) => W.greenY + (z - pz) * tz + (x - px) * tx + (Math.sin(x * .20 + ph) * .07 + Math.sin(z * .27 + x * .09 + ph) * .045) * rolls;
  function bed(x, z) {                                                    // solid ground, also under the water
    const ax = Math.abs(x - line(z) + 4 * Math.sin(z * .03 + ph)); let s = W.side * ss(sA, sB, ax);
    if (world === "canyon") { const q = s / 7.5, f = Math.floor(q); s = (f + ss(.55, .95, q - f)) * 7.5 + s * .06; }                                 // rock terraces
    let y = W.greenY - .25 + fbm(x * .035 + ox, z * .035) * 2.4 * W.roll + fbm(x * .11 + 9, z * .11 + ox) * .5 * W.roll + s * (world === "canyon" ? 1 + .25 * noise(z * .02, ox) : 1 + .35 * noise(z * .03, 5 + ox));
    if (ln) y += Math.max(0, noise(x * .05 + ox, z * .045)) * 4 * ss(9, 22, greenD(x, z)) * ss(8, 26, teeD(x, z));                                  // dunes
    if (!sea) y += ss(pz - 27, pz - 73, z) * 13 * (world === "canyon" ? 1.5 : 1) + ss(18, 40, z) * 5;
    y = mix(W.teeY, y, ss(2, world === "canyon" || ln ? 26 : 20, teeD(x, z)));
    const l = dry(x, z); if (l < 40) { y = mix(isl || ln ? -5 : -4.2, y, ss(shA, shB + (isl ? 0 : 2 * noise(x * .07, z * .07 + ox)), l)); if (l > 0) y = Math.max(y, WATER + .25 * ss(0, 1.5, l)); }
    const g = greenD(x, z), b = g < 40 ? pots(x, z) : 99, base = gy(x, z); y = mix(base, y, ss(.5, 11, g));
    if (b < 1.6) { const lip = .42 * ss(1.6, .25, b) * ss(3, 7, g + 6); y += lip; y = mix(y, base - depth + ss(-3.2, 0, b) * .42, ss(.12, -.75, b)); }
    if (wash) { const q = blob(x, z, ...wash); if (q < 4) y -= .7 * ss(4, -4, q); }
    return y;
  }
  const height = W.ice ? (x, z) => Math.max(bed(x, z), WATER) : bed;
  function zone(x, z) {
    if (bed(x, z) < WATER) return W.ice ? "ice" : "water"; if (bunkD(x, z) < 0 && teeD(x, z) > 0) return "sand";
    const g = greenD(x, z); if (g < 0) return "green"; if (g < 1.4) return "fringe"; if (teeD(x, z) < 0) return "tee"; if (fairD(x, z) < 0) return "fairway"; return "rough";
  }
  const normal = (x, z, o = [0, 1, 0]) => { const e = .12, a = height(x - e, z) - height(x + e, z), c = height(x, z - e) - height(x, z + e), l = Math.hypot(a, 2 * e, c); o[0] = a / l; o[1] = 2 * e / l; o[2] = c / l; return o; };
  const ground = { ...GROUND, rough: W.rough || GROUND.rough, fairway: W.fair || GROUND.fairway, green: [.30, .60, (W.green || .062) * mix(1, .84, L)] };
  // where the player starts: the tee, the green, or a tricky spot near it
  let start = { x: 0, z: 0 }, onTee = true;
  if (type === "putt") { const d = mix(4.5, 11.5, L) + r() * 2; let best = null; for (let i = 0; i < 40; i++) { const a = r() * 6.28, k = d * (1 - i * .015), x = px + Math.cos(a) * k, z = pz + Math.sin(a) * k; if (greenD(x, z) < -1.2) { best = { x, z }; break; } } start = best || { x: px + 2.5, z: pz }; onTee = false; }
  if (type === "save") { let best = null; if (r() < .6) for (const b of BK) if (zone(b[0], b[1]) === "sand" && Math.hypot(b[0] - px, b[1] - pz) > 9) { best = { x: b[0], z: b[1] }; break; } for (let i = 0; i < 300 && !best; i++) { const a = r() * 6.28, d = 20 + r() * mix(12, 34, L), x = px + Math.cos(a) * d, z = pz + Math.sin(a) * d, k = zone(x, z); if ((k === "rough" || k === "fairway") && greenD(x, z) > 4 && dry(x, z) > 5 && z > pz - 20 && normal(x, z)[1] > .95) best = { x, z }; } if (best) { start = best; onTee = false; } }
  if (type === "save" && onTee) type = "par";
  const H = { n, seed, world, W, type, tries, L, D, PIN, rx, rz, gx, gz, side, line, lakes, sea, hasWater, plane, dry, greenD, bunkD, teeD, fairD, bed, height, zone, normal, ground, start, onTee, trees: null, grid: null, target: type === "close" ? Math.round(mix(9, 5, L)) : 0 };
  return H;
}
/* Trees stop the ball. The drawing code places them and hands them over here. */
export function setTrees(H, list) { H.grid = new Map(); for (const t of list) { const R = Math.max(1, Math.ceil(t.r / 8)), i = Math.floor(t.x / 8), j = Math.floor(t.z / 8); for (let a = i - R; a <= i + R; a++) for (let b = j - R; b <= j + R; b++) { const k = a * 1000 + b; H.grid.has(k) ? H.grid.get(k).push(t) : H.grid.set(k, [t]); } } }

/* the hole being played; these names always point at it */
export let H = makeHole({ seed: 5 }), PIN = H.PIN, height = H.height, zone = H.zone, normal = H.normal, greenD = H.greenD, dry = H.dry;
export function useHole(h) { H = h; PIN = h.PIN; height = h.height; zone = h.zone; normal = h.normal; greenD = h.greenD; dry = h.dry; }

// ---- ball flight: gravity, drag, and lift from backspin ----
export const CLUBS = [{ n: "9 iron", max: 125, loft: 27, spin: .20 }, { n: "8 iron", max: 138, loft: 24.5, spin: .185 }, { n: "7 iron", max: 152, loft: 22, spin: .17 }, { n: "6 iron", max: 168, loft: 20, spin: .155 }, { n: "5 iron", max: 192, loft: 18.5, spin: .14 }];
const WEDGES = [{ n: "Pitching wedge", max: 108, loft: 31, spin: .22 }, { n: "Sand wedge", max: 74, loft: 38, spin: .24 }, { n: "Lob wedge", max: 34, loft: 46, spin: .25 }];
export const PUTTER = { n: "Putter", max: 40, loft: 0, spin: 0, putt: true };
export const ALL = [...WEDGES].reverse().concat(CLUBS);
export const clubFor = (d, z) => z === "green" || (z === "fringe" && d < 14) ? PUTTER : z === "sand" ? (d < 30 ? ALL[0] : d < 70 ? ALL[1] : ALL.find(c => c.max >= d * 1.12) || ALL.at(-1)) : ALL.find(c => c.max >= d * 1.04) || ALL.at(-1);
const DRAG = .0051;
export function air(p, v, sp, wind, dt) {
  const rx = v[0] - wind[0], ry = v[1], rz = v[2] - wind[2], s = Math.hypot(rx, ry, rz), h = Math.hypot(rx, rz) || 1e-6, L = DRAG * sp * 4.0 * s;   // lift acts up and back along the path
  v[0] += (-DRAG * s * rx - L * ry * rx / h) * dt; v[2] += (-DRAG * s * rz - L * ry * rz / h) * dt; v[1] += (-DRAG * s * ry + L * h - G) * dt;
  p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] += v[2] * dt;
}
const cache = {};
export function speedFor(club, carry, drop = 0) {                          // ball speed that carries this far to ground `drop` metres higher (+) or lower (-)
  const key = club.n + carry.toFixed(1) + drop.toFixed(1); if (cache[key]) return cache[key];
  const a = club.loft * Math.PI / 180; let lo = 2, hi = 95;
  for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2, p = [0, 0, 0], v = [0, m * Math.sin(a), -m * Math.cos(a)]; let sp = club.spin; for (let t = 0; t < 14; t += 1 / 60) { air(p, v, sp, [0, 0, 0], 1 / 60); sp *= .9993; if (v[1] < 0 && p[1] < drop) break; } if (-p[2] > carry) hi = m; else lo = m; }
  return cache[key] = (lo + hi) / 2;
}
export class Ball {
  constructor(x, z) { this.p = [x, height(x, z) + BALL, z]; this.v = [0, 0, 0]; this.mode = "rest"; this.spin = 0; this.t = 0; this.n = [0, 1, 0]; this.bounces = 0; this.events = []; }
  launch(vx, vy, vz, spin) { this.v = [vx, vy, vz]; this.spin = spin; this.mode = vy > .15 ? "fly" : "roll"; this.t = 0; this.still = 0; this.bounces = 0; this.leaf = 0; }
  tree(dt) {                                                              // leaves slow the ball, trunks knock it back
    const p = this.p, v = this.v, l = H.grid?.get(Math.floor(p[0] / 8) * 1000 + Math.floor(p[2] / 8)); if (!l) return;
    for (const t of l) { const dx = p[0] - t.x, dz = p[2] - t.z, d = Math.hypot(dx, dz), y = p[1] - t.y; if (y > t.h || y < 0 || d > t.r) continue;
      if (d < t.tr && y < t.h * .8) { const nx = dx / (d || 1), nz = dz / (d || 1), vn = v[0] * nx + v[2] * nz; if (vn < 0) { v[0] -= 1.45 * vn * nx; v[2] -= 1.45 * vn * nz; v[1] *= .6; p[0] = t.x + nx * t.tr; p[2] = t.z + nz * t.tr; this.spin = 0; this.events.push("wood"); } continue; }
      if (y > t.lo && t.r > t.tr) { const q = (y - t.lo) / (t.h - t.lo), w = t.cone ? 1 - q : Math.sqrt(Math.max(0, 1 - (2 * q - 1) ** 2)); if (d < t.r * w * .92) { const k = Math.exp(-dt * 7); v[0] *= k; v[2] *= k; if (v[1] > 0) v[1] *= k; this.spin = 0; if (this.t - (this.leaf || -9) > .5) { this.events.push("leaf"); } this.leaf = this.t; } } }
  }
  step(dt, wind) {                                                        // fixed 1/240 s
    const p = this.p, v = this.v, GR = H.ground; this.t += dt; if (this.t > 26) { this.mode = zone(p[0], p[2]) === "water" ? "water" : "rest"; return; }
    const dx = p[0] - PIN.x, dz = p[2] - PIN.z, d = Math.hypot(dx, dz);
    if (this.mode === "fly") {
      air(p, v, this.spin, wind, dt); this.spin *= 1 - .04 * dt; this.tree(dt);
      if (d < .035 && p[1] < height(PIN.x, PIN.z) + 2.1 && p[1] > height(PIN.x, PIN.z) + .1 && Math.hypot(v[0], v[2]) > 2) { v[0] *= -.18; v[2] *= -.18; v[1] *= .4; this.events.push("pin"); }
      if (Math.abs(p[0]) > 127 || p[2] > 39 || p[2] < -215) { if (p[1] < 12) { this.mode = "lost"; return; } }
      const y = height(p[0], p[2]) + BALL;
      if (p[1] <= WATER + .01 && y < WATER) { p[1] = WATER; this.mode = "water"; this.events.push("splash"); return; }
      if (p[1] <= y) { const k = zone(p[0], p[2]), [e, f] = GR[k], n = normal(p[0], p[2], this.n), vn = v[0] * n[0] + v[1] * n[1] + v[2] * n[2]; p[1] = y;
        const bite = this.spin * 26 * (k === "green" || k === "fringe" || k === "fairway" ? 1 : .3) * Math.min(1, -vn / 14), h = Math.hypot(v[0], v[2]) || 1, q = Math.max(-.12, f - bite / h);
        for (let i = 0; i < 3; i++) { const t = v[i] - vn * n[i]; v[i] = t * q - n[i] * vn * e; } this.spin *= .35; this.bounces++; this.events.push("bounce:" + k + ":" + (-vn).toFixed(1)); if (-vn * e < .55) { this.mode = "roll"; } }
    } else if (this.mode === "roll") {
      if (Math.abs(p[0]) > 127 || p[2] > 39 || p[2] < -215) { this.mode = "lost"; return; }
      const k = zone(p[0], p[2]), n = normal(p[0], p[2], this.n), mu = GR[k][2] * G; if (k === "water") { this.mode = "water"; this.events.push("splash"); return; } this.tree(dt);
      const ax = n[0] * G * .714, az = n[2] * G * .714, s = Math.hypot(v[0], v[2]);
      if (d < CUP) { const fall = s < 1.35 || (s < 1.75 && d < .02); if (fall) { this.mode = "holed"; this.events.push("cup"); return; } if (!this.lip) { this.lip = 1; const c = (v[0] * dz - v[2] * dx) > 0 ? .5 : -.5, co = Math.cos(c), si = Math.sin(c), a = v[0]; v[0] = (a * co - v[2] * si) * .72; v[2] = (a * si + v[2] * co) * .72; this.events.push("lip"); } } else if (d > .1) this.lip = 0;
      v[0] += ax * dt; v[2] += az * dt; const s2 = Math.hypot(v[0], v[2]), dv = mu * dt;
      if (s2 <= dv || (s2 < .05 && Math.hypot(ax, az) < mu)) { v[0] = v[2] = 0; this.still = (this.still || 0) + dt; if (this.still > .25) { this.mode = "rest"; return; } } else { this.still = 0; v[0] *= (s2 - dv) / s2; v[2] *= (s2 - dv) / s2; }
      p[0] += v[0] * dt; p[2] += v[2] * dt; const y = height(p[0], p[2]) + BALL; if (y < p[1] - .05 && s2 > 3) { this.mode = "fly"; v[1] = 0; } else p[1] = y; v[1] = 0;
    }
  }
}

/* ---- the endless run: a new place every hole, and never the same kind of challenge twice in a row ---- */
export function planRun(seed, anyFirst = false) {
  const r = rnd(seed), out = [], names = Object.keys(WORLDS), bag = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  let q = anyFirst ? bag(names) : ["lake", ...(() => { const b = bag(names.filter(x => x !== "lake" && x !== "night")); b.splice(1 + Math.floor(r() * 2), 0, "night"); return b; })()], last = "";
  return n => { while (out.length < n) { const i = out.length + 1; if (!q.length) { q = bag(names); if (q[0] === out.at(-1).world) q.push(q.shift()); } const world = q.shift(); let type;
      if (i < 3) type = "par"; else if (i < 7) type = ["close", "par", "putt", "save"][i - 3]; else do { const k = r(); type = k < .42 ? "par" : k < .62 ? "close" : k < .80 ? "save" : "putt"; } while (type === last && type !== "par");
      if (type === "putt" && (world === "volcano" || world === "island")) type = "par"; last = type;
      const tries = type === "close" ? 1 : type === "putt" ? 2 : type === "save" ? (i > 12 ? 2 : 3) : i < 3 ? 4 : i > 14 && r() < .3 ? 2 : 3;
      out.push({ n: i, world, type, tries, seed: 1 + Math.floor(r() * 1e6) }); } return out[n - 1]; };
}
