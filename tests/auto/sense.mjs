/* Does everything make sense to people?  TAG=ase node tests/auto/sense.mjs [matrix|matrixlive|matrixdone|words|access|accesswide|golfer|admin|sponsor|time|all]
 * SHOT=/some/folder keeps pictures. AXE=/path/axe.min.js turns on the axe-core checks. Uses its own fake event and removes it. */
import { existsSync, readFileSync, writeFileSync, mkdtempSync, readdirSync } from "node:fs"; import { tmpdir } from "node:os"; import { deflateSync } from "node:zlib";
import { TAG, BASE, sleep, q, res, check, nice, same, visitor, words, go, waitText, press, type, shot, signIn, close, env } from "./sense-lib.mjs";
const { sql } = env, IST = "(now() at time zone 'Asia/Kolkata')::date", arg = process.argv[2] || "all";
// Home is shared: a missing picture of another tester's event is not ours
const clean = (p, name) => { const ours = p.problems.filter(x => !/event-media\/\d+\/.*ERR_BLOCKED_BY_ORB/.test(x)); p.problems.splice(0, 1e9, ...ours); check(`${name}: no errors, failed requests or other hosts`, !p.problems.length, [...new Set(p.problems)].join(" | ")); p.problems.length = 0; };
const setEvent = (id, s) => sql(`update public.cities set ${s} where id=${id}`);
const today = id => setEvent(id, `start_date=${IST}, end_date=${IST}`);
const tap = async (p, h, d) => { const s = `.hr[data-h="${h}"] [data-d="${d}"]`; await p.$eval(s, e => e.scrollIntoView({ block: "center" })); await p.click(s); };
const admin = async (E, size = "wide", o) => { const p = await visitor(size, o); await signIn(p, E.admin.email, E.admin.password, true); await waitText(p, "+ Add event"); await p.select("#adEvent", String(E.event)); await sleep(700); return p; };
const adminPage = async (p, v) => { await p.evaluate(v => { location.hash = v; }, v); await sleep(1100); };
const tileOf = (p, name) => p.evaluate(n => { const t = [...document.querySelectorAll(".tile")].find(x => x.querySelector("h2").innerText.trim() === n); return t ? t.innerText.replace(/\s+/g, " ").trim() : null; }, name);

