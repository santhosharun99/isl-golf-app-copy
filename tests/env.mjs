/* Test helper for the LOCAL COPY only. Makes one fake event with fake players and logins, and removes them again.
 *   node tests/env.mjs up     -> prints {event, admin, players}   (safe to run again)
 *   node tests/env.mjs down   -> removes everything it made
 * TAG lets several test runs work side by side: TAG=a node tests/env.mjs up */
import { execFileSync } from "node:child_process"; import { readFileSync } from "node:fs";
const TAG = (process.env.TAG || "t").replace(/[^a-z0-9]/g, ""), API = "http://127.0.0.1:54321", NAME = `Test Open ${TAG}`;
const PUB = readFileSync(new URL("../config.js", import.meta.url), "utf8").match(/sb_publishable_\w+/)[0];
export const sql = q => execFileSync("docker", ["exec", "-i", "supabase_db_isl-golf-local", "psql", "-U", "postgres", "-qAt", "-v", "ON_ERROR_STOP=1"], { input: q, encoding: "utf8" }).trim();
export const PW = "Test-local-1", ADMIN = `admin-${TAG}@test.invalid`, uid = i => `test-${TAG}-${i}`, mail = i => uid(i) + "@players.islgolf.app";
const login = (email, i) => `insert into auth.users (instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change_token_new,email_change)
 values ('00000000-0000-0000-0000-000000000000',gen_random_uuid(),'authenticated','authenticated','${email}',extensions.crypt('${PW}',extensions.gen_salt('bf')),now(),'{"provider":"email","providers":["email"]}','{}',now(),now(),'','','','');
 insert into auth.identities (id,user_id,provider_id,provider,identity_data,created_at,updated_at) select gen_random_uuid(),id,id::text,'email',jsonb_build_object('sub',id::text,'email',email),now(),now() from auth.users where email='${email}';`;
export function down() { sql(`delete from public.cities where name like '${NAME}%'; delete from public.staff where email='${ADMIN}'; delete from auth.users where email='${ADMIN}' or email like 'test-${TAG}-%@players.islgolf.app'; delete from public.courses where name like 'Test Course ${TAG}%';`); }
export function up() {
  down();
  const names = ["Test Player One", "Test Player Two", "Test Player Three", "Test Player Four"], hcp = [14, 9, 20, 7], par = [4,4,3,5,4,4,3,4,5,4,3,4,5,4,4,3,4,5], si = [7,3,17,11,5,9,15,1,13,8,16,4,12,10,2,18,6,14];
  sql(`begin; ${login(ADMIN)} insert into public.staff(email,full_name) values ('${ADMIN}','Test Admin');
   insert into public.cities (name,start_date,end_date,status,venue,city,registration_status,scoring_open,phase,places,start_time,show_home,sort_order,format)
    values ('${NAME}',current_date,current_date,'live','Test Course ${TAG}','Pune','open',true,'game',72,'07:00',true,900,'{"chosen":["holes","rounds","scoring","basis","handicap","team"],"scoring":"stroke","basis":"net","handicap":"admin","hcp_from_game":true,"tiebreak":"countback","categories":[{"id":"low","name":"Handicap 0 to 14","gender":"any","hmin":0,"hmax":14},{"id":"high","name":"Handicap 15 and over","gender":"any","hmin":15,"hmax":54}]}');
   insert into public.holes (city_id,hole,par,stroke_index,yards) select c.id,h,(array[${par}])[h],(array[${si}])[h],jsonb_build_object('black',380+h,'blue',350+h) from public.cities c, generate_series(1,18) h where c.name='${NAME}';
   ${names.map((n, i) => `${login(mail(i + 1))} insert into public.participants (city_id,full_name,login_id,playing_handicap,hcp_mode,gender,home_club) select id,'${n}','${uid(i + 1)}',${hcp[i]},'set','M','Test Club' from public.cities where name='${NAME}';`).join("\n")}
   insert into public.hole_scores (participant_id,round,hole,strokes) select p.id,1,h.hole,h.par+((h.hole+p.id)%2) from public.participants p join public.holes h on h.city_id=p.city_id join public.cities c on c.id=p.city_id where c.name='${NAME}' and (p.full_name='Test Player Four' or (p.full_name='Test Player Two' and h.hole<10));
   insert into public.tee_groups (city_id,day,round,group_no,start_time,start_hole,members) select c.id,1,1,1,'07:00',14,(select array_agg(p.id order by p.id) from public.participants p where p.city_id=c.id) from public.cities c where c.name='${NAME}';
   insert into public.event_sponsors (city_id,name,title,sort) select id,x.n,x.t,x.s from public.cities, (values ('Aurum Bank','Title sponsor',0),('Northpeak Motors','Car partner',1),('Kaveri Water','Water partner',2)) x(n,t,s) where name='${NAME}'; commit;`);
  return { event: +sql(`select id from public.cities where name='${NAME}'`), name: NAME, admin: { email: ADMIN, password: PW }, players: names.map((n, i) => ({ name: n, user_id: uid(i + 1), password: PW, handicap: hcp[i] })) };
}
export async function token(email) { const r = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: PUB, "Content-Type": "application/json" }, body: JSON.stringify({ email, password: PW }) }); const j = await r.json(); if (!j.access_token) throw new Error(JSON.stringify(j)); return j.access_token; }
/** REST call as anon (tok null) or a signed-in user */
export async function api(path, { tok, method = "GET", body, headers = {} } = {}) { const r = await fetch(API + path, { method, headers: { apikey: PUB, Authorization: `Bearer ${tok || PUB}`, "Content-Type": "application/json", ...headers }, body: body === undefined ? undefined : typeof body === "string" || body instanceof Uint8Array ? body : JSON.stringify(body) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { status: r.status, body: j }; }
if (process.argv[1]?.endsWith("env.mjs")) { if (process.argv[2] === "down") { down(); console.log("removed"); } else console.log(JSON.stringify(up(), null, 1)); }
