// Reset a user's password (and reactivate them) from the server shell.
// Usage: node scripts/reset-password.mjs <email> <new-password> [--admin]
import Database from "better-sqlite3";
import crypto from "crypto";
import path from "path";

const [email, password] = process.argv.slice(2);
const makeAdmin = process.argv.includes("--admin");
if (!email || !password || password.length < 8) {
  console.error("Usage: node scripts/reset-password.mjs <email> <new-password (min 8)> [--admin]");
  process.exit(1);
}

const db = new Database(process.env.DB_PATH || path.join(process.cwd(), "prisma", "dev.db"));
const salt = crypto.randomBytes(16);
const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
const stored = `scrypt$16384$8$1$${salt.toString("base64")}$${hash.toString("base64")}`;

const res = db
  .prepare(
    `UPDATE User SET passwordHash = ?, active = 1, sessionVersion = sessionVersion + 1,
     role = CASE WHEN ? THEN 'admin' ELSE role END, updatedAt = ? WHERE email = ?`
  )
  .run(stored, makeAdmin ? 1 : 0, new Date().toISOString(), email.trim().toLowerCase());

if (res.changes === 0) {
  console.error(`No user with email ${email}`);
  process.exit(1);
}
// Their personal tokens and connected AI assistants stop working too (the table exists once anyone has made one)
if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ApiToken'").get()) {
  db.prepare("UPDATE ApiToken SET revokedAt = ? WHERE revokedAt IS NULL AND userId = (SELECT id FROM User WHERE email = ?)")
    .run(new Date().toISOString(), email.trim().toLowerCase());
}
console.log(`✅ Password reset for ${email}${makeAdmin ? " (now admin)" : ""}`);