/* ---------- the same event in every state, on four screens ---------- */
async function matrix(only) {
  const E = env.up(), P = { none: "null", many: 50, one: 5, full: 4, queue: 5 };   // 4 players take 4 places
  const combos = []; for (const stage of only ? [only] : ["upcoming", "live", "completed"]) for (const reg of ["not_open", "open", "closed"]) for (const pl in P) for (const d of [-3, 0, 10]) combos.push({ stage, reg, pl, d });
  sql(`insert into public.cities (name,start_date,end_date,status,venue,city,registration_status,scoring_open,phase,start_time,show_home,sort_order,format) select '${E.name} B',${IST},${IST},'upcoming',venue,city,'open',false,'game','07:00',true,901,format from public.cities where id=${E.event};
    insert into public.participants (city_id,full_name,login_id,hcp_mode) select c.id,p.full_name,p.login_id,'set' from public.cities c, public.participants p where p.city_id=${E.event} and c.name='${E.name} B'`);
  const ids = [[E.event, E.name], [+sql(`select id from public.cities where name='${E.name} B'`), E.name + " B"]], diff = [], sense = {};
  const no = (rule, c, seen) => (sense[rule] ||= []).push(`${c.stage}/${c.reg}/${c.pl}/${c.d > 0 ? "future" : c.d ? "past" : "today"}: "${seen}"`);
  const pub = sel => { const b = document.querySelector(sel + " .big"), n = document.querySelector(sel + " .c"); const cl = b.cloneNode(true); cl.querySelector(".vh")?.remove(); return [cl.textContent.trim(), n ? n.textContent.trim() : ""].join(" | "); };
  const quick = async (p, u, sel) => { await p.goto("about:blank"); await p.goto(BASE + u, { waitUntil: "load" }); await p.waitForSelector(sel, { timeout: 9000 }); };
  const run = async ([id, name], list) => {
    const p = await visitor("phone"), a = await admin(E); await a.select("#adEvent", String(id)); let flip = 1;
    for (const c of list) {
      sql(`delete from public.registrations where city_id=${id}; ${c.pl === "queue" ? `insert into public.registrations(city_id,full_name,mobile,status) values (${id},'Test Waiting','+919800000001','waiting');` : ""}
        update public.cities set status='${c.stage}', scoring_open=${c.stage === "live"}, registration_status='${c.reg}', places=${P[c.pl]}, start_date=${IST}+${c.d}, end_date=${IST}+${c.d}, reg_opens_on=${c.reg === "not_open" ? `${IST}+${Math.max(1, c.d - 5)}` : "null"} where id=${id}`);
      await quick(p, "index.html", ".tile"); const homeTile = await tileOf(p, name) || ""; await p.evaluate(n => [...document.querySelectorAll(".tile")].forEach(t => { if (t.querySelector("h2").innerText.trim() === n) t.id = "mine"; }), name);
      const home = await p.evaluate(pub, "#mine .go");
      await quick(p, `index.html#/event/${id}`, '.pad a[href="#/"]'); const ev = await p.evaluate(pub, ".top"), evAll = await words(p);
      await quick(p, `index.html#/register/${id}`, `.pad a[href="#/event/${id}"]`); const rg = await words(p, "#main");
      const view = flip++ % 2 ? "sponsors" : "details"; await a.evaluate(v => { document.querySelectorAll("[data-pv]").forEach(x => { x.dataset.old = 1; }); location.hash = v; }, view);
      await a.waitForFunction(v => document.querySelector(`#v-${v} [data-pv]:not([data-old]) .tgo`), { timeout: 8000 }, view);
      const ad = await a.$eval(`#v-${view} [data-pv] .tgo`, e => [e.querySelector(".big").textContent.trim(), e.querySelector("small")?.textContent.trim() || ""].join(" | "));
      const key = JSON.stringify(c); if (home !== ad) diff.push(`${key}: Home "${home}", admin preview "${ad}"`);
      if (c.stage !== "completed" && home !== ev) diff.push(`${key}: Home "${home}", event page "${ev}"`);
      const canForm = /Mobile number/.test(rg), says = /^(Register now|Join the waiting list)/.test(home); if (canForm !== says) diff.push(`${key}: Home says "${home}" but the form is ${canForm ? "there" : "missing"}`);
      const want = c.stage === "completed" ? /^See event \| $/ : c.d < 0 || c.stage === "live" && c.reg === "not_open" ? /^Registration closed \| $/ : c.reg === "not_open" ? /^Opening soon \| Opens on / : c.reg === "closed" ? /^Registration closed/ : c.pl === "full" || c.pl === "queue" ? /^Join the waiting list \| This event is full/ : c.pl === "one" ? /^Register now \| 1 place left$/ : c.pl === "many" ? /^Register now \| 46 places left$/ : /^Register now \| $/;
      if (!want.test(home)) diff.push(`${key}: unexpected "${home}"`);
      if (c.stage !== "completed" && c.d < 0 && says) no("an event whose last day is over does not invite people to register", c, home);
      if (c.stage !== "completed" && c.d < 0 && /opening soon/i.test(home)) no("an event whose last day is over does not say Opening soon", c, home);
      if (c.stage === "live" && /opening soon/i.test(home)) no("an event being played now does not say Opening soon", c, home);
      if (c.stage === "live" && c.d >= 0 && !/playing now/i.test(homeTile + evAll)) no("an event being played now says so on Home or on its page", c, ev);
      if (c.stage === "completed" && !/sign in to open the results/i.test(evAll)) no("the page of a finished event says to sign in for the results", c, ev);
    }
    clean(p, "public pages in all states"); clean(a, "admin preview in all states"); await p.ctx.close(); await a.ctx.close();
  };
  const half = Math.ceil(combos.length / 2); await Promise.all([run(ids[0], combos.slice(0, half)), run(ids[1], combos.slice(half))]);
  check(`${combos.length} states: Home, event page, registration page and admin preview say the same`, !diff.length, diff.slice(0, 4).join("  ;  "));
  const p = await visitor("phone"); setEvent(ids[0][0], `status='upcoming', registration_status='not_open', start_date=${IST}+10, end_date=${IST}+10, reg_opens_on=${IST}-1`); await go(p, `index.html#/event/${ids[0][0]}`); const late = await p.$eval(".top .c", e => e.innerText); check("a passed opening date is not shown as still to come", !/Opens on/.test(late), late); await p.ctx.close();
  const R = { upcoming: [0, 1], live: [0, 1, 2, 3], completed: [4] };
  for (const r of ["an event whose last day is over does not invite people to register", "an event whose last day is over does not say Opening soon", "an event being played now does not say Opening soon", "an event being played now says so on Home or on its page", "the page of a finished event says to sign in for the results"].filter((_, i) => !only || R[only].includes(i))) check(r, !sense[r], `${sense[r]?.length} states, for example ${sense[r]?.[0]}`);
}

