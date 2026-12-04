import { z } from "zod";
import { body, HttpError, oid, requireUser, route } from "@/lib/api";
import { LeadSheet, SheetRow } from "@/lib/models";
import { sheetFetchUrl } from "@/lib/services/sheet-sync";
import { LEAD_SOURCE_VALUES } from "@/lib/constants";

type P = { id: string };
const Patch = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  url: z.string().trim().max(500).optional(),
  mapping: z.record(z.string(), z.string().max(200)).optional(),
  defaultSource: z.enum(LEAD_SOURCE_VALUES).optional(),
  intervalMinutes: z.coerce.number().int().min(5).max(1440).optional(),
  active: z.boolean().optional(),
});

export const PATCH = route<P>(async (req, { params }) => {
  await requireUser("admin");
  const s = await LeadSheet.findById(oid((await params).id));
  if (!s) throw new HttpError(404, "Sheet not found.");
  const d = await body(req, Patch);
  if (d.url !== undefined && s.mode === "link") {
    const u = sheetFetchUrl(d.url);
    if (!u) throw new HttpError(400, "Paste the link of a Google Sheet.");
    s.set({ url: d.url, csvUrl: u });
  }
  for (const k of ["name", "mapping", "defaultSource", "intervalMinutes", "active"] as const) if (d[k] !== undefined) s.set(k, d[k]);
  await s.save();
  return { sheet: s };
});

export const DELETE = route<P>(async (_req, { params }) => {
  await requireUser("admin");
  const id = oid((await params).id);
  const r = await LeadSheet.deleteOne({ _id: id });
  if (!r.deletedCount) throw new HttpError(404, "Sheet not found.");
  await SheetRow.deleteMany({ sheet: id });
  return { ok: true };
});
