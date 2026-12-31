/* A whole tournament day, squeezed into about a minute. LOCAL COPY only. Makes its own fake events and removes them again.
 *   TAG=ald node tests/auto/tournament-day.mjs            -> every section, one after the other
 *   TAG=ald node tests/auto/tournament-day.mjs day        -> 144 players score 18 holes, admin and TV open, registrations in bursts
 *   ... security | devices | token | update               -> one section on its own
 * SHOT=/some/folder keeps screenshots. DAY=60 is the number of seconds the round is squeezed into. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process"; import { createServer } from "node:http"; import { createServer as createTls } from "node:https";
import { extname, join, normalize } from "node:path"; import { tmpdir } from "node:os"; import { fileURLToPath } from "node:url";
process.env.TAG ||= "ald";
const { sql, api, down, token, PW, ADMIN, uid, mail } = await import("../env.mjs");
const { createClient } = await import("../../vendor/supabase.js"), { SUPABASE_URL, SUPABASE_KEY } = await import("../../config.js");
if (!/^http:\/\/127\.0\.0\.1:/.test(SUPABASE_URL)) throw new Error("Only for the local copy");
const PPTR = [process.env.PPTR, "/tmp/test/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js", "/tmp/test/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js"].find(x => x && existsSync(x));
const puppeteer = (await import(PPTR)).default;
const TAG = process.env.TAG.replace(/[^a-z0-9]/g, ""), NAME = `Test Open ${TAG}`, REPO = fileURLToPath(new URL("../../", import.meta.url)), OLD = process.env.OLD || "/home/user/old";
const BASE = "http://127.0.0.1:8080/", SHOT = process.env.SHOT || "", DAY = +(process.env.DAY || 60);
if (SHOT) mkdirSync(SHOT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms)), rnd = (a, b) => a + Math.random() * (b - a), nm = i => `${TAG[0].toUpperCase()}${TAG.slice(1)} Player ${String(i).padStart(3, "0")}`;
let n = 0, bad = 0;
const check = (name, ok, why = "") => { n++; if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !why ? "" : `  -> ${String(typeof why === "string" ? why : JSON.stringify(why)).slice(0, 900)}`}`); return !!ok; };
const same = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
const info = t => console.log(`INFO ${t}`);

/* ---------- the event ---------- */
const PLAYERS = 144, PAR = [4,4,3,5,4,4,3,4,5,4,3,4,5,4,4,3,4,5], SI = [7,3,17,11,5,9,15,1,13,8,16,4,12,10,2,18,6,14], hcpOf = i => (i * 7) % 31;
const HASH = sql(`select extensions.crypt('${PW}',extensions.gen_salt('bf',10))`);   // same strength as the live server, worked out once
const loginSql = (email, name = "") => `insert into auth.users (instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change_token_new,email_change)
 values ('00000000-0000-0000-0000-000000000000',gen_random_uuid(),'authenticated','authenticated','${email}','${HASH}',now(),'{"provider":"email","providers":["email"]}','${name ? JSON.stringify({ full_name: name }) : "{}"}',now(),now(),'','','','');
 insert into auth.identities (id,user_id,provider_id,provider,identity_data,created_at,updated_at) select gen_random_uuid(),id,id::text,'email',jsonb_build_object('sub',id::text,'email',email),now(),now() from auth.users where email='${email}';`;
const citySql = (name, more = {}) => { const c = { start_date: "current_date", end_date: "current_date", status: "'live'", venue: `'Test Course ${TAG}'`, city: "'Pune'", registration_status: "'closed'", scoring_open: "true", phase: "'game'", places: "null", start_time: "'07:00'", show_home: "true", sort_order: "900",
  format: `'{"scoring":"stroke","basis":"net","handicap":"admin","hcp_from_game":true,"prize_rules":false,"categories":[{"id":"low","name":"Handicap 0 to 14","gender":"any","hmin":0,"hmax":14},{"id":"high","name":"Handicap 15 and over","gender":"any","hmin":15,"hmax":54}]}'`, ...more };
  return `insert into public.cities (name,${Object.keys(c)}) values ('${name}',${Object.values(c)});
  insert into public.holes (city_id,hole,par,stroke_index,yards) select c.id,h,(array[${PAR}])[h],(array[${SI}])[h],jsonb_build_object('black',380+h,'blue',350+h) from public.cities c, generate_series(1,18) h where c.name='${name}';`; };
let city = 0, regCity = 0, dayCity = 0, ids = [];            // ids[i] = participants.id of player i (from 1)
const EXTRA = `delete from auth.users where email like '%-${TAG}@test.invalid' or email like 'test-${TAG}-%'; delete from public.staff where email like '%-${TAG}@test.invalid';`;
const clean = () => { sql(EXTRA); down(); };
function setup() {
  clean();
  sql(`begin; ${loginSql(ADMIN, "Test Admin")} insert into public.staff(email,full_name) values ('${ADMIN}','Test Admin');
   ${citySql(NAME)} ${citySql(NAME + " signup", { status: "'upcoming'", registration_status: "'open'", places: "60", start_date: "current_date+9", end_date: "current_date+9", scoring_open: "false" })}
   ${citySql(NAME + " two days", { end_date: "current_date+1", days: "2" })}
   ${Array.from({ length: PLAYERS + 3 }, (_, k) => k + 1).map(i => `${loginSql(mail(i))} insert into public.participants (city_id,full_name,login_id,playing_handicap,hcp_mode,gender,home_club,play_day) select id,'${nm(i)}','${uid(i)}',${hcpOf(i)},'set','${i % 5 ? "M" : "F"}','Test Club ${i % 9}',${i === PLAYERS + 2 ? 2 : 1} from public.cities where name='${i > PLAYERS ? NAME + " two days" : NAME}';`).join("\n")}
   insert into public.tee_groups (city_id,day,round,group_no,start_time,start_hole,members) select c.id,1,1,g,'07:00',(g-1)%18+1,(select array_agg(p.id order by p.id) from public.participants p where p.city_id=c.id and p.login_id in (select 'test-${TAG}-'||x from generate_series(g*4-3,g*4) x)) from public.cities c, generate_series(1,36) g where c.name='${NAME}';
   insert into public.event_sponsors (city_id,name,title,sort) select id,'Aurum Bank','Title sponsor',0 from public.cities where name='${NAME}'; commit;`);
  readIds();
}
function readIds() {
  city = +sql(`select id from public.cities where name='${NAME}'`); regCity = +sql(`select id from public.cities where name='${NAME} signup'`); dayCity = +sql(`select id from public.cities where name='${NAME} two days'`);
  ids = []; for (const l of sql(`select login_id,id from public.participants where login_id like 'test-${TAG}-%'`).split("\n")) { const [a, b] = l.split("|"); ids[+a.split("-").pop()] = +b; }
}
const startHole = i => (Math.ceil(i / 4) - 1) % 18 + 1, order = i => Array.from({ length: 18 }, (_, k) => (startHole(i) - 1 + k) % 18 + 1);
const cardOf = pid => Object.fromEntries(sql(`select hole,strokes from public.hole_scores where participant_id=${pid} and round=1 order by hole`).split("\n").filter(Boolean).map(l => l.split("|").map(Number)));
const fill = (pid, v = 5) => sql(`insert into public.hole_scores select ${pid},1,h,${v} from generate_series(1,18) h on conflict (participant_id,round,hole) do update set strokes=excluded.strokes`);
const wipe = (...p) => sql(`delete from public.card_checks where participant_id in (${p}); delete from public.hole_scores where participant_id in (${p});`);
const dbWait = async (q, want, ms = 9000) => { const t = Date.now(); let v; do { v = sql(q); if (v === String(want)) return v; await sleep(250); } while (Date.now() - t < ms); return v; };

