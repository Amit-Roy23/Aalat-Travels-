"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CalendarClock, Clock3, Download, ListChecks, Phone, RefreshCw, Target, UserRoundCheck } from "lucide-react";
import { qs, useApi } from "@/lib/client";
import { cn, fmtDate, fmtDateTime, money, moneyCompact, shiftDay, timeAgo, todayKeyIST } from "@/lib/format";
import { fmtMinutes, stampIST } from "@/lib/attendance";
import { followUpTypeLabel } from "@/lib/constants";
import { Avatar, Button, Card, EmptyState, ErrorState, Modal, PageHeader, PageLoader, Tabs } from "@/components/ui";
import { Timeline, type ActivityItem } from "@/components/bits";
import { useMe } from "@/components/session";

type Row = {
  id: string;
  name: string;
  userId: string;
  role: string;
  color: string;
  active: boolean;
  online: { logins: number; daysActive: number; activeMinutes: number; firstSeen: string | null; lastSeen: string | null; lastLoginAt: string | null };
  office: { linked: boolean; present: number; late: number; workedMinutes: number; inTime: string | null; outTime: string | null };
  leads: { assigned: number; added: number; worked: number; calls: number; whatsapp: number; notes: number; toInterested: number; toNotInterested: number; toFollowUp: number; converted: number };
  followUps: { due: number; onTime: number; late: number; missed: number; upcoming: number; cancelled: number; completed: number; scheduled: number; onTimeRate: number | null };
  sales: { invoices: number; billed: number; payments: number; collected: number };
  now: { overdue: number; untouched: number; openLeads: number };
  actions: number;
};
type Team = { people: number; onlineToday: number; assigned: number; worked: number; calls: number; converted: number; due: number; onTime: number; late: number; missed: number; completed: number; onTimeRate: number | null; collected: number; billed: number; overdue: number; untouched: number };
type Rep = { period: { from: string; to: string; days: number }; generatedAt: string; team: Team; rows: Row[] };
type Log = {
  activities: ActivityItem[];
  missed: { _id: string; title: string; type: string; dueAt: string; lead?: { _id: string; name: string; phone?: string } | null; customer?: { _id: string; name: string } | null }[];
  days: { date: string; logins: number; firstSeenAt?: string; lastSeenAt?: string; activeMinutes: number }[];
};

type Preset = "today" | "yesterday" | "week" | "month" | "custom";
function presetRange(p: Preset, today: string): [string, string] {
  if (p === "yesterday") return [shiftDay(today, -1), shiftDay(today, -1)];
  if (p === "week") {
    const [y, m, d] = today.split("-").map(Number);
    const dow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // Monday = 0
    return [shiftDay(today, -dow), today];
  }
  if (p === "month") return [`${today.slice(0, 7)}-01`, today];
  return [today, today];
}
const ONLINE_MS = 3 * 60 * 1000;
const pct = (n: number | null) => (n === null ? "—" : `${n}%`);

