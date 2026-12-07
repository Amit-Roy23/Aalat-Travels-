"use client";
import { useEffect, useState } from "react";
import { Copy, KeyRound, MessageCircle, MoreHorizontal, Pencil, Plus, Power, RefreshCw, ShieldCheck, Trash2, UserRound } from "lucide-react";
import { api, useApi } from "@/lib/client";
import { cn, displayPhone, timeAgo, waLink } from "@/lib/format";
import { loginName, normalizeUserId, secretProblem, userIdProblem } from "@/lib/credentials";
import { Avatar, Badge, Button, ErrorState, Field, Menu, MenuItem, Modal, PageLoader, useUi } from "./ui";
import { useMe } from "./session";

type U = { _id: string; name: string; userId?: string; email?: string; phone: string; role: "admin" | "agent"; active: boolean; color: string; lastLoginAt?: string; stats: { open: number; converted: number; total: number } };
type Creds = { name: string; userId: string; secret: string; kind: "PIN" | "Password"; phone?: string };

/** A random 6-digit PIN without repeated or running digits. */
export function newPin() {
  for (;;) {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    const p = String(a[0] % 1000000).padStart(6, "0");
    if (!secretProblem(p, "agent")) return p;
  }
}
const suggestId = (name: string) => normalizeUserId(name.split(/\s+/)[0] ?? "").replace(/[^a-z0-9._-]/g, "").slice(0, 20);

