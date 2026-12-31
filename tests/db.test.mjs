/* Database and security test for the LOCAL COPY only: real REST, RPC and storage calls as a visitor, a player and an admin.
 *   TAG=db node tests/db.test.mjs          -> exit 0 when everything passes, 1 when anything fails
 * Uses its own fake events and removes them, also after a failure. Never prints a row of real data. */
process.env.TAG ||= "db";
const { sql, token, api, up, down } = await import("./env.mjs");
const TAG = process.env.TAG.replace(/[^a-z0-9]/g, ""), NAME = `Test Open ${TAG}`, DIR = `test-${TAG}`;
let pass = 0; const failed = [], files = new Set();
const ok = (c, what, got) => { if (c) pass++; else { failed.push(what); console.log("FAIL", what, got === undefined ? "" : JSON.stringify(got).slice(0, 200)); } };
const section = async (t, f) => { const n = failed.length, p = pass; try { await f(); } catch (e) { failed.push(t + " stopped"); console.log("FAIL", t, "stopped:", String(e.message).slice(0, 300)); } console.log(failed.length === n ? "ok  " : "BAD ", t, `(${pass - p} checks)`); };
const rpc = (fn, body, tok) => api(`/rest/v1/rpc/${fn}`, { method: "POST", body, tok });
/* Every sign-up looks like it comes from another address, so the flood limit (when installed) only acts where it is tested. */
let addr = 0; const nextIp = () => `198.18.${addr >> 8}.${addr++ & 255}`;
const reg = (city, mobile, o = {}, tok, ip = nextIp()) => api("/rest/v1/rpc/register_for_event", { method: "POST", tok, headers: { "x-forwarded-for": ip }, body: { p_city: city, p_name: "Fake Person", p_mobile: mobile, ...o } });
const msg = r => r.body?.message || "";
const denied = r => r.status >= 400 || (Array.isArray(r.body) && !r.body.length);
const extra = (suffix, cols = {}) => { const c = { start_date: "current_date+5", end_date: "current_date+5", registration_status: "'open'", show_home: "true", ...cols }; return +sql(`insert into public.cities (name,${Object.keys(c)}) values ('${NAME} ${suffix}',${Object.values(c)}) returning id`); };
const count = (id, st) => +sql(`select count(*) from public.registrations where city_id=${id}${st ? ` and status='${st}'` : ""}`);
/* One fingerprint of everything in the real events. Only the fingerprint is compared; no row leaves the database. */
const NEW_COLS = "'city','places','start_time','reg_opens_on','show_home','youtube_url'";
const print = () => sql(["cities c where c.id<=5", "participants c where c.city_id<=5", "holes c where c.city_id<=5", "scores c where c.city_id<=5", "tee_groups c where c.city_id<=5", "card_checks c where c.city_id<=5",
  "hole_scores c join public.participants p on p.id=c.participant_id where p.city_id<=5", "hcp_scores c join public.participants p on p.id=c.participant_id where p.city_id<=5"]
  .map(t => `select count(*)||':'||coalesce(md5(string_agg((to_jsonb(c)-array[${NEW_COLS}])::text,'|' order by to_jsonb(c)::text)),'-') from public.${t}`).join(";"));

