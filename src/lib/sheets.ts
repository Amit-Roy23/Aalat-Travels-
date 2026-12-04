// Spreadsheet → lead helpers (client-safe): CSV parsing, Google Sheet links, column guessing, row mapping.
import { normalizePhone } from "./format";

export const LEAD_FIELDS = [
  { key: "name", label: "Name" },
  { key: "phone", label: "Phone / WhatsApp" },
  { key: "email", label: "Email" },
  { key: "city", label: "City" },
  { key: "destination", label: "Destination / package" },
  { key: "travelDate", label: "Travel date" },
  { key: "adults", label: "Adults / pax" },
  { key: "children", label: "Children" },
  { key: "budget", label: "Budget" },
  { key: "notes", label: "Notes / requirement" },
  { key: "source", label: "Lead source" },
] as const;
export type LeadField = (typeof LEAD_FIELDS)[number]["key"];
export type Mapping = Partial<Record<LeadField, string>>; // field → column header

const SYNONYMS: Record<LeadField, RegExp> = {
  name: /^(full\s*)?name$|customer|client|guest|traveller name|person|^নাম|नाम/i,
  phone: /phone|mobile|mob\.?|contact|whats\s*app|number|cell|ফোন|मोबाइल/i,
  email: /e-?mail|mail id/i,
  city: /city|location|address|place$|from where|শহর/i,
  destination: /destination|package|tour|trip|place to visit|where to|interested in|query for/i,
  travelDate: /travel date|date of travel|journey|travel month|departure|travel on|when/i,
  adults: /adult|pax|no\.? of person|persons|people|members|travellers|head\s*count|total person/i,
  children: /child|kid/i,
  budget: /budget|price range/i,
  notes: /note|remark|message|requirement|comment|query|details|description/i,
  source: /source|platform|lead from|medium|channel/i,
};

/** Guesses which column holds which lead field from the header names. */
export function guessMapping(headers: string[]): Mapping {
  const m: Mapping = {};
  const used = new Set<string>();
  // more specific fields first so e.g. "Contact name" goes to name, "Contact number" to phone
  const order: LeadField[] = ["email", "phone", "children", "adults", "travelDate", "budget", "source", "destination", "city", "name", "notes"];
  for (const f of order) {
    const h = headers.find((x) => x.trim() && !used.has(x) && SYNONYMS[f].test(x.trim()) && !(f === "name" && /number|phone|mobile/i.test(x)) && !(f === "phone" && /name/i.test(x) && !/number|no\.?$/i.test(x)));
    if (h) {
      m[f] = h;
      used.add(h);
    }
  }
  if (!m.name) {
    const first = headers.find((x) => /first\s*name/i.test(x));
    if (first) m.name = first;
  }
  return m;
}

/** RFC 4180 CSV parser (quoted fields, commas and new lines inside quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") (row.push(cell), (cell = ""));
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) (row.push(cell), rows.push(row));
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/** Turns any Google Sheets link into its CSV export link. Returns null for non-Google links. */
export function googleCsvUrl(raw: string): { csvUrl: string; sheetId: string } | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.hostname !== "docs.google.com") return null;
  const pub = u.pathname.match(/^\/spreadsheets\/d\/e\/([\w-]+)\//);
  if (pub) {
    const gid = u.searchParams.get("gid");
    return { csvUrl: `https://docs.google.com/spreadsheets/d/e/${pub[1]}/pub?output=csv${gid ? `&gid=${gid}` : ""}`, sheetId: pub[1] };
  }
  const m = u.pathname.match(/^\/spreadsheets\/d\/([\w-]{20,})/);
  if (!m) return null;
  const gid = u.searchParams.get("gid") || u.hash.match(/gid=(\d+)/)?.[1] || "0";
  return { csvUrl: `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv&gid=${gid}`, sheetId: m[1] };
}

const num = (s: string) => {
  const t = s.toLowerCase().replace(/,/g, "");
  const n = parseFloat(t.replace(/[^\d.]/g, ""));
  if (!isFinite(n)) return undefined;
  if (/lakh|lac|\bl\b/.test(t)) return Math.round(n * 100000);
  if (/\d\s*k\b/.test(t)) return Math.round(n * 1000);
  return n;
};

export type RowLead = { name: string; phone: string; email: string; city: string; destination: string; travelDate: string; adults?: number; children?: number; budget?: number; notes: string; source: string };

/** Reads one sheet row into lead fields using the mapping. Columns that aren't mapped go into the notes. */
export function rowToLead(headers: string[], row: string[], mapping: Mapping): RowLead {
  const col = (f: LeadField) => {
    const h = mapping[f];
    if (!h) return "";
    const i = headers.indexOf(h);
    return i >= 0 ? String(row[i] ?? "").trim() : "";
  };
  let name = col("name");
  if (mapping.name && /first\s*name/i.test(mapping.name)) {
    const li = headers.findIndex((x) => /last\s*name|surname/i.test(x));
    if (li >= 0 && row[li]) name = `${name} ${String(row[li]).trim()}`.trim();
  }
  const phoneRaw = col("phone").split(/[,/;]| or /i)[0] ?? "";
  const phoneDigits = phoneRaw.replace(/\.0+$/, "").replace(/^'/, "");
  const phone = normalizePhone(/e\+?\d+$/i.test(phoneDigits) ? String(Math.round(Number(phoneDigits))) : phoneDigits);
  const mapped = new Set(Object.values(mapping));
  const extras = headers
    .map((h, i) => [h, String(row[i] ?? "").trim()] as const)
    .filter(([h, v]) => v && h && !mapped.has(h) && !/^(timestamp|sl\.?\s*no|s\.?\s*no|#|id)$/i.test(h.trim()))
    .map(([h, v]) => `${h}: ${v}`);
  const notes = [col("notes"), ...extras].filter(Boolean).join("\n");
  return {
    name,
    phone: phone.length >= 10 ? phone : "",
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(col("email")) ? col("email").toLowerCase() : "",
    city: col("city"),
    destination: col("destination"),
    travelDate: col("travelDate"),
    adults: num(col("adults")),
    children: num(col("children")),
    budget: num(col("budget")),
    notes: notes.slice(0, 2000),
    source: col("source"),
  };
}

/** The identity of a sheet row: its phone number, else its email. Rows without either are skipped. */
export function rowKey(l: RowLead) {
  return l.phone ? `p:${l.phone}` : l.email ? `e:${l.email}` : "";
}
