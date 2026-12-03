import { HttpError, requireUser, route, searchParams } from "@/lib/api";
import { salesReport, type Period } from "@/lib/services/sales";

export const GET = route(async (req) => {
  await requireUser("admin");
  const sp = searchParams(req);
  const period = (sp.get("period") ?? "week") as Period;
  if (period !== "week" && period !== "month") throw new HttpError(400, "Period must be week or month.");
  return salesReport(period, sp.get("key"));
});
