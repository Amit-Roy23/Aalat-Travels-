"use client";
import Link from "next/link";
import { AlertTriangle, BellRing, CalendarClock, Check, Mail, MessageCircle, Phone, Users } from "lucide-react";
import { cn, timeAgo, waLink } from "@/lib/format";
import { followUpTypeLabel } from "@/lib/constants";
import { Avatar } from "./ui";

type Who = { _id: string; name: string; phone?: string } | null;
export type AlertItem = { _id: string; title: string; type: string; dueAt: string; lead?: Who; customer?: Who; assignedTo?: { _id: string; name: string; color?: string } | null };
export type Alerts = { overdue: AlertItem[]; today: AlertItem[]; tomorrow: AlertItem[]; counts: { overdue: number; today: number; tomorrow: number }; tomorrowDate: string };

const ICON = { call: Phone, whatsapp: MessageCircle, email: Mail, meeting: Users } as Record<string, typeof Phone>;
const time = (d: string) => new Date(d).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true });
const day = (d: string) => new Date(d).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "short" });

/** Dashboard alert board: overdue, due today and due tomorrow, with call / WhatsApp / done on each. */
export function FollowUpAlertsPanel({ alerts, showOwner, onDone }: { alerts: Alerts; showOwner: boolean; onDone: (id: string) => void }) {
  const { counts } = alerts;
  if (!counts.overdue && !counts.today && !counts.tomorrow) return null;
  const cols = [
    { key: "overdue", label: "Overdue", items: alerts.overdue, n: counts.overdue, tone: "coral", icon: AlertTriangle, when: (f: AlertItem) => timeAgo(f.dueAt), empty: "Nothing overdue" },
    { key: "today", label: "Due today", items: alerts.today, n: counts.today, tone: "sun", icon: BellRing, when: (f: AlertItem) => time(f.dueAt), empty: "Nothing more today" },
    { key: "tomorrow", label: `Tomorrow · ${day(alerts.tomorrowDate)}`, items: alerts.tomorrow, n: counts.tomorrow, tone: "sky", icon: CalendarClock, when: (f: AlertItem) => time(f.dueAt), empty: "Nothing scheduled tomorrow" },
  ] as const;
  const toneCls = { coral: "bg-coral-soft text-coral", sun: "bg-sun-soft text-sun", sky: "bg-sky-soft text-sky" };
  return (
    <section className="card overflow-hidden" aria-label="Follow-up alerts">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 sm:px-5">
        <h2 className="flex items-center gap-2 font-display font-bold">
          <BellRing className="h-[18px] w-[18px] text-brand" /> Follow-up alerts
        </h2>
        <Link href="/follow-ups" className="text-xs font-semibold text-brand">
          All follow-ups
        </Link>
      </div>
      <div className="grid divide-y divide-line md:grid-cols-3 md:divide-x md:divide-y-0">
        {cols.map((c) => (
          <div key={c.key} className="min-w-0">
            <Link href={`/follow-ups?bucket=${c.key}`} className={cn("flex items-center justify-between gap-2 px-4 py-2.5 text-[13px] font-bold sm:px-5", toneCls[c.tone])}>
              <span className="flex min-w-0 items-center gap-1.5 truncate">
                <c.icon className="h-4 w-4 shrink-0" /> {c.label}
              </span>
              <span className="shrink-0 rounded-full bg-surface/80 px-2 text-xs tabular-nums">{c.n}</span>
            </Link>
            {c.items.length === 0 ? (
              <p className="px-4 py-5 text-center text-xs text-muted sm:px-5">{c.empty}</p>
            ) : (
              <ul className="divide-y divide-line">
                {c.items.map((f) => {
                  const p = f.lead ?? f.customer;
                  const Icon = ICON[f.type] ?? Phone;
                  return (
                    <li key={f._id} className="flex items-center gap-2.5 px-4 py-2.5 sm:px-5">
                      <button onClick={() => onDone(f._id)} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-line text-transparent transition hover:border-leaf hover:text-leaf" title="Mark done" aria-label={`Mark ${f.title} done`}>
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] font-semibold">
                          {p ? (
                            <Link href={f.lead ? `/leads/${f.lead._id}` : `/customers/${f.customer!._id}`} className="hover:text-brand">
                              {p.name}
                            </Link>
                          ) : (
                            f.title
                          )}
                        </p>
                        <p className="flex items-center gap-1 truncate text-xs text-muted">
                          <Icon className="h-3 w-3 shrink-0" /> {followUpTypeLabel(f.type)} · <span className={cn(c.key === "overdue" && "font-semibold text-coral")}>{c.when(f)}</span>
                          {p && f.title ? ` · ${f.title}` : ""}
                        </p>
                      </div>
                      {showOwner && f.assignedTo && <Avatar name={f.assignedTo.name} color={f.assignedTo.color} size={24} className="shrink-0" />}
                      {p?.phone && (
                        <span className="flex shrink-0">
                          <a href={`tel:+${p.phone}`} className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-ink" aria-label={`Call ${p.name}`}>
                            <Phone className="h-4 w-4" />
                          </a>
                          <a href={waLink(p.phone)} target="_blank" rel="noreferrer" className="rounded-lg p-1.5 text-[#1a9e4f] hover:bg-surface-2" aria-label={`WhatsApp ${p.name}`}>
                            <MessageCircle className="h-4 w-4" />
                          </a>
                        </span>
                      )}
                    </li>
                  );
                })}
                {c.n > c.items.length && (
                  <li>
                    <Link href={`/follow-ups?bucket=${c.key}`} className="block px-4 py-2 text-center text-xs font-semibold text-brand sm:px-5">
                      +{c.n - c.items.length} more
                    </Link>
                  </li>
                )}
              </ul>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