/* ---------- browsers ---------- */
let browser = null, extraArgs = [];
const chrome = async () => browser ||= await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true, protocolTimeout: 120000, args: ["--no-sandbox", "--disable-dev-shm-usage", "--no-proxy-server", "--disable-component-update", "--disable-background-networking", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", ...extraArgs] });
const shut = async () => { await browser?.close(); browser = null; };
/** A fresh visitor. problems: errors, failed requests, other hosts. While `expected` is set, network failures are planned by the test. */
async function visitor(w = 390, h = 780, touch = w < 900) {
  const ctx = await (await chrome()).createBrowserContext(), p = await ctx.newPage(); await p.setViewport({ width: w, height: h, hasTouch: touch, isMobile: touch }); await p.emulateTimezone("Asia/Kolkata");
  return watch(Object.assign(p, { ctx }));
}
const KNOWN = /functions\/v1\/cardread/;                  // the card reader has no key in this copy: known, answers 503
function watch(p) {
  p.problems = []; p.dialogs = []; p.expected = false; p.answer = true;
  p.on("pageerror", e => p.problems.push("error: " + e.message));
  p.on("console", m => { if (KNOWN.test(m.location()?.url || "")) return; if (m.type() === "error" && !(p.expected && /Failed to load resource/.test(m.text()))) p.problems.push("console: " + m.text() + " " + (m.location()?.url || "")); });
  p.on("requestfailed", r => { const t = r.failure()?.errorText; if (t !== "net::ERR_ABORTED" && !p.expected) p.problems.push(`failed: ${r.url()} ${t}`); });
  p.on("response", r => { if (r.status() >= 400 && !p.expected && !KNOWN.test(r.url())) p.problems.push(`${r.status()}: ${r.url()}`); });
  p.on("request", r => { if (/^https?:/.test(r.url()) && !/^http:\/\/127\.0\.0\.1[:/]/.test(r.url()) && !(p.okHost && r.url().startsWith(p.okHost))) p.problems.push("other host: " + r.url()); });
  p.on("dialog", d => { p.dialogs.push(d.message()); (p.answer ? d.accept(d.type() === "prompt" ? "Test Admin" : undefined) : d.dismiss()).catch(() => {}); });
  return p;
}
const words = (p, sel = "body") => p.$eval(sel, e => e.innerText.replace(/\s+/g, " ").trim()).catch(() => "");
const shot = async (p, name, fullPage = false) => { if (SHOT) await p.screenshot({ path: `${SHOT}/${name}.png`, fullPage }).catch(() => {}); };
async function signIn(p, id, { admin = false, base = BASE } = {}) {
  await p.goto(base + (admin ? "admin.html" : "login.html"), { waitUntil: "load" }); await p.waitForSelector("#em");
  await p.type("#em", id); await p.type("#pw", PW); await Promise.all([p.waitForNavigation({ waitUntil: "load" }), p.click("#go")]);
}
const toCard = async p => { await p.waitForFunction(() => document.querySelector("#nav a,#top a"), { timeout: 15000 }); await p.evaluate(() => { location.hash = "scorecard"; }); await p.waitForSelector(".hr input", { timeout: 15000 }); };
const row = h => `.hr[data-h="${h}"]`;
const tap = async (p, sel) => { await p.$eval(sel, e => e.scrollIntoView({ block: "center" })); p.viewport().hasTouch ? await p.tap(sel) : await p.click(sel); };
const box = (p, h) => p.$eval(`${row(h)} input`, e => e.value);
/** Enters strokes the way a person does: + starts at par, then - or +; or types the number */
async function enter(p, h, v, typed) {
  if (typed) { await tap(p, `${row(h)} input`); await p.keyboard.press("Backspace"); if (v) await p.keyboard.type(String(v)); await p.keyboard.press("Enter"); return; }
  let cur = +await box(p, h); if (!cur) { await tap(p, `${row(h)} [data-d="1"]`); cur = PAR[h - 1]; }
  while (cur !== v) { const d = v > cur ? 1 : -1; await tap(p, `${row(h)} [data-d="${d}"]`); cur += d; }
}
const badText = t => (t.match(/\bundefined\b|\bNaN\b|\bnull\b|\[object|Invalid Date/) || [])[0];

/* ---------- section: day ---------- */
async function day() {
  const truth = new Map(ids.map((id, i) => [i, {}]).filter(([i]) => i >= 1 && i <= PLAYERS)), errors = [], lost = [], times = { "sign in": [], "save a stroke": [], "leaderboard data": [], "other page data": [], "registration": [] };
  const kind = u => /auth\/v1\/token/.test(u) ? "sign in" : /rest\/v1\/hole_scores/.test(u) ? "save a stroke" : /event_cards/.test(u) ? "leaderboard data" : /register_for_event/.test(u) ? "registration" : "other page data";
  /** The same client library as the pages, with a switchable signal */
  const phone = i => { const s = { i, off: false, dropAnswer: false }; const f = async (u, o) => {
      if (s.off) throw new TypeError("Failed to fetch"); const t = performance.now(), r = await fetch(u, o), b = await r.arrayBuffer(); times[kind(String(u))].push(performance.now() - t);
      if (s.dropAnswer && kind(String(u)) === "save a stroke") { s.dropAnswer = false; throw new TypeError("Failed to fetch"); }
      return new Response([204, 205, 304].includes(r.status) ? null : b, { status: r.status, headers: r.headers }); };
    s.sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: f } }); return s; };
  const oops = (s, what, e) => errors.push(`player ${s.i} ${what}: ${e?.code || ""} ${e?.message || JSON.stringify(e)}`);
  const t0 = Date.now(), over = () => (Date.now() - t0) / 1000;

  /* everything a page asks for when it opens */
  async function open(s) {
    const { error } = await s.sb.auth.signInWithPassword({ email: mail(s.i), password: PW }); if (error) { oops(s, "sign in", error); return false; }
    const me = await s.sb.rpc("whoami"); if (me.data?.player?.id !== ids[s.i]) { oops(s, "whoami", me.error || { message: "wrong player" }); return false; }
    const all = await Promise.all([s.sb.from("participants").select("id,full_name,home_club,handicap_index,playing_handicap,city_id,hcp_mode,s36_handicap,team,play_day,gender,age,tee").eq("id", ids[s.i]).single(), s.sb.from("cities").select("*").eq("id", city).single(), s.sb.from("holes").select("*").eq("city_id", city).order("hole"),
      s.sb.from("hole_scores").select("round,hole,strokes").eq("participant_id", ids[s.i]), s.sb.from("hcp_scores").select("hole,strokes").eq("participant_id", ids[s.i]), s.sb.rpc("event_page", { p_city: city }), s.sb.rpc("my_groups", { p_city: city }), s.sb.rpc("event_cards", { p_city: city })]);
    all.forEach(r => r.error && oops(s, "opening the page", r.error)); if (all[6].data?.[0]?.start_hole !== startHole(s.i) || all[6].data[0].players.length !== 4) oops(s, "group", { message: JSON.stringify(all[6].data) });
    return true;
  }
  const put = (s, h, v) => v ? s.sb.from("hole_scores").upsert({ participant_id: ids[s.i], round: 1, hole: h, strokes: v }) : s.sb.from("hole_scores").delete().match({ participant_id: ids[s.i], round: 1, hole: h }).select("hole");
  async function play(s) {
    const mine = truth.get(s.i), m = s.i % 8, line = new Map(), queue = new Map(), pace = (DAY - 14) / 18 * 1000 * (s.i >= 20 && s.i <= 23 ? .5 : 1), jobs = [];
    const send = async (h, v) => { const { error } = await put(s, h, v); if (error && /fetch/i.test(error.message)) { queue.set(h, v); return; } if (error) return oops(s, `hole ${h}`, error); const r = await s.sb.rpc("event_cards", { p_city: city }); if (r.error && !s.off) oops(s, "leaderboard", r.error); };
    const give = (h, v) => { v ? mine[h] = v : delete mine[h]; queue.delete(h); const p = (line.get(h) || Promise.resolve()).then(() => send(h, v)); line.set(h, p); jobs.push(p); return p; };
    const flush = async () => { for (const [h, v] of [...queue]) { queue.delete(h); await (line.get(h) || 0); await send(h, v); } };
    await sleep(rnd(0, pace));
    for (const [k, h] of order(s.i).entries()) {
      const v = Math.max(1, Math.min(15, PAR[h - 1] + Math.floor(rnd(-1, 4))));
      if (m === 1) { give(h, v); jobs.push(send(h, v)); }                                                        // the same number arrives twice at the same moment
      else if (m === 2) { mine[h] = v; jobs.push(sleep(rnd(0, 6000)).then(() => send(h, v))); }                 // arrives late and in another order
      else if (m === 3) { give(h, Math.min(15, v + 2)); await sleep(rnd(20, 400)); give(h, v); }                 // corrected right away
      else if (m === 4) { if (k === 5) s.off = true; give(h, v); if (k === 8) give(order(s.i)[6], Math.min(15, v + 1)); if (k === 11) { s.off = false; jobs.push(flush()); } }   // no signal for six holes
      else if (m === 5 && k % 4 === 0) { await give(h, v); await give(h, null); await sleep(rnd(20, 300)); give(h, v); }      // cleared and entered again
      else if (m === 6 && k % 5 === 2) { s.dropAnswer = true; await give(h, v); await sleep(rnd(200, 900)); await flush(); }  // saved, but the answer never came back: sent again
      else give(h, v);
      if (k % 9 === 4) jobs.push(s.sb.rpc("event_cards", { p_city: city }).then(r => r.error && !s.off && oops(s, "refresh", r.error)));   // the 30 second refresh of the page
      await sleep(rnd(.4, 1.5) * pace);
    }
    await Promise.all(jobs); await flush(); if (queue.size) lost.push(s.i); s.done = true;
  }
  /* 8 players in real browsers */
  const errs = [];
  async function tapRound(i) {
    const p = await visitor(i % 2 ? 390 : 340, i % 2 ? 780 : 640), mine = truth.get(i); let off = false;
    await signIn(p, uid(i)); await toCard(p); const o = order(i);
    if (!await p.waitForFunction(t => document.body.innerText.includes(t), { timeout: 8000 }, `starts at 7:00 am on hole ${startHole(i)}`).catch(() => 0)) errs.push(`player ${i} does not see the start hole`);
    for (const [k, h] of o.entries()) {
      const v = PAR[h - 1] + [0, 1, -1, 2, 0, 1, 3][(k + i) % 7];
      if (i === 3 && k === 6) { p.expected = true; await p.setOfflineMode(true); off = true; }
      if (i === 5 && k % 6 === 3) { await enter(p, h, v + 1); await sleep(rnd(50, 700)); }
      await enter(p, h, v, k % 5 === 2); mine[h] = v; await sleep(rnd(200, 900));
      if (off && k === 8 && !/3 holes are saved on this phone/.test(await words(p, "#pill"))) errs.push(`player ${i} without signal: message is "${await words(p, "#pill")}"`);
      if (off && k === 9) { await shot(p, "day-player-offline"); await p.setOfflineMode(false); off = false; await sleep(1500); p.expected = false; }
    }
    await sleep(1500); p.i = i; return p;
  }
  /* watching: a player's leaderboard, the clubhouse TV, the admin */
  const [lb, tv, adm] = await Promise.all([visitor(390, 780), visitor(1920, 1080, false), visitor(1440, 860, false)]);
  await Promise.all([signIn(lb, uid(9)), signIn(adm, ADMIN, { admin: true }), signIn(tv, ADMIN, { admin: true }).then(() => tv.goto(BASE + `tv.html?event=${city}`))]);
  await adm.waitForSelector("#adEvent option"); await adm.select("#adEvent", String(city)); await sleep(300); await adm.evaluate(() => { location.hash = "scores"; }); await adm.waitForSelector("#v-scores .h-row");

  /* registrations for another event in three bursts of 40 people, 10 of them pressing twice */
  const answers = []; const burst = async b => { await sleep((8 + b * 14) * 1000); await Promise.all(Array.from({ length: 50 }, async (_, k) => { const x = b * 40 + k % 40, t = performance.now();
    const r = await api("/rest/v1/rpc/register_for_event", { method: "POST", headers: { "x-forwarded-for": `10.77.${b}.${k % 40 + 1}` }, body: { p_city: regCity, p_name: `${NAME} Guest ${x}`, p_mobile: "9" + String(700000000 + x) } });
    times.registration.push(performance.now() - t); answers.push(r.body); if (r.status !== 200) errors.push(`registration: ${r.status} ${JSON.stringify(r.body)}`); })); };

  const phones = []; const sims = Array.from({ length: PLAYERS - 8 }, (_, k) => phone(k + 9)); phones.push(...sims);
  const opened = await Promise.all(sims.map(async s => { await sleep(rnd(0, 5000)); return open(s); }));
  check("all 136 simulated players sign in and open their card, with the right group and start hole", opened.every(Boolean) && !errors.length, errors.slice(0, 5));
  const tEnter = over();
  const live = Promise.all([...sims.map(play), burst(0), burst(1), burst(2)]), taps = Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map(tapRound));

  /* the admin corrects one finished card and checks two paper cards while everyone else is still playing */
  const admin = (async () => {
    while (![20, 21, 22].every(i => phones.find(s => s.i === i).done)) await sleep(300);
    const press = async (sel) => { await adm.waitForSelector(sel, { timeout: 8000 }); await adm.$eval(sel, e => e.scrollIntoView({ block: "center" })); await adm.click(sel); };
    await press("#sRefresh"); await sleep(1500);
    await press(`#v-scores tr[data-pid="${ids[20]}"] td.pos`); await press("#ceEdit"); await adm.waitForSelector("input.ein[data-h='7']"); await adm.click("input.ein[data-h='7']", { count: 3 }); await adm.keyboard.type("9"); await press("#ceSave"); await sleep(1200); truth.get(20)[7] = 9; await shot(adm, "day-admin-corrected"); await press("#cardModal .cm-close");
    for (const i of [21, 22]) {
      await press(`#v-scores tr[data-pid="${ids[i]}"] .cc-btn`); await press("#ccManual"); await adm.waitForSelector("#ccBody td[data-i] input");
      const paper = { ...truth.get(i) }; if (i === 22) paper[4] = paper[4] === 8 ? 7 : 8;
      for (let h = 1; h <= 18; h++) { await adm.click(`#ccBody td[data-i="${h - 1}"] input`, { count: 3 }); await adm.keyboard.type(String(paper[h])); }
      const say = await words(adm, "#ccSave"); await shot(adm, "day-admin-check-" + i);
      check(`admin typing the paper card of player ${i} sees ${i === 21 ? "that every hole matches" : "the one hole that differs"}`, i === 21 ? /All 18 holes match/.test(await words(adm, "#ccVerdict")) && say === "Mark card verified" : /1 hole doesn't match: hole 4 /.test(await words(adm, "#ccVerdict")) && say === "Save card scores as official", await words(adm, "#ccVerdict") + " / " + say);
      await press("#ccSave"); await sleep(1500); truth.set(i, paper);
    }
    return over();
  })();
  await live; const tSim = over(); const tapped = await taps; const tAdm = await admin; const tEnd = over();
  info(`the round took ${(tEnd - tEnter).toFixed(0)} seconds (simulated players ${(tSim - tEnter).toFixed(0)} s, admin finished after ${(tAdm - tEnter).toFixed(0)} s)`);
  await sleep(1500);

  /* 1. every hole */
  const got = new Map(); for (const l of sql(`select p.login_id,s.round,s.hole,s.strokes from public.hole_scores s join public.participants p on p.id=s.participant_id where p.city_id=${city}`).split("\n")) { const [a, r, h, v] = l.split("|"); got.set(`${a.split("-").pop()}-${r}-${h}`, +v); }
  const compare = want => { const d = []; for (const [i, c] of want) for (let h = 1; h <= 18; h++) if (got.get(`${i}-1-${h}`) !== c[h]) d.push(`player ${i} (kind ${i <= 8 ? "browser" : i % 8}) hole ${h}: database ${got.get(`${i}-1-${h}`)}, entered ${c[h]}`); return d; };
  const diff = compare(truth); same("2592 hole scores are in the database, no more and no fewer", got.size, 2592); check("every hole score is what the player (or the admin after them) entered last", !diff.length, diff.length + " differ: " + diff.slice(0, 6).join("; "));
  const planted = new Map(truth); planted.set(50, { ...truth.get(50), 9: truth.get(50)[9] + 1 }); same("self-test: one planted wrong number is found", compare(planted).length, 1);
  check("no error was given to any simulated player or registration", !errors.length, errors.length + ": " + errors.slice(0, 6).join("; ")); same("nothing is left waiting on a phone", lost, []);
  check("no error in the 8 real player pages", !errs.length && tapped.every(p => !p.problems.length), JSON.stringify([errs, tapped.map(p => [p.i, ...p.problems.slice(0, 3)]).filter(x => x.length > 1)]));
  for (const p of tapped) { const t = await words(p); if (/not saved|saved on this phone/i.test(t) || badText(t)) check(`page of player ${p.i} is clean`, false, t.match(/.{60}(not saved|saved on this phone).{60}/i)?.[0] || badText(t)); }
  const shownOk = []; for (const p of tapped) { const v = await p.$$eval(".hr", r => Object.fromEntries(r.map(x => [x.dataset.h, +x.querySelector("input").value]))); if (JSON.stringify(v) !== JSON.stringify(Object.fromEntries(Object.entries(truth.get(p.i))))) shownOk.push([p.i, v, truth.get(p.i)]); }
  check("the 8 pages show what was entered", !shownOk.length, shownOk[0]);

  /* 2. independent leaderboard */
  const list = [...truth].map(([i, c]) => { const hc = hcpOf(i), rec = h => Math.floor(hc / 18) + (SI[h - 1] <= hc % 18 ? 1 : 0), g = Object.values(c).reduce((a, b) => a + b, 0), back = k => { let t = 0; for (let h = 19 - k; h <= 18; h++) t += c[h] - rec(h); return t; }; return { i, name: nm(i), g, hc, net: g - hc, cb: [9, 6, 3, 1].map(back) }; });
const cmp = (a, b) => a.net - b.net;   // ties are shared: 1, 1, 3
  list.sort((a, b) => cmp(a, b) || a.name.localeCompare(b.name));
  list.forEach((r, k) => { r.pos = k && !cmp(list[k - 1], r) ? list[k - 1].pos : k + 1; }); list.forEach(r => { r.p = String(r.pos); });
  const want = list.map(r => [r.p, r.name, String(r.g), String(r.hc), String(r.net)]);
  await tap(lb, "#again2"); await sleep(1800); const board = await lb.$$eval("#tb tbody tr", t => t.map(r => { const c = [...r.cells].map(x => x.innerText.trim()); return [c[0], r.cells[1].querySelector("strong").textContent.replace(" (you)", ""), ...c.slice(-3)]; }));
  const off = board.map((r, k) => JSON.stringify(r) === JSON.stringify(want[k]) ? null : [r, want[k]]).filter(Boolean); check("player leaderboard: all 144 rows equal the independent sum (position, gross, handicap, net)", board.length === 144 && !off.length, [board.length, off.length, off[0]]); await shot(lb, "day-leaderboard");
  await adm.click("#sRefresh"); await sleep(2500);
  const ad = await adm.$$eval("#v-scores tr[data-pid]", t => t.map(r => [...r.cells].map(x => x.innerText.trim())).map(c => [c[0], c[1], c[4], c[5], c[6]])), off2 = ad.map((r, k) => JSON.stringify(r) === JSON.stringify(want[k]) ? null : [r, want[k]]).filter(Boolean);
  check("admin Scores page: all 144 rows equal the independent sum", ad.length === 144 && !off2.length, [ad.length, off2.length, off2[0]]); await shot(adm, "day-admin-scores");
  const sums = sql(`select p.login_id,s.gross,s.net from public.participants p left join public.scores s on s.participant_id=p.id where p.city_id=${city}`).split("\n").map(l => l.split("|")).filter(([a, g, t]) => { const r = list.find(x => x.i === +a.split("-").pop()); return +g !== r.g || +t !== r.net; });
  check("the totals table in the database (scores) is right for all 144", !sums.length, sums.length + " wrong or missing: " + JSON.stringify(sums.slice(0, 4)));
  await tv.waitForFunction(() => { const t = document.querySelector(".foot")?.innerText || ""; return !/not finished/.test(t); }, { timeout: 40000 }).catch(() => {});
  const readTv = () => tv.$$eval("#list tbody tr", t => t.map(r => { const c = [...r.cells].map(x => x.innerText.trim()); return [c[0], r.cells[1].querySelector("strong").textContent, ...c.slice(-3)]; }));
  const tvRows = [...await readTv()], lead = await words(tv, ".l"); await shot(tv, "day-tv"); await sleep(12500); tvRows.push(...await readTv());
  const off3 = tvRows.filter(r => !want.some(w => JSON.stringify(w) === JSON.stringify(r))); check("clubhouse TV: the rows of two pages equal the independent sum", tvRows.length >= 9 && !off3.length, [tvRows.length, off3[0]]); check("clubhouse TV names the right leader", lead.includes(list[0].name) && lead.includes(`Net ${list[0].net}`), lead);
  info(`TV: ${(lead.match(/Page \d+ of \d+/) || [""])[0]}, 12 seconds each`);
  for (const [k, p] of Object.entries({ "leaderboard page": lb, "TV page": tv, "admin page": adm })) check(`${k}: no error during the whole day`, !p.problems.length && !badText(await words(p)), [...p.problems.slice(0, 4), badText(await words(p))]);

  /* 3. registrations */
  const regs = sql(`select status,count(*),count(distinct mobile) from public.registrations where city_id=${regCity} group by 1 order by 1`); same("120 people registered in bursts: exactly 60 get a place, 60 wait, nobody twice", regs, "registered|60|60\nwaiting|60|60");
  same("the 30 people who pressed twice are told so", answers.filter(a => a?.already).length, 30);
  /* 4. locks and correction on the player side */
  const v21 = sql(`select status,signed_name from public.card_checks where participant_id=${ids[21]}`), v22 = sql(`select status,signed_name from public.card_checks where participant_id=${ids[22]}`); same("both checked cards are signed by the admin", [v21, v22], ["verified|Test Admin", "corrected|Test Admin"]);
  /* 5. speed */
  for (const [k, a] of Object.entries(times)) { a.sort((x, y) => x - y); if (a.length) info(`${k}: ${a.length} requests, median ${a[a.length >> 1].toFixed(0)} ms, slowest 5 percent from ${a[Math.floor(a.length * .95)].toFixed(0)} ms, slowest ${a.at(-1).toFixed(0)} ms (this machine, not the live server)`); }
  const p95 = times["save a stroke"][Math.floor(times["save a stroke"].length * .95)]; check("95 percent of the strokes are saved within 3 seconds", p95 < 3000, p95);
  await shut();
}

