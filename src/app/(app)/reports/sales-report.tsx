"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowDownRight, ArrowUpRight, ChevronLeft, ChevronRight, Download, Printer } from "lucide-react";
import { qs, useApi } from "@/lib/client";
import { cn, fmtDate, money, moneyCompact } from "@/lib/format";
import { Badge, Button, Card, ErrorState, PageLoader } from "@/components/ui";
import { BarList, RevenueChart } from "@/components/charts";
import { useMe } from "@/components/session";

type Period = "week" | "month";
type Group = { label: string; count: number; value: number; paid: number; due: number; pax: number };
type Sale = { kind: "invoice" | "booking"; id: string; tourId?: string; ref: string; date: string; guest: string; trip: string; pax: number; value: number; paid: number; due: number; salesperson: string; source: string };
type Receipt = { kind: string; ref: string; date: string; guest: string; amount: number; method: string; for: string };
type Rep = {
  period: Period;
  key: string;
  range: { from: string; to: string };
  prevKey: string;
  nextKey: string;
  isCurrent: boolean;
  isFuture: boolean;
  summary: { sales: number; salesChange: number; prevSales: number; bookings: number; bookingsChange: number; invoices: number; groupBookings: number; pax: number; avgValue: number; collected: number; collectedChange: number; prevCollected: number; dueFromSales: number; leads: number; leadsChange: number; converted: number; convertedChange: number };
  bySalesperson: Group[];
  byTrip: Group[];
  bySource: Group[];
  byMethod: { label: string; value: number }[];
  trend: { month: string; billed: number; collected: number; count: number }[];
  sales: Sale[];
  receipts: Receipt[];
};

