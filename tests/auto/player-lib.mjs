/* Shared parts of the automatic player test: browser, checks and fake events. Used by player.mjs only. LOCAL COPY ONLY. */
import { mkdirSync } from "node:fs";
export const SECTION = process.argv[2] || "", BASE_TAG = (process.env.TAG || "apl").replace(/[^a-z0-9]/g, "");
export const TAG = process.env.TAG = BASE_TAG + SECTION.replace(/[^a-z0-9]/g, "") + "z";       // every section has its own events and logins, so sections can run side by side
export const env = await import("../env.mjs"); export const { sql, api, token, PW, uid, mail } = env;
const pptr = (await import(process.env.PPTR || "/tmp/test/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js")).default;
export const APP = process.env.APP || "http://127.0.0.1:8080/", OUT = process.env.OUT || `/tmp/${BASE_TAG}/shots`; mkdirSync(OUT, { recursive: true });
export const NAME = `Test Open ${TAG}`, PAR = [4,4,3,5,4,4,3,4,5,4,3,4,5,4,4,3,4,5], SI = [7,3,17,11,5,9,15,1,13,8,16,4,12,10,2,18,6,14];
export const sleep = ms => new Promise(r => setTimeout(r, ms)), lit = v => v == null ? "null" : `'${String(v).replace(/'/g, "''")}'`;