/* ---------- section: security ---------- */
async function security() {
  wipe(ids[30], ids[31], ids[32], ids[145], ids[146]); fill(ids[31], 5); fill(ids[32], 5);
  sql(`insert into public.card_checks (participant_id,round,city_id,source,status,signed_name) values (${ids[32]},1,${city},'manual','verified','Test Admin')`);
  const [a, v, d1, d2, adm] = await Promise.all([token(mail(30)), token(mail(32)), token(mail(145)), token(mail(146)), token(ADMIN)]), U = { Prefer: "resolution=merge-duplicates,return=representation" };
  const up = (tok, pid, hole, strokes, round = 1) => api("/rest/v1/hole_scores", { tok, method: "POST", headers: U, body: { participant_id: pid, round, hole, strokes } });
  const del = (tok, pid) => api(`/rest/v1/hole_scores?participant_id=eq.${pid}`, { tok, method: "DELETE", headers: { Prefer: "return=representation" } }), patch = (tok, path, body) => api("/rest/v1/" + path, { tok, method: "PATCH", headers: { Prefer: "return=representation" }, body });
  const none = r => r.status >= 400 || (Array.isArray(r.body) && !r.body.length) || r.status === 204;
  same("control: a player can save on their own card", [(await up(a, ids[30], 1, 4)).status, cardOf(ids[30])[1]], [201, 4]);
  const all5 = JSON.stringify(Object.fromEntries(Array.from({ length: 18 }, (_, k) => [k + 1, 5])));
  for (const [t, f] of [["add to", () => up(a, ids[31], 1, 2)], ["change", () => patch(a, `hole_scores?participant_id=eq.${ids[31]}`, { strokes: 2 })], ["clear", () => del(a, ids[31])], ["take over", () => patch(a, `hole_scores?participant_id=eq.${ids[30]}`, { participant_id: ids[31], hole: 2 })]]) { const r = await f(); check(`a player cannot ${t} another player's card`, none(r) && JSON.stringify(cardOf(ids[31])) === all5, r); }
  for (const [t, f] of [["change", () => up(v, ids[32], 1, 2)], ["clear", () => del(v, ids[32])]]) { const r = await f(); check(`a player cannot ${t} their own verified card`, none(r) && JSON.stringify(cardOf(ids[32])) === all5, r); }
  { const r = await api(`/rest/v1/card_checks?participant_id=eq.${ids[32]}`, { tok: v, method: "DELETE", headers: { Prefer: "return=representation" } }); check("a player cannot remove the check that locks the card", none(r) && sql(`select count(*) from public.card_checks where participant_id=${ids[32]}`) === "1", r); }
  same("control: the player of day 1 can save today", (await up(d1, ids[145], 1, 4)).status, 201);
  { const r = await up(d2, ids[146], 1, 4); check("the player of day 2 cannot save today", none(r) && !Object.keys(cardOf(ids[146])).length, r); const m = await patch(d2, `participants?id=eq.${ids[146]}`, { play_day: 1 }); check("and cannot move themselves to today", none(m) && sql(`select play_day from public.participants where id=${ids[146]}`) === "2", m); }
  for (const [t, args] of [["round 2 of a one-round event", [2, 4, 2]], ["hole 19", [19, 4, 1]], ["0 strokes", [3, 0, 1]], ["16 strokes", [3, 16, 1]], ["a word", [3, "five", 1]]]) { const r = await up(a, ids[30], args[0], args[1], args[2]); check(`saving ${t} is refused`, r.status >= 400, r); }
  /* admin things */
  const before = sql(`select md5(string_agg(t::text,'|')) from (select * from public.cities where id=${city} union all select * from public.cities where id=${regCity}) t`), who = sql(`select md5(string_agg(p::text,'|' order by id)) from public.participants p where city_id=${city}`);
  for (const [t, path, body] of [["the event", `cities?id=eq.${city}`, { status: "completed", scoring_open: false }], ["their handicap", `participants?id=eq.${ids[30]}`, { playing_handicap: 54 }], ["another player", `participants?id=eq.${ids[31]}`, { full_name: "Hacked" }], ["the course", `holes?city_id=eq.${city}`, { par: 5 }], ["groups", `tee_groups?city_id=eq.${city}`, { start_hole: 1 }], ["sponsors", `event_sponsors?city_id=eq.${city}`, { name: "Hacked" }], ["registrations", `registrations?city_id=eq.${regCity}`, { status: "cancelled" }], ["the admin list", `staff?email=eq.${ADMIN}`, { full_name: "Hacked" }]]) { const r = await patch(a, path, body); check(`a player cannot change ${t}`, none(r), r); }
  for (const [t, path, body] of [["an admin", "staff", { email: mail(30), full_name: "x" }], ["an event", "cities", { name: NAME + " fake", start_date: "2027-01-01", end_date: "2027-01-01" }], ["a player", "participants", { city_id: city, full_name: "x", login_id: "test-" + TAG + "-999" }], ["a sponsor", "event_sponsors", { city_id: city, name: "x" }], ["a card check", "card_checks", { participant_id: ids[31], round: 1, city_id: city, source: "manual", status: "verified" }], ["a photo", "event_media", { city_id: city, path: "x.png" }]]) { const r = await api("/rest/v1/" + path, { tok: a, method: "POST", body }); check(`a player cannot add ${t}`, r.status >= 400, r); }
  check("event and players are unchanged after all this", before === sql(`select md5(string_agg(t::text,'|')) from (select * from public.cities where id=${city} union all select * from public.cities where id=${regCity}) t`) && who === sql(`select md5(string_agg(p::text,'|' order by id)) from public.participants p where city_id=${city}`));
  same("control: the admin can change the course name", (await patch(adm, `cities?id=eq.${city}`, { venue: `Test Course ${TAG}` })).body?.length, 1);
  const me = await api("/rest/v1/participants?select=id", { tok: a }); same("a player can read only their own details", me.body, [{ id: ids[30] }]);
  for (const t of ["registrations", "staff", "scores", "card_checks", "tee_groups", "courses"]) { const r = await api(`/rest/v1/${t}?select=*&limit=5`, { tok: a }); check(`a player reads nothing from ${t}`, none(r), JSON.stringify(r).slice(0, 80)); }
  { const r = await api("/rest/v1/rpc/event_cards", { tok: a, method: "POST", body: { p_city: dayCity } }); check("a player cannot open the leaderboard of an event they are not in", r.status >= 400, String(r.status)); const own = await api("/rest/v1/rpc/event_cards", { tok: a, method: "POST", body: { p_city: city } }); check("the leaderboard a player gets holds no phone, email or login of others", own.status === 200 && own.body.players.length === 144 && !/mobile|email|login/.test(Object.keys(own.body.players[0]).join()), Object.keys(own.body.players?.[0] || {})); }
  { const r = await api("/functions/v1/accounts", { tok: a, method: "POST", body: { email: `new-${TAG}@test.invalid`, password: PW, admin: true } }); check("a player cannot make logins or admins", r.status === 403 && sql(`select count(*) from auth.users where email='new-${TAG}@test.invalid'`) === "0", r); }
  { const r = await api(`/storage/v1/object/event-media/${city}/x-${TAG}.png`, { tok: a, method: "POST", headers: { "Content-Type": "image/png" }, body: new Uint8Array([137, 80, 78, 71]) }); check("a player cannot upload pictures", r.status >= 400, r); }
  /* signed out */
  for (const t of ["hole_scores", "scores", "participants", "registrations", "staff", "cities", "holes", "hcp_scores", "card_checks", "tee_groups", "event_sponsors", "event_media", "sponsor_places", "courses"]) { const r = await api(`/rest/v1/${t}?select=*&limit=3`); check(`signed out: nothing from ${t}`, none(r) && !(r.status === 200 && r.body.length), `${r.status}, ${Array.isArray(r.body) ? r.body.length + " rows" : ""}`); }
  for (const f of ["event_cards", "my_groups", "leaderboard_v2"]) { const r = await api(`/rest/v1/rpc/${f}`, { method: "POST", body: { p_city: city } }); check(`signed out: ${f} is refused`, r.status >= 400, String(r.status)); }
  { const r = await up(null, ids[30], 2, 3); check("signed out: no score can be saved", none(r) && !cardOf(ids[30])[2], r); const e = await api("/rest/v1/rpc/public_events", { method: "POST", body: {} }), t = JSON.stringify(e.body); check("signed out: the public event list holds no player, phone or score", e.status === 200 && t.includes(NAME) && !t.includes(nm(1)) && !/mobile|login_id|strokes|email/.test(t), t.slice(0, 200)); }
  /* taking over someone's address */
  sql(`insert into public.participants (city_id,full_name,login_id,playing_handicap,hcp_mode) values (${dayCity},'${nm(990)}','test-${TAG}-990',5,'set'); set session_replication_role = replica; insert into public.staff (email,full_name) values ('later-${TAG}@test.invalid','Admin without a login yet') on conflict do nothing; set session_replication_role = origin;`);
  { const t = await token(mail(147)), r = await api("/auth/v1/user", { tok: t, method: "PUT", body: { email: `later-${TAG}@test.invalid` } }), now = await token(`later-${TAG}@test.invalid`).catch(() => null), w = now && (await api("/rest/v1/rpc/whoami", { tok: now, method: "POST", body: {} })).body;
    check("a player cannot change their sign-in address to that of an admin who has no login yet", !w?.is_staff, { answer: r.status, whoami: w });
    const t2 = w ? now : t; await api("/auth/v1/user", { tok: t2, method: "PUT", body: { email: `test-${TAG}-990@players.islgolf.app` } }); const n2 = await token(`test-${TAG}-990@players.islgolf.app`).catch(() => null); check("a player cannot change their sign-in address to that of a player who has no login yet", !n2, "signed in as the other player"); }
  /* a browser: signed out visitor and a player opening admin */
  const p = await visitor(); for (const [f, end] of [["play.html#scorecard", "login.html"], ["play.html#leaderboard", "login.html"], ["app.html", "admin.html"]]) { await p.goto("about:blank"); await p.goto(BASE + f); await p.waitForFunction(e => location.pathname.endsWith(e), { timeout: 9000 }, end).catch(() => {}); check(`signed out: ${f} leads to the sign-in page`, p.url().includes(end), p.url()); }
  await p.goto(BASE + `tv.html?event=${city}`); await p.waitForFunction(() => /sign in/i.test(document.body.innerText), { timeout: 8000 }).catch(() => {}); check("signed out: the TV page shows no names", /Please sign in/.test(await words(p)) && !/Player 0/.test(await words(p)), await words(p));
  await signIn(p, uid(30)); await p.goto(BASE + "app.html"); await p.waitForFunction(() => location.pathname.endsWith("play.html"), { timeout: 9000 }).catch(() => {}); check("a player who opens the admin page is sent to their own card", p.url().includes("play.html"), p.url());
  /* closing the scoring locks the page */
  await toCard(p); sql(`update public.cities set scoring_open=false where id=${city}`); p.expected = true; await enter(p, 5, 4); await sleep(2500); const t = await words(p); check("scoring closed during the round: the refused stroke is explained and not in the database", /Your score of 4 was not saved/.test(t) && !cardOf(ids[30])[5], t.slice(0, 500)); await shot(p, "sec-closed", true); sql(`update public.cities set scoring_open=true where id=${city}`);
  /* the admin checks a paper card while the player still changes it */
  const ad = await visitor(1440, 860, false); await signIn(ad, ADMIN, { admin: true }); await ad.waitForSelector("#adEvent option"); await ad.select("#adEvent", String(city)); await sleep(300); await ad.evaluate(() => { location.hash = "scores"; }); await ad.waitForSelector(`tr[data-pid="${ids[31]}"] .cc-btn`);
  const b = await token(mail(31)); await up(b, ids[31], 3, 9);
  await ad.$eval(`tr[data-pid="${ids[31]}"] .cc-btn`, e => e.scrollIntoView({ block: "center" })); await ad.click(`tr[data-pid="${ids[31]}"] .cc-btn`); await ad.waitForSelector("#ccManual"); await ad.click("#ccManual"); await ad.waitForSelector("#ccBody td[data-i] input");
  for (let h = 0; h < 18; h++) { await ad.click(`#ccBody td[data-i="${h}"] input`, { count: 3 }); await ad.keyboard.type("5"); } await shot(ad, "sec-stale-check"); const verdict = await words(ad, "#ccVerdict"); await ad.click("#ccSave"); await sleep(2000);
  const st = sql(`select status from public.card_checks where participant_id=${ids[31]}`), h3 = cardOf(ids[31])[3]; check("a card is never locked as verified with a number that differs from the paper card", !(["verified", "corrected"].includes(st) && h3 !== 5), `paper says 5 on hole 3; the admin saw "${verdict}"; the card is now "${st}" with ${h3} on hole 3`);
  check("security pages: no unexpected error", !ad.problems.length, ad.problems.slice(0, 4)); wipe(ids[31], ids[32]); await shut();
}

