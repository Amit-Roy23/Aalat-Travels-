# Going live — Aalat Travels CRM

For the developer handing the CRM over. The client's own first-day guide is a separate page you can send them (link in the hand-over message); this file is the technical side.

---

## 1. Accounts the CRM runs on

| Service | What it does | Plan to use |
|---|---|---|
| **Vercel** | Runs the whole app (pages + API) | **Pro** — the free *Hobby* plan is for personal, non-commercial use only. Pro also lets background jobs run more often. |
| **MongoDB Atlas** | Stores all data | Free *M0* works, but has **no backups**. For a live business use a paid tier with daily backups (*Flex* or *M10*). Region: **Mumbai (ap-south-1)**. |
| **Domain registrar** | Your domain | — |
| Optional: Anthropic, Meta (WhatsApp / Lead Ads) | AI replies, real WhatsApp | Pay-as-you-go |

> Prefer creating these accounts in the **client's name** (or transferring them at hand-over) so they own their data and billing. Check current prices on each provider's site.

---

## 2. Database (MongoDB Atlas)

1. Create a project and a cluster in **Mumbai (ap-south-1)**.
2. **Database Access** → add a user with a long random password (role: *Read and write to any database*).
3. **Network Access** → add `0.0.0.0/0` (Vercel servers don't have fixed addresses). The strong password is what protects the database.
4. **Connect → Drivers** → copy the connection string and add a database name before the `?`:
   `mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/aalat_travels?retryWrites=true&w=majority`
5. On a paid tier, check **Backup** is on (daily snapshots).

---

## 3. Vercel project and environment variables

Project → **Settings → Environment Variables** (Production):

| Variable | Value |
|---|---|
| `MONGODB_URI` | the connection string from step 2 |
| `JWT_SECRET` | 64 random characters — `openssl rand -hex 32` |
| `CRON_SECRET` | another 64 random characters |
| `SETUP_KEY` | the one-time key the client types to create the first admin — e.g. `openssl rand -hex 8` (16 characters, easy to read out). Required: without it setup stays locked. |
| `ANTHROPIC_API_KEY` | optional — real AI replies |
| `WHATSAPP_*`, `META_*` | optional — see README |

**Do not set** `DEMO_PASSWORD` or `SHEET_SYNC_TEST_HOSTS` on the live system (they are for development and tests only).

Changing `JWT_SECRET` later signs everybody out — that's expected.

Redeploy after changing variables (**Deployments → ⋯ → Redeploy**).

---

## 4. Connect the domain

Use a sub-domain for the CRM, e.g. **`crm.yourdomain.com`** (keeps the main domain free for a website).

1. Vercel → Project → **Settings → Domains → Add** → type `crm.yourdomain.com`.
2. Vercel shows the DNS record to create. At your domain registrar's DNS page add exactly what Vercel shows — normally:
   - for a sub-domain: **CNAME** · name `crm` · value as shown by Vercel (e.g. `cname.vercel-dns.com`)
   - for the bare domain `yourdomain.com`: **A** record · `@` · the IP Vercel shows (e.g. `76.76.21.21`)
3. Wait until Vercel shows **Valid Configuration** (a few minutes, sometimes up to a few hours). The HTTPS certificate is issued automatically.
4. Optional: in Domains, set the `…vercel.app` address to **redirect** to `crm.yourdomain.com` so everyone uses one address.

Everything in the CRM (share links, webhook addresses, the Google Sheet script) uses whichever address it's opened on — **set the domain before the client starts**, and from then on always use the domain.

---

## 5. Clear test data and hand over

The first admin can only be created on an **empty** database, and only with the **setup key**.

1. **Clear the database** (removes everything — test leads, invoices, logins). From the project folder on your computer:

   ```bash
   MONGODB_URI="…same value as in Vercel…" npx tsx scripts/wipe-database.ts
   ```

   It only lists what is there. To delete it, run it again with `--confirm <database name>` exactly as it tells you. (Alternative: Atlas → Browse Collections → drop the database.)
2. Open `https://crm.yourdomain.com/api/health` → must show `"ok":true`, `"db":"connected"` and **`"setup":"waiting"`**. Any other message says what's wrong (missing variable, database login, network access).
3. Send the client **the link + the setup key** (best by phone or a separate message, not in the same email as the link) and the first-day guide.
4. The client opens the link → **Set up your workspace** → types the setup key, their name, a **User ID** and a password → their admin account is created.
5. From then on the client adds everyone else under **Settings → Users & logins**: a User ID and a 6-digit PIN for each team member (admins use a password). The setup key is no longer used — once an admin exists, setup is closed for good. You may delete or change `SETUP_KEY` in Vercel afterwards.

> If someone tries wrong setup keys, they are blocked for 15 minutes after 10 attempts.

---

## 6. After the domain is live — update outside services

Only for features the client uses:

| Feature | Where | New address |
|---|---|---|
| WhatsApp | Meta → WhatsApp → Configuration → Webhook | `https://crm.yourdomain.com/api/webhooks/whatsapp` |
| Facebook / Instagram Lead Ads | Meta app → Webhooks → Page → leadgen | `https://crm.yourdomain.com/api/webhooks/meta-leads` |
| Website / Google Ads forms | the form's webhook | `https://crm.yourdomain.com/api/webhooks/leads` (+ API key from Settings) |
| Google Sheet (private, Apps Script) | the script in the sheet | Re-copy the script from **Leads → Google Sheet / Import → Setup script** |

Settings → *Lead capture & WhatsApp* in the CRM always shows the current addresses to copy.

---

## 7. Go-live checklist

- [ ] `/api/health` shows `ok: true`
- [ ] Domain opens with the padlock (HTTPS)
- [ ] Test data cleared (`scripts/wipe-database.ts`), health shows `"setup":"waiting"`
- [ ] `SETUP_KEY` set in Vercel; the client created their own admin with it (no demo data)
- [ ] Settings → Company: GST IN, logo, address, phones checked
- [ ] Settings → Invoices: **start number** = next number of the paper invoice book, bank details, UPI ID / QR
- [ ] Team members added in Settings → Users & logins (User ID + PIN); staff list linked to logins
- [ ] A second admin account exists (so one admin can reset the other's password)
- [ ] Test: one lead → invoice → print → share link opens on a phone
- [ ] Atlas backups on (paid tier) — or a manual export schedule (below)

---

## 8. Looking after it

**Updates** — push to the branch connected to Vercel; it redeploys automatically. Data is not affected.

**Forgotten PIN / password** — any admin resets it in **Settings → Users & logins** (… → Reset PIN). If the *only* admin is locked out:

```bash
MONGODB_URI="the same value as in Vercel" npx tsx scripts/reset-password.ts owner@example.com "New-Password-123"
```

It also clears a lock caused by too many wrong passwords. (Normally a lock clears itself after 15 minutes.)

**Manual backup** (if not on a paid Atlas tier) — with MongoDB Database Tools installed:

```bash
mongodump --uri="the MONGODB_URI value" --out=backup-$(date +%F)
```

Keep the folder somewhere safe; `mongorestore` puts it back.

**Security built in** — passwords are hashed (bcrypt); sign-in locks for 15 minutes after 5 wrong passwords on an account (or 20 from one network); the first admin can only be created with the setup key; team members sign in with a User ID and a 6-digit PIN (no easy PINs like 123456), admins with a password; sessions are HTTP-only secure cookies (7 days); agents only see their own leads; secure HTTP headers are sent; search engines are told not to index the CRM; demo team logins cannot sign in on a live system.
