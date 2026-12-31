/* Automatic test of every NUMBER in the golf app. LOCAL COPY only.
 *   TAG=asc node tests/auto/scoring.mjs <section>      sections: engine ind1 ind2 ind3 hcp special team1 team2 states field all
 * engine: scoring.js against an independent scorer (scoring-golf.mjs). The others put a format in the database and read the screens:
 * new scorecard, leaderboard (each category), finished round, clubhouse TV, admin Players, Scores and cards, opened card, CSV, and the old app (OLD=/home/user/old).
 * Every screen is compared with the independent scorer, never with scoring.js. FAILED checks carry both numbers. Set BROWSER_LOG=1 for page messages. */
import { existsSync, readFileSync, mkdirSync } from "node:fs"; import { createServer } from "node:http"; import { extname, join, normalize } from "node:path"; import { spawn } from "node:child_process";
import * as H from "./scoring-golf.mjs"; import { engine, rng } from "./scoring-engine.mjs";
const SECTIONS = ["engine", "ind1", "ind2", "ind3", "hcp", "special", "team1", "team2", "states", "field"], sec = process.argv[2] || "all", ONLY = process.argv[3];
if (sec === "all") { let bad = 0; for (const s of SECTIONS) bad += await new Promise(r => spawn(process.execPath, [process.argv[1], s], { stdio: "inherit" }).on("exit", c => r(c ? 1 : 0))); process.exit(bad ? 1 : 0); }
if (!SECTIONS.includes(sec)) { console.log("Sections: " + SECTIONS.join(" ")); process.exit(2); }
let pass = 0, fail = 0; const check = (name, ok, why = "") => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : "  -> " + String(why).slice(0, 900)}`); return !!ok; };
const finish = () => { console.log(`${sec}: ${pass + fail} checks, ${pass} passed, ${fail} failed`); process.exitCode = fail ? 1 : 0; };
if (sec === "engine") { const n = engine(check); console.log(`${n} random fields compared`); finish(); process.exit(); }

/* ---------- set-up ---------- */
const TAG = (process.env.TAG || "asc").replace(/[^a-z0-9]/g, "") + sec; process.env.TAG = TAG;
const env = await import("../env.mjs"), { sql } = env, API = "http://127.0.0.1:54321", BASE = process.env.SITE || "http://127.0.0.1:8080/", OLDDIR = process.env.OLD || "/home/user/old", ROOT = new URL("../../", import.meta.url).pathname;
const PUB = readFileSync(ROOT + "config.js", "utf8").match(/sb_publishable_\w+/)[0], SHOT = process.env.SHOT; if (SHOT) mkdirSync(SHOT, { recursive: true });
const puppeteer = (await import([process.env.PPTR, "/tmp/test/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js"].find(x => x && existsSync(x)))).default;
const sleep = ms => new Promise(r => setTimeout(r, ms)), q = v => v == null ? "null" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`;
const old = existsSync(OLDDIR + "/play.html") ? createServer((q, s) => { const f = normalize(join(OLDDIR, decodeURIComponent(q.url.split("?")[0]))), t = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".webmanifest": "application/json" }[extname(f)];
  if (f.endsWith("sw.js") || !f.startsWith(OLDDIR) || !t || !existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { "content-type": t }); s.end(readFileSync(f)); }) : null;