/* ---------- section: devices ---------- */
async function devices() {
  const me = ids[40]; wipe(me);
  const [a, b] = await Promise.all([visitor(), visitor(1440, 860, false)]); await Promise.all([a, b].map(async p => { await signIn(p, uid(40)); await toCard(p); }));
  await enter(a, 1, 5); same("device 1 saves hole 1", await dbWait(`select strokes from public.hole_scores where participant_id=${me} and hole=1`, 5), "5");
  await enter(b, 2, 3); await dbWait(`select strokes from public.hole_scores where participant_id=${me} and hole=2`, 3); await sleep(1200); same("device 2 shows the stroke of device 1 after its own next stroke", await box(b, 1), "5");
  const t = Date.now(); await a.waitForFunction(s => document.querySelector(s).value === "3", { timeout: 36000 }, `${row(2)} input`).catch(() => {}); same("device 1 shows the stroke of device 2 by itself", await box(a, 2), "3"); info(`that took ${((Date.now() - t) / 1000).toFixed(0)} seconds`);
  await enter(a, 3, 4); await sleep(1000); await enter(b, 3, 6, true); await sleep(1500); await enter(a, 4, 5); await sleep(1500); same("the same hole on both devices: the last one counts and both show it", [cardOf(me)[3], await box(a, 3), await box(b, 3)], [6, "6", "6"]);
  await Promise.all([enter(a, 6, 4), enter(b, 7, 4)]); await sleep(1500); const c = cardOf(me); same("two devices at the same moment on different holes: both are kept", [c[6], c[7]], [4, 4]);
  await tap(a, "#out"); await a.waitForFunction(() => location.pathname.endsWith("login.html"), { timeout: 9000 }); check("device 1 is signed out", a.url().includes("login.html"));
  await a.goto(BASE + "play.html#scorecard"); await sleep(1500); check("device 1 cannot open the card any more", a.url().includes("login.html"), a.url()); same("nothing of the card is left on device 1", await a.evaluate(() => localStorage.getItem("isl.card")), null);
  await enter(b, 8, 5); same("device 2 is still signed in and saves", await dbWait(`select strokes from public.hole_scores where participant_id=${me} and hole=8`, 5), "5"); await b.reload(); await b.waitForSelector(".hr input"); same("also after loading the page again", await box(b, 8), "5");
  await b.evaluate(() => { const k = Object.keys(localStorage).find(k => /auth-token$/.test(k)), s = JSON.parse(localStorage[k]); s.expires_at = Math.floor(Date.now() / 1000) - 60; localStorage[k] = JSON.stringify(s); }); await enter(b, 9, 6); same("and its sign-in can still be renewed", await dbWait(`select strokes from public.hole_scores where participant_id=${me} and hole=9`, 6), "6");
  check("devices: no error in either page", !a.problems.length && !b.problems.length, [...a.problems, ...b.problems].slice(0, 5)); await shut();
}

