/* An INDEPENDENT golf scorer for the automatic test. Written from the rules of golf and the option texts shown in the app.
 * It must never import scoring.js: it is the "hand calculation" that scoring.js and every screen are compared with.
 *   field = { holes:[{hole,par,si}], rounds, fmt, players:[{id,name,set,index,calc,s36,gender,age,team,day}], cards: id -> "r-h" -> strokes }  */
const TABLE = { stableford: { albatross: 5, eagle: 4, birdie: 3, par: 2, bogey: 1, double: 0 }, modified: { albatross: 8, eagle: 5, birdie: 2, par: 0, bogey: -1, double: -3 },
  quota: { albatross: 16, eagle: 8, birdie: 4, par: 2, bogey: 1, double: 0 }, s36: { albatross: 2, eagle: 2, birdie: 2, par: 2, bogey: 1, double: 0 } };
const NAME = over => ["albatross", "eagle", "birdie", "par", "bogey", "double"][Math.max(0, Math.min(5, over + 3))];   // strokes over the target
const sum = a => a.reduce((x, y) => x + y, 0), half = x => Math.floor(x + 0.5);                                       // WHS rounding: .5 goes up
export const ONEBALL = ["scramble", "ambrose", "foursomes", "greensomes", "chapman"], POINTS = ["stableford", "modified", "parbogey", "quota", "skins"];