if (old) await new Promise(r => old.listen(0, "127.0.0.1", r)); const OLDBASE = old && `http://127.0.0.1:${old.address().port}/`;
const session = async email => { const r = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: PUB, "content-type": "application/json" }, body: JSON.stringify({ email, password: env.PW }) }); return JSON.stringify(await r.json()); };
let browser, EV, problems = [];
const SI = [7, 3, 17, 11, 5, 9, 15, 1, 13, 8, 16, 4, 12, 10, 2, 18, 6, 14], PAR = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5], SI9 = [4, 2, 9, 6, 3, 5, 8, 1, 7];
/* 18 people: set handicaps, calculated ones, none at all, plus handicap by index, women, seniors, ties, unfinished and empty cards */
function makePlayers(r) {
  const P = [["One", 14, "M", 45], ["Two", 9, "M", 66], ["Three", 20, "F", 38], ["Four", 7, "M", 30], ["Five", 14, "M", 52], ["Six", 0, "M", 28], ["Seven", 36, "F", 70], ["Eight", null, "M", 41, 12.4], ["Nine", null, "M", 33, -2.1], ["Ten", 22, "M", 71], ["Eleven", 18, "M", null], ["Twelve", 5, "F", 25], ["Thirteen", 11, "M", 47], ["Fourteen", 27, "M", 59], ["Fifteen", 3, "M", 35], ["Sixteen", 16, "M", 68], ["Seventeen", null, "M", 44], ["Eighteen", 12, "M", 50]];
  return P.map(([n, set, gender, age, index], i) => ({ name: `Test Player ${n}`, set, gender, age, index: index ?? (set == null ? null : r.int(0, 300) / 10), calc: false, team: `Team ${"ABCDEF"[Math.floor(i / 3)]}`, day: 1 + i % 2 }));
}
function makeCards(r, n, rounds, players) {        // Five copies One (a true tie), Six ties on gross with Four but in another order, Ten stops early, Eighteen never starts
  const cards = new Map();
  for (const [i, p] of players.entries()) { const c = new Map(), stop = i === 9 ? 5 : i === 15 ? n * rounds - 3 : i === 17 ? 0 : 999; let k = 0;
    for (let rd = 1; rd <= rounds; rd++) { const row = i === 4 ? Array.from({ length: n }, (_, h) => cards.get(players[0].id).get(`${rd}-${h + 1}`)) : i === 5 ? Array.from({ length: n }, (_, h) => cards.get(players[3].id).get(`${rd}-${(h + 7) % n + 1}`)) : Array.from({ length: n }, (_, h) => Math.max(1, PAR[h] + r.pick([-1, 0, 0, 0, 1, 1, 1, 2, 2, i % 4 === 3 ? -2 : 4])));
      row.forEach((s, h) => { if (k++ < stop) c.set(`${rd}-${h + 1}`, s); }); }
    cards.set(p.id, c); }
  return cards;
}
function putCards(cards) { const v = [...cards].flatMap(([id, c]) => [...c].map(([k, s]) => `(${id},${k.replace("-", ",")},${s})`)); sql(`delete from public.hole_scores where participant_id in (select id from public.participants where city_id=${EV.id}); ${v.length ? `insert into public.hole_scores(participant_id,round,hole,strokes) values ${v.join(",")};` : ""}`); }
async function up() {
  const e = env.up(), r = rng(77); EV = { id: e.event, name: e.name }; const P = makePlayers(r);
  sql(`delete from public.tee_groups where city_id=${EV.id};` + P.map((p, i) => i < 4 ? `update public.participants set playing_handicap=${q(p.set)},handicap_index=${q(p.index)},gender=${q(p.gender)},age=${q(p.age)},team=${q(p.team)} where city_id=${EV.id} and full_name=${q(p.name)};` : `insert into public.participants(city_id,full_name,login_id,playing_handicap,handicap_index,hcp_mode,gender,age,team,home_club) values(${EV.id},${q(p.name)},'test-${TAG}-${i + 1}',${q(p.set)},${q(p.index)},'set',${q(p.gender)},${q(p.age)},${q(p.team)},'Test Club');`).join("\n"));
  const ids = new Map(sql(`select full_name,id from public.participants where city_id=${EV.id}`).split("\n").map(x => x.split("|"))); P.forEach(p => { p.id = +ids.get(p.name); }); EV.players = P.sort((a, b) => a.id - b.id);
  browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox", "--disable-dev-shm-usage"], headless: true });
  EV.login = { player: await session(`test-${TAG}-1@players.islgolf.app`), admin: await session(`admin-${TAG}@test.invalid`) };
  for (const who of ["player", "admin"]) { EV[who] = await browser.createBrowserContext(); if (old) EV["old" + who] = await browser.createBrowserContext(); }
}
const CATS = [{ id: "gross", name: "Best gross", gender: "any", rank: "gross" }, { id: "net", name: "Best net", gender: "any", rank: "net" }, { id: "low", name: "Handicap 0 to 14", gender: "any", hmin: 0, hmax: 14 }, { id: "high", name: "Handicap 15 and over", gender: "any", hmin: 15, hmax: 54 }, { id: "wom", name: "Women", gender: "F" }, { id: "sen", name: "Seniors 65+", gender: "any", amin: 65, amax: null }];
const DEF = { chosen: ["holes", "rounds", "scoring", "basis", "handicap", "team"], scoring: "stroke", basis: "net", handicap: "admin", hcp_from_game: true, allowance: 100, hcp_max: 36, max_score: "none", max_n: 3, tiebreak: "countback", qualifiers: 0, lb_visibility: "live", skins_carry: true, erado_n: 3, team_format: "none", team_size: 3, team_count: 1, hcp_round: "s36", peoria_holes: [], quota_base: 36, categories: CATS, prize_rules: false };
/** writes one set-up to the database -> the same event for the hand scorer */
let cardKey = "";
function setup(o) {
  const n = o.n || 18, rounds = o.rounds || 1, fmt = { ...DEF, ...o.fmt }, ps = o.players ? o.players(EV.players.map(p => ({ ...p }))) : EV.players;
  const key = `${n}-${rounds}-${o.seed || 5}-${o.cards ? sec + o.name : ""}`; if (key !== cardKey) { cardKey = key; EV.cards = makeCards(rng(o.seed || 5), n, rounds, ps); if (o.cards) o.cards(EV.cards, ps); putCards(EV.cards); }
  const si = o.si || (n === 18 ? SI : SI9);
  sql(`update public.cities set format=${q(JSON.stringify(fmt))}::jsonb,holes_count=${n},rounds_count=${rounds},status=${q(o.status || "live")},days=${o.days || 1},end_date=start_date+${(o.days || 1) - 1},handicap_method=${q(fmt.handicap === "system36" ? "super36" : "registered")} where id=${EV.id}; delete from public.holes where city_id=${EV.id}; insert into public.holes(city_id,hole,par,stroke_index,yards) values ${PAR.slice(0, n).map((p, i) => `(${EV.id},${i + 1},${p},${si[i]},'{"black":${300 + i * 9},"blue":${280 + i * 9}}')`).join(",")};`
    + ps.map(p => `update public.participants set hcp_mode=${q(p.calc ? "super36" : "set")},playing_handicap=${q(p.set)},s36_handicap=${q(p.s36)},play_day=${o.days ? p.day : 1},team=${q(p.team)} where id=${p.id};`).join(""));
  return { ...EV, players: ps.map(p => ({ ...p, day: o.days ? p.day : 1 })), holes: PAR.slice(0, n).map((par, i) => ({ hole: i + 1, par, si: si[i] })), rounds, fmt, cards: EV.cards, status: o.status || "live", days: o.days || 1 };
}
/* ---------- pages ---------- */
async function page(ctx, base, who, path, size = [1440, 900]) {
  const p = await ctx.newPage(); await p.setViewport({ width: size[0], height: size[1] }); await p.emulateTimezone("Asia/Kolkata");
  await p.evaluateOnNewDocument((s, isTv) => { try { if (!localStorage.getItem("sb-127-auth-token")) localStorage.setItem("sb-127-auth-token", s); } catch { }
    const mk = URL.createObjectURL.bind(URL); URL.createObjectURL = b => { b.text?.().then(t => { window.__blob = t; }); return mk(b); };
    if (isTv) { const si = window.setInterval; window.setInterval = (f, ms, ...a) => si(f, ms === 12000 ? 350 : ms, ...a); } }, EV.login[who], path.startsWith("tv"));   // the TV turns its pages faster, nothing else changes
  const isOld = base !== BASE;
  if (isOld) { await (await p.createCDPSession()).send("Network.setBypassServiceWorker", { bypass: true }); await p.setRequestInterception(true); p.on("request", r => { const u = r.url(); /esm\.sh/.test(u) ? r.respond({ contentType: "text/javascript", headers: { "access-control-allow-origin": "*" }, body: readFileSync(ROOT + "vendor/supabase.js") }) : /^(http:\/\/127\.|data:|blob:)/.test(u) ? r.continue() : r.abort(); }); }
  else { p.on("pageerror", e => problems.push(path + " " + e.message)); p.on("console", m => m.type() === "error" && problems.push(path + " " + m.text())); p.on("request", r => { if (/^https?:/.test(r.url()) && !r.url().startsWith("http://127.0.0.1")) problems.push(path + " " + r.url()); }); }
  await p.goto(base + path, { waitUntil: "domcontentloaded" }); return p;
}
const ready = (p, sel, ms = 40000) => p.waitForSelector(sel, { timeout: ms }).then(() => true, () => false);
const norm = s => String(s).replace(/\u2212/g, "-").replace(/\s+/g, " ").trim();
const text = (p, sel) => p.$$eval(sel, a => a.map(x => x.textContent)).then(a => a.map(norm));
async function newPlayer() {
  const p = await page(EV.player, BASE, "player", "play.html#scorecard"), o = { cats: {} }; if (!await ready(p, ".stats b")) throw new Error("scorecard did not open: " + (await text(p, "main")).join(" ").slice(0, 200));
  o.card = await p.evaluate(() => ({ stats: [...document.querySelectorAll(".stats b")].map(x => x.textContent), label: document.querySelector(".stats .hl span").textContent, hcp: document.querySelector(".hcp .num").textContent, holes: [...document.querySelectorAll(".hr")].map(r => [r.querySelector("input").value, r.querySelector("sup").textContent.length, r.querySelector(".rs small")?.textContent || ""]), subs: [...document.querySelectorAll(".sub")].map(s => [s.querySelector("b").textContent, s.querySelector(".pts").textContent]) }));
  const done = await p.$eval("#done", e => !e.hidden).catch(() => false); if (done) { await p.click("#done"); o.finished = await ready(p, ".sum") ? norm(await p.$eval(".sum", e => e.textContent)) : "(did not open)"; o.ring = await p.$eval(".ring", e => e.textContent).catch(() => ""); }
  await p.evaluate(() => { location.hash = "leaderboard"; }); await ready(p, ".lb tbody tr, #hid, h2");
  const read = () => p.evaluate(() => ({ heads: [...document.querySelectorAll(".lb thead th:not(.web)")].slice(2).map(x => x.textContent), hero: [...document.querySelectorAll(".hero b")].map(x => x.textContent), pos: document.querySelector(".hero > div")?.textContent, rows: [...document.querySelectorAll(".lb tbody tr")].map(r => ({ pos: r.cells[0].textContent, name: r.querySelector("strong").textContent.replace(" (you)", ""), prize: r.querySelector("mark")?.textContent || "", thru: r.cells[2].textContent, cells: [...r.cells].slice(3).map(x => x.textContent), cut: r.classList.contains("q") })) }));
  if (o.day = await p.$("#dys [data-day=all]")) { o.dayRows = await read(); await o.day.click(); o.day = true; }
  o.cats.all = await read(); for (const id of await p.$$eval("#cats [data-cat]", a => a.map(x => x.dataset.cat))) if (id !== "all") { await p.click(`#cats [data-cat="${id}"]`); o.cats[id] = await read(); }
  o.note = (await text(p, "#hid"))[0]; if (SHOT && process.env.SHOTNAME) await p.screenshot({ path: `${SHOT}/${process.env.SHOTNAME}.png`, fullPage: true });
  await p.close(); return o;
}
async function tv() {
  const p = await page(EV.player, BASE, "player", `tv.html?event=${EV.id}`, [1280, 720]); await p.waitForFunction(() => !document.querySelector("#tv").hidden, { timeout: 40000 }).catch(() => { });
  const seen = new Map(); let pages = 1; const t = Date.now(); let o = {};
  do { const x = await p.evaluate(() => ({ pg: (document.querySelector(".foot")?.innerText.match(/Page (\d+) of (\d+)/) || [0, 1, 1]).slice(1).map(Number), lead: document.querySelector(".lead")?.innerText || "", big: document.querySelector(".big1")?.textContent || "", heads: [...document.querySelectorAll("#list thead th")].slice(2).map(h => h.textContent), over: [...document.querySelectorAll("#list tr, .l > *")].some(e => { const r = e.getBoundingClientRect(); return r.bottom > innerHeight + 1 || r.right > innerWidth + 1; }), rows: [...document.querySelectorAll("#list tbody tr")].map(r => ({ pos: r.cells[0].textContent, name: r.querySelector("strong").textContent, prize: r.querySelector("mark")?.textContent || "", cells: [...r.cells].slice(2).map(c => c.textContent) })) }));
    pages = x.pg[1]; seen.set(x.pg[0], x.rows); o = { lead: norm(x.lead.replace(/\n/g, " ")), big: x.big, heads: x.heads, over: o.over || x.over }; if (seen.size < pages) await sleep(90); } while (seen.size < pages && Date.now() - t < 40000);
  o.pages = pages; o.rows = [...seen].sort((a, b) => a[0] - b[0]).flatMap(x => x[1]); await p.close(); return o;
}
const parseCsv = t => { const out = [[]]; let c = "", Q = false; t = t.replace(/^\ufeff/, ""); for (let i = 0; i < t.length; i++) { const x = t[i]; if (Q) { if (x === '"') { if (t[i + 1] === '"') { c += x; i++; } else Q = false; } else c += x; } else if (x === '"') Q = true; else if (x === ",") { out.at(-1).push(c); c = ""; } else if (x === "\n") { out.at(-1).push(c.replace(/\r$/, "")); c = ""; out.push([]); } else c += x; } out.at(-1).push(c); const [h, ...r] = out; return r.filter(x => x.length > 1).map(x => Object.fromEntries(h.map((k, i) => [k, x[i]]))); };
async function admin(isOld, names, cats = true) {
  const p = await page(isOld ? EV.oldadmin : EV.admin, isOld ? OLDBASE : BASE, "admin", "app.html#scores"), o = { cats: {}, cards: {} };
  await ready(p, "#sPk select[data-k=t], #v-scores .hr"); if (!isOld) await p.select("#adEvent", String(EV.id)); else await p.select("#sPk select[data-k=t]", String(EV.id));
  if (!isOld && await p.evaluate(() => location.hash) !== "#scores") { await p.evaluate(() => { location.hash = "scores"; }); }
  await p.waitForFunction(n => document.querySelector("#v-scores .mcard .tag")?.textContent.includes(n), { timeout: 40000 }, EV.name); await p.waitForNetworkIdle({ idleTime: 250, timeout: 40000 }).catch(() => { });
  // the new admin writes a plus player as +2 (stored as -2); the comparison by hand uses the stored number
  const minus = s => isOld ? s : s.replace(/^(~?)\+(\d)/, "$1-$2"), read = async () => { const r = await read1(), i = r.heads.map(h => h.trim()).indexOf("Handicap") - 3; if (i >= 0) r.rows.forEach(x => { if (x.v[i]) x.v[i] = minus(x.v[i]); }); return r; };
  const read1 = () => p.evaluate(() => ({ heads: [...document.querySelectorAll("#v-scores .tablewrap:not(.idlebox *) thead th")].map(x => x.textContent), rows: [...document.querySelectorAll("#v-scores .tablewrap:not(.idlebox *) tbody tr")].map(r => ({ pos: r.cells[0].textContent, name: r.querySelector("b").textContent, prize: [...r.querySelectorAll(".prz")].map(x => x.textContent).join(), v: [...r.cells].slice(3).map(x => x.textContent.trim()) })), idle: [...document.querySelectorAll(".idletbl tbody b")].map(x => x.textContent) }));
  // the page draws itself again once when the card checks arrive, so a click that lands on the old button is done again
  const click = async (sel, n = 5) => { try { await p.evaluate(s => document.querySelector(s).scrollIntoView({ block: "center" }), sel); await p.click(sel); } catch (e) { if (!n || !/detached|not clickable|No element|null/.test(e.message)) throw e; await sleep(200); await click(sel, n - 1); } };
  o.cats.all = await read(); if (cats) for (const id of await p.$$eval("#sCats [data-k]", a => a.map(x => x.dataset.k))) if (id !== "all") { await click(`#sCats [data-k="${id}"]`); o.cats[id] = await read(); }
  if (cats && await p.$("#sCats [data-k=all]")) await click("#sCats [data-k=all]");
  for (const [name, id] of names) { const s = `#v-scores tr[data-pid="${id}"]`; if (!await p.$(s)) continue; await click(s + " td:nth-child(2)"); await ready(p, "#cardModal .cm-stats"); await p.waitForFunction(n => document.querySelector("#cardModal h2")?.textContent.includes(n), { timeout: 9000 }, name);
    o.cards[name] = await p.evaluate(() => ({ stats: [...document.querySelectorAll("#cardModal .cm-stats b")].map(x => x.textContent), labels: [...document.querySelectorAll("#cardModal .cm-stats span")].map(x => x.textContent), dots: [...document.querySelectorAll("#cardModal tr.si:nth-child(2) td:not(.tot)")].reduce((n, x) => n + (x.querySelector("sup")?.textContent.length || 0), 0), cut: !!document.querySelector("#cardModal .cm-head .pill.q"), pts: [...document.querySelectorAll("#cardModal tr.si")].filter(r => ["Pts", "+/−"].includes(r.cells[0].textContent)).reduce((n, r) => n + +r.lastElementChild.textContent, 0) })); { const c = o.cards[name], i = c.labels.findIndex(x => /^Handicap/.test(x.trim())); if (i >= 0) c.stats[i] = minus(c.stats[i]); }
    await p.click("#cardModal .cm-close"); }
  await click("#sCsv"); await p.waitForFunction(() => window.__blob, { timeout: 20000 }).catch(() => { }); o.csv = parseCsv(await p.evaluate(() => window.__blob || ""));
  await p.evaluate(() => { location.hash = "participants"; }); if (isOld) { await ready(p, "#pPk select[data-k=t]"); await p.select("#pPk select[data-k=t]", String(EV.id)); }
  await ready(p, "#pBody tr[data-pid]"); o.players = Object.fromEntries(await p.$$eval("#pBody tr[data-pid]", a => a.map(r => [r.querySelector("b").textContent, r.lastElementChild.textContent.trim()]))); o.playersHead = await p.$eval("#pHead th:last-child", e => e.textContent);
  await p.close(); return o;
}
async function oldPlayer() {
  const p = await page(EV.oldplayer, OLDBASE, "player", "play.html#scorecard"), o = { cats: {} }; if (!await ready(p, "#stats b")) throw new Error("the old scorecard did not open");
  o.card = await p.evaluate(() => ({ stats: [...document.querySelectorAll("#stats b")].map(x => x.textContent), hcp: document.querySelector("#v-scorecard .hcp .v").textContent, holes: [...document.querySelectorAll("#v-scorecard tr[data-h]")].map(r => [r.querySelector("input").value, r.querySelector(".rec")?.textContent.length || 0, r.querySelector(".pp")?.textContent || ""]) }));
  await p.evaluate(() => { location.hash = "leaderboard"; }); await ready(p, ".lb tbody tr");
  const read = () => p.evaluate(() => ({ heads: [...document.querySelectorAll(".lb thead th")].slice(2).map(x => x.textContent), rows: [...document.querySelectorAll(".lb tbody tr")].map(r => ({ pos: r.cells[0].textContent, name: r.querySelector(".nm").textContent, prize: r.querySelector(".prz")?.textContent || "", cells: [...r.cells].slice(2).map(x => x.textContent), cut: r.classList.contains("q") })) }));
  const d = await p.$(".daytabs [data-day=all]"); if (d) { o.dayRows = await read(); await d.click(); }
  o.cats.all = await read(); for (const id of await p.$$eval(".cattabs [data-cat]", a => a.map(x => x.dataset.cat))) if (id !== "all") { await p.click(`.cattabs [data-cat="${id}"]`); o.cats[id] = await read(); }
  await p.close(); return o;
}
/* ---------- what the hand calculation says each screen must show ---------- */
const tag = (r, k, ev) => { if (!r.prize) return ""; const w = ev.status === "completed" ? "winner" : "leader", n = r.prize === "Overall" ? (H.byGross(ev.fmt) ? "Gross" : "Overall") : r.prize; return k && r.prize === k.name ? w[0].toUpperCase() + w.slice(1) : `${n} ${w}`; };
const posOf = r => r.pos ? String(r.pos) : "\u2013", single = F => !F.team_format || F.team_format === "none";
const strokesBoard = (F, k) => ["stroke", "eclectic", "erado"].includes(F.scoring) || !!k?.rank || (!k && H.byGross(F));
const hcpText = (F, r) => F.handicap === "none" ? "0" : r.k ? (r.final ? "" : "~") + r.hcp : F.handicap === "admin" && r.p ? H.bandHcp(EVNOW, r.p) ?? "\u2013" : "\u2013"; let EVNOW;
const counted = r => r.R.reduce((n, x) => n + (x.counted ?? 0), 0), net = (F, r) => (F.max_score !== "none" && r.R[0].counted != null ? counted(r) : r.gross) - (F.handicap === "none" ? 0 : r.hcp);
// eclectic, Erado and own-ball teams may show either Gross, HCP, Net (today) or HCP, Gross and the number they are ranked on
const either = (F, k) => !k?.rank && !(H.byGross(F) && !k) && (F.scoring !== "stroke" || !single(F) && !H.ONEBALL.includes(F.team_format));
const wantRow = (ev, k, r, heads) => { const F = ev.fmt, s = strokesBoard(F, k) && !(heads?.[0] === "HCP" && either(F, k)), g = r.k ? String(r.gross) : "\u2013"; return [posOf(r), r.name, tag(r, k, ev), ...(s ? [g, hcpText(F, r), r.k && r.done ? net(F, r) : "\u2013"] : [hcpText(F, r), g, H.show(F, r)])].map(norm).join(" | "); };
const gotRow = r => [r.pos, r.name, r.prize, ...r.cells].map(norm).join(" | ");
// "same as the old app" also passes where the new screen follows the hand calculation and the old app did not
const sameOld = (name, got, was, want) => compare(name, got, JSON.stringify(got) === JSON.stringify(want) ? got : was, "Old app");
const compare = (name, got, want, who = "By hand") => { const i = Array.from({ length: Math.max(got.length, want.length) }, (_, i) => i).filter(i => got[i] !== want[i]); return check(name, !i.length, `${i.length} of ${want.length} rows differ. Shown: ${i.slice(0, 2).map(x => got[x]).join(" // ")}  ${who}: ${i.slice(0, 2).map(x => want[x]).join(" // ")}`); };
/** a reader must be able to see the order: one of the columns has to follow the positions */
function readable(rows) { const R = rows.filter(r => /\d/.test(r.pos) && r.done), num = s => /^(-|~|\+)?\d/.test(norm(s)) ? parseFloat(norm(s).replace("~", "")) * (/down/.test(s) ? -1 : 1) : /^(Even|AS)$/.test(s) ? 0 : NaN; if (R.length < 3) return true;
  return [0, 1, 2].some(c => [1, -1].some(d => R.every((r, i) => !i || d * (num(r.cells[c]) - num(R[i - 1].cells[c])) >= 0) && num(R[0].cells[c]) !== num(R.at(-1).cells[c]))); }

