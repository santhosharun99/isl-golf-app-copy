/* Clubhouse TV: the Overall leaderboard of one event on a big screen, for a signed-in admin or player of that event. */
import { sb, $, esc, day, dates, clock, loadEvent, strip, signOut, call } from "./site.js";
import * as G from "./scoring.js";
import { board, readField, position, prizeTag, progress, minus } from "./player-board.js";
const id = (new URLSearchParams(location.search).get("event") || "").match(/^\d{1,5}$/)?.[0], REFRESH = 30000, TURN = 12000;
let city = null, F = null, holes = [], ev = null, field = null, late = false, page = 0, shown = false;

function message(title, text, buttons = "") { shown = false; $("#tv").hidden = $("#ctl").hidden = true; $("#msg").hidden = false; $("#msg").innerHTML = `<div class="stack"><h1>${esc(title)}</h1><p>${esc(text)}</p>${buttons}<a class="big plain" href="index.html">Back to events</a></div>`; }
const signIn = () => `login.html?next=${encodeURIComponent("tv.html?event=" + id)}`;
const isNet = e => !navigator.onLine || /fetch|network|load failed|timeout|abort/i.test(e?.message || "");

async function load() {
  const { data: { session }, error: se } = await sb.auth.getSession();
  if (!session) { if (se && isNet(se)) throw se; return "signin"; }
  if (+id > 32767) return "none";
  const [c, h, d, e] = await Promise.all([
    sb.from("cities").select("id,name,status,start_date,end_date,days,start_time,venue,city,holes_count,rounds_count,handicap_method,format,phase").eq("id", id).maybeSingle(),
    sb.from("holes").select("hole,par,stroke_index").eq("city_id", id).order("hole"), call(() => sb.rpc("event_cards", { p_city: +id })), loadEvent(id).catch(() => undefined)]);
  if (!c.error && !c.data && !e) return "none"; if (/not allowed/i.test(d.error?.message || "") || (!c.error && !c.data)) return "noaccess";
  const err = c.error || h.error || d.error; if (err) throw err;
  city = c.data; F = G.normaliseFormat(city.format, city); holes = h.data.filter(x => x.hole <= city.holes_count); field = readField(d.data); if (e !== undefined) ev = e;
  return "ok";
}
let busy = false;
async function refresh() {
  if (busy) return; busy = true;
  try {
    const r = await Promise.race([load(), new Promise((_, no) => setTimeout(() => no(new Error("timeout")), 25000))]); late = false;
    if (r === "signin") message("Please sign in", "The clubhouse TV is for the admins and players of this event.", `<a class="big" href="${signIn()}">Sign in</a>`);
    else if (r === "none") message("This event is not available", "It may have been removed, or the link may be wrong. If you play in this event, sign in with the User ID for it.");
    else if (r === "noaccess") { message("You cannot open this leaderboard", "This login is not part of the event. Sign in as an admin, or as a player of this event.", '<button class="big" type="button" id="other">Sign in with another login</button>'); $("#other").onclick = async () => { await signOut(); location.replace(signIn()); }; }
    else draw();
  } catch {
    late = true;
    if (shown) draw(); else message("The leaderboard could not be loaded", "Check the internet connection. This page tries again by itself.");
  } finally { busy = false; }
}

