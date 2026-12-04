import { z } from "zod";
import { body, HttpError, requireUser, route } from "@/lib/api";
import { importRows } from "@/lib/services/sheet-sync";
import { LEAD_SOURCE_VALUES } from "@/lib/constants";

export const maxDuration = 60;

/** One-off import of rows read from a CSV / Excel file in the browser. Leads already in the CRM (same phone / email) are skipped. */
export const POST = route(async (req) => {
  const me = await requireUser("admin");
  const d = await body(
    req,
    z.object({
      headers: z.array(z.string().max(200)).min(1).max(100),
      rows: z.array(z.array(z.string().max(5000)).max(100)).max(2000, "Up to 2,000 rows at a time — split the file."),
      mapping: z.record(z.string(), z.string().max(200)),
      defaultSource: z.enum(LEAD_SOURCE_VALUES).default("sheet"),
    }),
  );
  if (!d.mapping.phone && !d.mapping.email) throw new HttpError(400, "Choose which column has the phone number (or email).");
  const r = await importRows({ headers: d.headers, rows: d.rows, mapping: d.mapping, defaultSource: d.defaultSource, actor: me._id, limit: 2000 });
  return r;
});