/* ---------- section: token ---------- */
async function tokens() {
  const edit = (p, how) => p.evaluate(h => { const k = Object.keys(localStorage).find(k => /auth-token$/.test(k)), s = JSON.parse(localStorage[k]); const old = Math.floor(Date.now() / 1000) - 60; if (h.includes("expired")) s.expires_at = old; if (h.includes("access")) s.access_token = s.access_token.slice(0, -6) + "AAAAAA"; if (h.includes("refresh")) s.refresh_token = "gone" + h.length; localStorage[k] = JSON.stringify(s); }, how);
  const ready = async i => { wipe(ids[i]); const p = await visitor(); await signIn(p, uid(i)); await toCard(p); await enter(p, 1, 4); await dbWait(`select count(*) from public.hole_scores where participant_id=${ids[i]}`, 1); p.expected = true; return p; };
  const again = async (p, i) => { if (!p.url().includes("login.html")) return false; await p.waitForSelector("#em"); await p.type("#em", uid(i)); await p.type("#pw", PW); await Promise.all([p.waitForNavigation({ waitUntil: "load" }), p.click("#go")]); await toCard(p); return true; };
  await Promise.all([
    (async () => { const i = 50, p = await ready(i); await edit(p, "expired"); await enter(p, 2, 5); await enter(p, 3, 4); same("sign-in ran out, can be renewed: both strokes are saved without a question", [await dbWait(`select count(*) from public.hole_scores where participant_id=${ids[i]}`, 3), p.url().includes("play.html")], ["3", true]); })(),
    (async () => { const i = 51, p = await ready(i); await edit(p, "access"); await enter(p, 2, 5); await enter(p, 3, 4); await sleep(2500); const pill = await words(p, "#pill"), t = await words(p); check("the server refuses the sign-in (401): the page renews it by itself, and the strokes are saved or shown as waiting", (sql(`select count(*) from public.hole_scores where participant_id=${ids[i]}`) === "3" || /2 holes are saved on this phone/.test(pill)) && !/not saved/i.test(t), pill); await shot(p, "token-401");
      info(`message with a good signal but a refused sign-in: "${pill}"`); await sleep(24000); const n1 = sql(`select count(*) from public.hole_scores where participant_id=${ids[i]}`); check("with a renewable sign-in the page repairs itself within 25 seconds, without help", n1 === "3", `still ${n1} of 3 holes in the database, page ${p.url()}, message "${await words(p, "#pill")}"`);
      await p.reload(); await sleep(3000); if (p.url().includes("login.html")) info("after loading the page again the player has to sign in again"); await again(p, i); same("after signing in again every stroke is in the database", await dbWait(`select string_agg(hole||'='||strokes,',' order by hole) from public.hole_scores where participant_id=${ids[i]}`, "1=4,2=5,3=4"), "1=4,2=5,3=4"); await sleep(500); same("and nothing is waiting any more", await words(p, "#pill"), ""); })(),
    (async () => { const i = 52, p = await ready(i); await edit(p, "expired refresh"); await enter(p, 2, 5); await enter(p, 3, 4); await p.waitForFunction(() => location.pathname.endsWith("login.html"), { timeout: 40000 }).catch(() => {}); check("sign-in ended for good: the player comes to the sign-in page", p.url().includes("login.html"), p.url());
      const q = await p.evaluate(() => Object.entries(localStorage).filter(([k]) => /queue/.test(k)).map(([, v]) => JSON.parse(v).length)); same("both strokes are kept on the phone", q, [2]); await again(p, i); same("after signing in again both are in the database", await dbWait(`select string_agg(hole||'='||strokes,',' order by hole) from public.hole_scores where participant_id=${ids[i]}`, "1=4,2=5,3=4"), "1=4,2=5,3=4"); })(),
    (async () => { const i = 53, p = await ready(i); await p.setOfflineMode(true); await enter(p, 2, 5); await edit(p, "expired"); await enter(p, 3, 4); const t = Date.now(); await p.waitForFunction(() => /2 holes are saved/.test(document.querySelector("#pill")?.innerText), { timeout: 45000 }).catch(() => {}); info(`no signal and sign-in ran out: the message about waiting holes came after ${((Date.now() - t) / 1000).toFixed(0)} seconds`); check("no signal and the sign-in runs out: the player stays on the card and the strokes are kept", p.url().includes("play.html") && /2 holes are saved/.test(await words(p, "#pill")), p.url() + " " + await words(p, "#pill")); await p.setOfflineMode(false); const back = Date.now(); same("signal back: both strokes arrive", await dbWait(`select string_agg(hole||'='||strokes,',' order by hole) from public.hole_scores where participant_id=${ids[i]}`, "1=4,2=5,3=4", 100000), "1=4,2=5,3=4"); info(`they arrived ${((Date.now() - back) / 1000).toFixed(0)} seconds after the signal returned`); })()]);
  await shut();
}

