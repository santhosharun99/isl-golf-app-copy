/* Helpers for tests/auto/admin.mjs: one browser, real mouse and keyboard, watchers, control coverage, clean-up. */
import { existsSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from "node:fs"; import { join } from "node:path";
const BASE = (process.env.TAG || "aad").replace(/[^a-z0-9]/g, ""), SECTION = process.env.SECTION || "x";
export const WIDTH = +(process.env.WIDTH || 1440), HEIGHT = { 390: 780, 340: 640, 768: 1024, 1024: 768 }[WIDTH] || 860;
// each section and width has its own event, so runs can go side by side
export const T = BASE + SECTION.replace(/[^a-z]/g, "") + (WIDTH === 1440 ? "w" : "n") + "z"; process.env.TAG = T;
export const DIR = `/tmp/${BASE}/${T}`; mkdirSync(DIR + "/dl", { recursive: true });
export const env = await import("../env.mjs"); export const { sql, api, token, PW } = env;
export const SITE = process.env.SITE || "http://127.0.0.1:8080/", NAME = `Test Open ${T}`;
const pp = [process.env.PPTR, "/tmp/test/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js"].filter(Boolean).find(existsSync);
if (!pp) throw new Error("puppeteer-core was not found. Set PPTR to its puppeteer-core.js file.");
const puppeteer = (await import(pp)).default;
export const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- results ---------- */
let pass = 0, fail = 0; export const failures = [];
export const ok = (name, cond, detail = "") => { cond ? pass++ : (fail++, failures.push(name)); console.log(`${cond ? "PASS" : "FAIL"} [${SECTION} ${WIDTH}] ${name}${!cond && detail !== "" ? ` -- ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 400)}` : ""}`); return !!cond; };
export const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
export const has = (name, text, part) => ok(name, part instanceof RegExp ? part.test(text) : String(text).includes(part), `"${String(text).slice(0, 260)}" does not hold ${part}`);
/** waits until fn() is truthy, then returns it (last value when it never is) */
export async function until(fn, ms = 6000) { const t = Date.now(); let v; do { try { v = await fn(); } catch (e) { v = undefined; if (!/context|detached|null/i.test(e.message)) throw e; } if (v) return v; await sleep(60); } while (Date.now() - t < ms); return v; }
export const db = q => sql(q);
/** waits for a database value */
export async function dbIs(name, q, want, ms = 5000) { let v; await until(() => (v = db(q)) === String(want), ms); return eq(name, v, String(want)); }

/* ---------- event ---------- */
export let E = null;
export async function up() { await clean(); E = env.up(); return E; }
function setFinished(id) { db(`update cities set status='completed', scoring_open=false where id=${id} and name like '${NAME}%';
  insert into participants(city_id,full_name,login_id) select id,'Test Leftover','test-${T}-left' from cities where id=${id} and name like '${NAME}%' and not exists (select 1 from participants where city_id=${id});
  insert into card_checks(participant_id,round,city_id,source,status) select p.id,r,c.id,'manual','verified' from cities c join participants p on p.city_id=c.id cross join generate_series(1,greatest(1,coalesce(c.rounds_count,1))) r where c.id=${id} and c.name like '${NAME}%' on conflict (participant_id,round) do update set status='verified'`); }
/** the app leaves the card photos of a deleted event behind: my own event comes back for a moment under its number, so the next clean() can remove them */
export function comeBack(id) { db(`insert into cities(id,name,start_date,end_date,status) overriding system value select ${+id},'${NAME} Leftover',current_date,current_date,'completed' where not exists (select 1 from cities where id=${+id})`); }
export async function clean() {
  const ids = db(`select id from cities where name like '${NAME}%'`).split("\n").filter(Boolean);
  // card photos can only be deleted from a finished event with every card verified, so my own event is put in that state first
  for (const id of ids) if (db(`select count(*) from storage.objects where bucket_id='scorecards' and name like '${id}/%'`) !== "0") setFinished(id);
  if (ids.length) { let tok; try { tok = await token(env.ADMIN); } catch { } if (tok) for (const b of ["event-media", "scorecards"]) for (const id of ids) {
      const l = await api(`/storage/v1/object/list/${b}`, { tok, method: "POST", body: { prefix: String(id), limit: 1000 } });
      if (Array.isArray(l.body) && l.body.length) await api(`/storage/v1/object/${b}`, { tok, method: "DELETE", body: { prefixes: l.body.map(f => `${id}/${f.name}`) } }); }
    // logins the admin page made up itself (isl123456) that only my own events use
    db(`delete from auth.users u where u.email in (select login_email from participants p join cities c on c.id=p.city_id where c.name like '${NAME}%') and u.email ~ '^(isl[0-9]{6}|test-${T}-.*)@players' and not exists (select 1 from participants p join cities c on c.id=p.city_id where p.login_email=u.email and c.name not like '${NAME}%')`); }
  env.down();
}

