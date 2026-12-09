// Pulls new rows from connected Google Sheets (or takes rows pushed by Apps Script) and turns them into leads.
import crypto from "crypto";
import { Types } from "mongoose";
import { Lead, LeadSheet, SheetRow } from "../models";
import { captureLead } from "./leads";
import { googleCsvUrl, guessMapping, parseCsv, rowKey, rowToLead, type Mapping } from "../sheets";
import { LEAD_SOURCE_VALUES, type LeadSource } from "../constants";

export const MAX_ROWS_PER_RUN = 300;
const FETCH_TIMEOUT = 15000;
const MAX_BYTES = 5 * 1024 * 1024;

export function newPushToken() {
  return crypto.randomBytes(24).toString("base64url");
}

/** Only Google Sheets links may be fetched (plus hosts allowed for local testing). */
export function sheetFetchUrl(url: string) {
  const g = googleCsvUrl(url);
  if (g) return g.csvUrl;
  const testHosts = (process.env.SHEET_SYNC_TEST_HOSTS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  try {
    const u = new URL(url);
    if (testHosts.includes(u.host)) return u.toString();
  } catch {
    /* fallthrough */
  }
  return null;
}

export class SheetError extends Error {}

/** Downloads a sheet as CSV and returns its header row and data rows. */
export async function fetchSheet(csvUrl: string) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT);
  let res: Response;
  try {
    res = await fetch(csvUrl, { signal: ctrl.signal, redirect: "follow", cache: "no-store", headers: { "user-agent": "AalatCRM-SheetSync/1.0" } });
  } catch (e) {
    throw new SheetError((e as Error).name === "AbortError" ? "Google Sheets took too long to answer. It will be tried again." : "Couldn't reach Google Sheets. It will be tried again.");
  } finally {
    clearTimeout(t);
  }
  const type = res.headers.get("content-type") ?? "";
  if (res.status === 401 || res.status === 403 || res.status === 404 || type.includes("text/html")) {
    throw new SheetError("The sheet isn't readable by link. In Google Sheets click Share → General access → “Anyone with the link” (Viewer), or use the private Apps Script option.");
  }
  if (!res.ok) throw new SheetError(`Google Sheets answered with an error (${res.status}). It will be tried again.`);
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new SheetError("The sheet is too large (over 5 MB). Move old rows to another tab.");
  const rows = parseCsv(text);
  if (!rows.length) return { headers: [] as string[], rows: [] as string[][] };
  return { headers: rows[0].map((h) => h.trim()), rows: rows.slice(1) };
}

const sourceFrom = (v: string, fallback: LeadSource): LeadSource => {
  const s = v.toLowerCase();
  if (!s) return fallback;
  if ((LEAD_SOURCE_VALUES as readonly string[]).includes(s)) return s as LeadSource;
  if (/facebook|instagram|meta|\bfb\b|\big\b/.test(s)) return "meta_ads";
  if (/google|adwords/.test(s)) return "google_ads";
  if (/whats\s*app/.test(s)) return "whatsapp";
  if (/web|site|form/.test(s)) return "website";
  if (/refer|friend/.test(s)) return "referral";
  if (/walk/.test(s)) return "walk_in";
  if (/call|phone/.test(s)) return "phone_call";
  return fallback;
};

export type ImportResult = { rows: number; created: number; updated: number; skipped: number; noContact: number; pending: number; errors: { row: number; error: string }[] };

/**
 * Turns rows into leads. With a sheet, rows already taken in (by phone / email) are skipped;
 * `markOnly` records the current rows as seen without creating leads (start with new rows only).
 * Without a sheet (one-off file import), rows whose phone / email is already a lead are skipped.
 */
