import { z } from "zod";
import { body, HttpError, requireUser, route } from "@/lib/api";
import { LeadSheet } from "@/lib/models";
import { newPushToken, sheetFetchUrl, syncSheet } from "@/lib/services/sheet-sync";
import { LEAD_SOURCE_VALUES } from "@/lib/constants";

const MappingInput = z.record(z.string(), z.string().max(200)).default({});
const Input = z.object({
  name: z.string().trim().min(2, "Give the sheet a name").max(80),
  mode: z.enum(["link", "script"]).default("link"),
  url: z.string().trim().max(500).default(""),
  mapping: MappingInput,
  defaultSource: z.enum(LEAD_SOURCE_VALUES).default("sheet"),
  intervalMinutes: z.coerce.number().int().min(5).max(1440).default(15),
  startWith: z.enum(["all", "new"]).default("new"),
});

export const GET = route(async () => {
  await requireUser("admin");
  const items = await LeadSheet.find().sort({ createdAt: 1 }).lean();
  return { items };
});

export const POST = route(async (req) => {
  const me = await requireUser("admin");
  const d = await body(req, Input);
  let csvUrl = "";
  if (d.mode === "link") {
    const u = sheetFetchUrl(d.url);
    if (!u) throw new HttpError(400, "Paste the link of a Google Sheet (it starts with https://docs.google.com/spreadsheets/…).");
    csvUrl = u;
  }
  const sheet = await LeadSheet.create({ ...d, csvUrl, pushToken: newPushToken(), createdBy: me._id });
  const sync = d.mode === "link" ? await syncSheet(sheet._id) : null;
  return { sheet: await LeadSheet.findById(sheet._id).lean(), sync };
});