async function one(o) {
  if (ONLY && !o.name.includes(ONLY)) return; const ev = setup(o), F = ev.fmt, L = o.name; EVNOW = ev; problems = [];
  const me = ev.players.find(p => p.name === "Test Player One"), teamed = !single(F), names = teamed ? [] : ["One", "Four", "Ten", "Eight"].map(n => ev.players.find(p => p.name === "Test Player " + n)).filter(Boolean).map(p => [p.name, p.id]);
  let N, T, A, O, OA; try { [N, T, A, O, OA] = await Promise.all([newPlayer(), tv(), admin(false, names), old ? oldPlayer() : null, old ? admin(true, names) : null]); } catch (e) { return check(`${L}: every screen opens`, false, e.message); }
  const own = { ...ev, fmt: F }, all = H.rank(own), hidden = o.hidden;
  // scorecard
  const cards = teamed && H.ONEBALL.includes(F.team_format), row = cards ? all.find(r => r.mem.some(m => m.id === me.id)) : { ...H.play(own, me) }, rd = row.R[Math.max(0, row.R.findIndex(x => x.k < ev.holes.length))], ri = row.R.every(x => x.k === ev.holes.length) ? row.R.at(-1) : rd, tp = v => v === 0 ? "Even" : v > 0 ? `+${v}` : `${v}`;
  const head = F.scoring === "skins" ? String((teamed ? all.find(r => r.mem.some(m => m.id === me.id)) : all.find(r => r.id === me.id)).v) : norm(H.show(F, row));
  const wantStats = [`${ri.k}/${ev.holes.length}`, String(ri.gross), tp(ri.toPar), head], c = N.card;
  check(`${L}: scorecard totals`, JSON.stringify(c.stats.map(norm)) === JSON.stringify(wantStats), `shown ${c.stats.map(norm).join(", ")} (${c.label}), by hand ${wantStats.join(", ")}`);
  if (O && F.scoring !== "skins") check(`${L}: scorecard totals same as the old app`, JSON.stringify(c.stats.map(norm)) === JSON.stringify(O.card.stats.map(norm)), `new ${c.stats.map(norm)}, old ${O.card.stats.map(norm)}`);
  check(`${L}: scorecard handicap`, norm(c.hcp).replace("?", "") === (F.handicap === "none" ? "0" : (ri.final ? "" : "~") + ri.hcp), `shown ${c.hcp}, by hand ${ri.hcp}`);
  const holeWant = ri.hs.map(x => [String(x.g ?? ""), Math.max(0, Math.min(3, x.rec)), F.scoring === "stroke" ? "" : x.v]), holeGot = c.holes.map((x, i) => [x[0], x[1], x[2] === "" ? "" : parseFloat(norm(x[2]).replace(/^[A-Za-z ]+/, ""))]);
  check(`${L}: strokes, handicap dots and points of each hole`, JSON.stringify(holeGot) === JSON.stringify(holeWant), `hole ${holeWant.findIndex((x, i) => JSON.stringify(x) !== JSON.stringify(holeGot[i])) + 1}: shown ${JSON.stringify(holeGot.find((x, i) => JSON.stringify(x) !== JSON.stringify(holeWant[i])))}, by hand ${JSON.stringify(holeWant.find((x, i) => JSON.stringify(x) !== JSON.stringify(holeGot[i])))}`);
  const part = (a, b) => { const xs = ri.hs.filter(x => x.h.hole >= a && x.h.hole <= b); return [String(xs.reduce((n, x) => n + (x.g || 0), 0)), F.scoring === "stroke" ? "" : xs.reduce((n, x) => n + (x.v || 0), 0)]; }, subWant = ev.holes.length > 9 ? [part(1, 9), part(10, ev.holes.length)] : [part(1, ev.holes.length)], subGot = c.subs.map(x => [x[0], x[1] === "" ? "" : parseFloat(norm(x[1]).replace(/^[A-Za-z ]+/, ""))]);
  check(`${L}: totals under each nine`, JSON.stringify(subGot) === JSON.stringify(subWant), `shown ${JSON.stringify(c.subs)}, by hand ${JSON.stringify(subWant)}`);
  if (N.finished) { const v = norm(H.show(F, { k: 1, v: F.scoring === "stroke" ? 0 : ri.v })), n2 = (F.max_score === "none" ? ri.gross : ri.counted) - ri.hcp, w = [`To par ${tp(ri.toPar)}`, ...(F.handicap === "none" ? [] : [`handicap ${ri.hcp}`]), ...(F.scoring === "stroke" ? F.handicap === "none" ? [] : [`net ${n2}`] : [])];
    const tail = F.scoring === "stroke" ? "" : F.scoring === "skins" ? `${head} skin${head === "1" ? "" : "s"}` : v.replace(" pts", " points"); check(`${L}: finished round`, w.every(x => N.finished.includes(x)) && N.finished.endsWith(tail) && N.ring.includes(String(ri.gross)), `shown "${N.finished}", by hand "${[...w, tail].join(", ")}"`); }
  // leaderboard, each category the player is in
  const mine = [null, ...(F.categories || []).filter(k => H.competes(ev, k, me))], B = new Map([null, ...(F.categories || [])].map(k => [k ? k.id : "all", H.board(ev, k)])), done = new Map();
  check(`${L}: the player sees exactly the categories they play in`, JSON.stringify(Object.keys(N.cats)) === JSON.stringify(mine.map(k => k ? k.id : "all")), `${Object.keys(N.cats)} / ${mine.map(k => k ? k.id : "all")}`);
  for (const k of mine) { const id = k ? k.id : "all", w = B.get(id), g = N.cats[id]; if (!g) continue; const n = k ? k.name : "Overall";
    compare(`${L}: leaderboard, ${n}`, g.rows.map(gotRow), w.map(r => wantRow(ev, k, r, g.heads)));
    const D = new Map(w.map(r => [r.name, r.done])); check(`${L}: leaderboard, ${n}, the order can be seen in the numbers`, readable(g.rows.map(r => ({ ...r, done: D.get(r.name) }))), `no column (${g.heads.join(", ")}) follows the positions: ${g.rows.filter(r => D.get(r.name)).slice(0, 5).map(gotRow).join(" // ")}`);
    if (F.qualifiers && !k) { const cut = w.filter(r => r.done).slice(0, F.qualifiers).map(r => r.name).join(); check(`${L}: the cut on the leaderboard`, g.rows.filter(r => r.cut).map(r => r.name).join() === cut, `${g.rows.filter(r => r.cut).map(r => r.name)} / ${cut}`); }
    if (O?.cats[id]) sameOld(`${L}: leaderboard, ${n}, same as the old app`, g.rows.map(gotRow), O.cats[id].rows.map(gotRow), w.map(r => wantRow(ev, k, r, g.heads))); }
  if (N.dayRows) compare(`${L}: leaderboard of the player's own day`, N.dayRows.rows.map(gotRow), H.board(ev, null, me.day).map(r => wantRow(ev, null, r, N.dayRows.heads)));
  // TV
  compare(`${L}: clubhouse TV, all ${T.pages} pages`, T.rows.map(gotRow), B.get("all").slice(0, B.get("all").length > 60 ? 50 : 1e4).map(r => wantRow(ev, null, r, T.heads))); check(`${L}: everything fits on the TV`, !T.over);
  const first = B.get("all").filter(r => r.pos === 1), BF = H.boardFmt(F, null), s = strokesBoard(F, null), worth = !s ? H.show(F, first[0]) : F.scoring === "stroke" || BF !== F ? teamed ? H.show(F, first[0]) : BF.basis === "gross" || F.handicap === "none" ? `Gross ${first[0].gross}` : first[0].done ? `Net ${net(F, first[0])}` : `Net to par ${first[0].v > 0 ? "+" : ""}${first[0].v}` : H.show(F, first[0]);
  check(`${L}: the TV names the leader and the number`, first.slice(0, 3).every(r => T.lead.includes(r.name)) && T.lead.includes(norm(worth)), `shown "${T.lead}", by hand ${first.map(r => r.name)} ${worth}`);
  // admin
  for (const k of teamed ? [null] : [null, ...(F.categories || [])]) { const id = k ? k.id : "all", w = B.get(id).filter(r => r.k), g = A.cats[id], n = k ? k.name : "Overall", BK = H.boardFmt(F, k), cut = w.filter(r => r.done).slice(0, F.qualifiers).map(r => r.name);
    const want = w.map(r => [posOf(r), r.name, tag(r, k, ev), r.done ? "F" : `${r.k}/${r.total}`, ...(ev.rounds > 1 ? r.R.map(x => x.k ? x.gross || 0 : "\u2013") : []), r.gross, F.handicap === "none" ? 0 : (r.final ? "" : "~") + r.hcp, ...(F.scoring === "stroke" && F.basis === "net" && F.handicap !== "none" ? [r.done && !(teamed && !cards) ? net(F, r) : "\u2013"] : []), H.show(BK, r), ...(F.qualifiers ? [cut.includes(r.name) ? "Made cut" : ""] : [])].map(norm).join(" | "));
    const cols = g.heads.indexOf("Paper card") - 3, got = g.rows.map(r => [r.pos, r.name, r.prize, ...r.v.slice(0, cols)].map(norm).join(" | "));
    const fix = a => teamed && ev.rounds > 1 ? a.map(x => x.split(" | ").filter((_, i) => i < 4 || i >= 4 + ev.rounds).join(" | ")) : a; compare(`${L}: admin Scores, ${n}`, fix(got), fix(want)); done.set(id, got);
    if (OA?.cats[id]) sameOld(`${L}: admin Scores, ${n}, same as the old admin`, fix(got), fix(OA.cats[id].rows.map(r => [r.pos, r.name, r.prize, ...r.v.slice(0, cols)].map(norm).join(" | "))), fix(want)); }
  const val = new Map(all.map(r => [r.name, r])), ov = new Map(B.get("all").map(r => [r.name, r]));
  if (!teamed) { const bad = ev.players.filter(p => ov.get(p.name).k && norm(A.players[p.name]) !== norm(H.show(F, val.get(p.name)))); check(`${L}: admin Players, column ${A.playersHead}`, !bad.length, `${bad.length} differ: ${bad.slice(0, 2).map(p => `${p.name} shows ${A.players[p.name]}, by hand ${H.show(F, val.get(p.name))}`)}`);
    for (const [n, x] of Object.entries(A.cards)) { const r = val.get(n), b = ov.get(n), w = [posOf(b), String(r.gross), F.handicap === "none" ? "0" : String(r.hcp), norm(H.show(F, r))], sumv = r.R.reduce((n, x) => n + x.hs.reduce((m, y) => m + (y.v || 0), 0), 0), rec = r.R.reduce((n, x) => n + x.hs.reduce((m, y) => m + Math.max(0, Math.min(3, y.rec)), 0), 0);
      check(`${L}: opened card of ${n}`, JSON.stringify(x.stats.map(norm)) === JSON.stringify(w), `shown ${x.stats.map(norm)} (${x.labels.at(-1)}), by hand ${w}`);
      check(`${L}: handicap dots on the opened card of ${n}`, x.dots === rec, `shown ${x.dots}, by hand ${rec}`); if (["stableford", "modified", "parbogey"].includes(F.scoring)) check(`${L}: points on the opened card of ${n}`, x.pts === sumv, `${x.pts} / ${sumv}`); if (F.qualifiers) check(`${L}: the cut on the opened card of ${n}`, x.cut === B.get("all").filter(r => r.done).slice(0, F.qualifiers).some(r => r.name === n), `shown ${x.cut}`); }
  }
  { const w = B.get("all"), bad = []; if (A.csv.length !== w.length) bad.push(`${A.csv.length} rows, by hand ${w.length}`);
    w.forEach((r, i) => { const x = A.csv[i] || {}, v = val.get(r.name), e = { Position: r.pos ? posOf(r) : "", Player: r.name, "Handicap used": r.k ? (F.handicap === "none" ? 0 : r.hcp) : "", "Holes played": `${r.k}/${r.total}`, Gross: r.k ? r.gross : "", ...(teamed ? {} : { "To par": r.k ? r.R.reduce((n, y) => n + y.toPar, 0) : "" }), Net: F.scoring === "stroke" && r.done && !(teamed && !cards) ? F.basis === "net" ? net(F, r) : counted(r) : "", Score: r.k ? H.show(F, v) : "", Qualified: r.done && w.filter(y => y.done).indexOf(r) < F.qualifiers ? "Yes" : "" };
      if (!teamed) r.R.forEach((y, j) => y.hs.forEach(z => { e[`R${j + 1} H${z.h.hole}`] = z.g ?? ""; }));
      for (const [k, y] of Object.entries(e)) if (norm(x[k]) !== norm(y)) bad.push(`${r.name} ${k}: file ${x[k]}, by hand ${y}`); });
    check(`${L}: CSV file`, !bad.length, `${bad.length} cells differ: ${bad.slice(0, 3).join("; ")}`);
    if (OA && bad.length && !(F.prize_rules && F.scoring !== "stroke")) { const d = []; A.csv.forEach((x, i) => Object.keys(x).forEach(k => x[k] !== OA.csv[i]?.[k] && d.push(`${x.Player} ${k}: new ${x[k]}, old ${OA.csv[i]?.[k]}`))); check(`${L}: CSV file same as the old admin`, !d.length && OA.csv.length === A.csv.length, `${d.length}: ${d.slice(0, 3).join("; ")}`); } }
  { const p = ev.players.find(p => p.name === (cards ? "Test Player One" : "Test Player Two")), c = new Map(ev.cards.get(p.id)); c.set("1-4", c.get("1-4") + 1); const w = H.board({ ...ev, cards: new Map(ev.cards).set(p.id, c) }).map(r => wantRow(ev, null, r, N.cats.all.heads)), g = N.cats.all.rows.map(gotRow);
    check(`${L}: proof, one wrong stroke on one card would be noticed`, w.some((x, i) => x !== g[i])); }
  check(`${L}: no page errors, no other hosts`, !problems.length, problems.slice(0, 3).join(" // "));
  return { ev, N, T, A, O, OA, B };
}

