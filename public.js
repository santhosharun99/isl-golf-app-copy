/* Public site: Home, event page, registration and Watch. No sign-in needed.
 * Routes: #/  #/event/ID  #/register/ID  #/joined/ID (only after a registration)  #/watch (the videos of all live events)  #/watch/ID (one event) */
import { sb, $, $$, esc, day, dates, clock, placeLine, loadEvents, loadEvent, mediaUrl, regState, regNote, youtubeId, sponsorAt, brand, strip, partners, frame, accountLink, storedSession, playingNow, today, contactLink, signOut } from "./site.js";

const main = $("#main");
const cache = new Map();   // event id -> event, null when it is not available
let list = null;           // events on Home, null until loaded
let watched = false;       // Watch has been loaded once, own events included
let mine = [];             // ids of the live events the signed-in player is entered in
let now = { page: "", id: 0 }, visit = 0, sending = false, quietUntil = 0;
// a second or third fast tap on Register must not press what has just appeared in the same place
let lastTap = [-99, -99];
document.addEventListener("click", ev => {
  if (!ev.isTrusted) return; const near = Math.hypot(ev.clientX - lastTap[0], ev.clientY - lastTap[1]) < 24;
  if (near && Date.now() < quietUntil) { ev.preventDefault(); ev.stopPropagation(); } else lastTap = ev.detail ? [ev.clientX, ev.clientY] : [-99, -99];
}, true);
const joined = new Map();  // event id -> { name, status, already }: kept in memory only, so a reload never claims a registration
let draft = {};            // what the person typed in the form, kept while they look at other pages

/* ---------- loading ---------- */
const withLimit = (p, ms) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error("timeout")), ms); })]).finally(() => clearTimeout(t)); };
async function getList() { list = await withLimit(loadEvents(), 15000); list.forEach(e => cache.set(e.id, e)); }
async function getEvent(id) { const e = id > 0 && id <= 32767 ? await withLimit(loadEvent(id), 15000) : null; cache.set(id, e); }
/** A signed-in player's own live events come first on Watch, also when an event is hidden from Home. Without this Watch still works. */
async function getMine() {
  if (!storedSession()) { mine = []; return; }
  try {
    const { data, error } = await withLimit(Promise.resolve(sb.rpc("whoami")), 8000); if (error) throw error;
    const ids = (data?.entries || []).filter(x => x.status === "live").map(x => x.city_id);
    await Promise.all(ids.filter(id => !list.some(e => e.id === id)).map(getEvent)); mine = ids;
  } catch (err) { console.warn(err); }
}
const needsList = r => r.page === "home" || (r.page === "watch" && !r.id);
const ready = r => needsList(r) ? list !== null && (r.page === "home" || watched) : cache.has(r.id);
const load = async r => { if (!needsList(r)) return getEvent(r.id); await getList(); if (r.page === "watch") { await getMine(); watched = true; } };

/* ---------- small parts ---------- */
const frameOf = (e, lazy) => `<iframe class="vid" src="https://www.youtube-nocookie.com/embed/${youtubeId(e.youtube_url)}?playsinline=1&rel=0" title="Video of ${esc(e.name)}"${lazy ? ' loading="lazy"' : ""} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
const go = (href, label, name = "", cls = "") => `<a class="big ${cls}" href="${href}">${label}${name ? `<span class="vh">: ${esc(name)}</span>` : ""}</a>`;
const when = e => `${esc(dates(e))}${e.start_time ? `<br>Starts at ${clock(e.start_time)}` : ""}`;
const REG = { open: "Register now", full: "Join the waiting list", soon: "Opening soon", closed: "Registration closed", finished: "This event has finished" };
const nowTag = e => playingNow(e) ? '<p class="now">Playing now</p>' : "";
function register(e) {
  const st = regState(e), me = joined.get(e.id), can = st === "open" || st === "full";
  const note = (st === "full" ? "This event is full. " : "") + regNote(e);
  return (me ? `<p class="msg">${me.already ? "Your mobile number" : esc(me.name)} is ${me.status === "waiting" ? "on the waiting list" : "registered"}.</p>` : "")
    + (can ? go(`#/register/${e.id}`, me ? "Register another person" : REG[st], e.name) : `<p class="big off">${REG[st]}</p>`)
    + (note ? `<p class="c">${esc(note)}</p>` : "");
}
function tile(e) {
  const a = sponsorAt(e, 1), more = a ? e.sponsors.filter(s => s !== a.sponsor) : [], over = e.status === "completed";
  return `<article class="tile"><h2>${esc(e.name)}</h2>${nowTag(e)}<p>${esc(dates(e))}<br>${placeLine(e)}</p>${a ? strip(e, 1, a.sponsor.title || "Sponsor") : ""}${more.length ? `<div class="also"><span>With</span><div>${more.map(brand).join("")}</div></div>` : ""}
    <div class="go">${over ? (storedSession() ? go("play.html#leaderboard", "See results", e.name) : "") : register(e)}${go(`#/event/${e.id}`, "See event", e.name, "plain")}</div></article>`;
}
const page = (top, body, cls = "") => `<main class="wc ${cls}"><section class="top stack">${top}</section><section class="pad stack">${body}</section></main>`;
// a game for everyone: no sign in, nothing is saved
const GAME = `<section class="play"><img src="game/card.jpg?v=2" alt="" width="1200" height="675"><div><h2>Pocket Fairway</h2><p class="kind">Online golf game</p><p>Three balls, and every hole is a new place. Just for fun, no sign in needed.</p>${go("game.html", "Play the game")}</div></section>`;
const allEvents = (cls = "plain") => go("#/", "All events", "", cls);

