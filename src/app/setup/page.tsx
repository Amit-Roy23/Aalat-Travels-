"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Rocket } from "lucide-react";
import { api } from "@/lib/client";
import { Button, Field } from "@/components/ui";
import { LogoSeal } from "@/components/logo";
import { AuthArt } from "../login/auth-art";
import { normalizeUserId, secretProblem, userIdProblem } from "@/lib/credentials";

export default function SetupPage() {
  const router = useRouter();
  const [f, setF] = useState({ setupKey: "", companyName: "Aalat Travels", name: "", userId: "", email: "", password: "", demo: false });
  const [keyRequired, setKeyRequired] = useState(true);
  const [keyConfigured, setKeyConfigured] = useState(true);
  const [idTouched, setIdTouched] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ needsSetup: boolean; keyRequired: boolean; keyConfigured: boolean }>("/api/setup")
      .then((r) => (r.needsSetup ? (setKeyRequired(r.keyRequired), setKeyConfigured(r.keyConfigured)) : router.replace("/login")))
      .catch((e) => setErr(e.message));
  }, [router]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    const problem = userIdProblem(f.userId) || secretProblem(f.password, "admin");
    if (problem) return setErr(problem);
    setBusy(true);
    try {
      await api("/api/setup", { body: { ...f, userId: normalizeUserId(f.userId) } });
      window.location.href = "/dashboard";
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="grid min-h-dvh lg:h-dvh lg:grid-cols-[1.05fr_1fr] lg:overflow-hidden">
      <AuthArt />
      <div className="scrollbar-thin flex px-5 py-10 lg:h-dvh lg:overflow-y-auto lg:py-8">
        <form onSubmit={submit} className="m-auto w-full max-w-md">
          <LogoSeal className="mx-auto mb-6 h-24 w-24 shadow-card lg:hidden" />
          <span className="chip bg-brand-soft text-brand-ink">First-time setup</span>
          <h1 className="mt-3 font-display text-3xl font-extrabold tracking-tight">Create your admin account</h1>
          <p className="mt-1.5 text-sm text-muted">This runs once. You can add your sales team afterwards.</p>
          {err && <div className="mt-5 rounded-xl bg-coral-soft px-3.5 py-2.5 text-sm font-medium text-coral">{err}</div>}
          <div className="mt-5 space-y-3.5">
            {keyRequired && (
              <Field label="Setup key" hint="From your developer. It's needed once, to create the first admin.">
                <input className="input h-11 font-mono" type="password" value={f.setupKey} onChange={(e) => setF({ ...f, setupKey: e.target.value })} required autoFocus autoComplete="off" />
              </Field>
            )}
            {keyRequired && !keyConfigured && <p className="rounded-xl bg-sun-soft px-3 py-2 text-sm text-ink">Setup is locked until your developer adds the setup key on the server.</p>}
            <Field label="Company name">
              <input className="input h-11" value={f.companyName} onChange={(e) => setF({ ...f, companyName: e.target.value })} required />
            </Field>
            <div className="grid gap-3.5 sm:grid-cols-2">
              <Field label="Your name">
                <input className="input h-11" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value, userId: idTouched ? f.userId : (e.target.value.trim().split(/\s+/)[0] ?? "").toLowerCase().replace(/[^a-z0-9._-]/g, "") })} required autoFocus={!keyRequired} />
              </Field>
              <Field label="Your User ID (to sign in)" hint="e.g. souvik or admin">
                <input className="input h-11 font-mono" value={f.userId} onChange={(e) => (setIdTouched(true), setF({ ...f, userId: e.target.value.toLowerCase().replace(/\s/g, "") }))} required autoCapitalize="none" spellCheck={false} autoComplete="username" />
              </Field>
            </div>
            <Field label="Email (optional)" hint="You can also sign in with it">
              <input className="input h-11" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
            </Field>
            <Field label="Password" hint="At least 8 characters — letters, numbers and a symbol">
              <input className="input h-11" type="password" minLength={8} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required autoComplete="new-password" />
            </Field>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-surface p-3.5">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[rgb(var(--brand))]" checked={f.demo} onChange={(e) => setF({ ...f, demo: e.target.checked })} />
              <span className="text-sm">
                <span className="font-semibold">Load demo data (for trying out only)</span>
                <span className="block text-muted">Fills the CRM with sample leads, invoices and chats. Leave this off for your real business — you can load or remove demo data later in Settings.</span>
              </span>
            </label>
          </div>
          <Button type="submit" size="lg" className="mt-5 w-full" loading={busy} icon={<Rocket className="h-4 w-4" />}>
            Launch workspace
          </Button>
        </form>
      </div>
    </div>
  );
}
