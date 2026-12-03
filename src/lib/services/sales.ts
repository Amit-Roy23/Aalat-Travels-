// Weekly / monthly sales report. Weeks run Monday–Sunday; all dates are India time.
import { Invoice, Lead, Tour } from "../models";
import { dateKey, istInstant, weekday } from "./staff";
import { addDays, round2, shiftDay, todayKeyIST } from "../format";
import { bookingMoney, type BookingLike } from "../bookings";
import { paymentMethodLabel, sourceLabel } from "../constants";

export type Period = "week" | "month";

export function mondayOf(day: string) {
  return shiftDay(day, -((weekday(day) + 6) % 7));
}
export function currentKey(p: Period) {
  const t = todayKeyIST();
  return p === "week" ? mondayOf(t) : t.slice(0, 7);
}
export function normaliseKey(p: Period, key?: string | null) {
  if (p === "week") return key && /^\d{4}-\d{2}-\d{2}$/.test(key) ? mondayOf(key) : currentKey(p);
  return key && /^\d{4}-\d{2}$/.test(key) ? key : currentKey(p);
}
export function shiftKey(p: Period, key: string, n: number) {
  if (p === "week") return shiftDay(key, 7 * n);
  const [y, m] = key.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
/** [start, end) instants of a period. */
export function bounds(p: Period, key: string) {
  const startDay = p === "week" ? key : `${key}-01`;
  const endDay = p === "week" ? shiftDay(key, 7) : `${shiftKey("month", key, 1)}-01`;
  return { start: istInstant(startDay, "00:00"), end: istInstant(endDay, "00:00"), startDay, lastDay: shiftDay(endDay, -1) };
}
export function keyOf(p: Period, d: Date) {
  const k = dateKey(d);
  return p === "week" ? mondayOf(k) : k.slice(0, 7);
}

type Sale = { kind: "invoice" | "booking"; id: string; ref: string; date: Date; guest: string; trip: string; pax: number; value: number; paid: number; due: number; salesperson: string; source: string; tourId?: string };
type Receipt = { kind: "invoice" | "booking"; ref: string; date: Date; guest: string; amount: number; method: string; for: string };

const pct = (a: number, b: number) => (b ? round2(((a - b) / b) * 100) : a ? 100 : 0);

export async function salesReport(p: Period, rawKey?: string | null, trendCount = 12) {
  const key = normaliseKey(p, rawKey);
  const cur = bounds(p, key);
  const prevKey = shiftKey(p, key, -1);
  const prev = bounds(p, prevKey);
  const firstKey = shiftKey(p, key, -(trendCount - 1));
  const winStart = bounds(p, firstKey).start;
  const win = { $gte: winStart, $lt: cur.end };

  const [invoices, tours, leadsCur, leadsPrev, convCur, convPrev] = await Promise.all([
    Invoice.find({ state: "issued", $or: [{ issueDate: win }, { "payments.date": win }] })
      .select("number issueDate total amountPaid balance status customer lead createdBy tripTitle tour.name tour.adults tour.children payments")
      .populate("customer", "name")
      .populate("lead", "source")
      .populate("createdBy", "name")
      .lean(),
    Tour.find({ "bookings.0": { $exists: true } }).select("name startDate bookings").lean(),
    Lead.countDocuments({ createdAt: { $gte: cur.start, $lt: cur.end } }),
    Lead.countDocuments({ createdAt: { $gte: prev.start, $lt: prev.end } }),
    Lead.countDocuments({ convertedAt: { $gte: cur.start, $lt: cur.end } }),
    Lead.countDocuments({ convertedAt: { $gte: prev.start, $lt: prev.end } }),
  ]);

  const sales: Sale[] = [];
  const receipts: Receipt[] = [];
  for (const inv of invoices) {
    const c = inv.customer as unknown as { name?: string } | null;
    const lead = inv.lead as unknown as { source?: string } | null;
    const by = inv.createdBy as unknown as { name?: string } | null;
    const guest = c?.name ?? "—";
    const trip = inv.tour?.name || inv.tripTitle || "";
    sales.push({ kind: "invoice", id: String(inv._id), ref: inv.number, date: inv.issueDate, guest, trip, pax: (inv.tour?.adults ?? 0) + (inv.tour?.children ?? 0), value: inv.total, paid: inv.amountPaid, due: inv.balance, salesperson: by?.name ?? "—", source: lead?.source ? sourceLabel(lead.source) : "Direct / walk-in" });
    for (const pay of inv.payments ?? []) receipts.push({ kind: "invoice", ref: inv.number, date: pay.date, guest, amount: pay.amount, method: paymentMethodLabel(pay.method), for: trip || "Invoice" });
  }
  for (const t of tours) {
    for (const b of (t.bookings ?? []) as unknown as (BookingLike & { _id: unknown; guestName: string; billNo?: string; createdAt?: Date; adults?: number; children?: number; status?: string; payments?: { amount: number; date: Date; method: string }[]; ticket?: { payments?: { amount: number; date: Date; method: string }[] }; addOnPayments?: { amount: number; date: Date; method: string }[] })[]) {
      if (b.status === "cancelled") continue;
      const m = bookingMoney(b);
      const ref = b.billNo ? `Bill ${b.billNo}` : "Group booking";
      if (b.createdAt) sales.push({ kind: "booking", id: String(b._id), tourId: String(t._id), ref, date: b.createdAt, guest: b.guestName, trip: t.name, pax: (b.adults ?? 0) + (b.children ?? 0), value: m.billed, paid: m.paid, due: m.due, salesperson: "Group booking register", source: "Group departure" });
      const add = (list: { amount: number; date: Date; method: string }[] | undefined, label: string) => {
        for (const pay of list ?? []) receipts.push({ kind: "booking", ref, date: pay.date, guest: b.guestName, amount: pay.amount, method: paymentMethodLabel(pay.method), for: `${t.name} · ${label}` });
      };
      add(b.payments, "package");
      add(b.ticket?.payments, "ticket");
      add(b.addOnPayments, "activities");
    }
  }

  const inRange = (d: Date, r: { start: Date; end: Date }) => d >= r.start && d < r.end;
  const curSales = sales.filter((s) => inRange(new Date(s.date), cur)).sort((a, b) => +new Date(a.date) - +new Date(b.date));
  const prevSales = sales.filter((s) => inRange(new Date(s.date), prev));
  const curReceipts = receipts.filter((r) => inRange(new Date(r.date), cur)).sort((a, b) => +new Date(a.date) - +new Date(b.date));
  const prevReceipts = receipts.filter((r) => inRange(new Date(r.date), prev));
  const sum = <T,>(l: T[], f: (x: T) => number) => round2(l.reduce((s, x) => s + f(x), 0));

  const group = (key: (s: Sale) => string) => {
    const m = new Map<string, { label: string; count: number; value: number; paid: number; due: number; pax: number }>();
    for (const s of curSales) {
      const k = key(s) || "—";
      const g = m.get(k) ?? { label: k, count: 0, value: 0, paid: 0, due: 0, pax: 0 };
      g.count++;
      g.value += s.value;
      g.paid += s.paid;
      g.due += s.due;
      g.pax += s.pax;
      m.set(k, g);
    }
    return [...m.values()].map((g) => ({ ...g, value: round2(g.value), paid: round2(g.paid), due: round2(g.due) })).sort((a, b) => b.value - a.value);
  };
  const methods = new Map<string, number>();
  for (const r of curReceipts) methods.set(r.method, (methods.get(r.method) ?? 0) + r.amount);

  // trend (oldest → newest)
  const trend: { month: string; billed: number; collected: number; count: number }[] = [];
  for (let i = trendCount - 1; i >= 0; i--) {
    const k = shiftKey(p, key, -i);
    trend.push({ month: k, billed: 0, collected: 0, count: 0 });
  }
  const tIdx = new Map(trend.map((t, i) => [t.month, i]));
  for (const s of sales) {
    const i = tIdx.get(keyOf(p, new Date(s.date)));
    if (i !== undefined && new Date(s.date) >= winStart) {
      trend[i].billed += s.value;
      trend[i].count++;
    }
  }
  for (const r of receipts) {
    const i = tIdx.get(keyOf(p, new Date(r.date)));
    if (i !== undefined && new Date(r.date) >= winStart) trend[i].collected += r.amount;
  }
  trend.forEach((t) => ((t.billed = round2(t.billed)), (t.collected = round2(t.collected))));

  const salesValue = sum(curSales, (s) => s.value);
  const prevValue = sum(prevSales, (s) => s.value);
  const collected = sum(curReceipts, (r) => r.amount);
  const prevCollected = sum(prevReceipts, (r) => r.amount);
  return {
    period: p,
    key,
    label: p === "week" ? `${cur.startDay} – ${cur.lastDay}` : key,
    range: { from: cur.startDay, to: cur.lastDay },
    prevKey,
    nextKey: shiftKey(p, key, 1),
    isCurrent: key === currentKey(p),
    isFuture: cur.start > addDays(new Date(), 0),
    summary: {
      sales: salesValue,
      salesChange: pct(salesValue, prevValue),
      prevSales: prevValue,
      bookings: curSales.length,
      bookingsChange: pct(curSales.length, prevSales.length),
      invoices: curSales.filter((s) => s.kind === "invoice").length,
      groupBookings: curSales.filter((s) => s.kind === "booking").length,
      pax: curSales.reduce((t, s) => t + s.pax, 0),
      avgValue: curSales.length ? round2(salesValue / curSales.length) : 0,
      collected,
      collectedChange: pct(collected, prevCollected),
      prevCollected,
      dueFromSales: sum(curSales, (s) => s.due),
      leads: leadsCur,
      leadsChange: pct(leadsCur, leadsPrev),
      converted: convCur,
      convertedChange: pct(convCur, convPrev),
    },
    bySalesperson: group((s) => s.salesperson),
    byTrip: group((s) => s.trip || "Other"),
    bySource: group((s) => s.source),
    byMethod: [...methods.entries()].map(([label, value]) => ({ label, value: round2(value) })).sort((a, b) => b.value - a.value),
    trend,
    sales: curSales,
    receipts: curReceipts,
  };
}
