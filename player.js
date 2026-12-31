/* Player page: scorecard, leaderboard and finished round. Scoring rules live in scoring.js, leaderboard numbers in player-board.js. */
import { sb, $, $$, esc, day, dates, clock, frame, loadEvent, strip, partners, signOut, storedSession, call, contact, contactLink, KEEP } from "./site.js";
import * as G from "./scoring.js";
import { board, readField, position, prizeTag, myCategories, minus, key, progress, withHandicaps } from "./player-board.js";
import { ringSvg, savePicture } from "./player-picture.js";

let P = null, city = null, F = null, ev = null, holes = [], groups = [], entries = [];
let card = new Map(), hcard = new Map();               // my strokes: "round-hole" -> strokes (hcard: the separate handicap round of older events)
let SCID = null, THCP = null;                          // team events with one ball: whose card we write to, and the team handicap
let field = { players: [], cards: new Map(), restricted: false, verified: [], at: null }, stale = false;
let R = 1, LBDAY = "all", LBCAT = "all", drawn = "", leaving = false;
let saved = null, booting = false;                      // saved: we could not reach the server, so this is the card kept on this phone (when it was last up to date)
const sid = () => SCID || P.id, N = () => holes.length, days = () => Math.max(1, city.days || 1);
const main = $("#main"), view = () => ({ scorecard: "scorecard", finished: "finished" }[location.hash.slice(1)] || "leaderboard");
/** Replace the content only when it changed, so buttons, focus and pictures stay where they are */
const was = new WeakMap(), put = (el, html) => { if (el && was.get(el) !== html) { was.set(el, html); el.innerHTML = html; } };
const text = (el, t) => { t = String(t); if (el && el.textContent !== t) el.textContent = t; };
// explain() writes only <b> tags itself; everything else in it is shown as plain text
const plainB = t => esc(t).replace(/&lt;(\/?)b&gt;/g, "<$1b>");
const goLogin = again => { leaving = true; location.replace("login.html?next=" + encodeURIComponent("play.html#" + (view() === "leaderboard" ? "leaderboard" : "scorecard")) + (again ? "&again=1" : "")); };
const isNet = e => !navigator.onLine || /fetch|network|load failed|timeout|timed out|abort/i.test(e?.message || "");
/** Try again later: no signal, server busy, or the sign-in is being renewed. Anything else is a real refusal. */
const later = (e, status) => isNet(e) || !status || status >= 500 || status === 401 || status === 408 || status === 429;

/* ---------- start ---------- */
function stop(t) { main.className = "pad stack"; main.innerHTML = `<h1>We could not open your round</h1><p>${esc(t)}</p><button class="big" type="button" id="again">Try again</button>`; $("#again").onclick = () => location.reload(); }
/** The page could not be filled from the server: show the card kept on this phone, or say why. The next try comes by itself. */
function cannot(t) { if (!city && !openSaved() && !$("#again")) stop(t); }
const NOSIGNAL = "There is no internet connection right now. Check your signal, then try again. Scores saved on this phone are safe.";
async function boot() {
  if (booting) return; booting = true;
  if (!city) frame(view() === "leaderboard" ? "leaders" : "score", null, '<button class="ab" id="out" type="button">Sign out</button>');
  if (!city && !navigator.onLine) openSaved();
  const slow = setTimeout(() => { if (!city) openSaved(); }, 8000);     // a very weak signal: do not keep the player waiting
  try { await load(); } catch (e) { console.warn(e); cannot(NOSIGNAL); } finally { clearTimeout(slow); booting = false; }
}
async function load() {
  const { data: { session }, error: se } = await sb.auth.getSession();
  if (!session) return !navigator.onLine || se && isNet(se) ? cannot(NOSIGNAL) : goLogin();
  const { data: me, error, status } = await call(() => sb.rpc("whoami"));
  if (error && later(error, status) && status !== 401) return cannot(isNet(error) ? NOSIGNAL : "The server is busy. Wait a minute, then try again.");
  if (error || !me?.player) { leaving = true; if (me?.is_staff) return location.replace("app.html"); await signOut(); return goLogin(!!error); }
  const mine = me.entries || []; let want = null; try { want = +localStorage.getItem(KEEP + "entry"); } catch { }
  const ent = mine.find(e => e.id === want) || mine.find(e => e.id === me.player.id) || mine[0], id = ent.city_id, since = seq;
  const kept = savedCard(); if (!ev && kept?.city.id === id) ({ ev, groups } = kept);   // last known sponsors and group: shown at once, so nothing moves when the answer comes
  const extras = loadExtras(id);                        // sponsors and groups: never waited for
  const [pr, cr, hr, sr, hc, fr] = await Promise.all([
    sb.from("participants").select("id,full_name,home_club,handicap_index,playing_handicap,city_id,hcp_mode,s36_handicap,team,play_day,gender,age,tee").eq("id", ent.id).single(),
    sb.from("cities").select("*").eq("id", id).single(),
    sb.from("holes").select("*").eq("city_id", id).order("hole"),
    sb.from("hole_scores").select("round,hole,strokes").eq("participant_id", ent.id),
    sb.from("hcp_scores").select("hole,strokes").eq("participant_id", ent.id),
    sb.rpc("event_cards", { p_city: id }).then(x => x, error => ({ error }))]);
  const err = pr.error || cr.error || hr.error || sr.error || hc.error;
  if (err) return cannot(isNet(err) ? NOSIGNAL : "The server did not answer correctly. Wait a minute, then try again.");
  const F2 = G.normaliseFormat(cr.data.format, cr.data), fd = fr.error ? null : readField(fr.data); let sc = sr.data, cap = null;
  if (G.ONE_BALL.has(F2.team_format) && pr.data.team) {   // one team card, kept on the captain (lowest id); anyone in the team can enter it
    const mates = (fd?.players || []).filter(x => x.team === pr.data.team).sort((a, b) => a.id - b.id);
    if (!mates.length) return cannot(NOSIGNAL);           // without the team list we would not know whose card to write to
    cap = mates[0].id;
    if (cap !== ent.id) { const { data, error } = await sb.from("hole_scores").select("round,hole,strokes").eq("participant_id", cap); if (error) return cannot(NOSIGNAL); sc = data; }
  }
  // Everything is here: change over in one step, so the player never sees or changes a half loaded card.
  const back = !!saved, same = P?.id === ent.id, own = same ? [...touched].filter(([, n]) => n > since).map(([k]) => [k, (k[0] === "h" ? hcard : card).get(k.slice(1)) ?? null]) : [];
  if (P) park();                                        // strokes entered on the saved card go into the queue first
  entries = mine; P = pr.data; city = cr.data; F = F2; SCID = cap; THCP = null;
  holes = hr.data.filter(h => h.hole <= city.holes_count);
  card = new Map(sc.map(r => [key(r.round, r.hole), r.strokes])); hcard = new Map(hc.data.map(r => [key(1, r.hole), r.strokes]));
  if (fd) { field = fd; stale = false; } else stale = true;
  if (days() > 1 && !back) LBDAY = String(P.play_day || 1);
  saved = null; loadFailed();
  for (const [k, v] of own) { const m = k[0] === "h" ? hcard : card; v ? m.set(k.slice(1), v) : m.delete(k.slice(1)); }   // changed after the server was asked: the player's number is the newer one
  park(); overlay(); seen = new Date().toISOString();
  if (back) R = Math.min(R, city.rounds_count); else { R = 1; while (R < city.rounds_count && N() && holes.every(h => card.get(key(R, h.hole)))) R++; }
  back ? redraw() : route(); remember(); pill(); flush(); extras.then(showExtras);
}
/** Holes still waiting on this phone are shown on top of what the server has */
function overlay() { for (const x of qGet()) { const m = x.t === "hcp_scores" ? hcard : card, k = key(x.t === "hcp_scores" ? 1 : x.r, x.h); x.v ? m.set(k, x.v) : m.delete(k); } }
setInterval(() => saved || !city ? boot() : refresh(), 30000); setInterval(() => saved || !city ? boot() : flush(), 20000);

