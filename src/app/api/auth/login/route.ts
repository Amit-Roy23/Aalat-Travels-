import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { LoginThrottle, User } from "@/lib/models";
import { SESSION_COOKIE, SESSION_TTL_SECONDS, signSession } from "@/lib/session";
import { DEMO_EMAIL_DOMAIN } from "@/lib/seed";

const Schema = z.object({ email: z.string().trim().toLowerCase().min(3).max(200), password: z.string().min(1).max(200) });

// Wrong-password protection: 5 misses on an account, or 20 from one network address, lock sign-in for 15 minutes.
const WINDOW_MIN = 15;
const LIMITS = { email: 5, ip: 20 };

function clientIp(req: Request) {
  return (req.headers.get("x-forwarded-for")?.split(",")[0] || req.headers.get("x-real-ip") || "unknown").trim();
}
async function lockedFor(keys: string[]) {
  const now = new Date();
  const rows = await LoginThrottle.find({ key: { $in: keys }, lockedUntil: { $gt: now } }).lean();
  if (!rows.length) return 0;
  return Math.ceil((Math.max(...rows.map((r) => +new Date(r.lockedUntil!))) - +now) / 60000);
}
async function recordFailure(key: string, limit: number) {
  const exp = new Date(Date.now() + WINDOW_MIN * 60000);
  const r = await LoginThrottle.findOneAndUpdate({ key }, { $inc: { fails: 1 }, $setOnInsert: { expiresAt: exp } }, { upsert: true, returnDocument: "after" });
  if (r && r.fails >= limit) await LoginThrottle.updateOne({ key }, { lockedUntil: exp, fails: 0, expiresAt: exp });
}

export const POST = route(async (req) => {
  const { email, password } = await body(req, Schema);
  const keys = [`email:${email}`, `ip:${clientIp(req)}`];
  const wait = await lockedFor(keys);
  if (wait) throw new HttpError(429, `Too many wrong passwords. Try again in ${wait} minute${wait === 1 ? "" : "s"}, or ask an admin to reset your password.`);
  const user = await User.findOne({ email }).select("+passwordHash");
  const ok = !!user && (await bcrypt.compare(password, user.passwordHash));
  // demo team members can only sign in where demo logins are switched on
  const demoBlocked = ok && email.endsWith(`@${DEMO_EMAIL_DOMAIN}`) && !process.env.DEMO_PASSWORD;
  if (!ok || demoBlocked) {
    await Promise.all([recordFailure(keys[0], LIMITS.email), recordFailure(keys[1], LIMITS.ip)]);
    throw new HttpError(401, "Incorrect email or password.");
  }
  if (!user.active) throw new HttpError(403, "Your account has been deactivated. Contact your admin.");
  await LoginThrottle.deleteMany({ key: keys[0] });
  user.lastLoginAt = new Date();
  await user.save();
  const token = await signSession({ sub: String(user._id), role: user.role as "admin" | "agent", name: user.name, email: user.email });
  const res = NextResponse.json({ ok: true, user: { id: String(user._id), name: user.name, role: user.role } });
  res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: SESSION_TTL_SECONDS });
  return res;
});
