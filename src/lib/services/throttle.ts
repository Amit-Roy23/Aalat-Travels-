// Wrong-guess protection for sign-in and the setup key: after `limit` misses within 15 minutes the key is locked for 15 minutes.
import { LoginThrottle } from "../models";

const WINDOW_MIN = 15;

export function clientIp(req: Request) {
  return (req.headers.get("x-forwarded-for")?.split(",")[0] || req.headers.get("x-real-ip") || "unknown").trim();
}
/** Minutes left on the longest lock among `keys` (0 = not locked). */
export async function lockedFor(keys: string[]) {
  const now = new Date();
  const rows = await LoginThrottle.find({ key: { $in: keys }, lockedUntil: { $gt: now } }).lean();
  if (!rows.length) return 0;
  return Math.ceil((Math.max(...rows.map((r) => +new Date(r.lockedUntil!))) - +now) / 60000);
}
export async function recordFailure(key: string, limit: number) {
  const exp = new Date(Date.now() + WINDOW_MIN * 60000);
  const r = await LoginThrottle.findOneAndUpdate({ key }, { $inc: { fails: 1 }, $setOnInsert: { expiresAt: exp } }, { upsert: true, returnDocument: "after" });
  if (r && r.fails >= limit) await LoginThrottle.updateOne({ key }, { lockedUntil: exp, fails: 0, expiresAt: exp });
}
