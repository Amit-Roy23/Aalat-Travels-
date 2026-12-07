// Deletes EVERYTHING in the CRM database, so the next visit to the site shows first-time setup
// (with the setup key). Use it once, before handing over, to remove test data.
//
//   1. See what is there:   MONGODB_URI="…same as Vercel…" npx tsx scripts/wipe-database.ts
//   2. Delete it:           MONGODB_URI="…" npx tsx scripts/wipe-database.ts --confirm <database-name>
//
// The database name is the part of MONGODB_URI after ".net/" and before "?".
import mongoose from "mongoose";

(async () => {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("Set MONGODB_URI (the same value as in Vercel).");
  const i = process.argv.indexOf("--confirm");
  const confirm = i > 0 ? process.argv[i + 1] : undefined;
  await mongoose.connect(uri);
  const db = mongoose.connection.db!;
  const name = db.databaseName;
  if (name === "test" || name === "admin") throw new Error(`MONGODB_URI points at the "${name}" database — add the CRM database name before the "?".`);
  const cols = await db.listCollections().toArray();
  const counts = await Promise.all(cols.map(async (c) => [c.name, await db.collection(c.name).estimatedDocumentCount()] as const));
  const users = cols.some((c) => c.name === "users") ? await db.collection("users").find({}, { projection: { name: 1, userId: 1, email: 1, role: 1 } }).toArray() : [];
  console.log(`Database "${name}": ${cols.length} collections, ${counts.reduce((s, [, n]) => s + n, 0)} records`);
  for (const [c, n] of counts.sort((a, b) => b[1] - a[1])) console.log(`  ${c.padEnd(22)} ${n}`);
  if (users.length) console.log(`Logins: ${users.map((u) => `${u.name} (${u.userId || u.email}, ${u.role})`).join(", ")}`);
  if (confirm !== name) {
    console.log(`\nNothing deleted. To delete ALL of it, run again with:  --confirm ${name}`);
    await mongoose.disconnect();
    return;
  }
  await db.dropDatabase();
  console.log(`\nDeleted database "${name}". Open the site: it now shows "Set up your workspace" (needs SETUP_KEY).`);
  await mongoose.disconnect();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
