import { NextResponse } from "next/server";
import { dbConnect } from "@/lib/db";
import { syncDueSheets } from "@/lib/services/sheet-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Called by Vercel Cron (see vercel.json). Set CRON_SECRET in Vercel to lock it down. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await dbConnect();
  return NextResponse.json(await syncDueSheets(10));
}
