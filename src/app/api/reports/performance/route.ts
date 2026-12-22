import { HttpError, requireUser, route, searchParams } from "@/lib/api";
import { performanceReport } from "@/lib/services/performance";
import { dateKey } from "@/lib/services/staff";

// Team performance for a period. Admins see everyone; a team member sees only their own row.
export const GET = route(async (req) => {
  const user = await requireUser();
  const sp = searchParams(req);
  const today = dateKey();
  const from = sp.get("from") || today;
  const to = sp.get("to") || from;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new HttpError(400, "Dates must be YYYY-MM-DD.");
  const span = (+new Date(`${to}T00:00:00Z`) - +new Date(`${from}T00:00:00Z`)) / 86400000;
  if (Math.abs(span) > 366) throw new HttpError(400, "Pick a period of one year or less.");
  if (user.role !== "admin") return performanceReport(from, to, { userIds: [user.id] });
  return performanceReport(from, to, { includeAdmins: sp.get("admins") === "1" });
});
