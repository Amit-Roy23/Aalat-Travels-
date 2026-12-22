import { z } from "zod";
import { body, requireUser, route } from "@/lib/api";
import { after } from "next/server";
import { FollowUp, Notification } from "@/lib/models";
import { syncDueSheets } from "@/lib/services/sheet-sync";
import { ensureFollowUpNotifications } from "@/lib/services/followup-alerts";
import { touchPresence } from "@/lib/services/presence";

// background sheet checks run after the response; give them time to finish
export const maxDuration = 60;

export const GET = route(async () => {
  const user = await requireUser();
  await ensureFollowUpNotifications(user).catch((e) => console.error("follow-up alerts", e));
  const now = Date.now();
  const [items, unread, reminders] = await Promise.all([
    Notification.find({ user: user._id }).sort({ createdAt: -1 }).limit(30).lean(),
    Notification.countDocuments({ user: user._id, read: false }),
    FollowUp.find({ assignedTo: user._id, status: "pending", dueAt: { $lt: new Date(now + 60 * 60 * 1000) } })
      .sort({ dueAt: 1 })
      .limit(10)
      .populate("lead", "name")
      .populate("customer", "name")
      .lean(),
  ]);
  // While anyone has the CRM open, connected Google Sheets are checked for new leads in the background.
  // The open CRM checks in here every ~45 s: that is how online time is measured for the performance report.
  after(() => touchPresence(user._id).catch((e) => console.error("presence", e)));
  after(() => syncDueSheets().catch((e) => console.error("sheet auto-sync", e)));
  return { items, unread, reminders };
});

export const POST = route(async (req) => {
  const user = await requireUser();
  const { ids } = await body(req, z.object({ ids: z.array(z.string()).optional() }));
  await Notification.updateMany({ user: user._id, read: false, ...(ids?.length ? { _id: { $in: ids } } : {}) }, { $set: { read: true } });
  return { ok: true };
});
