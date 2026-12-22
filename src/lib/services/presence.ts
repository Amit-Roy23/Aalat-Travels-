// Records when each person signs in and how long the CRM is open and in use (India-time days).
import type { Types } from "mongoose";
import { Presence } from "../models";
import { dateKey } from "./staff";

/** Gaps shorter than this between two check-ins count as active time. */
export const ACTIVE_GAP_MS = 3 * 60 * 1000;

export async function touchPresence(user: Types.ObjectId | string, opts: { login?: boolean; now?: Date } = {}) {
  const now = opts.now ?? new Date();
  const date = dateKey(now);
  const gap = { $subtract: [now, { $ifNull: ["$lastSeenAt", now] }] };
  const update = [
    {
      $set: {
        firstSeenAt: { $ifNull: ["$firstSeenAt", now] },
        activeMs: { $add: [{ $ifNull: ["$activeMs", 0] }, { $cond: [{ $and: [{ $gt: [gap, 0] }, { $lt: [gap, ACTIVE_GAP_MS] }] }, gap, 0] }] },
        lastSeenAt: { $max: [{ $ifNull: ["$lastSeenAt", now] }, now] },
        logins: { $add: [{ $ifNull: ["$logins", 0] }, opts.login ? 1 : 0] },
      },
    },
  ];
  try {
    await Presence.updateOne({ user, date }, update, { upsert: true, updatePipeline: true });
  } catch (e) {
    // two check-ins created the day's row at the same moment: the row exists now, so update it
    if ((e as { code?: number }).code === 11000) await Presence.updateOne({ user, date }, update, { updatePipeline: true });
    else throw e;
  }
}