/* ---------- every screen, collected once ---------- */
async function everyScreen(size, visit) {
  const E = env.up(), id = E.event; today(id); setEvent(id, "youtube_url=null");
  sql(`insert into public.registrations(city_id,full_name,mobile,status) values (${id},'Test Person','+919800000002','registered'),(${id},'Test Waiter','+919800000003','waiting')`);
  const p = await visitor(size);
  for (const [n, u] of [["Home", "index.html"], ["event page", `index.html#/event/${id}`], ["registration", `index.html#/register/${id}`], ["Watch", `index.html#/watch/${id}`], ["missing event", "index.html#/event/32000"], ["sign in", "login.html"], ["admin sign in", "admin.html"], ["TV without event", "tv.html"]]) { await go(p, u); await sleep(150); await visit(p, n, "public"); }
  await signIn(p, E.players[0].user_id); await p.goto(BASE + "play.html#scorecard"); await sleep(1300); await visit(p, "scorecard", "player");
  await p.goto(BASE + "play.html#leaderboard"); await sleep(900); await visit(p, "leaderboard", "player");
  sql(`insert into public.hole_scores (participant_id,round,hole,strokes) select p.id,1,h.hole,h.par from public.participants p join public.holes h on h.city_id=p.city_id where p.city_id=${id} and p.full_name='Test Player One'`);
  await go(p, "play.html#finished"); await sleep(900); await visit(p, "finished round", "player"); await p.ctx.close();
  const a = await admin(E, size); await visit(a, "admin Events", "admin", "#v-events");
  for (const v of ["details", "registrations", "sponsors", "places", "watch", "setup", "participants", "schedule", "scores"]) { await adminPage(a, v); await visit(a, "admin " + v, "admin", "#v-" + v); }
  await a.evaluate(() => { location.hash = "events"; }); await sleep(800); await press(a, "+ Add event"); await sleep(300); await visit(a, "admin add event", "admin", "#tnDialog"); await press(a, "Cancel", "#tnDialog");
  await adminPage(a, "participants"); await press(a, "+ Add player"); await sleep(300); await visit(a, "admin add player", "admin", "#plDialog"); await press(a, "Cancel", "#plDialog");
  await go(a, `tv.html?event=${id}`); await sleep(700); await visit(a, "clubhouse TV", "public"); await a.ctx.close();
}
async function wording() {
  const RULES = [["no broken text", /undefined|\bNaN\b|\bnull\b|\[object|Invalid Date|\{\{|\$\{/], ["no em dash", /\u2014/], ["one name: event, not tournament", /tournaments?\b/i], ["one name for stages: Playing now and Finished, not Live and Completed", /\bCompleted\b|\bLive now\b|Mark completed|(?:^|[^\w])Live:/],
    ["counts agree with their word", /\b1 (?:places|players|sponsors|people|holes|registrations|groups|photos)\b/], ["no developer words", /localhost|\bJSON\b|\bAPI\b|Supabase|Ollama|\bCSV\b|\bDB\b|\bSQL\b/i], ["no unexplained short forms", /\bWHS\b|^(?![\s\S]*HCP is the handicap)[\s\S]*\bHCP\b|\bThru\b|\bIdx\b|double\+|\bvs\b/], ["one name: golf course, not venue", /\bvenue\b/i], ["no emoji or symbol instead of a word", /[\u2713\u2715\u26A0\u2699\u25CB]/]];
  const hits = {};
  await everyScreen("wide", async (p, name, kind, sel = "body") => { await shot(p, "w-" + name.replace(/\W+/g, "-"));
    const t = await p.evaluate(s => { const c = document.querySelector(s), out = []; const w = document.createTreeWalker(c, 4); while (w.nextNode()) { const e = w.currentNode.parentElement; if (e.closest("select,script,style") || !e.getClientRects().length) continue; out.push(w.currentNode.data); } return [...out, ...[...c.querySelectorAll("input[placeholder]")].map(i => i.placeholder)].join(" \n").replace(/[ \t]+/g, " "); }, sel);
    for (const [r, x] of RULES) { const m = t.match(x); if (m) (hits[r] ||= {})[kind] = [...(hits[r]?.[kind] || []), `${name}: "${t.slice(Math.max(0, m.index - 25), m.index + m[0].length + 25).replace(/\s+/g, " ").trim()}"`]; } });
  for (const [r] of RULES) for (const k of ["public", "player", "admin"]) check(`${k} screens: ${r}`, !hits[r]?.[k], `${hits[r]?.[k]?.length} screens. ${hits[r]?.[k]?.join("  ;  ")}`);
}

/* ---------- can everyone read and use it ---------- */
async function access(size) {
  const axe = [process.env.AXE, "/tmp/ase/node_modules/axe-core/axe.min.js"].find(x => x && existsSync(x)), src = axe && readFileSync(axe, "utf8"); if (!axe) console.log("NOTE axe-core not found, those checks were skipped");
  await everyScreen(size, async (p, name, kind, sel = "body") => {
    const r = await p.evaluate(s => { const c = document.querySelector(s), vis = e => { const b = e.getBoundingClientRect(), t = getComputedStyle(e); return e.getClientRects().length && b.width > 1 && b.height > 1 && t.visibility !== "hidden" && t.opacity !== "0" && !e.closest(".vh,.trap,[inert]"); }, nm = e => (e.id ? "#" + e.id : e.className && typeof e.className === "string" ? "." + e.className.split(" ")[0] : e.tagName) + ` "${(e.innerText || e.value || "").trim().slice(0, 22).replace(/\s+/g, " ")}"`;
      const small = new Set(), tiny = new Set(), nolabel = new Set(), heads = [], order = []; const tv = !!c.querySelector("#tv:not([hidden])");
      const w = document.createTreeWalker(c, 4); while (w.nextNode()) { const e = w.currentNode.parentElement; if (w.currentNode.data.trim() && !e.closest("script,style,noscript,option,svg") && vis(e) && parseFloat(getComputedStyle(e).fontSize) < 16) small.add(`${nm(e)} ${getComputedStyle(e).fontSize}`); }
      if (!tv) for (const e of c.querySelectorAll("a[href],button,input:not([type=hidden]),select,textarea,summary")) { if (!vis(e) || e.disabled) continue; const t = e.closest("label") && /checkbox|radio|file/.test(e.type) ? e.closest("label") : e, b = t.getBoundingClientRect(); const inline = e.tagName === "A" && getComputedStyle(e).display === "inline"; if (b.height < 43.5 || b.width < 43.5) if (!inline) tiny.add(`${nm(e)} ${Math.round(b.width)}x${Math.round(b.height)}`);
        if (/INPUT|SELECT|TEXTAREA/.test(e.tagName) && !e.labels?.length && !e.getAttribute("aria-label") && !e.getAttribute("aria-labelledby")) nolabel.add(nm(e)); }
      let last = 0; for (const h of c.querySelectorAll("h1,h2,h3,h4")) if (vis(h)) { const n = +h.tagName[1]; if (n > last + 1) heads.push(`${h.tagName} "${h.innerText.slice(0, 25)}" after ${last ? "H" + last : "nothing"}`); last = n; }
      return { small: [...small], tiny: [...tiny], nolabel: [...nolabel], heads, wide: document.documentElement.scrollWidth - innerWidth }; }, sel);
    const say = l => `${l.length}: ${l.slice(0, 7).join(", ")}`, t = `${size}, ${name}: `;
    check(t + "text at least 16px", !r.small.length, say(r.small)); check(t + "targets at least 44px", !r.tiny.length, say(r.tiny)); check(t + "every field has a label", !r.nolabel.length, say(r.nolabel)); check(t + "headings in order", !r.heads.length, say(r.heads)); check(t + "no sideways scroll", r.wide <= 1, r.wide + "px");
    if (src) { await p.evaluate(src); const v = await p.evaluate(async s => (await axe.run(s === "body" ? document : s, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "best-practice"], rules: { region: { enabled: false } } })).violations.map(v => `${v.impact} ${v.id} x${v.nodes.length} (${v.nodes[0].target.join(" ").slice(0, 70)}${v.id === "color-contrast" ? ", " + (v.nodes[0].any[0]?.data?.contrastRatio) : ""})`), sel); check(t + "axe-core finds nothing (contrast, names, roles)", !v.length, v.join(" ; ")); }
    if (kind !== "admin" && !/TV/.test(name)) { await p.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0); }); const ys = []; for (let i = 0; i < 25; i++) { await p.keyboard.press("Tab"); const y = await p.evaluate(first => { const a = document.activeElement; if (first) document.querySelectorAll("[data-tabbed]").forEach(x => delete x.dataset.tabbed); if (a === document.body) return null; if (a.dataset.tabbed) return "again"; a.dataset.tabbed = 1; const o = getComputedStyle(a); return { m: !!a.closest("main"), y: a.getBoundingClientRect().top + scrollY, ring: o.outlineStyle !== "none" && parseFloat(o.outlineWidth) > 1 }; }, !i); if (!y && ys.length || y === "again") break; if (y) ys.push(y); }
      const m = ys.filter(y => y.m), back = m.findIndex((y, i) => i && y.y < m[i - 1].y - 60 && y.y > 0); check(t + "Tab goes down the page and is always visible", ys.length && ys.every(y => y.ring) && (size === "wide" || back < 0), JSON.stringify({ stops: ys.length, back, noRing: ys.filter(y => !y.ring).length })); }
  });
}