export default function PerformancePage() {
  const me = useMe();
  const admin = me.user.role === "admin";
  const today = todayKeyIST();
  const [preset, setPreset] = useState<Preset>("today");
  const [custom, setCustom] = useState<[string, string]>([shiftDay(today, -6), today]);
  const [admins, setAdmins] = useState(false);
  const [logFor, setLogFor] = useState<Row | null>(null);
  const [from, to] = preset === "custom" ? custom : presetRange(preset, today);
  const live = to === today;
  const { data, error, mutate, isValidating } = useApi<Rep>(`/api/reports/performance${qs({ from, to, admins: admin && admins ? 1 : undefined })}`, { refreshInterval: live ? 60000 : 0 });

  const periodLabel = from === to ? (from === today ? "Today" : fmtDate(`${from}T12:00:00+05:30`, { weekday: "short", day: "2-digit", month: "short", year: "numeric" })) : `${fmtDate(`${from}T12:00:00+05:30`)} – ${fmtDate(`${to}T12:00:00+05:30`)}`;

  const csv = () => {
    if (!data) return;
    const head = ["Name", "User ID", "Sign-ins", "Active time (min)", "First seen", "Last seen", "Office in", "Office out", "Office worked (min)", "New leads assigned", "Leads added", "Leads worked", "Calls", "WhatsApp", "Marked interested", "Marked not interested", "Converted", "Follow-ups due", "Done on time", "Done late", "Missed", "Still to come", "On-time %", "Follow-ups completed (incl. old)", "Follow-ups scheduled", "Invoices issued", "Billed (Rs)", "Payments recorded", "Collected (Rs)", "Overdue now", "New leads not contacted"];
    const t = (d: string | null) => (d ? stampIST(d) : "");
    const lines = data.rows.map((r) => [r.name, r.userId, r.online.logins, r.online.activeMinutes, t(r.online.firstSeen), t(r.online.lastSeen), t(r.office.inTime), t(r.office.outTime), r.office.workedMinutes, r.leads.assigned, r.leads.added, r.leads.worked, r.leads.calls, r.leads.whatsapp, r.leads.toInterested, r.leads.toNotInterested, r.leads.converted, r.followUps.due, r.followUps.onTime, r.followUps.late, r.followUps.missed, r.followUps.upcoming, r.followUps.onTimeRate ?? "", r.followUps.completed, r.followUps.scheduled, r.sales.invoices, r.sales.billed, r.sales.payments, r.sales.collected, r.now.overdue, r.now.untouched]);
    const body = [head, ...lines].map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + body], { type: "text/csv" }));
    a.download = `performance-${from}${from === to ? "" : `-to-${to}`}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="animate-fade-up">
      <PageHeader
        title={admin ? "Team performance" : "My performance"}
        subtitle={admin ? "Who signed in, which leads they worked and how they kept up with follow-ups. Check it at day end or any time." : "Your sign-ins, leads worked and follow-ups for the period."}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" icon={<RefreshCw className={cn("h-4 w-4", isValidating && "animate-spin")} />} onClick={() => mutate()}>
              Refresh
            </Button>
            {admin && (
              <Button variant="outline" size="sm" icon={<Download className="h-4 w-4" />} onClick={csv} disabled={!data?.rows.length}>
                CSV
              </Button>
            )}
          </div>
        }
      />
      <div className="no-print mb-5 flex flex-wrap items-center gap-2">
        <div className="no-scrollbar flex max-w-full overflow-x-auto rounded-xl bg-surface-2 p-1">
          {(
            [
              ["today", "Today"],
              ["yesterday", "Yesterday"],
              ["week", "This week"],
              ["month", "This month"],
              ["custom", "Custom"],
            ] as const
          ).map(([v, l]) => (
            <button key={v} onClick={() => setPreset(v)} className={cn("shrink-0 rounded-lg px-3 py-1.5 text-[13px] font-semibold", preset === v ? "bg-surface text-ink shadow-card" : "text-muted hover:text-ink")}>
              {l}
            </button>
          ))}
        </div>
        {preset === "custom" && (
          <div className="flex items-center gap-1.5 text-sm">
            <input type="date" aria-label="From" className="input h-9 w-auto py-1" value={custom[0]} max={today} onChange={(e) => e.target.value && setCustom([e.target.value, custom[1] < e.target.value ? e.target.value : custom[1]])} />
            <span className="text-muted">to</span>
            <input type="date" aria-label="To" className="input h-9 w-auto py-1" value={custom[1]} min={custom[0]} max={today} onChange={(e) => e.target.value && setCustom([custom[0], e.target.value])} />
          </div>
        )}
        {admin && (
          <label className="ml-auto flex items-center gap-2 text-[13px] text-muted">
            <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--brand))]" checked={admins} onChange={(e) => setAdmins(e.target.checked)} /> Include admins
          </label>
        )}
      </div>

      {error ? (
        <ErrorState error={error} retry={() => mutate()} />
      ) : !data ? (
        <PageLoader />
      ) : (
        <>
          <p className="mb-3 text-sm text-muted">
            <b className="text-ink">{periodLabel}</b>
            {live && ` · updates every minute · as of ${stampIST(data.generatedAt)}`}
          </p>
          {admin && data.rows.length > 1 && <TeamStrip team={data.team} live={live} />}
          {data.rows.length === 0 ? (
            <Card>
              <EmptyState icon={<Target className="h-6 w-6" />} title="No team members yet" description="Add executives in Settings → Users & logins. Their work shows here from their first sign-in." />
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
              {data.rows.map((r) => (
                <PersonCard key={r.id} r={r} single={data.period.days === 1} live={live} generatedAt={data.generatedAt} onLog={() => setLogFor(r)} />
              ))}
            </div>
          )}
          {admin && data.rows.length > 1 && <CompareTable rows={data.rows} />}
          <p className="mt-6 text-xs leading-relaxed text-muted">
            <b>How it is counted.</b> Active time = time the CRM was open and in use (it checks in about every 45 seconds). Leads worked = different leads they called, messaged, noted, updated or followed up. A follow-up is <b>on time</b> when it is marked done on or before the day it was due, <b>late</b> when done on a later day, and <b>missed</b> when its time has passed and it is still open. &ldquo;Completed&rdquo; also counts older follow-ups they cleared in this period. Office in / out comes from Staff &amp; Payroll when the person is linked to a staff profile.
          </p>
        </>
      )}
      <LogModal row={logFor} from={from} to={to} onClose={() => setLogFor(null)} />
    </div>
  );
}

function TeamStrip({ team, live }: { team: Team; live: boolean }) {
  const items: { label: string; value: string | number; tone?: string }[] = [
    ...(live ? [{ label: "Online today", value: `${team.onlineToday} / ${team.people}` }] : []),
    { label: "Leads worked", value: team.worked },
    { label: "Calls logged", value: team.calls },
    { label: "Follow-ups on time", value: pct(team.onTimeRate), tone: team.onTimeRate !== null && team.onTimeRate < 60 ? "text-coral" : "text-leaf" },
    { label: "Missed follow-ups", value: team.missed, tone: team.missed ? "text-coral" : "" },
    { label: "Converted", value: team.converted },
    { label: "Collected", value: moneyCompact(team.collected) },
  ];
  return (
    <div className="mb-4 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-4 xl:grid-cols-7">
      {items.map((i) => (
        <div key={i.label} className="bg-surface px-4 py-3">
          <p className="text-[12px] font-semibold text-muted">{i.label}</p>
          <p className={cn("font-display text-[22px] font-extrabold leading-tight tabular-nums", i.tone)}>{i.value}</p>
        </div>
      ))}
      {(team.overdue > 0 || team.untouched > 0) && (
        <div className="col-span-full flex items-center gap-2 bg-coral-soft px-4 py-2 text-[13px] font-semibold text-coral">
          <AlertTriangle className="h-4 w-4 shrink-0" /> Right now: {team.overdue} overdue follow-up{team.overdue === 1 ? "" : "s"} and {team.untouched} new lead{team.untouched === 1 ? "" : "s"} not contacted yet across the team.
        </div>
      )}
    </div>
  );
}

function PersonCard({ r, single, live, generatedAt, onLog }: { r: Row; single: boolean; live: boolean; generatedAt: string; onLog: () => void }) {
  const onlineNow = live && r.online.lastSeen && +new Date(generatedAt) - +new Date(r.online.lastSeen) < ONLINE_MS;
  const f = r.followUps;
  const bar = [
    { n: f.onTime, cls: "bg-leaf", label: "On time" },
    { n: f.late, cls: "bg-sun", label: "Late" },
    { n: f.missed, cls: "bg-coral", label: "Missed" },
    { n: f.upcoming, cls: "bg-slate2/30", label: "Still to come" },
  ];
  const total = Math.max(1, f.due);
  return (
    <Card padded={false} className="flex flex-col">
      <div className="flex items-start gap-3 border-b border-line p-4">
        <div className="relative">
          <Avatar name={r.name} color={r.color} size={44} />
          {live && <span className={cn("absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full ring-2 ring-surface", onlineNow ? "bg-leaf" : r.online.lastSeen ? "bg-sun" : "bg-slate2/50")} />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-[17px] font-bold leading-tight">
            {r.name} {!r.active && <span className="text-xs font-semibold text-muted">(inactive)</span>}
          </p>
          <p className="text-[12.5px] text-muted">
            {r.userId}
            {r.role === "admin" && " · admin"}
          </p>
          <p className="mt-0.5 text-[12.5px]">
            {onlineNow ? (
              <span className="font-semibold text-leaf">Online now</span>
            ) : r.online.lastSeen ? (
              <span className="text-muted">Last active {timeAgo(r.online.lastSeen)}</span>
            ) : (
              <span className="font-semibold text-coral">Not signed in {single ? "this day" : "in this period"}</span>
            )}
          </p>
        </div>
        <div className="text-right">
          <p className="font-display text-[22px] font-extrabold leading-none tabular-nums">{r.leads.worked}</p>
          <p className="text-[11.5px] text-muted">leads worked</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-1 border-b border-line px-4 py-3 text-[13px]">
        <p className="flex items-center gap-1.5 text-muted">
          <Clock3 className="h-3.5 w-3.5" /> Active time
        </p>
        <p className="text-right font-semibold tabular-nums">{fmtMinutes(r.online.activeMinutes)}</p>
        {single ? (
          <>
            <p className="text-muted">First / last seen</p>
            <p className="text-right font-semibold tabular-nums">{r.online.firstSeen ? `${stampIST(r.online.firstSeen).replace(/:\d\d /, " ")} – ${stampIST(r.online.lastSeen).replace(/:\d\d /, " ")}` : "—"}</p>
          </>
        ) : (
          <>
            <p className="text-muted">Days active</p>
            <p className="text-right font-semibold tabular-nums">{r.online.daysActive}</p>
          </>
        )}
        <p className="text-muted">Sign-ins</p>
        <p className="text-right font-semibold tabular-nums">{r.online.logins}</p>
        {r.office.linked && (
          <>
            <p className="text-muted">{single ? "Office in / out" : "Office days (late)"}</p>
            <p className="text-right font-semibold tabular-nums">
              {single ? (r.office.inTime ? `${stampIST(r.office.inTime).replace(/:\d\d /, " ")} – ${r.office.outTime ? stampIST(r.office.outTime).replace(/:\d\d /, " ") : "in office"}` : "Not clocked in") : `${r.office.present} (${r.office.late})`}
            </p>
          </>
        )}
      </div>

      <div className="grid grid-cols-4 gap-2 border-b border-line px-4 py-3 text-center">
        {[
          { l: "New leads", v: r.leads.assigned, i: Target },
          { l: "Calls", v: r.leads.calls, i: Phone },
          { l: "WhatsApp", v: r.leads.whatsapp, i: ListChecks },
          { l: "Converted", v: r.leads.converted, i: UserRoundCheck },
        ].map((x) => (
          <div key={x.l}>
            <p className="font-display text-lg font-bold tabular-nums">{x.v}</p>
            <p className="text-[11.5px] leading-tight text-muted">{x.l}</p>
          </div>
        ))}
      </div>

      <div className="border-b border-line px-4 py-3">
        <div className="mb-1.5 flex items-baseline justify-between text-[13px]">
          <p className="flex items-center gap-1.5 font-semibold">
            <CalendarClock className="h-3.5 w-3.5 text-muted" /> Follow-ups due: {f.due}
          </p>
          <p className={cn("font-bold tabular-nums", f.onTimeRate === null ? "text-muted" : f.onTimeRate >= 80 ? "text-leaf" : f.onTimeRate >= 60 ? "text-sun" : "text-coral")}>{pct(f.onTimeRate)} on time</p>
        </div>
        <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-2" role="img" aria-label={bar.map((b) => `${b.label} ${b.n}`).join(", ")}>
          {f.due > 0 && bar.map((b) => b.n > 0 && <span key={b.label} className={b.cls} style={{ width: `${(b.n / total) * 100}%` }} />)}
        </div>
        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-muted">
          {bar.map((b) => (
            <span key={b.label} className="flex items-center gap-1">
              <span className={cn("h-2 w-2 rounded-full", b.cls)} /> {b.label} <b className="text-ink tabular-nums">{b.n}</b>
            </span>
          ))}
        </div>
        <p className="mt-1.5 text-[12px] text-muted">
          Completed {f.completed} (incl. older) · scheduled {f.scheduled} new
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-[13px]">
        <span className="text-muted">
          Collected <b className="text-ink">{money(r.sales.collected)}</b>
        </span>
        {r.sales.invoices > 0 && (
          <span className="text-muted">
            {r.sales.invoices} invoice{r.sales.invoices === 1 ? "" : "s"} · {moneyCompact(r.sales.billed)}
          </span>
        )}
      </div>
      {(r.now.overdue > 0 || r.now.untouched > 0) && (
        <div className="mx-4 mb-3 rounded-xl bg-coral-soft px-3 py-2 text-[12.5px] font-semibold text-coral">
          Needs attention now: {r.now.overdue} overdue follow-up{r.now.overdue === 1 ? "" : "s"}, {r.now.untouched} new lead{r.now.untouched === 1 ? "" : "s"} not contacted
        </div>
      )}
      <div className="mt-auto border-t border-line p-3">
        <Button variant="ghost" size="sm" className="w-full" onClick={onLog}>
          View work log
        </Button>
      </div>
    </Card>
  );
}

function CompareTable({ rows }: { rows: Row[] }) {
  const sorted = useMemo(() => [...rows].sort((a, b) => b.leads.worked - a.leads.worked || b.followUps.onTime - a.followUps.onTime), [rows]);
  const cols: { h: string; v: (r: Row) => string | number; hint?: string }[] = [
    { h: "Active", v: (r) => fmtMinutes(r.online.activeMinutes) },
    { h: "Sign-ins", v: (r) => r.online.logins },
    { h: "New leads", v: (r) => r.leads.assigned },
    { h: "Worked", v: (r) => r.leads.worked },
    { h: "Calls", v: (r) => r.leads.calls },
    { h: "WhatsApp", v: (r) => r.leads.whatsapp },
    { h: "Converted", v: (r) => r.leads.converted },
    { h: "F/U due", v: (r) => r.followUps.due },
    { h: "On time", v: (r) => r.followUps.onTime },
    { h: "Late", v: (r) => r.followUps.late },
    { h: "Missed", v: (r) => r.followUps.missed },
    { h: "On-time %", v: (r) => pct(r.followUps.onTimeRate) },
    { h: "Collected", v: (r) => moneyCompact(r.sales.collected) },
    { h: "Overdue now", v: (r) => r.now.overdue },
  ];
  return (
    <Card title="Side by side" className="mt-5" padded={false}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-[13px]">
          <thead>
            <tr className="border-b border-line text-left text-[12px] text-muted">
              <th className="sticky left-0 bg-surface px-4 py-2 font-semibold">Executive</th>
              {cols.map((c) => (
                <th key={c.h} className="whitespace-nowrap px-2 py-2 text-right font-semibold">
                  {c.h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.id} className="border-b border-line last:border-0">
                <td className="sticky left-0 bg-surface px-4 py-2">
                  <span className="flex items-center gap-2 whitespace-nowrap font-semibold">
                    <Avatar name={r.name} color={r.color} size={22} className="ring-0" /> {r.name}
                  </span>
                </td>
                {cols.map((c) => (
                  <td key={c.h} className={cn("whitespace-nowrap px-2 py-2 text-right tabular-nums", (c.h === "Missed" || c.h === "Overdue now") && Number(c.v(r)) > 0 && "font-bold text-coral")}>
                    {c.v(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function LogModal({ row, from, to, onClose }: { row: Row | null; from: string; to: string; onClose: () => void }) {
  const [tab, setTab] = useState<"work" | "missed" | "days">("work");
  const { data, error } = useApi<Log>(row ? `/api/reports/performance/${row.id}${qs({ from, to })}` : null);
  return (
    <Modal open={!!row} onClose={onClose} size="lg" title={row ? `${row.name} — work log` : ""} description={from === to ? fmtDate(`${from}T12:00:00+05:30`, { weekday: "long", day: "2-digit", month: "short", year: "numeric" }) : `${fmtDate(`${from}T12:00:00+05:30`)} – ${fmtDate(`${to}T12:00:00+05:30`)}`}>
      <Tabs
        value={tab}
        onChange={setTab}
        className="mb-4"
        items={[
          { value: "work", label: "What they did", count: data?.activities.length },
          { value: "missed", label: "Missed follow-ups", count: data?.missed.length },
          { value: "days", label: "Sign-ins", count: data?.days.length },
        ]}
      />
      {error ? (
        <ErrorState error={error} />
      ) : !data ? (
        <PageLoader />
      ) : tab === "work" ? (
        <>
          <Timeline items={data.activities.map((a) => ({ ...a, user: null, type: a.type }))} showTarget />
          {data.activities.length >= 300 && <p className="mt-3 text-center text-xs text-muted">Showing the latest 300 actions.</p>}
        </>
      ) : tab === "missed" ? (
        data.missed.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">No missed follow-ups in this period.</p>
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {data.missed.map((m) => (
              <li key={m._id} className="flex items-center gap-3 p-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {m.lead ? (
                      <Link href={`/leads/${m.lead._id}`} className="hover:text-brand">
                        {m.lead.name}
                      </Link>
                    ) : m.customer ? (
                      <Link href={`/customers/${m.customer._id}`} className="hover:text-brand">
                        {m.customer.name}
                      </Link>
                    ) : (
                      "—"
                    )}
                    <span className="font-normal text-muted"> · {followUpTypeLabel(m.type)}</span>
                  </p>
                  <p className="truncate text-muted">{m.title}</p>
                </div>
                <span className="shrink-0 text-right text-[12.5px] font-semibold text-coral">
                  Due {fmtDateTime(m.dueAt)}
                  <br />
                  <span className="font-normal">{timeAgo(m.dueAt)}</span>
                </span>
              </li>
            ))}
          </ul>
        )
      ) : data.days.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">The CRM was not opened in this period.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-[12px] text-muted">
                <th className="py-2 font-semibold">Day</th>
                <th className="py-2 text-right font-semibold">Sign-ins</th>
                <th className="py-2 text-right font-semibold">First seen</th>
                <th className="py-2 text-right font-semibold">Last seen</th>
                <th className="py-2 text-right font-semibold">Active</th>
              </tr>
            </thead>
            <tbody>
              {data.days.map((d) => (
                <tr key={d.date} className="border-b border-line last:border-0">
                  <td className="whitespace-nowrap py-2">{fmtDate(`${d.date}T12:00:00+05:30`, { weekday: "short", day: "2-digit", month: "short" })}</td>
                  <td className="py-2 text-right tabular-nums">{d.logins}</td>
                  <td className="whitespace-nowrap py-2 text-right tabular-nums">{stampIST(d.firstSeenAt)}</td>
                  <td className="whitespace-nowrap py-2 text-right tabular-nums">{stampIST(d.lastSeenAt)}</td>
                  <td className="whitespace-nowrap py-2 text-right tabular-nums">{fmtMinutes(d.activeMinutes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