export async function importRows(opts: { headers: string[]; rows: string[][]; mapping: Mapping; defaultSource: LeadSource; sheet?: { _id: Types.ObjectId; name: string } | null; markOnly?: boolean; actor?: Types.ObjectId; limit?: number; campaign?: string }): Promise<ImportResult> {
  const r: ImportResult = { rows: opts.rows.length, created: 0, updated: 0, skipped: 0, noContact: 0, pending: 0, errors: [] };
  const limit = opts.limit ?? MAX_ROWS_PER_RUN;
  const seenNow = new Set<string>();
  let seenBefore = new Set<string>();
  if (opts.sheet) seenBefore = new Set((await SheetRow.find({ sheet: opts.sheet._id }, { key: 1 }).lean()).map((x) => x.key));
  let worked = 0;
  for (let i = 0; i < opts.rows.length; i++) {
    const lead = rowToLead(opts.headers, opts.rows[i], opts.mapping);
    const key = rowKey(lead);
    if (!key) {
      if (Object.values(lead).some((v) => v)) r.noContact++;
      continue;
    }
    if (seenNow.has(key) || seenBefore.has(key)) {
      r.skipped++;
      continue;
    }
    seenNow.add(key);
    if (opts.markOnly) {
      if (opts.sheet) await SheetRow.updateOne({ sheet: opts.sheet._id, key }, { $setOnInsert: { sheet: opts.sheet._id, key } }, { upsert: true });
      r.skipped++;
      continue;
    }
    if (worked >= limit) {
      r.pending++;
      continue;
    }
    if (!opts.sheet) {
      const dup = await Lead.exists(lead.phone ? { phone: lead.phone } : { email: lead.email });
      if (dup) {
        r.skipped++;
        continue;
      }
    }
    worked++;
    try {
      const { lead: doc, created } = await captureLead(
        {
          name: lead.name || (opts.sheet ? "Sheet lead" : "Imported lead"),
          phone: lead.phone,
          email: lead.email,
          city: lead.city,
          destination: lead.destination,
          travelDate: lead.travelDate,
          adults: lead.adults,
          children: lead.children,
          budget: lead.budget,
          requirements: lead.notes,
          source: sourceFrom(lead.source, opts.defaultSource),
          campaign: opts.campaign ?? (opts.sheet ? `Google Sheet: ${opts.sheet.name}` : "Excel import"),
        },
        opts.actor,
      );
      if (created) r.created++;
      else r.updated++;
      if (opts.sheet) await SheetRow.updateOne({ sheet: opts.sheet._id, key }, { $setOnInsert: { sheet: opts.sheet._id, key, lead: doc._id } }, { upsert: true });
    } catch (e) {
      r.errors.push({ row: i + 2, error: (e as Error).message });
    }
  }
  return r;
}

/** Syncs one sheet. A lock stops two syncs of the same sheet running at once. */
export async function syncSheet(id: Types.ObjectId | string, opts: { force?: boolean; pushed?: { headers: string[]; rows: string[][] } } = {}) {
  const now = new Date();
  const sheet = await LeadSheet.findOneAndUpdate(
    { _id: id, $or: [{ syncLockUntil: { $exists: false } }, { syncLockUntil: null }, { syncLockUntil: { $lt: now } }] },
    { syncLockUntil: new Date(now.getTime() + 2 * 60000) },
    { returnDocument: "after" },
  );
  if (!sheet) return { busy: true as const };
  try {
    const data = opts.pushed ?? (await fetchSheet(sheet.csvUrl));
    let mapping = (sheet.mapping ?? {}) as Mapping;
    // columns renamed or mapping never set: guess again from the header row
    if (!mapping.phone && !mapping.email) mapping = guessMapping(data.headers);
    else if (Object.values(mapping).some((h) => h && !data.headers.includes(h))) mapping = { ...guessMapping(data.headers), ...Object.fromEntries(Object.entries(mapping).filter(([, h]) => h && data.headers.includes(h))) };
    if (!mapping.phone && !mapping.email) throw new SheetError("No phone or email column found in the sheet's first row. Add a header like “Phone” or set the columns in the sheet settings.");
    const first = !sheet.firstSyncDone;
    const result = await importRows({ headers: data.headers, rows: data.rows, mapping, defaultSource: sheet.defaultSource as LeadSource, sheet, markOnly: first && sheet.startWith === "new" });
    sheet.set({
      mapping,
      lastSyncAt: new Date(),
      lastStatus: "ok",
      firstSyncDone: true,
      lastError: result.errors.length ? `${result.errors.length} row(s) failed, e.g. row ${result.errors[0].row}: ${result.errors[0].error}` : "",
      lastResult: { rows: result.rows, created: result.created, updated: result.updated, skipped: result.skipped, noContact: result.noContact, pending: result.pending },
      "totals.created": (sheet.totals?.created ?? 0) + result.created,
      "totals.updated": (sheet.totals?.updated ?? 0) + result.updated,
      syncLockUntil: null,
    });
    await sheet.save();
    return { ok: true as const, result };
  } catch (e) {
    sheet.set({ lastSyncAt: new Date(), lastStatus: "error", lastError: e instanceof SheetError ? e.message : "Sync failed. It will be tried again.", syncLockUntil: null });
    await sheet.save();
    if (!(e instanceof SheetError)) console.error("sheet sync", e);
    return { ok: false as const, error: sheet.lastError };
  }
}

/** Syncs every active link-mode sheet whose interval has passed (or that was never synced). */
export async function syncDueSheets(maxSheets = 3) {
  const sheets = await LeadSheet.find({ active: true, mode: "link" }).select("intervalMinutes lastSyncAt").lean();
  // the sheet that has waited longest goes first, so with many sheets every one gets its turn
  const due = sheets
    .filter((s) => !s.lastSyncAt || Date.now() - new Date(s.lastSyncAt).getTime() >= (s.intervalMinutes ?? 15) * 60000)
    .sort((a, b) => (a.lastSyncAt ? +new Date(a.lastSyncAt) : 0) - (b.lastSyncAt ? +new Date(b.lastSyncAt) : 0))
    .slice(0, maxSheets);
  // one after another: two sheets with the same phone number must not be read at the same moment (no duplicate leads)
  const out = [];
  for (const s of due) out.push(await syncSheet(s._id));
  return { checked: sheets.length, synced: due.length, results: out };
}
