"use client";
import { LogIn, LogOut } from "lucide-react";
import { cn } from "@/lib/format";
import { punchesOf, stampIST, type Punch } from "@/lib/attendance";

/** The day's clock stamps: checked in → stepped out → back in → checked out, with exact times. */
export function ClockTimeline({ rec, className }: { rec: { punches?: Punch[] | null; inTime?: string | null; outTime?: string | null; manual?: boolean } | null; className?: string }) {
  const p = punchesOf(rec);
  if (!p.length) return null;
  const label = (i: number) => {
    const x = p[i];
    if (x.kind === "in") return i === 0 ? "Checked in" : "Back in";
    return i === p.length - 1 ? "Checked out" : "Stepped out";
  };
  return (
    <ol className={cn("space-y-1.5", className)}>
      {p.map((x, i) => {
        const by = x.by && typeof x.by === "object" ? x.by.name : "";
        return (
          <li key={i} className="flex items-start gap-2 text-[13px]">
            <span className={cn("mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full", x.kind === "in" ? "bg-leaf-soft text-leaf" : "bg-coral-soft text-coral")}>
              {x.kind === "in" ? <LogIn className="h-3 w-3" /> : <LogOut className="h-3 w-3" />}
            </span>
            <span className="w-[6.6rem] shrink-0 font-semibold tabular-nums">{stampIST(x.at)}</span>
            <span className="min-w-0">
              {label(i)}
              {x.note && x.note !== "Entered by admin" && <span className="text-muted"> · {x.note}</span>}
              <span className="text-muted">
                {" · "}
                {rec?.manual ? "entered by admin" : x.source === "admin" ? `by ${by || "admin"}` : "self"}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
