import { HttpError, requireUser, route, searchParams } from "@/lib/api";
import { Attendance, Staff } from "@/lib/models";
import { dateKey, monthDays } from "@/lib/services/staff";
import { firstIn, isClockedIn, lastOut, outings, punchesOf, workedMinutes } from "@/lib/attendance";

/** Day-by-day clock stamps for a month: first in, last out, outings and worked time per person. */
export const GET = route(async (req) => {
  await requireUser("admin");
  const month = searchParams(req).get("month") ?? "";
  if (!/^\d{4}-\d{2}$/.test(month)) throw new HttpError(400, "Invalid month.");
  const days = monthDays(month);
  const [staff, recs] = await Promise.all([Staff.find({}, { name: 1, designation: 1 }).lean(), Attendance.find({ date: { $gte: days[0], $lte: days.at(-1)! } }).populate("punches.by", "name").sort({ date: 1 }).lean()]);
  const today = dateKey();
  const names = new Map(staff.map((s) => [String(s._id), s.name]));
  const rows = recs
    .filter((r) => names.has(String(r.staff)))
    .map((r) => ({
      staffId: String(r.staff),
      staff: names.get(String(r.staff))!,
      date: r.date,
      status: r.status,
      leaveType: r.leaveType,
      firstIn: firstIn(r as never),
      lastOut: lastOut(r as never),
      outings: outings(r as never),
      // a past day still "clocked in" means the person forgot to clock out: that open span isn't counted
      workedMinutes: r.date < today ? workedMinutes(r as never, null) : workedMinutes(r as never),
      missingOut: r.date < today && isClockedIn(r as never),
      late: !!r.late,
      manual: !!r.manual,
      stamps: punchesOf(r as never).map((p) => ({ kind: p.kind, at: p.at, note: p.note ?? "", by: p.by && typeof p.by === "object" ? (p.by as { name: string }).name : "" })),
    }))
    .sort((a, b) => a.staff.localeCompare(b.staff) || a.date.localeCompare(b.date));
  return { month, rows };
});
