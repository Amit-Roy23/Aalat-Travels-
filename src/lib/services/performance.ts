// Team performance: what each executive did in a period (India-time days, "from" and "to" inclusive).
//
// Online      – sign-ins and the time the CRM was open and in use (Presence), office in / out (Attendance).
// Leads       – new leads given to them, leads they added, leads they actually worked on, calls, WhatsApp,
//               status changes they made, and conversions on their leads.
// Follow-ups  – every follow-up due in the period: done on the day (on time), done later (late), missed
//               (still open and the time has passed) or still to come; plus everything they completed in the
//               period (including old backlog) and new follow-ups they scheduled.
// Sales       – invoices they issued and payments they recorded.
// Right now   – backlog that needs attention today: overdue follow-ups and new leads never contacted.
import { Types } from "mongoose";
import { Activity, Attendance, FollowUp, Invoice, Lead, Message, Presence, Staff, User } from "../models";
import { addDays } from "../format";
import { workedMinutes } from "../attendance";
import { dateKey } from "./staff";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const WORK_TYPES = ["note", "call", "email", "whatsapp", "status_change", "followup", "converted", "invoice", "payment", "updated", "assignment"];

export function periodBounds(fromKey: string, toKey: string) {
  if (!DAY_RE.test(fromKey) || !DAY_RE.test(toKey)) throw new Error("Dates must be YYYY-MM-DD");
  if (fromKey > toKey) [fromKey, toKey] = [toKey, fromKey];
  const from = new Date(`${fromKey}T00:00:00+05:30`);
  const to = addDays(new Date(`${toKey}T00:00:00+05:30`), 1); // exclusive
  return { fromKey, toKey, from, to, days: Math.round((+to - +from) / 86400000) };
}

export type PerfRow = {
  id: string;
  name: string;
  userId: string;
  role: string;
  color: string;
  active: boolean;
  online: { logins: number; daysActive: number; activeMinutes: number; firstSeen: Date | null; lastSeen: Date | null; lastLoginAt: Date | null };
  office: { linked: boolean; present: number; late: number; workedMinutes: number; inTime: Date | null; outTime: Date | null };
  leads: { assigned: number; added: number; worked: number; calls: number; whatsapp: number; notes: number; toInterested: number; toNotInterested: number; toFollowUp: number; converted: number };
  followUps: { due: number; onTime: number; late: number; missed: number; upcoming: number; cancelled: number; completed: number; scheduled: number; onTimeRate: number | null };
  sales: { invoices: number; billed: number; payments: number; collected: number };
  now: { overdue: number; untouched: number; openLeads: number };
  actions: number;
};

const ids = (rows: { _id: unknown }[]) => new Map(rows.map((r) => [String(r._id), r as Record<string, unknown> & { _id: unknown }]));
const num = (v: unknown) => (typeof v === "number" ? v : 0);

