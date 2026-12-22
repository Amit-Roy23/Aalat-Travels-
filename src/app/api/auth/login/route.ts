import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { LoginThrottle, User } from "@/lib/models";
import { SESSION_COOKIE, SESSION_TTL_SECONDS, signSession } from "@/lib/session";
import { DEMO_EMAIL_DOMAIN } from "@/lib/seed";
import { touchPresence } from "@/lib/services/presence";
import { clientIp, lockedFor, recordFailure } from "@/lib/services/throttle";

// "login" is a User ID or an email; "password" is a password or a 6-digit PIN. ("email" is still accepted for older clients.)
const Schema = z
  .object({ login: z.string().trim().toLowerCase().max(200).optional(), email: z.string().trim().toLowerCase().max(200).optional(), password: z.string().min(1).max(200) })
  .refine((d) => (d.login || d.email || "").length >= 3, { message: "Enter your User ID or email", path: ["login"] });

export const POST = route(async (req) => {
  const d = await body(req, Schema);
  const login = (d.login || d.email)!;
  const keys = [`login:${login}`, `ip:${clientIp(req)}`];
  const wait = await lockedFor(keys);
  if (wait) throw new HttpError(429, `Too many wrong tries. Try again in ${wait} minute${wait === 1 ? "" : "s"}, or ask an admin to reset your PIN / password.`);
  const user = await User.findOne(login.includes("@") ? { email: login } : { userId: login }).select("+passwordHash");
  const ok = !!user && (await bcrypt.compare(d.password, user.passwordHash));
  // demo team members can only sign in where demo logins are switched on
  const demoBlocked = ok && (user.email ?? "").endsWith(`@${DEMO_EMAIL_DOMAIN}`) && !process.env.DEMO_PASSWORD;
  if (!ok || demoBlocked) {
    await Promise.all([recordFailure(keys[0], 5), recordFailure(keys[1], 20)]);
    throw new HttpError(401, "Incorrect User ID or PIN / password.");
  }
  if (!user.active) throw new HttpError(403, "Your account has been deactivated. Contact your admin.");
  await LoginThrottle.deleteMany({ key: keys[0] });
  user.lastLoginAt = new Date();
  await user.save();
  await touchPresence(user._id, { login: true }).catch((e) => console.error("presence", e));
  const token = await signSession({ sub: String(user._id), role: user.role as "admin" | "agent", name: user.name, email: user.email ?? "" });
  const res = NextResponse.json({ ok: true, user: { id: String(user._id), name: user.name, role: user.role } });
  res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: SESSION_TTL_SECONDS });
  return res;
});