/** Deal the handicap out one stroke at a time: index 1 first; a plus handicap gives back from the easiest hole. -> Map hole -> strokes */
export function deal(hcp, holes) {
  const order = [...holes].sort((a, b) => a.si - b.si), got = new Map(holes.map(h => [h.hole, 0])); if (hcp < 0) order.reverse();
  for (let i = 0; i < Math.abs(hcp); i++) { const h = order[i % order.length].hole; got.set(h, got.get(h) + Math.sign(hcp)); }
  return got;
}
/** Calculated handicap from one round. s: Map hole -> strokes. -> { hcp, final } (an estimate while the round is unfinished) */
export function calculated(method, f, holes, s) {
  const n = holes.length, on = holes.filter(h => s.get(h.hole)), k = on.length; if (!k) return { hcp: null, final: false };
  const over = h => s.get(h.hole) - h.par;
  if (method === "s36" || method === "stableford36") {
    const T = method === "s36" ? { ...TABLE.s36, ...f.s36 } : TABLE.stableford, start = half((f.s36_base ?? 36) * n / 18), pts = sum(on.map(h => T[NAME(over(h))]));
    return { hcp: Math.max(0, k === n ? start - pts : half((start * k / n - pts) * n / k)), final: k === n };
  }
  if (method === "peoria" || method === "peoria-legacy") {                       // over par on the hidden holes, each at most double bogey, scaled to the round (x 80% in the newer text)
    const hid = holes.filter(h => (f.peoria_holes || []).includes(h.hole)), seen = hid.filter(h => s.get(h.hole)); if (!hid.length || !seen.length) return { hcp: null, final: false };
    const o = sum(seen.map(h => Math.min(2, Math.max(0, over(h))))), all = seen.length === hid.length;
    if (method === "peoria-legacy") return { hcp: half(o * n / hid.length), final: all };
    return { hcp: half(o * n / (k === n ? hid.length : seen.length) * 0.8), final: k === n };
  }
  // Callaway: the published table for a par 72 course (18 holes), each hole at most double par, holes 17 and 18 never deducted
  const ROWS = [[73, 75, 0.5], [76, 80, 1], [81, 85, 1.5], [86, 90, 2], [91, 95, 2.5], [96, 100, 3], [101, 105, 3.5], [106, 110, 4], [111, 115, 4.5], [116, 120, 5], [121, 125, 5.5], [126, 130, 6], [131, 135, 6.5], [136, 140, 7], [141, 145, 7.5]];
  if (n !== 18 || k !== 18) return { hcp: undefined, final: k === n };            // the published table says nothing here
  const cap = h => Math.min(s.get(h.hole), 2 * h.par), g = sum(holes.map(cap)) - (sum(holes.map(h => h.par)) - 72); if (g <= 72) return { hcp: 0, final: true };
  const [lo, , worst] = ROWS.find(([a, b]) => g >= a && g <= b), adj = f.callaway_as_app && g < 76 ? g - 74 : g - lo - 2, w = holes.filter(h => h.hole < 17).map(cap).sort((a, b) => b - a);
  let d = 0; for (let i = 0; i < worst; i++) d += worst - i >= 1 ? w[i] : Math.ceil(w[i] / 2);
  return { hcp: Math.max(0, d + adj), final: true, gross72: g };
}
// the set number, or (older events) the result of the separate handicap round; without either, the handicap index as a course handicap
const setNumber = p => (p.calc ? p.s36 : p.set) ?? (p.index != null ? half(p.index * 125 / 113) : 0);
/** Handicap used in one round, after 9-hole halving, allowance and maximum */
export function handicap(F, holes, p, s) {
  const n = holes.length; let h = 0, final = true;
  if (F.handicap === "none") return { hcp: 0, final };
  if (F.handicap === "admin") {
    if (F.hcp_from_game && p.calc) { const c = calculated(F.hcp_round || "s36", F, holes, s); h = c.hcp ?? 0; final = c.final; }
    else h = n === 18 ? setNumber(p) : half(setNumber(p) * n / 18);
  } else { const c = calculated(F.handicap === "system36" ? "s36" : "peoria-legacy", F, holes, s); h = c.hcp ?? 0; final = c.final; }
  h = half(h * (F.allowance ?? 100) / 100);
  return { hcp: F.hcp_max == null ? h : Math.min(h, half(F.hcp_max * n / 18)), final };
}
/** One player over all rounds */
export function play(ev, p, cardOf = p.id) {
  const { holes, rounds, fmt: F } = ev, n = holes.length, net = F.basis === "net" && F.handicap !== "none", all = ev.cards.get(cardOf) || new Map(), R = [];
  for (let r = 1; r <= rounds; r++) {
    const s = new Map(holes.map(h => [h.hole, all.get(`${r}-${h.hole}`)]).filter(x => x[1])), H = handicap(F, holes, p, s), got = deal(net ? H.hcp : 0, holes);
    const hs = holes.map(h => {
      const g = s.get(h.hole), rec = got.get(h.hole); if (!g) return { h, g: null, rec };
      const c = F.max_score === "ndb" ? Math.min(g, h.par + 2 + Math.max(0, rec)) : F.max_score === "parplus" ? Math.min(g, h.par + (F.max_n || 3)) : g, over = c - rec - h.par;
      const v = F.scoring === "stableford" ? { ...TABLE.stableford, ...F.points }[NAME(over)] : F.scoring === "modified" ? { ...TABLE.modified, ...F.points_modified }[NAME(over)]
        : F.scoring === "quota" ? { ...TABLE.quota, ...F.quota }[NAME(c - h.par)] : F.scoring === "parbogey" ? -Math.sign(over) : over;
      return { h, g, c, rec, over, grossOver: c - h.par, v };
    });
    const on = hs.filter(x => x.g), k = on.length; let v = sum(on.map(x => x.v));
    if (F.scoring === "quota") v -= half((half((F.quota_base ?? 36) * n / 18) - H.hcp) * k / n);
    if (F.scoring === "erado") v = sum(on.map(x => x.v).sort((a, b) => a - b).slice(0, Math.max(1, k - (F.erado_n || 0))));
    R.push({ hs, k, gross: sum(on.map(x => x.g)), counted: sum(on.map(x => x.c)), toPar: sum(on.map(x => x.grossOver)), v: k ? v : 0, hcp: H.hcp, final: H.final });
  }
  let v = sum(R.map(x => x.v)), k = sum(R.map(x => x.k)), total = n * rounds;
  if (F.scoring === "eclectic") { const best = holes.map((h, i) => R.map(x => x.hs[i]).filter(x => x.g).map(x => x.v)).filter(a => a.length).map(a => Math.min(...a)); v = sum(best); k = best.length; total = n; }
  const last = R.at(-1).hs;
  return { R, v, k, total, done: k === total, gross: sum(R.map(x => x.gross)), toPar: sum(R.map(x => x.toPar)), hcp: sum(R.map(x => x.hcp)), final: R.every(x => x.final),
    tail: [9, 6, 3, 1].map(q => sum(last.slice(-q).filter(x => x.g).map(x => x.v))) };
}
/** A skin for the only lowest score on a hole; a tied hole carries over when that option is on. Holes not yet played by everyone who started wait. */
function skins(F, rows, value) {
  const on = rows.filter(r => r.k); rows.forEach(r => { r.v = 0; r.tail = [0, 0, 0, 0]; }); let pot = 0; if (!on.length) return;
  for (let r = 0; r < on[0].R.length; r++) for (let i = 0; i < on[0].R[r].hs.length; i++) {
    const v = on.map(x => value(x.R[r].hs[i])); if (v.some(x => x == null)) continue;
    pot++; const low = Math.min(...v), who = on.filter((_, j) => v[j] === low);
    if (who.length === 1) { who[0].v += pot; pot = 0; } else if (!F.skins_carry) pot = 0;
  }
}
const choose = (a, k) => k === 0 ? [[]] : a.flatMap((x, i) => choose(a.slice(i + 1), k - 1).map(y => [x, ...y]));
function teams(ev, players) {
  const F = ev.fmt, T = F.team_format, hi = POINTS.includes(F.scoring) && F.scoring !== "skins", n = ev.holes.length, G = new Map();
  for (const p of players) { const t = (p.team || "").trim() || `Unassigned: ${p.name}`; G.set(t, [...(G.get(t) || []), p]); }
  const bestOf = a => hi ? Math.max(...a) : Math.min(...a), sort = a => [...a].sort((x, y) => hi ? y - x : x - y);
  return [...G].map(([name, mem]) => {
    mem = [...mem].sort((a, b) => a.id - b.id); const base = { id: "t:" + name, name, mem };
    if (ONEBALL.includes(T)) {
      const h = mem.map(setNumber).sort((a, b) => a - b), sz = F.team_size || 2;
      const share = T === "foursomes" ? [50, 50] : T === "greensomes" || T === "chapman" ? [60, 40] : T === "ambrose" ? h.map(() => 1) : sz >= 4 ? [25, 20, 15, 10] : sz === 3 ? [30, 20, 10] : [35, 15];
      const th = half(sum(h.map((x, i) => x * (share[i] || 0))) / (T === "ambrose" ? 2 * sz : 100));   // whole numbers first, so a half is exactly a half
      return { ...base, th, ...play({ ...ev, fmt: { ...F, allowance: 100, hcp_from_game: false, handicap: F.handicap === "none" ? "none" : "admin" } }, { set: th }, mem[0].id) };
    }
    const M = mem.map(p => play({ ...ev, fmt: F.scoring === "skins" ? { ...F, scoring: "stroke" } : F }, p)), gross = sum(M.map(m => m.gross));
    if (T === "liv") {
      const k = Math.min(F.team_count || 3, 99), per = Array.from({ length: ev.rounds }, (_, r) => sort(M.map(m => m.R[r]).filter(x => x.k).map(x => x.v)).slice(0, k));
      return { ...base, R: M[0].R.map(r => ({ ...r, hs: r.hs.map(h => ({ ...h, g: null, tv: null })) })), v: sum(per.flat()), k: sum(M.flatMap(m => m.R.map(x => x.k))), total: n * ev.rounds * mem.length, done: M.every(m => m.R.every(x => x.k === n)), gross, hcp: 0, final: true, tail: [0, 0, 0, 0] };
    }
    const R = Array.from({ length: ev.rounds }, (_, r) => {
      const hs = ev.holes.map((h, i) => {
        const xs = M.map((m, mi) => ({ ...m.R[r].hs[i], mi })).filter(x => x.g), net = x => hi ? x.v : x.over, gro = x => x.grossOver, sz = mem.length;
        const count = k => { k = Math.min(k, sz); return xs.length < k ? null : bestOf(choose(xs.map(net), k).map(sum)); };
        let v = null;
        if (T === "bestball" || T === "shamble") v = count(F.team_count || 1);
        else if (T === "chachacha") v = count([1, 2, 3][i % 3]);
        else if (T === "worstball") v = xs.length < sz ? null : hi ? Math.min(...xs.map(net)) : Math.max(...xs.map(net));
        else if (T === "sum") v = xs.length < sz ? null : sum(xs.map(net));
        else if (T === "average") v = xs.length < sz ? null : Math.round(sum(xs.map(net)) / sz * 10) / 10;
        else if (T === "onegrossonenet") v = xs.length < Math.min(2, sz) ? null : bestOf(xs.map(gro)) + bestOf(xs.map(net));
        else if (T === "twogrossonenet" || T === "twonetonegross") {
          const need = Math.min(3, sz), g = T === "twogrossonenet" ? Math.min(2, need) : 1;
          if (xs.length >= need) v = bestOf(choose(xs, need).flatMap(c => choose(c, g).map(gs => sum(gs.map(gro)) + sum(c.filter(x => !gs.includes(x)).map(net)))));
        } else if (T === "lone") { const a = xs.find(x => x.mi === (i + r * n) % sz), o = xs.filter(x => x !== a); if (a && (sz === 1 || o.length)) v = net(a) + (sz > 1 ? bestOf(o.map(net)) : 0); }
        return { h, tv: v };
      });
      return { hs, k: hs.filter(x => x.tv != null).length };
    });
    const vs = R.flatMap(r => r.hs).map(x => x.tv).filter(x => x != null), k = vs.length, last = R.at(-1).hs;
    return { ...base, R, v: Math.round(sum(vs) * 10) / 10, k, total: n * ev.rounds, done: k === n * ev.rounds, gross, hcp: 0, final: true, tail: [9, 6, 3, 1].map(q => sum(last.slice(-q).map(x => x.tv ?? 0))) };
  });
}
/** Ranked board with golf positions (1, T2, T2, 4) */
export function rank(ev, players = ev.players) {
  const F = ev.fmt, team = F.team_format && F.team_format !== "none", rows = team ? teams(ev, players) : players.map(p => ({ id: p.id, name: p.name, p, ...play(ev, p) }));
  if (F.scoring === "skins") skins(F, rows, x => team && !ONEBALL.includes(F.team_format) ? x.tv ?? null : x.g ? x.over : null);
  const s = POINTS.includes(F.scoring) ? -1 : 1;
  const cmp = (a, b) => { if (Math.abs(a.v - b.v) > 1e-9) return s * (a.v - b.v);
    if (F.tiebreak === "lowhcp") return a.hcp - b.hcp;
    if (F.tiebreak === "countback" && a.done && b.done) for (let i = 0; i < 4; i++) if (Math.abs(a.tail[i] - b.tail[i]) > 1e-9) return s * (a.tail[i] - b.tail[i]);
    return 0; };
  // finished event: a card with holes missing has no result, except where only won points or skins count; in eclectic every hole needs one score
  const res = r => !F.final || r.done || ["stableford", "quota", "skins"].includes(F.scoring) || F.scoring === "eclectic" && !team && ev.holes.every((_, i) => r.R.some(x => x.hs[i].g != null || x.hs[i].tv != null));
  const no = rows.filter(r => r.k && !res(r)).sort((a, b) => b.k - a.k || a.name.localeCompare(b.name)); no.forEach(r => { r.pos = null; r.tie = false; });
  const on = rows.filter(r => r.k && res(r)).sort((a, b) => cmp(a, b) || b.k - a.k || a.name.localeCompare(b.name)), off = rows.filter(r => !r.k).sort((a, b) => a.name.localeCompare(b.name));
  on.forEach((r, i) => { r.pos = i && !cmp(on[i - 1], r) ? on[i - 1].pos : i + 1; }); on.forEach(r => { r.tie = on.filter(x => x.pos === r.pos).length > 1; }); off.forEach(r => { r.pos = null; r.tie = false; });
  return [...on, ...no, ...off];
}
/* ---------- categories and prizes ---------- */
const has = v => v != null && v !== "", inside = (v, lo, hi) => (!has(lo) && !has(hi)) || (has(v) && !(has(lo) && +v < +lo) && !(has(hi) && +v > +hi));
const person = (k, p) => (!has(k.gender) || k.gender === "any" || k.gender === p.gender) && inside(p.age, k.amin, k.amax), own = k => k.gender === "F" || has(k.amin) || has(k.amax);
/** The handicap used for a category band: the set number, or the first round's calculated one once that round is complete */
export function bandHcp(ev, p) { if (ev.fmt.hcp_from_game && p.calc) { const s = new Map(ev.holes.map(h => [h.hole, (ev.cards.get(p.id) || new Map()).get(`1-${h.hole}`)]).filter(x => x[1])), c = calculated(ev.fmt.hcp_round || "s36", ev.fmt, ev.holes, s); return c.final ? c.hcp ?? null : null; } return p.calc ? p.s36 ?? null : p.set ?? null; }
export function competes(ev, k, p) {
  if (!k) return true; const F = ev.fmt;
  if (!person(k, p) || !inside(F.cat_basis === "index" ? p.index : bandHcp(ev, p), k.hmin, k.hmax)) return false;
  return !F.prize_rules || own(k) || !(F.categories || []).some(o => own(o) && person(o, p));      // women and age groups play only the Overall and their own group
}
const single = F => !F.team_format || F.team_format === "none";
/** Overall by gross strokes: when the organiser chose it, or without a choice in stroke play under the prize rules (owner, 30 Dec 2026: Stableford ranks by points) */
export const byGross = F => single(F) && (F.overall_rank ? F.overall_rank === "gross" : !!F.prize_rules && F.scoring === "stroke");
export const boardFmt = (F, k) => k ? k.rank ? { ...F, scoring: "stroke", basis: k.rank, team_format: "none" } : F : byGross(F) ? { ...F, scoring: "stroke", basis: "gross", team_format: "none" } : F;
/** The board of one category (null = Overall): positions, tags and who takes which prize */
export function board(ev, k = null, day = "all") {
  const F = ev.fmt, make = (c, ps) => rank({ ...ev, fmt: boardFmt(F, c) }, ps.filter(p => competes(ev, c, p)));
  const rows = make(k, ev.players.filter(p => day === "all" || (p.day || 1) === +day)); if (!F.prize_rules || !single(F)) return rows;
  const won = new Map(); for (const c of [null, ...(F.categories || [])]) { const w = make(c, ev.players).filter(r => r.pos && !won.has(r.id)), best = Math.min(...w.map(r => r.pos)); for (const x of w) if (x.pos === best) won.set(x.id, c ? c.name : "Overall"); }   // players still tied share the prize (owner, 30 Dec 2026)
  const me = k ? k.name : "Overall"; if (!k) return rows.map(r => ({ ...r, prize: won.get(r.id) || null }));
  const inn = rows.filter(r => r.pos && (!won.has(r.id) || won.get(r.id) === me)); 
  return rows.map(r => { if (!r.pos) return { ...r, prize: won.get(r.id) || null }; if (!inn.includes(r)) return { ...r, pos: null, tie: false, prize: won.get(r.id) };
    const pos = 1 + inn.filter(x => x.pos < r.pos).length, tie = inn.filter(x => x.pos === r.pos).length > 1; return { ...r, pos, tie, prize: pos === 1 ? me : null }; });
}
/* ---------- how a number is written ---------- */
const sg = v => v > 0 ? `+${v}` : v < 0 ? `−${-v}` : "0";
export function show(F, r) {
  if (!r.k) return "–"; const v = Math.round(r.v * 10) / 10;
  return F.scoring === "skins" ? `${v} skin${v === 1 ? "" : "s"}` : F.scoring === "quota" ? sg(v) : F.scoring === "parbogey" ? (v > 0 ? `${v} up` : v < 0 ? `${-v} down` : "AS") : ["stableford", "modified"].includes(F.scoring) ? `${v < 0 ? "−" + -v : v} pts` : v === 0 ? "Even" : sg(v);
}
