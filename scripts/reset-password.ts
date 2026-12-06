// Emergency password reset when no admin can sign in (there is no "forgot password" e-mail).
// Run from the project folder on your computer:
//   MONGODB_URI="mongodb+srv://…" npx tsx scripts/reset-password.ts owner@example.com "New-Password-123"
// It also unlocks the account if it was locked after wrong passwords, and re-activates it.
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { LoginThrottle, User } from "../src/lib/models";

(async () => {
  const [email, password] = process.argv.slice(2);
  if (!process.env.MONGODB_URI) throw new Error("Set MONGODB_URI (the same value as in Vercel).");
  if (!email || !password || password.length < 8) throw new Error('Usage: npx tsx scripts/reset-password.ts <email> "<new password, 8+ characters>"');
  await mongoose.connect(process.env.MONGODB_URI);
  const u = await User.findOne({ email: email.trim().toLowerCase() });
  if (!u) {
    const admins = await User.find({ role: "admin" }, { email: 1 }).lean();
    throw new Error(`No user with that email. Admin accounts: ${admins.map((a) => a.email).join(", ") || "none"}`);
  }
  u.set({ passwordHash: await bcrypt.hash(password, 10), active: true });
  await u.save();
  await LoginThrottle.deleteMany({ key: `email:${u.email}` });
  console.log(`Password reset for ${u.name} <${u.email}> (${u.role}). They can sign in now.`);
  await mongoose.disconnect();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
