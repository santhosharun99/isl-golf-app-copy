/* Part 1 of tests/auto/scoring.mjs: scoring.js against the independent scorer in scoring-golf.mjs, on random cards with a fixed seed. */
import * as G from "../../scoring.js"; import { board as appBoard, position } from "../../player-board.js"; import * as H from "./scoring-golf.mjs";
export function rng(seed) { let a = seed >>> 0; const f = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  return { f, int: (a, b) => a + Math.floor(f() * (b - a + 1)), pick: a => a[Math.floor(f() * a.length)], yes: p => f() < p }; }
export function course(r, n) { const si = Array.from({ length: n }, (_, i) => i + 1).sort(() => r.f() - .5); return si.map((s, i) => ({ hole: i + 1, par: r.pick([3, 4, 4, 4, 5]), si: s })); }
const SC = ["stroke", "stableford", "modified", "parbogey", "quota", "skins", "eclectic", "erado"], TEAMS = ["bestball", "shamble", "chachacha", "worstball", "sum", "average", "onegrossonenet", "twogrossonenet", "twonetonegross", "lone", "liv", ...H.ONEBALL];
export const toApp = p => ({ id: p.id, full_name: p.name, home_club: "x", playing_handicap: p.calc ? p.s36 ?? null : p.set, handicap_index: p.index, hcp_mode: p.calc ? "super36" : "set", s36_handicap: p.s36 ?? null, gender: p.gender, age: p.age, team: p.team, play_day: p.day || 1 });
export function field(r, o) {
  const holes = course(r, o.n), F = { ...G.FORMAT_DEFAULT, ...o.fmt }, players = [], cards = new Map(), skill = r.int(0, 3);
  for (let i = 1; i <= o.players; i++) {
    const p = { id: i, name: `P${String(r.int(10, 99))}${String(i).padStart(3, "0")}`, set: o.set ? o.set(r) : r.int(0, 30), index: r.int(0, 400) / 10, calc: r.yes(o.calc || 0), gender: r.pick(["M", "M", "F"]), age: r.pick([null, 34, 52, 66, 71]), team: o.size ? `T${Math.ceil(i / o.size)}` : null, day: 1 };
    const c = new Map(), stop = r.yes(o.part ?? .25) ? r.int(0, o.n * o.rounds - 1) : 999; let k = 0;
    for (let rd = 1; rd <= o.rounds; rd++) for (const h of holes) if (k++ < stop) c.set(`${rd}-${h.hole}`, Math.max(1, Math.min(15, h.par + r.pick([-2, -1, -1, 0, 0, 0, 0, 1, 1, 1, 2, 2, 3, 5]) + (r.yes(.1) ? r.int(-1, skill) : 0))));
    if (c.size) cards.set(i, c); players.push(p);
  }
  return { holes, rounds: o.rounds, fmt: F, players, cards };
}
const appHoles = ev => ev.holes.map(h => ({ hole: h.hole, par: h.par, stroke_index: h.si }));
/** rows of scoring.js and of the scorer side by side -> list of differences */
export function diff(ev, app = G.leaderboard(ev.fmt, appHoles(ev), ev.rounds, ev.players.map(toApp), ev.cards), mine = H.rank(ev)) {
  const out = [], M = new Map(mine.map(x => [x.id, x])); if (app.length !== mine.length) out.push(`rows ${app.length} / ${mine.length}`);
  for (const a of app) { const m = M.get(a.id), s = a.sc, f = { position: [a.pos ?? null, m.pos], tie: [!!a.tie, !!m.tie], value: [Math.round(s.metric * 10) / 10, Math.round(m.v * 10) / 10], played: [s.played, m.k], total: [s.total, m.total], gross: [s.gross, m.gross], handicap: [s.hcp, m.hcp], final: [s.hcpKnown, m.final] };
    if (!H.ONEBALL.includes(ev.fmt.team_format) && ev.fmt.team_format !== "none") delete f.toPar; else f.toPar = [s.toPar, m.toPar];
    for (const [k, [x, y]] of Object.entries(f)) if (x !== y && !(m.k === 0 && ["handicap", "final"].includes(k))) out.push(`${a.full_name} ${k}: scoring.js ${x}, by hand ${y}`); }
  return out;
}
export function engine(check) {
  let total = 0; const note = (name, n, bad, explained) => { total += n; check(`${name}: ${n} fields agree with the hand calculation`, !bad.length, bad.length ? `${bad.length} fields differ, first: ${bad[0]}` : ""); };
  const run = (name, N, make, seed) => { const r = rng(seed), bad = []; for (let i = 0; i < N; i++) { const ev = field(r, make(r)), d = diff(ev); if (d.length) bad.push(`#${i} ${JSON.stringify({ s: ev.fmt.scoring, t: ev.fmt.team_format, b: ev.fmt.basis, n: ev.holes.length, R: ev.rounds, tie: ev.fmt.tiebreak })} ${d.slice(0, 3).join("; ")}`); } note(name, N, bad); };
  const base = r => ({ basis: r.pick(["net", "gross"]), handicap: r.pick(["admin", "admin", "none"]), hcp_from_game: true, allowance: r.pick([100, 95, 85, 90]), hcp_max: r.pick([36, 24, 54]), tiebreak: r.pick(["countback", "lowhcp", "share"]), max_score: r.pick(["none", "none", "ndb", "parplus"]), max_n: r.int(1, 4), skins_carry: r.yes(.5), erado_n: r.int(0, 5), final: r.yes(.3) });
  const gen = (scoring, more = {}) => r => ({ n: r.pick([18, 18, 9]), rounds: scoring === "eclectic" ? r.int(1, 4) : r.pick([1, 1, 2, 3]), players: 12, fmt: { ...base(r), scoring, ...more }, set: r => r.yes(.1) ? r.int(-6, -1) : r.int(0, 45) });
  SC.forEach((s, i) => run(`${s}, one player`, 1500, gen(s), 100 + i));
  ["s36", "stableford36", "peoria"].forEach((m, i) => run(`handicap calculated by ${G.HR_LABEL[m]}`, 1200, r => ({ ...gen(r.pick(SC), { handicap: "admin", hcp_round: m, peoria_holes: r.pick([[1, 4, 7, 8, 9, 3], [2, 4, 6, 8]]) })(r), calc: .8 }), 200 + i));
  ["system36", "peoria"].forEach((m, i) => run(`older handicap source ${m}`, 800, gen("stroke", { handicap: m, peoria_holes: [1, 4, 7, 8, 9, 3] }), 210 + i));
  { // Callaway: 18 holes, finished cards, from the published table
    const r = rng(220), bad = [], half73 = []; let n = 0;
    for (let i = 0; i < 6000; i++) { const holes = course(r, 18), lift = r.int(0, 3), s = new Map(holes.map(h => [h.hole, Math.max(1, h.par + r.pick([-1, 0, 0, 0, 1, 1, 2, 3].slice(0, 5 + lift)))])), a = G.roundHandicap({ hcp_round: "callaway" }, holes.map(h => ({ ...h, stroke_index: h.si })), s).hcp, m = H.calculated("callaway", {}, holes, s);
      n++; if (a !== m.hcp) (m.gross72 <= 75 ? half73 : bad).push(`gross ${m.gross72} on par 72: scoring.js ${a}, published table ${m.hcp}`); }
    check(`Callaway: ${n} cards agree with the published table (gross 76 and over)`, !bad.length, bad[0]); check("Callaway: gross 73, 74 and 75 use the adjustment of the published table (-2, -1, 0)", !half73.length, `${half73.length} cards differ, first: ${half73[0]}`); }
  TEAMS.forEach((t, i) => run(`team, ${t}`, 500, r => { const size = r.int(1, 5); const o = { ...gen(r.pick(SC.filter(x => x !== "skins")), { team_format: t, team_size: size, team_count: r.int(1, 3), allowance: r.pick([100, 85]) })(r), size, players: size * 5, calc: 0, part: .1 }; if (t === "liv" && o.fmt.scoring === "eclectic") o.fmt.final = false; return o; }, 300 + i));
  TEAMS.filter(t => t !== "liv").forEach((t, i) => run(`team skins, ${t}`, 150, r => ({ ...gen("skins", { team_format: t, team_size: 2, team_count: 1 })(r), rounds: 1, size: 2, players: 8, part: 0 }), 340 + i));
  { // categories and prizes, exactly as the player page and the TV work them out
    const r = rng(400), bad = []; const N = 2500;
    for (let i = 0; i < N; i++) {
      const cats = [{ id: "g", name: "Best gross", gender: "any", rank: "gross" }, { id: "n", name: "Best net", gender: "any", rank: "net" }, { id: "a", name: "0 to 9", gender: "any", hmin: 0, hmax: 9 }, { id: "b", name: "10 to 18", gender: "M", hmin: 10, hmax: 18 }, { id: "c", name: "19 and over", gender: "any", hmin: 19, hmax: null }, { id: "w", name: "Women", gender: "F" }, { id: "s", name: "65+", gender: "any", amin: 65, amax: "" }, { id: "y", name: "40 to 60", gender: "any", amin: 40, amax: 60 }].filter(() => r.yes(.6)).sort(() => r.f() - .5);
      const ev = field(r, { ...gen(r.pick(SC), { prize_rules: r.yes(.7), overall_rank: r.pick([null, null, "event", "gross"]), categories: cats, cat_basis: r.pick(["playing", "index", undefined]), hcp_round: r.pick(["s36", "stableford36"]) })(r), players: 20, calc: .4 }), ps = ev.players.map(toApp);
      for (const k of [null, ...cats]) { const a = appBoard({ city: { format: ev.fmt, rounds_count: ev.rounds, days: 1 }, F: ev.fmt, holes: appHoles(ev), field: { players: ps, cards: ev.cards, restricted: false }, cat: k }).rows, m = H.board(ev, k), M = new Map(m.map(x => [x.id, x]));
        const e = a.length !== m.length ? `${a.length} players, by hand ${m.length}` : a.map(x => { const y = M.get(x.id); if (!y) return `${x.full_name} should not be here`; const tag = x.wonElsewhere || x.alsoLeads || (x.leader && ev.fmt.prize_rules ? k ? k.name : "Overall" : null), p2 = y.pos ? String(y.pos) : "\u2013"; return position(x) !== p2 ? `${x.full_name} position ${position(x)}, by hand ${p2}` : tag !== (ev.fmt.prize_rules ? y.prize ?? null : null) ? `${x.full_name} prize ${tag}, by hand ${y.prize}` : 0; }).find(Boolean);
        if (e) bad.push(`#${i} ${k ? k.name : "Overall"} ${ev.fmt.scoring}: ${e}`); } }
    note("categories and prize rules", N, bad); }
  { // an 18-hole index list used on nine holes, and each rule worked out by hand
    const holes = [7, 3, 17, 11, 5, 9, 15, 1, 13].map((si, i) => ({ hole: i + 1, par: 4, stroke_index: si })), card = new Map(holes.map(h => [`1-${h.hole}`, 5])), bad = [];
    for (let h = 1; h <= 36; h++) { const sc = G.scorePlayer(G.normaliseFormat({ handicap: "admin", basis: "net" }), holes, 1, card, { playing_handicap: h }), given = sc.rounds[0].holes.reduce((n, x) => n + x.rec, 0); if (given !== sc.hcp) bad.push(`handicap ${sc.hcp} on nine holes, strokes given ${given}, Net ${sc.net} but net to par ${sc.metric} on par 36`); }
    check("nine holes that still carry the 18-hole indexes: strokes given on the holes add up to the handicap", !bad.length, `${bad.length} of 36 handicaps, for example ${bad[8]}`);
    const pt = (g, h) => G.scorePlayer(G.normaliseFormat({ scoring: "stableford", handicap: "admin", basis: "net" }), [{ hole: 1, par: 4, stroke_index: 1 }], 1, new Map([["1-1", g]]), { playing_handicap: h * 18 }).metric;
    check("Stableford by hand: net par 2, net birdie 3, net double bogey 0", pt(5, 1) === 2 && pt(4, 1) === 3 && pt(7, 1) === 0);
    check("Stableford: a net score four under par is worth 6 points (Rule 21.1b)", pt(2, 2) === 6, `scoring.js gives ${pt(2, 2)}`); }
  { const bad = []; for (let h = 0; h <= 54; h++) for (const pct of [95, 85, 90]) { const a = G.scorePlayer(G.normaliseFormat({ handicap: "admin", basis: "net", allowance: pct, hcp_max: 99 }), Array.from({ length: 9 }, (_, i) => ({ hole: i + 1, par: 4, stroke_index: i + 1 })), 1, new Map(), { playing_handicap: h }).hcp, m = Math.floor(h / 2 * pct / 100 + .5); if (a !== m) bad.push(`handicap ${h} at ${pct}%: scoring.js ${a}, rounding once ${m}`); }
    check("nine holes with an allowance: rounded once only", !bad.length, `${bad.length} of 165 differ by one stroke, first: ${bad[0]}`); }
  { const hs = Array.from({ length: 18 }, (_, i) => ({ hole: i + 1, par: 4, si: i + 1 })), bad = []; let n = 0; for (let a = 0; a <= 36; a++) for (let b = a; b <= 36; b++) for (const T of ["scramble", "foursomes", "greensomes"]) { n++; const ev = { holes: hs, rounds: 1, fmt: { ...G.FORMAT_DEFAULT, team_format: T, team_size: 2 }, players: [a, b].map((set, i) => ({ id: i + 1, name: "P" + i, set, team: "T" })), cards: new Map([[1, new Map([["1-1", 4]])]]) }, x = G.leaderboard(ev.fmt, appHoles(ev), 1, ev.players.map(toApp), ev.cards)[0].sc.hcp, y = H.rank(ev)[0].hcp; if (x !== y) bad.push(`${T} with ${a} and ${b}: scoring.js ${x}, by hand ${y}`); }
    check("team handicaps of every pair: a half is rounded up", !bad.length, `${bad.length} of ${n} pairs, first: ${bad[0]}`); }
  // proof that the comparison can fail: one stroke more on one card must be noticed
  { const r = rng(1); let seen = 0; for (let i = 0; i < 200; i++) { const ev = field(r, { ...gen("stroke")(r), part: 0 }), wrong = { ...ev, cards: new Map(ev.cards) }, c = new Map(ev.cards.get(3)); c.set("1-4", c.get("1-4") + 1); wrong.cards.set(3, c); if (diff(ev, undefined, H.rank(wrong)).length) seen++; } check("proof: one wrong stroke is noticed in each of 200 fields", seen === 200, `${seen} of 200`); }
  return total;
}
