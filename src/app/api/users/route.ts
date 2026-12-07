import bcrypt from "bcryptjs";
import { z } from "zod";
import { body, HttpError, requireUser, route } from "@/lib/api";
import { Lead, User } from "@/lib/models";
import { normalizeUserId, secretProblem, userIdProblem } from "@/lib/credentials";

export const GET = route(async () => {
  await requireUser();
  const users = await User.find({}).sort({ role: 1, createdAt: 1 }).lean();
  const stats = await Lead.aggregate([{ $group: { _id: "$assignedTo", open: { $sum: { $cond: [{ $in: ["$status", ["new", "interested", "follow_up"]] }, 1, 0] } }, converted: { $sum: { $cond: [{ $eq: ["$status", "converted"] }, 1, 0] } }, total: { $sum: 1 } } }]);
  const m = new Map(stats.map((s) => [String(s._id), s]));
  return { items: users.map((u) => ({ ...u, stats: m.get(String(u._id)) ?? { open: 0, converted: 0, total: 0 } })) };
});

const COLORS = ["#0E9F8E", "#E2725B", "#3B82F6", "#A855F7", "#F59E0B", "#10B981", "#EC4899", "#6366F1"];
const Schema = z.object({
  name: z.string().trim().min(2).max(80),
  userId: z.string().max(40),
  email: z.union([z.literal(""), z.string().trim().toLowerCase().email("Enter a valid email or leave it empty")]).default(""),
  phone: z.string().trim().max(20).optional().default(""),
  role: z.enum(["admin", "agent"]).default("agent"),
  password: z.string().max(200), // a 6-digit PIN (team members) or a password of 8+ characters
});

export const POST = route(async (req) => {
  await requireUser("admin");
  const { password, ...data } = await body(req, Schema);
  const idErr = userIdProblem(data.userId);
  if (idErr) throw new HttpError(400, idErr);
  const pwErr = secretProblem(password, data.role);
  if (pwErr) throw new HttpError(400, pwErr);
  const userId = normalizeUserId(data.userId);
  if (await User.exists({ userId })) throw new HttpError(409, `The User ID “${userId}” is already taken.`);
  if (data.email && (await User.exists({ email: data.email }))) throw new HttpError(409, "A team member with this email already exists.");
  const count = await User.countDocuments();
  const u = await User.create({ ...data, userId, email: data.email || undefined, passwordHash: await bcrypt.hash(password, 10), color: COLORS[count % COLORS.length] });
  const { passwordHash: _ph, ...safe } = u.toObject();
  return { user: safe };
});
