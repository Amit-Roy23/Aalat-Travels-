import bcrypt from "bcryptjs";
import { z } from "zod";
import { body, HttpError, oid, requireUser, route } from "@/lib/api";
import { FollowUp, Lead, User } from "@/lib/models";
import { normalizeUserId, secretProblem, userIdProblem } from "@/lib/credentials";

type P = { id: string };
const Patch = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  phone: z.string().trim().max(20).optional(),
  role: z.enum(["admin", "agent"]).optional(),
  active: z.boolean().optional(),
  userId: z.string().max(40).optional(),
  email: z.union([z.literal(""), z.string().trim().toLowerCase().email("Enter a valid email or leave it empty")]).optional(),
  password: z.string().max(200).optional(), // new PIN / password
  currentPassword: z.string().optional(),
});

export const PATCH = route<P>(async (req, { params }) => {
  const me = await requireUser();
  const { id } = await params;
  const self = id === me.id;
  if (!self && me.role !== "admin") throw new HttpError(403, "Only admins can edit team members.");
  const data = await body(req, Patch);
  const u = await User.findById(oid(id)).select("+passwordHash");
  if (!u) throw new HttpError(404, "User not found.");
  if ((data.role && data.role !== u.role) || data.active === false) {
    if (me.role !== "admin") throw new HttpError(403, "Only admins can change roles or deactivate members.");
    if (u.role === "admin" && (data.role === "agent" || data.active === false)) {
      const admins = await User.countDocuments({ role: "admin", active: true, _id: { $ne: u._id } });
      if (!admins) throw new HttpError(400, "There must be at least one active admin.");
    }
  }
  if (data.password) {
    if (self && !(await bcrypt.compare(data.currentPassword ?? "", u.passwordHash))) throw new HttpError(400, "Current PIN / password is incorrect.");
    const err = secretProblem(data.password, (me.role === "admin" && data.role) || (u.role as "admin" | "agent"));
    if (err) throw new HttpError(400, err);
    u.passwordHash = await bcrypt.hash(data.password, 10);
  }
  // an admin needs a full password: promoting a team member (who may have a PIN) needs a new password at the same time
  if (data.role === "admin" && u.role !== "admin" && !data.password) throw new HttpError(400, "Set a new password (8+ characters) when making someone an admin.");
  if ((data.userId !== undefined || data.email !== undefined) && me.role !== "admin") throw new HttpError(403, "Only admins can change User IDs and emails.");
  if (data.userId !== undefined) {
    const err = userIdProblem(data.userId);
    if (err) throw new HttpError(400, err);
    const id = normalizeUserId(data.userId);
    if (await User.exists({ userId: id, _id: { $ne: u._id } })) throw new HttpError(409, `The User ID “${id}” is already taken.`);
    u.userId = id;
  }
  if (data.email !== undefined) {
    if (data.email && (await User.exists({ email: data.email, _id: { $ne: u._id } }))) throw new HttpError(409, "Another member already uses this email.");
    u.set("email", data.email || undefined);
  }
  if (data.name) u.name = data.name;
  if (data.phone !== undefined) u.phone = data.phone;
  if (data.role && me.role === "admin") u.role = data.role;
  if (data.active !== undefined && me.role === "admin" && !self) u.active = data.active;
  await u.save();
  const { passwordHash: _ph, ...safe } = u.toObject();
  return { user: safe };
});

export const DELETE = route<P>(async (_req, { params }) => {
  const me = await requireUser("admin");
  const { id } = await params;
  if (id === me.id) throw new HttpError(400, "You cannot delete your own account.");
  const u = await User.findById(oid(id));
  if (!u) throw new HttpError(404, "User not found.");
  if (u.role === "admin" && !(await User.countDocuments({ role: "admin", active: true, _id: { $ne: u._id } }))) throw new HttpError(400, "There must be at least one active admin.");
  await Lead.updateMany({ assignedTo: u._id }, { $unset: { assignedTo: 1 } });
  await FollowUp.updateMany({ assignedTo: u._id, status: "pending" }, { $set: { assignedTo: me._id } });
  await u.deleteOne();
  return { ok: true };
});
