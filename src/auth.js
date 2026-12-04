import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { config } from "./config.js";
import { loginDb } from "./db.js";

export const MAX_NAME_LENGTH = 16;
export const MAX_PASSWORD_LENGTH = 128;

// Minecraft-nevek: betű, szám, aláhúzás (offline szervereken néha pont/kötőjel is).
const NAME_PATTERN = /^[\p{L}\p{N}_.-]{1,16}$/u;

export function normalizeName(value) {
  const name = typeof value === "string" ? value.trim() : "";
  return NAME_PATTERN.test(name) ? name : null;
}

// Ha nincs ilyen játékos, akkor is lefut egy bcrypt-ellenőrzés, így a válaszidőből
// nem derül ki, hogy létezik-e a fiók.
const DUMMY_BCRYPT = bcrypt.hashSync(crypto.randomBytes(16).toString("hex"), 10);

function sha256Hex(value) {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

function safeEqualHex(a, b) {
  const left = Buffer.from(String(a).toLowerCase(), "utf8");
  const right = Buffer.from(String(b).toLowerCase(), "utf8");
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

async function verifyPassword(plain, storedHash) {
  const hash = String(storedHash || "");
  if (!plain || !hash) return false;

  if (config.auth.hash === "bcrypt" || hash.startsWith("$2")) {
    try { return await bcrypt.compare(plain, hash); } catch { return false; }
  }

  if (config.auth.hash === "sha256_salted") {
    const parts = hash.split("$");
    if (parts.length !== 2) return false;
    const [a, b] = parts;
    // A különböző LibreLogin/LimboAuth változatok más sorrendben fűzik össze a sót.
    const results = [
      safeEqualHex(sha256Hex(a + plain), b),
      safeEqualHex(sha256Hex(plain + a), b),
      safeEqualHex(sha256Hex(plain + b), a)
    ];
    return results.some(Boolean);
  }

  return safeEqualHex(sha256Hex(plain), hash);
}

export async function findAuth(name) {
  const [rows] = await loginDb.query(
    `SELECT NICKNAME, LOWERCASENICKNAME, HASH, UUID, PREMIUMUUID, REGDATE, LOGINDATE
     FROM AUTH WHERE LOWERCASENICKNAME = ? OR NICKNAME = ? LIMIT 1`,
    [name.toLowerCase(), name]
  );
  return rows[0] || null;
}

/** Visszaadja az AUTH sort, ha a név és a jelszó stimmel, különben null-t. */
export async function authenticate(name, password) {
  const auth = await findAuth(name);
  if (!auth) {
    await bcrypt.compare(password, DUMMY_BCRYPT).catch(() => false);
    return null;
  }
  return (await verifyPassword(password, auth.HASH)) ? auth : null;
}
