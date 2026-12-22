import { HttpError, oid, requireUser, route, searchParams } from "@/lib/api";
import { User } from "@/lib/models";
import { performanceLog } from "@/lib/services/performance";
import { dateKey } from "@/lib/services/staff";

// One person's work log for a period (admins: anyone; team members: themselves only).
export const GET = route<{ id: string }>(async (req, { params }) => {
  const user = await requireUser();
  const { id } = await params;
  if (user.role !== "admin" && id !== user.id) throw new HttpError(403, "You can only see your own work log.");
  if (!(await User.exists({ _id: oid(id) }))) throw new HttpError(404, "Team member not found.");
  const sp = searchParams(req);
  const from = sp.get("from") || dateKey();
  const to = sp.get("to") || from;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new HttpError(400, "Dates must be YYYY-MM-DD.");
  return performanceLog(id, from, to);
});
