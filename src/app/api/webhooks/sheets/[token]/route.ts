import { NextResponse } from "next/server";
import crypto from "crypto";
import { dbConnect } from "@/lib/db";
import { LeadSheet } from "@/lib/models";
import { syncSheet } from "@/lib/services/sheet-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Google Apps Script pushes the sheet's values here (private sheets need no public link).
 * Body: { values: string[][] } — the first row is the header row. The token in the URL is the sheet's secret.
 */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    if (!token || token.length < 20) return NextResponse.json({ error: "Invalid link" }, { status: 401 });
    const text = await req.text();
    if (text.length > 5 * 1024 * 1024) return NextResponse.json({ error: "Too much data (over 5 MB)" }, { status: 413 });
    const data = JSON.parse(text || "{}") as { values?: unknown };
    await dbConnect();
    const sheet = await LeadSheet.findOne({ pushToken: token }).select("_id pushToken active").lean();
    if (!sheet || !crypto.timingSafeEqual(Buffer.from(sheet.pushToken), Buffer.from(token))) return NextResponse.json({ error: "Invalid link" }, { status: 401 });
    if (!sheet.active) return NextResponse.json({ ok: true, paused: true });
    if (!Array.isArray(data.values) || !data.values.length) return NextResponse.json({ error: "Send { values: [[header…], [row…]] }" }, { status: 400 });
    const values = (data.values as unknown[]).filter(Array.isArray).map((r) => (r as unknown[]).map((c) => (c === null || c === undefined ? "" : String(c))));
    const r = await syncSheet(sheet._id, { pushed: { headers: values[0].map((h) => h.trim()), rows: values.slice(1) } });
    if ("busy" in r) return NextResponse.json({ ok: true, busy: true });
    return NextResponse.json(r.ok ? { ok: true, ...r.result } : { ok: false, error: r.error }, { status: r.ok ? 200 : 400 });
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
}
