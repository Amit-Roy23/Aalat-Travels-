// Login rules shared by setup, the team screens and the API (client-safe).
export const USER_ID_RE = /^[a-z0-9][a-z0-9._-]{2,29}$/;
export const PIN_RE = /^\d{6}$/;

export function normalizeUserId(v: string) {
  return v.trim().toLowerCase();
}
export function userIdProblem(v: string) {
  const id = normalizeUserId(v);
  if (!id) return "Choose a User ID.";
  if (!USER_ID_RE.test(id)) return "User ID: 3–30 letters or numbers (dot, dash and underscore allowed), starting with a letter or number.";
  return "";
}
/** Admins need a password of 8+ characters. Team members may have that or a 6-digit PIN. */
export function secretProblem(secret: string, role: "admin" | "agent") {
  if (role === "agent" && PIN_RE.test(secret)) return /^(\d)\1{5}$/.test(secret) || "123456 234567 345678 456789 012345 654321 987654".includes(secret) ? "That PIN is too easy to guess — avoid repeated or running digits." : "";
  if (secret.length < 8) return role === "admin" ? "Admin password must be at least 8 characters." : "Use a 6-digit PIN or a password of at least 8 characters.";
  return "";
}
/** Something to show for a user: their User ID, else their email. */
export const loginName = (u: { userId?: string | null; email?: string | null }) => u.userId || u.email || "";