export async function performanceReport(fromKey: string, toKey: string, opts: { userIds?: string[]; includeAdmins?: boolean; now?: Date } = {}) {
  const p = periodBounds(fromKey, toKey);
  const now = opts.now ?? new Date();
  const range = { $gte: p.from, $lt: p.to };

  const userFilter: Record<string, unknown> = {};
  if (opts.userIds?.length) userFilter._id = { $in: opts.userIds.map((i) => new Types.ObjectId(i)) };
  else if (!opts.includeAdmins) userFilter.role = "agent";
  const users = await User.find(userFilter, { name: 1, userId: 1, role: 1, color: 1, active: 1, lastLoginAt: 1, email: 1 }).sort({ name: 1 }).lean();
  // people who have left only show up if they did something in the period
  const uids = users.map((u) => u._id);
  const inU = { $in: uids };

  const [presence, staff, assigned, added, acts, statusTo, worked, converted, fuDue, fuDone, fuMade, invs, pays, waOut, overdue, untouched, openLeads] = await Promise.all([
    Presence.aggregate([{ $match: { user: inU, date: { $gte: p.fromKey, $lte: p.toKey } } }, { $group: { _id: "$user", logins: { $sum: "$logins" }, days: { $sum: 1 }, ms: { $sum: "$activeMs" }, first: { $min: "$firstSeenAt" }, last: { $max: "$lastSeenAt" } } }]),
    Staff.find({ user: inU }, { user: 1 }).lean(),
    Lead.aggregate([{ $match: { assignedTo: inU, createdAt: range } }, { $group: { _id: "$assignedTo", n: { $sum: 1 } } }]),
    Lead.aggregate([{ $match: { createdBy: inU, createdAt: range } }, { $group: { _id: "$createdBy", n: { $sum: 1 } } }]),
    Activity.aggregate([{ $match: { user: inU, createdAt: range, type: { $in: WORK_TYPES } } }, { $group: { _id: { u: "$user", t: "$type" }, n: { $sum: 1 } } }]),
    Activity.aggregate([{ $match: { user: inU, createdAt: range, type: "status_change" } }, { $group: { _id: { u: "$user", to: "$meta.to" }, n: { $sum: 1 } } }]),
    Activity.aggregate([{ $match: { user: inU, createdAt: range, type: { $in: WORK_TYPES }, lead: { $ne: null } } }, { $group: { _id: { u: "$user", l: "$lead" } } }, { $group: { _id: "$_id.u", n: { $sum: 1 } } }]),
    Lead.aggregate([{ $match: { assignedTo: inU, convertedAt: range } }, { $group: { _id: "$assignedTo", n: { $sum: 1 } } }]),
    FollowUp.find({ assignedTo: inU, dueAt: range }, { assignedTo: 1, dueAt: 1, status: 1, completedAt: 1 }).lean(),
    FollowUp.aggregate([{ $match: { status: "completed", completedAt: range, $or: [{ completedBy: inU }, { completedBy: null, assignedTo: inU }] } }, { $group: { _id: { $ifNull: ["$completedBy", "$assignedTo"] }, n: { $sum: 1 } } }]),
    FollowUp.aggregate([{ $match: { createdBy: inU, createdAt: range, autoCreated: { $ne: true } } }, { $group: { _id: "$createdBy", n: { $sum: 1 } } }]),
    Invoice.aggregate([{ $match: { createdBy: inU, state: "issued", createdAt: range } }, { $group: { _id: "$createdBy", n: { $sum: 1 }, total: { $sum: "$total" } } }]),
    Invoice.aggregate([{ $match: { state: "issued", "payments.recordedBy": inU } }, { $unwind: "$payments" }, { $match: { "payments.recordedBy": inU, "payments.date": range } }, { $group: { _id: "$payments.recordedBy", n: { $sum: 1 }, total: { $sum: "$payments.amount" } } }]),
    Message.aggregate([{ $match: { agent: inU, sender: "agent", createdAt: range } }, { $group: { _id: "$agent", n: { $sum: 1 } } }]),
    FollowUp.aggregate([{ $match: { assignedTo: inU, status: "pending", dueAt: { $lt: now } } }, { $group: { _id: "$assignedTo", n: { $sum: 1 } } }]),
    Lead.aggregate([{ $match: { assignedTo: inU, status: "new", lastContactAt: null } }, { $group: { _id: "$assignedTo", n: { $sum: 1 } } }]),
    Lead.aggregate([{ $match: { assignedTo: inU, status: { $in: ["new", "interested", "follow_up"] } } }, { $group: { _id: "$assignedTo", n: { $sum: 1 } } }]),
  ]);

  // office attendance for those linked to a staff profile
  const staffOf = new Map(staff.map((s) => [String(s.user), s._id]));
  const att = staff.length ? await Attendance.find({ staff: { $in: staff.map((s) => s._id) }, date: { $gte: p.fromKey, $lte: p.toKey } }).lean() : [];
  const attByStaff = new Map<string, typeof att>();
  for (const a of att) attByStaff.set(String(a.staff), [...(attByStaff.get(String(a.staff)) ?? []), a]);

  const pres = ids(presence), asg = ids(assigned), add = ids(added), wrk = ids(worked), conv = ids(converted), done = ids(fuDone), made = ids(fuMade), inv = ids(invs), pay = ids(pays), wa = ids(waOut), od = ids(overdue), unt = ids(untouched), open = ids(openLeads);
  const actBy = new Map<string, Record<string, number>>();
  for (const a of acts) {
    const k = String(a._id.u);
    actBy.set(k, { ...(actBy.get(k) ?? {}), [a._id.t]: a.n });
  }
  const statusBy = new Map<string, Record<string, number>>();
  for (const a of statusTo) {
    const k = String(a._id.u);
    statusBy.set(k, { ...(statusBy.get(k) ?? {}), [String(a._id.to ?? "")]: a.n });
  }
  const fuBy = new Map<string, PerfRow["followUps"]>();
  for (const f of fuDue) {
    const k = String(f.assignedTo);
    const v = fuBy.get(k) ?? { due: 0, onTime: 0, late: 0, missed: 0, upcoming: 0, cancelled: 0, completed: 0, scheduled: 0, onTimeRate: null };
    if (f.status === "cancelled") v.cancelled++;
    else {
      v.due++;
      if (f.status === "completed") {
        // on time = done on or before the day it was due (India time)
        if (f.completedAt && dateKey(f.completedAt) <= dateKey(f.dueAt)) v.onTime++;
        else v.late++;
      } else if (+f.dueAt < +now) v.missed++;
      else v.upcoming++;
    }
    fuBy.set(k, v);
  }

  const rows: PerfRow[] = users.map((u) => {
    const k = String(u._id);
    const pr = pres.get(k);
    const a = actBy.get(k) ?? {};
    const st = statusBy.get(k) ?? {};
    const fu = fuBy.get(k) ?? { due: 0, onTime: 0, late: 0, missed: 0, upcoming: 0, cancelled: 0, completed: 0, scheduled: 0, onTimeRate: null };
    fu.completed = num(done.get(k)?.n);
    fu.scheduled = num(made.get(k)?.n);
    const decided = fu.onTime + fu.late + fu.missed; // due and no longer in the future
    fu.onTimeRate = decided ? Math.round((fu.onTime / decided) * 100) : null;
    const sid = staffOf.get(k);
    const recs = sid ? (attByStaff.get(String(sid)) ?? []) : [];
    const single = p.days === 1 ? recs[0] : undefined;
    const presentLike = recs.filter((r) => ["present", "half_day"].includes(String(r.status)) || r.inTime || r.punches?.length);
    return {
      id: k,
      name: u.name,
      userId: u.userId ?? u.email ?? "",
      role: u.role,
      color: u.color,
      active: u.active !== false,
      online: { logins: num(pr?.logins), daysActive: num(pr?.days), activeMinutes: Math.round(num(pr?.ms) / 60000), firstSeen: (pr?.first as Date) ?? null, lastSeen: (pr?.last as Date) ?? null, lastLoginAt: u.lastLoginAt ?? null },
      office: {
        linked: !!sid,
        present: presentLike.length,
        late: recs.filter((r) => r.late).length,
        workedMinutes: recs.reduce((s, r) => s + workedMinutes(r as never, r.date === dateKey(now) ? now : null), 0),
        inTime: (single?.inTime as Date) ?? (single?.punches?.find((x: { kind: string }) => x.kind === "in")?.at as Date) ?? null,
        outTime: (single?.outTime as Date) ?? null,
      },
      leads: {
        assigned: num(asg.get(k)?.n),
        added: num(add.get(k)?.n),
        worked: num(wrk.get(k)?.n),
        calls: num(a.call),
        whatsapp: num(a.whatsapp) + num(wa.get(k)?.n),
        notes: num(a.note),
        toInterested: num(st.interested),
        toNotInterested: num(st.not_interested),
        toFollowUp: num(st.follow_up),
        converted: num(conv.get(k)?.n),
      },
      followUps: fu,
      sales: { invoices: num(inv.get(k)?.n), billed: num(inv.get(k)?.total), payments: num(pay.get(k)?.n), collected: num(pay.get(k)?.total) },
      now: { overdue: num(od.get(k)?.n), untouched: num(unt.get(k)?.n), openLeads: num(open.get(k)?.n) },
      actions: Object.values(a).reduce((s, n) => s + n, 0) + num(wa.get(k)?.n),
    };
  });

  // inactive (left) members are listed only if they did something in the period
  const visible = rows.filter((r) => r.active || r.actions || r.online.logins || r.followUps.due);
  const sum = (f: (r: PerfRow) => number) => visible.reduce((s, r) => s + f(r), 0);
  const tDecided = sum((r) => r.followUps.onTime + r.followUps.late + r.followUps.missed);
  const team = {
    people: visible.length,
    onlineToday: visible.filter((r) => r.online.lastSeen && dateKey(r.online.lastSeen) === dateKey(now)).length,
    assigned: sum((r) => r.leads.assigned),
    worked: sum((r) => r.leads.worked),
    calls: sum((r) => r.leads.calls),
    converted: sum((r) => r.leads.converted),
    due: sum((r) => r.followUps.due),
    onTime: sum((r) => r.followUps.onTime),
    late: sum((r) => r.followUps.late),
    missed: sum((r) => r.followUps.missed),
    completed: sum((r) => r.followUps.completed),
    onTimeRate: tDecided ? Math.round((sum((r) => r.followUps.onTime) / tDecided) * 100) : null,
    collected: sum((r) => r.sales.collected),
    billed: sum((r) => r.sales.billed),
    overdue: sum((r) => r.now.overdue),
    untouched: sum((r) => r.now.untouched),
  };
  return { period: { from: p.fromKey, to: p.toKey, days: p.days }, generatedAt: now, team, rows: visible };
}

