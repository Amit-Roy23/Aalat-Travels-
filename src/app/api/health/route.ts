import { NextResponse } from "next/server";
import { dbConnect } from "@/lib/db";
import { User } from "@/lib/models";

export const dynamic = "force-dynamic";

/** Deployment check: open /api/health after deploying to confirm env vars and the database connection. */
export async function GET() {
  const env = {
    MONGODB_URI: Boolean(process.env.MONGODB_URI),
    JWT_SECRET: Boolean(process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16),
    ANTHROPIC_API_KEY: Boolean(process.env.ANTHROPIC_API_KEY),
    WHATSAPP: Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID),
  };
  try {
    await dbConnect();
    // "waiting": the database has no accounts yet, so opening the site shows "Set up your workspace"
    const setup = (await User.estimatedDocumentCount()) > 0 ? "done" : "waiting";
    return NextResponse.json({ ok: env.JWT_SECRET, db: "connected", setup, env });
  } catch (e) {
    console.error("health: database", e);
    const msg = e instanceof Error ? e.message : "";
    // say what kind of problem it is, without exposing hosts or credentials
    const hint = !env.MONGODB_URI ? "MONGODB_URI is not set" : /auth/i.test(msg) ? "database login failed — check the user and password in MONGODB_URI" : /ENOTFOUND|querySrv/i.test(msg) ? "database address not found — check MONGODB_URI" : /timed out|Server selection/i.test(msg) ? "database not reachable — allow 0.0.0.0/0 in Atlas Network Access" : "database connection failed";
    return NextResponse.json({ ok: false, db: hint, env }, { status: 500 });
  }
}