/* ---------- section: update (service worker) ---------- */
async function update() {
  const PORT = +(process.env.PORT || 18473), dir = mkdtempSync(join(tmpdir(), "tday-")); let root = OLD, gone = false;
  const TYPE = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webmanifest": "application/manifest+json", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2" };
  const files = createServer((q, r) => { if (gone) return q.socket.destroy();   // the browser's "offline" switch does not reach the service worker, so the server goes away too
    const f = normalize(decodeURIComponent(q.url.split("?")[0])).replace(/^\/+/, "") || "index.html", t = TYPE[extname(f)], full = join(root, f); if (!t || f.startsWith("supabase") || f.includes("..") || !existsSync(full) || !statSync(full).isFile()) { r.writeHead(404).end(); return; } r.writeHead(200, { "Content-Type": t, "Last-Modified": statSync(full).mtime.toUTCString() }).end(readFileSync(full)); });
  // the old app loads its library from esm.sh, which is not reachable here: a stand-in on this computer gives the same library
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(dir, "k.pem"), "-out", join(dir, "c.pem"), "-days", "2", "-subj", "/CN=esm.sh"], { stdio: "ignore" });
  const lib = createTls({ key: readFileSync(join(dir, "k.pem")), cert: readFileSync(join(dir, "c.pem")) }, (q, r) => r.writeHead(200, { "Content-Type": "text/javascript", "Access-Control-Allow-Origin": "*" }).end(readFileSync(join(REPO, "vendor/supabase.js"))));
  await new Promise(r => files.listen(PORT, "127.0.0.1", r)); await new Promise(r => lib.listen(PORT + 1, "127.0.0.1", r));
  await shut(); extraArgs = [`--host-resolver-rules=MAP esm.sh:443 127.0.0.1:${PORT + 1}`, "--ignore-certificate-errors"]; const base = `http://127.0.0.1:${PORT}/`;
  const caches_ = p => p.evaluate(async () => (await caches.keys()).sort()), queue = (p, i) => p.evaluate(k => JSON.parse(localStorage.getItem(k) || "[]"), "isl.queue." + ids[i]);
  const oldTap = async (p, h, v) => { const s = `tr[data-h="${h}"]`; await p.$eval(s, e => e.scrollIntoView({ block: "center" })); if (v === null) { await p.click(`${s} input`, { count: 3 }); await p.keyboard.press("Backspace"); await p.keyboard.press("Tab"); } else { let c = +await p.$eval(`${s} input`, e => e.value); if (!c) { await p.tap(`${s} [data-d="1"]`); c = PAR[h - 1]; } while (c !== v) { await p.tap(`${s} [data-d="${v > c ? 1 : -1}"]`); c += v > c ? 1 : -1; } } await sleep(450); };
  /** Signs in to the old version, saves holes 1 and 2, then enters five changes without a signal */
  async function oldPhone(i) {
    wipe(ids[i]); const p = await visitor(); p.okHost = "https://esm.sh/"; await p.goto(base + "login.html", { waitUntil: "load" }); await p.waitForFunction(() => navigator.serviceWorker.controller, { timeout: 15000 });
    await p.waitForSelector("#em"); await p.type("#em", uid(i)); await p.type("#pw", PW); await Promise.all([p.waitForNavigation({ waitUntil: "load" }), p.keyboard.press("Enter")]); await p.waitForFunction(() => document.querySelector("#pname")?.textContent.includes("Player"), { timeout: 15000 }); await p.evaluate(() => { location.hash = "scorecard"; }); await p.waitForSelector('tr[data-h="1"]');
    await oldTap(p, 1, 4); await oldTap(p, 2, 5); await dbWait(`select count(*) from public.hole_scores where participant_id=${ids[i]}`, 2); await sleep(800);
    p.expected = true; await p.setOfflineMode(true); await oldTap(p, 3, 4); await oldTap(p, 4, 6); await oldTap(p, 1, 6); await oldTap(p, 2, null); await oldTap(p, 5, 3); await sleep(800); return p;
  }
  const WANT = "1=6,3=4,4=6,5=3", all = i => `select string_agg(hole||'='||strokes,',' order by hole) from public.hole_scores where participant_id=${ids[i]}`;
  try {
    const [p, q, s] = await Promise.all([60, 61, 62].map(oldPhone));
    same("the old version v47 is installed and controls the page", await caches_(p), ["islgolf-v47"]); same("five changes wait in the old queue", [(await queue(p, 60)).length, (await queue(q, 61)).length, (await queue(s, 62)).length], [5, 5, 5]); same("the database still has only the two first holes", sql(all(60)), "1=4,2=5"); await shot(p, "update-old-waiting"); info("old queue entry: " + JSON.stringify((await queue(p, 60))[0]));
    root = REPO;                                        // the new version is put on the same address
    /* A: the page was closed without a signal and is opened again with one */
    const p2 = watch(await p.ctx.newPage()); await p2.setViewport(p.viewport()); await p.close(); await p2.goto(base + "play.html#scorecard", { waitUntil: "load" }); await p2.waitForSelector(".hr input", { timeout: 15000 });
    same("A, app opened again with a signal: every waiting change arrives", await dbWait(all(60), WANT, 15000), WANT); await sleep(1500); same("A: the old queue is empty and the new page says nothing is waiting", [(await queue(p2, 60)).length, await words(p2, "#pill")], [0, ""]);
    const vals = await p2.$$eval(".hr", r => r.slice(0, 5).map(x => x.querySelector("input").value)); same("A: the new page shows the new numbers", vals, ["6", "", "4", "6", "3"]);
    const ver = readFileSync(join(REPO, "sw.js"), "utf8").match(/islgolf-v\d+/)[0]; await p2.waitForFunction(async v => (await caches.keys()).join() === v, { timeout: 15000 }, ver).catch(() => {}); same("A: only the new version is left in the store", await caches_(p2), [ver]);
    await p2.waitForFunction(() => navigator.serviceWorker.controller?.state === "activated", { timeout: 9000 }).catch(() => {}); await p2.evaluate(async () => { await navigator.serviceWorker.ready; }); p2.expected = true; await p2.setOfflineMode(true); gone = true; const pr = p2.problems.length; await p2.reload({ waitUntil: "load" }).catch(() => {}); await p2.waitForSelector(".hr input", { timeout: 12000 }).catch(() => {}); same("A: the new version also opens without a signal, with the card", await box(p2, 4).catch(() => "no card"), "6"); await enter(p2, 6, 4); await sleep(600); gone = false; await p2.setOfflineMode(false); same("A: a stroke entered there arrives later", await dbWait(all(60), WANT + ",6=4", 25000), WANT + ",6=4"); check("A: no error in the new page", !p2.problems.slice(0, pr).length && !p2.problems.some(x => x.startsWith("error")), p2.problems.slice(0, 4)); await shot(p2, "update-new");
    /* B: the old page stays open while the signal returns, then the app is updated under it */
    await q.setOfflineMode(false); same("B, old page still open when the signal returns: every change arrives", await dbWait(all(61), WANT, 25000), WANT); await q.reload({ waitUntil: "load" }); await q.waitForSelector(".hr input", { timeout: 15000 }); same("B: loading the page again brings the new page with the same card", await q.$$eval(".hr", r => r.slice(0, 5).map(x => x.querySelector("input").value)), ["6", "", "4", "6", "3"]);
    /* C: opened again while there is still no signal (the old saved page), more strokes, then the signal and the new version */
    const s2 = watch(await s.ctx.newPage()); s2.expected = true; s2.okHost = "https://esm.sh/"; await s2.setViewport(s.viewport()); await s.close(); gone = true; await s2.setOfflineMode(true); await s2.goto(base + "play.html#scorecard").catch(() => {}); await sleep(3000); info("C, old app opened without a signal shows: " + (await words(s2)).slice(0, 120)); same("C: the queue survives opening without a signal", (await queue(s2, 62)).length, 5); await shot(s2, "update-old-nosignal"); gone = false; await s2.setOfflineMode(false); await s2.goto(base + "index.html").catch(() => {}); await sleep(500); await s2.goto(base + "play.html#scorecard"); await sleep(1500); if (s2.url().includes("login.html")) { info("C: the player has to sign in again"); await s2.waitForSelector("#em"); await s2.type("#em", uid(62)); await s2.type("#pw", PW); await Promise.all([s2.waitForNavigation(), s2.click("#go")]); } same("C: every change arrives in the new version", await dbWait(all(62), WANT, 25000), WANT);
  } finally { await shut(); extraArgs = []; files.close(); files.closeAllConnections?.(); lib.close(); lib.closeAllConnections?.(); rmSync(dir, { recursive: true, force: true }); }
}

const SECTIONS = { day, security, devices, token: tokens, update }, pick = process.argv.slice(2);
const fails = pick.filter(x => !SECTIONS[x]); if (fails.length) { console.error("Unknown section: " + fails + ". Choose from " + Object.keys(SECTIONS)); process.exit(2); }
try { setup(); for (const s of pick.length ? pick : Object.keys(SECTIONS)) { console.log(`--- ${s}`); try { await SECTIONS[s](); } catch (e) { check(`section ${s} runs to its end`, false, e.stack); await shut(); } } }
finally { await shut(); if (!process.env.KEEP) clean(); }
console.log(`${n} checks, ${n - bad} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
