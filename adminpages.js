/* Admin pages for one event: All events, Event details, Registrations, Sponsors, Sponsor places, Watch and photos.
 * Everything is saved as soon as a box is left or a button is pressed. Boxes are never redrawn while someone types:
 * only the small message under them, the preview and the row that changed are. */
import { $, $$, esc, day, dates, clock, placeLine, loadEvent as eventPage, mediaUrl, regState, regNote, youtubeId, PLACES, sponsorAt, logo, brand, strip, partners } from "./site.js";

const REG = [["not_open", "Opening soon"], ["open", "Open"], ["closed", "Closed"]], REG_TXT = { open: "Register now", full: "Join the waiting list", soon: "Opening soon", closed: "Registration closed" };
const STAGE = [["upcoming", "Upcoming"], ["live", "Playing now"], ["completed", "Finished"]];
const TITLES = ["Title sponsor", "Presenting sponsor", "Associate sponsor", "Hole sponsor", "Prize sponsor", "Banking partner", "Car partner", "Water partner", "Refreshment partner", "Hospitality partner", "Media partner"];
const MAX = 5 * 1024 * 1024, KINDS = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };
const count = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const same = (a, b) => tidy(a).toLowerCase() === tidy(b).toLowerCase(), tidy = s => String(s ?? "").trim().replace(/\s+/g, " ");
const plusHcp = v => +v < 0 ? "+" + -v : String(+v);       // better than scratch is stored below 0 and written with a plus
const tail = m => String(m || "").replace(/\D/g, "").slice(-10);

/* ---------- small building blocks ---------- */
const button = (text, act, attrs = "", cls = "") => `<button type="button" class="ab ${cls}" data-act="${act}" ${attrs}>${text}</button>`;
const note = `<p class="fs" role="status"></p>`;
let uid = 0;
const field = (label, name, value, { type = "text", attrs = "", hint = "" } = {}) => { const id = "f" + ++uid; return `<div class="fl"><label for="${id}">${label}</label><input class="in" id="${id}" type="${type}" data-f="${name}" value="${esc(value ?? "")}" ${attrs}>${hint ? `<small>${hint}</small>` : ""}${note}</div>`; };
const choice = (label, name, value, options) => `<div class="fl"><span class="flb">${label}</span><div class="ax-seg" role="group" aria-label="${esc(label)}" data-seg="${name}">${options.map(([k, t]) => `<button type="button" data-val="${k}" aria-pressed="${String(k) === String(value)}">${t}</button>`).join("")}</div>${note}</div>`;
const picker = (text, act, label, attrs = "", more = "") => `<label class="ab up">${text}<input type="file" accept="image/png,image/jpeg,image/webp" data-file="${act}" aria-label="${esc(label)}" ${attrs} ${more}></label>`;
const press = (seg, v) => $$("button", seg).forEach(b => b.setAttribute("aria-pressed", String(b.dataset.val === String(v))));

const plain = e => { const m = String(e?.message || e);
  if (/failed to fetch|networkerror|load failed|network request/i.test(m)) return "The connection failed. Check your internet and try again.";
  if (/jwt|not authenticated/i.test(m)) return "You are signed out. Sign in again.";
  if (e?.code === "PGRST116" || /0 rows/.test(m)) return "It no longer exists, or your account may not change it. Load the page again.";
  return m; };
class Stop extends Error {}                    // a wrong value or a cancelled question: show the message as it is

/* Saves run one after the other, so a fast second change can never be overtaken by the first. */
let line = Promise.resolve(), waiting = 0;
const queue = fn => { waiting++; const p = line.then(fn); line = p.then(() => {}, () => {}).then(() => { waiting--; }); return p; };
addEventListener("beforeunload", e => { if (waiting) e.preventDefault(); });