/* ---------- browser ---------- */
export const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox", "--lang=en-IN", "--disable-popup-blocking", "--disable-component-update", "--disable-background-networking", "--disable-sync", "--no-first-run", ...(process.env.MUTATE ? ["--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests"] : [])], headless: true });
const problems = []; export const allowed = [];           // allowed: regular expressions for problems a check causes on purpose
export const MUT = process.env.MUTATE ? JSON.parse(process.env.MUTATE) : null;   // { file, from, to }: break the app on purpose to prove a check can fail
const seen = new Map(), used = new Set();
const note = s => problems.push(s);
/* runs in the page: remembers every control that was ever visible, and every control that was really used */
function spy() {
  if (!location.pathname.endsWith("app.html")) return;
  const key = el => { const b = el.closest("button,a[href],input,select,textarea,label.ab,label.btn,label.drop,tr.clickable,summary"); if (!b) return null; const d = b.dataset, dlg = b.closest("dialog,#cardModal"), v = b.closest(".view");
    let k = b.id && !/\d/.test(b.id) ? "#" + b.id : Object.entries(d).filter(([k]) => !/^(id|i|s|r|m|t|h|pid|cid|ci|armed|gp|ap|dp|tp|g|d|enter|cc|ccopen|rm|edit|use|n|tot|k)$/.test(k) || (k === "k" && /[a-z]/.test(d.k) && d.k.length < 9 && !b.closest("#sCats"))).map(([k, x]) => `${k}=${/^\d+$/.test(x) ? "N" : x}`).join(",");
    if (!k) k = String(b.className).replace(/\b(on|off|bad)\b/g, "").trim() ? "." + String(b.className).split(" ").filter(c => !/^(on|off|bad|btn-sm|qual|cut|)$/.test(c)).join(".") : ""; const seg = b.closest("[data-seg],.seg[id],.optcards,.phases,.mtog,.catpre,.pr,.hrw,.tn2");
    if (seg && !b.id) k += "@" + (seg.dataset.seg || seg.id || seg.className.split(" ")[0]);
    if (b.matches("a")) k += " href=" + (b.getAttribute("href") || "").replace(/\d+/g, "N").replace(/^mailto:.*/, "mailto").slice(0, 40); if (b.type === "file") k += " file";
    return `${dlg ? "dialog " + dlg.id : v ? v.id.slice(2) : "menu"} | ${b.tagName.toLowerCase()} ${k}`; };
  const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden"; };
  window.__keyOf = key; window.__seen = window.__seen || {};
  const scan = () => document.querySelectorAll("button,a[href],input,select,textarea,tr.clickable").forEach(el => { if (el.type === "file" || el.type === "radio" ? el.parentElement && vis(el.parentElement) : vis(el)) { const k = key(el); if (k && !window.__seen[k]) { window.__seen[k] = 1; window.__spy?.("s", k); } } });
  setInterval(scan, 150); document.addEventListener("click", e => { if (e.isTrusted) { scan(); const k = key(e.target); if (k) window.__spy?.("u", k); } }, true);
  document.addEventListener("change", e => { const k = key(e.target); if (k) window.__spy?.("u", k); }, true); document.addEventListener("input", e => { const k = key(e.target); if (k) window.__spy?.("u", k); }, true);
}
/** a new page in its own browser profile */
export async function person(kind = "admin", { width = WIDTH, height = HEIGHT } = {}) {
  const ctx = await browser.createBrowserContext(), page = await ctx.newPage();
  await setup(page, width, height); page.dialogs = []; page.answer = null; page.ctx = ctx; await page.cdp.send("Browser.grantPermissions", { permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"], browserContextId: ctx.id });
  if (kind === "admin") { await page.exposeFunction("__spy", (t, k) => t === "s" ? seen.set(k, 1) : (seen.set(k, 1), used.add(k))); await page.evaluateOnNewDocument(spy); }
  page.on("dialog", async d => { page.dialogs.push(d.message()); const a = page.answer; page.answer = null; if (d.type() === "beforeunload") { page.leaveAsked = true; return d.accept(); } if (a === false) await d.dismiss(); else await d.accept(typeof a === "string" ? a : d.type() === "prompt" ? d.defaultValue() || "Test Admin" : undefined); });
  ctx.on("targetcreated", async t => { const p = await t.page().catch(() => null); if (p && p !== page) { await setup(p, width, height, true).catch(() => { }); page.popup = p; } });
  return page;
}
async function setup(page, width, height, popup) {
  if (!popup) await page.setViewport({ width, height, hasTouch: width < 500, isMobile: width < 500 });   // on a printed sheet this would reload it empty
  page.setDefaultTimeout(9000);
  const c = await page.createCDPSession(); if (!popup) await c.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: DIR + "/dl", browserContextId: page.browserContext().id }).catch(() => { }); page.cdp = c;
  page.on("pageerror", e => note(`uncaught error: ${e.message}`));
  page.on("console", m => { if (m.type() === "error") note(`console error: ${m.text().slice(0, 220)} @ ${(m.location()?.url || "").slice(0, 120)}`); });
  page.on("requestfailed", r => { if (r.failure()?.errorText !== "net::ERR_ABORTED") note(`request failed: ${r.method()} ${r.url().slice(0, 120)} ${r.failure()?.errorText}`); });
  page.on("response", r => { if (r.status() >= 400) note(`answer ${r.status()}: ${r.request().method()} ${r.url().slice(0, 140)}`); });
  page.on("request", r => { if (/^https?:/.test(r.url()) && new URL(r.url()).hostname !== "127.0.0.1") note(`request to another host: ${r.url().slice(0, 100)}`); });
  if (MUT) { await page.setBypassServiceWorker(true); await page.setRequestInterception(true); page.on("request", r => { if (r.isInterceptResolutionHandled()) return; if (new URL(r.url()).pathname.endsWith("/" + MUT.file)) { const s = readFileSync(new URL("../../" + MUT.file, import.meta.url), "utf8"); if (!s.includes(MUT.from)) throw new Error("mutation text not found"); r.respond({ status: 200, contentType: MUT.file.endsWith("html") ? "text/html" : "text/javascript", body: s.replace(MUT.from, MUT.to) }); } else r.continue(); }); }
}
const known = [/functions\/v1\/cardread/, /answer 503/];    // the card reader has no key on this copy (known)
/** reports what the watchers saw since the last call */
export function quiet(where) { const bad = [...new Set(problems.splice(0).filter(p => ![...known, ...allowed].some(r => r.test(p))))]; ok(`${where}: no errors, failed requests or other hosts`, !bad.length, bad.join(" | ")); }
export const forgetProblems = () => problems.splice(0);

