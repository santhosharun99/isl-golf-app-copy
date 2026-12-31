/* The two sign-in pages: login.html for players, admin.html for ISL admins. Each turns away the other kind of login.
 * This is only the front door. The database decides who is an admin (is_staff), on every request. */
import { sb, $, frame, signOut, contact } from "./site.js";
const q = new URLSearchParams(location.search);
// Only these pages can be opened after signing in. Anything else is ignored, so a link cannot send people to another site.
const next = (q.get("next") || "").match(/^(?:play\.html#(?:scorecard|leaderboard)|tv\.html\?event=\d{1,5})$/)?.[0] || "", tv = next.startsWith("tv.html");
const admin = document.body.dataset.login === "admin";   // admin.html and login.html share this file
frame("");

function msg(t, ok) { $("#msg").textContent = t || ""; $("#msg").classList.toggle("bad", !ok); }
$("#show").addEventListener("click", () => { const p = $("#pw"), on = p.type === "password"; p.type = on ? "text" : "password"; $("#show").textContent = on ? "Hide password" : "Show password"; $("#show").setAttribute("aria-pressed", on); });

const whoami = async () => { const { data, error } = await sb.rpc("whoami"); if (error) throw error; return data; };
const refuse = async t => { await signOut(); const e = new Error(t); e.plain = true; throw e; };
const playerPage = () => location.replace(next || "play.html"), adminPage = () => location.replace(tv ? next : "app.html");
async function route() {
  const me = await whoami();
  if (admin) return me.is_staff ? adminPage() : refuse("This login does not work here.");
  if (me.is_staff) return refuse("This login does not work here. Use the User ID and password ISL sent you.");
  return me.player ? playerPage() : refuse("This login is not entered in any event. Please " + contact + ".");
}
$("#f").addEventListener("submit", async e => {
  e.preventDefault(); const b = $("#go"); if (b.disabled) return; b.disabled = true; msg("Signing in. Please wait.", true);
  try {
    // a User ID signs in as <userid>@players.islgolf.app; anything with an @ is used as typed (admins, older players)
    const id = $("#em").value.trim().toLowerCase(), email = id.includes("@") ? id : id + "@players.islgolf.app";
    const { error } = await sb.auth.signInWithPassword({ email, password: $("#pw").value });
    if (error && /invalid/i.test(error.message)) { const x = new Error(admin ? "The email address or password is not correct. Check both and try again." : `The User ID or password is not correct. Check both and try again. Still not working? Please ${contact}.`); x.plain = true; throw x; }
    if (error) throw error;
    await route(); $("#pw").value = "";
  } catch (err) { msg(err.plain ? err.message : err.status === 429 ? "Too many tries. Wait a few minutes and try again." : "We could not reach the server. Check your internet connection and try again."); }
  finally { b.disabled = false; }
});

if (q.get("again")) msg("Please sign in again. Strokes saved on this phone are safe.", true);
// already signed in? go straight through
try {
  const { data: { session } } = await sb.auth.getSession();
  if (session) { const me = await whoami(); if (me?.is_staff) adminPage(); else if (me?.player && !admin) playerPage(); }
} catch { /* stay on the form */ }