/* ---------- my card is kept on this phone, so it also opens without a signal ---------- */
let seen = null;                                        // when the server last answered
function remember() {
  const u = storedSession(); if (!P || !city || !u || leaving) return;
  try { localStorage.setItem(KEEP + "card", JSON.stringify({ u: u.id, seen, P, city, holes, entries, SCID, THCP, groups, ev, card: [...card], hcard: [...hcard], verified: field.verified.filter(v => v[0] === sid()) })); } catch { }
}
const savedCard = () => { try { const x = JSON.parse(localStorage.getItem(KEEP + "card")); return x && x.u === storedSession()?.id ? x : null; } catch { return null; } };
/** -> true when the kept card of the signed-in player was opened */
function openSaved() {
  const x = savedCard();
  if (!x) return false;
  ({ seen, P, city, holes, entries, SCID, THCP, groups, ev } = x); card = new Map(x.card); hcard = new Map(x.hcard); F = G.normaliseFormat(city.format, city);
  field = { players: [], cards: new Map(), restricted: false, verified: x.verified, at: null }; stale = true; saved = seen || " ";
  loadFailed(); overlay(); if (days() > 1) LBDAY = String(P.play_day || 1);
  R = 1; while (R < city.rounds_count && N() && holes.every(h => card.get(key(R, h.hole)))) R++;
  route(); pill(); return true;
}
const loadExtras = id => Promise.all([
  loadEvent(id).then(e => { ev = e; }).catch(() => { }),
  sb.rpc("my_groups", { p_city: id }).then(({ data, error }) => { if (!error) groups = data || []; }, () => { })]);
function showExtras() { steady(() => { sponsors(); sidebar(); if (view() === "scorecard") patch(); }); }
/** Runs a change of the page and scrolls by the difference, so the hole the player is about to tap stays under the finger */
let near = null, used = false; for (const t of ["pointerdown", "keydown"]) addEventListener(t, e => { used = true; near = e.target.closest?.(".hr")?.dataset.h || null; }, true);
function steady(fn) {
  const row = h => h && $(`.hr[data-h="${h}"]`, main), box = r => r.getBoundingClientRect(), inView = r => r && box(r).bottom > 0 && box(r).top < innerHeight, half = innerHeight / 2;
  let a = document.activeElement?.closest?.(".hr"); if (!inView(a)) a = row(near); if (!inView(a)) a = used || scrollY > 0 ? $$(".hr", main).find(r => box(r).bottom >= half && inView(r)) || $$(".hr", main).find(inView) : null;
  const h = a?.dataset.h, y = a && box(a).top; fn(); const b = row(h); if (b && Math.abs(box(b).top - y) > 1) scrollBy({ top: box(b).top - y, behavior: "instant" });
}
let busy = false;
async function refresh() {
  if (document.visibilityState !== "visible" || busy || !city) return; busy = true;
  try {
    const { data: c2 } = await sb.from("cities").select("phase,scoring_open,format,status").eq("id", city.id).single();
    if (c2) { Object.assign(city, c2); F = G.normaliseFormat(city.format, city); }
    if (await loadField()) seen = new Date().toISOString(); if (!ev) await loadExtras(city.id);
    redraw();
  } catch { stale = true; } finally { busy = false; }
}
let writes = 0;                                         // counts my own changes, so an older answer never replaces a newer stroke
async function loadField(first) {
  const w = writes, { data, error } = await call(() => sb.rpc("event_cards", { p_city: city.id }).then(x => x, error => ({ error })));
  if (error) { stale = true; return false; }
  stale = false; field = readField(data);
  if (!first && w === writes && field.players.some(p => p.id === sid())) {   // take over strokes entered elsewhere (team mate, admin, second phone)
    const q = new Set(qGet().filter(x => x.t === "hole_scores").map(x => key(x.r, x.h))), srv = field.cards.get(sid()) || new Map();
    for (let r = 1; r <= city.rounds_count; r++) for (const { hole } of holes) { const k = key(r, hole); if (q.has(k) || jobs.has("g" + k)) continue; if (failed.has("g" + k) && failed.get("g" + k).v === (srv.get(k) ?? null)) forget("g" + k); srv.has(k) ? card.set(k, srv.get(k)) : card.delete(k); }
  }
  return true;
}

/* ---------- my numbers ---------- */
const course = () => holes.map(h => ({ hole: h.hole, par: h.par, stroke_index: h.stroke_index }));
// my handicap: set number; or calculated from my own game card (null until the round is complete); older events used a separate handicap round
const eff = () => G.calcFromGame(F, P) ? G.gameHandicap(F, course(), card).hcp : P.hcp_mode === "super36" ? P.s36_handicap : P.playing_handicap ?? (P.handicap_index != null ? Math.round(P.handicap_index * 125 / 113) : null);   // the index counts like in scoring.js
/** One ball per team: the same team handicap as on the leaderboard */
function teamHcp() {
  if (SCID == null) return null; if (!field.players.length) return THCP;
  const f = { ...field, cards: new Map(field.cards).set(SCID, card) };
  const hs = withHandicaps(F, course(), f).filter(m => m.team === P.team).map(m => m.playing_handicap ?? (m.handicap_index != null ? Math.round(m.handicap_index * 125 / 113) : 0)).sort((a, b) => a - b);
  return THCP = G.teamHandicap(F, hs);
}
const mine = () => SCID != null ? G.scorePlayer({ ...F, handicap: F.handicap === "none" ? "none" : "admin", allowance: 100 }, course(), city.rounds_count, card, { playing_handicap: teamHcp() })
  : G.scorePlayer(F, course(), city.rounds_count, card, { ...P, playing_handicap: eff() });
