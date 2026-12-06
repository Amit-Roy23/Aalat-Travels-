import { z } from "zod";
import { body, HttpError, oid, requireUser, route } from "@/lib/api";
import { Staff } from "@/lib/models";
import { getSettings } from "@/lib/services/settings";
import { clockPunch } from "@/lib/services/staff";

/** Admin clocks a staff member in / out at the current time (e.g. drivers or cooks without a login). */
export const POST = route(async (req) => {
  const user = await requireUser("admin");
  const d = await body(req, z.object({ staff: z.string(), action: z.enum(["in", "out"]), note: z.string().trim().max(120).default("") }));
  const st = await Staff.findById(oid(d.staff), { _id: 1, active: 1 }).lean();
  if (!st || !st.active) throw new HttpError(404, "Staff member not found.");
  const s = await getSettings();
  const record = await clockPunch(st._id, d.action, { by: user._id, source: "admin", note: d.note, officeStart: s.payroll?.officeStart ?? "10:00", graceMinutes: s.payroll?.graceMinutes ?? 15 });
  return { record };
});
