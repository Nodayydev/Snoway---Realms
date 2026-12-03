import express from "express";
import cors from "cors";
import mysql from "mysql2/promise";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

dotenv.config();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const {
  DB_HOST = "127.0.0.1", DB_PORT = "3306", DB_USER = "root", DB_PASSWORD = "",
  DB_LOGIN = "s73_login", DB_ECONOMY = "s73_economy", DB_WORLD = "s73_Nodayy",
  AUTH_HASH = "sha256", ECONOMY_TABLE = "economy", ECONOMY_UUID_COL = "player_uuid",
  ECONOMY_BALANCE_COL = "balance", ECONOMY_NAME_COL = "",
  AURASKILLS_TABLE = "ajlb_auraskills_total", PLAN_USERS_TABLE = "plan_users",
  PLAN_SESSIONS_TABLE = "plan_sessions", PORT = "3001", CORS_ORIGIN = "*",
  MC_STATUS_HOST = "158.180.230.142", MC_STATUS_PORT = "5450",
} = process.env;

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "32kb" }));
app.use(cors({ origin: CORS_ORIGIN === "*" ? true : CORS_ORIGIN.split(",").map((s) => s.trim()) }));
app.use(express.static(__dirname, { etag: false, lastModified: false, maxAge: 0, setHeaders(res) { res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate"); } }));

function pool(database) {
  return mysql.createPool({ host: DB_HOST, port: Number(DB_PORT), user: DB_USER, password: DB_PASSWORD, database, waitForConnections: true, connectionLimit: 5, timezone: "Z" });
}
const loginDb = pool(DB_LOGIN), economyDb = pool(DB_ECONOMY), worldDb = pool(DB_WORLD);
function cleanName(name) { return String(name || "").trim().slice(0, 16); }
function verifyPassword(plain, hash) {
  if (!hash || !plain) return false;
  const h = String(hash), mode = AUTH_HASH.toLowerCase();
  if (mode === "bcrypt" || h.startsWith("$2")) { try { return bcrypt.compareSync(plain, h); } catch { return false; } }
  if (mode === "sha256") return crypto.createHash("sha256").update(plain, "utf8").digest("hex").toLowerCase() === h.toLowerCase();
  if (mode === "sha256_salted" && h.includes("$")) {
    const [a, b] = h.split("$");
    const digest = (value) => crypto.createHash("sha256").update(value, "utf8").digest("hex").toLowerCase();
    return digest(a + plain) === b.toLowerCase() || digest(plain + a) === b.toLowerCase() || digest(plain + b) === a.toLowerCase();
  }
  return crypto.createHash("sha256").update(plain, "utf8").digest("hex").toLowerCase() === h.toLowerCase();
}
function skinUrls(uuid, name) {
  const id = (uuid || "").replace(/-/g, ""), n = encodeURIComponent(name || "Steve");
  return { avatar: id ? `https://mc-heads.net/avatar/${id}/128` : `https://mc-heads.net/avatar/${n}/128`, body: id ? `https://mc-heads.net/body/${id}/right` : `https://mc-heads.net/body/${n}/right`, bust: id ? `https://mc-heads.net/player/${id}/100` : `https://mc-heads.net/player/${n}/100` };
}
function num(v, fallback = 0) { const n = Number(v); return Number.isFinite(n) ? n : fallback; }
function kd(kills, deaths) { const k = num(kills), d = num(deaths); return d <= 0 ? (k <= 0 ? "0.00" : k.toFixed(2)) : (k / d).toFixed(2); }
function hoursFromMs(ms) { return Math.round(num(ms) / 3600000); }
function hoursFromSeconds(s) { return Math.round(num(s) / 3600); }
async function findAuth(nickname) {
  const name = cleanName(nickname), lower = name.toLowerCase();
  const [rows] = await loginDb.query(`SELECT NICKNAME, LOWERCASENICKNAME, HASH, UUID, PREMIUMUUID, REGDATE, LOGINDATE FROM AUTH WHERE LOWERCASENICKNAME = ? OR NICKNAME = ? LIMIT 1`, [lower, name]);
  return rows[0] || null;
}
async function getRank(uuid, username) {
  try { const [rows] = await worldDb.query(`SELECT primary_group, username, uuid FROM luckperms_players WHERE uuid = ? OR username = ? LIMIT 1`, [uuid, username]); if (rows[0]?.primary_group) return rows[0].primary_group; }
  catch (e) { console.warn("luckperms:", e.message); }
  return "default";
}
async function getBalance(uuid, name) {
  try {
    let sql, params;
    if (ECONOMY_NAME_COL) { sql = `SELECT \`${ECONOMY_BALANCE_COL}\` AS balance FROM \`${ECONOMY_TABLE}\` WHERE \`${ECONOMY_NAME_COL}\` = ? LIMIT 1`; params = [name]; }
    else { sql = `SELECT \`${ECONOMY_BALANCE_COL}\` AS balance FROM \`${ECONOMY_TABLE}\` WHERE \`${ECONOMY_UUID_COL}\` = ? OR \`${ECONOMY_UUID_COL}\` = ? LIMIT 1`; params = [uuid, (uuid || "").replace(/-/g, "")]; }
    const [rows] = await economyDb.query(sql, params); return num(rows[0]?.balance, 0);
  } catch (e) { console.warn("economy:", e.message); return null; }
}
async function getAuraSkills(name, uuid) {
  try { const [rows] = await worldDb.query(`SELECT value, namecache, displaynamecache FROM \`${AURASKILLS_TABLE}\` WHERE namecache = ? OR displaynamecache = ? OR id LIKE ? LIMIT 1`, [name, name, `%${(uuid || "").replace(/-/g, "")}%`]); if (rows[0]) return num(rows[0].value, 0); }
  catch (e) { console.warn("auraskills:", e.message); }
  return null;
}
async function getPlaytimeHours(uuid) {
  try { const [users] = await worldDb.query(`SELECT * FROM \`${PLAN_USERS_TABLE}\` WHERE uuid = ? LIMIT 1`, [uuid]); if (users[0]?.playtime != null) return num(users[0].playtime) > 1e9 ? hoursFromMs(users[0].playtime) : hoursFromSeconds(users[0].playtime); }
  catch (e) { console.warn("plan users:", e.message); }
  try { const [sess] = await worldDb.query(`SELECT SUM(session_end - session_start) AS total FROM \`${PLAN_SESSIONS_TABLE}\` WHERE uuid = ? AND session_end > session_start`, [uuid]); if (sess[0]?.total) return num(sess[0].total) > 1e9 ? hoursFromMs(sess[0].total) : hoursFromSeconds(sess[0].total); }
  catch (e) { console.warn("plan sessions:", e.message); }
  return null;
}
async function getVanillaStats(uuid) {
  const out = { kills: null, deaths: null, blocksPlaced: null, playtimeTicks: null };
  try {
    const [tables] = await worldDb.query(`SHOW TABLES LIKE 'databridge%sta%'`), table = tables[0] ? Object.values(tables[0])[0] : "databridge_stats";
    const [rows] = await worldDb.query(`SELECT vanilla_stats_json, xp_level, xp_total FROM \`${table}\` WHERE uuid = ? LIMIT 1`, [uuid]);
    if (!rows[0]) return out;
    out.xpLevel = num(rows[0].xp_level, null);
    let stats = rows[0].vanilla_stats_json;
    if (typeof stats === "string") { try { stats = JSON.parse(stats); } catch { stats = null; } }
    if (!stats || typeof stats !== "object") return out;
    const pick = (...keys) => { for (const k of keys) { if (stats[k] != null) return num(stats[k]); if (stats["minecraft:custom"]?.[k] != null) return num(stats["minecraft:custom"][k]); if (stats.stats?.["minecraft:custom"]?.[k] != null) return num(stats.stats["minecraft:custom"][k]); } return null; };
    out.kills = pick("minecraft:player_kills", "player_kills", "PLAYER_KILLS", "mob_kills");
    out.deaths = pick("minecraft:deaths", "deaths", "DEATHS");
    out.blocksPlaced = pick("minecraft:use_item", "blocks_placed", "PLACE_BLOCK");
    out.playtimeTicks = pick("minecraft:play_time", "minecraft:play_one_minute", "play_time");
    if (out.blocksPlaced == null && stats.stats?.["minecraft:used"]) out.blocksPlaced = Object.values(stats.stats["minecraft:used"]).reduce((a, b) => a + num(b), 0);
  } catch (e) { console.warn("vanilla stats:", e.message); }
  return out;
}
async function getInventorySummary(uuid) {
  try {
    const [tables] = await worldDb.query(`SHOW TABLES LIKE 'databridge%inv%'`), table = tables[0] ? Object.values(tables[0])[0] : "databridge_inventory";
    const [rows] = await worldDb.query(`SELECT inventory_blob, armor_blob, ender_chest_blob, last_updated FROM \`${table}\` WHERE uuid = ? LIMIT 1`, [uuid]);
    if (!rows[0]) return null;
    const inv = rows[0].inventory_blob, size = inv ? (Buffer.isBuffer(inv) ? inv.length : String(inv).length) : 0;
    return { hasInventory: size > 0, inventoryBytes: size, lastUpdated: rows[0].last_updated || null, note: "Az inventory NBT blob – a web UI-ban skin + összesítő jelenik meg; tétel lista később." };
  } catch (e) { console.warn("inventory:", e.message); return null; }
}
async function buildProfile(auth) {
  const name = auth.NICKNAME || auth.LOWERCASENICKNAME, uuid = auth.UUID || auth.PREMIUMUUID || "";
  const [rank, balance, aura, playHours, vanilla, inventory] = await Promise.all([getRank(uuid, name), getBalance(uuid, name), getAuraSkills(name, uuid), getPlaytimeHours(uuid), getVanillaStats(uuid), getInventorySummary(uuid)]);
  let hours = playHours;
  if (hours == null && vanilla.playtimeTicks != null) hours = Math.round(num(vanilla.playtimeTicks) / 20 / 3600);
  return { name, uuid, rank, skins: skinUrls(uuid, name), registeredAt: auth.REGDATE || null, lastLoginAt: auth.LOGINDATE || null, balance, auraSkills: aura, hoursPlayed: hours, kills: vanilla.kills, deaths: vanilla.deaths, kd: kd(vanilla.kills, vanilla.deaths), blocksPlaced: vanilla.blocksPlaced, xpLevel: vanilla.xpLevel ?? null, inventory };
}

// Static site; explicit no-cache headers stop clients/proxies serving stale HTML.
app.use(express.static(__dirname, { etag: false, lastModified: false, maxAge: 0, setHeaders(res) { res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate"); } }));
app.get("/", (_req, res) => res.sendFile(path.join(__dirname, "index.html")));
app.get("/api/health", (_req, res) => res.json({ ok: true, service: "snoway-api" }));

function decodeEntities(value) {
  return String(value ?? "").replace(/&(?:amp|gt|lt|quot|apos|#39|#\d+|#x[\da-f]+);/gi, (entity) => {
    const named = { "&amp;": "&", "&gt;": ">", "&lt;": "<", "&quot;": '"', "&apos;": "'", "&#39;": "'" };
    const key = entity.toLowerCase();
    if (named[key] !== undefined) return named[key];
    if (key.startsWith("&#x")) return String.fromCodePoint(parseInt(key.slice(3, -1), 16));
    if (key.startsWith("&#")) return String.fromCodePoint(Number(key.slice(2, -1)));
    return entity;
  });
}
function cleanMotd(value) {
  let text = String(value ?? "");
  for (let i = 0; i < 3; i++) { const decoded = decodeEntities(text); if (decoded === text) break; text = decoded; }
  return text.replace(/[§&][0-9a-fk-or]/gi, "").replace(/\\u003[eE]/g, ">").replace(/\\u003[cC]/g, "<").replace(/\s+/g, " ").trim();
}

// Server's internal address is used only for querying. The frontend displays/copies play.snoway.hu.
app.get("/api/server-status", async (_req, res) => {
  try {
    const url = `https://api.mcsrvstat.us/3/${encodeURIComponent(MC_STATUS_HOST)}:${encodeURIComponent(MC_STATUS_PORT)}`;
    const response = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!response.ok) return res.status(502).json({ error: "A Minecraft státuszszolgáltatás nem válaszolt." });
    const data = await response.json();
    res.set("Cache-Control", "no-store").json({ online: Boolean(data.online), address: "play.snoway.hu", version: cleanMotd(data.version), software: cleanMotd(data.software), motd: { clean: (data.motd?.clean || data.motd?.raw || []).map(cleanMotd).filter(Boolean).slice(0, 3) }, players: { online: Number(data.players?.online || 0), max: Number(data.players?.max || 0) } });
  } catch (error) {
    console.error("Minecraft status:", error.message);
    res.status(502).json({ error: "Nem sikerült lekérni a Minecraft szerver állapotát." });
  }
});
app.get(["/logo.png", "/IMG_0219.png"], (_req, res) => res.sendFile(path.join(__dirname, "IMG_0219.png")));
app.post("/api/login", async (req, res) => {
  try {
    const username = cleanName(req.body?.username), password = String(req.body?.password || "");
    if (!username || !password) return res.status(400).json({ error: "Név és jelszó kell." });
    const auth = await findAuth(username);
    if (!auth || !verifyPassword(password, auth.HASH)) return res.status(401).json({ error: "Hibás név vagy jelszó." });
    res.json({ ok: true, player: await buildProfile(auth) });
  } catch (e) { console.error(e); res.status(500).json({ error: "Szerver hiba a belépésnél." }); }
});
app.get("/api/player/:name", async (req, res) => {
  try {
    const auth = await findAuth(req.params.name);
    if (!auth) return res.status(404).json({ error: "Nincs ilyen játékos." });
    res.json({ ok: true, player: await buildProfile(auth) });
  } catch (e) { console.error(e); res.status(500).json({ error: "Szerver hiba." }); }
});

const listenPort = Number(process.env.PORT || PORT);
app.listen(listenPort, "0.0.0.0", () => {
  console.log(`Snoway API listening on port ${listenPort}`);
  console.log(`Minecraft status target=${MC_STATUS_HOST}:${MC_STATUS_PORT}`);
});