const isHcpPhase = () => !F.hcp_from_game && (city.phase || "handicap") === "handicap";   // only older events had a separate handicap round
const s36F = () => G.normaliseFormat({ ...F, s36: F.hcp_round === "stableford36" ? { albatross: 5, eagle: 4, birdie: 3, par: 2, bogey: 1, double: 0 } : F.s36, handicap: "system36", scoring: "stroke", basis: "gross", allowance: 100, hcp_max: 99, max_score: "none" });
const METHOD = () => F.hcp_round || "s36";
const dayIso = d => { const x = new Date(city.start_date + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + d - 1); return x.toISOString().slice(0, 10); };
const hhmm = d => d.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
const myDate = () => dayIso(days() > 1 ? P.play_day || 1 : 1), today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const tp = v => v === 0 ? "Even" : v > 0 ? `+${v}` : minus(v), signed = v => v > 0 ? `+${v}` : minus(v);
const cls = (s, par) => { if (!s) return ""; const d = s - par; return d <= -2 ? "eagle" : d === -1 ? "birdie" : d === 0 ? "" : d === 1 ? "bogey" : "dbl"; };
/** Everything the scorecard shows, worked out from the current strokes */
function now() {
  const HC = isHcpPhase(), FN = HC ? s36F() : F; if (HC) R = 1;
  const ver = !HC && (field.verified || []).find(v => v[0] === sid() && v[1] === R), dayOk = days() <= 1 || today() === myDate();
  const sc = HC ? G.scorePlayer(FN, course(), 1, hcard, {}) : mine();
  return { HC, FN, ver, dayOk, sc, rd: sc.rounds[R - 1], open: city.scoring_open && (HC || (dayOk && !ver)), multi: !HC && city.rounds_count > 1 };
}
/** [number, title, explanation] of the handicap box */
function hcpBox({ HC, rd }) {
  const auto = t => rd.hcpKnown ? t : "This is an estimate until all holes are in.";
  const pct = F.allowance !== 100 ? ` ${F.allowance}% of it is used.` : "";
  if (HC) { const r = G.roundHandicap(F, course(), new Map([...hcard].map(([k, v]) => [+k.split("-")[1], v]))), done = r.hcp != null, hide = METHOD() === "peoria";
    return [done ? r.hcp : r.est != null && !hide ? "~" + r.est : "?", done ? "Your handicap" : hide ? "Your handicap" : "Your handicap so far", `${G.HR_LABEL[METHOD()]}. ${done ? "This is your handicap for the full game." : "It is final when all holes are in."}`]; }
  if (THCP != null && F.handicap !== "none") return [rd.hcp, "Your team handicap", "Worked out from the players in your team."];
  if (F.handicap === "admin" && G.calcFromGame(F, P)) { const hide = METHOD() === "peoria";
    return [rd.hcpKnown ? rd.hcp : rd.played && !hide ? "~" + rd.hcp : "?", rd.hcpKnown || hide ? "Your handicap for this round" : "Your handicap so far", `Worked out from your own scorecard (${G.HR_LABEL[METHOD()]}). ${hide && !rd.hcpKnown ? "It shows when all holes are in." : auto("It is final for this round.")}${pct}`]; }
  if (F.handicap === "admin") return [eff() == null ? "\u2013" : rd.hcp, "Your handicap", `${P.hcp_mode === "super36" ? `From your handicap round (${G.HR_LABEL[METHOD()]}).` : eff() == null ? "ISL has not entered it yet." : P.playing_handicap == null ? `Worked out from your handicap index of ${P.handicap_index}.` : "Set by ISL."}${pct}${city.rounds_count > 1 ? " Used in each round." : ""}`];
  if (F.handicap === "system36") { const base = Math.round((F.s36_base ?? 36) * N() / 18);
    return [rd.played ? (rd.hcpKnown ? rd.hcp : "~" + rd.hcp) : base, rd.hcpKnown ? "Your Super 36 handicap" : "Super 36 handicap so far", `It starts at ${base} and your points are taken off. ${auto("It is final for this round.")}`]; }
  if (F.handicap === "peoria") return [rd.hcpKnown ? rd.hcp : "?", "Peoria handicap", "Worked out from hidden holes when the round is complete."];
  return [0, "No handicap", "Nobody receives handicap strokes in this event."];
}
const netKinds = ["skins", "eclectic", "erado"];        // on these the hole value is strokes against par, not points
const showPts = c => c.HC ? ["s36", "stableford36"].includes(METHOD()) : c.FN.scoring !== "stroke";
const ptsOf = (c, x) => c.HC ? x.s36 : x.metric;
const against = c => c.FN.basis === "net" && c.FN.handicap !== "none" ? "Net" : "To par";
function ptsText(c, x) {
  const v = ptsOf(c, x);
  if (!c.HC && c.FN.scoring === "parbogey") return `${v > 0 ? "Won" : v < 0 ? "Lost" : "Halved"} ${signed(v)}`;
  if (!c.HC && netKinds.includes(c.FN.scoring)) return `${against(c)} ${signed(v)}`;
  return `${minus(v)} pt${Math.abs(v) === 1 ? "" : "s"}`;
}
function ptsSum(c, xs) { const v = xs.reduce((n, x) => n + (x.strokes ? ptsOf(c, x) : 0), 0); return !c.HC && c.FN.scoring === "parbogey" ? signed(v) : !c.HC && netKinds.includes(c.FN.scoring) ? `${against(c)} ${signed(v)}` : `${minus(v)} pts`; }
/** The main number of my round. Skins depend on the other players, so they come from the leaderboard. */
function headline(c) {
  if (c.HC) return [G.HR_LABEL[METHOD()], c.rd.holes.reduce((t, x) => t + (x.strokes ? x.s36 : 0), 0)];
  if (F.scoring === "skins" && (!field.at || field.restricted)) return ["Skins", "\u2013"];
  if (F.scoring === "skins") { const me = board({ city: { ...city, format: { ...city.format, prize_rules: false } }, F: { ...F, prize_rules: false }, holes: course(), field, fallback: { player: P, card } }).rows.find(r => r.is_me); return ["Skins", me ? (me.sc.played ? me.sc.metric : "\u2013") : "\u2013"]; }
  return [G.metricLabel(c.FN), minus(G.fmtMetric(c.FN, c.sc))];
}