/* ---------- a 68 year old club golfer ---------- */
async function golfer() {
  const E = env.up(), id = E.event; today(id); setEvent(id, "places=6"); const p = await visitor("phone");
  await go(p, "index.html"); check("Home: the event, its date and course are there", /Starts|Pune/.test(await tileOf(p, E.name) || ""));
  nice("Home: the start time is on the tile too", /7:00 am/.test(await tileOf(p, E.name)), await tileOf(p, E.name));
  await go(p, `index.html#/event/${id}`); check("event page: 2 places left", (await words(p)).includes("2 places left"));
  await press(p, "Register now"); await sleep(400); await type(p, "#f-name", "Test Golfer Iyer"); await type(p, "#f-mobile", "098200 11223"); await press(p, "Register", "#reg"); await waitText(p, "You are in,");
  await shot(p, "golfer-in"); const inn = await words(p, "#main");
  same("registration is stored once with a full number", sql(`select mobile||' '||status from public.registrations where city_id=${id}`), "+919820011223 registered");
  check("after registering: it does not promise a login before an event that is already being played", !/before the event/.test(inn), inn);
  check("after registering: it says how the login arrives and whom to ask", /WhatsApp|SMS|call|phone|email|contact/i.test(inn), inn);
  await press(p, "Back to the event"); await sleep(700); const left = (await words(p)).match(/\d+ places? left/)?.[0]; same("one more registration leaves one place fewer", left, "1 place left");
  await p.click(".have a"); await waitText(p, "Show password"); check("sign in page says where the User ID comes from", /ISL sent you/.test(await words(p)));
  await type(p, "#em", "wrongname"); await type(p, "#pw", "wrongpw1"); await p.click("#go"); await waitText(p, "not correct"); check("wrong login: says what to do when it still fails", /contact|email|call|ask ISL|forgot/i.test(await words(p, "main")), await words(p, "#msg")); p.problems.length = 0;
  await type(p, "#em", E.players[0].user_id.toUpperCase()); await type(p, "#pw", E.players[0].password); await p.click("#go"); await waitText(p, "You start here"); await sleep(500);
  const top = await p.evaluate(() => { const g = document.querySelector("#grp"), r = document.querySelector(".tag"); return { g: g.innerText, y: r.getBoundingClientRect().top / innerHeight, jump: !!document.querySelector('.top #gohole:not([hidden])') }; });
  check("scorecard top says the start hole and the partners", /hole 14/.test(top.g) && /You play with/.test(top.g), top.g);
  check("the start hole is on the first screen, or one press away", top.y < 1 || top.jump, `hole 14 is ${top.y.toFixed(1)} screens down and there is no button to go there`);
  await tap(p, 14, 1); await waitText(p, "Par"); const pid = sql(`select id from public.participants where city_id=${id} and full_name='Test Player One'`), score = h => sql(`select strokes from public.hole_scores where participant_id=${pid} and hole=${h}`);
  await sleep(1300); same("first press on + stores par", score(14), "4"); await shot(p, "golfer-saved", false);
  const seen = await p.evaluate(() => { const row = document.querySelector('.hr[data-h="14"]'); const vis = [...document.querySelectorAll("body *")].filter(e => /\bsaved\b/i.test(e.childNodes.length === 1 ? e.textContent : "") && !/saves by itself/.test(e.textContent) && !e.closest(".vh") && e.getClientRects().length); return row.innerText + " / " + vis.map(e => e.textContent).join(","); });
  check("after a score the golfer can SEE that it is saved", /saved/i.test(seen), `only screen readers hear it. Row shows: ${seen.replace(/\s+/g, " ")}`);
  await tap(p, 14, 1); await tap(p, 14, 1); await tap(p, 14, -1); await sleep(1300); same("a mistake is corrected with minus", score(14), "5");
  await tap(p, 13, 1); await sleep(900); await p.$eval('.hr[data-h="13"] input', e => e.scrollIntoView({ block: "center" })); await p.click('.hr[data-h="13"] input', { count: 3 }); await p.keyboard.press("Backspace"); await p.keyboard.press("Enter"); await sleep(1300); same("a score on the wrong hole can be emptied", score(13), "");
  nice("the page tells how to empty a hole", /empty|delete|clear/i.test(await words(p, "main")));
  await p.click('#nav a[href="play.html#leaderboard"]'); await waitText(p, "Your position"); await sleep(600); await shot(p, "golfer-board"); const lb = await words(p, "main");
  check("phone leaderboard shows how many holes each player has played", /\d+ of 18 holes|Finished/.test(await p.$eval(".lb tbody", e => e.innerText)), "column is hidden on phones, so 1 hole and 18 holes look alike");
  const nets = await p.$$eval(".lb tbody tr", r => r.map(x => [x.cells[0].innerText, x.cells[5].innerText])); const rk = nets.filter(x => /\d/.test(x[0])).map(x => +x[1].replace("*", "").replace("\u2212", "-"));
  check("phone leaderboard: the order fits the numbers shown, or a sentence explains the order", rk.every((v, i) => !i || v >= rk[i - 1]) || /ranked on|order/i.test(lb), JSON.stringify(nets));
  await p.click('#nav a[href="play.html#scorecard"]'); await sleep(500); for (let h = 1; h <= 18; h++) if (h !== 14) await tap(p, h, 1); await waitText(p, "See my finished round"); await sleep(1500);
  same("18 holes stored", sql(`select count(*) from public.hole_scores where participant_id=${pid}`), "18"); await press(p, "See my finished round"); await waitText(p, "Well played"); const fin = await words(p, "main"); check("finished round: gross 73, handicap 14, net 59", /73 gross/.test(fin) && /handicap 14, net 59/.test(fin), fin); await shot(p, "golfer-finished");
  nice("finished round says whether anything is left to do", /nothing (?:more|else)|you are done|all saved|saved/i.test(fin.replace(/Hole \d+ saved\./, "")), fin.slice(0, 200));
  await press(p, "Sign out"); await waitText(p, "Show password"); same("signed out: no session left", await p.evaluate(() => Object.keys(localStorage).filter(k => /auth-token/.test(k)).length), 0); clean(p, "golfer");
  // a finished event
  setEvent(id, "status='completed', scoring_open=false"); await go(p, "index.html"); check("finished event: no results on Home before sign in", !/See results/.test(await tileOf(p, E.name))); await go(p, "play.html#leaderboard"); await waitText(p, "Show password"); check("the leaderboard asks to sign in", /leaderboard/.test(p.url())); await type(p, "#em", E.players[0].user_id); await type(p, "#pw", E.players[0].password); await p.click("#go"); await waitText(p, "Your position"); const r = await words(p, "main");
  check("finished event: the board does not promise updates or say it is unfinished", !/updates every 30|have started/i.test(r), r.match(/[^.]*(?:have started|updates every 30)[^.]*\./gi)?.join(" ")); await p.ctx.close();
}