export function adminPages(app) {
  const { S, sb, toast, cityById, playersIn } = app;
  const here = (view, id) => S.view === view && S.cur === id;
  const say = (el, text, kind = "", again) => { if (!el) return; el.className = "fs " + kind; el.textContent = text; if (again) { const b = document.createElement("button"); b.type = "button"; b.className = "lk"; b.textContent = "Try again"; b.onclick = again; el.append(" ", b); } };
  /** Runs one save and shows Saving, Saved or what went wrong. true when it worked. */
  async function save(el, fn, done = "Saved") {
    say(el, "Saving");
    try { const r = await queue(fn); say(el, typeof r === "string" ? r : done, "ok"); return true; }
    catch (e) { if (e instanceof Stop) say(el, e.message, "bad"); else { console.error(e); say(el, `Not saved. ${plain(e)}`, "bad", () => save(el, fn, done)); }
      if (!el?.isConnected) toast(`Not saved. ${plain(e)}`); return false; }
  }
  const one = async q => { const { data, error } = await q.select().single(); if (error) throw error; return data; };
  const must = async q => { const { data, error, count: n } = await q; if (error) throw error; return data ?? n; };
  /** Places taken, the same rule as the database: the player list, plus registered people who are not in it (by mobile or name). */
  const takenOf = (regs, players) => players.length + regs.filter(r => r.status === "registered" && !players.some(p => same(p.full_name, r.full_name) || (tail(r.mobile) && tail(p.mobile) === tail(r.mobile)))).length;
  const patchCity = async (id, patch) => { await one(sb.from("cities").update(patch).eq("id", id)); Object.assign(cityById(id), patch); };
  async function rowsOf(table, id, cols = "*") { const out = []; for (let i = 0; ; i += 1000) { const d = await must(sb.from(table).select(cols).eq("city_id", id).order("id").range(i, i + 999)); out.push(...d); if (d.length < 1000) return out; } }
  const failed = (v, e) => { console.error(e); v.innerHTML = `<h1>This page did not load</h1><p class="bad">${esc(plain(e))}</p><div class="bs">${button("Try again", "reload", "", "go")}</div>`; $("[data-act]", v).onclick = () => app.route(); };
  /** Draws a page of the chosen event. `draw` gets a fresh copy of the event. Ignored when the person has moved on. */
  const page = (view, title, draw) => async () => {
    const v = $("#v-" + view), id = S.cur, c = cityById(id);
    if (!c) { v.innerHTML = `<h1>${title}</h1><p>There are no events yet. Add one first.</p><div class="bs"><a class="ab go" href="#events">Go to All events</a></div>`; return; }
    if (v.dataset.id !== String(id)) v.innerHTML = `<h1>${title}</h1><p>Loading</p>`;
    try { await line; const [e, extra, now] = await Promise.all([eventPage(id), draw.load?.(id), must(sb.from("cities").select("*").eq("id", id).single())]); if (!here(view, id)) return;
      Object.assign(c, now); app.paintShell();      // another admin may have changed it
      if (!e) throw new Error("This event was not found.");
      // a new inner box each time, so old listeners go away with the old content
      const box = document.createElement("div"); v.dataset.id = id; draw(box, e, c, extra); v.replaceChildren(box); }
    catch (x) { if (here(view, id)) failed(v, x); }
  };

  /* ---------- pictures ---------- */
  /** Checks a chosen picture by its content, not its name. -> { file, ext, type, w, h } */
  async function readPicture(file) {
    if (file.size > MAX) throw new Stop(`This picture is ${(file.size / 1048576).toFixed(1)} MB. The limit is 5 MB. Choose a smaller one.`);
    const b = new Uint8Array(await file.slice(0, 12).arrayBuffer()), txt = String.fromCharCode(...b);
    const ext = txt.startsWith("\x89PNG\r\n\x1a\n") ? "png" : b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF ? "jpg" : txt.startsWith("RIFF") && txt.slice(8) === "WEBP" ? "webp" : null;
    if (!ext) throw new Stop("This is not a PNG, JPG or WebP picture. Choose another file.");
    const url = URL.createObjectURL(new Blob([file], { type: KINDS[ext] }));
    try { const im = new Image(); im.src = url; await im.decode(); return { file, ext, type: KINDS[ext], w: im.naturalWidth, h: im.naturalHeight }; }
    catch { throw new Stop("This picture is damaged and cannot be opened. Choose another file."); }
    finally { URL.revokeObjectURL(url); }
  }
  const newId = () => crypto.randomUUID ? crypto.randomUUID() : [...crypto.getRandomValues(new Uint8Array(16))].map((x, i) => (i === 4 || i === 6 || i === 8 || i === 10 ? "-" : "") + x.toString(16).padStart(2, "0")).join("");
  /** Uploads, then lets `use(path)` store the path. If that fails the uploaded file is taken away again. */
  async function putPicture(id, pic, use) {
    const path = `${id}/${newId()}.${pic.ext}`;
    const { error } = await sb.storage.from("event-media").upload(path, pic.file, { contentType: pic.type, cacheControl: "31536000", upsert: false }); if (error) throw error;
    try { return await use(path); } catch (e) { await sb.storage.from("event-media").remove([path]); throw e; }
  }
  /** Deletes files that no sponsor, place or photo uses any more. A failure only leaves an unused file behind. */
  async function dropFiles(...paths) {
    for (const p of paths.filter(Boolean)) try {
      const used = await Promise.all([["event_sponsors", "logo_path"], ["sponsor_places", "flyer_path"], ["event_media", "path"]].map(([t, k]) => must(sb.from(t).select(k).eq(k, p).limit(1))));
      if (!used.some(x => x.length)) await must(sb.storage.from("event-media").remove([p]));
    } catch (e) { console.warn("File not removed", e); }
  }

  /* ---------- the tile on Home ---------- */
  function tile(e) {
    const main = sponsorAt(e, 1), more = main ? e.sponsors.filter(s => s !== main.sponsor) : [], st = regState(e), btn = (t, off, plainer) => `<span class="big ${off ? "off" : ""} ${plainer ? "plain" : ""}">${t}</span>`;
    return `<article class="tile"><h3>${esc(e.name || "Event name")}</h3><p>${dates(e)}<br>${placeLine(e)}</p>${main ? strip(e, 1, main.sponsor.title || "Sponsor") : ""}${more.length ? `<div class="also"><span>With</span>${more.map(brand).join("")}</div>` : ""}
      <div class="tgo">${(st === "finished" ? "" : btn(REG_TXT[st], st === "soon" || st === "closed") + (regNote(e) ? `<small>${st === "full" ? "This event is full. " : ""}${regNote(e)}</small>` : "")) + btn("See event", 0, 1)}</div></article>`;
  }

  const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }), overText = "The last day has passed. Set the stage to Finished on Event details.";

  /* ================= All events ================= */
  async function events() {
    const v = $("#v-events"); if (!v.innerHTML) v.innerHTML = "<h1>All events</h1><p>Loading</p>";
    let sp, rg, cs;
    try { await line; [sp, rg, cs] = await Promise.all([app.selectAll("event_sponsors", "id,city_id", "id"), app.selectAll("registrations", "id,city_id,status,full_name,mobile", "id"), app.selectAll("cities", "*", "id")]); } catch (x) { if (S.view === "events") failed(v, x); return; }
    if (S.view !== "events") return;
    cs.forEach(x => { const c = cityById(x.id); if (c) Object.assign(c, x); }); app.paintShell();
    const setup = c => { if (c.status === "completed") return ""; if (c.scoring_open) return "Scoring is open."; if (app.started(c)) return "Scoring is paused."; const r = app.readiness(c), n = r.filter(x => x[1]).length; return n === r.length ? "Ready to start." : `Setup: ${n} of ${r.length} steps done.`; };
    const over = c => c.status !== "completed" && (c.end_date || c.start_date) < today() ? `<p class="bad">${overText}</p>` : "";
    const homeText = c => c.show_home ? "On the Home page." : "<em>Not on the Home page.</em>";
    const row = c => { const s = sp.filter(x => x.city_id === c.id).length, mine = rg.filter(x => x.city_id === c.id), reg = mine.filter(x => x.status === "registered").length, wait = mine.filter(x => x.status === "waiting").length, e = { ...c, course: c.venue };
      return `<div class="er" data-id="${c.id}"><div><h3>${esc(c.name)}</h3><p>${dates(e)}. ${placeLine(e)}</p>
        <p>${s ? count(s, "sponsor") : "No sponsors yet"}. ${count(playersIn(c.id).length, "player")}. ${count(reg, "registration")}${wait ? `, ${wait} waiting` : ""}.${c.places ? ` ${takenOf(mine, playersIn(c.id))} of ${c.places} places taken.` : ""}</p>${over(c)}
        <p>${setup(c)} <span data-home>${homeText(c)}</span></p></div>
        <div>${c.status === "completed" ? "" : choice("Registration", "reg", c.registration_status, REG)}<div class="bs">${button("Edit event", "edit", `aria-label="Edit ${esc(c.name)}"`)}${button(c.show_home ? "Remove from Home" : "Show on Home", "home", `aria-label="${c.show_home ? "Remove from Home" : "Show on Home"}: ${esc(c.name)}"`)}</div>${c.status === "completed" ? note : ""}</div></div>`; };
    const L = app.legs().slice().sort((a, b) => a.status === "completed" ? b.start_date.localeCompare(a.start_date) : a.start_date.localeCompare(b.start_date));
    const box = document.createElement("div");
    box.innerHTML = `<div class="ah"><h1>All events</h1>${button("+ Add event", "add", "", "go")}</div><p>Players see these events on the Home page. You can change registration here with one press.</p>
      ${["live", "upcoming", "completed"].map(st => { const l = L.filter(c => c.status === st); return l.length ? `<h2>${STAGE.find(x => x[0] === st)[1]}</h2>${l.map(row).join("")}` : ""; }).join("") || "<p><strong>No events yet.</strong> Press Add event to make the first one.</p>"}
      <p class="nt">Removing an event from Home only takes its tile away. Its players, scores and results are kept.</p>
      <p><a href="#dashboard">Event cards and photo storage</a>: leaders of each event, setup steps, and deleting scorecard photos.</p>`;
    box.onclick = ev => { const b = ev.target.closest("button"); if (!b) return; const r = b.closest(".er"), c = r && cityById(+r.dataset.id), st = r && $(".fs", r);
      if (b.dataset.act === "add") app.openTournament(null, "details");
      else if (b.dataset.act === "edit") { if (app.pickEvent(c.id)) location.hash = "details"; }
      else if (b.dataset.act === "home") save(st, () => patchCity(c.id, { show_home: !c.show_home })).then(ok => { if (!ok) return; const t = c.show_home ? "Remove from Home" : "Show on Home"; b.textContent = t; b.setAttribute("aria-label", `${t}: ${c.name}`); $("[data-home]", r).innerHTML = homeText(c);
        say(st, c.show_home ? "Saved. It is on the Home page now." : "Saved. It is off the Home page. Players and scores are kept.", "ok"); });
      else if (b.dataset.val) setReg(b, c); };
    v.replaceChildren(box);
  }
  function setReg(b, c, after) { const seg = b.parentElement, was = c.registration_status, to = b.dataset.val; press(seg, to);
    return save($(".fs", seg.parentElement), () => patchCity(c.id, { registration_status: to })).then(ok => { press(seg, c.registration_status); if (ok && was !== to) after?.(); return ok; }); }

  /* ================= Event details ================= */
  function details(box, e, c, regs) {
    const id = c.id, taken = takenOf(regs, playersIn(id));
    box.innerHTML = `<h1>Event details</h1>${S.newEvent === id ? `<section class="card2" data-next><h2>Your event is made. What to do next</h2><ol><li>Check the details on this page.</li><li><a href="#setup">Course and format</a>: choose the format and fill in the course card.</li><li><a href="#sponsors">Sponsors</a>: add them, with their logos.</li><li>Open registration, with the button on this page.</li><li>Show the event on the Home page, with the button on this page.</li></ol><div class="bs">${button("Hide this list", "gotit")}</div></section>` : ""}<div class="two2"><div class="form">
      ${field("Event name", "name", c.name, { attrs: 'maxlength="80" required' })}
      <div class="f2">${field("Start date", "start_date", c.start_date, { type: "date", attrs: "required" })}${field("Number of days", "days", c.days || 1, { type: "number", attrs: 'min="1" max="30" inputmode="numeric"' })}</div>
      <div class="f2">${field("Start time", "start_time", (c.start_time || "").slice(0, 5), { type: "time" })}${field("Number of places", "places", c.places, { type: "number", attrs: 'min="1" max="1000" inputmode="numeric"', hint: "Leave empty for no limit." })}</div>
      <div class="f2">${field("Golf course", "venue", c.venue, { attrs: 'maxlength="120" list="courseList" autocomplete="off"', hint: "A course used before fills in its own scorecard." })}${field("City", "city", c.city, { attrs: 'maxlength="60"' })}</div>
      ${choice("Registration", "reg", c.registration_status, REG)}
      <div data-opens ${c.registration_status === "not_open" ? "" : "hidden"}>${field("Registration opens on", "reg_opens_on", c.reg_opens_on, { type: "date", hint: "Players see this date. You still open registration yourself on that day." })}</div>
      ${choice("Stage of the event", "stage", c.status, STAGE)}
      <p class="bad" data-over></p><p class="nt" data-score></p>
      ${choice("Home page", "home", c.show_home ? 1 : 0, [[1, "Shown"], [0, "Hidden"]])}
      </div><div class="side"><h2>How players see it on Home</h2><div class="pvw" data-pv inert></div><p class="nt" data-hid></p></div></div>
      <section class="danger" aria-label="Delete event"><h2>Delete this event</h2><p>To take a finished event off the Home page, choose Hidden above. Deleting erases it for good.</p><div data-del>${button("Delete event", "del", "", "red")}</div></section>`;
    let shown = { ...e };
    const preview = () => { $("[data-over]", box).textContent = c.status !== "completed" && (c.end_date || c.start_date) < today() ? overText.replace(" on Event details", "") : ""; $("[data-pv]", box).innerHTML = tile(shown); $("[data-hid]", box).textContent = c.show_home ? "" : "This event is hidden, so this tile is not on the Home page now.";
      $("[data-score]", box).innerHTML = c.status === "completed" ? "Score entry is closed. Results stay visible to players." : `${c.scoring_open ? "Score entry is open." : "Score entry is closed."} You start or pause it on <a href="#setup">Course and format</a>.`; };
    const fresh = async () => { if (!here("details", id)) return; app.paintShell(); try { shown = await eventPage(id) || shown; } catch (x) { console.warn(x); } if (box.isConnected) preview(); };
    preview(); askNow(box, c);
    const base = more => ({ name: c.name, venue: c.venue, start_date: c.start_date, end_date: c.end_date, days: app.nDays(c), ...more });
    const saveBase = async more => { let r; try { r = await app.saveTournamentDetails(id, base(more)); } catch (x) { throw x.message === "Cancelled" ? new Stop("Not changed.") : x; }
      return r.groupsRemoved ? "Saved. Groups of the removed days were deleted. Make them again on Groups and start holes." : r.course ? `Saved. The scorecard was filled in from ${r.course}.` : "Saved"; };
    const whole = (v, lo, hi, what) => { const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) throw new Stop(`${what} must be a whole number from ${lo} to ${hi}.`); return n; };
    const set = {
      name: v => { v = tidy(v); if (!v) throw new Stop("Type a name for the event. The old name is kept."); return saveBase({ name: v }); },
      start_date: v => { if (!v) throw new Stop("Choose a start date. The old date is kept."); return saveBase({ start_date: v, end_date: app.plusDays(v, app.nDays(c) - 1) }); },
      days: v => { const n = whole(v, 1, 30, "Number of days"); return saveBase({ days: n, end_date: app.plusDays(c.start_date, n - 1) }); },
      venue: v => saveBase({ venue: app.cleanVenue(v) }),
      city: v => patchCity(id, { city: tidy(v) || null }), start_time: v => patchCity(id, { start_time: v || null }), reg_opens_on: v => patchCity(id, { reg_opens_on: v || null }),
      places: async v => { const n = v === "" ? null : whole(v, 1, 1000, "Number of places"); await patchCity(id, { places: n }); if (n && taken > n) return `Saved. ${taken} people already have a place, which is more than ${n}.`; } };
    const back = { days: () => c.days || 1, start_time: () => (c.start_time || "").slice(0, 5) };
    box.addEventListener("change", ev => { const t = ev.target, f = t.dataset.f; if (!f) return; const el = $(".fs", t.closest(".fl")), typed = t.value;
      if (t.validity.badInput) return say(el, "This is not a complete value. Type it again.", "bad");
      save(el, async () => set[f](typed)).then(ok => { if (t.value === typed && (ok || /^Not changed/.test(el.textContent))) t.value = back[f] ? back[f]() : c[f] ?? ""; if (ok) fresh(); }); });
    box.addEventListener("input", ev => { const t = ev.target, k = { name: "name", city: "city", venue: "course" }[t.dataset.f]; if (k) { shown = { ...shown, [k]: t.value.trim() }; preview(); } else if (t.name === "sure") $('[data-act="erase"]', box).disabled = !same(t.value, c.name); });
    box.addEventListener("click", async ev => { const b = ev.target.closest("button"); if (!b) return; const seg = b.closest("[data-seg]"), k = seg?.dataset.seg, val = b.dataset.val;
      if (k === "reg") { const ok = await setReg(b, c, fresh); $("[data-opens]", box).hidden = c.registration_status !== "not_open"; return ok; }
      if (k === "home") { press(seg, val); await save($(".fs", seg.parentElement), () => patchCity(id, { show_home: val === "1" })); press(seg, c.show_home ? 1 : 0); fresh(); }
      if (k === "stage" && val !== c.status) { const patch = { status: val }, el = $(".fs", seg.parentElement);
        if (val === "live" && app.openSteps(c).length) return say(el, app.notReady(c), "bad");
        if (val !== "live" && c.scoring_open) { if (!confirm(val === "completed" ? `Mark ${c.name} as finished? Players cannot enter scores after this. All scores are kept.` : `Set ${c.name} back to upcoming? Score entry closes. All scores are kept.`)) return; patch.scoring_open = false; }
        press(seg, val); await save(el, () => patchCity(id, patch)); press(seg, c.status); fresh(); }
      if (b.dataset.act === "gotit") { S.newEvent = null; b.closest("[data-next]").remove(); }
      if (b.dataset.act === "del") askDelete($("[data-del]", box), c);
      if (b.dataset.act === "keep") { $("[data-del]", box).innerHTML = button("Delete event", "del", "", "red"); $('[data-act="del"]', box).focus(); }
      if (b.dataset.act === "erase") erase($("[data-del]", box), c); });
  }
  const askNow = (box, c) => { if (S.askDelete !== c.id) return; S.askDelete = null; const el = $("[data-del]", box); setTimeout(async () => { await askDelete(el, c); el.scrollIntoView({ block: "center" }); }); };
  details.load = id => rowsOf("registrations", id, "id,status,full_name,mobile");
  async function askDelete(el, c) {
    el.innerHTML = "<p>Counting what would be erased</p>";
    try {
      const [cards, players, regs, sp] = await Promise.all([must(sb.rpc("event_cards", { p_city: c.id })), rowsOf("participants", c.id, "id"), rowsOf("registrations", c.id, "id"), rowsOf("event_sponsors", c.id, "id")]);
      const holes = (cards.scores || []).length, who = new Set((cards.scores || []).map(x => x[0])).size;
      el.innerHTML = `<p class="bad">${c.status === "live" ? "This event is being played now. " : ""}Deleting erases ${esc(c.name)} with ${count(players.length, "player")}, ${count(holes, "hole score")} from ${count(who, "player")}, ${count(regs.length, "registration")} and ${count(sp.length, "sponsor")}, and the photos of its paper cards. This cannot be undone.</p>
        <div class="fl"><label for="delName">To delete it, type the event name: <b>${esc(c.name)}</b></label><input class="in" id="delName" name="sure" autocomplete="off"></div><div class="bs">${button("Delete for good", "erase", "disabled", "red full")}${button("Keep the event", "keep")}</div>${note}`;
      $("#delName").focus();
    } catch (e) { el.innerHTML = `<p class="bad">${esc(plain(e))} Nothing was deleted.</p>${button("Delete event", "del", "", "red")}`; }
  }
  async function erase(el, c) {
    if (!same($("#delName").value, c.name)) return; $$("button", el).forEach(b => b.disabled = true);
    const ok = await save($(".fs", el), async () => { await one(sb.from("cities").delete().eq("id", c.id)); });
    if (!ok) { $$("button", el).forEach(b => b.disabled = false); return; }
    for (const bucket of ["event-media", "scorecards"]) try { for (;;) { const l = await must(sb.storage.from(bucket).list(String(c.id), { limit: 100 })); if (!l.length) break; if (!(await must(sb.storage.from(bucket).remove(l.map(f => `${c.id}/${f.name}`)))).length) break; } } catch (e) { console.warn("Pictures not removed", e); }
    app.forgetEvent(c.id); toast(`${c.name} was deleted`); location.hash = "events";
  }

  /* ================= Registrations ================= */
  /** A new password for a player, for the box that edits one player. */
  const pick = (chars, n) => { let s = ""; while (s.length < n) for (const x of crypto.getRandomValues(new Uint8Array(32))) if (x < 256 - 256 % chars.length && s.length < n) s += chars[x % chars.length]; return s; };
  const password = () => { let p; do p = pick("abcdefghjkmnpqrstuvwxyz23456789", 9); while (!/[a-z]/.test(p) || !/\d/.test(p)); return p; };
  /** Registrations are a table of their own. Nothing here reads into or writes to the player list: ISL makes the User IDs and imports its own file on Players. */
  function registrations(box, e, c, regs) {
    const id = c.id, players = playersIn(id), LABEL = { registered: "Registered", waiting: "Waiting list", cancelled: "Removed" }; let filter = "all", query = "";
    box.innerHTML = `<h1>Registrations</h1>${choice("Registration", "reg", c.registration_status, REG)}<div class="stats" data-stats></div><p data-wait role="status"></p>
      <div class="bs find"><div class="fl"><label for="rgFind">Search</label><input class="in" type="search" id="rgFind" placeholder="Name, mobile, email or club" autocomplete="off"></div>
        <div class="fl"><label for="rgShow">Show</label><select class="in" id="rgShow"><option value="all">Registered and waiting</option><option value="registered">Registered only</option><option value="waiting">Waiting list only</option><option value="cancelled">Removed people</option></select></div></div>
      <div data-file><div class="bs">${button("Download Excel", "xlsx", "", "go")}</div>${note}</div><p class="nt">The file has everyone in the list you chose under Show, with everything they entered. These people are not in the player list. You add players yourself on the Players page.</p>
      <p data-count role="status"></p><p data-said role="status"></p><div data-list></div>`;
    const on = st => regs.filter(r => r.status === st), left = () => c.places ? Math.max(0, c.places - takenOf(regs, players)) : null;
    const inList = () => regs.filter(r => filter === "all" ? r.status !== "cancelled" : r.status === filter);
    const when = (r, o) => new Date(r.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", ...o }), hcp = r => r.handicap == null ? "" : plusHcp(r.handicap), sex = r => ({ M: "Male", F: "Female" })[r.gender] || "";
    const row = r => { const cell = (h, x) => `<td data-h="${h}"${x ? "" : ' class="none"'}>${x || "Not given"}</td>`;
      return `<tr data-r="${r.id}"><th scope="row">${esc(r.full_name)}</th><td data-h="Status"><select class="in" data-st aria-label="Status of ${esc(r.full_name)}">${Object.entries(LABEL).map(([k, t]) => `<option value="${k}" ${r.status === k ? "selected" : ""}>${t}</option>`).join("")}</select>${r.status === "waiting" ? `<span class="nt">Number ${on("waiting").findIndex(x => x.id === r.id) + 1} in line</span>` : ""}</td>${cell("Mobile", esc(r.mobile))}${cell("Email", esc(r.email || ""))}${cell("Handicap", hcp(r))}${cell("Gender", sex(r))}${cell("Home club", esc(r.home_club || ""))}${cell("Signed up on", when(r, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }))}</tr>`; };
    const draw = () => {
      const l = left(); $("[data-stats]", box).innerHTML = [[on("registered").length, "Registered"], [l == null ? "No limit" : l, "Places left"], [on("waiting").length, "Waiting list"]].map(([n, t]) => `<div><b class="num ${typeof n === "string" ? "w" : ""}">${n}</b><span>${t}</span></div>`).join("");
      const w = on("waiting").length; $("[data-wait]", box).textContent = !w ? "" : l === 0 ? `All places are taken and ${count(w, "person is", "people are")} waiting. When a place becomes free, you choose who gets it.` : `${count(w, "person is", "people are")} waiting. ${l ? `The ${l === 1 ? "free place does" : `${l} free places do`} not fill by ${l === 1 ? "itself" : "themselves"}. ` : ""}To give somebody a place, change their status to Registered. ${l == null ? "" : "Until then, new people join the waiting list behind them."}`;
      const q = query.trim().toLowerCase(), qd = q.replace(/\D/g, ""), shown = inList().filter(r => !q || [r.full_name, r.email, r.home_club, r.mobile].some(x => String(x || "").toLowerCase().includes(q)) || (qd.length > 3 && tail(r.mobile).includes(qd))).sort((a, b) => filter === "waiting" ? a.id - b.id : b.id - a.id);
      $("[data-count]", box).textContent = shown.length ? `${count(shown.length, "person", "people")} in this list.` : q ? "Nobody matches this search." : filter === "all" ? "No registrations yet." : "Nobody in this list.";
      $("[data-list]", box).innerHTML = shown.length ? `<div class="rgw" tabindex="0" role="region" aria-label="Registrations"><table class="rgt"><thead><tr>${["Name", "Status", "Mobile", "Email", "Handicap", "Gender", "Home club", "Signed up on"].map(h => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${shown.map(row).join("")}</tbody></table></div>` : "";
    };
    draw();
    box.addEventListener("input", ev => { if (ev.target.id === "rgFind") { query = ev.target.value; draw(); } });
    box.addEventListener("click", ev => { const b = ev.target.closest("button"); if (!b) return; if (b.dataset.val) return setReg(b, c); if (b.dataset.act === "xlsx") return download(b); });
    box.addEventListener("change", async ev => {
      if (ev.target.id === "rgShow") { filter = ev.target.value; return draw(); }
      if (!ev.target.matches("[data-st]")) return;
      const sel = ev.target, r = regs.find(x => x.id === +sel.closest("[data-r]").dataset.r), to = sel.value, said = $("[data-said]", box), back = () => { sel.value = r.status; };
      if (to === "cancelled" && !confirm(`Remove ${r.full_name} from the registrations? You can find them again under Removed people.`)) return back();
      if (to === "registered" && left() === 0 && !confirm(`All ${c.places} places are taken. Give ${r.full_name} a place anyway?`)) return back();
      sel.disabled = true; said.className = ""; said.textContent = "Saving";
      try { Object.assign(r, await one(sb.from("registrations").update({ status: to }).eq("id", r.id).eq("city_id", id))); }
      catch (x) { if (x.code !== "23505") console.error(x); sel.disabled = false; back(); said.className = "bad"; said.textContent = x.code === "23505" ? `${r.full_name} has registered again with this mobile number. Use the newer registration.` : `Not saved. ${plain(x)}`; return; }
      if (!box.isConnected) return; draw(); said.textContent = `Saved. ${r.full_name} ${{ registered: "has a place", waiting: "is on the waiting list", cancelled: "was removed" }[to]}.`;
      ($(`[data-r="${r.id}"] select`, box) || $("#rgShow", box)).focus({ preventScroll: true }); });

    async function download(b) {
      const el = $("[data-file] .fs", box); b.disabled = true; say(el, "Making the file");
      try {
        const [XLSX, now] = await Promise.all([import("./vendor/xlsx.js"), rowsOf("registrations", id)]);
        regs.splice(0, regs.length, ...now); if (box.isConnected) draw();
        const list = inList().sort((a, b) => a.id - b.id); if (!list.length) return say(el, "Nobody is in this list. There is nothing to download.", "bad");
        // Cells people typed are plain text ("@"), so nothing can run as a formula. Separators the player import could mistake for columns become spaces.
        const cols = [["No.", 6], ["Full name", 28], ["Mobile", 18], ["Email", 32], ["Handicap", 11], ["Gender", 10], ["Home club", 28], ["Status", 14], ["Registered on", 20]];
        const rows = list.map((r, i) => [i + 1, r.full_name, r.mobile, r.email, r.handicap == null ? "" : +r.handicap, sex(r), r.home_club, LABEL[r.status], when(r, { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).replace(",", "")]);
        const ws = { "!ref": XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: cols.length - 1 } }), "!cols": cols.map(x => ({ wch: x[1] })) };
        [cols.map(x => x[0]), ...rows].forEach((row, r) => row.forEach((x, k) => { ws[XLSX.utils.encode_cell({ r, c: k })] = typeof x === "number" ? { t: "n", v: x } : { t: "s", v: String(x ?? "").replace(/[\s;|]+/g, " ").trim(), z: "@" }; }));
        const wb = { SheetNames: ["Registrations"], Sheets: { Registrations: ws } }, a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([XLSX.write(wb, { type: "array", bookType: "xlsx" })], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
        a.download = `Registrations - ${c.name.replace(/[^\p{L}\p{N} ._-]+/gu, " ").trim() || "event"}.xlsx`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        say(el, `Downloaded ${count(list.length, "person", "people")}.`, "ok");
      } catch (x) { console.error(x); say(el, `The file was not made. ${plain(x)}`, "bad"); } finally { b.disabled = false; }
    }
  }
  registrations.load = id => rowsOf("registrations", id);

  /* ================= Sponsors ================= */
  function sponsors(box, e, c) {
    const id = c.id; let list = e.sponsors.slice();
    const row = s => `<div class="sr" data-s="${s?.id || ""}"><div class="lgb" data-logo>${s ? logo(s) : ""}</div><div class="f2">${field("Sponsor name", "name", s?.name, { attrs: 'maxlength="60" autocomplete="off"' })}${field("Sponsor title", "title", s?.title, { attrs: 'maxlength="60" list="spTitles" autocomplete="off"' })}</div>
      <div class="bs">${picker(s?.logo ? "Change logo" : "Add logo", "logo", s ? `Logo of ${s.name}` : "Logo of the new sponsor")}${button("Move up", "up")}${button("Move down", "down")}${button("Remove", "del")}</div></div>`;
    box.innerHTML = `<div class="ah"><h1>Sponsors</h1>${button("+ Add sponsor", "add", "", "go")}</div><p>These sponsors belong to ${esc(c.name)} only. The first one is the main sponsor on its Home tile.</p>
      <p data-none ${list.length ? "hidden" : ""}><strong>No sponsors yet.</strong> Sponsor places stay hidden until you add one.</p><div data-rows>${list.map(row).join("")}</div>
      <datalist id="spTitles">${TITLES.map(t => `<option value="${t}">`).join("")}</datalist><p class="nt">Pick a title from the list or type your own. Logos: PNG, JPG or WebP up to 5 MB. A PNG with a clear background, at least 600 pixels wide, looks best.</p>
      <div class="bs"><a class="ab" href="#places">Next: choose where they show</a></div><h2>How players see them</h2><div class="pvs"><div class="pvw" data-pv inert></div><div class="pvw" data-pp inert></div></div>`;
    const rowsEl = $("[data-rows]", box), sOf = el => list.find(s => s.id === +el.dataset.s);
    const tidyUp = () => { const R = [...rowsEl.children], n = R.filter(x => x.dataset.s); R.forEach(r => { const i = n.indexOf(r); $('[data-act="up"]', r).hidden = i < 1; $('[data-act="down"]', r).hidden = i < 0 || i === n.length - 1; }); $("[data-none]", box).hidden = !!R.length;
      $("[data-pv]", box).innerHTML = tile({ ...e, sponsors: list }); $("[data-pp]", box).innerHTML = partners({ ...e, sponsors: list }) || ""; };
    const statusOf = (el, f) => $(".fs", $(`[data-f="${f}"]`, el).closest(".fl"));
    tidyUp();
    const label = el => { const s = sOf(el); if (!s) return; $("[data-file]", el).setAttribute("aria-label", `Logo of ${s.name}`); $$("[data-act]", el).forEach(b => b.setAttribute("aria-label", `${b.textContent}: ${s.name}`)); };
    [...rowsEl.children].forEach(label);
    const change = async (el, f, v) => { v = tidy(v); let s = sOf(el);
      if (f === "name" && !v) throw new Stop(s ? "Type a name. The old name is kept." : "Type the sponsor name to save this sponsor.");
      if (!s) { if (f !== "name") throw new Stop("Type the sponsor name first. Then everything is saved.");
        const d = await one(sb.from("event_sponsors").insert({ city_id: id, name: v, title: tidy($('[data-f="title"]', el).value), sort: Math.max(-1, ...list.map(x => x.sort ?? 0)) + 1 }));
        s = { id: d.id, name: d.name, title: d.title, logo: null, sort: d.sort }; list.push(s); el.dataset.s = d.id; const t = statusOf(el, "title"); if (t.classList.contains("bad")) say(t, ""); $("[data-logo]", el).innerHTML = logo(s); }
      else { await one(sb.from("event_sponsors").update({ [f]: v }).eq("id", s.id)); s[f] = v; if (!s.logo) $("[data-logo]", el).innerHTML = logo(s); }
      label(el); tidyUp(); };
    // the page copy has no sort numbers; keep the order that is on screen
    list.forEach((s, i) => { s.sort = i; });
    const saveOrder = async () => { for (const [i, s] of list.entries()) await one(sb.from("event_sponsors").update({ sort: i }).eq("id", s.id)); list.forEach((s, i) => { s.sort = i; }); };
    if (list.length) queue(async () => { const d = await must(sb.from("event_sponsors").select("id,sort").eq("city_id", id)); list.forEach(s => { s.sort = d.find(x => x.id === s.id)?.sort ?? s.sort; }); }).catch(console.warn);
    box.addEventListener("change", ev => { const t = ev.target, el = t.closest(".sr"); if (!el) return;
      if (t.dataset.f) { const typed = t.value; save($(".fs", t.closest(".fl")), () => change(el, t.dataset.f, typed)).then(ok => { if (ok && t.value === typed) t.value = tidy(typed); }); return; }
      const file = t.files?.[0]; if (!file) return; t.value = "";
      save(statusOf(el, "name"), async () => { const s = sOf(el); if (!s) throw new Stop("Type the sponsor name first. Then add the logo."); const pic = await readPicture(file), was = s.logo;
        await putPicture(id, pic, async path => { await one(sb.from("event_sponsors").update({ logo_path: path }).eq("id", s.id)); s.logo = path; });
        $("[data-logo]", el).innerHTML = logo(s); $(".up", el).firstChild.data = "Change logo"; tidyUp(); await dropFiles(was); return pic.w < 300 && pic.h < 300 ? `Logo saved. It is small (${pic.w} by ${pic.h} pixels) and may look unclear on a big screen.` : "Logo saved"; }); });
    box.addEventListener("click", async ev => { const b = ev.target.closest("button"), el = b?.closest(".sr"), a = b?.dataset.act; if (!a) return;
      if (a === "add") { const blank = [...rowsEl.children].find(x => !x.dataset.s); if (!blank) { rowsEl.insertAdjacentHTML("beforeend", row(null)); if (!list.length) $('[data-f="title"]', rowsEl.lastElementChild).value = "Title sponsor"; tidyUp(); } const n = blank || rowsEl.lastElementChild; n.scrollIntoView({ block: "center" }); $('[data-f="name"]', n).focus(); }
      if (a === "del") { const s = sOf(el); if (!s) { if (!waiting) { el.remove(); tidyUp(); $('[data-act="add"]', box).focus(); } return; }
        const ps = (await eventPage(id).catch(() => e))?.sponsor_places.filter(p => p.sponsor_id === s.id) || [], n = ps.length;
        if (!confirm(`Remove ${s.name} from ${c.name}?${n ? ` ${count(n, "place")} you chose for this sponsor will change too.` : ""}`)) return;
        if (await save(statusOf(el, "name"), async () => { await one(sb.from("event_sponsors").delete().eq("id", s.id)); list = list.filter(x => x !== s); await dropFiles(s.logo, ...ps.map(p => p.flyer)); })) { el.remove(); tidyUp(); toast(`${s.name} was removed`); $('[data-act="add"]', box).focus({ preventScroll: true }); } }
      if (a === "up" || a === "down") { const s = sOf(el), i = list.indexOf(s), j = i + (a === "up" ? -1 : 1); if (i < 0 || !list[j]) return; const was = list.slice(), o = [...rowsEl.children].find(x => +x.dataset.s === list[j].id);
        [list[i], list[j]] = [list[j], list[i]]; a === "up" ? o.before(el) : o.after(el); tidyUp(); (b.hidden ? $(`[data-act="${a === "up" ? "down" : "up"}"]`, el) : b).focus({ preventScroll: true }); el.scrollIntoView({ block: "nearest" });
        const st = statusOf(el, "name"); if (!await save(st, saveOrder, list[0] === s ? "Saved. This is the main sponsor now." : "Order saved")) { list = was; list.forEach(x => rowsEl.append([...rowsEl.children].find(r => +r.dataset.s === x.id))); $$('.sr[data-s=""]', rowsEl).forEach(r => rowsEl.append(r)); tidyUp(); } } });
  }

  /* ================= Sponsor places ================= */
  function places(box, e, c) {
    const id = c.id, H = c.holes_count || 18;
    if (!e.sponsors.length) { box.innerHTML = `<h1>Sponsor places</h1><p>Add a sponsor first. Then choose where each one shows.</p><div class="bs"><a class="ab go" href="#sponsors">Go to Sponsors</a></div>`; return; }
    const saved = (p, h = 0) => e.sponsor_places.find(x => x.place === p && x.hole === h), opts = v => e.sponsors.map(s => `<option value="${s.id}" ${s.id === v ? "selected" : ""}>${esc(s.name)}</option>`).join("");
    const auto = P => e.sponsors[P.auto % e.sponsors.length];
    // the words players see beside the logo in each place
    const says = (p, a) => ({ 1: a?.sponsor.title || "Sponsor", 2: "With thanks to", 3: "Scorecard by", 5: "Enjoy your round with", 6: "Leaderboard by", 7: youtubeId(e.youtube_url) ? "Video with" : "With", 8: `${e.name} with`, 9: "Presented by" }[p]);
    const inner = P => { const x = saved(P.place), a = sponsorAt(e, P.place), nm = esc(P.name), fly = a?.mode === "flyer";
      return `<div><h3>${nm}</h3><select class="in" data-k="pick" aria-label="Sponsor for ${nm}"><option value="auto" ${x ? "" : "selected"}>Automatic (${esc(auto(P).name)})</option>${opts(x?.sponsor_id)}<option value="none" ${x && !x.sponsor_id ? "selected" : ""}>Nothing here</option></select>
        ${a && P.flyer ? `<div class="ax-seg" role="group" aria-label="${nm}: logo or flyer"><button type="button" data-k="logo" aria-pressed="${!fly}">Logo</button><button type="button" data-k="flyer" aria-pressed="${fly}">Flyer</button></div>` : ""}
        ${fly ? picker(a.flyer ? "Change flyer" : "Add flyer", "flyer", `Flyer for ${P.name}`, 'data-k="file"') : ""}${x ? `<button type="button" class="lk" data-k="auto">Back to automatic</button>` : ""}${note}</div>
        <div class="pvw" inert>${!a ? '<p class="mt">Hidden on the player page. No empty space is left.</p>' : fly && !a.flyer ? `<p class="mt">Add a flyer, 1200 by 400 pixels. Until then the logo shows.</p>` : ""}${strip(e, P.place, says(P.place, a))}</div>`; };
    box.innerHTML = `<h1>Sponsor places</h1><p>Each place fills itself from your sponsor list. Choose a sponsor to change it. Use the logo, or a small flyer that fits the space.</p><h2>Places on the player pages</h2>${PLACES.map(P => `<div class="pr" data-p="${P.place}">${inner(P)}</div>`).join("")}
      <h2>Sponsored holes</h2><p>The sponsor shows under that hole on the scorecard.</p><div data-holes></div><div class="bs">${button("+ Add a hole", "hadd")}</div>${note.replace('class="fs"', 'class="fs" data-hs')}`;
    const holesEl = $("[data-holes]", box), hs = $("[data-hs]", box), holes = () => e.sponsor_places.filter(x => x.place === 4).sort((a, b) => a.hole - b.hole);
    const drawHoles = () => { const L = holes(), top = Math.max(H, ...L.map(x => x.hole)); holesEl.innerHTML = L.map(x => `<div class="hrw" data-h="${x.hole}"><div class="fl"><label for="hh${x.hole}">Hole</label><select class="in" id="hh${x.hole}" data-k="hole">${Array.from({ length: top }, (_, i) => i + 1).filter(n => n === x.hole || (n <= H && !saved(4, n))).map(n => `<option ${n === x.hole ? "selected" : ""}>${n}</option>`).join("")}</select></div><div class="fl"><label for="hs${x.hole}">Sponsor</label><select class="in" id="hs${x.hole}" data-k="hs">${opts(x.sponsor_id)}</select></div>${button("Remove", "hdel", `aria-label="Remove the sponsor of hole ${x.hole}"`)}${x.hole > H ? `<p class="fs bad">This course has ${H} holes, so this one does not show.</p>` : ""}</div>`).join("") || "<p>No sponsored holes yet.</p>"; $('[data-act="hadd"]', box).disabled = L.length >= H; };
    drawHoles();
    const T = () => sb.from("sponsor_places"), key = (q, p, h = 0) => q.eq("city_id", id).eq("place", p).eq("hole", h);
    const reload = async () => { const n = await eventPage(id); if (n) Object.assign(e, n); };
    /** row = null: back to automatic. Changes the saved choice of one place, then draws only that place again. */
    async function setPlace(el, P, row, k, done, pic) {
      const old = saved(P.place)?.flyer;
      const ok = await save($(".fs", el), async () => {
        const put = async path => { await one(T().upsert({ city_id: id, place: P.place, hole: 0, ...row, ...(path ? { flyer_path: path } : {}) })); };
        let msg = done;
        if (!row) await must(key(T().delete(), P.place).select());
        else if (pic) { const p = await readPicture(pic), shape = p.w / p.h; await putPicture(id, p, put); msg = Math.abs(shape - 3) > .15 ? `Flyer saved. This picture is ${p.w} by ${p.h} pixels. The space is 1200 by 400, so there will be empty space around it.` : p.w < 900 ? `Flyer saved. It is small (${p.w} by ${p.h} pixels) and may look unclear.` : "Flyer saved"; }
        else await put();
        await reload(); if (old && saved(P.place)?.flyer !== old) await dropFiles(old); return msg; });
      if (!el.isConnected) return; const text = $(".fs", el).textContent;
      if (ok) { const had = el.contains(document.activeElement) || document.activeElement === document.body; el.innerHTML = inner(P); say($(".fs", el), text, "ok"); if (had) ($(`[data-k="${k}"]`, el) || $("[data-k]", el)).focus({ preventScroll: true }); }
      else { const s = $('[data-k="pick"]', el), x = saved(P.place); s.value = x ? x.sponsor_id ?? "none" : "auto"; }
    }
    box.addEventListener("change", async ev => { const t = ev.target, pr = t.closest(".pr"), k = t.dataset.k;
      if (pr) { const P = PLACES.find(x => x.place === +pr.dataset.p), x = saved(P.place);
        if (k === "file") { const f = t.files[0]; if (!f) return; t.value = ""; return setPlace(pr, P, { sponsor_id: sponsorAt(e, P.place).sponsor.id, mode: "flyer" }, "file", "", f); }
        if (k === "pick") { if (x?.flyer && !confirm("The flyer in this place belongs to the sponsor you had. It will be removed. Go on?")) { t.value = x.sponsor_id ?? "none"; return; }
          return setPlace(pr, P, t.value === "auto" ? null : { sponsor_id: t.value === "none" ? null : +t.value, mode: "logo", flyer_path: null }, "pick", t.value === "none" ? "Saved. This place is hidden now." : "Saved"); } }
      const row = t.closest(".hrw"); if (!row) return; const h = +row.dataset.h, v = +t.value;
      const ok = await save(hs, async () => { await one(key(T().update(k === "hole" ? { hole: v } : { sponsor_id: v }), 4, h)); await reload(); }, `Hole ${k === "hole" ? v : h} saved`);
      drawHoles(); $(`#${k === "hole" ? "hh" + (ok ? v : h) : "hs" + h}`, box)?.focus({ preventScroll: true }); });
    box.addEventListener("click", async ev => { const b = ev.target.closest("button"); if (!b) return; const pr = b.closest(".pr"), k = b.dataset.k;
      if (pr && k) { const P = PLACES.find(x => x.place === +pr.dataset.p), a = sponsorAt(e, P.place), x = saved(P.place);
        if (k === "auto") { if (x?.flyer && !confirm("Go back to automatic? The flyer in this place will be removed.")) return; return setPlace(pr, P, null, "pick", "Saved. This place fills itself again."); }
        if (a && k !== (a.mode === "flyer" ? "flyer" : "logo")) return setPlace(pr, P, { sponsor_id: a.sponsor.id, mode: k }, k, k === "flyer" && !x?.flyer ? "Saved. Now add the flyer picture." : "Saved"); return; }
      if (b.dataset.act === "hadd") { b.disabled = true; let h; const ok = await save(hs, async () => { await reload(); h = Array.from({ length: H }, (_, i) => i + 1).find(n => !saved(4, n)); if (!h) throw new Stop("Every hole has a sponsor already."); await one(T().insert({ city_id: id, place: 4, hole: h, sponsor_id: e.sponsors[0].id })); await reload(); return `Hole ${h} added. Choose the hole and the sponsor.`; }); drawHoles(); if (ok) $(`#hh${h}`, box)?.focus(); }
      if (b.dataset.act === "hdel") { const h = +b.closest(".hrw").dataset.h; await save(hs, async () => { await must(key(T().delete(), 4, h).select()); await reload(); }, `Hole ${h} has no sponsor now`); drawHoles(); $('[data-act="hadd"]', box).focus({ preventScroll: true }); } });
  }

  /* ================= Watch and photos ================= */
  function watch(box, e, c) {
    const id = c.id; let list = e.media.slice();
    const row = m => `<div class="sr ph" data-m="${m.id}"><img src="${esc(mediaUrl(m.path))}" alt="${esc(m.caption || "Photo without a caption")}" loading="lazy">${field("Caption", "caption", m.caption, { attrs: 'maxlength="120" autocomplete="off"' })}<div class="bs">${button("Move up", "up")}${button("Move down", "down")}${button("Remove", "del")}</div></div>`;
    box.innerHTML = `<h1>Watch and photos</h1><div class="form">${field("YouTube live link", "yt", c.youtube_url, { type: "text", attrs: 'inputmode="url" autocomplete="off" placeholder="Paste the link here"', hint: "Open the video on YouTube, press Share, and copy the link. Leave empty when there is no video." })}<p data-ytl></p></div>
      <h2>Photos and best shots</h2><p>They show below the video, in this order. PNG, JPG or WebP, up to 5 MB each.</p><p data-none>No photos yet.</p><div data-rows>${list.map(row).join("")}</div><div class="bs">${picker("+ Add photos", "photo", "Add photos", "multiple")}</div>${note.replace('class="fs"', 'class="fs" data-ps')}`;
    const R = $("[data-rows]", box), st = $("[data-ps]", box), mOf = el => list.find(m => m.id === +el.dataset.m), rowOf = m => $(`[data-m="${m.id}"]`, R);
    const paint = () => { $("[data-none]", box).hidden = !!list.length; list.forEach((m, i) => { const r = rowOf(m); $('[data-act="up"]', r).hidden = !i; $('[data-act="down"]', r).hidden = i === list.length - 1; }); const v = youtubeId(c.youtube_url); $("[data-ytl]", box).innerHTML = v ? `<a href="https://www.youtube.com/watch?v=${v}" target="_blank" rel="noopener">Open this video to check it</a>` : ""; };
    paint();
    box.addEventListener("change", ev => { const t = ev.target;
      if (t.dataset.f === "yt") { const typed = t.value; save($(".fs", t.closest(".fl")), async () => { let v = typed.trim();
          if (v) { v = v.replace(/^http:\/\//i, "https://"); if (!/^https:\/\//i.test(v)) v = "https://" + v; if (!youtubeId(v)) throw new Stop(/youtu\.?be/i.test(v) ? "This link opens a YouTube channel or page, not one video. Open the video itself, press Share, and copy that link. Nothing was changed." : "This is not a YouTube video link. It should look like https://youtu.be/ and then 11 letters and numbers. Nothing was changed."); }
          await patchCity(id, { youtube_url: v || null }); return v ? "Saved. Players see this video on Watch." : "Saved. No video shows on Watch."; }).then(ok => { if (ok && t.value === typed) t.value = c.youtube_url || ""; if (ok && box.isConnected) paint(); }); return; }
      if (t.dataset.f === "caption") { const m = mOf(t.closest(".sr")), v = tidy(t.value); save($(".fs", t.closest(".fl")), async () => { await one(sb.from("event_media").update({ caption: v }).eq("id", m.id)); m.caption = v; $("img", rowOf(m)).alt = v || "Photo without a caption"; }); return; }
      if (t.dataset.file) { const files = [...t.files]; t.value = ""; if (files.length) addPhotos(files); } });
    async function addPhotos(files) {
      let ok = 0; const bad = []; say(st, `Adding ${count(files.length, "photo")}`);
      for (const f of files) try { await queue(async () => { const pic = await readPicture(f); await putPicture(id, pic, async path => { const top = await must(sb.from("event_media").select("sort").eq("city_id", id).order("sort", { ascending: false }).limit(1)); const m = await one(sb.from("event_media").insert({ city_id: id, path, sort: (top[0]?.sort ?? -1) + 1 })); list.push(m); R.insertAdjacentHTML("beforeend", row(m)); }); }); ok++; paint(); } catch (x) { bad.push(`${f.name}: ${plain(x)}`); }
      const text = [ok && `${count(ok, "photo")} added. Now type a caption.`, bad.length && `Not added: ${bad.join(" ")}`].filter(Boolean).join(" "); say(st, text, bad.length ? "bad" : "ok"); if (!box.isConnected && bad.length) toast(text);
    }
    box.addEventListener("click", async ev => { const b = ev.target.closest("button"), a = b?.dataset.act, el = b?.closest(".sr"); if (!a || !el) return; const m = mOf(el), i = list.indexOf(m);
      if (a === "del") { if (!confirm(`Remove this photo${m.caption ? `, ${m.caption}` : ""}?`)) return; if (await save(st, async () => { await one(sb.from("event_media").delete().eq("id", m.id)); list = list.filter(x => x !== m); await dropFiles(m.path); }, "Photo removed")) { el.remove(); paint(); $("[data-file]", box).focus({ preventScroll: true }); } return; }
      const j = i + (a === "up" ? -1 : 1); if (!list[j]) return; const o = rowOf(list[j]); [list[i], list[j]] = [list[j], list[i]]; a === "up" ? o.before(el) : o.after(el); paint(); (b.hidden ? $(`[data-act="${a === "up" ? "down" : "up"}"]`, el) : b).focus({ preventScroll: true });
      save(st, async () => { for (const [n, x] of list.entries()) await one(sb.from("event_media").update({ sort: n }).eq("id", x.id)); }, "Order saved"); });
  }

  return { events, password, details: page("details", "Event details", details), registrations: page("registrations", "Registrations", registrations), sponsors: page("sponsors", "Sponsors", sponsors), places: page("places", "Sponsor places", places), watch: page("watch", "Watch and photos", watch) };
}