/** Team logins: add people with a User ID and PIN, reset PINs, change roles, deactivate. Used on Team and in Settings. */
export function TeamManager({ embedded }: { embedded?: boolean }) {
  const me = useMe();
  const { toast, confirm } = useUi();
  const { data, error, mutate } = useApi<{ items: U[] }>("/api/users");
  const [adding, setAdding] = useState(false);
  const [resetFor, setResetFor] = useState<{ user: U; promote?: boolean } | null>(null);
  const [editFor, setEditFor] = useState<U | null>(null);
  const [creds, setCreds] = useState<Creds | null>(null);
  if (me.user.role !== "admin") return <ErrorState error={new Error("Only admins can manage users.")} />;
  if (error) return <ErrorState error={error} retry={() => mutate()} />;
  if (!data) return <PageLoader />;

  const patch = async (u: U, body: Record<string, unknown>, msg: string) => {
    try {
      await api(`/api/users/${u._id}`, { method: "PATCH", body });
      toast(msg);
      mutate();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const remove = async (u: U) => {
    if (!(await confirm({ title: `Remove ${u.name}?`, message: "Their leads become unassigned and pending follow-ups move to you. To keep their history, choose Deactivate instead.", danger: true, confirmText: "Remove" }))) return;
    try {
      await api(`/api/users/${u._id}`, { method: "DELETE" });
      toast("Member removed");
      mutate();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  return (
    <div>
      <div className={cn("mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between", embedded && "mt-1")}>
        <p className="text-sm text-muted">Each person signs in with their own <b className="text-ink">User ID</b> and a <b className="text-ink">6-digit PIN</b> (admins use a password). Admins see everything; sales agents see only the leads and follow-ups given to them.</p>
        <Button className="shrink-0" icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>Add user</Button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {data.items.map((u) => (
          <div key={u._id} className={cn("card p-5", !u.active && "opacity-60")}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <Avatar name={u.name} color={u.color} size={46} />
                <div className="min-w-0">
                  <p className="font-semibold">
                    {u.name} {u._id === me.user.id && <span className="text-xs text-muted">(you)</span>}
                  </p>
                  <p className="truncate text-xs text-muted">
                    User ID: <b className="font-mono text-ink">{loginName(u) || "—"}</b>
                    {u.email && u.userId ? ` · ${u.email}` : ""}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    <Badge tone={u.role === "admin" ? "brand" : "sky"}>{u.role === "admin" ? "Admin" : "Sales agent"}</Badge>
                    {!u.active && <Badge tone="coral">Deactivated</Badge>}
                  </div>
                </div>
              </div>
              <Menu trigger={() => <button className="rounded-lg p-1.5 text-muted hover:bg-surface-2" aria-label={`Actions for ${u.name}`}><MoreHorizontal className="h-5 w-5" /></button>}>
                {(close) => (
                  <>
                    <MenuItem icon={<Pencil className="h-4 w-4" />} onClick={() => (close(), setEditFor(u))}>
                      Edit name, User ID, email
                    </MenuItem>
                    {u._id !== me.user.id && (
                      <>
                        <MenuItem icon={<KeyRound className="h-4 w-4" />} onClick={() => (close(), setResetFor({ user: u }))}>
                          {u.role === "admin" ? "Reset password" : "Reset PIN"}
                        </MenuItem>
                        {u.role === "admin" ? (
                          <MenuItem icon={<UserRound className="h-4 w-4" />} onClick={() => (close(), patch(u, { role: "agent" }, `${u.name} is now a sales agent`))}>
                            Make sales agent
                          </MenuItem>
                        ) : (
                          <MenuItem icon={<ShieldCheck className="h-4 w-4" />} onClick={() => (close(), setResetFor({ user: u, promote: true }))}>
                            Make admin
                          </MenuItem>
                        )}
                        <MenuItem icon={<Power className="h-4 w-4" />} onClick={() => (close(), patch(u, { active: !u.active }, u.active ? "Login switched off" : "Login switched on"))}>
                          {u.active ? "Deactivate login" : "Activate login"}
                        </MenuItem>
                        <MenuItem icon={<Trash2 className="h-4 w-4" />} danger onClick={() => (close(), remove(u))}>
                          Remove
                        </MenuItem>
                      </>
                    )}
                  </>
                )}
              </Menu>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-surface-2/70 p-3 text-center">
              {[
                ["Leads", u.stats.total],
                ["Open", u.stats.open],
                ["Converted", u.stats.converted],
              ].map(([l, v]) => (
                <div key={l as string}>
                  <p className="font-display text-lg font-extrabold">{v}</p>
                  <p className="text-[11px] text-muted">{l}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted">
              {u.phone ? displayPhone(u.phone) + " · " : ""}Last sign-in {u.lastLoginAt ? timeAgo(u.lastLoginAt) : "never"}
            </p>
          </div>
        ))}
      </div>
      <AddUser open={adding} onClose={() => setAdding(false)} onSaved={(c) => (mutate(), setCreds(c))} />
      <EditUser user={editFor} onClose={() => setEditFor(null)} onSaved={() => mutate()} />
      <ResetSecret target={resetFor} onClose={() => setResetFor(null)} onSaved={(c) => (mutate(), setCreds(c))} />
      <CredentialsCard creds={creds} onClose={() => setCreds(null)} />
    </div>
  );
}

function SecretField({ kind, value, onKind, onChange, allowPin }: { kind: "PIN" | "Password"; value: string; onKind: (k: "PIN" | "Password") => void; onChange: (v: string) => void; allowPin: boolean }) {
  return (
    <div className="sm:col-span-2">
      {allowPin && (
        <div className="mb-2 flex w-fit rounded-xl bg-surface-2 p-1">
          {(["PIN", "Password"] as const).map((k) => (
            <button key={k} type="button" onClick={() => (onKind(k), onChange(k === "PIN" ? newPin() : ""))} className={cn("rounded-lg px-3 py-1 text-[13px] font-semibold", kind === k ? "bg-surface text-ink shadow-card" : "text-muted")}>
              {k === "PIN" ? "6-digit PIN" : "Password"}
            </button>
          ))}
        </div>
      )}
      <Field label={kind === "PIN" ? "PIN (6 digits)" : "Password"} hint={kind === "PIN" ? "Easy to type on a phone. Avoid repeated or running digits." : "At least 8 characters"}>
        <div className="flex gap-2">
          <input className="input font-mono tracking-wider" value={value} inputMode={kind === "PIN" ? "numeric" : "text"} maxLength={kind === "PIN" ? 6 : 200} onChange={(e) => onChange(kind === "PIN" ? e.target.value.replace(/\D/g, "") : e.target.value)} autoComplete="new-password" />
          {kind === "PIN" && (
            <Button type="button" variant="outline" icon={<RefreshCw className="h-4 w-4" />} onClick={() => onChange(newPin())}>
              New
            </Button>
          )}
        </div>
      </Field>
    </div>
  );
}

function AddUser({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: (c: Creds) => void }) {
  const blank = { name: "", userId: "", email: "", phone: "", role: "agent" as "agent" | "admin", password: "" };
  const [f, setF] = useState(blank);
  const [kind, setKind] = useState<"PIN" | "Password">("PIN");
  const [idTouched, setIdTouched] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) (setF({ ...blank, password: newPin() }), setKind("PIN"), setIdTouched(false), setErr(""));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const setRole = (role: "agent" | "admin") => {
    setF((p) => ({ ...p, role, password: role === "admin" ? "" : p.password }));
    if (role === "admin") setKind("Password");
  };
  const save = async () => {
    setErr("");
    if (f.name.trim().length < 2) return setErr("Enter the person's name.");
    const e1 = userIdProblem(f.userId) || secretProblem(f.password, f.role);
    if (e1) return setErr(e1);
    setBusy(true);
    try {
      await api("/api/users", { body: { ...f, userId: normalizeUserId(f.userId) } });
      onClose();
      onSaved({ name: f.name, userId: normalizeUserId(f.userId), secret: f.password, kind, phone: f.phone });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Add user" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy}>Add user</Button></>}>
      {err && <p className="mb-3 rounded-xl bg-coral-soft px-3 py-2 text-sm font-medium text-coral">{err}</p>}
      <div className="grid gap-3.5 sm:grid-cols-2">
        <Field label="Full name" required>
          <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value, userId: idTouched ? f.userId : suggestId(e.target.value) })} autoFocus />
        </Field>
        <Field label="User ID (to sign in)" required hint="Letters and numbers, e.g. priya or priya.n">
          <input className="input font-mono" value={f.userId} onChange={(e) => (setIdTouched(true), setF({ ...f, userId: e.target.value.toLowerCase().replace(/\s/g, "") }))} autoCapitalize="none" spellCheck={false} />
        </Field>
        <Field label="Role">
          <select className="input" value={f.role} onChange={(e) => setRole(e.target.value as "agent" | "admin")}>
            <option value="agent">Sales agent — sees own leads</option>
            <option value="admin">Admin — sees everything</option>
          </select>
        </Field>
        <Field label="Phone (optional)">
          <input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" />
        </Field>
        <Field label="Email (optional)" hint="They can also sign in with it" className="sm:col-span-2">
          <input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </Field>
        <SecretField kind={f.role === "admin" ? "Password" : kind} value={f.password} onKind={setKind} onChange={(v) => setF({ ...f, password: v })} allowPin={f.role === "agent"} />
      </div>
    </Modal>
  );
}

function EditUser({ user, onClose, onSaved }: { user: U | null; onClose: () => void; onSaved: () => void }) {
  const { toast } = useUi();
  const [f, setF] = useState({ name: "", userId: "", email: "", phone: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (user) (setF({ name: user.name, userId: user.userId ?? "", email: user.email ?? "", phone: user.phone ?? "" }), setErr(""));
  }, [user]);
  if (!user) return null;
  const save = async () => {
    setErr("");
    const e1 = userIdProblem(f.userId);
    if (e1) return setErr(e1);
    setBusy(true);
    try {
      await api(`/api/users/${user._id}`, { method: "PATCH", body: { ...f, userId: normalizeUserId(f.userId) } });
      toast("Saved");
      onSaved();
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} size="sm" title={`Edit ${user.name}`} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy}>Save</Button></>}>
      {err && <p className="mb-3 rounded-xl bg-coral-soft px-3 py-2 text-sm font-medium text-coral">{err}</p>}
      <div className="space-y-3">
        <Field label="Full name"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="User ID" hint="Tell them if you change it — they sign in with the new one"><input className="input font-mono" value={f.userId} onChange={(e) => setF({ ...f, userId: e.target.value.toLowerCase().replace(/\s/g, "") })} autoCapitalize="none" spellCheck={false} /></Field>
        <Field label="Email (optional)"><input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Phone (optional)"><input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" /></Field>
      </div>
    </Modal>
  );
}

function ResetSecret({ target, onClose, onSaved }: { target: { user: U; promote?: boolean } | null; onClose: () => void; onSaved: (c: Creds) => void }) {
  const user = target?.user;
  const asAdmin = !!target?.promote || user?.role === "admin";
  const [kind, setKind] = useState<"PIN" | "Password">("PIN");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!target) return;
    setErr("");
    setKind(asAdmin ? "Password" : "PIN");
    setPw(asAdmin ? "" : newPin());
  }, [target, asAdmin]);
  if (!user) return null;
  const save = async () => {
    setErr("");
    const e1 = secretProblem(pw, asAdmin ? "admin" : "agent");
    if (e1) return setErr(e1);
    setBusy(true);
    try {
      await api(`/api/users/${user._id}`, { method: "PATCH", body: { password: pw, ...(target?.promote ? { role: "admin" } : {}) } });
      onClose();
      onSaved({ name: user.name, userId: loginName(user), secret: pw, kind: asAdmin ? "Password" : kind, phone: user.phone });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} size="sm" title={target?.promote ? `Make ${user.name} an admin` : `New ${asAdmin ? "password" : "PIN"} for ${user.name}`} description={target?.promote ? "Admins sign in with a password, so set one now." : "The old one stops working immediately."} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy}>{target?.promote ? "Make admin" : "Save"}</Button></>}>
      {err && <p className="mb-3 rounded-xl bg-coral-soft px-3 py-2 text-sm font-medium text-coral">{err}</p>}
      <div className="grid gap-3">
        <SecretField kind={asAdmin ? "Password" : kind} value={pw} onKind={setKind} onChange={setPw} allowPin={!asAdmin} />
      </div>
    </Modal>
  );
}