/* ---------- checks ---------- */
export const tally = { pass: 0, fail: 0 }; let quiet = null;
export function ok(name, cond, detail = "") {
  if (quiet) { quiet.push(!!cond); return !!cond; }
  cond ? tally.pass++ : tally.fail++; console.log(`${cond ? "PASS" : "FAIL"} ${SECTION}: ${name}${cond ? "" : `  >> ${String(detail).slice(0, 700)}`}`); return !!cond;
}
export const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)} wanted ${JSON.stringify(want)}`);
export const has = (name, text, want) => ok(name, want instanceof RegExp ? want.test(text) : String(text).includes(want), `"${want}" not in: ${text}`);
/** true when every check inside fn failed: proves that a check can fail */
export async function mustFail(name, fn) { quiet = []; try { await fn(); } catch { quiet.push(false); } const r = quiet; quiet = null; ok(`this check can fail: ${name}`, r.length && r.some(x => !x)); }
/** Waits until fn() is truthy; returns the last value */
export async function until(fn, ms = 6000, step = 80) { const end = Date.now() + ms; let v; do { try { v = await fn(); } catch { v = undefined; } if (v) return v; await sleep(step); } while (Date.now() < end); return v; }

/* ---------- browser ---------- */
let browser;
export const launch = async () => browser ||= await pptr.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox", "--disable-dev-shm-usage"], headless: true, ignoreDefaultArgs: process.env.BFCACHE || SECTION === "signal" ? ["--disable-back-forward-cache"] : [] });
export const quit = () => browser?.close();
export class Person {
  static async open(w = 390, h = w < 900 ? 780 : 860, { ctx, touch = w < 900, dpr = 1, ip } = {}) {
    const p = new Person(); await launch(); p.ctx = ctx || await browser.createBrowserContext(); p.page = await p.ctx.newPage(); p.touch = touch; p.w = w;
    await p.page.setViewport({ width: w, height: h, isMobile: touch, hasTouch: touch, deviceScaleFactor: dpr }); p.watch(); p.page.setDefaultTimeout(8000);
    if (ip) await p.page.setExtraHTTPHeaders({ "x-forwarded-for": ip }); return p;
  }
  problems = []; allowed = []; dialogs = []; hosts = new Set(); answer = true;
  allow(...res) { this.allowed.push(...res); return this; }
  bad(t) { if (!this.allowed.some(r => r.test(t))) this.problems.push(t); }
  watch() {
    const g = this.page, yt = u => /^https:\/\/www\.youtube-nocookie\.com\/embed\//.test(u);
    g.on("pageerror", e => this.bad("uncaught " + (e?.message || e)));
    g.on("console", m => { if (m.type() === "error" && !yt(m.location()?.url || "")) this.bad(`console ${m.text()} ${m.location()?.url || ""}`); });
    g.on("requestfailed", r => { if (!yt(r.url()) && !(r.failure()?.errorText === "net::ERR_ABORTED")) this.bad(`failed ${r.method()} ${r.url()} ${r.failure()?.errorText}`); });
    g.on("response", r => { if (r.status() >= 400 && !yt(r.url())) this.bad(`answer ${r.status()} ${r.request().method()} ${r.url()}`); });
    g.on("request", r => { const u = new URL(r.url()); if (/^http/.test(u.protocol)) { this.hosts.add(u.hostname); if (u.hostname !== "127.0.0.1" && !(yt(r.url()) || r.frame() !== g.mainFrame() && /youtube/.test(r.frame()?.url() || ""))) this.bad("other host " + r.url()); } });
    g.on("dialog", async d => { this.dialogs.push(d.message()); this.answer ? await d.accept() : await d.dismiss(); });
  }
  async go(path) { await this.page.goto(APP + path, { waitUntil: "load" }); await sleep(60); return this; }
  el(q) { return this.page.$(q); }
  /** by visible text of a link or button */
  async byText(t, scope = "body") { const h = await this.page.evaluateHandle((t, s) => [...document.querySelectorAll(`${s} :is(a,button,summary)`)].find(x => { const v = x.checkVisibility() && x.innerText.replace(/\s+/g, " ").trim(); return v && (v === t || v.replace(" :", ":").startsWith(t + ":")); }) || null, t, scope); return h.asElement(); }
  /** a real tap (phone) or click (computer) on the middle of the thing */
  async press(q, scope) { try { await this.once(q, scope); } catch (e) { if (typeof q !== "string" || !/detached|not clickable|not visible/i.test(e.message)) throw e; await sleep(250); await this.once(q, scope); } }     // the page may have been drawn again in between
  async once(q, scope) {
    const h = typeof q === "string" ? (/^[.#[]|^(input|select|button|a)\b[[.#]/.test(q) ? await this.page.waitForSelector(q) : await until(() => this.byText(q, scope))) : q;
    if (!h) throw new Error("nothing to press: " + q);
    const seen = await h.evaluate(async e => { const c = () => { const b = e.getBoundingClientRect(), x = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return !!x && (e.contains(x) || x.contains(e) && x.tagName === "LABEL"); }; const b = e.getBoundingClientRect(); if (b.top < 0 || b.bottom > innerHeight || !c()) e.scrollIntoView({ block: "center", behavior: "instant" }); await new Promise(r => requestAnimationFrame(r)); return c(); });
    if (!seen && !await h.evaluate(e => e.isConnected)) throw new Error("detached: drawn again while it was being pressed");
    if (!seen) this.bad(`covered: ${typeof q === "string" ? q : "element"} cannot be pressed, something lies over it: ${await h.evaluate(e => { const b = e.getBoundingClientRect(); return document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.outerHTML.slice(0, 160) + " at " + Math.round(b.y) + ", scrolled " + Math.round(scrollY); })}`);
    this.touch ? await h.tap() : await h.click();
  }
  async type(q, t) { const h = await this.page.waitForSelector(q); await this.press(h); await h.evaluate(e => { if (e.select) e.select(); }); await this.page.keyboard.press("Backspace"); if (t) await this.page.keyboard.type(t); }
  text(q = "body") { return this.page.evaluate(q => [...document.querySelectorAll(q)].filter(x => x.checkVisibility()).map(x => x.innerText).join("\n").replace(/\u00a0/g, " "), q); }
  has(t, q = "body", ms = 8000) { return until(async () => { const x = await this.text(q); return t instanceof RegExp ? t.test(x) : x.replace(/\s+/g, " ").includes(t); }, ms); }
  hash() { return this.page.evaluate(() => location.pathname.slice(1) + location.search + location.hash); }
  async sees(name, t, q) { const r = await this.has(t, q); return ok(name, r, r ? "" : `"${t}" not in: ${(await this.text(q)).slice(0, 500)}`); }
  async signIn(id, { next = "", role = "player", pw = PW } = {}) {
    await this.go(`${role === "admin" ? "admin" : "login"}.html${next ? "?next=" + encodeURIComponent(next) : ""}`); await this.type("#em", id); await this.type("#pw", pw);
    await this.press("#go"); await until(async () => !/login\.html/.test(await this.hash())); return this;
  }
  /** no broken words, no sideways scroll, nothing too small, no hidden problem; what: name for the check */
  async audit(what, { sizes = true, width = this.w } = {}) {
    const r = await this.page.evaluate(sizes => {
      const out = [], txt = document.body.innerText, m = txt.match(/\bundefined\b|\bNaN\b|\bnull\b|\[object|Invalid Date|\u2014|&(amp|lt|gt|quot|#39);/); if (m) out.push(`broken word "${m[0]}" in "${txt.slice(Math.max(0, m.index - 40), m.index + 40)}"`);
      const W = document.documentElement; if (W.scrollWidth > W.clientWidth + 1 || (matchMedia("(pointer:coarse)").matches && innerWidth > screen.width + 1)) out.push(`sideways scroll ${W.scrollWidth} > ${W.clientWidth} (inner ${innerWidth})`);
      const vis = e => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !e.closest(".vh,.trap,[aria-hidden=true]"), nm = e => `${e.tagName.toLowerCase()}${e.id ? "#" + e.id : ""}${e.className ? "." + String(e.className).split(" ")[0] : ""} "${(e.innerText || e.getAttribute("aria-label") || e.name || "").trim().slice(0, 30)}"`;
      for (const e of document.querySelectorAll("body *")) { if (!vis(e) || e.closest("svg")) continue; const b = e.getBoundingClientRect(); if (b.width && (b.right > W.clientWidth + 1.5 || b.left < -1.5) && !e.closest(".scroll") && getComputedStyle(e).position !== "absolute") { out.push(`sticks out ${nm(e)} ${Math.round(b.left)}..${Math.round(b.right)} of ${W.clientWidth}`); break; } }
      if (sizes) {
        const seen = new Set(), w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n; n = w.nextNode();) { const e = n.parentElement; if (!n.data.trim() || !vis(e) || /SCRIPT|STYLE|NOSCRIPT/.test(e.tagName) || e.closest("svg")) continue; const f = parseFloat(getComputedStyle(e).fontSize); if (f < 15.99) seen.add(`small text ${f}px ${nm(e)}`); }
        for (const e of document.querySelectorAll("a,button,select,input,summary")) { if (!vis(e)) continue; const b = e.getBoundingClientRect(), f = parseFloat(getComputedStyle(e).fontSize); if (b.height < 47.5 && !e.classList.contains("logolink")) seen.add(`low ${Math.round(b.height)}px ${nm(e)}`); if (b.width < 43.5) seen.add(`narrow ${Math.round(b.width)}px ${nm(e)}`); if (/SELECT|INPUT/.test(e.tagName) && f < 17.99) seen.add(`small field text ${f}px ${nm(e)}`); if (!(e.innerText || e.getAttribute("aria-label") || e.labels?.length || e.querySelector("img[alt]:not([alt=''])"))) seen.add(`no name ${nm(e)}`); }
        out.push(...seen);
      } return out; }, sizes);
    ok(`${what}: words, width and sizes`, !r.length, r.join(" | ")); this.quiet(what);
  }
  /** no error in the console or network since the last look */
  quiet(what) { ok(`${what}: no errors`, !this.problems.length, this.problems.join(" | ")); this.problems = []; }
  shot(n, full = false) { return this.page.screenshot({ path: `${OUT}/${SECTION}-${n}.png`, fullPage: full }); }
  offline(on) { return this.page.setOfflineMode(on); }
  async close() { const c = this.ctx; await this.page.close(); if (!(await c.pages()).length) await c.close(); }
}

/* ---------- fake events ---------- */
const FMT = { chosen: ["holes", "rounds", "scoring", "basis", "handicap", "team"], scoring: "stroke", basis: "net", handicap: "admin", hcp_from_game: true, tiebreak: "countback", categories: [] };
export const DAY = (n = 0) => new Date(Date.now() + 5.5 * 3600e3 + n * 864e5).toISOString().slice(0, 10);     // days are Indian days
const made = new Set(), logins = new Set();
/** players: [{ n: login number, name, hcp, mode, team, day, gender, age, club, tee, card: { "round-hole": strokes } }] -> { id, p: [participant ids] } */
export function event(suffix, { status = "live", reg = "open", open = true, holes = 18, rounds = 1, days = 1, start = DAY(), end = DAY(days - 1), fmt = {}, players = [], places = null, home = true, course = `Test Course ${TAG}`, city = "Pune", time = "07:00", noholes, phase = "game", yt = null, opens = null, tees, sponsors = [], par = PAR, si = SI } = {}) {
  const name = `${NAME}${suffix ? " " + suffix : ""}`; made.add(name);
  const id = +sql(`insert into public.cities (name,start_date,end_date,status,venue,city,registration_status,scoring_open,phase,places,start_time,show_home,sort_order,format,holes_count,rounds_count,days,youtube_url,reg_opens_on${tees ? ",tees" : ""}) values (${[name, start, end, status, course, city, reg, open, phase, places, time, home, 900, JSON.stringify({ ...FMT, ...fmt }), holes, rounds, days, yt, opens, ...(tees ? [JSON.stringify(tees)] : [])].map(lit).join(",")}) returning id`);
  if (!noholes) { const use = si.slice(0, holes), rank = [...use].sort((a, b) => a - b); sql(Array.from({ length: holes }, (_, i) => `insert into public.holes (city_id,hole,par,stroke_index,yards) values (${id},${i + 1},${par[i % 18]},${holes === 18 ? si[i] : rank.indexOf(use[i]) + 1 || i + 1},'{"black":${381 + i},"blue":${351 + i},"red":${301 + i}}');`).join("")); }
  const p = players.map(x => { addLogin(x.n); return +sql(`insert into public.participants (city_id,full_name,login_id,playing_handicap,hcp_mode,gender,home_club,team,play_day,age,tee) values (${[id, x.name || `Tester ${TAG} ${x.n}`, uid(x.n), x.hcp ?? null, x.mode || "set", x.gender === undefined ? "M" : x.gender, x.club === undefined ? "Test Club" : x.club, x.team, x.day || 1, x.age, x.tee].map(lit).join(",")}) returning id`); });
  players.forEach((x, i) => x.card && setCard(p[i], x.card)); sponsors.forEach((s, i) => addSponsor(id, s, i)); return { id, p, name };
}
export const setCard = (pid, card) => sql(`insert into public.hole_scores (participant_id,round,hole,strokes) values ${Object.entries(card).map(([k, v]) => `(${pid},${k.split("-")[0]},${k.split("-")[1]},${v})`).join(",")} on conflict (participant_id,round,hole) do update set strokes=excluded.strokes`);
export const full = (f, r = 1, n = 18) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${r}-${i + 1}`, f(i + 1)]));
export const addSponsor = (id, s, sort = 0) => +sql(`insert into public.event_sponsors (city_id,name,title,logo_path,sort) values (${[id, s.name, s.title || "", s.logo || null, sort].map(lit).join(",")}) returning id`);
export const place = (id, pl, sid, mode = "logo", flyer = null, hole = 0) => sql(`insert into public.sponsor_places (city_id,place,hole,sponsor_id,mode,flyer_path) values (${[id, pl, hole, sid, mode, flyer].map(lit).join(",")}) on conflict (city_id,place,hole) do update set sponsor_id=excluded.sponsor_id,mode=excluded.mode,flyer_path=excluded.flyer_path`);
export const group = (id, no, hole, members, { day = 1, round = 1, time = "07:00" } = {}) => sql(`insert into public.tee_groups (city_id,day,round,group_no,start_time,start_hole,members) values (${id},${day},${round},${no},${lit(time)},${hole},'{${members}}')`);
export const cardOf = pid => Object.fromEntries(sql(`select round||'-'||hole||' '||strokes from public.hole_scores where participant_id=${pid} order by round,hole`).split("\n").filter(Boolean).map(x => { const [k, v] = x.split(" "); return [k, +v]; }));
export function addLogin(n) {
  if (logins.has(n)) return; logins.add(n); const m = mail(n);
  sql(`insert into auth.users (instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change_token_new,email_change) select '00000000-0000-0000-0000-000000000000',gen_random_uuid(),'authenticated','authenticated','${m}',extensions.crypt('${PW}',extensions.gen_salt('bf',4)),now(),'{"provider":"email","providers":["email"]}','{}',now(),now(),'','','','' where not exists (select 1 from auth.users where email='${m}');
   insert into auth.identities (id,user_id,provider_id,provider,identity_data,created_at,updated_at) select gen_random_uuid(),id,id::text,'email',jsonb_build_object('sub',id::text,'email',email),now(),now() from auth.users u where email='${m}' and not exists (select 1 from auth.identities i where i.user_id=u.id);`);
}
/* pictures: drawn here as small PNG files, uploaded with the test admin's login, removed at the end */
const files = [];
export async function upload(id, name, bytes, type = "image/png") { const path = `${id}/${TAG}-${name}`, r = await api(`/storage/v1/object/event-media/${path}`, { tok: await token(env.ADMIN), method: "POST", body: bytes, headers: { "Content-Type": type } }); if (r.status !== 200) throw new Error("upload " + JSON.stringify(r)); files.push(path); return path; }
export async function clean() { if (files.length) { const r = await api("/storage/v1/object/event-media", { tok: await token(env.ADMIN), method: "DELETE", body: { prefixes: files } }); if (r.status !== 200) console.log("could not remove pictures", JSON.stringify(r)); } env.down(); }

/* ---------- an independent scorer, written from the printed rules, not from scoring.js ---------- */
/** strokes received on a hole of stroke index si */
export const gets = (h, si, n = 18) => { const a = Math.abs(h), b = Math.floor(a / n), x = a % n; return h >= 0 ? b + (si <= x ? 1 : 0) : -(b + (si > n - x ? 1 : 0)); };
export const sum = a => a.reduce((x, y) => x + y, 0);
export const sPts = (s, par) => Math.max(0, Math.min(5, 2 + par - s));
export const toPar = v => v === 0 ? "Even" : v > 0 ? "+" + v : "\u2212" + -v;
