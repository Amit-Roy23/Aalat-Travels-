// Follow-up alert timing (needs a database).  Run: MONGODB_URI=mongodb://127.0.0.1:27017/aalat npx tsx scripts/test-alerts.ts
import mongoose from "mongoose";
import { FollowUp, Notification, User } from "../src/lib/models";
import { ensureFollowUpNotifications } from "../src/lib/services/followup-alerts";

let pass = 0, fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log(`${ok ? "✓" : "✗"} ${name}${ok ? "" : `  — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
};
(async () => {
  await mongoose.connect(process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/aalat");
  const user = await User.create({ name: "Alert Test", email: `alert-${Date.now()}@test.aalat`, passwordHash: "x", role: "agent" });
  const me = { _id: user._id as never, role: "agent" as const };
  const day = "2031-03-10"; // a fixed Monday far from real data
  const at = (t: string) => new Date(`${day}T${t}:00+05:30`);
  const tomorrow11 = new Date(`2031-03-11T11:00:00+05:30`);
  const later = new Date(`2031-03-14T11:00:00+05:30`);
  await FollowUp.create([
    { title: "Call about Goa", type: "call", dueAt: tomorrow11, status: "pending", assignedTo: user._id },
    { title: "Send quote", type: "whatsapp", dueAt: later, status: "pending", assignedTo: user._id },
  ]);
  const keys = async () => (await Notification.find({ user: user._id }).lean()).map((n) => n.key).sort();

  await ensureFollowUpNotifications(me, at("09:00"));
  eq("morning: daily summary only (heads-up waits for 5 PM)", await keys(), [`fu-day:${day}`]);
  const sum = await Notification.findOne({ user: user._id, key: `fu-day:${day}` }).lean();
  eq("summary counts tomorrow, not later dates", sum?.title.includes("1 tomorrow") && !sum.title.includes("2"), true);
  eq("summary names the person and time", sum?.body, "Tomorrow: Call about Goa (Phone Call, 11:00 am)");
  eq("summary links to the Tomorrow tab", sum?.link, "/follow-ups?bucket=tomorrow");

  await ensureFollowUpNotifications(me, at("13:00"));
  eq("checking again the same day adds nothing", (await keys()).length, 1);

  await ensureFollowUpNotifications(me, at("18:00"));
  eq("after 5 PM: heads-up for tomorrow added once", await keys(), [`fu-day:${day}`, `fu-tomorrow:${day}`]);
  const h = await Notification.findOne({ user: user._id, key: `fu-tomorrow:${day}` }).lean();
  eq("heads-up title", h?.title, "⏰ Tomorrow (Tue, 11 Mar): 1 follow-up");
  await ensureFollowUpNotifications(me, at("20:00"));
  eq("evening check again: no duplicate", (await keys()).length, 2);

  await ensureFollowUpNotifications(me, new Date(`2031-03-11T09:00:00+05:30`));
  const next = await Notification.findOne({ user: user._id, key: "fu-day:2031-03-11" }).lean();
  eq("next morning: new summary says due today", next?.title.includes("1 today"), true);

  await FollowUp.updateMany({ assignedTo: user._id }, { status: "completed" });
  await ensureFollowUpNotifications(me, new Date(`2031-03-12T09:00:00+05:30`));
  eq("nothing pending → no summary", await Notification.countDocuments({ user: user._id, key: "fu-day:2031-03-12" }), 0);

  await Promise.all([FollowUp.deleteMany({ assignedTo: user._id }), Notification.deleteMany({ user: user._id }), User.deleteOne({ _id: user._id })]);
  await mongoose.disconnect();
  console.log(`\nPASSED ${pass}  FAILED ${fail}`);
  process.exit(fail ? 1 : 0);
})();