/* ---------- sections ---------- */
const f = (scoring, basis, prize, more = {}) => ({ scoring, basis, prize_rules: prize, ...more }), grid = list => list.flatMap(s => ["net", "gross"].flatMap(b => [false, true].map(p => ({ name: `${s} ${b}, prize rules ${p ? "on" : "off"}`, fmt: f(s, b, p) }))));
const calc = ps => ps.map((p, i) => ({ ...p, calc: ![1, 5].includes(i), set: ![1, 5].includes(i) ? null : p.set })), nine = { n: 9 }, HID = [2, 4, 7, 9, 12, 16];
const LIST = {
  ind1: grid(["stroke", "stableford", "modified"]), ind2: grid(["parbogey", "quota", "skins"]), ind3: grid(["eclectic", "erado"]).map(x => ({ ...x, rounds: x.name.startsWith("eclectic") ? 2 : 1 })),
  hcp: [...["s36", "stableford36", "peoria", "callaway"].map(m => ({ name: `calculated handicaps, ${m}`, players: calc, fmt: f("stroke", "net", m === "s36", { hcp_round: m, peoria_holes: HID, callaway_as_app: true }), ...(m === "callaway" ? { cards: (c, ps) => { for (const i of [9, 15]) c.set(ps[i].id, new Map(PAR.map((p, h) => [`1-${h + 1}`, p + (h % 3)]))); } } : {}) })), { name: "older event, handicap round result", players: ps => ps.map((p, i) => i % 2 ? p : { ...p, calc: true, set: null, s36: 10 + i }), fmt: f("stableford", "net", false, { hcp_from_game: false }) }, { name: "calculated handicaps, two rounds, Stableford", players: calc, rounds: 2, fmt: f("stableford", "net", false) }, { name: "Super 36 from the game card", fmt: f("stroke", "net", false, { handicap: "system36" }) }, { name: "Peoria source", fmt: f("stroke", "net", false, { handicap: "peoria", peoria_holes: HID }) }, { name: "no handicap", fmt: f("stroke", "net", true, { handicap: "none" }) }],
  special: [{ name: "allowance 95%, max 24", fmt: f("stroke", "net", false, { allowance: 95, hcp_max: 24 }) }, { name: "net double bogey cap", fmt: f("stroke", "net", false, { max_score: "ndb" }) }, { name: "par + 2 cap, gross", fmt: f("stroke", "gross", false, { max_score: "parplus", max_n: 2 }) }, { name: "nine holes, stroke", ...nine, fmt: f("stroke", "net", false) }, { name: "nine holes, quota with prize rules", ...nine, fmt: f("quota", "net", true) },
    { name: "two rounds, stroke, lower handicap wins", rounds: 2, fmt: f("stroke", "net", true, { tiebreak: "lowhcp" }) }, { name: "Stableford, ties shared, top 4 cut", fmt: f("stableford", "net", false, { tiebreak: "share", qualifiers: 4 }) }, { name: "two days, skins", days: 2, fmt: f("skins", "net", false) }],
  team1: ["bestball", "shamble", "chachacha", "worstball", "sum", "average", "onegrossonenet", "twogrossonenet"].map(t => ({ name: `team ${t}`, fmt: f(t === "shamble" ? "stableford" : "stroke", "net", false, { team_format: t, categories: [] }) })),
  team2: ["twonetonegross", "lone", "liv", ...H.ONEBALL].map(t => ({ name: `team ${t}`, rounds: t === "liv" ? 2 : 1, fmt: f(t === "chapman" ? "stableford" : "stroke", "net", t === "scramble", { team_format: t, categories: [] }) })).concat({ name: "team skins, best ball", fmt: f("skins", "net", false, { team_format: "bestball", categories: [] }) }),
};
async function states() {
  { const o = { name: "hidden leaderboard, skins", hidden: true, fmt: f("skins", "net", false, { lb_visibility: "hidden" }) }, ev = setup(o); EVNOW = ev; const N = await newPlayer(), T = await tv(), v = H.rank(ev).find(r => r.name === "Test Player One");
    check("hidden leaderboard: only my own row is shown", N.cats.all.rows.length === 1 && N.cats.all.rows[0].name === "Test Player One", JSON.stringify(N.cats.all.rows)); check("hidden leaderboard: the TV shows no names", !T.rows.length && /hidden/.test(T.big), T.big);
    check("hidden leaderboard, skins: my number of skins is right or not shown", [String(v.v), "\u2013"].includes(N.card.stats[3]), `scorecard shows ${N.card.stats[3]} skins, by hand ${v.v}`);
    const real = posOf(H.board(ev).find(r => r.name === "Test Player One")); check("hidden leaderboard: no false position", !/\d/.test(N.cats.all.rows[0].pos) || N.cats.all.rows[0].pos === real, `the page says "${N.cats.all.pos}" and "#${N.cats.all.rows[0].pos}", the real position is ${real} of 18`); }
  { const ev = setup({ name: "finished event with an unfinished card", status: "completed", seed: 6, cards: (c, ps) => c.set(ps[9].id, new Map([["1-1", 3], ["1-2", 3], ["1-3", 2], ["1-4", 4], ["1-5", 3], ["1-6", 3]])), fmt: f("stroke", "net", true) }); EVNOW = ev; const T = await tv(), N = await newPlayer(), A = await admin(false, []);
    const bad = r => r.name === "Test Player Ten" && (r.prize || r.pos === "1"); check("finished event: a card with 6 of 18 holes is not the winner (TV)", !/Ten/.test(T.lead), T.lead); check("finished event: a card with 6 of 18 holes is not the winner (leaderboard)", !N.cats.all.rows.some(bad), gotRow(N.cats.all.rows[0])); check("finished event: a card with 6 of 18 holes is not the winner (admin)", !A.cats.all.rows.some(bad), JSON.stringify(A.cats.all.rows[0])); }
  { const ev = setup({ name: "tie for first with shared ties and prize rules", status: "completed", seed: 5, cards: (c, ps) => { for (const i of [0, 4]) c.set(ps[i].id, new Map(PAR.map((p, h) => [`1-${h + 1}`, p - (h < 6 ? 1 : 0)]))); }, fmt: f("stroke", "net", true, { tiebreak: "share" }) }); EVNOW = ev; const N = await newPlayer(), t = N.cats.all.rows.filter(r => r.pos === "1");
    check("shared first place: both tied players have the same prize", t.length === 2 && !!t[0].prize && t[0].prize === t[1].prize, t.map(gotRow).join(" // "));
    check("shared first place: the next player is 3rd", N.cats.all.rows.slice(0, 3).map(r => r.pos).join() === "1,1,3", N.cats.all.rows.slice(0, 3).map(gotRow).join(" // ")); check("a new event shares ties unless the admin chooses otherwise", (await import("../../scoring.js")).normaliseFormat({}).tiebreak === "share"); }
  { const ev = setup({ name: "handicap only from the index", players: ps => ps.map(p => p.name === "Test Player One" ? { ...p, set: null, index: 14.6 } : p), fmt: f("stroke", "net", false) }); sql(`update public.participants set handicap_index=14.6 where id=${ev.players[0].id}`); EVNOW = ev; const N = await newPlayer(), row = N.cats.all.rows.find(r => r.name === "Test Player One");
    check("no playing handicap, index 14.6: the scorecard and the leaderboard show the same handicap", norm(N.card.hcp) === row.cells[1], `scorecard ${N.card.hcp}, leaderboard ${row.cells[1]}, dots on the card ${N.card.holes.reduce((n, x) => n + x[1], 0)}`);
    sql(`update public.participants set handicap_index=${q(EV.players[0].index)} where id=${EV.players[0].id}`); }
  for (const [t, why, edit] of [["foursomes", "calculated handicaps", p => ({ ...p, calc: true, set: null })], ["foursomes", "a player who has only an index", (p, i) => i === 1 ? { ...p, set: null, index: 20 } : p]]) {
    const ev = setup({ name: "one ball " + why, players: ps => ps.map(edit), fmt: f("stroke", "net", false, { team_format: t, team_size: 2, categories: [] }) }); if (why.includes("index")) sql(`update public.participants set handicap_index=20 where id=${ev.players[1].id}`); EVNOW = ev; const N = await newPlayer(), row = N.cats.all.rows.find(r => r.name === "Team A");
    check(`one team card, ${why}: the scorecard and the leaderboard show the same team handicap`, norm(N.card.hcp) === row.cells[1], `scorecard ${N.card.hcp} and ${N.card.stats[3]}, leaderboard ${gotRow(row)}`); }
  { // the admin changes 18 holes to 9 with the buttons; the 18-hole indexes stay
    cardKey = ""; setup({ name: "x", fmt: f("stroke", "net", false) }); const p = await page(EV.admin, BASE, "admin", "app.html#setup"); await ready(p, "#suHoles"); await p.select("#adEvent", String(EV.id)); await p.waitForFunction(n => document.querySelector("#adCrumb")?.textContent === n && document.querySelector("#suEvent"), { timeout: 40000 }, EV.name);
    await p.click('#suHoles [data-n="9"]'); await p.click("#suFmtSave"); await p.waitForFunction(() => /Saved/.test(document.querySelector("#suFmtMsg").textContent), { timeout: 20000 }).catch(() => { }); const [n, idx] = sql(`select holes_count,(select max(stroke_index) from public.holes h where h.city_id=c.id and hole<=9) from public.cities c where id=${EV.id}`).split("|"); const said = await p.$eval("#suFmtMsg", e => e.textContent); await p.close();
    const ev = { ...EV, holes: [] }; const N = await newPlayer(), r = N.cats.all.rows.find(r => r.name === "Test Player One"), given = N.card.holes.reduce((n, x) => n + x[1], 0);
    check("18 holes changed to 9 in the admin: the admin is told that the stroke indexes no longer fit", +idx <= 9 || !/^Saved/.test(said), `holes_count ${n}, highest index on the nine ${idx}, message "${said}"`); check("18 holes changed to 9 in the admin: strokes given add up to the handicap", String(given) === r.cells[1], `handicap ${r.cells[1]}, strokes given on the holes ${given}`); }
}
async function fieldOf144() {
  const r = rng(144), names = Array.from({ length: 126 }, (_, i) => `Test Field ${String(i + 19).padStart(3, "0")}`);
  sql(`insert into public.participants(city_id,full_name,login_id,playing_handicap,handicap_index,hcp_mode,gender,age,home_club) values ${names.map((n, i) => `(${EV.id},${q(n)},'test-${TAG}-f${i + 19}',${r.int(0, 36)},${r.int(0, 360) / 10},'set',${q(r.pick(["M", "M", "M", "F"]))},${r.int(18, 80)},'Test Club')`).join(",")}`);
  const more = sql(`select id,full_name,playing_handicap,handicap_index,gender,age from public.participants where city_id=${EV.id} and full_name like 'Test Field%' order by id`).split("\n").map(x => { const [id, name, set, index, gender, age] = x.split("|"); return { id: +id, name, set: +set, index: +index, gender, age: +age, calc: false, team: null, day: 1 }; }); EV.players = [...EV.players, ...more];
  for (const [name, fmt] of [["144 players, stroke net", f("stroke", "net", false, { qualifiers: 40, tiebreak: "share" })], ["144 players, prize rules", f("stroke", "net", true)], ["144 players, Stableford", f("stableford", "net", false, { tiebreak: "share" })]]) {
    const x = await one({ name, seed: 144, fmt }); if (!x || !x.B) continue; const b = x.B.get("all"), t = b.filter(r => r.tie).length; check(`${name}: the field has ties to test (${t} tied players, largest group ${Math.max(...b.map(r => b.filter(y => y.pos === r.pos && r.tie).length))})`, fmt.tiebreak !== "share" || t > 60, t); check(`${name}: the TV turns through ${x.T.pages} pages and shows the top 50 of 144, each once`, new Set(x.T.rows.map(r => r.name)).size === 50, new Set(x.T.rows.map(r => r.name)).size); }
}
try {
  await up(); if (sec === "states") await states(); else if (sec === "field") await fieldOf144(); else for (const o of LIST[sec]) await one(o);
} catch (e) { check("the test ran to its end", false, e.stack); } finally { await browser?.close(); old?.close(); old?.closeAllConnections?.(); env.down(); check("clean-up: nothing of this test is left", sql(`select (select count(*) from public.cities where name like 'Test Open ${TAG}%')+(select count(*) from auth.users where email like '%${TAG}%')`) === "0"); }
finish();
