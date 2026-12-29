"use client";
import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { neutrals, hues } from "@nmao/design-tokens";

// =====================================================================
// Sponsor self-serve portal (Phase D). A signed-in sponsor manages ONLY
// their own row — every read/write goes through the sponsor_self_* RPCs,
// which derive the sponsor from auth.uid(), so cross-sponsor access is
// impossible. First login claims the sponsor row by verified email.
// =====================================================================

const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

type Sponsor = {
  id: string; company_name: string; tagline: string | null; contact_name: string | null;
  contact_email: string | null; contact_phone: string | null; website: string | null;
  logo_url: string | null; status: string; tier_name: string | null; product_slots: number;
  product_count: number; has_billing: boolean;
};
type Product = {
  id: string; name: string; description: string | null; image_url: string | null;
  price_display: string | null; product_url: string; sort_order: number; approved_at: string | null;
};
type Stats = { impressions: number; ad_clicks: number; product_clicks: number };
type Phase = "loading" | "signedout" | "nosponsor" | "ready";

export default function SponsorPortal() {
  const supabase = createClient();
  const [phase, setPhase] = useState<Phase>("loading");
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [sponsor, setSponsor] = useState<Sponsor | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [claimErr, setClaimErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    const { data: got } = await supabase.rpc("sponsor_self_get");
    let row = (got as Sponsor[] | null)?.[0] ?? null;
    if (!row) {
      const { data: claimed, error } = await supabase.rpc("sponsor_self_claim");
      if (error || !claimed) { setClaimErr(error?.message || "No sponsor account found for your email."); setPhase("nosponsor"); return; }
      const re = await supabase.rpc("sponsor_self_get");
      row = (re.data as Sponsor[] | null)?.[0] ?? null;
    }
    if (!row) { setPhase("nosponsor"); return; }
    setSponsor(row);
    const [p, s] = await Promise.all([supabase.rpc("sponsor_self_products"), supabase.rpc("sponsor_self_stats")]);
    setProducts((p.data as Product[]) ?? []);
    setStats(((s.data as Stats[] | null)?.[0]) ?? { impressions: 0, ad_clicks: 0, product_clicks: 0 });
    setPhase("ready");
  }, [supabase]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { if (data.session) load(); else setPhase("signedout"); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, sess) => { if (sess) load(); else setPhase("signedout"); });
    return () => sub.subscription.unsubscribe();
  }, [supabase, load]);

  async function sendLink() {
    if (!email.trim()) return;
    setBusy("link");
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: typeof location !== "undefined" ? location.href : undefined } });
    setBusy("");
    if (error) setClaimErr(error.message); else setSent(true);
  }

  const upload = useCallback(async (kind: "logo" | "product", file: File): Promise<string | null> => {
    const ext = (file.name.split(".").pop() || "bin").toLowerCase();
    const res = await fetch(`${SUPA}/functions/v1/sponsor-upload-url`, { method: "POST", headers: { "Content-Type": "application/json", apikey: ANON, Authorization: `Bearer ${ANON}` }, body: JSON.stringify({ kind, ext }) });
    const j = await res.json();
    if (!j.ok) throw new Error(j.error || "Upload failed.");
    const { error } = await supabase.storage.from(j.bucket).uploadToSignedUrl(j.path, j.token, file);
    if (error) throw new Error(error.message);
    return j.publicUrl as string;
  }, [supabase]);

  async function saveProfile() {
    if (!sponsor) return;
    setBusy("profile"); setMsg("");
    const { error } = await supabase.rpc("sponsor_self_update", { p: {
      tagline: sponsor.tagline ?? "", website: sponsor.website ?? "",
      contact_name: sponsor.contact_name ?? "", contact_phone: sponsor.contact_phone ?? "",
    } });
    setBusy("");
    setMsg(error ? error.message : "Saved.");
  }

  async function pickLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file || !sponsor) return;
    setBusy("logo"); setMsg("");
    try {
      const url = await upload("logo", file);
      await supabase.rpc("sponsor_self_update", { p: { logo_url: url } });
      setSponsor({ ...sponsor, logo_url: url });
    } catch (x) { setMsg((x as Error).message); } finally { setBusy(""); }
  }

  async function saveProduct(p: Product) {
    setBusy(`prod-${p.id || "new"}`); setMsg("");
    const { error } = await supabase.rpc("sponsor_self_upsert_product", { p: {
      id: p.id || null, name: p.name, description: p.description ?? "", image_url: p.image_url ?? "",
      price_display: p.price_display ?? "", product_url: p.product_url, sort_order: p.sort_order,
    } });
    setBusy("");
    if (error) { setMsg(error.message); return; }
    await load();
  }
  async function deleteProduct(id: string) {
    if (!id) { setProducts((ps) => ps.filter((x) => x.id)); return; }
    setBusy(`del-${id}`);
    await supabase.rpc("sponsor_self_delete_product", { p_id: id });
    setBusy(""); await load();
  }

  async function manageBilling() {
    setBusy("billing"); setMsg("");
    const { data: sess } = await supabase.auth.getSession();
    const token = sess.session?.access_token;
    try {
      const res = await fetch(`${SUPA}/functions/v1/sponsor-billing-portal`, { method: "POST", headers: { "Content-Type": "application/json", apikey: ANON, Authorization: `Bearer ${token ?? ANON}` }, body: JSON.stringify({ origin: location.origin }) });
      const j = await res.json();
      if (j?.url) { location.href = j.url; return; }
      setMsg(j?.error || "Billing portal isn’t available yet — contact support@nmao.us.");
    } catch { setMsg("Billing portal isn’t available yet — contact support@nmao.us."); }
    finally { setBusy(""); }
  }

  const wrap: React.CSSProperties = { maxWidth: 640, margin: "0 auto", padding: "32px 18px", color: neutrals.text, fontFamily: "Inter, system-ui, sans-serif" };
  const input: React.CSSProperties = { width: "100%", padding: 11, borderRadius: 10, border: `1px solid ${neutrals.border}`, background: "#0e0e11", color: neutrals.text, fontSize: 15, marginBottom: 10 };
  const lbl: React.CSSProperties = { fontSize: 12.5, color: neutrals.muted, marginBottom: 4, display: "block" };
  const card: React.CSSProperties = { background: neutrals.surface, border: `1px solid ${neutrals.border}`, borderRadius: 14, padding: 16, marginBottom: 16 };
  const btn: React.CSSProperties = { padding: "11px 18px", borderRadius: 11, border: "none", cursor: "pointer", fontWeight: 700, color: "#141210", background: hues.gold.base, fontSize: 14 };
  const ghost: React.CSSProperties = { padding: "9px 14px", borderRadius: 10, border: `1px solid ${neutrals.border}`, background: "transparent", color: neutrals.muted, cursor: "pointer", fontSize: 13 };

  if (phase === "loading") return <div style={wrap}><p style={{ color: neutrals.muted }}>Loading…</p></div>;

  if (phase === "signedout") return (
    <div style={wrap}>
      <h1 style={{ fontFamily: "Georgia, serif", fontSize: 28, marginBottom: 6 }}>Sponsor portal</h1>
      <p style={{ color: neutrals.muted, marginBottom: 18 }}>Sign in with the email you used to sign up as a sponsor.</p>
      {sent ? (
        <div style={card}><p>Check <b>{email}</b> for a sign-in link.</p></div>
      ) : (
        <div style={card}>
          <label style={lbl}>Email</label>
          <input style={input} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
          <button style={{ ...btn, opacity: busy ? 0.6 : 1 }} disabled={!!busy} onClick={sendLink}>Send sign-in link</button>
          {claimErr ? <p style={{ color: "#E07070", fontSize: 13, marginTop: 10 }}>{claimErr}</p> : null}
        </div>
      )}
      <p style={{ color: neutrals.muted, fontSize: 13 }}>Not a sponsor yet? <a href="/sponsor" style={{ color: hues.gold.base }}>Sign up here</a>.</p>
    </div>
  );

  if (phase === "nosponsor") return (
    <div style={wrap}>
      <h1 style={{ fontFamily: "Georgia, serif", fontSize: 28, marginBottom: 6 }}>No sponsor account</h1>
      <div style={card}>
        <p style={{ color: neutrals.muted }}>{claimErr || "We couldn’t find a sponsor account for your email."}</p>
        <p style={{ color: neutrals.muted, fontSize: 13, marginTop: 8 }}>Sign up at <a href="/sponsor" style={{ color: hues.gold.base }}>/sponsor</a>, or email support@nmao.us if this is a mistake.</p>
      </div>
      <button style={ghost} onClick={() => supabase.auth.signOut()}>Sign out</button>
    </div>
  );

  // ---- ready ----
  const s = sponsor!;
  const statusColor = s.status === "active" ? "#5A9A6A" : s.status === "pending" ? hues.gold.base : "#E07070";
  return (
    <div style={wrap}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
        <h1 style={{ fontFamily: "Georgia, serif", fontSize: 26, margin: 0 }}>{s.company_name}</h1>
        <button style={ghost} onClick={() => supabase.auth.signOut()}>Sign out</button>
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 18, fontSize: 13 }}>
        <span style={{ color: statusColor, fontWeight: 700, textTransform: "capitalize" }}>{s.status}</span>
        {s.tier_name ? <span style={{ color: neutrals.muted }}>· {s.tier_name}</span> : <span style={{ color: neutrals.muted }}>· no plan</span>}
      </div>

      {stats ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 12, marginBottom: 16 }}>
          {[["Ad views", stats.impressions], ["Ad clicks", stats.ad_clicks], ["Product clicks", stats.product_clicks]].map(([k, v]) => (
            <div key={k as string} style={{ ...card, marginBottom: 0, padding: 12 }}>
              <div style={{ fontSize: 12, color: neutrals.muted }}>{k}</div>
              <div style={{ fontSize: 22, fontWeight: 700 }}>{Number(v).toLocaleString()}</div>
            </div>
          ))}
        </div>
      ) : null}

      <div style={card}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Profile</h2>
        <label style={lbl}>Logo {s.logo_url ? "✓" : ""}</label>
        <input type="file" accept="image/*" onChange={pickLogo} disabled={busy === "logo"} style={{ ...input, padding: 8 }} />
        <label style={lbl}>Tagline</label>
        <input style={input} value={s.tagline ?? ""} onChange={(e) => setSponsor({ ...s, tagline: e.target.value })} />
        <label style={lbl}>Website</label>
        <input style={input} value={s.website ?? ""} onChange={(e) => setSponsor({ ...s, website: e.target.value })} placeholder="https://" />
        <div style={{ display: "flex", gap: 10 }}>
          <div style={{ flex: 1 }}><label style={lbl}>Contact name</label><input style={input} value={s.contact_name ?? ""} onChange={(e) => setSponsor({ ...s, contact_name: e.target.value })} /></div>
          <div style={{ flex: 1 }}><label style={lbl}>Phone</label><input style={input} value={s.contact_phone ?? ""} onChange={(e) => setSponsor({ ...s, contact_phone: e.target.value })} /></div>
        </div>
        <button style={{ ...btn, opacity: busy === "profile" ? 0.6 : 1 }} disabled={busy === "profile"} onClick={saveProfile}>Save profile</button>
      </div>

      <div style={card}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <h2 style={{ fontSize: 16, margin: 0 }}>Store products</h2>
          <span style={{ fontSize: 12, color: neutrals.muted }}>{s.product_count}/{s.product_slots} used</span>
        </div>
        <p style={{ fontSize: 12, color: neutrals.muted, margin: "6px 0 12px" }}>Edits go back into review before they show in the app.</p>
        {products.map((p, i) => (
          <div key={p.id || `new-${i}`} style={{ border: `1px solid ${neutrals.border}`, borderRadius: 10, padding: 12, marginBottom: 10 }}>
            <input style={input} placeholder="Product name" value={p.name} onChange={(e) => setProducts((ps) => ps.map((x, ix) => ix === i ? { ...x, name: e.target.value } : x))} />
            <div style={{ display: "flex", gap: 10 }}>
              <input style={{ ...input, flex: 2 }} placeholder="Product URL (https://)" value={p.product_url} onChange={(e) => setProducts((ps) => ps.map((x, ix) => ix === i ? { ...x, product_url: e.target.value } : x))} />
              <input style={{ ...input, flex: 1 }} placeholder="$29.99" value={p.price_display ?? ""} onChange={(e) => setProducts((ps) => ps.map((x, ix) => ix === i ? { ...x, price_display: e.target.value } : x))} />
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <button style={{ ...btn, padding: "8px 14px", opacity: busy.startsWith("prod") ? 0.6 : 1 }} onClick={() => saveProduct(p)}>Save</button>
              <button style={ghost} onClick={() => deleteProduct(p.id)}>Remove</button>
              <span style={{ fontSize: 12, color: p.approved_at ? "#5A9A6A" : neutrals.muted }}>{p.id ? (p.approved_at ? "live" : "in review") : "new"}</span>
            </div>
          </div>
        ))}
        {s.product_count < s.product_slots ? (
          <button style={ghost} onClick={() => setProducts((ps) => [...ps, { id: "", name: "", description: "", image_url: null, price_display: "", product_url: "", sort_order: ps.length, approved_at: null }])}>+ Add a product</button>
        ) : <p style={{ fontSize: 12, color: neutrals.muted }}>Your plan’s product slots are full.</p>}
      </div>

      <div style={card}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Billing</h2>
        <button style={{ ...btn, opacity: busy === "billing" ? 0.6 : 1 }} disabled={busy === "billing"} onClick={manageBilling}>Manage billing</button>
      </div>

      {msg ? <p style={{ color: msg === "Saved." ? "#5A9A6A" : "#E07070", fontSize: 13 }}>{msg}</p> : null}
    </div>
  );
}
