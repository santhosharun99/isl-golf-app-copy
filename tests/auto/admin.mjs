/* Automatic test of the whole admin (app.html). Works only on its own fake events and removes them at the end.
 *   TAG=aad node tests/auto/admin.mjs                 all sections, wide and phone
 *   TAG=aad WIDTH=390 node tests/auto/admin.mjs regs  one section, one width
 *   TAG=aad node tests/auto/admin.mjs coverage        controls that no section has used (after a run)
 *   TAG=aad node tests/auto/admin.mjs prove           breaks the app on purpose and checks that the test notices */
import { spawn } from "node:child_process"; import { existsSync, readdirSync, readFileSync } from "node:fs"; import { fileURLToPath } from "node:url";
const ME = fileURLToPath(import.meta.url), HERE = ME.replace(/admin\.mjs$/, ""), TAG = (process.env.TAG || "aad").replace(/[^a-z0-9]/g, "");
const SECTIONS = ["nav", "layout", "events", "details", "regs", "import", "players", "course", "format", "cats", "groups", "scores", "cards", "sponsors", "places", "watch", "multi", "text", "rest"];
const run = (s, w, env = {}, quiet) => new Promise(done => { const t0 = Date.now(), p = spawn(process.execPath, [ME, s], { env: { ...process.env, TAG, WIDTH: w, SECTION: s, ONE: "1", ...env } }); let out = ""; p.stdout.on("data", d => out += d); p.stderr.on("data", d => out += d); p.on("close", code => { if (!quiet) console.log(out.trim() + `\n(${s} ${w}: ${Math.round((Date.now() - t0) / 1000)} s)`); done({ code, out }); }); });
const arg = process.argv[2] || "all";
if (process.env.ONE) await one(arg);
else if (arg === "coverage") coverage();
else if (arg === "prove") await prove();
else {
  const list = (arg === "all" ? SECTIONS : arg.split(",")), W = process.env.WIDTH ? [+process.env.WIDTH] : [1440, 390], jobs = list.flatMap(s => s === "layout" ? [[s, 1440]] : W.map(w => [s, w])); let n = 0, p = 0, f = 0, i = 0;
  for (const s of list) if (!SECTIONS.includes(s)) { console.log("There is no section " + s + ". Sections: " + SECTIONS.join(", ")); process.exit(2); }
  await Promise.all([0, 1].map(async () => { while (i < jobs.length) { const r = await run(...jobs[i++]), m = r.out.match(/TOTAL .*? (\d+) checks, (\d+) passed, (\d+) failed/); if (m) { n += +m[1]; p += +m[2]; f += +m[3]; } else { n++; f++; console.log("FAIL the section stopped before its end"); } } }));
  if (arg === "all") coverage(); console.log(`ALL ${n} checks, ${p} passed, ${f} failed`); process.exit(f ? 1 : 0);
}
async function one(s) {
  const L = await import("./admin-lib.mjs"); let bad = 1;
  const stop = setTimeout(() => { console.log("FAIL the section took longer than 4 minutes"); process.exit(1); }, 240000); stop.unref();
  try { await L.up(); const m = await import(`./admin-${["cats", "scores", "cards", "rest", "groups", "course", "format", "players", "import"].includes(s) ? "game" : "event"}.mjs`); await m[s](L); }
  catch (e) { L.ok(`section ${s} runs to its end`, false, e.stack.split("\n").slice(0, 5).join(" ")); }
  try { bad = await L.finish(); } catch (e) { console.log("FAIL clean-up: " + e.message); }
  process.exit(bad ? 1 : 0);
}
function coverage() {
  const seen = new Set(), used = new Set(), D = `/tmp/${TAG}/`; for (const f of existsSync(D) ? readdirSync(D).filter(f => /^cov-.*json$/.test(f)) : []) { const j = JSON.parse(readFileSync(D + f)); j.seen.forEach(k => seen.add(k)); j.used.forEach(k => used.add(k)); }
  const not = [...seen].filter(k => !used.has(k)).sort(); console.log(`COVERAGE ${seen.size} kinds of control were on screen, ${seen.size - not.length} were used, ${not.length} were not:`); not.forEach(k => console.log("  NOT USED " + k));
}
/** Each entry breaks one thing in the app (only in the test browser) and names the check that must then fail. */
async function prove() {
  const P = JSON.parse(readFileSync(HERE + "admin-prove.json", "utf8")); let f = 0;
  await Promise.all([0, 1].map(async () => { while (P.length) { const x = P.shift(), r = await run(x.section, 1440, { MUTATE: JSON.stringify(x), TAG: TAG + "pv" + "abcdefghijklmnop"[P.length] }, true), hit = r.out.split("\n").find(l => l.startsWith("FAIL") && l.includes(x.expect)); if (!hit) f++; console.log(`${hit ? "PASS" : "FAIL"} [prove] with "${x.why}" the check "${x.expect}" ${hit ? "fails, as it must" : "did NOT fail"}`); } }));
  process.exit(f ? 1 : 0);
}