/* ---------- the organiser ---------- */
async function organiser() {
  const E = env.up(), a = await admin(E), N = E.name + " Two"; await a.evaluate(() => { location.hash = "events"; }); await sleep(900);
  await press(a, "+ Add event"); await sleep(300); check("Add event opens a box that says event", /event/i.test(await a.$eval("#tnTitle", e => e.innerText)) && !/tournament/i.test(await words(a, "#tnDialog")), await a.$eval("#tnTitle", e => e.innerText));
  await a.type("#tnName", N); await a.click("#tnOk"); await waitText(a, "How players see it on Home"); await sleep(600); const id = +sql(`select id from public.cities where name='${N}'`); check("event is in the database, hidden from Home", sql(`select show_home from public.cities where id=${id}`) === "f");
  const t = await words(a, "#v-details"); nice("a new event tells the organiser what to do next", /next|setup|steps/i.test(t), "no next step on Event details");
  await a.$eval('#v-details [data-f="start_time"]', e => e.scrollIntoView({ block: "center" })); await a.type('#v-details [data-f="start_time"]', "0630AM"); await a.keyboard.press("Tab"); await sleep(900); same("start time stored", sql(`select start_time from public.cities where id=${id}`), "06:30:00");
  // stage and setup must agree
  await press(a, "Playing now", '#v-details [data-seg="stage"]'); await sleep(1000); const st = sql(`select status||' '||scoring_open from public.cities where id=${id}`);
  await adminPage(a, "setup"); await shot(a, "organiser-stage"); const sp = await words(a, "#startPanel"); console.log("NOTE stage after Playing now without any setup:", st, "|", sp);
  check("an event without course and players cannot be put on Playing now, or a warning is shown", st.startsWith("upcoming") || a.dialogs.length > 0 || /Finish setup|course card/i.test(sp), `status ${st}; Course and format says: ${sp}`);
  if (/Resume score entry/.test(sp)) { await press(a, "Resume score entry", "#startPanel"); await sleep(800); same("score entry cannot be opened without a course card or players", sql(`select scoring_open from public.cities where id=${id}`), "f"); }
  setEvent(id, "status='upcoming', scoring_open=false");
  // start time and groups
  await adminPage(a, "events"); await a.select("#adEvent", String(E.event)); await sleep(600); sql(`delete from public.tee_groups where city_id=${E.event}; update public.cities set start_time='06:30', places=4, start_date=${IST}, end_date=${IST} where id=${E.event}`); await a.reload({ waitUntil: "networkidle0" }); await sleep(800); await a.select("#adEvent", String(E.event)); await adminPage(a, "schedule");
  same("groups start from the start time of the event", await a.$eval("#scStart", e => e.value), "06:30");
  await a.select("#scMode", "shotgun"); await press(a, "Make groups"); await sleep(300); await press(a, "Save schedule \u2022"); await sleep(900); same("groups saved", sql(`select count(*) from public.tee_groups where city_id=${E.event}`), "1");
  // waiting list -> Excel
  const w = await visitor("phone"); await go(w, `index.html#/event/${E.event}`); await press(w, "Join the waiting list"); await sleep(300); await type(w, "#f-name", "Test Late Person"); await type(w, "#f-mobile", "9820011999"); await press(w, "Join the waiting list", "#reg"); check("waiting list: the visitor is told so", await waitText(w, "You are on the waiting list")); await shot(w, "waiting"); clean(w, "waiting visitor"); await w.ctx.close();
  await adminPage(a, "registrations"); await shot(a, "organiser-reg"); check("admin sees the person as waiting", /Number 1 in line/.test(await words(a, "#v-registrations"))); await a.select("#v-registrations [data-st]", "registered"); await sleep(900); check("a full event asks before giving a place", a.dialogs.some(d => /All 4 places are taken/.test(d))); same("person has a place", sql(`select status from public.registrations where city_id=${E.event}`), "registered");
  const said = await words(a, '#v-registrations [data-said]'); nice("after giving a place: the page says so", /has a place/.test(said), said);
  const dir = mkdtempSync(tmpdir() + "/ase-"), cdp = await a.createCDPSession(); await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: dir, browserContextId: a.ctx.id }); await press(a, "Download Excel"); await waitText(a, "Downloaded 1 person"); await sleep(700); const f = readdirSync(dir)[0]; check("Excel file arrives", /\.xlsx$/.test(f || ""), f);
  await adminPage(a, "participants"); await a.click("#pImport"); await sleep(900); const dlg = await words(a, "dialog[open]"); console.log("NOTE import box:", dlg.slice(0, 700)); await shot(a, "organiser-import", false);
  const inp = await a.$('dialog[open] input[type="file"]'); if (inp && f) { await inp.uploadFile(`${dir}/${f}`); await sleep(1800); const pre = await words(a, "dialog[open]"); console.log("NOTE import preview:", pre.slice(0, 900)); await shot(a, "organiser-import2", false);
    const b = await a.evaluate(() => [...document.querySelectorAll("dialog[open] button")].map(x => x.innerText.trim())); console.log("NOTE buttons:", b.join(" / ")); }
  else check("import box takes a file", false, "no file field");
  await a.keyboard.press("Escape"); await sleep(300);
  // scores: the admin and the player see the same
  await adminPage(a, "scores"); const net = await a.evaluate(() => { const r = [...document.querySelectorAll("#v-scores tbody tr")].find(x => /Test Player Two/.test(x.innerText)), h = [...document.querySelectorAll("#v-scores thead th")].map(x => x.innerText.trim()); return r && r.cells[h.indexOf("Net")]?.innerText.trim(); });
  await go(a, `tv.html?event=${E.event}`); await sleep(700); const tvNet = await a.evaluate(() => { const r = [...document.querySelectorAll("tbody tr")].find(x => /Test Player Two/.test(x.innerText)); return r?.cells[4]?.innerText.trim(); }); await shot(a, "tv-live", false);
  same("net of an unfinished card is the same in admin and on the TV", net, tvNet);
  // finish
  a.dialogs.length = 0; await go(a, "app.html#details"); await waitText(a, "+ Add event", 3000); await a.select("#adEvent", String(E.event)); await adminPage(a, "details"); await press(a, "Finished", '#v-details [data-seg="stage"]'); await sleep(1000); same("finished: scoring closed too", sql(`select status||' '||scoring_open from public.cities where id=${E.event}`), "completed false"); check("finishing asks first and says scores are kept", a.dialogs.some(d => /kept/.test(d)), a.dialogs.join());
  await press(a, "Hidden", '#v-details [data-seg="home"]'); await sleep(900); same("off Home, still there", sql(`select show_home from public.cities where id=${E.event}`), "f"); await go(a, `tv.html?event=${E.event}`); await sleep(600); const tv = await words(a, "#tv"); check("TV of a finished event: a winner needs a finished card", !/Winner Test Player Two/.test(tv), tv.slice(0, 200)); await shot(a, "tv-finished", false); clean(a, "organiser"); await a.ctx.close();
}