/* ---------- scorecard ---------- */
const who = () => esc(P.full_name) + (THCP != null ? `, team ${esc(P.team)}` : "");
const eventLine = () => `${esc(city.name)}, ${days() > 1 ? `you play on day ${P.play_day || 1}, ${day(myDate(), true)}` : dates(city)}${city.venue ? `<br>${esc(city.venue)}` : ""}`;
const switcher = () => entries.length < 2 ? "" : `<label class="fl"><span>Your event</span><select class="in" id="pick">${entries.map(e => `<option value="${+e.id}"${e.id === P.id ? " selected" : ""}>${esc(e.name)} (${{ live: "playing now", completed: "finished" }[e.status] || "upcoming"})</option>`).join("")}</select></label>`;
const slot = (place, t, cls = "", hole = 0) => `<div class="slot ${cls}" data-place="${place}" data-hole="${hole}" data-t="${esc(t)}"></div>`;
function sponsors() { if (ev) $$(".slot[data-place]", main).forEach(s => put(s, +s.dataset.place === 10 ? partners(ev) : strip(ev, +s.dataset.place, s.dataset.t, { hole: +s.dataset.hole }))); }
const tees = () => Array.isArray(city.tees) && city.tees.length ? city.tees : [{ key: "black", name: "Black" }, { key: "blue", name: "Blue" }];
function myTee() {                                      // the organiser always sets the tee
  const T = tees(), f = city.format || {}, d = P.gender === "F" ? f.tee_women || T[T.length - 1].key : f.tee_men || T[0].key;
  return T.find(t => t.key === P.tee) || T.find(t => t.key === d) || T[0];
}
const yards = h => (h.yards && Object.keys(h.yards).length ? h.yards : { black: h.black_yards, blue: h.blue_yards })[myTee().key];
const steps = `<div class="steps"><span class="on">1. Handicap round</span><span>2. Full game</span></div>`;
const how = (label, list, open) => `<details class="how"${open ? " open" : ""}><summary>${label}</summary>${list.map(t => `<p>${plainB(t)}</p>`).join("")}</details>`;
function notice(c) {
  if (c.HC) return c.open ? `This card sets your handicap for the full game. Tap \u2212 or +, or type your strokes. Each hole saves by itself. To clear a hole, delete its number.` : "The handicap round is closed. You can read your card but not change it.";
  if (c.open) return "The game is open. Tap \u2212 or +, or type your strokes. Each hole saves by itself. To clear a hole, delete its number.";
  if (c.ver) return `Your card was checked and locked by ${esc(c.ver[2] || "ISL")}${c.ver[3] ? ` on ${day(new Date(c.ver[3]).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }), true)}` : ""}. Please ${contactLink} if something needs changing.`;
  if (city.status === "completed") return "This event has finished. You can read your card but not change it.";
  if (city.scoring_open && !c.dayOk) return `You play on day ${P.play_day || 1}, ${day(myDate())}. Your scorecard opens on that day.`;
  if (today() < myDate()) return `Your scorecard opens on ${day(myDate())}.`;
  return "Scoring is closed right now. You can read your card but not change it.";
}
function holeRow(h, open) {
  const y = yards(h), dis = open ? "" : " disabled";
  return `<div class="hr" data-h="${h.hole}"><div class="hi"><b class="num">${h.hole}<sup aria-hidden="true"></sup><span class="vh"></span></b><span><i>Par <strong>${h.par ?? "\u2013"}</strong></i><br>${y ? `<i class="y">${+y} yds</i>` : ""}<i>Index ${h.stroke_index}</i></span></div>
    <div class="st" role="group" aria-label="Hole ${h.hole}"><button type="button" data-d="-1" aria-label="One fewer stroke on hole ${h.hole}"${dis}>\u2212</button><input type="text" inputmode="numeric" maxlength="2" autocomplete="off" enterkeyhint="done" aria-label="Strokes on hole ${h.hole}"${dis}><button type="button" data-d="1" aria-label="One more stroke on hole ${h.hole}"${dis}>+</button></div>
    <div class="rs"></div><div class="er" role="alert"></div>${isHcpPhase() ? "" : slot(4, `Hole ${h.hole} sponsor`, "", h.hole)}</div>`;
}
function nine(from, to, title, label, open) {
  const hs = holes.filter(h => h.hole >= from && h.hole <= to), y = hs.reduce((n, h) => n + (+yards(h) || 0), 0);
  return `<section class="nine" data-from="${from}" data-to="${to}" aria-label="${title}"><h2>${title}</h2>${hs.map(h => holeRow(h, open)).join("")}<div class="sub"><span>${label}</span><span>Par ${hs.reduce((n, h) => n + (h.par || 0), 0)}${y ? `<small>${y.toLocaleString("en-IN")} yds</small>` : ""}</span><b class="num"></b><span class="pts"></span></div></section>`;
}
/** What decides the layout of the scorecard. While it stays the same only numbers are updated, never the buttons. */
const shape = c => JSON.stringify([c.HC, c.open, R, c.ver, c.dayOk, city.status, city.format, myTee().key, holes.map(h => [h.par, h.stroke_index, yards(h)])]);
function drawCard() {
  if (isHcpPhase() && P.hcp_mode !== "super36") return drawSetHandicap();
  const c = now(), last = N() ? holes[N() - 1].hole : 0, two = last > 9, banner = c.HC ? "" : slot(5, "Enjoy your round with", "wide");
  drawn = "card" + shape(c);
  main.className = "wc split";
  main.innerHTML = `<div class="wl"><section class="top stack"><div><h1>${who()}</h1><p>${eventLine()}</p></div>${switcher()}<div class="stats"></div><div class="hcp"><b class="num"></b><div><strong></strong><span></span></div></div><div id="grp" class="stack" hidden><p></p><button class="ab" type="button" id="gohole"></button></div></section>${slot(10, "", "web10")}</div>
  <section class="pad stack">${c.HC ? steps : slot(3, "Scorecard by")}
    ${saved ? `<p class="kept"><strong>There is no connection right now.</strong> This is your card as it was${/T/.test(saved) ? ` at ${clock(hhmm(new Date(saved)))}` : " last time"}. You can go on entering your strokes. They are kept on this phone and sent when the signal returns.</p>` : ""}
    <p>${N() ? notice(c) : "The course card for this event is not ready yet. Please check again later."}</p>
    ${c.multi ? `<div class="bar" role="group" aria-label="Round">${c.sc.rounds.map(x => `<button type="button" data-r="${x.round}" aria-pressed="${x.round === R}"></button>`).join("")}</div>` : ""}
    ${tees().length > 1 ? `<p>Your tee: <strong>${esc(myTee().name)}</strong>, set by ISL.</p>` : ""}
    <div class="nines ${two ? "two" : ""}">${!N() ? "" : two ? nine(1, 9, "Front nine", "Out", c.open) + banner + nine(10, last, last === 18 ? "Back nine" : last === 10 ? "Hole 10" : `Holes 10 to ${last}`, "In", c.open) : nine(1, last, last === 1 ? "Hole 1" : `Holes 1 to ${last}`, "Total", c.open) + banner}</div>
    <a class="big" id="done" href="#finished" hidden>See my finished round</a>
    <p class="note">${!c.HC && F.basis === "net" && F.handicap !== "none" ? "A red dot means you receive a handicap stroke on that hole. " : ""}Index 1 is the hardest hole and the highest number is the easiest.</p>
    ${c.HC ? how("How your handicap is worked out", [G.HR_HELP[METHOD()]]) : how("How this event is scored", G.explain(F, N(), city.rounds_count))}
  </section>`;
  patch(c); sponsors();
}
/** Writes the current numbers into the scorecard. Nothing is replaced, so a tap, the cursor and the scroll position are never lost. */
function patch(c = now()) {
  if (!drawn.startsWith("card") || !$(".stats", main)) return;
  const { rd } = c, [label, big] = headline(c), r = c.multi ? `Round ${R}` : "", hb = $(".hcp", main), hx = hcpBox(c);
  put($(".stats", main), [[r ? `${r} holes` : "Holes played", `${rd.played}/${N()}`], [r ? `${r} gross` : "Gross", rd.played ? rd.gross : "\u2013"], [r ? `${r} to par` : "To par", rd.played ? tp(rd.toPar) : "\u2013"], [esc(label) + (c.multi ? ", all rounds" : ""), big]].map(([t, v], i) => `<div${i === 3 ? ' class="hl"' : ""}><b class="num">${v}</b><span>${t}</span></div>`).join(""));
  text($(".num", hb), minus(hx[0])); text($("strong", hb), hx[1]); text($("span", hb), hx[2]);
  $$("[data-r]", main).forEach(b => { const x = c.sc.rounds[b.dataset.r - 1]; text(b, `Round ${x.round}${x.played === N() ? ", done" : x.played ? `, ${x.played} of ${N()}` : ""}`); });
  const g = !c.HC && groups.find(g => g.round === R && g.day === (P.play_day || 1));
  const mates = g ? g.players.filter((n, i, a) => n !== P.full_name || a.indexOf(n) !== i) : [];
  const far = !!g && N() > 0 && g.start_hole !== holes[0].hole && holes.some(h => h.hole === g.start_hole); $("#grp").hidden = !g; $("#gohole").hidden = !far; if (far) text($("#gohole"), `Go to hole ${g.start_hole}`);
  if (g) text($("#grp p"), `Group ${g.group_no} starts${g.start_time ? ` at ${clock(g.start_time)}` : ""} on hole ${g.start_hole}.${mates.length ? ` You play with ${mates.length > 1 ? mates.slice(0, -1).join(", ") + " and " + mates.at(-1) : mates[0]}.` : ""}`);
  const old = $(".kept", main);
  if (old && !saved) { old.style.minHeight = old.offsetHeight + "px"; old.className = "isback"; old.innerHTML = "<strong>The signal is back.</strong> Your card is up to date."; }   // the box stays, so the holes do not move
  const queued = new Set(qGet().map(keyOf));
  for (const x of rd.holes) {
    const row = $(`.hr[data-h="${x.hole}"]`, main), inp = $("input", row), bad = failed.get((c.HC ? "h" : "g") + key(R, x.hole)), shown = bad && c.open ? bad.v : x.strokes, start = !!g && g.start_hole === x.hole;
    if (document.activeElement !== inp || !typing) { const v = shown == null ? "" : String(shown); if (inp.value !== v) inp.value = v; }
    inp.className = cls(shown, x.par);
    text($("sup", row), x.rec > 0 ? "\u2022".repeat(Math.min(x.rec, 3)) : ""); text($(".vh", row), x.rec > 0 ? `, you receive ${x.rec} handicap stroke${x.rec > 1 ? "s" : ""}` : "");
    const k = (c.HC ? "h" : "g") + key(R, x.hole), kept = queued.has(k) && !jobs.has(k), say = odd === x.hole ? "Enter 1 to 15" : bad ? "" : jobs.has(k) ? "Saving" : kept ? "Kept on this phone" : sent.has(k) ? "Saved" : "";
    put($(".rs", row), `${x.strokes && !bad && odd !== x.hole ? `${esc(x.result)}${showPts(c) && !kept ? `<small>${ptsText(c, x)}</small>` : ""}` : ""}${say ? `<em${odd === x.hole ? ' class="odd"' : ""}>${say}</em>` : ""}`);
    put($(".er", row), bad ? `${bad.v ? `Your score of ${bad.v} was not saved.` : "This change was not saved."} ${esc(bad.why)}${c.open ? '<button type="button" class="link" data-again>Try again</button>' : ""}<button type="button" class="link" data-forget>Remove this message</button>` : "");
    const tag = $(".tag", row); if (start && !tag) row.insertAdjacentHTML("afterbegin", '<em class="tag" style="font-style:normal">You start here</em>'); else if (!start && tag) tag.remove();
  }
  $$(".nine", main).forEach(s => { const xs = rd.holes.filter(x => x.hole >= +s.dataset.from && x.hole <= +s.dataset.to); text($(".sub b", s), xs.reduce((n, x) => n + (x.strokes || 0), 0) || "\u2013"); text($(".sub .pts", s), showPts(c) ? ptsSum(c, xs) : ""); });
  sidebar(); $("#done").hidden = c.HC || !N() || rd.played < N(); remember();
}
/** Web: the yellow side column stays in view. When it is taller than the window it scrolls until its end is visible. */
const sidebar = () => { const s = $(".split .wl", main); if (s && innerWidth >= 900) s.style.top = Math.min(108, innerHeight - s.offsetHeight - 20) + "px"; };
addEventListener("resize", sidebar);
function drawSetHandicap() {
  const h = P.playing_handicap; drawn = "set" + h + JSON.stringify(city.format);
  main.className = "wc";
  main.innerHTML = `<section class="top stack"><div><h1>${who()}</h1><p>${eventLine()}</p></div>${switcher()}<div class="hcp"><b class="num">${h ?? "\u2013"}</b><div><strong>${h != null ? "Your handicap" : "Handicap to be confirmed"}</strong><span>${h != null ? "Set by ISL. You do not need to play a handicap round." : "ISL has not entered your handicap yet."}</span></div></div></section>
  <section class="pad stack">${steps}<p>Your scorecard opens here when the organiser starts the full game.</p>${how("How this event is scored", G.explain(F, N(), city.rounds_count), true)}</section>`;
}