/** One person's log for the period: everything they did, and follow-ups they missed. */
export async function performanceLog(userId: string, fromKey: string, toKey: string, now = new Date()) {
  const p = periodBounds(fromKey, toKey);
  const uid = new Types.ObjectId(userId);
  const [activities, missed, presence] = await Promise.all([
    Activity.find({ user: uid, createdAt: { $gte: p.from, $lt: p.to }, type: { $in: WORK_TYPES } })
      .sort({ createdAt: -1 })
      .limit(300)
      .populate("lead", "name phone")
      .populate("customer", "name")
      .lean(),
    FollowUp.find({ assignedTo: uid, status: "pending", dueAt: { $gte: p.from, $lt: p.to < now ? p.to : now } })
      .sort({ dueAt: 1 })
      .limit(100)
      .populate("lead", "name phone")
      .populate("customer", "name")
      .lean(),
    Presence.find({ user: uid, date: { $gte: p.fromKey, $lte: p.toKey } }).sort({ date: -1 }).lean(),
  ]);
  return {
    activities: activities.map((a) => ({ _id: String(a._id), type: a.type, message: a.message, createdAt: a.createdAt, lead: a.lead, customer: a.customer })),
    missed: missed.map((f) => ({ _id: String(f._id), title: f.title, type: f.type, dueAt: f.dueAt, lead: f.lead, customer: f.customer })),
    days: presence.map((d) => ({ date: d.date, logins: d.logins, firstSeenAt: d.firstSeenAt, lastSeenAt: d.lastSeenAt, activeMinutes: Math.round((d.activeMs ?? 0) / 60000) })),
  };
}
