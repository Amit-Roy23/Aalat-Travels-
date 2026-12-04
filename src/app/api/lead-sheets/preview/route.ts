import { z } from "zod";
import { body, HttpError, requireUser, route } from "@/lib/api";
import { fetchSheet, sheetFetchUrl, SheetError } from "@/lib/services/sheet-sync";
import { guessMapping, rowKey, rowToLead } from "@/lib/sheets";

/** Reads a sheet link and shows its columns, a guessed column mapping and the first rows. */
export const POST = route(async (req) => {
  await requireUser("admin");
  const { url } = await body(req, z.object({ url: z.string().trim().max(500) }));
  const csv = sheetFetchUrl(url);
  if (!csv) throw new HttpError(400, "Paste the link of a Google Sheet (it starts with https://docs.google.com/spreadsheets/…).");
  try {
    const { headers, rows } = await fetchSheet(csv);
    if (!headers.length) throw new HttpError(400, "The sheet is empty.");
    const mapping = guessMapping(headers);
    const withContact = rows.filter((r) => rowKey(rowToLead(headers, r, mapping))).length;
    return { headers, sample: rows.slice(0, 5), total: rows.length, withContact, mapping };
  } catch (e) {
    if (e instanceof SheetError) throw new HttpError(400, e.message);
    throw e;
  }
});
