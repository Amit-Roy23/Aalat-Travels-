"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, ArrowLeft, CheckCircle2, Copy, FileSpreadsheet, Link2, Lock, Pause, Play, RefreshCw, Settings2, Sheet, Trash2, Upload } from "lucide-react";
import { api, useApi } from "@/lib/client";
import { cn, timeAgo } from "@/lib/format";
import { LEAD_SOURCES } from "@/lib/constants";
import { LEAD_FIELDS, guessMapping, parseCsv, rowKey, rowToLead, type Mapping } from "@/lib/sheets";
import { Badge, Button, Card, ErrorState, Field, Modal, PageHeader, PageLoader, useUi } from "@/components/ui";
import { useMe } from "@/components/session";

type SheetDoc = {
  _id: string;
  name: string;
  mode: "link" | "script";
  url: string;
  pushToken: string;
  mapping: Mapping;
  defaultSource: string;
  intervalMinutes: number;
  active: boolean;
  lastSyncAt?: string;
  lastStatus: "never" | "ok" | "error";
  lastError: string;
  lastResult?: { rows: number; created: number; updated: number; skipped: number; noContact: number; pending: number };
  totals?: { created: number; updated: number };
};
type Result = { rows: number; created: number; updated: number; skipped: number; noContact: number; pending: number; errors: { row: number; error: string }[] };

const INTERVALS = [
  { v: 5, l: "Every 5 minutes" },
  { v: 15, l: "Every 15 minutes" },
  { v: 30, l: "Every 30 minutes" },
  { v: 60, l: "Every hour" },
  { v: 360, l: "Every 6 hours" },
  { v: 1440, l: "Once a day" },
];

