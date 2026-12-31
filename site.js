/* Shared by the public pages, the player page and the clubhouse TV: database client, dates, event details and sponsor strips. */
import { createClient } from "./vendor/supabase.js";
import { SUPABASE_URL, SUPABASE_KEY, CONTACT, KEEP } from "./config.js";
export { KEEP };
export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });

/** The signed-in person as kept in this browser, without asking the server. null when signed out */
const sessionKeys = () => Object.keys(localStorage).filter(k => k === `sb-${new URL(SUPABASE_URL).hostname.split(".")[0]}-auth-token`);
export const storedSession = () => { try { return JSON.parse(localStorage.getItem(sessionKeys()[0]))?.user || null; } catch { return null; } };
/** Signs out on this device only, also without a signal. Other phones and the clubhouse TV stay signed in. */
export async function signOut() {
  try { localStorage.removeItem(KEEP + "card"); } catch { }
  const { error } = await sb.auth.signOut({ scope: "local" }).catch(error => ({ error }));
  if (error) try { sessionKeys().forEach(k => localStorage.removeItem(k)); } catch { }
}
/** "email ISL at ..." or "call ISL on ..." with what is set in config.js, or "contact ISL". Plain text */
export const contact = !CONTACT ? "contact ISL" : CONTACT.includes("@") ? `email ISL at ${CONTACT}` : `call ISL on ${CONTACT}`;
/** The same with a link to press */
export const contactLink = !CONTACT ? contact : contact.replace(CONTACT, () => `<a class="mail" href="${CONTACT.includes("@") ? "mailto:" : "tel:"}${CONTACT.replace(/\s/g, "")}">${CONTACT}</a>`);
let renewing = null;
/** Runs a request. When the server says the sign-in is no longer valid, renews it once and tries again. -> the answer of the request */
export async function call(fn) {
  const r = await fn(); if (r?.status !== 401) return r;
  renewing ||= sb.auth.refreshSession().then(({ data, error }) => !error && !!data.session, () => false).finally(() => { renewing = null; });
  return await renewing ? fn() : r;
}
/** What stands at the right of the top bar: Sign in for visitors, Sign out for players, My page for admins */
export const isPlayer = u => /@players\.islgolf\.app$/.test(u?.email || "");
export function accountLink() { const u = storedSession(); return !u ? '<a class="ab" href="login.html">Sign in</a>' : isPlayer(u) ? '<button class="ab" id="out" type="button">Sign out</button>' : '<a class="ab" href="app.html">My page</a>'; }