/** The TV is seen by everyone, so a hidden leaderboard stays hidden here for admins too */
const hidden = () => field.restricted || F.lb_visibility === "hidden" || (F.lb_visibility === "final" && city.status !== "completed");
function draw() {
  const wait = !F.hcp_from_game && (city.phase || "handicap") === "handicap", hide = hidden(), finished = city.status === "completed";
  const full = board({ city, F, holes, field }), top = full.rows.length > 60 ? 50 : full.rows.length, b = { ...full, rows: full.rows.slice(0, top) }, first = b.rows.filter(r => r.pos === 1), playing = full.rows.some(r => r.sc.played), sp = strip(ev, 9, "Presented by");
  const per = sp ? 9 : 10, pages = Math.max(1, Math.ceil(b.rows.length / per)); page %= pages;
  const time = field.at.toLocaleTimeString("en-CA", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).replace(/^24/, "00"), start = clock((ev?.start_time || city.start_time || "").slice(0, 5));
  let lead = "";
  if (!finished && !playing) lead = `<div class="lead">Starts ${day(city.start_date)}${start ? `, ${start}` : ""}</div>`;
  else if (!hide && !wait && first.length) {
    const r = first[0], c = b.cells(r), many = first.length > 1, team = F.team_format && F.team_format !== "none", gross = F.basis === "gross" || F.handicap === "none" || G.overallBy(F) === "gross";
    // the number this board is ranked on
    const value = !b.strokes ? c[2] : F.scoring !== "stroke" && G.overallBy(F) === "event" || team ? `${G.metricLabel(F)} ${G.fmtMetric(F, r.sc).replace(/^-/, "\u2212")}` : gross ? `Gross ${c[0]}` : r.sc.complete ? `Net ${c[2]}` : `Net to par ${r.sc.metric > 0 ? "+" : ""}${minus(r.sc.metric)}`;
    lead = `<div class="lead">${finished ? (!r.sc.complete ? "Leader, card not finished" : many ? "Tied for first place" : "Winner") : many ? "Tied for the lead" : "Leading now"}<h2${many ? ' class="sm"' : ""}>${first.slice(0, 3).map(x => esc(x.full_name)).join("<br>")}${first.length > 3 ? `<br>and ${first.length - 3} more` : ""}</h2><b>${esc(value)}</b>${many ? "" : `<p>${r.sc.played} of ${r.sc.total} holes played</p>`}</div>`;
  }
  const cells = b.rows.map(b.cells), legend = hide || wait ? "" : ["HCP is the handicap", cells.some(c => c.some(v => String(v).startsWith("~"))) && "~ handicap still being worked out"].filter(Boolean).join("<br>");
  $(".l").innerHTML = `<h1>${esc(city.name)}</h1><p>${dates(city)}${city.venue ? `<br>${esc(city.venue)}` : ""}</p>${lead}<div class="foot">${legend ? `<p>${legend}</p>` : ""}${!hide && !wait && pages > 1 ? `<p>${top < full.rows.length ? `Top ${top} of ${full.rows.length}. ` : ""}Page ${page + 1} of ${pages}</p>` : ""}<p${late ? ' class="late"' : ""}>Last updated ${clock(time)}${late ? ". No connection right now." : ""}</p></div>`;
  $("#list").innerHTML = wait ? '<p class="big1">The handicap round is being played now. The leaderboard starts with the full game.</p>'
    : hide ? `<p class="big1">The organisers have hidden the leaderboard${F.lb_visibility === "final" ? " until the event is finished" : ""}.</p>`
    : !b.rows.length ? '<p class="big1">No players have been entered yet.</p>'
    : `<table><colgroup><col style="width:88px"><col>${b.heads.map((_, i) => `<col style="width:${b.strokes ? 104 : i === 2 ? 156 : 92}px">`).join("")}</colgroup><thead><tr><th>#</th><th>Player</th>${b.heads.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${b.rows.slice(page * per, page * per + per).map(r => { const t = prizeTag(r, { prizes: b.prizes, overall: b.overall, cat: null, finished: finished && r.sc.complete }), so = r.sc.complete ? "" : progress(r, b.strokes);
      return `<tr><td class="num">${position(r)}</td><td><div><strong>${esc(r.full_name)}</strong>${t || so ? `<div class="s">${t ? `<mark>${esc(t)}</mark>` : ""}${so ? `<small>${esc(so)}</small>` : ""}</div>` : ""}</div></td>${b.cells(r).map((v, i) => `<td>${i === 2 ? `<b>${esc(v)}</b>` : esc(v)}</td>`).join("")}</tr>`; }).join("")}</tbody></table>`;
  $("#list").style.margin = $("#list .big1") ? "auto" : ""; if ($("#sp").dataset.k !== sp) { $("#sp").dataset.k = sp; $("#sp").innerHTML = sp; }
  document.title = `${city.name}, leaderboard`; $("#msg").hidden = true; $("#tv").hidden = $("#ctl").hidden = false; if (!shown) { shown = true; wake(); } size();
}
function size() { const k = Math.min(innerWidth / 1280, innerHeight / 720); Object.assign($("#tv").style, { transform: `scale(${k})`, left: (innerWidth - 1280 * k) / 2 + "px", top: (innerHeight - 720 * k) / 2 + "px" }); }
addEventListener("resize", size);
// the buttons hide after a few seconds and come back with the mouse, a touch or the keyboard
let hideT; function wake() { $("#ctl").classList.remove("off"); clearTimeout(hideT); hideT = setTimeout(() => $("#ctl").classList.add("off"), 5000); }
for (const t of ["pointermove", "pointerdown", "keydown"]) addEventListener(t, wake);
$("#fs").addEventListener("click", () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.()?.catch(() => { }));
$("#fs").hidden = !document.documentElement.requestFullscreen;
document.addEventListener("fullscreenchange", () => { $("#fs").textContent = document.fullscreenElement ? "Close full screen" : "Full screen"; });
document.addEventListener("error", e => { if (e.target.matches?.(".lgi")) e.target.remove(); }, true);
// keep the screen on while the leaderboard is showing
const awake = () => { if (document.visibilityState === "visible") { navigator.wakeLock?.request("screen").catch(() => { }); if (id) refresh(); } };
document.addEventListener("visibilitychange", awake); addEventListener("online", () => id && refresh()); addEventListener("offline", () => { late = true; if (shown) draw(); });
if (!id) message("No event was chosen", "Open the clubhouse TV from the admin page of an event.");
else { awake(); setInterval(refresh, REFRESH); setInterval(() => { if (shown) { page++; draw(); } }, TURN); }
