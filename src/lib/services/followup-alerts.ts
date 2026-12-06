// Follow-up alerts: what is overdue, due today and due tomorrow — for the dashboard and the bell.
import type { Types } from "mongoose";
import { FollowUp, Notification } from "../models";
import { addDays, startOfTodayTZ } from "../format";
import { followUpTypeLabel } from "../constants";
import type { AuthUser } from "../api";

const TZ = "Asia/Kolkata";
const timeIST = (d: Date) => d.toLocaleTimeString("en-IN", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true });
const dayIST = (d: Date) => d.toLocaleDateString("en-IN", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" });
const keyIST = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

type Scope = { assignedTo?: Types.ObjectId };
/** Agents see their own follow-ups; admins see the whole team's. */
export const alertScope = (u: Pick<AuthUser, "_id" | "role">): Scope => (u.role === "agent" ? { assignedTo: u._id } : {});

export async function followUpAlerts(scope: Scope, now = new Date(), limit = 8) {
  const sod = startOfTodayTZ(now);
  const eod = addDays(sod, 1);
  const eot = addDays(sod, 2);
  const q = (dueAt: Record<string, Date>) => FollowUp.find({ ...scope, status: "pending", dueAt }).sort({ dueAt: 1 }).limit(limit).populate("lead", "name phone").populate("customer", "name phone").populate("assignedTo", "name color").lean();
  const c = (dueAt: Record<string, Date>) => FollowUp.countDocuments({ ...scope, status: "pending", dueAt });
  const [overdue, today, tomorrow, nOverdue, nToday, nTomorrow] = await Promise.all([
    q({ $lt: now }),
    q({ $gte: now, $lt: eod }),
    q({ $gte: eod, $lt: eot }),
    c({ $lt: now }),
    c({ $gte: now, $lt: eod }),
    c({ $gte: eod, $lt: eot }),
  ]);
  return { overdue, today, tomorrow, counts: { overdue: nOverdue, today: nToday, tomorrow: nTomorrow }, tomorrowDate: eod };
}

type Fu = { title: string; type: string; dueAt: Date; lead?: unknown; customer?: unknown };
const who = (f: Fu) => ((f.lead ?? f.customer) as { name?: string } | null)?.name ?? f.title;
const list = (items: Fu[], n: number, withTime = true) => {
  const shown = items.slice(0, 3).map((f) => `${who(f)} (${followUpTypeLabel(f.type)}${withTime ? `, ${timeIST(new Date(f.dueAt))}` : ""})`);
  return shown.join(", ") + (n > shown.length ? ` and ${n - shown.length} more` : "");
};

/**
 * Puts follow-up alerts in the user's bell — each one at most once:
 *  • a daily summary the first time they open the CRM each day (overdue / today / tomorrow);
 *  • from 5 PM, a heads-up for tomorrow's follow-ups so they can plan the next day.
 */
export async function ensureFollowUpNotifications(user: Pick<AuthUser, "_id" | "role">, now = new Date()) {
  const a = await followUpAlerts(alertScope(user), now, 5);
  const today = keyIST(now);
  const team = user.role === "admin" ? "Team" : "You";
  const out: { key: string; title: string; body: string; link: string }[] = [];
  const { overdue, today: nToday, tomorrow } = a.counts;
  if (overdue + nToday + tomorrow > 0) {
    const parts = [overdue && `${overdue} overdue`, nToday && `${nToday} today`, tomorrow && `${tomorrow} tomorrow`].filter(Boolean).join(" · ");
    const body = [overdue && `Overdue: ${list(a.overdue as Fu[], overdue, false)}`, nToday && `Today: ${list(a.today as Fu[], nToday)}`, tomorrow && `Tomorrow: ${list(a.tomorrow as Fu[], tomorrow)}`].filter(Boolean).join("\n");
    out.push({ key: `fu-day:${today}`, title: `📋 ${team === "Team" ? "Team follow-ups" : "Your follow-ups"}: ${parts}`, body, link: `/follow-ups?bucket=${overdue ? "overdue" : nToday ? "today" : "tomorrow"}` });
  }
  const hourIST = Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hour12: false }).format(now));
  if (tomorrow > 0 && hourIST >= 17) {
    out.push({
      key: `fu-tomorrow:${today}`,
      title: `⏰ Tomorrow (${dayIST(a.tomorrowDate)}): ${tomorrow} follow-up${tomorrow > 1 ? "s" : ""}`,
      body: list(a.tomorrow as Fu[], tomorrow),
      link: "/follow-ups?bucket=tomorrow",
    });
  }
  for (const n of out) {
    await Notification.updateOne({ user: user._id, key: n.key }, { $setOnInsert: { user: user._id, key: n.key, type: "followup", title: n.title, body: n.body, link: n.link, read: false } }, { upsert: true }).catch((e) => {
      if ((e as { code?: number }).code !== 11000) throw e; // two tabs polling at once: the other one created it
    });
  }
  return a.counts;
}