export async function signIn(page, who = "admin", n = 1) {
  await page.goto(SITE + (who === "admin" ? "admin.html" : "login.html")); await page.waitForSelector("#em");
  await page.type("#em", who === "admin" ? E.admin.email : n.toString().match(/^\d+$/) ? E.players[n - 1].user_id : n); await page.type("#pw", page.pw || PW); await page.click("#go");
  await page.waitForFunction(w => w === "admin" ? location.pathname.endsWith("app.html") : location.pathname.endsWith("play.html"), {}, who);
  if (who === "admin") { await page.waitForFunction(() => document.querySelector("#adNav a[aria-current]") && document.querySelector(".er"), { timeout: 15000 }); await choose(page, E.event); }
}
export const choose = async (page, id) => { await menu(page); await page.select("#adEvent", String(id)); await sleep(350); if (await page.$eval("#adEvent", s => s.value) !== String(id)) throw new Error("could not choose my own event"); };
export const menu = async page => { if (await page.$eval("#adMenu", b => getComputedStyle(b).display !== "none" && b.getAttribute("aria-expanded") === "false").catch(() => false)) { await page.click("#adMenu"); await sleep(120); } };
/** opens an admin page by its menu link; stops the run when the chosen event is not mine */
export async function go(page, view) {
  if (view !== "events" && await page.$eval("#adThis", d => d.hidden)) await choose(page, E.event);
  await menu(page); await page.click(`#adNav a[data-v="${view}"]`); await page.waitForFunction(v => !document.querySelector("#v-" + v).classList.contains("hidden") && !/^(Loading)/.test(document.querySelector("#v-" + v).innerText.split("\n").pop()) && document.querySelector("#v-" + v).children.length, {}, view);
  await sleep(view === "scores" || view === "schedule" ? 350 : 200); await mine(page);
}
export async function mine(page) { const n = await page.$eval("#adEvent", s => s.selectedOptions[0]?.textContent || ""); if (n === "Choose an event") return; if (!n.startsWith(NAME) && !(E.alt || []).some(a => n.startsWith(a))) throw new Error("STOP: the chosen event is not a test event of mine"); }
const find = async (page, s) => typeof s === "string" ? page.waitForSelector(s, { visible: true }) : s;
let toastCover = 0;
/** a real press in the middle of the control. Says so when something covers it. */
export async function tap(page, s) { const el = await find(page, s); if (!el) throw new Error("no control " + s); await el.evaluate(e => e.scrollIntoView({ block: "center", inline: "center" })); await sleep(30);
  const cover = await el.evaluate(e => { const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !t || e === t || e.contains(t) || t.contains(e) || e.closest("label")?.contains(t) ? "" : (t.id || t.className || t.tagName); });
  if (cover) { if (/toast/.test(cover)) { toastCover++; await until(() => page.evaluate(() => !document.querySelector('.toast')), 4000); } else await sleep(400); const again = await el.evaluate(e => { const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !t || e.contains(t) || t.contains(e) ? "" : (t.id || t.className || t.tagName); }); if (again && !/toast/.test(again)) ok(`control ${s} is not covered`, false, `covered by ${again}`); }
  if (WIDTH < 500 && !page.isMouse) await el.tap(); else await el.click(); }
