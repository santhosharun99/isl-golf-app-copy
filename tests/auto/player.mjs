/* Automatic test of everything a visitor or player can reach. LOCAL COPY ONLY.
 *   TAG=apl node tests/auto/player.mjs            lists the sections and runs them all, two at a time
 *   TAG=apl node tests/auto/player.mjs home       runs one section (about a minute or less)
 * One PASS or FAIL line per check; the exit code is 1 when a check failed. Everything it makes is removed again. */
import { spawn } from "node:child_process";
const SECTIONS = { home: "public", register: "public", places: "public", login: "public", watch: "public", rounds: "card", enter: "card", states: "card", offline: "card", tabs: "card", signal: "signal", board: "board", finish: "board", tv: "board", sponsors: "board", widths: "layout", zoom: "layout", self: "layout", monkey390: "monkey", monkey1440: "monkey" };
const want = process.argv[2];
if (!want || want === "all") {
  console.log("Sections:", Object.keys(SECTIONS).join(" ")); const left = Object.keys(SECTIONS); let pass = 0, fail = 0, broken = 0;
  await Promise.all([0, 1].map(async () => { while (left.length) { const s = left.shift(); await new Promise(done => { const c = spawn(process.execPath, [process.argv[1], s], { env: process.env }); let o = ""; c.stdout.on("data", d => o += d); c.stderr.on("data", d => o += d);
    c.on("close", code => { pass += (o.match(/^PASS /gm) || []).length; const f = (o.match(/^FAIL /gm) || []).length; fail += f; if (code && !f) broken++; process.stdout.write(o); done(); }); }); } }));
  console.log(`ALL SECTIONS: ${pass + fail} checks, ${pass} passed, ${fail} failed${broken ? `, ${broken} sections stopped early` : ""}`); process.exit(fail || broken ? 1 : 0);
}
if (!SECTIONS[want]) { console.log("No such section. Choose from:", Object.keys(SECTIONS).join(" ")); process.exit(2); }
const L = await import("./player-lib.mjs"), t0 = Date.now(); let code = 0;
L.env.down();
try { await (await import(`./player-${SECTIONS[want]}.mjs`))[want](); }
catch (e) { L.ok("the section ran to its end", false, e.stack); }
finally { await L.quit()?.catch?.(() => { }); try { await L.clean(); } catch (e) { L.ok("clean up", false, e.message); } }
L.eq("nothing left behind", L.sql(`select (select count(*) from public.cities where name like '${L.NAME}%') + (select count(*) from auth.users where email like 'test-${L.TAG}-%')`), "0");
console.log(`${want}: ${L.tally.pass + L.tally.fail} checks, ${L.tally.pass} passed, ${L.tally.fail} failed, ${Math.round((Date.now() - t0) / 1000)} s`); process.exit(L.tally.fail || code ? 1 : 0);
