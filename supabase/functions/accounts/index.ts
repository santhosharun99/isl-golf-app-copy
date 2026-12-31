import { createClient } from "npm:@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const caller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const { data: staff, error: se } = await caller.rpc("is_staff");
    if (se || !staff) return json({ error: "Only admins can manage accounts" }, 403);
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const body = await req.json();
    const list: any[] = Array.isArray(body.accounts) ? body.accounts : [body];
    const out = [];
    // This function only makes player logins. It never gives admin rights and never touches the login of an admin.
    const { data: admins, error: le } = await admin.from("staff").select("email"); if (le) throw le;
    const staffEmails = new Set((admins ?? []).map((x: any) => String(x.email).toLowerCase()));
    for (const a of list) {
      const email = String(a.email || "").trim().toLowerCase();
      if (!email || !/@/.test(email)) { out.push({ email, ok: false, error: "no email" }); continue; }
      if (a.admin || staffEmails.has(email)) { out.push({ email, ok: false, error: "This is the login of an admin. It cannot be changed here." }); continue; }
      const meta = a.full_name ? { full_name: String(a.full_name) } : undefined;
      let created = false, updated = false, existed = false, err = null;
      const { error: ce } = await admin.auth.admin.createUser({ email, password: a.password || undefined, email_confirm: true, user_metadata: meta });
      if (!ce) created = true;
      else if (/already|registered|exists/i.test(ce.message)) {
        existed = true;
        if (a.password && !a.keep_existing) {
          let page = 1, found: any = null;
          while (!found && page < 50) { const { data } = await admin.auth.admin.listUsers({ page, perPage: 1000 }); found = data.users.find((u: any) => (u.email || "").toLowerCase() === email); if (data.users.length < 1000) break; page++; }
          if (found) { const { error: ue } = await admin.auth.admin.updateUserById(found.id, { password: a.password, ...(meta ? { user_metadata: meta } : {}) }); if (ue) err = ue.message; else updated = true; }
        }
      } else err = ce.message;
      out.push({ email, ok: !err, created, updated, existed, error: err });
    }
    return json({ results: out });
  } catch (e) { return json({ error: String(e) }, 500); }
});
