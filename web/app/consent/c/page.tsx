"use client";

import { useEffect, useState } from "react";

// =====================================================================
// Guardian consent page — consent.nmao.us/c?token=…  (Duel Path B, §8)
// Public page (no account). Reads the tokened link, shows the MASKED child +
// school + a plain-language release, and lets the guardian approve by e-signature
// (the counsel-approved VPC method). Public-display is an explicit, off-by-default
// toggle granted in the SAME session (per counsel). Calls the JWT-off EFs
// get-consent-request / submit-consent with the public anon key.
// =====================================================================

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL as string;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string;

type Req = { child_name: string; school: string; gates: string[]; agreement_version: string; status: string };

async function ef<T>(name: string, body: unknown): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: ANON, Authorization: `Bearer ${ANON}` },
    body: JSON.stringify(body),
  });
  return res.json();
}

export default function ConsentPage() {
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [req, setReq] = useState<Req | null>(null);
  const [error, setError] = useState<string | null>(null);

  // form state
  const [legalName, setLegalName] = useState("");
  const [isGuardian, setIsGuardian] = useState(false);
  const [allowPublic, setAllowPublic] = useState(false); // off by default
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<string[] | null>(null);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("token");
    setToken(t);
    if (!t) { setError("This link is invalid."); setLoading(false); return; }
    ef<{ ok: boolean; request?: Req; error?: string }>("get-consent-request", { token: t })
      .then((r) => { if (r.ok && r.request) setReq(r.request); else setError(r.error || "This link is invalid."); })
      .catch(() => setError("Something went wrong. Please try again."))
      .finally(() => setLoading(false));
  }, []);

  const requestsPublic = !!req?.gates?.includes("public");

  async function submit() {
    if (!token) return;
    if (!legalName.trim()) { setError("Please type your full legal name to sign."); return; }
    if (!isGuardian) { setError("Please confirm you are the parent or legal guardian."); return; }
    setError(null); setSubmitting(true);
    type SubmitRes = { ok: boolean; gates_granted?: string[]; error?: string };
    const r = await ef<SubmitRes>("submit-consent", {
      token, method: "esign_release", legal_name: legalName.trim(),
      grant: { public: requestsPublic && allowPublic, commercial: false },
    }).catch((): SubmitRes => ({ ok: false, error: "Something went wrong." }));
    setSubmitting(false);
    if (r.ok) setDone(r.gates_granted || []);
    else setError(r.error || "Could not record your approval.");
  }

  return (
    <main style={S.page}>
      <div style={S.card}>
        <div style={S.brand}>DUELIVERSE</div>

        {loading ? (
          <p style={S.muted}>Loading…</p>
        ) : done ? (
          <Done granted={done} />
        ) : error && !req ? (
          <>
            <h1 style={S.h1}>This link can’t be used</h1>
            <p style={S.muted}>{error}</p>
            <p style={S.fine}>Need help? Email <a style={S.link} href="mailto:support@nmao.us">support@nmao.us</a></p>
          </>
        ) : req ? (
          <>
            <h1 style={S.h1}>A parent/guardian approval is needed</h1>
            <p style={S.body}>
              <b>{req.child_name}</b>{req.school ? <> at <b>{req.school}</b></> : null} would like to take part in
              NMAO Dueliverse — a crowd-voted martial-arts app.
            </p>

            <div style={S.info}>
              <p style={S.infoTitle}>What this means — and the safety built in:</p>
              <ul style={S.ul}>
                <li>Duels are short martial-arts videos the crowd watches and votes on.</li>
                <li>Names are shown as <b>first name + last initial only</b> — never a full name, age, or address.</li>
                <li><b>No messaging</b> between members. No private contact with your child.</li>
                <li>Every duel can be reported and is moderated; prizes ship to the <b>dojo</b>, never a home address.</li>
                <li>Nothing about your child is shown publicly until you approve below.</li>
              </ul>
            </div>

            {/* The versioned release */}
            <div style={S.release}>
              <p style={S.releaseText}>
                I am the parent or legal guardian of the child named above. I have read how NMAO Dueliverse works,
                and I consent to NMAO (Nmao Inc.) collecting and processing my child’s information to operate the
                app{requestsPublic ? ", and — if I turn on the option below — to publicly displaying my child’s submitted duel videos and likeness for crowd voting" : ""}.
                I understand I can review or withdraw this consent at any time by contacting support@nmao.us.
              </p>
              <p style={S.version}>Agreement version {req.agreement_version}</p>
            </div>

            {requestsPublic ? (
              <label style={S.toggleRow}>
                <input type="checkbox" checked={allowPublic} onChange={(e) => setAllowPublic(e.target.checked)} style={S.checkbox} />
                <span style={S.toggleText}>
                  Let others watch and vote on {req.child_name}’s duels (public display). You can turn this off anytime.
                </span>
              </label>
            ) : null}

            <label style={S.field}>
              <span style={S.label}>Type your full legal name to sign</span>
              <input value={legalName} onChange={(e) => setLegalName(e.target.value)} placeholder="Full legal name" style={S.input} autoComplete="name" />
            </label>

            <label style={S.toggleRow}>
              <input type="checkbox" checked={isGuardian} onChange={(e) => setIsGuardian(e.target.checked)} style={S.checkbox} />
              <span style={S.toggleText}>I am the parent/legal guardian of this child and I agree.</span>
            </label>

            {error ? <p style={S.err}>{error}</p> : null}

            <button onClick={submit} disabled={submitting} style={{ ...S.btn, opacity: submitting ? 0.6 : 1 }}>
              {submitting ? "Submitting…" : "Approve"}
            </button>
            <p style={S.fine}>No charge, ever. Questions? <a style={S.link} href="mailto:support@nmao.us">support@nmao.us</a></p>
          </>
        ) : null}
      </div>
    </main>
  );
}