/* ---------- entering strokes ---------- */
let typing = false, odd = 0;                             // odd: the hole where something else than 1 to 15 was typed
const toStrokes = s => { s = s.trim(); if (s === "") return null; return /^\d+$/.test(s) && +s >= 1 && +s <= 15 ? +s : undefined; };
/** Takes the number typed in the box. Anything that is not a number from 1 to 15 is put back. */
function takeInput(inp) {
  typing = false; const h = +inp.closest(".hr").dataset.h, v = toStrokes(inp.value), c = now();
  if (v === undefined) { odd = h; patch(c); pill(); return; }
  if (odd) { odd = 0; pill(); }
  inp.value = v ?? "";
  if (v !== current(c.HC, h)) save(c.HC, h, v); else patch(c);
}
const current = (HC, h) => failed.get((HC ? "h" : "g") + key(R, h))?.v ?? (HC ? hcard : card).get(key(R, h)) ?? null;
main.addEventListener("input", e => { if (e.target.closest(".st")) typing = true; if (odd) { odd = 0; patch(); pill(); } });
main.addEventListener("change", e => {
  if (e.target.id === "pick") { switchEvent(e.target); return; }
  if (e.target.closest(".st")) takeInput(e.target);
});
/** Send what is waiting first. What cannot be sent now is sent later from the other event (see flushOthers). */
async function switchEvent(sel) {
  if (!navigator.onLine) { sel.value = P.id; note = "There is no signal. You can change the event when the signal returns."; pill(); return; }
  try { localStorage.setItem(KEEP + "entry", sel.value); } catch { }
  if (typing) { const a = document.activeElement; if (a?.matches?.(".st input")) takeInput(a); } sel.disabled = true; park(); await flush(); location.reload();
}
main.addEventListener("focusin", e => { if (e.target.matches(".st input")) e.target.select(); });
main.addEventListener("focusout", e => { if (e.target.matches(".st input") && typing) takeInput(e.target); });
main.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.matches(".st input")) { if (typing) takeInput(e.target); e.target.blur(); } });
main.addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return; const row = b.closest(".hr"), d = b.dataset;
  if (row && d.d) {
    if (typing) takeInput($(".st input", row));
    if (odd) { odd = 0; pill(); patch(); }
    const h = +row.dataset.h, HC = isHcpPhase(), cur = current(HC, h), v = cur ? Math.min(15, Math.max(1, cur + +d.d)) : holes.find(x => x.hole === h).par || 4;   // first tap starts at par
    if (v !== cur) save(HC, h, v);
  }
  else if (row && "again" in d) { const HC = isHcpPhase(), h = +row.dataset.h, f = failed.get((HC ? "h" : "g") + key(R, h)); if (f) { save(HC, h, f.v); $("input", row).focus(); } }
  else if (row && "forget" in d) { forget((isHcpPhase() ? "h" : "g") + key(R, +row.dataset.h)); patch(); $("input", row).focus(); }
  else if (b.id === "gohole") { const x = $(`.hr[data-h="${b.textContent.match(/\d+/)[0]}"]`, main); x.scrollIntoView({ block: "center" }); $('[data-d="1"]', x).focus({ preventScroll: true }); }
  else if (d.r) { R = +d.r; odd = 0; drawCard(); $(`[data-r="${R}"]`).focus({ preventScroll: true }); }
  else if (d.cat !== undefined) { LBCAT = d.cat; drawBoard(); }
  else if (d.day) { LBDAY = d.day; drawBoard(); }
  else if (b.id === "again2") { b.disabled = true; loadField().then(() => { b.disabled = false; redraw(); }); }
  else if (b.id === "savepic") picture(b);
});