export default function LeadImportPage() {
  const me = useMe();
  const { toast, confirm } = useUi();
  const { data, error, mutate } = useApi<{ items: SheetDoc[] }>(me.user.role === "admin" ? "/api/lead-sheets" : null, { refreshInterval: 30000 });
  const [connect, setConnect] = useState<"link" | "script" | null>(null);
  const [edit, setEdit] = useState<SheetDoc | null>(null);
  const [script, setScript] = useState<SheetDoc | null>(null);
  const [busy, setBusy] = useState("");
  if (me.user.role !== "admin") return <ErrorState error={new Error("Only admins can import leads.")} />;
  if (error) return <ErrorState error={error} retry={() => mutate()} />;
  if (!data) return <PageLoader />;

  const syncNow = async (s: SheetDoc) => {
    setBusy(s._id);
    try {
      const r = await api<{ ok: boolean; error?: string; result?: Result }>(`/api/lead-sheets/${s._id}/sync`, { method: "POST" });
      if (r.ok && r.result) toast(r.result.created ? `${r.result.created} new lead${r.result.created === 1 ? "" : "s"} added from ${s.name}` : `No new rows in ${s.name}`);
      else toast(r.error ?? "Sync failed", "error");
      mutate();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy("");
    }
  };
  const toggle = async (s: SheetDoc) => {
    await api(`/api/lead-sheets/${s._id}`, { method: "PATCH", body: { active: !s.active } });
    toast(s.active ? "Auto-import paused" : "Auto-import resumed");
    mutate();
  };
  const remove = async (s: SheetDoc) => {
    if (!(await confirm({ title: `Disconnect ${s.name}?`, message: "New rows will no longer be imported. Leads already imported stay in the CRM.", danger: true, confirmText: "Disconnect" }))) return;
    await api(`/api/lead-sheets/${s._id}`, { method: "DELETE" });
    toast("Sheet disconnected");
    mutate();
  };

  return (
    <div className="animate-fade-up">
      <Link href="/leads" className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Leads
      </Link>
      <PageHeader title="Import leads" subtitle="Connect your Google Sheet once — new rows become leads automatically, assigned to your team." />

      <Card
        title={<span className="flex items-center gap-2"><Sheet className="h-4 w-4 shrink-0 text-leaf" /> <span>Google Sheet<span className="hidden sm:inline"> auto-import</span></span></span>}
        action={
          <div className="flex gap-2">
            <Button size="sm" variant="outline" icon={<Lock className="h-4 w-4" />} onClick={() => setConnect("script")} aria-label="Private sheet">
              <span className="hidden sm:inline">Private sheet</span>
            </Button>
            <Button size="sm" icon={<Link2 className="h-4 w-4" />} onClick={() => setConnect("link")}>
              Connect<span className="hidden sm:inline">&nbsp;a sheet</span>
            </Button>
          </div>
        }
      >
        {data.items.length === 0 ? (
          <div className="grid gap-4 md:grid-cols-3">
            {[
              ["1", "Paste the sheet link", "Share → “Anyone with the link” (Viewer) in Google Sheets, copy the link and paste it here."],
              ["2", "Check the columns", "The CRM finds the name, phone, destination… columns. Adjust if needed."],
              ["3", "Done — it keeps checking", "Every few minutes new rows are added as leads, assigned round-robin, with a notification."],
            ].map(([n, t, d]) => (
              <div key={n} className="rounded-2xl bg-surface-2/70 p-4">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-brand text-sm font-bold text-white">{n}</span>
                <p className="mt-2 font-semibold">{t}</p>
                <p className="mt-1 text-sm text-muted">{d}</p>
              </div>
            ))}
          </div>
        ) : (
          <ul className="space-y-3">
            {data.items.map((s) => (
              <li key={s._id} className={cn("rounded-2xl border border-line p-4", !s.active && "opacity-60")}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-semibold">
                      {s.name}
                      {s.mode === "script" ? <Badge tone="sky">Private · Apps Script</Badge> : <Badge tone="leaf">Link · {INTERVALS.find((i) => i.v === s.intervalMinutes)?.l.toLowerCase() ?? `every ${s.intervalMinutes} min`}</Badge>}
                      {!s.active && <Badge tone="slate">Paused</Badge>}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      {s.lastSyncAt ? `Last checked ${timeAgo(s.lastSyncAt)}` : "Not checked yet"} · {s.totals?.created ?? 0} leads added so far
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {s.mode === "link" ? (
                      <Button size="sm" variant="outline" loading={busy === s._id} icon={<RefreshCw className="h-4 w-4" />} onClick={() => syncNow(s)}>Sync now</Button>
                    ) : (
                      <Button size="sm" variant="outline" icon={<FileSpreadsheet className="h-4 w-4" />} onClick={() => setScript(s)}>Setup script</Button>
                    )}
                    <Button size="sm" variant="ghost" icon={s.active ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />} onClick={() => toggle(s)}>{s.active ? "Pause" : "Resume"}</Button>
                    <Button size="icon" variant="ghost" onClick={() => setEdit(s)} aria-label="Sheet settings"><Settings2 className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" className="text-coral" onClick={() => remove(s)} aria-label="Disconnect sheet"><Trash2 className="h-4 w-4" /></Button>
                  </div>
                </div>
                {s.lastStatus === "error" ? (
                  <p className="mt-3 flex gap-2 rounded-xl bg-coral-soft px-3 py-2 text-sm text-coral"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {s.lastError}</p>
                ) : s.lastResult ? (
                  <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 rounded-xl bg-surface-2/70 px-3 py-2 text-xs text-muted">
                    <span><b className="text-ink">{s.lastResult.rows}</b> rows in sheet</span>
                    <span><b className="text-leaf">{s.lastResult.created}</b> new leads last time</span>
                    {!!s.lastResult.updated && <span><b className="text-ink">{s.lastResult.updated}</b> matched existing leads</span>}
                    {!!s.lastResult.noContact && <span><b className="text-sun">{s.lastResult.noContact}</b> rows without phone / email (skipped)</span>}
                    {!!s.lastResult.pending && <span><b className="text-ink">{s.lastResult.pending}</b> more next time</span>}
                    {s.lastError && <span className="text-coral">{s.lastError}</span>}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-4 text-xs text-muted">
          Sheets are checked automatically whenever anyone has the CRM open, and once every morning even if no one does. Each phone number / email is taken in once — editing a row or re-reading the sheet never creates duplicates, and a lead you delete won&apos;t come back.
        </p>
      </Card>

      <FileImport onDone={() => undefined} />

      <ConnectModal mode={connect} onClose={() => setConnect(null)} onDone={(s) => (mutate(), s.mode === "script" && setScript(s))} />
      <EditModal sheet={edit} onClose={() => setEdit(null)} onSaved={() => mutate()} />
      <ScriptModal sheet={script} onClose={() => setScript(null)} />
    </div>
  );
}

/* ───────── Column mapping ───────── */
function MappingEditor({ headers, mapping, onChange, sample }: { headers: string[]; mapping: Mapping; onChange: (m: Mapping) => void; sample: string[][] }) {
  const preview = sample.slice(0, 3).map((r) => rowToLead(headers, r, mapping));
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        {LEAD_FIELDS.map((f) => (
          <label key={f.key} className="grid grid-cols-[120px_1fr] items-center gap-2 text-sm">
            <span className={cn("font-medium", (f.key === "phone" || f.key === "name") && "font-semibold")}>{f.label}</span>
            <select className="input h-9" value={mapping[f.key] ?? ""} onChange={(e) => onChange({ ...mapping, [f.key]: e.target.value || undefined })}>
              <option value="">— Not in sheet —</option>
              {headers.filter(Boolean).map((h) => (
                <option key={h} value={h}>{h}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {preview.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[520px] text-xs">
            <thead className="table-head">
              <tr>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Phone</th>
                <th className="px-3 py-2">Destination</th>
                <th className="px-3 py-2">Pax</th>
                <th className="px-3 py-2">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {preview.map((l, i) => (
                <tr key={i}>
                  <td className="px-3 py-1.5">{l.name || "—"}</td>
                  <td className={cn("px-3 py-1.5", !rowKey(l) && "text-coral")}>{l.phone || l.email || "missing"}</td>
                  <td className="px-3 py-1.5">{l.destination || "—"}</td>
                  <td className="px-3 py-1.5">{l.adults ?? "—"}</td>
                  <td className="max-w-[220px] truncate px-3 py-1.5 text-muted">{l.notes.replace(/\n/g, " · ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-line px-3 py-1.5 text-[11px] text-muted">Preview of the first rows as they will be saved. Columns not chosen above are added to the lead&apos;s notes.</p>
        </div>
      )}
    </div>
  );
}

/* ───────── Connect ───────── */
function ConnectModal({ mode, onClose, onDone }: { mode: "link" | "script" | null; onClose: () => void; onDone: (s: SheetDoc) => void }) {
  const { toast } = useUi();
  const [url, setUrl] = useState("");
  const [name, setName] = useState("Leads sheet");
  const [pv, setPv] = useState<{ headers: string[]; sample: string[][]; total: number; withContact: number } | null>(null);
  const [mapping, setMapping] = useState<Mapping>({});
  const [startWith, setStartWith] = useState<"new" | "all">("all");
  const [interval, setInterval] = useState(15);
  const [source, setSource] = useState("sheet");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (mode) (setUrl(""), setPv(null), setErr(""), setMapping({}), setName(mode === "script" ? "Private leads sheet" : "Leads sheet"));
  }, [mode]);
  if (!mode) return null;
  const read = async () => {
    setErr("");
    setBusy(true);
    try {
      const r = await api<{ headers: string[]; sample: string[][]; total: number; withContact: number; mapping: Mapping }>("/api/lead-sheets/preview", { body: { url } });
      setPv(r);
      setMapping(r.mapping);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    setErr("");
    if (mode === "link" && !mapping.phone && !mapping.email) return setErr("Choose which column has the phone number.");
    setBusy(true);
    try {
      const r = await api<{ sheet: SheetDoc; sync: { ok: boolean; error?: string; result?: Result } | null }>("/api/lead-sheets", { body: { name, mode, url, mapping, startWith, intervalMinutes: interval, defaultSource: source } });
      if (r.sync?.ok && r.sync.result) toast(startWith === "all" ? `Connected — ${r.sync.result.created} leads imported` : "Connected — new rows will be imported from now on");
      else if (r.sync && !r.sync.ok) toast(r.sync.error ?? "Connected, but the first sync failed", "error");
      else toast("Created — now add the script to your sheet");
      onClose();
      onDone(r.sheet);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} size="xl" title={mode === "link" ? "Connect a Google Sheet" : "Connect a private Google Sheet"} description={mode === "link" ? "The CRM reads the sheet by its link and imports new rows automatically." : "The sheet stays private. A small script in the sheet sends new rows to the CRM."} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button>{(mode === "script" || pv) && <Button onClick={save} loading={busy}>Connect</Button>}</>}>
      {err && <p className="mb-3 rounded-xl bg-coral-soft px-3 py-2 text-sm font-medium text-coral">{err}</p>}
      <div className="space-y-4">
        {mode === "link" && (
          <>
            <ol className="list-decimal space-y-1 rounded-xl bg-surface-2/70 py-3 pl-8 pr-3 text-sm text-muted">
              <li>Open the leads sheet in Google Sheets → <b className="text-ink">Share</b>.</li>
              <li>Under General access choose <b className="text-ink">Anyone with the link</b> → <b className="text-ink">Viewer</b>.</li>
              <li>Open the tab that has the leads, copy the link from the address bar and paste it below.</li>
            </ol>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…/edit#gid=0" aria-label="Google Sheet link" />
              <Button variant="outline" onClick={read} loading={busy && !pv} disabled={!url.trim()}>Read sheet</Button>
            </div>
          </>
        )}
        {(mode === "script" || pv) && (
          <>
            {pv && (
              <p className="flex items-center gap-2 text-sm">
                <CheckCircle2 className="h-4 w-4 text-leaf" /> Found <b>{pv.total}</b> rows, <b>{pv.withContact}</b> with a phone or email.
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name in the CRM">
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label="Lead source (if the sheet has no source column)">
                <select className="input" value={source} onChange={(e) => setSource(e.target.value)}>
                  {LEAD_SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </Field>
              <Field label="Rows already in the sheet">
                <select className="input" value={startWith} onChange={(e) => setStartWith(e.target.value as "new" | "all")}>
                  <option value="all">Import them now (skips anyone already in the CRM)</option>
                  <option value="new">Skip them — only import rows added from now on</option>
                </select>
              </Field>
              {mode === "link" && (
                <Field label="Check for new rows">
                  <select className="input" value={interval} onChange={(e) => setInterval(Number(e.target.value))}>
                    {INTERVALS.map((i) => <option key={i.v} value={i.v}>{i.l}</option>)}
                  </select>
                </Field>
              )}
            </div>
            {pv && (
              <div>
                <p className="label">Which column is which?</p>
                <MappingEditor headers={pv.headers} mapping={mapping} onChange={setMapping} sample={pv.sample} />
              </div>
            )}
            {mode === "script" && <p className="text-sm text-muted">After connecting you&apos;ll get a short script to paste into the sheet (Extensions → Apps Script). Columns are recognised from the sheet&apos;s first row.</p>}
          </>
        )}
      </div>
    </Modal>
  );
}

function EditModal({ sheet, onClose, onSaved }: { sheet: SheetDoc | null; onClose: () => void; onSaved: () => void }) {
  const { toast } = useUi();
  const [f, setF] = useState({ name: "", url: "", intervalMinutes: 15, defaultSource: "sheet" });
  const [pv, setPv] = useState<{ headers: string[]; sample: string[][] } | null>(null);
  const [mapping, setMapping] = useState<Mapping>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!sheet) return;
    setF({ name: sheet.name, url: sheet.url, intervalMinutes: sheet.intervalMinutes, defaultSource: sheet.defaultSource });
    setMapping(sheet.mapping ?? {});
    setPv(null);
    if (sheet.mode === "link") api<{ headers: string[]; sample: string[][] }>("/api/lead-sheets/preview", { body: { url: sheet.url } }).then(setPv, () => setPv(null));
  }, [sheet]);
  if (!sheet) return null;
  const save = async () => {
    setBusy(true);
    try {
      await api(`/api/lead-sheets/${sheet._id}`, { method: "PATCH", body: { ...f, ...(sheet.mode === "script" ? { url: undefined } : {}), mapping } });
      toast("Saved");
      onSaved();
      onClose();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} size="xl" title={`Sheet settings · ${sheet.name}`} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy}>Save</Button></>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Lead source (if no source column)">
            <select className="input" value={f.defaultSource} onChange={(e) => setF({ ...f, defaultSource: e.target.value })}>
              {LEAD_SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </Field>
          {sheet.mode === "link" && (
            <>
              <Field label="Sheet link" className="sm:col-span-2"><input className="input" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} /></Field>
              <Field label="Check for new rows">
                <select className="input" value={f.intervalMinutes} onChange={(e) => setF({ ...f, intervalMinutes: Number(e.target.value) })}>
                  {INTERVALS.map((i) => <option key={i.v} value={i.v}>{i.l}</option>)}
                </select>
              </Field>
            </>
          )}
        </div>
        {pv ? (
          <div>
            <p className="label">Which column is which?</p>
            <MappingEditor headers={pv.headers} mapping={mapping} onChange={setMapping} sample={pv.sample} />
          </div>
        ) : (
          <p className="text-sm text-muted">{sheet.mode === "link" ? "Reading the sheet's columns…" : "Columns are recognised from the sheet's first row each time it sends rows."}</p>
        )}
      </div>
    </Modal>
  );
}

function ScriptModal({ sheet, onClose }: { sheet: SheetDoc | null; onClose: () => void }) {
  const { toast } = useUi();
  if (!sheet) return null;
  const hook = `${window.location.origin}/api/webhooks/sheets/${sheet.pushToken}`;
  const fn = `sendToCRM_${sheet._id.slice(-6)}`; // unique per connected sheet, so several can live in one spreadsheet
  const code = `// Aalat CRM — "${sheet.name.replace(/[`"\\]/g, "")}". Paste in Extensions → Apps Script (as a new file if one is already there), then run "setup_${sheet._id.slice(-6)}" once.
const TAB_${sheet._id.slice(-6)} = ""; // name of the tab with the leads, e.g. "Facebook leads" — leave "" for the first tab
const CRM_URL_${sheet._id.slice(-6)} = "${hook}";

function ${fn}() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const tab = TAB_${sheet._id.slice(-6)} ? book.getSheetByName(TAB_${sheet._id.slice(-6)}) : book.getSheets()[0];
  if (!tab) throw new Error("Tab not found: " + TAB_${sheet._id.slice(-6)});
  const values = tab.getDataRange().getDisplayValues();
  const res = UrlFetchApp.fetch(CRM_URL_${sheet._id.slice(-6)}, { method: "post", contentType: "application/json", payload: JSON.stringify({ values }), muteHttpExceptions: true });
  Logger.log(res.getContentText());
}

function setup_${sheet._id.slice(-6)}() {
  // replaces only this sheet's own timers — other CRM scripts in the same spreadsheet keep theirs
  ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === "${fn}").forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("${fn}").timeBased().everyMinutes(5).create();          // every 5 minutes
  ScriptApp.newTrigger("${fn}").forSpreadsheet(SpreadsheetApp.getActive()).onFormSubmit().create(); // instantly for Google Form entries
  ${fn}();
}`;
  const copy = (t: string) => navigator.clipboard.writeText(t).then(() => toast("Copied"), () => toast("Copy failed — select the text and copy it", "error"));
  return (
    <Modal open onClose={onClose} size="xl" title={`Set up the private sheet · ${sheet.name}`} footer={<Button onClick={onClose}>Done</Button>}>
      <ol className="mb-3 list-decimal space-y-1 pl-5 text-sm">
        <li>Open the leads sheet → <b>Extensions → Apps Script</b>.</li>
        <li>Paste the script below and click <b>Save</b>. If another Aalat CRM script is already there (for another tab), click <b>+ → Script</b> and paste it into the new file instead — don&apos;t delete the other one.</li>
        <li>If the leads aren&apos;t on the first tab, type the tab&apos;s name between the quotes on the <b>TAB_</b> line (e.g. <code>&quot;Facebook leads&quot;</code>).</li>
        <li>Choose <b>setup_{sheet._id.slice(-6)}</b> in the function list and click <b>Run</b>. Allow the permissions Google asks for (it&apos;s your own script).</li>
        <li>That&apos;s it — this tab now sends new rows every 5 minutes, and instantly for Google Form entries.</li>
      </ol>
      <div className="relative">
        <pre className="max-h-72 overflow-auto rounded-xl bg-[#1d1d1f] p-3 text-[11.5px] leading-relaxed text-[#e8e6e3]">{code}</pre>
        <Button size="sm" variant="secondary" className="absolute right-2 top-2" icon={<Copy className="h-4 w-4" />} onClick={() => copy(code)}>Copy script</Button>
      </div>
      <p className="mt-2 text-xs text-muted">The link in the script works like a password for this sheet — don&apos;t share it. Disconnecting the sheet here stops it working.</p>
    </Modal>
  );
}

/* ───────── One-off file import ───────── */
function FileImport({ onDone }: { onDone: () => void }) {
  const { toast } = useUi();
  const [file, setFile] = useState<{ name: string; headers: string[]; rows: string[][] } | null>(null);
  const [mapping, setMapping] = useState<Mapping>({});
  const [source, setSource] = useState("sheet");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Result | null>(null);
  const [err, setErr] = useState("");
  const load = async (f: File) => {
    setErr("");
    setRes(null);
    try {
      let rows: string[][];
      if (/\.xlsx$/i.test(f.name)) {
        const { readSheet } = await import("read-excel-file/browser");
        const raw = await readSheet(f); // first tab
        rows = raw.map((r) => r.map((c: unknown) => (c instanceof Date ? c.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : c === null || c === undefined ? "" : String(c))));
      } else if (/\.(csv|txt)$/i.test(f.name)) rows = parseCsv(await f.text());
      else return setErr("Choose a .xlsx or .csv file. (Google Sheets: File → Download → Microsoft Excel or CSV.)");
      rows = rows.filter((r) => r.some((c) => String(c).trim()));
      if (rows.length < 2) return setErr("The file has no data rows.");
      if (rows.length > 2001) return setErr("Up to 2,000 rows at a time — split the file.");
      const headers = rows[0].map((h) => String(h).trim());
      setFile({ name: f.name, headers, rows: rows.slice(1) });
      setMapping(guessMapping(headers));
    } catch {
      setErr("Couldn't read that file. Try saving it again as .xlsx or .csv.");
    }
  };
  const run = async () => {
    if (!file) return;
    if (!mapping.phone && !mapping.email) return setErr("Choose which column has the phone number.");
    setBusy(true);
    setErr("");
    try {
      const r = await api<Result>("/api/leads/import", { body: { headers: file.headers, rows: file.rows.map((r) => file.headers.map((_, i) => String(r[i] ?? ""))), mapping, defaultSource: source } });
      setRes(r);
      toast(`${r.created} lead${r.created === 1 ? "" : "s"} imported`);
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="mt-5" title={<span className="flex items-center gap-2"><Upload className="h-4 w-4" /> Import a file once (Excel / CSV)</span>}>
      {err && <p className="mb-3 rounded-xl bg-coral-soft px-3 py-2 text-sm font-medium text-coral">{err}</p>}
      {!file ? (
        <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-line px-4 py-8 text-center hover:border-brand/50">
          <FileSpreadsheet className="h-8 w-8 text-muted" />
          <span className="font-semibold">Choose an Excel (.xlsx) or CSV file</span>
          <span className="text-sm text-muted">The first row must have the column names. People already in the CRM (same phone / email) are skipped.</span>
          <input type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={(e) => e.target.files?.[0] && load(e.target.files[0])} />
        </label>
      ) : res ? (
        <div className="space-y-3">
          <p className="flex flex-wrap gap-x-4 gap-y-1 rounded-xl bg-leaf-soft px-4 py-3 text-sm">
            <span><b>{res.created}</b> new leads</span>
            <span><b>{res.skipped}</b> already in the CRM / repeated</span>
            {!!res.noContact && <span><b>{res.noContact}</b> rows without phone / email</span>}
            {!!res.errors.length && <span className="text-coral"><b>{res.errors.length}</b> rows failed (e.g. row {res.errors[0].row}: {res.errors[0].error})</span>}
          </p>
          <div className="flex gap-2">
            <Link href="/leads"><Button>See leads</Button></Link>
            <Button variant="ghost" onClick={() => (setFile(null), setRes(null))}>Import another file</Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm">
            <b>{file.name}</b> · {file.rows.length} rows ·{" "}
            <button className="font-semibold text-brand hover:underline" onClick={() => setFile(null)}>choose another file</button>
          </p>
          <MappingEditor headers={file.headers} mapping={mapping} onChange={setMapping} sample={file.rows} />
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <Field label="Lead source (if no source column)" className="sm:w-72">
              <select className="input" value={source} onChange={(e) => setSource(e.target.value)}>
                {LEAD_SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </Field>
            <Button onClick={run} loading={busy} icon={<Upload className="h-4 w-4" />}>Import {file.rows.length} rows</Button>
          </div>
        </div>
      )}
    </Card>
  );
}