function Done({ granted }: { granted: string[] }) {
  const pub = granted.includes("public");
  return (
    <>
      <h1 style={S.h1}>You’re all set ✓</h1>
      <p style={S.body}>
        Thank you. Your approval is recorded{pub ? " — your child’s duels can now be watched and voted on by the crowd" : " — your child can take part in dueling"}.
      </p>
      <p style={S.muted}>
        You can change or withdraw this at any time by emailing <a style={S.link} href="mailto:support@nmao.us">support@nmao.us</a>.
      </p>
    </>
  );
}

const GOLD = "#C89B3C";
const S: Record<string, React.CSSProperties> = {
  page: { minHeight: "100vh", background: "#0b0b0d", color: "#F5F0E8", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "32px 16px", fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif" },
  card: { width: "100%", maxWidth: 480, background: "#141416", border: "1px solid #242427", borderRadius: 18, padding: 24 },
  brand: { color: GOLD, fontWeight: 800, letterSpacing: 3, fontSize: 13, textAlign: "center", marginBottom: 18 },
  h1: { fontSize: 22, fontWeight: 800, margin: "0 0 10px" },
  body: { fontSize: 15, lineHeight: 1.5, color: "#e9e3d8", margin: "0 0 14px" },
  muted: { fontSize: 14, lineHeight: 1.5, color: "#b8b0a4" },
  fine: { fontSize: 12, color: "#7a7060", marginTop: 14 },
  info: { background: "#0e0e11", border: "1px solid #242427", borderRadius: 12, padding: "12px 14px", marginBottom: 14 },
  infoTitle: { fontSize: 13, fontWeight: 700, margin: "0 0 6px", color: "#e9e3d8" },
  ul: { margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.6, color: "#b8b0a4" },
  release: { background: "#0e0e11", border: "1px solid #242427", borderRadius: 12, padding: "12px 14px", marginBottom: 14 },
  releaseText: { fontSize: 13, lineHeight: 1.55, color: "#cfc8bb", margin: 0 },
  version: { fontSize: 11, color: "#7a7060", margin: "8px 0 0" },
  field: { display: "block", marginBottom: 14 },
  label: { display: "block", fontSize: 13, fontWeight: 600, marginBottom: 6, color: "#e9e3d8" },
  input: { width: "100%", boxSizing: "border-box", background: "#0e0e11", border: "1px solid #2a2a2e", borderRadius: 10, padding: "12px 14px", color: "#F5F0E8", fontSize: 16 },
  toggleRow: { display: "flex", gap: 10, alignItems: "flex-start", marginBottom: 14, cursor: "pointer" },
  checkbox: { marginTop: 3, width: 18, height: 18, accentColor: GOLD, flexShrink: 0 },
  toggleText: { fontSize: 13, lineHeight: 1.5, color: "#cfc8bb" },
  btn: { width: "100%", background: GOLD, color: "#141210", fontWeight: 800, fontSize: 16, border: "none", borderRadius: 12, padding: "14px 0", cursor: "pointer" },
  err: { color: "#ff6b6b", fontSize: 13, margin: "0 0 12px" },
  link: { color: GOLD, textDecoration: "none" },
};
