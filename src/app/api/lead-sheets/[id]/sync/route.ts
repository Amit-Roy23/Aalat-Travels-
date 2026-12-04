import { HttpError, oid, requireUser, route } from "@/lib/api";
import { LeadSheet } from "@/lib/models";
import { syncSheet } from "@/lib/services/sheet-sync";

export const maxDuration = 60;

export const POST = route<{ id: string }>(async (_req, { params }) => {
  await requireUser("admin");
  const s = await LeadSheet.findById(oid((await params).id)).lean();
  if (!s) throw new HttpError(404, "Sheet not found.");
  if (s.mode !== "link") throw new HttpError(400, "This sheet sends its rows itself (Apps Script). Run “Send to CRM” from the sheet's menu.");
  const r = await syncSheet(s._id);
  if ("busy" in r) throw new HttpError(409, "A sync of this sheet is already running. Try again in a minute.");
  return { ...r, sheet: await LeadSheet.findById(s._id).lean() };
});
