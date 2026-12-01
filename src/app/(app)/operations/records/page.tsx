"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, ClipboardList } from "lucide-react";
import { useApi } from "@/lib/client";
import { cn, fmtDate, money } from "@/lib/format";
import { INVENTORY_HEADS, INVENTORY_STAGES, TOUR_STATUSES, type InventoryStage } from "@/lib/constants";
import { Badge, Button, EmptyState, ErrorState, PageHeader, PageLoader } from "@/components/ui";
import { useMe } from "@/components/session";
import { OpsTabs } from "@/components/ops-tabs";

type B = { amount: number; paid: number; due: number; count: number };
type Row = { _id: string; name: string; startDate: string; endDate?: string; status: string; destination: string; summary: { cost: number; paid: number; due: number; heads: Record<string, { pre: B; post: B; total: B }>; stages: Record<InventoryStage, B> } };

const STAGE_STYLE: Record<InventoryStage, { bar: string; soft: string; chip: string }> = {
  pre: { bar: "bg-[#2563a8]", soft: "bg-[#2563a8]/[0.06]", chip: "bg-[#2563a8]" },
  post: { bar: "bg-[#1a8a5c]", soft: "bg-[#1a8a5c]/[0.06]", chip: "bg-[#1a8a5c]" },
};

/** Tour-wise record & expenditure chart: the same 9 heads, kept separately as pre- and post-inventory. */
export default function InventoryRecordsPage() {
  const me = useMe();
  const { data, error, mutate } = useApi<{ items: Row[] }>(me.user.role === "admin" ? "/api/tours" : null);
  const [sel, setSel] = useState("");
  useEffect(() => {
    if (!data || sel) return;
    const pick = data.items.find((t) => t.status === "ongoing") ?? data.items.find((t) => t.status === "planned") ?? data.items[0];
    if (pick) setSel(pick._id);
  }, [data, sel]);
  if (me.user.role !== "admin") return <ErrorState error={new Error("Only admins can see operations.")} />;
  if (error) return <ErrorState error={error} retry={() => mutate()} />;
  if (!data) return <PageLoader />;
  const t = data.items.find((x) => x._id === sel);
  return (
    <div className="animate-fade-up">
      <PageHeader title="Operations" subtitle="Inventory management — tour-wise record & expenditure chart" />
      <OpsTabs />
      {data.items.length === 0 ? (
        <div className="card">
          <EmptyState icon={<ClipboardList className="h-6 w-6" />} title="No tours yet" description="Create a tour first, then record its pre- and post-inventory." action={<Link href="/operations"><Button>Go to tours</Button></Link>} />
        </div>
      ) : (
        <>
          <div className="mb-3 rounded-2xl border border-sun/40 bg-sun-soft/60 px-4 py-2.5 text-center text-sm font-semibold text-ink">
            Separate records are kept for each tour under every head — the same nine heads in both pre-inventory and post-inventory.
          </div>
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <label className="min-w-0 sm:w-[420px]">
              <span className="label">Tour</span>
              <select className="input" value={sel} onChange={(e) => setSel(e.target.value)}>
                {data.items.map((x) => (
                  <option key={x._id} value={x._id}>
                    {x.name} · {fmtDate(x.startDate, { day: "2-digit", month: "short", year: "numeric" })}
                  </option>
                ))}
              </select>
            </label>
            {t && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Badge tone={TOUR_STATUSES.find((s) => s.value === t.status)?.tone ?? "slate"}>{TOUR_STATUSES.find((s) => s.value === t.status)?.label}</Badge>
                <span className="text-muted">Total {money(t.summary.cost)} · paid {money(t.summary.paid)} ·</span>
                <span className={cn("font-semibold", t.summary.due > 0 ? "text-coral" : "text-leaf")}>due {money(t.summary.due)}</span>
              </div>
            )}
          </div>
          {t && (
            <div className="grid gap-4 lg:grid-cols-2">
              {INVENTORY_STAGES.map((st) => {
                const tot = t.summary.stages[st.value];
                const sty = STAGE_STYLE[st.value];
                return (
                  <section key={st.value} className="card overflow-hidden">
                    <div className={cn("flex items-center justify-between gap-2 px-4 py-3 text-white", sty.bar)}>
                      <h2 className="text-base font-extrabold uppercase tracking-[0.14em]">{st.label}</h2>
                      <span className="text-sm font-bold tabular-nums">{money(tot.amount)}</span>
                    </div>
                    <ol className={cn("space-y-2 p-3", sty.soft)}>
                      {INVENTORY_HEADS.map((h, i) => {
                        const x = t.summary.heads[h.key][st.value];
                        return (
                          <li key={h.key} className="flex items-start gap-3 rounded-xl border border-line bg-surface p-3">
                            <span className={cn("grid h-8 w-9 shrink-0 place-items-center rounded-lg text-xs font-extrabold text-white", sty.chip)}>{String(i + 1).padStart(2, "0")}</span>
                            <div className="min-w-0 flex-1">
                              <p className="text-[13px] font-bold uppercase tracking-wide">{h.label}</p>
                              <p className="text-xs text-muted">{x.count ? `${x.count} entr${x.count === 1 ? "y" : "ies"} · paid ${money(x.paid)}` : "No entries"}</p>
                            </div>
                            <div className="shrink-0 text-right">
                              <p className="font-bold tabular-nums">{x.count ? money(x.amount) : "—"}</p>
                              {x.due > 0 && <p className="text-xs font-semibold text-coral">Due {money(x.due)}</p>}
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                    <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-3">
                      <p className="text-sm">
                        <b>{money(tot.amount)}</b> <span className="text-muted">· due {money(tot.due)}</span>
                      </p>
                      <Link href={`/operations/${t._id}?tab=costs&stage=${st.value}`}>
                        <Button size="sm" variant="outline" icon={<ArrowRight className="h-4 w-4" />}>Add / edit entries</Button>
                      </Link>
                    </div>
                  </section>
                );
              })}
            </div>
          )}
          <p className="mt-4 text-center text-xs text-muted">Pre-inventory: what is booked, bought and paid before the tour. Post-inventory: what is spent and settled during / after the tour. Both are added together as the tour&apos;s total investment.</p>
        </>
      )}
    </div>
  );
}