/* One hole = one key ("g" or "h" + "round-hole").
 * jobs: strokes on their way to the database. good: what the database last accepted, to go back to when a change is refused. failed: refused changes, shown under the hole. */
/* touched: when I last changed a hole, or the server took it (see load). sent: holes the server took while this page was open. */
const touched = new Map(), sent = new Set(); let seq = 0;
const jobs = new Map(), good = new Map(), failed = new Map(), line = new Map();
function save(HC, h, v) {
  const r = HC ? 1 : R, k = (HC ? "h" : "g") + key(r, h), m = HC ? hcard : card, k2 = key(r, h);
  writes++; touched.set(k, ++seq); sent.delete(k); forget(k); if (!good.has(k)) good.set(k, m.get(k2) ?? null);
  v ? m.set(k2, v) : m.delete(k2); if (HC) myS36();
  clearTimeout(jobs.get(k)?.timer);
  const job = { HC, r, h, v }; job.timer = setTimeout(() => send(k, job), 300); jobs.set(k, job);
  patch();
}
function myS36() { const rd = G.scorePlayer(s36F(), course(), 1, hcard, {}).rounds[0]; P.s36_handicap = rd.hcpKnown ? rd.hcp : null; }
/** Writes one hole. -> { error, status } */
async function write({ t, r, h, v }, pid = t === "hcp_scores" ? P.id : sid()) {
  const T = sb.from(t), id = t === "hcp_scores" ? { participant_id: pid, hole: h } : { participant_id: pid, round: r, hole: h };
  const limit = q => AbortSignal.timeout ? q.abortSignal(AbortSignal.timeout(15000)) : q;
  try {
    const { data, error, status } = await call(() => limit(v ? T.upsert({ ...id, strokes: v }) : T.delete().match(id).select("hole")));
    if (!v && !error && !data.length) {                 // a locked card answers "nothing deleted" instead of an error: look if the hole is still there
      const left = await limit(sb.from(t).select("hole").match(id)); if (left.error) return { error: left.error, status: left.status };
      if (left.data.length) return { error: { code: "42501", message: "row-level" }, status: 403 };
    }
    return { error, status }; } catch (error) { return { error }; }
}
/** Changes of the same hole go one after another, so the last one always wins */
const inLine = (k, fn) => { const p = (line.get(k) || Promise.resolve()).then(fn, fn); line.set(k, p); return p; };
const item = j => ({ t: j.HC ? "hcp_scores" : "hole_scores", r: j.r, h: j.h, v: j.v, at: Date.now(), p: j.HC ? P.id : sid() });
const keyOf = x => (x.t === "hcp_scores" ? "h" : "g") + key(x.r, x.h), newest = (k, job) => jobs.get(k) === job;
const send = (k, job) => inLine(k, async () => {
  if (!newest(k, job)) return;                          // a newer number is already waiting
  const x = item(job); if (!navigator.onLine) { enqueue(x); jobs.delete(k); return patch(); }   // no signal: straight into the queue
  const { error, status } = await write(x);
  if (error && later(error, status)) { if (newest(k, job)) { enqueue(x); jobs.delete(k); patch(); } return; }
  if (!error) { qDrop(q => keyOf(q) === k && (q.at || 0) <= x.at); if (newest(k, job)) { good.delete(k); jobs.delete(k); touched.set(k, ++seq); sent.add(k); text($("#live"), `Hole ${job.h} saved.`); } else good.set(k, job.v); }
  else if (newest(k, job)) refused(k, x, error);
  writes++; await loadField(); redraw();
});
const whyNot = error => /row-level|42501/.test((error.message || "") + error.code) ? "Scoring may be closed, or your card may be locked. Please " + contact + "." : "Please try again.";
/* Refused strokes stay on the phone until the player has dealt with them, also after closing the page */
const FKEY = id => KEEP + "refused." + id;
const fGet = id => { try { return new Map(JSON.parse(localStorage.getItem(FKEY(id))) || []); } catch { return new Map(); } };
const fSet = (id, m) => { try { m.size ? localStorage.setItem(FKEY(id), JSON.stringify([...m])) : localStorage.removeItem(FKEY(id)); } catch { } pill(); };
const keepFailed = () => fSet(P.id, failed);
function loadFailed() { failed.clear(); for (const [k, f] of fGet(P.id)) failed.set(k, f); }
function forget(k) { if (failed.delete(k)) keepFailed(); }
function refused(k, x, error) {
  const HC = x.t === "hcp_scores", m = HC ? hcard : card, k2 = key(x.r, x.h), old = good.get(k);
  jobs.delete(k); good.delete(k); if (old !== undefined) old ? m.set(k2, old) : m.delete(k2); if (HC) myS36(); touched.set(k, ++seq);
  failed.set(k, { v: x.v, why: whyNot(error) }); keepFailed();
  steady(() => patch()); refresh();
}

/* ---------- no signal: holes are kept on the phone and sent when the signal returns ---------- */
const QKEY = () => KEEP + "queue." + P.id;
const qRead = k => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } }, qGet = () => qRead(QKEY());
const others = () => entries.filter(e => e.id !== P.id);
const qSet = q => { try { localStorage.setItem(QKEY(), JSON.stringify(q)); } catch { } pill(); };
const qDrop = test => { const q = qGet(), l = q.filter(x => !test(x)); if (l.length < q.length) qSet(l); };
const enqueue = x => qSet([...qGet().filter(y => keyOf(y) !== keyOf(x)), x]);
const waitingHoles = () => qGet().length + others().reduce((n, e) => n + qRead(KEEP + "queue." + e.id).length, 0);
let note = "";
function pill() {
  if (!P) return; if (navigator.onLine) note = ""; const n = waitingHoles(), t = note ? [note] : [];
  if (n) t.push(`${n} hole${n > 1 ? "s are" : " is"} saved on this phone and will be sent when you have a signal.`);
  if (failed.size) { const h = [...failed.keys()].map(k => k.slice(1).split("-")).map(([r, h]) => city.rounds_count > 1 ? `${h} (round ${r})` : h); t.push(`${h.length > 1 ? "Holes" : "Hole"} ${h.length > 1 ? h.slice(0, -1).join(", ") + " and " + h.at(-1) : h[0]} ${h.length > 1 ? "were" : "was"} not saved. Open your scorecard to see why.`); }
  for (const e of others()) if (fGet(e.id).size) t.push(`Some holes were not saved in ${e.name}. Choose that event to see them.`);
  if (odd) t.unshift(`Hole ${odd}: enter a number from 1 to 15.`);
  text($("#pill"), t.join(" "));
  if ($("#allin")) text($("#allin"), n || failed.size ? "Some holes are not saved at ISL yet. Keep this phone on until it has a signal." : `All ${N()} holes are saved. You have nothing more to do.`);
}
let flushing = false;
async function flush() {
  if (flushing || !P || !navigator.onLine) return; const q = qGet(); if (!waitingHoles()) return pill(); flushing = true; let count = 0;
  try {
    for (const x of q) {
      const k = keyOf(x); let wait = false;
      await inLine(k, async () => {
        if (jobs.has(k) || !qGet().some(y => keyOf(y) === k && y.at === x.at)) return;   // replaced by a newer number
        const { error, status } = await write(x);
        if (error && later(error, status)) { wait = true; return; }
        qDrop(y => keyOf(y) === k && y.at === x.at); writes++; count++; touched.set(k, ++seq); if (!error) sent.add(k);
        if (error && !jobs.has(k)) refused(k, x, error); else if (!jobs.has(k)) good.delete(k);
      });
      if (wait) return;
    }
    await flushOthers();
  } finally { flushing = false; }
  if (count) { await loadField(); redraw(); }
}
/** Strokes entered in another event of this player, before switching to this one */
async function flushOthers() {
  for (const e of others()) {
    const K = KEEP + "queue." + e.id, q = qRead(K); if (!q.length) continue;
    let own = e.id;                                     // strokes from the older app do not say whose card they belong to
    if (q.some(x => !x.p && x.t !== "hcp_scores")) {
      const { data, error } = await sb.from("cities").select("format").eq("id", e.city_id).maybeSingle(); if (error) return;
      if (G.ONE_BALL.has(data?.format?.team_format)) own = null;   // a team card: sent when that event is opened
    }
    for (const x of q) {
      const pid = x.t === "hcp_scores" ? e.id : x.p ?? own; if (!pid) continue;
      const { error, status } = await write(x, pid); if (error && later(error, status)) return;
      const same = y => keyOf(y) === keyOf(x) && y.at === x.at;
      try { localStorage.setItem(K, JSON.stringify(qRead(K).filter(y => !same(y)))); } catch { }
      if (error) fSet(e.id, fGet(e.id).set(keyOf(x), { v: x.v, why: whyNot(error) })); else pill();
    }
  }
}
/** The page is being closed or put away: keep numbers that were not sent yet */
function park() { for (const [k, j] of jobs) { clearTimeout(j.timer); if (!j.parked) { j.parked = true; enqueue(item(j)); jobs.delete(k); } } }
addEventListener("pagehide", () => P && park());
document.addEventListener("visibilitychange", () => { if (!P) return; if (document.visibilityState === "hidden") { const a = document.activeElement; if (typing && a?.matches?.(".st input")) takeInput(a); park(); flush(); } else if (saved) boot(); else { flush(); refresh(); } });
addEventListener("online", () => { if (saved || !city) return boot(); flush(); refresh(); });