// noon IST, so the calendar day is the same in any viewer time zone
const d = (s: string) => new Date(`${s}T12:00:00+05:30`);
export function periodTitle(p: Period, key: string, range?: { from: string; to: string }) {
  if (p === "month") return d(`${key}-01`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
  const to = range?.to ?? key;
  return `${fmtDate(d(key), { day: "numeric", month: "short" })} – ${fmtDate(d(to), { day: "numeric", month: "short", year: "numeric" })}`;
}
const trendLabel = (p: Period) => (k: string) => (p === "month" ? d(`${k}-01`).toLocaleDateString("en-IN", { month: "short", year: "2-digit" }) : fmtDate(d(k), { day: "numeric", month: "short" }));

export function SalesReport() {
  const me = useMe();
  const [period, setPeriod] = useState<Period>("week");
  const [key, setKey] = useState<string>("");
  const { data, error, mutate, isLoading } = useApi<Rep>(`/api/reports/sales${qs({ period, key: key || undefined })}`, { keepPreviousData: true });
  if (error) return <ErrorState error={error} retry={() => mutate()} />;
  if (!data) return <PageLoader />;
  const s = data.summary;
  const word = period === "week" ? "week" : "month";
  const title = periodTitle(data.period, data.key, data.range);

  const exportCsv = () => {
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows: unknown[][] = [
      [`${period === "week" ? "Weekly" : "Monthly"} sales report`, title],
      [],
      ["Total sales", s.sales],
      ["Bookings", s.bookings, "Invoices", s.invoices, "Group bookings", s.groupBookings],
      ["Guests (pax)", s.pax],
      ["Average booking value", s.avgValue],
      ["Payments received", s.collected],
      ["Balance due from these sales", s.dueFromSales],
      ["New leads", s.leads, "Leads converted", s.converted],
      [],
      ["SALES"],
      ["Date", "Type", "Ref", "Guest", "Trip", "Pax", "Value", "Received", "Due", "Salesperson", "Source"],
      ...data.sales.map((x) => [fmtDate(x.date), x.kind === "invoice" ? "Invoice" : "Group booking", x.ref, x.guest, x.trip, x.pax, x.value, x.paid, x.due, x.salesperson, x.source]),
      [],
      ["PAYMENTS RECEIVED"],
      ["Date", "Ref", "Guest", "For", "Mode", "Amount"],
      ...data.receipts.map((r) => [fmtDate(r.date), r.ref, r.guest, r.for, r.method, r.amount]),
      [],
      ["BY SALESPERSON"],
      ["Salesperson", "Bookings", "Value", "Received", "Due"],
      ...data.bySalesperson.map((g) => [g.label, g.count, g.value, g.paid, g.due]),
    ];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + rows.map((r) => r.map(esc).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    a.download = `sales-${period}-${data.key}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="print-area space-y-4 bg-bg">
      {/* Toolbar */}
      <div className="no-print flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl bg-surface-2 p-1">
            {(["week", "month"] as const).map((p) => (
              <button key={p} onClick={() => (setPeriod(p), setKey(""))} className={cn("rounded-lg px-3 py-1.5 text-[13px] font-semibold", period === p ? "bg-surface text-ink shadow-card" : "text-muted")}>
                {p === "week" ? "Weekly" : "Monthly"}
              </button>
            ))}
          </div>
          <div className="flex items-center rounded-xl border border-line bg-surface">
            <button onClick={() => setKey(data.prevKey)} className="grid h-9 w-9 place-items-center text-muted hover:text-ink" aria-label={`Previous ${word}`}>
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className={cn("min-w-[170px] px-1 text-center text-sm font-semibold", isLoading && "opacity-50")}>{title}</span>
            <button onClick={() => setKey(data.nextKey)} disabled={data.isCurrent} className="grid h-9 w-9 place-items-center text-muted hover:text-ink disabled:opacity-30" aria-label={`Next ${word}`}>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          {!data.isCurrent && (
            <Button size="sm" variant="ghost" onClick={() => setKey("")}>
              This {word}
            </Button>
          )}
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" icon={<Download className="h-4 w-4" />} onClick={exportCsv}>Excel</Button>
          <Button size="sm" variant="outline" icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>Print / PDF</Button>
        </div>
      </div>

      {/* Print heading */}
      <div className="hidden border-b-4 pb-2 print:block" style={{ borderColor: "#C80E16" }}>
        <p className="text-[18px] font-extrabold" style={{ color: "#C80E16" }}>{me.company.name}</p>
        <p className="text-sm font-semibold">{period === "week" ? "Weekly" : "Monthly"} sales report · {title}</p>
      </div>

      {data.isCurrent && <p className="no-print text-xs text-muted">This {word} so far — figures update as sales and payments come in.</p>}

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Total sales" value={money(s.sales)} change={s.salesChange} foot={`Last ${word} ${money(s.prevSales)}`} />
        <Kpi label="Payments received" value={money(s.collected)} change={s.collectedChange} foot={`Last ${word} ${money(s.prevCollected)}`} tone="text-leaf" />
        <Kpi label="Bookings" value={String(s.bookings)} change={s.bookingsChange} foot={`${s.invoices} invoice${s.invoices === 1 ? "" : "s"} · ${s.groupBookings} group · ${s.pax} pax`} />
        <Kpi label="Average booking" value={money(s.avgValue)} foot={`Due from these sales ${money(s.dueFromSales)}`} />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi small label="New leads" value={String(s.leads)} change={s.leadsChange} />
        <Kpi small label="Leads converted" value={String(s.converted)} change={s.convertedChange} />
        <Kpi small label="Conversion" value={s.leads ? `${Math.round((s.converted / s.leads) * 100)}%` : "—"} foot="Converted ÷ new leads" />
        <Kpi small label="Collection rate" value={s.sales ? `${Math.round(((s.sales - s.dueFromSales) / s.sales) * 100)}%` : "—"} foot="Of this period's sales" />
      </div>

      <Card title={`Last 12 ${word}s`}>
        <RevenueChart data={data.trend} fmt={(v) => moneyCompact(v)} labelFmt={trendLabel(period)} names={["Sales", "Received"]} />
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="By salesperson" padded={false}>
          <GroupTable rows={data.bySalesperson} empty={`No sales this ${word}.`} />
        </Card>
        <Card title="By trip / package" padded={false}>
          <GroupTable rows={data.byTrip} empty={`No sales this ${word}.`} />
        </Card>
        <Card title="By lead source">
          {data.bySource.length ? <BarList items={data.bySource.map((g) => ({ label: g.label, value: g.value, sub: `${g.count} booking${g.count === 1 ? "" : "s"}` }))} fmt={(v) => money(v)} /> : <p className="text-sm text-muted">No sales this {word}.</p>}
        </Card>
        <Card title="Payments by mode">
          {data.byMethod.length ? <BarList items={data.byMethod.map((g) => ({ label: g.label, value: g.value }))} fmt={(v) => money(v)} /> : <p className="text-sm text-muted">No payments received this {word}.</p>}
        </Card>
      </div>

      <Card title={`Sales (${data.sales.length})`} padded={false}>
        {data.sales.length === 0 ? (
          <p className="px-5 py-6 text-center text-sm text-muted">No invoices or group bookings this {word}.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-[13px]">
              <thead className="table-head">
                <tr>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Ref</th>
                  <th className="px-3 py-2.5">Guest · trip</th>
                  <th className="px-3 py-2.5">Salesperson</th>
                  <th className="px-3 py-2.5 text-right">Value</th>
                  <th className="px-3 py-2.5 text-right">Received to date</th>
                  <th className="px-4 py-2.5 text-right">Due now</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.sales.map((x) => (
                  <tr key={x.kind + x.id} className="align-top">
                    <td className="whitespace-nowrap px-4 py-2">{fmtDate(x.date, { day: "2-digit", month: "short" })}</td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <Link href={x.kind === "invoice" ? `/invoices/${x.id}` : `/operations/${x.tourId}`} className="font-semibold text-brand hover:underline">{x.ref}</Link>
                      {x.kind === "booking" && <Badge tone="sky" className="ml-1.5">Group</Badge>}
                    </td>
                    <td className="px-3 py-2">
                      <p className="font-medium">{x.guest}</p>
                      <p className="text-xs text-muted">{[x.trip, x.pax ? `${x.pax} pax` : ""].filter(Boolean).join(" · ")}</p>
                    </td>
                    <td className="px-3 py-2 text-muted">{x.salesperson}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{money(x.value)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-leaf">{money(x.paid)}</td>
                    <td className={cn("px-4 py-2 text-right tabular-nums", x.due > 0 ? "font-semibold text-coral" : "text-muted")}>{x.due > 0 ? money(x.due) : "Paid"}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-line bg-surface-2/60 font-bold">
                  <td className="px-4 py-2.5" colSpan={4}>Total</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{money(s.sales)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-leaf">{money(data.sales.reduce((t, x) => t + x.paid, 0))}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-coral">{money(s.dueFromSales)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>

      <Card title={`Payments received (${data.receipts.length})`} padded={false}>
        {data.receipts.length === 0 ? (
          <p className="px-5 py-6 text-center text-sm text-muted">No payments received this {word}.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-[13px]">
              <thead className="table-head">
                <tr>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Ref</th>
                  <th className="px-3 py-2.5">Guest · for</th>
                  <th className="px-3 py-2.5">Mode</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.receipts.map((r, i) => (
                  <tr key={i}>
                    <td className="whitespace-nowrap px-4 py-2">{fmtDate(r.date, { day: "2-digit", month: "short" })}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-medium">{r.ref}</td>
                    <td className="px-3 py-2">
                      <p className="font-medium">{r.guest}</p>
                      <p className="text-xs text-muted">{r.for}</p>
                    </td>
                    <td className="px-3 py-2 text-muted">{r.method}</td>
                    <td className="px-4 py-2 text-right font-semibold tabular-nums">{money(r.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-line bg-surface-2/60 font-bold">
                  <td className="px-4 py-2.5" colSpan={4}>Total received</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-leaf">{money(s.collected)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
      <p className="text-xs text-muted">
        Sales = invoices issued (drafts and cancelled excluded) plus guest bookings added to group departures, dated by when they were made. Payments are counted on the day they were received, whichever {word} the sale was in.
      </p>
    </div>
  );
}

function Kpi({ label, value, change, foot, tone, small }: { label: string; value: string; change?: number; foot?: string; tone?: string; small?: boolean }) {
  return (
    <div className="card p-4">
      <p className="text-xs font-semibold text-muted">{label}</p>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
        <p className={cn("font-extrabold tabular-nums tracking-tight", small ? "text-lg" : "text-xl sm:text-2xl", tone)}>{value}</p>
        {change !== undefined && change !== 0 && (
          <span className={cn("inline-flex items-center text-xs font-bold", change > 0 ? "text-leaf" : "text-coral")}>
            {change > 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
            {Math.abs(change)}%
          </span>
        )}
      </div>
      {foot && <p className="mt-0.5 text-[11px] text-muted">{foot}</p>}
    </div>
  );
}

function GroupTable({ rows, empty }: { rows: Group[]; empty: string }) {
  if (!rows.length) return <p className="px-5 py-6 text-center text-sm text-muted">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[360px] text-[13px]">
        <thead className="table-head">
          <tr>
            <th className="px-4 py-2">Name</th>
            <th className="px-2 py-2 text-right">Sales</th>
            <th className="px-2 py-2 text-right">Value</th>
            <th className="px-4 py-2 text-right">Due</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((g) => (
            <tr key={g.label}>
              <td className="px-4 py-2 font-medium">{g.label}</td>
              <td className="px-2 py-2 text-right tabular-nums">{g.count}</td>
              <td className="px-2 py-2 text-right font-semibold tabular-nums">{money(g.value)}</td>
              <td className={cn("px-4 py-2 text-right tabular-nums", g.due > 0 ? "text-coral" : "text-muted")}>{money(g.due)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
