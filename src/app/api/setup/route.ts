import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { User } from "@/lib/models";
import { getSettings } from "@/lib/services/settings";
import { seedDemo } from "@/lib/seed";
import { SESSION_COOKIE, SESSION_TTL_SECONDS, signSession } from "@/lib/session";
import { normalizeUserId, secretProblem, userIdProblem } from "@/lib/credentials";
import { clientIp, lockedFor, recordFailure } from "@/lib/services/throttle";

export const maxDuration = 60;

/** The live system needs SETUP_KEY (set in Vercel) to create the first admin; local development doesn't. */
const keyRequired = () => process.env.NODE_ENV === "production" || !!process.env.SETUP_KEY;

export const GET = route(async () => ({
  needsSetup: (await User.estimatedDocumentCount()) === 0,
  keyRequired: keyRequired(),
  keyConfigured: !!process.env.SETUP_KEY,
}));

const Schema = z.object({
  setupKey: z.string().max(200).default(""),
  companyName: z.string().trim().min(2).max(80),
  name: z.string().trim().min(2).max(80),
  userId: z.string().max(40),
  email: z.union([z.literal(""), z.string().trim().toLowerCase().email("Enter a valid email or leave it empty")]).default(""),
  password: z.string().max(200),
  demo: z.boolean().default(false),
});

function sameKey(a: string, b: string) {
  const x = crypto.createHash("sha256").update(a).digest();
  const y = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(x, y);
}

export const POST = route(async (req) => {
  if ((await User.estimatedDocumentCount()) > 0) throw new HttpError(409, "Setup is already complete. Please sign in.");
  const data = await body(req, Schema);
  if (keyRequired()) {
    const ipKey = `setup:${clientIp(req)}`;
    const wait = await lockedFor([ipKey]);
    if (wait) throw new HttpError(429, `Too many wrong setup keys. Try again in ${wait} minute${wait === 1 ? "" : "s"}.`);
    if (!process.env.SETUP_KEY) throw new HttpError(503, "Setup is locked: SETUP_KEY is not set on the server. Ask your developer to add it in Vercel and redeploy.");
    if (!sameKey(data.setupKey.trim(), process.env.SETUP_KEY.trim())) {
      await recordFailure(ipKey, 10);
      throw new HttpError(403, "Wrong setup key.");
    }
  }
  const idErr = userIdProblem(data.userId);
  if (idErr) throw new HttpError(400, idErr);
  const pwErr = secretProblem(data.password, "admin");
  if (pwErr) throw new HttpError(400, pwErr);
  const user = await User.create({ name: data.name, userId: normalizeUserId(data.userId), email: data.email || undefined, passwordHash: await bcrypt.hash(data.password, 10), role: "admin", color: "#0E9F8E" });
  // two people submitting at the same moment: keep only the first admin
  const first = await User.findOne({}, { _id: 1 }).sort({ _id: 1 }).lean();
  if (first && String(first._id) !== String(user._id)) {
    await user.deleteOne();
    throw new HttpError(409, "Setup is already complete. Please sign in.");
  }
  const s = await getSettings();
  s.set("company.name", data.companyName);
  await s.save();
  let warning: string | undefined;
  if (data.demo) {
    try {
      await seedDemo(String(user._id));
    } catch (e) {
      console.error("Demo seed failed", e);
      warning = "Your account is ready, but demo data could not be loaded. You can load it later from Settings → Demo data.";
    }
  }
  const token = await signSession({ sub: String(user._id), role: "admin", name: user.name, email: user.email ?? "" });
  const res = NextResponse.json({ ok: true, warning });
  res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: SESSION_TTL_SECONDS });
  return res;
});