/* ---------- leaderboard ---------- */
function drawBoard() {
  if (isHcpPhase()) {
    drawn = "hold"; main.className = "wc";
    main.innerHTML = `<section class="top stack"><h1>Leaderboard</h1><p>${eventLine()}</p>${switcher()}</section><section class="pad stack">${steps}<h2>The leaderboard opens with the full game</h2><p>The handicap round is being played now. The organiser starts the full game when every player has a handicap.</p>
      <p>${P.hcp_mode === "super36" ? P.s36_handicap != null ? `Your handicap is <strong>${P.s36_handicap}</strong>.` : "You still need to fill in your handicap card." : `Your handicap: <strong>${P.playing_handicap ?? "to be confirmed"}</strong>`}</p><a class="big" href="#scorecard">${P.hcp_mode === "super36" ? "Open my handicap card" : "See my handicap"}</a></section>`;
    return;
  }
  if (saved && !field.at) {
    drawn = "nosignal"; main.className = "wc";
    main.innerHTML = `<section class="top stack"><h1>Leaderboard</h1><p>${eventLine()}</p></section><section class="pad stack"><h2>The leaderboard needs a signal</h2><p>There is no connection right now. The leaderboard opens by itself when the signal returns. You can still enter your strokes.</p><a class="big" href="#scorecard">Open my scorecard</a></section>`;
    return;
  }
  const cats = myCategories(city, { ...P, playing_handicap: eff() });   // players only see the categories they play in
  if (LBCAT !== "all" && !cats.some(k => String(k.id) === LBCAT)) LBCAT = "all";
  const cat = cats.find(k => String(k.id) === LBCAT) || null, D = days();
  const b = board({ city, F, holes: course(), field, cat, day: LBDAY, fallback: { player: P, card } }), { rows } = b, finished = city.status === "completed";
  if (drawn !== "board") {
    drawn = "board"; main.className = "wc band";
    main.innerHTML = `<section class="top stack"><h1>Leaderboard</h1><p>${esc(city.name)}<br><span id="sub"></span></p>${switcher()}${slot(6, "Leaderboard by")}</section>
      <section class="pad stack"><div id="hero"></div><div id="cats"></div><div id="dys"></div><div id="hid"></div><div id="tb"></div><div class="row"><p id="upd"></p><button class="ab" id="again2" type="button">Refresh</button></div><p class="note" id="leg"></p></section>`;
    sponsors();
  }
  const started = rows.filter(r => r.sc.played), done = rows.filter(r => r.sc.complete), me = rows.find(r => r.is_me);
  text($("#sub"), `${G.LABELS.scoring[F.scoring]}, ${N()} holes${city.rounds_count > 1 ? `, ${city.rounds_count} rounds` : ""}. ${finished ? "Final result." : `${started.length} of ${rows.length} have started.`}`);
  const place = r => field.restricted ? "\u2013" : position(r);
  const cells = me && b.cells(me);
  put($("#hero"), me ? `<div class="hero"><div><span>Your position</span>${me.wonElsewhere ? `<b class="txt">${esc(prizeTag(me, { prizes: b.prizes, overall: b.overall, cat, finished: finished && me.sc.complete }))}</b>` : `<b class="num">${place(me)}</b><span>${field.restricted ? "hidden" : `of ${rows.length}`}</span>`}</div>${b.heads.map((t, i) => `<div><span>${esc(t)}</span><b class="num">${esc(cells[i])}</b></div>`).join("")}</div>` : "");
  const press = (attr, v, on, t) => `<button type="button" data-${attr}="${esc(v)}" aria-pressed="${on}">${esc(t)}</button>`, at = document.activeElement?.dataset || {}, had = at.cat !== undefined ? ["cat", at.cat] : at.day ? ["day", at.day] : null;
  put($("#cats"), cats.length ? `<div class="bar" role="group" aria-label="Category">${press("cat", "all", !cat, "Overall")}${cats.map(k => press("cat", k.id, cat === k, k.name)).join("")}</div>` : "");
  put($("#dys"), D > 1 ? `<div class="bar" role="group" aria-label="Day">${press("day", "all", LBDAY === "all", "All days")}${Array.from({ length: D }, (_, i) => press("day", i + 1, LBDAY === String(i + 1), `Day ${i + 1}, ${day(dayIso(i + 1), true)}`)).join("")}</div>` : "");
  if (had) $$(`[data-${had[0]}]`, main).find(x => x.dataset[had[0]] === had[1])?.focus({ preventScroll: true });
  for (const id of ["hero", "cats", "dys"]) $("#" + id).hidden = !$("#" + id).innerHTML;
  put($("#hid"), field.restricted ? `<p><strong>The organisers have hidden the full leaderboard${F.lb_visibility === "final" ? " until the event is finished" : ""}.</strong> You can still see your own row below.</p>` : ""); $("#hid").hidden = !field.restricted;
  put($("#tb"), `<table class="lb"><thead><tr><th scope="col">#</th><th scope="col">Player</th><th scope="col" class="web">Holes played</th>${b.heads.map(h => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map(r => {
    const i = done.indexOf(r), q = !field.restricted && r.sc.complete && i > -1 && i < F.qualifiers, tag = prizeTag(r, { prizes: b.prizes, overall: b.overall, cat, finished: finished && r.sc.complete });
    return `<tr class="${q ? "q" : ""} ${r.is_me ? "me" : ""}"><td class="num">${place(r)}</td><td><strong>${esc(r.full_name)}${r.is_me ? " (you)" : ""}</strong>${tag ? `<mark>${esc(tag)}</mark>` : ""}${r.home_club ? `<small>${esc(r.home_club)}</small>` : ""}${r.sc.played && !(finished && r.sc.complete) ? `<small class="so${r.sc.complete ? " ph" : ""}">${progress(r, b.strokes)}</small>` : ""}</td><td class="web">${r.sc.played}/${r.sc.total}</td>${b.cells(r).map((v, j) => `<td>${j === 2 ? `<b>${esc(v)}</b>` : esc(v)}</td>`).join("")}</tr>`; }).join("")}</tbody></table>`);
  const t = field.at; text($("#upd"), `${t ? `Updated at ${clock(hhmm(t))}.` : "Not updated yet."}${stale ? " There is no connection right now." : ""}`);
  text($("#leg"), `${b.prizes ? `${cat ? "" : G.overallBy(F) === "gross" ? "Overall is ranked on best gross. " : `Overall is ranked on ${G.metricLabel(F).toLowerCase()}. `}Each player can win only one prize. The Overall is decided first, so its winner is shown but the next player leads the other categories. ` : ""}${b.strokes ? "Net is gross minus handicap, and shows when the card is complete." : ""}${F.max_score === "none" ? "" : " Each hole has a highest score that counts, so the order can differ from the Gross numbers."}${finished ? "" : " Players are ranked on the holes played so far."} HCP is the handicap. ~ means it is still being worked out.${field.restricted || !F.qualifiers ? "" : ` Shaded rows: the top ${F.qualifiers} finished cards make the cut.`}${finished ? "" : " The list updates every 30 seconds."}`.trim());
}

