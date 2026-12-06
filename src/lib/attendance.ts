// Clock stamps for a staff member's day (client-safe). A day is a list of in / out punches:
// in → (out for an outing → back in)… → out for the day. Worked time is the sum of in→out spans.
export type Punch = { kind: "in" | "out"; at: string | Date; source?: "self" | "admin"; by?: string | { _id: string; name: string } | null; note?: string };
type RecLike = { punches?: Punch[] | null; inTime?: string | Date | null; outTime?: string | Date | null };

/** Punches in time order; older records that only have in / out times are turned into punches. */
export function punchesOf(r?: RecLike | null): Punch[] {
  if (!r) return [];
  if (r.punches?.length) return [...r.punches].sort((a, b) => +new Date(a.at) - +new Date(b.at));
  const out: Punch[] = [];
  if (r.inTime) out.push({ kind: "in", at: r.inTime });
  if (r.outTime) out.push({ kind: "out", at: r.outTime });
  return out;
}
export function isClockedIn(r?: RecLike | null) {
  const p = punchesOf(r);
  return p.length > 0 && p[p.length - 1].kind === "in";
}
/** Minutes worked; an open "in" counts up to `now` (pass null to ignore it). */
export function workedMinutes(r?: RecLike | null, now: Date | null = new Date()) {
  let total = 0;
  let open: number | null = null;
  for (const p of punchesOf(r)) {
    const t = +new Date(p.at);
    if (p.kind === "in") open = open ?? t;
    else if (open !== null) {
      total += Math.max(0, t - open);
      open = null;
    }
  }
  if (open !== null && now) total += Math.max(0, +now - open);
  return Math.round(total / 60000);
}
/** Outings = times the person went out and came back during the day. */
export function outings(r?: RecLike | null) {
  const p = punchesOf(r);
  let n = 0;
  for (let i = 1; i < p.length; i++) if (p[i].kind === "in" && p[i - 1].kind === "out") n++;
  return n;
}
export function firstIn(r?: RecLike | null) {
  return punchesOf(r).find((p) => p.kind === "in")?.at ?? null;
}
/** Leaving time: the last punch, if the person is currently out. */
export function lastOut(r?: RecLike | null) {
  const p = punchesOf(r);
  return p.length && p[p.length - 1].kind === "out" ? p[p.length - 1].at : null;
}
export function fmtMinutes(m: number) {
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return h ? `${h} h ${String(mm).padStart(2, "0")} m` : `${mm} m`;
}
/** "10:02:14 AM" in India time. */
export function stampIST(d?: string | Date | null) {
  if (!d) return "";
  return new Date(d).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true });
}