/** Shown once after creating a user or resetting a PIN: the details to give that person. */
function CredentialsCard({ creds, onClose }: { creds: Creds | null; onClose: () => void }) {
  const { toast } = useUi();
  if (!creds) return null;
  const link = typeof window !== "undefined" ? `${window.location.origin}/login` : "";
  const text = `Hello ${creds.name.split(" ")[0]}, your Aalat Travels CRM login:\nLink: ${link}\nUser ID: ${creds.userId}\n${creds.kind}: ${creds.secret}\nPlease keep it private.`;
  const copy = () => navigator.clipboard.writeText(text).then(() => toast("Copied"), () => toast("Couldn't copy — select the text instead", "error"));
  return (
    <Modal open onClose={onClose} size="sm" title="Login details" description="Give these to the person. For safety the PIN / password isn't shown again — you can always set a new one." footer={<Button onClick={onClose}>Done</Button>}>
      <dl className="grid grid-cols-[110px_1fr] gap-y-2 rounded-xl border border-line bg-surface-2/60 p-4 text-sm">
        <dt className="text-muted">Name</dt>
        <dd className="font-semibold">{creds.name}</dd>
        <dt className="text-muted">Sign-in link</dt>
        <dd className="break-all font-mono text-[13px]">{link}</dd>
        <dt className="text-muted">User ID</dt>
        <dd className="font-mono text-base font-bold">{creds.userId}</dd>
        <dt className="text-muted">{creds.kind}</dt>
        <dd className="font-mono text-base font-bold tracking-widest">{creds.secret}</dd>
      </dl>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="outline" icon={<Copy className="h-4 w-4" />} onClick={copy}>Copy</Button>
        {creds.phone && (
          <a href={waLink(creds.phone.replace(/\D/g, "").length === 10 ? `91${creds.phone.replace(/\D/g, "")}` : creds.phone.replace(/\D/g, ""), text)} target="_blank" rel="noreferrer">
            <Button variant="wa" icon={<MessageCircle className="h-4 w-4" />}>Send on WhatsApp</Button>
          </a>
        )}
      </div>
    </Modal>
  );
}