/* ---------- finished round ---------- */
let pic = null;
function drawFinished() {
  const c = now(), full = r => N() > 0 && c.sc.rounds[r - 1].played === N();
  if (!c.HC && !full(R)) for (let r = city.rounds_count; r; r--) if (full(r)) { R = r; break; }
  const rd = c.sc.rounds[R - 1];
  if (c.HC || !full(R)) { drawn = "notyet"; main.className = "pad stack"; main.innerHTML = `<h1>Your card is not complete yet</h1><p>Fill in every hole, then you can see your finished round here.</p><a class="big" href="#scorecard">Go to my scorecard</a>`; return; }
  drawn = "finished" + rd.holes.map(x => x.strokes) + rd.hcp;
  const facts = [`To par ${tp(rd.toPar)}`];
  if (F.handicap !== "none") facts.push(`handicap ${rd.hcp}`);
  if (F.scoring === "stroke") { if (F.handicap !== "none") facts.push(`net ${rd.adj - rd.hcp}`); }
  else if (["stableford", "modified"].includes(F.scoring)) facts.push(`${minus(rd.metric)} points`);
  else if (F.scoring === "skins") { const [, v] = headline(c); facts.push(`${v} skin${v === 1 ? "" : "s"}`); }
  else facts.push(`${G.metricLabel(F).toLowerCase()} ${minus(G.fmtMetric(F, { played: rd.played, metric: rd.metric }))}`);
  const line = facts.join(", "), name = city.rounds_count > 1 ? `${city.name}, round ${R}` : city.name;
  pic = { event: name, date: day(myDate()), player: P.full_name + (THCP != null ? `, team ${P.team}` : ""), gross: rd.gross, facts: line, holes: rd.holes };
  main.className = "wc";
  main.innerHTML = `<section class="top stack"><h1>Well played, ${who()}</h1><p>${esc(name)}, ${day(myDate(), true)}</p>${ringSvg(rd.holes, rd.gross)}<p class="sum">${esc(line)}</p>${slot(8, `${city.name} with`)}</section>
    <section class="pad stack"><p class="msg" id="allin"></p><p>There is one bar for each hole, starting at the top with hole 1. A longer bar means more strokes. Red bars are holes under par.</p><button class="big" type="button" id="savepic">Save picture</button><p class="msg" id="picmsg" role="status"></p><a class="big plain" href="#leaderboard">See the leaderboard</a><a class="big plain" href="#scorecard">Back to my scorecard</a></section>`;
  sponsors(); pill();
}
async function picture(b) {
  b.disabled = true; const m = $("#picmsg"); text(m, "Making your picture. Please wait."); m.classList.remove("bad");
  try { text(m, await savePicture(pic, ev)); } catch { text(m, "The picture could not be saved. You can take a screenshot instead."); m.classList.add("bad"); }
  b.disabled = false;
}

/* ---------- pages ---------- */
function route(e) {
  if (!city) return; const v = view(); typing = false; odd = 0;
  frame(v === "leaderboard" ? "leaders" : "score", city.id, '<button class="ab" id="out" type="button">Sign out</button>');
  if (isHcpPhase()) $$('a[href="play.html#scorecard"]').forEach(a => text(a, "Handicap"));
  document.title = `${{ scorecard: "Scorecard", leaderboard: "Leaderboard", finished: "Finished round" }[v]} · ISL Golf App`;
  drawn = ""; ({ scorecard: drawCard, leaderboard: drawBoard, finished: drawFinished })[v]();
  if (e) scrollTo(0, 0);
}
/** After new data: only the numbers change, unless the page really needs another layout (for example scoring was closed) */
function redraw() {
  const v = view(); remember();
  if (v === "leaderboard") { if (drawn === "board" && isHcpPhase()) route(); else drawBoard(); return; }
  if (v === "finished") { const c = now(), rd = c.sc.rounds[R - 1]; if (drawn !== "finished" + rd.holes.map(x => x.strokes) + rd.hcp && drawn !== "notyet" || drawn === "notyet" && rd.played === N()) drawFinished(); return; }
  if (isHcpPhase() && P.hcp_mode !== "super36") { if (drawn !== "set" + P.playing_handicap + JSON.stringify(city.format)) route(); return; }
  if (drawn === "card" + shape(now())) return patch();
  const a = document.activeElement; if (typing && a?.matches?.(".st input")) takeInput(a);
  const row = a?.closest?.(".hr")?.dataset.h, d = a?.dataset?.d; steady(() => route());
  if (row) $(`.hr[data-h="${row}"] ${d ? `[data-d="${d}"]` : "input"}`)?.focus({ preventScroll: true });
}
addEventListener("hashchange", route);
// a logo or flyer that does not load leaves no broken picture behind
document.addEventListener("error", e => { const t = e.target; if (t.matches?.(".lgi")) t.remove(); else if (t.matches?.(".fly img")) t.closest(".fly").remove(); }, true);
document.addEventListener("click", async e => {
  if (e.target.id !== "out") return;
  if (P) { park(); await flush(); const n = waitingHoles(); if (n && !confirm(`${n} hole${n > 1 ? "s are" : " is"} saved only on this phone. ${n > 1 ? "They" : "It"} will be sent after you sign in again on this phone. Sign out now?`)) return; }
  leaving = true; await signOut(); location.replace("login.html");
});
sb.auth.onAuthStateChange(e => { if (e === "SIGNED_OUT" && !leaving) goLogin(true); });
boot();