/* ---------- a sponsor, and a first visitor without any event ---------- */
const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; }), crc = b => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
const png = (w, h, [r, g, b]) => { const part = (t, d) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length); o.write(t, 4); d.copy(o, 8); o.writeUInt32BE(crc(o.subarray(4, 8 + d.length)), 8 + d.length); return o; }, hd = Buffer.alloc(13); hd.writeUInt32BE(w); hd.writeUInt32BE(h, 4); hd[8] = 8; hd[9] = 2; const row = Buffer.alloc(1 + w * 3); for (let i = 0; i < w; i++) row.set([r, g, b], 1 + i * 3); return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), part("IHDR", hd), part("IDAT", deflateSync(Buffer.concat(Array(h).fill(row)))), part("IEND", Buffer.alloc(0))]); };
async function sponsor() {
  const E = env.up(), id = E.event; today(id); const dir = mkdtempSync(tmpdir() + "/ase-"); writeFileSync(dir + "/logo.png", png(600, 200, [30, 90, 200])); writeFileSync(dir + "/flyer.png", png(1200, 400, [200, 60, 20]));
  const a = await admin(E); await adminPage(a, "sponsors"); await (await a.$("#v-sponsors .sr:nth-child(3) input[type=file]")).uploadFile(dir + "/logo.png"); check("logo upload says saved", await waitText(a, "Logo saved"));
  await adminPage(a, "places"); await a.select('.pr[data-p="3"] select', sql(`select id from public.event_sponsors where city_id=${id} and name='Kaveri Water'`)); await sleep(900); await press(a, "Flyer", '.pr[data-p="3"]'); await sleep(900); await (await a.$('.pr[data-p="3"] input[type=file]')).uploadFile(dir + "/flyer.png"); check("flyer upload says saved", await waitText(a, "Flyer saved")); await shot(a, "sponsor-places");
  await press(a, "+ Add a hole"); await sleep(1000); await a.ctx.close();
  const p = await visitor("phone"), shown = async sel => p.$$eval(sel, l => l.filter(i => i.complete && i.naturalWidth > 1 && i.getClientRects().length).length);
  await go(p, "index.html"); check("sponsor finds the logo on Home", await p.evaluate(n => { const t = [...document.querySelectorAll(".tile")].find(x => x.querySelector("h2").innerText.trim() === n); return [...t.querySelectorAll(".lgi")].some(i => i.naturalWidth > 1); }, E.name));
  await go(p, `index.html#/event/${id}`); check("logo and title on the event page", await shown(".part .lgi") === 1 && /Water partner/.test(await words(p))); await shot(p, "sponsor-event");
  const px = await p.$eval(".part .lgi", i => [i.getBoundingClientRect().height, i.getBoundingClientRect().width]); check("logo is at least 34 high", px[0] >= 34, px.join(" x "));
  await signIn(p, E.players[0].user_id); await p.goto(BASE + "play.html#scorecard"); await waitText(p, "Out"); await sleep(900); check("flyer on the scorecard", await shown('.slot[data-place="3"] .fly img') === 1); check("sponsored hole on the scorecard", /Hole 1 sponsor/.test(await words(p))); await shot(p, "sponsor-card"); clean(p, "sponsor"); await p.ctx.close();
  const tok = await env.token(E.admin.email), files = sql(`select coalesce(json_agg(name),'[]') from storage.objects where bucket_id='event-media' and name like '${id}/%'`); await env.api("/storage/v1/object/event-media", { tok, method: "DELETE", body: { prefixes: JSON.parse(files) } }); same("test pictures are removed", sql(`select count(*) from storage.objects where bucket_id='event-media' and name like '${id}/%'`), "0");
  // nobody has an event
  const v = await visitor("phone"); await v.setRequestInterception(true); v.on("request", r => { if (r.isInterceptResolutionHandled()) return; /rpc\/public_events/.test(r.url()) && r.method() !== "OPTIONS" ? r.respond({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" }) : r.continue(); });
  await go(v, "index.html"); const h = await words(v, "#main"); await shot(v, "empty-home"); check("empty Home says so", /No events to join right now/.test(h)); check("empty Home does not ask to choose an event", !/Choose an event/.test(h), h); await go(v, "index.html#/watch"); await shot(v, "empty-watch"); check("empty Watch says so", /No live video right now/.test(await words(v))); check("empty Home still offers the game", /Play the game/.test(h)); check("a visitor is not offered the scorecard", !await v.$('a[href="play.html#scorecard"]')); clean(v, "first visitor"); await v.ctx.close();
}

/* ---------- India time on any computer ---------- */
async function time() {
  const E = env.up(), id = E.event; today(id); sql(`insert into public.registrations(city_id,full_name,mobile,created_at) values (${id},'Test Person','+919800000002','2026-12-10 20:00:00+00')`);   // 11 December, 1:30 am in India
  const want = sql(`select to_char(${IST},'FMDD FMMonth')`), hh = () => new Date().toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }).toLowerCase().replace(/\u202f/g, " ");
  for (const tz of ["Asia/Kolkata", "America/Los_Angeles", "Pacific/Auckland"]) {
    const p = await visitor("phone", { tz }); await go(p, "index.html"); check(`${tz}: Home has the right day`, (await tileOf(p, E.name)).includes(want), await tileOf(p, E.name)); await signIn(p, E.players[0].user_id); await p.goto(BASE + "play.html#scorecard"); await waitText(p, "Hole 1"); await sleep(600); const c = await words(p, "main"); check(`${tz}: the scorecard is open on the day in India`, /The game is open/.test(c) && c.includes(want), c.slice(0, 200));
    await p.goto(BASE + "play.html#leaderboard"); await sleep(1200); const near = [0, 1].map(m => new Date(Date.now() - m * 60000).toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }).toLowerCase().replace(/\u202f/g, " ")), u = await p.$eval("#upd", e => e.textContent); check(`${tz}: leaderboard Updated at is India time`, near.some(t => u.includes(t)), `${u} India: ${hh()}`); await p.ctx.close();
    const a = await admin(E, "wide", { tz }); await adminPage(a, "registrations"); const s = (await words(a, "#v-registrations [data-r]")).replace(/\s+/g, " "); check(`${tz}: Signed up on is India time`, /11 Dec 2026, 1:30 am/i.test(s || ""), s);
    await adminPage(a, "scores"); const g = await words(a, "#v-scores"), up = g.match(/updated (\d\d:\d\d)/)?.[1], ist = [0, 1].map(m => new Date(Date.now() - m * 60000).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })); check(`${tz}: Scores and cards updated is India time`, ist.includes(up), `${up}, India ${ist[0]}`);
    await go(a, `tv.html?event=${id}`); await sleep(500); const t = await words(a, "#tv"); check(`${tz}: TV day and time are India's`, t.includes(want) && [0, 1].map(m => new Date(Date.now() - m * 60000).toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }).toLowerCase().replace(/\u202f/g, " ")).some(x => t.includes(x)), t.slice(-120)); await a.ctx.close();
  }
  // the date a new event starts with, just after midnight in India
  const n = await admin(E); await n.evaluate(() => { location.hash = "events"; }); await sleep(900);
  await n.evaluate(() => { const D = Date, off = D.parse("2027-01-10T19:30:00Z") - D.now(); globalThis.Date = class extends D { constructor(...x) { x.length ? super(...x) : super(D.now() + off); } static now() { return D.now() + off; } }; });
  await press(n, "+ Add event"); await sleep(300); same("Add event at 1:00 am on 11 January in India proposes 11 January", await n.$eval("#tnStart", e => e.value), "2027-01-11"); await n.ctx.close();
}

const ALL = { matrix: () => matrix("upcoming"), matrixlive: () => matrix("live"), matrixdone: () => matrix("completed"), words: wording, access: () => access("phone"), accesswide: () => access("wide"), golfer, admin: organiser, sponsor, time };
try { for (const k of arg === "all" ? Object.keys(ALL) : [arg]) { console.log(`--- ${k}`); if (!ALL[k]) throw new Error("Unknown section " + k); try { await ALL[k](); } catch (e) { check(`${k} runs to the end`, false, e.stack); } } }
finally { await close(); env.down(); }
console.log(`${res.n} checks, ${res.n - res.bad} passed, ${res.bad} failed`); process.exit(res.bad ? 1 : 0);
