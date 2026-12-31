/* Helpers for sense.mjs. LOCAL COPY only. */
import { existsSync, mkdirSync } from "node:fs";
import * as env from "../env.mjs";
export const TAG = (process.env.TAG || "t").replace(/[^a-z0-9]/g, "");
const P = [process.env.PPTR, "/tmp/test/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js", "/tmp/test/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js"].find(x => x && existsSync(x));
const puppeteer = (await import(P)).default;
export const BASE = "http://127.0.0.1:8080/", SHOT = process.env.SHOT || "";
if (SHOT) mkdirSync(SHOT, { recursive: true });
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const q = s => "'" + String(s).replace(/'/g, "''") + "'";
export const res = { n: 0, bad: 0 };
export function check(name, ok, why = "") { res.n++; if (!ok) res.bad++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !why ? "" : `  -> ${String(why).slice(0, 700)}`}`); return !!ok; }
/** A wish, not a fault: printed, never counted as a failure */
export const nice = (name, ok, why = "") => console.log(`${ok ? "OK  " : "NICE"} ${name}${ok ? "" : `  -> ${String(why).slice(0, 300)}`}`);
export const same = (name, got, want) => check(name, got === want, `got ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
let browser = null;
export const open = async () => browser ||= await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox", "--disable-dev-shm-usage"], headless: true });
export const close = async () => { await browser?.close(); browser = null; };
export const SIZES = { phone: [390, 780], small: [340, 640], wide: [1440, 860] };
/** A fresh visitor. p.problems collects errors, failed requests and foreign hosts. p.dialogs collects questions (always answered OK). */
export async function visitor(size = "phone", { tz = "Asia/Kolkata" } = {}) {
  const ctx = await (await open()).createBrowserContext(), p = await ctx.newPage(), [width, height] = SIZES[size];
  await p.setViewport({ width, height, hasTouch: size !== "wide", isMobile: size !== "wide" }); await p.emulateTimezone(tz);
  p.problems = []; p.dialogs = []; p.ctx = ctx;
  p.on("pageerror", e => p.problems.push("error: " + e.message));
  p.on("console", m => { if (m.type() === "error") p.problems.push("console: " + m.text()); });
  p.on("requestfailed", r => { const why = r.failure()?.errorText; if (why !== "net::ERR_ABORTED") p.problems.push(`failed: ${r.url()} ${why}`); });
  p.on("request", r => { const u = r.url(); if (/^https?:/.test(u) && !/^http:\/\/127\.0\.0\.1[:/]/.test(u) && !/youtube/.test(u)) p.problems.push("other host: " + u); });
  p.on("dialog", d => { p.dialogs.push(d.message()); d.accept(); });
  return p;
}
export const words = (p, sel = "body") => p.$eval(sel, e => e.innerText.replace(/\s+/g, " ").trim()).catch(() => "");
export const go = async (p, path) => { await p.goto("about:blank"); await p.goto(BASE + path, { waitUntil: "networkidle0", timeout: 20000 }); };
export const waitText = async (p, t, ms = 9000) => { try { await p.waitForFunction(x => document.body.innerText.toLowerCase().includes(x.toLowerCase()), { timeout: ms, polling: 100 }, t); return true; } catch { return false; } };
/** Presses the visible button or link with exactly these words, with a real click */
export async function press(p, text, within = "body", nth = 0) {
  const h = await p.evaluateHandle((t, w, n) => [...document.querySelectorAll(`${w} button, ${w} a, ${w} summary, ${w} label.ab`)].filter(e => e.getClientRects().length && !e.disabled && ((x => x === t || x.startsWith(t + ":"))(e.innerText.replace(/\s+/g, " ").trim().replace(" :", ":"))))[n], text, within, nth);
  const el = h.asElement(); if (!el) throw new Error(`No button "${text}" on ${p.url()}`); await el.scrollIntoView(); await el.click();
}
export const type = async (p, sel, v) => { await p.$eval(sel, e => e.scrollIntoView({ block: "center" })); await p.click(sel, { count: 3 }); await p.keyboard.press("Backspace"); await p.type(sel, String(v)); };
export const shot = async (p, name, full = true) => { if (SHOT) { await p.screenshot({ path: `${SHOT}/${name}.png`, fullPage: full }).catch(() => {}); } };
export async function signIn(p, id, pw = env.PW, admin = false) {
  await go(p, admin ? "admin.html" : "login.html"); await p.type("#em", id); await p.type("#pw", pw);
  await Promise.all([p.waitForNavigation({ waitUntil: "networkidle0" }).catch(() => {}), p.click("#go")]); await sleep(300);
}
export { env };