/** button by its text inside a box */
export const by = async (page, text, root = "body") => { const h = await page.evaluateHandle((t, r) => [...document.querySelectorAll(r + " button," + r + " a," + r + " label.btn")].filter(b => b.getClientRects().length).find(b => b.textContent.trim() === t || b.textContent.trim().startsWith(t)), text, root); return h.asElement(); };
/** replaces the text of a box by typing, then leaves it with Tab */
export async function put(page, s, v, { leave = true } = {}) { const el = await find(page, s); await el.evaluate(e => { e.scrollIntoView({ block: "center" }); e.focus(); });
  const type = await el.evaluate(e => e.type); if (type === "date" || type === "time" || type === "color") { await el.evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, v); }
  else { await page.keyboard.down("Control"); await page.keyboard.press("a"); await page.keyboard.up("Control"); await page.keyboard.press("Backspace"); if (v !== "") await el.type(String(v)); }
  if (leave) { await page.keyboard.press("Tab"); await sleep(60); } }
export const pick = async (page, s, v) => { const el = await find(page, s); await el.evaluate(e => e.scrollIntoView({ block: "center" })); await el.select(String(v)); await sleep(60); };
export const text = (page, s) => page.$eval(s, e => e.innerText).catch(() => "");
export const toast = async (page, re) => until(() => page.$$eval(".toast", (l, s) => l.map(x => x.textContent).find(t => new RegExp(s, "i").test(t)), re.source));
/** the message under a field of an event page */
export const status = (page, f, root = "") => until(() => page.$eval(`${root} [data-f="${f}"]`, e => { const s = e.closest(".fl").querySelector(".fs"); return /ok|bad/.test(s.className) && s.textContent; }));
export const download = async (re, ms = 9000) => { const f = await until(() => readdirSync(DIR + "/dl").find(x => re.test(x) && !x.endsWith(".crdownload")), ms); if (!f) return null; const p = join(DIR, "dl", f), b = readFileSync(p); rmSync(p); return { name: f, bytes: b, text: b.toString("utf8") }; };
export const file = (name, body) => { const p = join(DIR, name); writeFileSync(p, body); return p; };
export async function upload(page, s, ...files) { const el = await page.$(s); if (!el) throw new Error("no file box " + s); await el.uploadFile(...files); }
export const player = async n => { const p = await person("player"); p.pw = PW; await signIn(p, "player", n); return p; };
/** what every screen must obey, whatever it shows */
export async function layout(page, where) {
  const r = await page.evaluate(() => { const v = [...document.querySelectorAll("dialog[open],#cardModal:not(.hidden)")].pop() || [...document.querySelectorAll(".view:not(.hidden)")][0] || document.body; const t = v.innerText;
    const small = [...v.querySelectorAll("*")].filter(e => e.getClientRects().length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 15.9 && !e.closest("option,select,sup")).map(e => (e.className || e.tagName) + ":" + parseFloat(getComputedStyle(e).fontSize));
    return { wide: Math.max(document.documentElement.scrollWidth - innerWidth, v.matches("dialog") ? v.scrollWidth - v.clientWidth : 0), bad: (t.match(/.{0,30}(\bundefined\b|\bNaN\b|\bnull\b|\[object|Invalid Date).{0,20}/) || [""])[0], small: [...new Set(small)].slice(0, 6), dash: 0 }; });
  ok(`${where}: no sideways scroll`, r.wide <= 1, `${r.wide}px too wide`); ok(`${where}: no undefined, NaN, null, [object or Invalid Date`, !r.bad, r.bad); ok(`${where}: text at least 16px`, !r.small.length, r.small.join(", "));
}
export const shot = (page, n) => page.screenshot({ path: `${DIR}/${n}.png` });
export async function finish() {
  if (process.env.SHOTS) { let i = 0; for (const c of browser.browserContexts()) for (const p of await c.pages()) await p.screenshot({ path: `${DIR}/end-${i++}.png` }).catch(() => { }); }
  try { await browser.close(); } catch { } writeFileSync(`/tmp/${BASE}/cov-${T}.json`, JSON.stringify({ seen: [...seen.keys()], used: [...used] }));
  if (!process.env.KEEP) await clean();
  if (toastCover) console.log(`NOTE [${SECTION} ${WIDTH}] ${toastCover} presses had to wait because a short message lay over the button`);
  console.log(`TOTAL [${SECTION} ${WIDTH}] ${pass + fail} checks, ${pass} passed, ${fail} failed`); return fail;
}
