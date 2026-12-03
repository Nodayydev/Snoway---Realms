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
  PLAN_USERS_TABLE = "plan_users", PLAN_SESSIONS_TABLE = "plan_sessions",
  PORT = "3001", CORS_ORIGIN = "*",
  MC_STATUS_HOST = "158.180.230.142", MC_STATUS_PORT = "5450"
} = process.env;

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "32kb" }));
app.use(cors({ origin: CORS_ORIGIN === "*" ? true : CORS_ORIGIN.split(",").map(s => s.trim()) }));
app.use(express.static(__dirname, { etag: false, lastModified: false, maxAge: 0, setHeaders(res) { res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate"); } }));

function pool(database) {
  return mysql.createPool({ host: DB_HOST, port: Number(DB_PORT), user: DB_USER, password: DB_PASSWORD, database, waitForConnections: true, connectionLimit: 1, timezone: "Z" });
}

const loginDb = pool(DB_LOGIN);
const economyDb = pool(DB_ECONOMY);
const worldDb = pool(DB_WORLD);

function cleanName(name) { return String(name || "").trim().slice(0, 16); }
function num(value, fallback = 0) { const n = Number(value); return Number.isFinite(n) ? n : fallback; }
function nullableNum(value) { const n = Number(value); return Number.isFinite(n) ? n : null; }
function uuidVariants(uuid) {
  const clean = String(uuid || "").replace(/-/g, "").toLowerCase();
  if (!clean) return [""];
  return [...new Set([String(uuid || ""), clean])];
}

function verifyPassword(plain, hash) {
  if (!hash || !plain) return false;
  const h = String(hash), mode = AUTH_HASH.toLowerCase();
  if (mode === "bcrypt" || h.startsWith("$2")) {
    try { return bcrypt.compareSync(plain, h); } catch { return false; }
  }
  if (mode === "sha256_salted" && h.includes("$")) {
    const [a, b] = h.split("$");
    const digest = value => crypto.createHash("sha256").update(value, "utf8").digest("hex").toLowerCase();
    return digest(a + plain) === b.toLowerCase() || digest(plain + a) === b.toLowerCase() || digest(plain + b) === a.toLowerCase();
  }
  return crypto.createHash("sha256").update(plain, "utf8").digest("hex").toLowerCase() === h.toLowerCase();
}

function skinUrls(uuid, name) {
  const id = String(uuid || "").replace(/-/g, "");
  const encodedName = encodeURIComponent(name || "Steve");
  return {
    avatar: id ? `https://mc-heads.net/avatar/${id}/128` : `https://mc-heads.net/avatar/${encodedName}/128`,
    body: id ? `https://mc-heads.net/body/${id}/right` : `https://mc-heads.net/body/${encodedName}/right`
  };
}

async function findAuth(nickname) {
  const name = cleanName(nickname), lower = name.toLowerCase();
  const [rows] = await loginDb.query(
    `SELECT NICKNAME, LOWERCASENICKNAME, HASH, UUID, PREMIUMUUID, REGDATE, LOGINDATE
     FROM AUTH WHERE LOWERCASENICKNAME = ? OR NICKNAME = ? LIMIT 1`,
    [lower, name]
  );
  return rows[0] || null;
}

async function getRank(uuid, username) {
  try {
    const variants = uuidVariants(uuid);
    const [rows] = await worldDb.query(
      `SELECT primary_group, username, uuid FROM luckperms_players
       WHERE uuid IN (?, ?) OR username = ? LIMIT 1`,
      [variants[0], variants[1] || variants[0], username]
    );
    if (rows[0]?.primary_group) return rows[0].primary_group;
  } catch (error) { console.warn("luckperms:", error.message); }
  return "default";
}

async function getBalance(uuid, name) {
  const variants = uuidVariants(uuid);
  for (const db of [economyDb, worldDb]) {
    try {
      const [rows] = await db.query(
        `SELECT value AS balance FROM ajlb_vault_eco_balance
         WHERE id IN (?, ?) LIMIT 1`,
        [variants[0], variants[1] || variants[0]]
      );
      if (rows[0]) return num(rows[0].balance, 0);
    } catch (error) { /* The table may belong to the other database. */ }
  }

  try {
    let sql, params;
    if (ECONOMY_NAME_COL) {
      sql = `SELECT \`${ECONOMY_BALANCE_COL}\` AS balance FROM \`${ECONOMY_TABLE}\` WHERE \`${ECONOMY_NAME_COL}\` = ? LIMIT 1`;
      params = [name];
    } else {
      sql = `SELECT \`${ECONOMY_BALANCE_COL}\` AS balance FROM \`${ECONOMY_TABLE}\` WHERE \`${ECONOMY_UUID_COL}\` IN (?, ?) LIMIT 1`;
      params = [variants[0], variants[1] || variants[0]];
    }
    const [rows] = await economyDb.query(sql, params);
    return rows[0] ? num(rows[0].balance, 0) : null;
  } catch (error) {
    console.warn("economy:", error.message);
    return null;
  }
}

async function getAuraSkills(uuid) {
  try {
    const variants = uuidVariants(uuid);
    const [users] = await worldDb.query(
      `SELECT user_id, player_uuid, mana, last_updated FROM auraskills_users
       WHERE REPLACE(LOWER(player_uuid), '-', '') IN (?, ?) LIMIT 1`,
      [variants[1] || variants[0].replace(/-/g, ""), variants[0].replace(/-/g, "")]
    );
    if (!users[0]) return null;

    const [levels] = await worldDb.query(
      `SELECT skill_name, skill_level, skill_xp
       FROM auraskills_skill_levels WHERE user_id = ?`,
      [users[0].user_id]
    );

    const totalLevel = levels.reduce((sum, row) => sum + num(row.skill_level), 0);
    const totalXp = levels.reduce((sum, row) => sum + num(row.skill_xp), 0);
    const maxLevel = levels.reduce((max, row) => Math.max(max, num(row.skill_level)), 0);

    return {
      mana: nullableNum(users[0].mana),
      totalLevel,
      totalXp,
      maxLevel,
      skills: levels.map(row => ({ name: row.skill_name, level: num(row.skill_level), xp: num(row.skill_xp) })),
      lastUpdated: users[0].last_updated || null
    };
  } catch (error) {
    console.warn("auraskills:", error.message);
    return null;
  }
}

async function getPlaytimeHours(uuid) {
  const variants = uuidVariants(uuid);
  try {
    const [rows] = await worldDb.query(
      `SELECT value, hourly_lasttotal, daily_lasttotal, weekly_lasttotal,
              monthly_lasttotal, yearly_lasttotal
       FROM ajlb_statistic_hours_played
       WHERE id IN (?, ?) LIMIT 1`,
      [variants[0], variants[1] || variants[0]]
    );
    if (rows[0]?.value != null) return num(rows[0].value);
  } catch (error) {
    console.warn("hours played:", error.message);
  }

  try {
    const [users] = await worldDb.query(`SELECT * FROM \`${PLAN_USERS_TABLE}\` WHERE uuid IN (?, ?) LIMIT 1`, [variants[0], variants[1] || variants[0]]);
    if (users[0]?.playtime != null) {
      const raw = num(users[0].playtime);
      return raw > 1e9 ? Math.round(raw / 3600000) : Math.round(raw / 3600);
    }
  } catch (error) { console.warn("plan users:", error.message); }

  try {
    const [sessions] = await worldDb.query(
      `SELECT SUM(session_end - session_start) AS total FROM \`${PLAN_SESSIONS_TABLE}\`
       WHERE uuid IN (?, ?) AND session_end > session_start`,
      [variants[0], variants[1] || variants[0]]
    );
    if (sessions[0]?.total != null) return Math.round(num(sessions[0].total) / 3600000);
  } catch (error) { console.warn("plan sessions:", error.message); }
  return null;
}

async function getKillsAndDeaths(uuid) {
  const out = { kills: null, deaths: null };
  const variants = uuidVariants(uuid);
  try {
    const [kills] = await worldDb.query(`SELECT value FROM ajlb_statistic_player_kills WHERE id IN (?, ?) LIMIT 1`, [variants[0], variants[1] || variants[0]]);
    if (kills[0]) out.kills = num(kills[0].value);
  } catch (error) { console.warn("kills:", error.message); }
  try {
    const [deaths] = await worldDb.query(`SELECT value FROM ajlb_statistic_deaths WHERE id IN (?, ?) LIMIT 1`, [variants[0], variants[1] || variants[0]]);
    if (deaths[0]) out.deaths = num(deaths[0].value);
  } catch (error) { console.warn("deaths:", error.message); }
  return out;
}

async function getVanillaStats(uuid) {
  const out = { kills: null, deaths: null, blocksPlaced: null, playtimeTicks: null, xpLevel: null };
  const variants = uuidVariants(uuid);
  try {
    const [tables] = await worldDb.query(`SHOW TABLES LIKE 'databridge%stat%'`);
    const table = tables[0] ? Object.values(tables[0])[0] : null;
    if (!table) return out;
    const [rows] = await worldDb.query(`SELECT * FROM \`${table}\` WHERE uuid IN (?, ?) LIMIT 1`, [variants[0], variants[1] || variants[0]]);
    if (!rows[0]) return out;
    const row = rows[0];
    out.xpLevel = nullableNum(row.xp_level);

    let stats = row.vanilla_stats_json;
    if (typeof stats === "string") { try { stats = JSON.parse(stats); } catch { stats = null; } }
    if (!stats || typeof stats !== "object") return out;

    const pick = (...keys) => {
      for (const key of keys) {
        if (stats[key] != null) return num(stats[key]);
        if (stats["minecraft:custom"]?.[key] != null) return num(stats["minecraft:custom"][key]);
        if (stats.stats?.["minecraft:custom"]?.[key] != null) return num(stats.stats["minecraft:custom"][key]);
      }
      return null;
    };
    out.kills = pick("minecraft:player_kills", "player_kills", "PLAYER_KILLS", "mob_kills");
    out.deaths = pick("minecraft:deaths", "deaths", "DEATHS");
    out.blocksPlaced = pick("minecraft:use_item", "blocks_placed", "PLACE_BLOCK");
    out.playtimeTicks = pick("minecraft:play_time", "minecraft:play_one_minute", "play_time");
  } catch (error) { console.warn("vanilla stats:", error.message); }
  return out;
}

async function getInventorySummary(uuid) {
  const variants = uuidVariants(uuid);
  try {
    const [tables] = await worldDb.query(`SHOW TABLES LIKE 'databridge%inv%'`);
    const table = tables[0] ? Object.values(tables[0])[0] : null;
    if (!table) return null;
    const [rows] = await worldDb.query(`SELECT * FROM \`${table}\` WHERE uuid IN (?, ?) LIMIT 1`, [variants[0], variants[1] || variants[0]]);
    if (!rows[0]) return null;

    const row = rows[0];
    const blobs = [row.inventory_blob, row.armor_blob, row.ender_chest_blob].filter(Boolean);
    const size = blobs.reduce((sum, blob) => sum + (Buffer.isBuffer(blob) ? blob.length : String(blob).length), 0);
    return { hasInventory: size > 0, inventoryBytes: size, lastUpdated: row.last_updated || null };
  } catch (error) {
    console.warn("inventory:", error.message);
    return null;
  }
}

async function buildProfile(auth) {
  const name = auth.NICKNAME || auth.LOWERCASENICKNAME;
  const uuid = auth.UUID || auth.PREMIUMUUID || "";
  const [rank, balance, aura, playHours, counters, vanilla, inventory] = await Promise.all([
    getRank(uuid, name), getBalance(uuid, name), getAuraSkills(uuid), getPlaytimeHours(uuid),
    getKillsAndDeaths(uuid), getVanillaStats(uuid), getInventorySummary(uuid)
  ]);

  const kills = counters.kills != null ? counters.kills : vanilla.kills;
  const deaths = counters.deaths != null ? counters.deaths : vanilla.deaths;
  const k = num(kills, 0), d = num(deaths, 0);

  let hours = playHours;
  if (hours == null && vanilla.playtimeTicks != null) hours = Math.round(num(vanilla.playtimeTicks) / 20 / 3600);

  return {
    name, uuid, rank, skins: skinUrls(uuid, name), registeredAt: auth.REGDATE || null,
    lastLoginAt: auth.LOGINDATE || null, balance, auraSkills: aura,
    hoursPlayed: hours, kills: kills ?? null, deaths: deaths ?? null,
    kd: d <= 0 ? (k <= 0 ? "0.00" : k.toFixed(2)) : (k / d).toFixed(2),
    xpLevel: vanilla.xpLevel, blocksPlaced: vanilla.blocksPlaced, inventory
  };
}

app.get("/", (_req, res) => res.sendFile(path.join(__dirname, "index.html")));
app.get("/api/health", (_req, res) => res.json({ ok: true, service: "snoway-api" }));

function decodeEntities(value) {
  return String(value ?? "").replace(/&(?:amp|gt|lt|quot|apos|#39|#\d+|#x[\da-f]+);/gi, entity => {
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
  for (let i = 0; i < 3; i++) {
    const decoded = decodeEntities(text);
    if (decoded === text) break;
    text = decoded;
  }
  return text.replace(/[§&][0-9a-fk-or]/gi, "").replace(/\u003[eE]/g, ">").replace(/\u003[cC]/g, "<").replace(/\s+/g, " ").trim();
}

app.get("/api/server-status", async (_req, res) => {
  try {
    const url = `https://api.mcsrvstat.us/3/${encodeURIComponent(MC_STATUS_HOST)}:${encodeURIComponent(MC_STATUS_PORT)}`;
    const response = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!response.ok) return res.status(502).json({ error: "A Minecraft státuszszolgáltatás nem válaszolt." });
    const data = await response.json();
    res.set("Cache-Control", "no-store").json({
      online: Boolean(data.online), address: "play.snoway.hu", version: cleanMotd(data.version),
      software: cleanMotd(data.software), motd: { clean: Array.isArray(data.motd?.clean) ? data.motd.clean : [] },
      players: { online: num(data.players?.online), max: num(data.players?.max) }
    });
  } catch (error) {
    console.error("Minecraft status:", error.message);
    res.status(502).json({ error: "Nem sikerült lekérni a Minecraft szerver állapotát." });
  }
});

app.get(["/logo.png", "/IMG_0219.png"], (_req, res) => res.sendFile(path.join(__dirname, "IMG_0219.png")));

app.post("/api/login", async (req, res) => {
  try {
    const username = cleanName(req.body?.username);
    const password = String(req.body?.password || "");
    if (!username || !password) return res.status(400).json({ error: "Név és jelszó kell." });
    const auth = await findAuth(username);
    if (!auth || !verifyPassword(password, auth.HASH)) return res.status(401).json({ error: "Hibás név vagy jelszó." });
    res.json({ ok: true, player: await buildProfile(auth) });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Szerver hiba a belépésnél." });
  }
});

app.get("/api/player/:name", async (req, res) => {
  try {
    const auth = await findAuth(req.params.name);
    if (!auth) return res.status(404).json({ error: "Nincs ilyen játékos." });
    res.json({ ok: true, player: await buildProfile(auth) });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Szerver hiba." });
  }
});

const listenPort = Number(process.env.PORT || PORT);
app.listen(listenPort, "0.0.0.0", () => {
  console.log(`Snoway API listening on port ${listenPort}`);
  console.log(`Minecraft status target=${MC_STATUS_HOST}:${MC_STATUS_PORT}`);
});