/* ---------- pages: each returns { title, on, html } ---------- */
const VIEWS = {
  home() {
    const next = list.filter(e => e.status !== "completed"), past = list.filter(e => e.status === "completed");
    return { title: "Golf events", on: "home", html: page(`<h1>Golf events</h1><p>${list.length ? "Register for an event, or watch." : "New events will be shown here."}</p>`,
      (next.length ? `<div class="tiles">${next.map(tile).join("")}</div>` : `<h2>No events to join right now</h2><p>New events will be shown here. Please look again soon.</p>`)
      + GAME + (past.length ? `<h2>Finished events</h2><div class="tiles">${past.map(tile).join("")}</div>` : ""), "band") };
  },
  event(e) {
    return { title: e.name, on: "home", html: page(`<h1>${esc(e.name)}</h1>${nowTag(e)}<p>${when(e)}<br>${placeLine(e)}</p>${register(e)}`,
      `${partners(e)}${storedSession() ? go("play.html#scorecard", "Scorecard", "", "plain") + go("play.html#leaderboard", e.status === "completed" ? "See results" : "Leaderboard", "", "plain") : ""}${go(`#/watch/${e.id}`, "Watch", "", "plain")}
      ${storedSession() ? "" : `<div class="have"><p><strong>Already have a User ID?</strong> Sign in to open ${e.status === "completed" ? "the results" : "your scorecard and the leaderboard"}.</p>${go(`login.html?next=play.html%23${e.status === "completed" ? "leaderboard" : "scorecard"}`, "Sign in", "", "plain")}</div>`}${allEvents()}`) };
  },
  register(e) {
    const st = regState(e);
    if (st !== "open" && st !== "full") return { title: `Register for ${e.name}`, on: "home", html: page(`<h1>${st === "soon" ? "Registration is not open yet" : st === "closed" ? "Registration is closed" : "This event has finished"}</h1><p>${esc(e.name)}</p>`,
      `${st === "soon" && /Opens on/.test(regNote(e)) ? `<p>${esc(regNote(e))}.</p>` : ""}${go(`#/event/${e.id}`, "Back to the event")}${allEvents()}`) };
    const f = (k, label, hint, attrs) => `<div class="fl"><label for="f-${k}"><span class="lab">${label}${hint ? ` <small>${hint}</small>` : ""}</span></label><input class="in" id="f-${k}" name="${k}" value="${esc(draft[k])}" aria-describedby="e-${k}" ${attrs}><span class="err" id="e-${k}"></span></div>`;
    return { title: `Register for ${e.name}`, on: "home", html: page(`<h1>Register for ${esc(e.name)}</h1><p>${when(e)}<br>${placeLine(e)}</p><p class="msg" id="places">${esc(formNote(e))}</p>`,
      `<form class="form" id="reg" novalidate>
        ${f("name", "Full name", "", 'autocomplete="name" autocapitalize="words" maxlength="80" required')}
        ${f("mobile", "Mobile number", "", 'type="tel" autocomplete="tel" maxlength="20" required')}
        ${f("email", "Email", "(optional)", 'type="email" autocomplete="email" autocapitalize="none" spellcheck="false" maxlength="120"')}
        ${f("handicap", "Handicap", "(optional) Leave empty if you do not know", 'inputmode="decimal" autocomplete="off" maxlength="5"')}
        <div class="fl"><label for="f-gender"><span class="lab">Male or female <small>(optional)</small></span></label><select class="in" id="f-gender" name="gender">${[["", "No answer"], ["M", "Male"], ["F", "Female"]].map(([v, t]) => `<option value="${v}"${v === (draft.gender || "") ? " selected" : ""}>${t}</option>`).join("")}</select></div>
        ${f("club", "Home club", "(optional)", 'autocomplete="off" maxlength="80"')}
        <div class="trap" aria-hidden="true"><label>Leave this empty <input name="website" tabindex="-1" autocomplete="off"></label></div>
        <p class="note">ISL uses these details to run this event and to send you your login.</p>
        <p class="msg bad" id="formmsg" role="alert"></p>
        <button class="big" id="send">${sendLabel(e)}</button>
      </form>${go(`#/event/${e.id}`, "Back to the event", "", "plain")}`) };
  },
  joined(e) {
    const j = joined.get(e.id), wait = j.status === "waiting", nm = esc(j.name);
    return { title: wait ? "Waiting list" : "You are in", on: "home", html: page(
      `<h1>${j.already ? (wait ? "You are already on the waiting list." : "You are already registered.") : wait ? `You are on the waiting list, ${nm}.` : `You are in, ${nm}.`}</h1><p>${esc(e.name)}<br>${when(e)}<br>${placeLine(e)}</p>`,
      `${j.already ? "<p>We already have this mobile number for this event. To register another person, use their own mobile number.</p>" : ""}
      <p>${wait ? "If a place becomes free, ISL will send you a User ID and password. Use them to open your scorecard." : e.start_date && today() >= e.start_date ? "ISL will give you your User ID and password at the course. Use them to open your scorecard. If you do not have them, " + contactLink + "." : `ISL will send you a User ID and password before the event. Use them to open your scorecard. If you do not have them by the day before, ${contactLink}.`}</p>
      ${strip(e, 2, "With thanks to")}${go(`#/event/${e.id}`, "Back to the event")}`) };
  },
  watch(e) {
    const vid = youtubeId(e.youtube_url), live = vid && e.status === "live", h = live ? "Watch live" : "Watch";
    const none = e.status === "completed" ? "There is no video for this event." : e.status === "live" ? "There is no video yet. Please look again later." : `There is no video yet. The event starts on ${day(e.start_date)}.`;
    const photos = e.media.length ? `<h2>Photos</h2><div class="shots">${e.media.map((m, i) => `<figure><img loading="lazy" src="${esc(mediaUrl(m.path))}" alt="${esc(m.caption || `Photo ${i + 1} from ${e.name}`)}">${m.caption ? `<figcaption>${esc(m.caption)}</figcaption>` : ""}</figure>`).join("")}</div>` : "";
    return { title: `${h}: ${e.name}`, on: "watch", html: `<main class="wc v"><div><section class="top stack${vid ? " has-vid" : ""}"><h1>${h}</h1><p>${esc(e.name)}</p>${vid
      ? frameOf(e)
      : `<p><strong>${esc(none)}</strong></p>`}</section><div class="under">${strip(e, 7, vid ? "Video with" : "With")}</div></div>
      <section class="pad stack">${vid ? `<p><a class="link" href="https://www.youtube.com/watch?v=${vid}" target="_blank" rel="noopener">Open the video on YouTube</a></p>` : ""}${photos}${go(`#/event/${e.id}`, "See event", e.name, "plain")}${go("#/watch", "All live videos", "", "plain")}${allEvents()}</section></main>` };
  },
  /** Everything that is live now. A player's own event stands on top. */
  live() {
    const isMine = e => mine.includes(e.id), own = mine.map(id => cache.get(id)).filter(Boolean);
    const all = [...own, ...list.filter(e => e.status === "live" && !isMine(e))], on = all.filter(e => youtubeId(e.youtube_url)), without = own.filter(e => !on.includes(e));
    const more = list.filter(e => !on.some(x => x.id === e.id) && (youtubeId(e.youtube_url) || e.media.length));
    const one = (e, i) => `<article class="show${isMine(e) || on.length === 1 ? " wide" : ""}" data-show="${e.id}">${frameOf(e, i > 0)}<div class="about">${isMine(e) ? '<p class="now">Your event</p>' : ""}<h2>${esc(e.name)}</h2><p>${placeLine(e)}</p>${strip(e, 7, "Video with")}${go(`#/watch/${e.id}`, e.media.length ? "Video and photos" : "Open this video", e.name, "plain")}</div></article>`;
    return { title: on.length ? "Watch live" : "Watch", on: "watch", html: page(`<h1>${on.length ? "Watch live" : "Watch"}</h1><p>${liveCount(on.length)}</p>`,
      `${without.map(e => `<p class="msg">There is no video yet for your event, ${esc(e.name)}.</p>`).join("")}${on.length ? `<div class="shows">${on.map(one).join("")}</div>` : ""}
      ${more.length ? `<h2>${on.length ? "More to watch" : "Videos and photos from our events"}</h2><div class="morelist">${more.map(e => go(`#/watch/${e.id}`, esc(e.name), "", "plain")).join("")}</div>` : ""}${!on.length && !more.length ? "<p>Live video and photos from our events will be shown here.</p>" : ""}${allEvents()}`, "band") };
  }
};
const liveCount = n => n > 1 ? `${n} live videos right now.` : n ? "1 live video right now." : "No live video right now.";
const formNote = e => regState(e) === "full" ? "This event is full. You can join the waiting list." : regNote(e);
const sendLabel = e => regState(e) === "full" ? "Join the waiting list" : "Register";
const missing = () => ({ title: "Event not available", on: "home", html: page("<h1>This event is not available</h1><p>It may have been removed, or the link may be wrong.</p>", allEvents("")) });
const failed = r => ({ title: "Could not load", on: r.page === "watch" ? "watch" : "home", html: page("<h1>We could not load this page</h1><p>Check your internet connection, then try again.</p>", `<button class="big" id="again">Try again</button>${r.page === "home" ? "" : allEvents()}`) });
const loading = r => ({ title: "Loading", on: r.page === "watch" ? "watch" : "home", html: page("<h1>Loading</h1><p>Please wait.</p>", "") });

function view(r) {
  if (r.page === "home") return VIEWS.home();
  if (r.page === "watch" && !r.id) return VIEWS.live();
  const e = cache.get(r.id); return e ? VIEWS[r.page](e) : missing();
}

/* ---------- showing a page ---------- */
let shown = "";
function draw(v, r) {
  shown = v.html; document.body.dataset.page = r.page; document.title = `${v.title}, ISL Golf App`;
  frame(v.on, r.id, accountLink());
  main.innerHTML = v.html; $("h1", main).tabIndex = -1;
}
/** Same page, newer details: keep the keyboard position, and never restart a playing video or touch a form */
function redraw(r) {
  const v = view(r); if (v.html === shown) return;
  const form = $("#reg"), old = $(".vid", main)?.getAttribute("src");
  if (form) { const e = cache.get(r.id); if (e) { $("#places").textContent = formNote(e); if (!sending) $("#send").textContent = sendLabel(e); } return; }
  // on the page of live videos a new one joins the others, which keep playing; nothing disappears while someone watches
  if (r.page === "watch" && !r.id && old) {
    const t = document.createElement("template"); t.innerHTML = v.html;
    for (const x of t.content.querySelectorAll("[data-show]")) if (!$(`[data-show="${x.dataset.show}"]`, main)) $(".shows", main).append(x);
    $(".top p", main).textContent = liveCount($$("[data-show]", main).length); return;
  }
  if (old && v.html.includes(`src="${old}"`)) return;
  const a = document.activeElement, inside = main.contains(a), href = a?.getAttribute("href"), text = a?.textContent;
  draw(v, r);
  if (inside) (href && [...main.querySelectorAll("a")].find(x => x.getAttribute("href") === href && x.textContent === text) || $("h1", main)).focus({ preventScroll: true });
}
function parse() {
  const m = location.hash.match(/^#\/(event|register|joined|watch)\/(\d{1,9})\/?$/);
  return m ? { page: m[1], id: +m[2] } : { page: /^#\/watch\/?$/.test(location.hash) ? "watch" : "home", id: 0 };
}

/* Back and forward return to the same scroll position; a new page starts at the top. */
history.scrollRestoration = "manual";
const spots = new Map(); let key = null, keys = 0;
addEventListener("scroll", () => { if (key) spots.set(key, scrollY); }, { passive: true });

async function route(first) {
  const r = now = parse(), turn = ++visit;
  if (r.page === "joined" && !joined.has(r.id)) return location.replace(`#/event/${r.id}`);
  key = history.state?.k; if (!key) { key = `${Date.now()}.${++keys}`; history.replaceState({ k: key }, ""); }
  const y = spots.get(key) || 0;
  const show = v => { draw(v, r); scrollTo(0, y); if (first !== true) $("h1", main).focus({ preventScroll: true }); };
  const had = ready(r); let timer;
  if (had) show(view(r)); else if (first === true) draw(loading(r), r); else timer = setTimeout(() => turn === visit && show(loading(r)), 300);
  try { await load(r); if (turn !== visit) return; clearTimeout(timer); if (had) redraw(r); else show(view(r)); }
  catch (err) { clearTimeout(timer); console.warn(err); if (turn === visit && !had) show(failed(r)); }
}
async function refresh() { const r = now, turn = visit; if (!ready(r)) return; try { await load(r); if (turn === visit) redraw(r); } catch (err) { console.warn(err); } }
addEventListener("hashchange", route);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refresh(); });

/* Menu links to this same page change the route without loading everything again. */
document.addEventListener("click", ev => {
  if (ev.target.closest("#again")) return route();
  if (ev.target.closest("#out")) return void signOut().then(() => location.replace("index.html"));
  const a = ev.target.closest("a"); if (!a || ev.defaultPrevented || ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
  const m = a.getAttribute("href").match(/^(?:index\.html)?(#.*)?$/); if (!m) return;
  ev.preventDefault(); const to = m[1] || "#/";
  if ((location.hash || "#/") === to) { spots.delete(key); route(); } else location.hash = to;
});
/* A picture that cannot load leaves no broken box. */
document.addEventListener("error", ev => { const t = ev.target; if (t.tagName === "IMG" && main.contains(t)) (t.closest("figure") || t.closest(".fly") || t).remove(); }, true);

/* ---------- registration ---------- */
main.addEventListener("input", ev => { const t = ev.target; if (!t.closest("#reg") || t.name === "website") return; draft[t.name] = t.value; if (t.getAttribute("aria-invalid")) mark(t.name, ""); });
function mark(k, text) { const el = $(`#f-${k}`); $(`#e-${k}`).textContent = text; if (text) el.setAttribute("aria-invalid", "true"); else el.removeAttribute("aria-invalid"); }
/** -> text of the problem, or "" . The database checks everything again. */
const CHECK = {
  name: v => v.length < 2 ? "Enter your full name." : "",
  mobile(v) {
    if (!v) return "Enter your mobile number.";
    const d = v.replace(/\D/g, "").replace(/^0+/, ""), ok = /^[\d\s()+.-]+$/.test(v) && (v.startsWith("+") && !d.startsWith("91") ? d.length >= 8 && d.length <= 15 : /^(91)?[6-9]\d{9}$/.test(d));
    return ok ? "" : "Enter a 10 digit mobile number. For a number outside India, start with + and the country code.";
  },
  email: v => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? "" : "Enter a correct email address, or leave it empty.",
  handicap: v => !v || (/^-?\d{1,2}([.,]\d)?$/.test(v) && num(v) >= -10 && num(v) <= 54) ? "" : "Enter a handicap from -10 to 54, for example 18 or 12.4. Or leave it empty."
};
const num = v => +v.replace(",", ".");
main.addEventListener("submit", async ev => {
  ev.preventDefault(); if (sending) return;
  const form = ev.target, id = now.id, turn = visit, d = Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, v.trim().replace(/\s+/g, " ")])), say = t => { $("#formmsg", form).textContent = t; };
  draft = Object.fromEntries([...new FormData(form)].filter(([k]) => k !== "website")); say("");
  let bad = null; for (const k in CHECK) { const t = CHECK[k](d[k]); mark(k, t); if (t && !bad) bad = k; }
  if (bad) return $(`#f-${bad}`).focus();
  if (d.website) return say("We could not send your details. Please close this page, open it again and try once more.");
  const b = $("#send", form); sending = true; b.setAttribute("aria-disabled", "true"); b.textContent = "Sending, please wait";
  try {
    const { data, error } = await withLimit(sb.rpc("register_for_event", { p_city: id, p_name: d.name, p_mobile: d.mobile, p_email: d.email || null, p_handicap: d.handicap ? num(d.handicap) : null, p_gender: d.gender || null, p_club: d.club || null }), 20000);
    if (error) throw error;
    if (!["registered", "waiting"].includes(data?.status)) throw new Error("unexpected answer");
    joined.set(id, { name: d.name, status: data.status, already: !!data.already }); draft = {};
    quietUntil = Date.now() + 900;
    if (turn === visit) location.replace(`#/joined/${id}`); else refresh();
  } catch (err) {
    console.warn(err);
    // P0001: a message written for people by register_for_event
    say(err?.code === "P0001" ? err.message : "We could not send your details. Check your internet connection, then tap the button again. You will not be registered twice.");
    if (turn === visit) refresh();
  } finally { sending = false; if (b.isConnected) { b.removeAttribute("aria-disabled"); const e = cache.get(id); b.textContent = e ? sendLabel(e) : "Register"; } }
});

route(true);