export const $ = (q, el = document) => el.querySelector(q);
export const $$ = (q, el = document) => [...el.querySelectorAll(q)];
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ---------- dates ---------- */
const DAYS = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"], MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const utc = iso => new Date(iso + "T00:00:00Z");
/** "2027-01-10" -> "Sunday 10 January 2027"; short: "10 January" */
export const day = (iso, short) => { if (!iso) return "Date to be announced"; const d = utc(iso); return short ? `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` : `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
/** One date, or "10 to 12 January 2027" for events of several days */
export const dates = e => e.end_date && e.end_date !== e.start_date ? (e.start_date.slice(0, 7) === e.end_date.slice(0, 7) ? `${utc(e.start_date).getUTCDate()} to ${day(e.end_date, true)} ${e.end_date.slice(0, 4)}` : `${day(e.start_date, true)} to ${day(e.end_date, true)} ${e.end_date.slice(0, 4)}`) : day(e.start_date);
/** "07:00" -> "7:00 am"; "" when there is no time */
export const clock = t => { if (!t) return ""; const [h, m] = t.split(":"); return `${+h % 12 || 12}:${m} ${+h < 12 ? "am" : "pm"}`; };
/** Today in India, "2027-01-10". The clock and time zone of the device do not matter */
export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
/** The last day of the event has passed */
export const isOver = e => e.status === "completed" || !!e.start_date && (e.end_date || e.start_date) < today();
export const playingNow = e => e.status === "live" && !isOver(e);
export const placeLine = e => [e.course, e.city].filter(Boolean).map(esc).join(", ") || "Course to be announced";

/* ---------- events (see event_json in the database) ---------- */
export async function loadEvents() { const { data, error } = await sb.rpc("public_events"); if (error) throw error; return data || []; }
/** null when the event does not exist or is hidden */
export async function loadEvent(id) { const { data, error } = await sb.rpc("event_page", { p_city: +id }); if (error) throw error; return data; }
export const mediaUrl = path => path ? `${SUPABASE_URL}/storage/v1/object/public/event-media/${path.split("/").map(encodeURIComponent).join("/")}` : "";
/** What the registration button does: open | full | soon | closed | finished */
export const regState = e => e.status === "completed" ? "finished" : isOver(e) || e.registration === "closed" || e.registration === "not_open" && e.status === "live" ? "closed" : e.registration === "not_open" ? "soon" : e.places_left === 0 ? "full" : "open";
/** Text under the button */
export const regNote = e => ({ open: e.places_left != null ? `${e.places_left} place${e.places_left === 1 ? "" : "s"} left` : "", full: "You can still join the waiting list.", soon: !e.reg_opens_on ? "" : e.reg_opens_on > today() ? `Opens on ${day(e.reg_opens_on)}` : "Registration opens soon" }[regState(e)] || "");
/** YouTube video id from any usual link, or null */
export const youtubeId = u => { const m = String(u || "").match(/^https:\/\/(?:www\.|m\.)?(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|live\/|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})(?![\w-])/); return m ? m[1] : null; };

/* ---------- sponsors ----------
 * Places: 1 event tile, 2 "you are in", 3 scorecard top, 4 sponsored hole, 5 scorecard banner, 6 leaderboard, 7 watch, 8 finished round, 9 clubhouse TV, 10 list of all.
 * No saved choice: the sponsor list fills the places in order. A saved choice without a sponsor: the admin wants nothing there. */
export const PLACES = [
  { place: 1, name: "Event tile on Home", flyer: false, auto: 0 }, { place: 2, name: '"You are in" message', flyer: true, auto: 1 }, { place: 3, name: "Scorecard, top", flyer: true, auto: 0 },
  { place: 5, name: "Scorecard, wide banner", flyer: true, auto: 1 }, { place: 6, name: "Leaderboard", flyer: true, auto: 3 }, { place: 7, name: "Watch, below the video", flyer: true, auto: 1 },
  { place: 8, name: "Finished round picture", flyer: false, auto: 0 }, { place: 9, name: "Clubhouse TV", flyer: false, auto: 0 }];
/** -> null or { sponsor, mode, flyer } for a place; for place 4 pass the hole */
export function sponsorAt(e, place, hole = 0) {
  if (!e || !e.sponsors.length) return null;
  const x = e.sponsor_places.find(p => p.place === place && p.hole === hole), s = x && e.sponsors.find(s => s.id === x.sponsor_id);
  if (place === 4) return s ? { sponsor: s, mode: "logo" } : null;
  if (x) return s ? { sponsor: s, mode: x.mode, flyer: x.flyer } : null;
  return { sponsor: e.sponsors[PLACES.find(p => p.place === place).auto % e.sponsors.length], mode: "logo" };
}
export const logo = s => s.logo ? `<img class="lgi" src="${esc(mediaUrl(s.logo))}" alt="">` : `<i class="ini" aria-hidden="true">${esc((s.name || "?")[0].toUpperCase())}</i>`;
/** A wide logo already holds the company's name, so the name beside it is only kept for screen readers and the logo is drawn larger. */
if (typeof document !== "undefined") document.addEventListener("load", e => { const t = e.target; if (t.matches?.(".brand>.lgi")) t.parentElement.classList.toggle("wm", t.naturalWidth >= t.naturalHeight * 1.8); }, true);
export const brand = s => `<b class="brand">${logo(s)}<span>${esc(s.name)}</span></b>`;
/** The sponsor strip for a place: a logo line, or a flyer. "" when nothing should show, so no empty box is left. `text` is plain text. */
export function strip(e, place, text, { hole = 0, cls = "" } = {}) {
  const a = sponsorAt(e, place, hole); if (!a) return "";
  if (a.mode === "flyer" && a.flyer) return `<div class="sp fly ${cls}" data-place="${place}"><img src="${esc(mediaUrl(a.flyer))}" alt="${esc(a.sponsor.name)}"></div>`;
  return `<div class="sp ${cls}" data-place="${place}"><span>${esc(text ?? a.sponsor.title)}</span>${brand(a.sponsor)}</div>`;
}
/** Every sponsor of the event with its title (place 10) */
export const partners = e => e && e.sponsors.length ? `<section class="sp part" data-place="10" aria-label="Event sponsors">${e.sponsors.map(s => `<div>${s.title ? `<small>${esc(s.title)}</small>` : ""}${brand(s)}</div>`).join("")}</section>` : "";

/* ---------- page frame ---------- */
// Visitors see only what works without signing in. "wide" links show on a computer; on a phone the game is on Home.
const LINKS = [["home", "Home"], ["score", "Scorecard", "in"], ["leaders", "Leaderboard", "in"], ["watch", "Watch"], ["game", "Golf game", "wide"]];
/** Links for the menu */
export const hrefs = () => ({ home: "index.html", score: "play.html#scorecard", leaders: "play.html#leaderboard", watch: "index.html#/watch", game: "game.html" });
/** Fills <header id="top"> and <nav id="nav">. on: home | score | leaders | watch | "" */
export function frame(on, id, extra = "") {
  const h = hrefs(id), user = storedSession(), links = LINKS.filter(l => user || l[2] !== "in").map(([k, t, c]) => `<a href="${h[k]}"${user && c === "wide" ? ' class="wide"' : ""}${k === on ? ' aria-current="page"' : ""}>${t}</a>`).join("");
  $("#top").innerHTML = `<a href="index.html" class="logolink"><img class="logo" src="icons/islgolf-logo.png" alt="ISL Golf App, home"></a><nav class="desknav" aria-label="Main">${links}</nav><div class="topx">${extra}</div>`;
  $("#nav").innerHTML = links;
  if (CONTACT && !$("#contact")) $("#nav").insertAdjacentHTML("beforebegin", `<div id="contact"><p>Need help? ${contactLink[0].toUpperCase()}${contactLink.slice(1)}</p></div>`);
}