const before = print();
try {
  const env = up(), E = env.event, adm = await token(env.admin.email), p1 = await token(env.players[0].user_id + "@players.islgolf.app");
  const ids = sql(`select id from public.participants where city_id=${E} order by id`).split("\n").map(Number);
  const HID = extra("hidden", { show_home: "false" });
  const O = await token(env.players[1].user_id + "@players.islgolf.app");
  const other = +sql(`insert into public.participants (city_id,full_name,login_id,playing_handicap) values (${HID},'Test Player Two','${env.players[1].user_id}',9) returning id`);
  const sp = sql(`select id from public.event_sponsors where city_id=${E} order by sort`).split("\n").map(Number);
  const hidSp = +sql(`insert into public.event_sponsors (city_id,name) values (${HID},'Hidden Sponsor') returning id`);
  sql(`insert into public.event_media (city_id,path,caption) values (${E},'x/a.jpg','Cap')`);
  const tables = sql(`select relname from pg_class where relnamespace='public'::regnamespace and relkind in ('r','v','m','p','f') order by 1`).split("\n");
  const NEW = ["event_sponsors", "sponsor_places", "event_media", "registrations"];
  const bodies = { event_sponsors: { city_id: E, name: "x" }, sponsor_places: { city_id: E, place: 2 }, event_media: { city_id: E, path: "x" }, registrations: { city_id: E, full_name: "Fake X", mobile: "+919000000001" },
    cities: { name: NAME + " evil", start_date: "2027-01-01", end_date: "2027-01-01" }, participants: { city_id: E, full_name: "Evil", login_id: "evil-x1" }, staff: { email: "evil@test.invalid" }, holes: { city_id: HID, hole: 1, stroke_index: 1 },
    hole_scores: { participant_id: ids[0], round: 1, hole: 18, strokes: 3 }, hcp_scores: { participant_id: ids[0], hole: 1, strokes: 3 }, scores: { participant_id: ids[0], city_id: E, gross: 1, net: 1, handicap_applied: 0 },
    card_checks: { participant_id: ids[0], city_id: E, source: "manual", status: "verified" }, courses: { name: `Test Course ${TAG} evil` }, tee_groups: { city_id: E, group_no: 9 } };
  const key = { sponsor_places: `city_id=eq.${E}`, staff: "email=eq.nobody@test.invalid", courses: `name=like.Test Course ${TAG}*`, cities: `id=eq.${E}`, hole_scores: `participant_id=eq.${ids[0]}`, hcp_scores: `participant_id=eq.${ids[0]}`, scores: `participant_id=eq.${ids[0]}`, card_checks: `participant_id=eq.${ids[0]}` };
  const change = { cities: { name: "evil" }, staff: { full_name: "evil" }, participants: { playing_handicap: 54 }, holes: { par: 3 }, hole_scores: { strokes: 1 }, hcp_scores: { strokes: 1 }, scores: { net: 1 }, card_checks: { note: "x" }, courses: { updated_by: "x" }, tee_groups: { note: "x" }, event_sponsors: { name: "evil" }, sponsor_places: { mode: "flyer" }, event_media: { caption: "evil" }, registrations: { full_name: "evil" } };
  const ret = { headers: { Prefer: "return=representation" } };

  await section("visitor cannot touch any table", async () => {
    ok(tables.every(t => bodies[t] && change[t]), "every public table is covered by this test", tables.filter(t => !bodies[t]));
    ok(sql(`select count(*) from pg_class where relnamespace='public'::regnamespace and relkind in ('r','p') and not relrowsecurity`) === "0", "row level security is on for every table");
    for (const t of tables) { const q = `/rest/v1/${t}?` + (key[t] || `city_id=eq.${E}`);
      ok(denied(await api(`/rest/v1/${t}?select=*&limit=1`)), `visitor cannot read ${t}`);
      ok((await api(`/rest/v1/${t}`, { method: "POST", body: bodies[t] })).status >= 400, `visitor cannot add to ${t}`);
      ok(denied(await api(q, { method: "PATCH", body: change[t], ...ret })), `visitor cannot change ${t}`);
      ok(denied(await api(q, { method: "DELETE", ...ret })), `visitor cannot delete from ${t}`); }
    ok(count(E) === 0 && +sql(`select count(*) from public.participants where city_id=${E}`) === 4 && sql(`select name from public.cities where id=${E}`) === NAME, "nothing changed after the visitor tries");
    const g = await api("/graphql/v1", { method: "POST", body: { query: "{ __schema { types { name } } }" } }); ok(!/registrations|participants/i.test(JSON.stringify(g.body)), "visitor sees no tables through GraphQL");
  });

  await section("functions a visitor can run", async () => {
    const list = role => sql(`select proname from pg_proc where pronamespace='public'::regnamespace and has_function_privilege('${role}',oid,'execute') order by 1`).split("\n");
    const allow = ["event_page", "login_email_of", "norm_mobile", "public_events", "register_for_event"];
    ok(JSON.stringify(list("anon")) === JSON.stringify(allow), "only the expected functions are open to visitors", list("anon"));
    ok(!list("authenticated").some(f => ["places_taken", "event_json", "card_stats", "sync_score", "sync_s36"].includes(f)), "inner functions are closed to signed-in people");
    ok(sql(`select count(*) from pg_proc where pronamespace='public'::regnamespace and prosecdef and not exists (select 1 from unnest(proconfig) x where x like 'search_path=%')`) === "0", "every definer function has a fixed search path");
    for (const [f, b] of Object.entries({ places_taken: { p_city: E }, event_json: { p_city: HID }, my_groups: { p_city: E }, event_cards: { p_city: E }, leaderboard_v2: { p_city: E }, whoami: {}, is_staff: {}, storage_usage: {}, card_photos_purgeable: { cid: E }, my_city_ids: {} })) ok((await rpc(f, b)).status >= 400, `visitor cannot run ${f}`);
    for (const f of ["places_taken", "event_json"]) ok((await rpc(f, { p_city: HID }, p1)).status >= 400, `player cannot run ${f}`);
  });

  await section("hidden event", async () => {
    const has = async tok => (await rpc("public_events", {}, tok)).body.some(e => e.id === HID);
    ok(!await has(), "hidden event not in the visitor list"); ok(!await has(p1), "nor in another player's list"); ok((await rpc("public_events", {})).body.some(e => e.id === E), "shown event is in the list");
    ok((await rpc("event_page", { p_city: HID })).body === null, "visitor gets nothing for a hidden event"); ok((await rpc("event_page", { p_city: HID }, p1)).body === null, "player of another event gets nothing");
    ok((await rpc("event_page", { p_city: HID }, O)).body?.id === HID, "its own player sees it"); ok((await rpc("event_page", { p_city: HID }, adm)).body?.id === HID, "admin sees it");
    const h = await reg(HID, "9000000002"), u = await reg(32000, "9000000002"); ok(h.status === 400 && /not available/.test(msg(h)), "cannot register for a hidden event", h); ok(msg(h) === msg(u), "hidden and unknown events answer the same");
    ok((await rpc("event_page", { p_city: 32000 })).body === null, "unknown event gives nothing"); ok((await rpc("event_page", { p_city: 99999 })).status === 400, "number too large is refused"); ok(count(HID) === 0, "nothing stored");
  });

  await section("public output holds no people or scores", async () => {
    const r = await reg(E, "9000000003", { p_name: "Secret Registrant", p_email: "secret@test.invalid", p_club: "Secret Club" }); ok(r.body.status === "registered", "registered", r);
    ok(Object.keys(r.body).sort().join() === "already,status", "registration answers only with the status");
    const page = (await rpc("event_page", { p_city: E })).body, txt = JSON.stringify([page, (await rpc("public_events", {})).body.filter(e => e.id === E)]);
    ok(!/Test Player|Secret|9000000003|test-db|strokes|handicap|created_by|format|participants|registrations|mobile/i.test(txt), "no names, contacts or scores");
    ok(Object.keys(page).sort().join() === "city,course,days,end_date,id,media,name,places,places_left,reg_opens_on,registration,show_home,sponsor_places,sponsors,start_date,start_time,status,youtube_url", "only the agreed fields", Object.keys(page));
    ok(page.sponsors.length === 3 && page.sponsors.every(s => Object.keys(s).join() === "id,name,title,logo") && page.media.length === 1, "sponsors and photos are there");
    ok(page.places_left === 67, "places left counts the 4 players and the registered person who is not in the player list", page.places_left);
    const names = +sql(`select count(*) from public.participants p where p.city_id<=5 and length(p.full_name)>5 and position(lower(p.full_name) in lower($x$${JSON.stringify((await rpc("public_events", {})).body).replaceAll("$x$", "")}$x$))>0`); ok(names === 0, "no real player name in the public list");
  });

  await section("registration checks", async () => {
    const V = extra("valid"), row = m => sql(`select row_to_json(r) from public.registrations r where city_id=${V} and mobile='${m}' and status<>'cancelled'`);
    for (const f of ["98111 00001", "+91 98111-00001", "098111 00001", "919811100001", "0091 9811100001", "(+91) 98111.00001", "+91 098111 00001"]) { const r = await reg(V, f); ok(r.body.status === "registered" && r.body.already === (f !== "98111 00001"), `same person: ${f}`, r); }
    ok(count(V) === 1, "one row for every way to write one number", count(V)); ok(!!row("+919811100001"), "stored as +91 and ten digits");
    ok((await reg(V, "+971 50 123 4567")).body.status === "registered", "foreign number accepted");
    for (const f of ["", "abc", "12345", "98111", "9811100001234567", "9811100002 9811100003", "+", "' or 1=1 --", null]) { const r = await reg(V, f); ok(r.status === 400 && /mobile/i.test(msg(r)), `bad mobile refused: ${f}`, r); }
    for (const f of ["98111000", "1234567890", "5811100001", "+91 12345 67890"]) { const r = await reg(V, f); ok(r.status === 400, `mistyped Indian mobile refused: ${f}`, r.body); }
    const bad = async (o, re, what) => { const r = await reg(V, "9811100009", o); ok(r.status === 400 && re.test(msg(r)), what, r); };
    for (const n of ["", " ", "A", "x".repeat(81), null]) await bad({ p_name: n }, /name/i, `bad name refused (${String(n).slice(0, 5)})`);
    await bad({ p_name: "\u200b\u200b\u200b" }, /name/i, "invisible name refused");
    for (const e of ["nope", "a@b", "a b@c.d", "a@@b.co", "x".repeat(120) + "@a.in"]) await bad({ p_email: e }, /email/i, `bad email refused (${e.slice(0, 8)})`);
    for (const h of [-10.1, 54.1, 999, "NaN"]) await bad({ p_handicap: h }, /handicap/i, `bad handicap refused (${h})`);
    await bad({ p_gender: "X" }, /male/i, "bad gender refused"); await bad({ p_club: "x".repeat(81) }, /club/i, "long club refused");
    ok((await reg(V, "9811100009", { p_handicap: "abc" })).status === 400, "text handicap refused"); ok((await rpc("register_for_event", { p_city: V, p_name: "Fake X", p_mobile: "9811100009", p_status: "registered" })).status >= 400, "cannot send a status");
    ok(count(V) === 2, "refused sign-ups stored nothing", count(V));
    const evil = `<img src=x onerror=alert(1)>'); drop table public.registrations;--`; const r = await reg(V, "9811100010", { p_name: evil, p_club: `=1+1 "<b>'`, p_email: " Mixed@Test.Invalid ", p_handicap: -2.5, p_gender: "F" }); ok(r.body.status === "registered", "HTML and SQL text accepted", r);
    const s = JSON.parse(row("+919811100010")); ok(s.full_name === evil && s.home_club === `=1+1 "<b>'` && s.email === "mixed@test.invalid" && s.handicap === -2.5 && s.gender === "F", "stored as plain text", s);
    ok((await reg(V, "9811100011", { p_name: "  Ravi \n  Kumar ", p_email: "", p_club: " " })).status === 200 && (x => x.full_name === "Ravi Kumar" && x.email === null && x.home_club === null)(JSON.parse(row("+919811100011"))), "spaces tidied, empty fields stored as empty");
    const t0 = Date.now(), big = await reg(V, "9811100012", { p_name: "a ".repeat(1e6) }); ok(big.status >= 400 && Date.now() - t0 < 1500, "two million letters refused quickly", [big.status, Date.now() - t0]);
    for (const [k, c, re] of [["closed", { registration_status: "'closed'" }, /not open/], ["soon", { registration_status: "'not_open'" }, /not open/], ["done", { status: "'completed'" }, /not open/]]) { const id = extra(k, c), q = await reg(id, "9811100013"); ok(q.status === 400 && re.test(msg(q)) && !count(id), `${k} event refuses`, q); }
    ok((await reg(null, "9811100013")).status === 400, "no event refused");
    const L = extra("live", { status: "'live'" }); ok((await reg(L, "9811100014", {}, p1)).body.status === "registered", "a signed-in player can register too");
  });

  await section("places: the player list and the registrations together", async () => {
    const P = extra("places", { places: 5 }), left = async () => (await rpc("event_page", { p_city: P })).body.places_left; await reg(P, "9866600001", { p_name: "Fake Asha" }); await reg(P, "9866600002", { p_name: "Fake Ravi  Kumar" }); ok(await left() === 3, "2 registered: 3 left");
    sql(`insert into public.participants (city_id,full_name,login_id,mobile) values (${P},'Fake Asha Rao','test-${TAG}-pl1','98666 00001'),(${P},'FAKE RAVI KUMAR','test-${TAG}-pl2',null)`); ok(await left() === 3, "a registered person who is also in the player list (same mobile, or same name) takes one place", await left());
    sql(`insert into public.participants (city_id,full_name,login_id) values (${P},'Fake Third','test-${TAG}-pl3'),(${P},'Fake Fourth','test-${TAG}-pl4')`); ok(await left() === 1, "players without a registration take a place too", await left());
    ok((await reg(P, "9866600003", { p_name: "Fake Fifth" })).body.status === "registered" && (await reg(P, "9866600004", { p_name: "Fake Sixth" })).body.status === "waiting", "the last place is given, the next person waits");
  });

  await section("no registration after the last day", async () => {
    const day = "(now() at time zone 'Asia/Kolkata')::date", Y = extra("over", { start_date: `${day}-2`, end_date: `${day}-1` }), N = extra("last day", { start_date: `${day}-1`, end_date: day, days: 2 }), r = await reg(Y, "9866600011");
    ok(r.status === 400 && /over/.test(msg(r)) && count(Y) === 0, "refused after the last day, although registration is still open", r.body); ok((await reg(N, "9866600011")).body.status === "registered", "accepted on the last day itself");
  });

  await section("plus players", async () => {
    const hc = v => api(`/rest/v1/participants?id=eq.${ids[3]}`, { tok: adm, method: "PATCH", body: { handicap_index: v, playing_handicap: Math.round(v) }, headers: { Prefer: "return=representation" } }), was = sql(`select coalesce(handicap_index::text,'null')||','||coalesce(playing_handicap::text,'null') from public.participants where id=${ids[3]}`).split(",");
    for (const v of [-2.4, -10, 54]) { const r = await hc(v); ok(r.status === 200 && r.body[0].playing_handicap === Math.round(v), `handicap ${v} is stored`, r.body); } ok((await hc(-11)).status === 400 && (await hc(55)).status === 400, "-11 and 55 are refused"); sql(`update public.participants set handicap_index=${was[0]},playing_handicap=${was[1]} where id=${ids[3]}`);
    const V = extra("plus"); ok((await reg(V, "9866600021", { p_handicap: -2 })).body.status === "registered" && sql(`select handicap from public.registrations where city_id=${V}`).startsWith("-2"), "a plus player registers");
  });

  await section("saving groups", async () => {
    const S = extra("groups"), pl = sql(`insert into public.participants (city_id,full_name,login_id) select ${S},'Fake G'||g,'test-${TAG}-sg'||g from generate_series(1,4) g returning id`).split("\n").filter(x => /^\d+$/.test(x)).map(Number), all = () => sql(`select string_agg(concat_ws('/',day,round,group_no,to_char(start_time,'HH24:MI'),start_hole,members::text),' ' order by day,round,group_no) from public.tee_groups where city_id=${S}`);
    const save = (tok, groups, seen, o = {}) => rpc("save_groups", { p_city: S, p_day: 1, p_round: 1, p_groups: groups, p_seen: seen, ...o }, tok), g1 = [{ start_time: "07:00", start_hole: 1, members: pl.slice(0, 2) }, { start_time: null, start_hole: 10, members: pl.slice(2) }];
    ok((await save(undefined, g1, [])).status >= 400 && (await save(p1, g1, [])).status >= 400 && !all(), "a visitor and a player cannot save groups");
    const a = await save(adm, g1, []); ok(a.status === 200 && a.body.length === 2 && all() === `1/1/1/07:00/1/{${pl[0]},${pl[1]}} 1/1/2/10/{${pl[2]},${pl[3]}}`, "an admin saves groups and gets the new rows", all()); const seen = a.body.map(g => g.id), kept = all();
    const st = await save(adm, [g1[0]], []); ok(st.status === 400 && st.body.hint === "changed" && all() === kept, "an old copy is refused and nothing changes", st.body);
    for (const [bad, why] of [[[g1[0], { start_hole: "x", members: [] }], "a hole that is not a number"], [[g1[0], { start_time: "99:99", members: [] }], "an impossible time"], [[g1[0], { start_hole: 1, members: ["x"] }], "a member that is not a number"]]) { const r = await save(adm, bad, seen); ok(r.status >= 400 && all() === kept, `${why}: refused, and the old groups are all still there`, r.body); }
    ok((await save(adm, [g1[1]], seen, { p_day: 2, p_seen: [] })).status === 200 && all().startsWith(kept), "another day is saved beside it");
    const two = await Promise.all([save(adm, [g1[0]], seen), save(adm, [g1[1]], seen)]); ok(two.filter(r => r.status === 200).length === 1 && sql(`select count(*) from public.tee_groups where city_id=${S} and day=1`) === "1", "two admins at the same moment: one is saved, the other is told", two.map(r => r.status));
    ok((await save(adm, [], two.find(r => r.status === 200).body.map(g => g.id))).status === 200 && sql(`select count(*) from public.tee_groups where city_id=${S} and day=1`) === "0", "all groups can be removed");
  });

  await section("last places under 40 requests at once", async () => {
    const C = extra("race", { places: 7 }), rs = await Promise.all(Array.from({ length: 40 }, (_, i) => reg(C, String(9822200000 + i))));
    ok(rs.every(r => r.status === 200), "all answered", rs.filter(r => r.status !== 200).map(r => r.body)); ok(rs.filter(r => r.body.status === "registered").length === 7, "exactly 7 told they have a place"); ok(rs.filter(r => r.body.status === "waiting").length === 33, "33 told they are waiting");
    ok(count(C, "registered") === 7 && count(C, "waiting") === 33, "database agrees"); ok((await rpc("event_page", { p_city: C })).body.places_left === 0, "page shows 0 left");
    const again = await reg(C, "9822200000"); ok(again.body.already === true, "second try says already");
    const S = extra("same"), ss = await Promise.all(Array.from({ length: 20 }, () => reg(S, "9833300000"))); ok(ss.every(r => r.status === 200) && ss.filter(r => !r.body.already).length === 1 && count(S) === 1, "one number sent 20 times at once is stored once");
    const one = sql(`select mobile from public.registrations where city_id=${C} and status='registered' order by id limit 1`);
    ok((await api(`/rest/v1/registrations?city_id=eq.${C}&mobile=eq.${encodeURIComponent(one)}`, { tok: adm, method: "PATCH", body: { status: "cancelled" } })).status === 204, "admin cancels one"); ok((await rpc("event_page", { p_city: C })).body.places_left === 0, "no place for newcomers while people wait");
    const nw = await reg(C, "9844400000"); ok(nw.body.status === "waiting", "a newcomer does not jump ahead of the 33 waiting", nw.body);
    const D = extra("again", { places: 1 }); await reg(D, "9855500000"); sql(`update public.registrations set status='cancelled' where city_id=${D}`); const b = await reg(D, "9855500000"); ok(b.body.status === "registered" && b.body.already === false && count(D) === 2, "a cancelled person can register again", b);
  });

  if (sql(`select count(*) from pg_proc where proname='request_source' and pronamespace='public'::regnamespace`) === "1") await section("flood limit", async () => {
    const F = extra("flood"), rs = []; for (let i = 0; i < 42; i++) rs.push(await reg(F, String(9877700000 + i), {}, undefined, "203.0.113.7"));
    ok(rs.slice(0, 40).every(r => r.status === 200) && rs.slice(40).every(r => r.status === 400 && /Too many/.test(msg(r))), "40 an hour from one address, then refused", rs.at(-1)); ok((await reg(F, "9877800000")).status === 200, "another address still works");
  }); else console.log("note flood limit is not installed, not tested");

  await section("player and the new tables", async () => {
    sql(`insert into public.sponsor_places (city_id,place) values (${E},7)`);
    for (const t of NEW) { const q = `/rest/v1/${t}?city_id=eq.${E}`; ok(denied(await api(q, { tok: p1 })), `player cannot read ${t}`); ok((await api(`/rest/v1/${t}`, { tok: p1, method: "POST", body: bodies[t] })).status >= 400, `player cannot add to ${t}`);
      ok(denied(await api(q, { tok: p1, method: "PATCH", body: change[t], ...ret })), `player cannot change ${t}`); ok(denied(await api(q, { tok: p1, method: "DELETE", ...ret })), `player cannot delete from ${t}`); ok((await api(q, { tok: adm })).body.length > 0, `admin reads ${t}`); }
  });

  await section("photo and logo files", async () => {
    const png = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
    const put = (name, tok, { type = "image/png", body = png, method = "POST", headers = {} } = {}) => { files.add(`${DIR}/${name}`); return api(`/storage/v1/object/event-media/${DIR}/${name}`, { tok, method, body, headers: { "Content-Type": type, ...headers } }); };
    ok((await put("a.png", adm)).status === 200, "admin uploads"); const pub = `/storage/v1/object/public/event-media/${DIR}/a.png`; ok((await api(pub)).status === 200, "visitor can view the picture");
    for (const [who, tok] of [["visitor", undefined], ["player", p1]]) {
      ok(denied(await api("/storage/v1/object/list/event-media", { tok, method: "POST", body: { prefix: DIR, limit: 10 } })), `${who} cannot list files`); ok((await put("b.png", tok)).status >= 400, `${who} cannot upload`);
      ok((await put("a.png", tok, { method: "PUT" })).status >= 400, `${who} cannot overwrite`); ok((await put("a.png", tok, { headers: { "x-upsert": "true" } })).status >= 400, `${who} cannot overwrite by upsert`);
      ok(denied(await api("/storage/v1/object/event-media", { tok, method: "DELETE", body: { prefixes: [`${DIR}/a.png`] } })), `${who} cannot delete`);
      for (const op of ["move", "copy"]) { files.add(`${DIR}/${op}.png`); ok((await api(`/storage/v1/object/${op}`, { tok, method: "POST", body: { bucketId: "event-media", sourceKey: `${DIR}/a.png`, destinationKey: `${DIR}/${op}.png` } })).status >= 400, `${who} cannot ${op}`); }
      ok((await api(`/storage/v1/object/upload/sign/event-media/${DIR}/c.png`, { tok, method: "POST", body: {} })).status >= 400, `${who} cannot get an upload link`);
      ok(denied(await api("/storage/v1/object/list/scorecards", { tok, method: "POST", body: { prefix: "", limit: 1 } })), `${who} cannot list scorecard photos`); ok(!(await api("/storage/v1/bucket", { tok })).body.length, `${who} cannot list buckets`); }
    ok((await api(pub)).status === 200, "picture still there");
    for (const [n, type] of [["x.svg", "image/svg+xml"], ["x.html", "text/html"], ["x.gif", "image/gif"], ["x.js", "text/javascript"]]) ok((await put(n, adm, { type, body: "<svg onload=alert(1)>" })).status >= 400, `admin cannot upload ${type}`);
    ok((await put("big.png", adm, { body: new Uint8Array(5 * 1024 * 1024 + 1) })).status >= 400, "more than 5 MB refused"); ok((await put("fit.png", adm, { body: new Uint8Array(5 * 1024 * 1024) })).status === 200, "exactly 5 MB accepted");
    ok((await api("/storage/v1/object/list/event-media", { tok: adm, method: "POST", body: { prefix: DIR, limit: 10 } })).body.length === 2, "admin lists the two files");
    ok((await put("a.png", adm, { method: "PUT" })).status === 200, "admin replaces"); ok((await api("/storage/v1/object/event-media", { tok: adm, method: "DELETE", body: { prefixes: [`${DIR}/fit.png`] } })).body.length === 1, "admin deletes");
  });

  await section("sponsors, places and deleting", async () => {
    const add = b => api("/rest/v1/sponsor_places", { tok: adm, method: "POST", body: { city_id: E, ...b } });
    ok((await add({ place: 3, sponsor_id: hidSp })).status === 409, "a place cannot use another event's sponsor"); ok((await add({ place: 3, sponsor_id: sp[0] })).status === 201, "own sponsor accepted"); ok((await add({ place: 4, hole: 7, sponsor_id: sp[0] })).status === 201, "sponsored hole accepted");
    ok((await add({ place: 4, sponsor_id: sp[0] })).status === 400, "hole place needs a hole"); ok((await add({ place: 5, hole: 3 })).status === 400, "other places take no hole"); ok((await add({ place: 10 })).status === 400, "unknown place refused");
    ok((await api(`/rest/v1/sponsor_places?city_id=eq.${E}&place=eq.3`, { tok: adm, method: "PATCH", body: { sponsor_id: hidSp } })).status === 409, "nor by changing it later");
    ok((await api(`/rest/v1/event_sponsors?id=eq.${sp[0]}`, { tok: adm, method: "DELETE" })).status === 204, "sponsor deleted"); ok(sql(`select count(*) from public.sponsor_places where sponsor_id=${sp[0]}`) === "0", "its places are gone"); ok(sql(`select count(*) from public.sponsor_places where city_id=${E} and place=7`) === "1", "other places stay");
    const X = extra("delete"); sql(`insert into public.event_sponsors(city_id,name) values (${X},'S'); insert into public.sponsor_places(city_id,place,sponsor_id) select city_id,1,id from public.event_sponsors where city_id=${X}; insert into public.event_media(city_id,path) values (${X},'p')`); await reg(X, "9866600000");
    ok((await api(`/rest/v1/cities?id=eq.${X}`, { tok: adm, method: "DELETE" })).status === 204, "admin deletes an event"); ok(NEW.every(t => sql(`select count(*) from public.${t} where city_id=${X}`) === "0"), "everything of that event is gone"); ok(count(E) === 1, "other events untouched");
  });

  await section("existing player rights", async () => {
    sql(`insert into public.tee_groups (city_id,day,round,group_no,start_hole,members) values (${E},1,1,2,1,'{${ids[2]},${ids[3]}}'),(${HID},1,1,1,1,'{${other}}'); update public.tee_groups set members='{${ids[0]},${ids[1]}}' where city_id=${E} and group_no=1`);
    const g = (await rpc("my_groups", { p_city: E }, p1)).body; ok(g.length === 1 && g[0].group_no === 1 && g[0].start_hole === 14 && g[0].players.join() === "Test Player One,Test Player Two", "only the player's own group", g); ok((await rpc("my_groups", { p_city: HID }, p1)).body.length === 0, "no groups of an event they are not in"); ok((await rpc("my_groups", { p_city: HID }, O)).body.length === 1, "own group of a hidden event");
    const score = (pid, hole, strokes, tok) => api("/rest/v1/hole_scores", { tok, method: "POST", body: { participant_id: pid, round: 1, hole, strokes }, headers: { Prefer: "resolution=merge-duplicates" } });
    ok([200, 201].includes((await score(ids[0], 1, 5, p1)).status), "player saves own card"); ok((await score(ids[0], 1, 4, p1)).status < 300 && sql(`select strokes from public.hole_scores where participant_id=${ids[0]} and hole=1`) === "4", "and changes it");
    ok((await score(ids[1], 18, 4, p1)).status >= 400, "not another player's card"); ok((await score(ids[0], 2, 4)).status >= 400, "a visitor cannot score");
    ok((await api("/rest/v1/participants?select=id", { tok: p1 })).body.length === 1, "player reads only their own player row"); ok((await api("/rest/v1/cities?select=id", { tok: p1 })).body.map(c => c.id).join() === String(E), "player reads only their own event");
    const lb = await rpc("leaderboard_v2", { p_city: E }, p1), ev = await rpc("event_cards", { p_city: E }, p1); ok(lb.status === 200 && lb.body.length === 4 && ev.body.players.length === 4, "leaderboard and cards as before");
    ok((await rpc("leaderboard_v2", { p_city: HID }, p1)).status >= 400 && (await rpc("event_cards", { p_city: 1 }, p1)).status >= 400, "not for an event they are not in");
    sql(`update public.cities set scoring_open=false where id=${E}`); ok((await score(ids[0], 3, 4, p1)).status >= 400, "no scoring when scoring is closed");
    sql(`update public.cities set scoring_open=true where id=${E}; insert into public.card_checks(participant_id,round,city_id,source,status) values (${ids[0]},1,${E},'manual','verified')`); ok((await score(ids[0], 3, 4, p1)).status >= 400, "no scoring on a verified card");
  });
  if (files.size) await api("/storage/v1/object/event-media", { tok: adm, method: "DELETE", body: { prefixes: [...files] } });
} catch (e) { failed.push("test run"); console.log("FAIL test run stopped:", String(e.message).slice(0, 400)); } finally { down(); }
const left = sql(`select (select count(*) from public.cities where name like '${NAME}%')+(select count(*) from auth.users where email like '%test-${TAG}-%')+(select count(*) from public.staff where email='admin-${TAG}@test.invalid')+(select count(*) from storage.objects where name like '${DIR}/%')`);
ok(left === "0", "test removed everything it made", left); ok(print() === before, "events 1 to 5 are exactly as before the test");
console.log(`\n${pass} passed, ${failed.length} failed`); failed.forEach(f => console.log(" -", f)); process.exit(failed.length ? 1 : 0);
