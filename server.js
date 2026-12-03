/**
 * Snoway Realms – web API
 * Login: s73_login.AUTH (LibreLogin-szerű)
 * Pénz: s73_economy.economy
 * Statok: s73_Nodayy (LuckPerms, AJLB AuraSkills, Plan, DataBridge)
 */

import express from "express";
import cors from "cors";
import mysql from "mysql2/promise";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import path from "path";
import fs from "fs/promises";
import { fileURLToPath } from "url";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const {
  DB_HOST = "127.0.0.1",
  DB_PORT = "3306",
  DB_USER = "root",
  DB_PASSWORD = "",
  DB_LOGIN = "s73_login",
  DB_ECONOMY = "s73_economy",
  DB_WORLD = "s73_Nodayy",
  AUTH_HASH = "sha256",
  ECONOMY_TABLE = "economy",
  ECONOMY_UUID_COL = "player_uuid",
  ECONOMY_BALANCE_COL = "balance",
  ECONOMY_NAME_COL = "",
  AURASKILLS_TABLE = "ajlb_auraskills_total",
  PLAN_USERS_TABLE = "plan_users",
  PLAN_SESSIONS_TABLE = "plan_sessions",
  PORT = "3001",
  CORS_ORIGIN = "*",
} = process.env;

const app = express();
app.use(express.json({ limit: "32kb" }));
app.use(
  cors({
    origin: CORS_ORIGIN === "*" ? true : CORS_ORIGIN.split(",").map((s) => s.trim()),
  })
);

function pool(database) {
  return mysql.createPool({
    host: DB_HOST,
    port: Number(DB_PORT),
    user: DB_USER,
    password: DB_PASSWORD,
    database,
    waitForConnections: true,
    connectionLimit: 5,
    timezone: "Z",
  });
}

const loginDb = pool(DB_LOGIN);
const economyDb = pool(DB_ECONOMY);
const worldDb = pool(DB_WORLD);

function cleanName(name) {
  return String(name || "")
    .trim()
    .slice(0, 16);
}

function verifyPassword(plain, hash) {
  if (!hash || !plain) return false;
  const h = String(hash);
  const mode = AUTH_HASH.toLowerCase();

  if (mode === "bcrypt" || h.startsWith("$2")) {
    try {
      return bcrypt.compareSync(plain, h);
    } catch {
      return false;
    }
  }

  // LibreLogin gyakran SHA-256 hex
  if (mode === "sha256") {
    const dig = crypto.createHash("sha256").update(plain, "utf8").digest("hex");
    return dig.toLowerCase() === h.toLowerCase();
  }

  // salted: hash$salt vagy salt$hash – próbáljuk a gyakori formátumokat
  if (mode === "sha256_salted" && h.includes("$")) {
    const [a, b] = h.split("$");
    const dig1 = crypto.createHash("sha256").update(a + plain, "utf8").digest("hex");
    const dig2 = crypto.createHash("sha256").update(plain + a, "utf8").digest("hex");
    const dig3 = crypto.createHash("sha256").update(plain + b, "utf8").digest("hex");
    return (
      dig1.toLowerCase() === b.toLowerCase() ||
      dig2.toLowerCase() === b.toLowerCase() ||
      dig3.toLowerCase() === a.toLowerCase()
    );
  }

  // fallback: raw sha256
  const dig = crypto.createHash("sha256").update(plain, "utf8").digest("hex");
  return dig.toLowerCase() === h.toLowerCase();
}

function skinUrls(uuid, name) {
  const id = (uuid || "").replace(/-/g, "");
  const n = encodeURIComponent(name || "Steve");
  return {
    avatar: id
      ? `https://mc-heads.net/avatar/${id}/128`
      : `https://mc-heads.net/avatar/${n}/128`,
    body: id
      ? `https://mc-heads.net/body/${id}/right`
      : `https://mc-heads.net/body/${n}/right`,
    bust: id
      ? `https://mc-heads.net/player/${id}/100`
      : `https://mc-heads.net/player/${n}/100`,
  };
}

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function kd(kills, deaths) {
  const k = num(kills);
  const d = num(deaths);
  if (d <= 0) return k <= 0 ? "0.00" : k.toFixed(2);
  return (k / d).toFixed(2);
}

function hoursFromMs(ms) {
  return Math.round(num(ms) / 3600000);
}

function hoursFromSeconds(s) {
  return Math.round(num(s) / 3600);
}

/** AUTH sor név alapján */
async function findAuth(nickname) {
  const name = cleanName(nickname);
  const lower = name.toLowerCase();
  const [rows] = await loginDb.query(
    `SELECT NICKNAME, LOWERCASENICKNAME, HASH, UUID, PREMIUMUUID, REGDATE, LOGINDATE
     FROM AUTH
     WHERE LOWERCASENICKNAME = ? OR NICKNAME = ?
     LIMIT 1`,
    [lower, name]
  );
  return rows[0] || null;
}

/** LuckPerms primary group */
async function getRank(uuid, username) {
  try {
    const [rows] = await worldDb.query(
      `SELECT primary_group, username, uuid
       FROM luckperms_players
       WHERE uuid = ? OR username = ?
       LIMIT 1`,
      [uuid, username]
    );
    if (rows[0]?.primary_group) return rows[0].primary_group;
  } catch (e) {
    console.warn("luckperms:", e.message);
  }
  return "default";
}

/** Economy egyenleg */
async function getBalance(uuid, name) {
  try {
    let sql, params;
    if (ECONOMY_NAME_COL) {
      sql = `SELECT \`${ECONOMY_BALANCE_COL}\` AS balance FROM \`${ECONOMY_TABLE}\`
             WHERE \`${ECONOMY_NAME_COL}\` = ? LIMIT 1`;
      params = [name];
    } else {
      sql = `SELECT \`${ECONOMY_BALANCE_COL}\` AS balance FROM \`${ECONOMY_TABLE}\`
             WHERE \`${ECONOMY_UUID_COL}\` = ? OR \`${ECONOMY_UUID_COL}\` = ? LIMIT 1`;
      const bare = (uuid || "").replace(/-/g, "");
      params = [uuid, bare];
    }
    const [rows] = await economyDb.query(sql, params);
    return num(rows[0]?.balance, 0);
  } catch (e) {
    console.warn("economy:", e.message);
    return null;
  }
}

/** AuraSkills – AJLeaderboards value */
async function getAuraSkills(name, uuid) {
  try {
    const [rows] = await worldDb.query(
      `SELECT value, namecache, displaynamecache
       FROM \`${AURASKILLS_TABLE}\`
       WHERE namecache = ? OR displaynamecache = ? OR id LIKE ?
       LIMIT 1`,
      [name, name, `%${(uuid || "").replace(/-/g, "")}%`]
    );
    if (rows[0]) return num(rows[0].value, 0);
  } catch (e) {
    console.warn("auraskills:", e.message);
  }
  return null;
}

/** Plan playtime (ms vagy sec – verziófüggő) */
async function getPlaytimeHours(uuid) {
  try {
    const [users] = await worldDb.query(
      `SELECT * FROM \`${PLAN_USERS_TABLE}\` WHERE uuid = ? LIMIT 1`,
      [uuid]
    );
    if (users[0]) {
      const u = users[0];
      if (u.playtime != null) {
        return num(u.playtime) > 1e9
          ? hoursFromMs(u.playtime)
          : hoursFromSeconds(u.playtime);
      }
    }
  } catch (e) {
    console.warn("plan users:", e.message);
  }

  try {
    const [sess] = await worldDb.query(
      `SELECT SUM(session_end - session_start) AS total
       FROM \`${PLAN_SESSIONS_TABLE}\`
       WHERE uuid = ? AND session_end > session_start`,
      [uuid]
    );
    if (sess[0]?.total) {
      const t = num(sess[0].total);
      return t > 1e9 ? hoursFromMs(t) : hoursFromSeconds(t);
    }
  } catch (e) {
    console.warn("plan sessions:", e.message);
  }
  return null;
}

/** DataBridge vanilla_stats_json – kills, deaths, blocks, playtime */
async function getVanillaStats(uuid) {
  const out = { kills: null, deaths: null, blocksPlaced: null, playtimeTicks: null };
  try {
    const [tables] = await worldDb.query(`SHOW TABLES LIKE 'databridge%sta%'`);
    const table = tables[0] ? Object.values(tables[0])[0] : "databridge_stats";
    const [rows] = await worldDb.query(
      `SELECT vanilla_stats_json, xp_level, xp_total FROM \`${table}\` WHERE uuid = ? LIMIT 1`,
      [uuid]
    );
    if (!rows[0]) return out;
    out.xpLevel = num(rows[0].xp_level, null);

    let stats = rows[0].vanilla_stats_json;
    if (typeof stats === "string") {
      try {
        stats = JSON.parse(stats);
      } catch {
        stats = null;
      }
    }
    if (!stats || typeof stats !== "object") return out;

    const pick = (...keys) => {
      for (const k of keys) {
        if (stats[k] != null) return num(stats[k]);
        if (stats["minecraft:custom"]?.[k] != null) return num(stats["minecraft:custom"][k]);
        if (stats.stats?.["minecraft:custom"]?.[k] != null)
          return num(stats.stats["minecraft:custom"][k]);
      }
      return null;
    };

    out.kills =
      pick("minecraft:player_kills", "player_kills", "PLAYER_KILLS", "mob_kills") ?? out.kills;
    out.deaths = pick("minecraft:deaths", "deaths", "DEATHS") ?? out.deaths;
    out.blocksPlaced = pick("minecraft:use_item", "blocks_placed", "PLACE_BLOCK") ?? out.blocksPlaced;
    out.playtimeTicks =
      pick("minecraft:play_time", "minecraft:play_one_minute", "play_time") ?? out.playtimeTicks;

    if (out.blocksPlaced == null && stats.stats?.["minecraft:used"]) {
      out.blocksPlaced = Object.values(stats.stats["minecraft:used"]).reduce((a, b) => a + num(b), 0);
    }
  } catch (e) {
    console.warn("vanilla stats:", e.message);
  }
  return out;
}

/** Inventory blob meta – darabszám, ha van */
async function getInventorySummary(uuid) {
  try {
    const [tables] = await worldDb.query(`SHOW TABLES LIKE 'databridge%inv%'`);
    const table = tables[0] ? Object.values(tables[0])[0] : "databridge_inventory";
    const [rows] = await worldDb.query(
      `SELECT inventory_blob, armor_blob, ender_chest_blob, last_updated
       FROM \`${table}\` WHERE uuid = ? LIMIT 1`,
      [uuid]
    );
    if (!rows[0]) return null;
    const inv = rows[0].inventory_blob;
    const size = inv ? (Buffer.isBuffer(inv) ? inv.length : String(inv).length) : 0;
    return {
      hasInventory: size > 0,
      inventoryBytes: size,
      lastUpdated: rows[0].last_updated || null,
      note: "Az inventory NBT blob – a web UI-ban skin + összesítő jelenik meg; tétel lista később.",
    };
  } catch (e) {
    console.warn("inventory:", e.message);
    return null;
  }
}

async function buildProfile(auth) {
  const name = auth.NICKNAME || auth.LOWERCASENICKNAME;
  const uuid = auth.UUID || auth.PREMIUMUUID || "";
  const skins = skinUrls(uuid, name);

  const [rank, balance, aura, playHours, vanilla, inventory] = await Promise.all([
    getRank(uuid, name),
    getBalance(uuid, name),
    getAuraSkills(name, uuid),
    getPlaytimeHours(uuid),
    getVanillaStats(uuid),
    getInventorySummary(uuid),
  ]);

  let hours = playHours;
  if (hours == null && vanilla.playtimeTicks != null) {
    hours = Math.round(num(vanilla.playtimeTicks) / 20 / 3600);
  }

  return {
    name,
    uuid,
    rank,
    skins,
    registeredAt: auth.REGDATE || null,
    lastLoginAt: auth.LOGINDATE || null,
    balance,
    auraSkills: aura,
    hoursPlayed: hours,
    kills: vanilla.kills,
    deaths: vanilla.deaths,
    kd: kd(vanilla.kills, vanilla.deaths),
    blocksPlaced: vanilla.blocksPlaced,
    xpLevel: vanilla.xpLevel ?? null,
    inventory,
  };
}

// --- Főoldal és statikus fájlok ---

app.get("/", async (_req, res, next) => {
  try {
    const html = await fs.readFile(path.join(__dirname, "index.html"), "utf8");
    const fixes = '<script src="/ui-fixes.js" defer></script>';
    res.type("html").send(html.replace("</body>", `${fixes}</body>`));
  } catch (error) {
    next(error);
  }
});

// Az új logónév és a korábbi fájlnév is működik, így a statikus oldalak sem törnek el.
app.get(["/logo.png", "/IMG_0219.png"], (_req, res) => {
  res.sendFile(path.join(__dirname, "IMG_0219.png"));
});

app.get("/favicon.svg", (_req, res) => {
  res.sendFile(path.join(__dirname, "favicon.svg"));
});

app.get("/ui-fixes.js", (_req, res) => {
  res.sendFile(path.join(__dirname, "ui-fixes.js"));
});

// --- API routes ---

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "snoway-api" });
});

/** POST /api/login { username, password } */
app.post("/api/login", async (req, res) => {
  try {
    const username = cleanName(req.body?.username);
    const password = String(req.body?.password || "");
    if (!username || !password) {
      return res.status(400).json({ error: "Név és jelszó kell." });
    }

    const auth = await findAuth(username);
    if (!auth || !verifyPassword(password, auth.HASH)) {
      return res.status(401).json({ error: "Hibás név vagy jelszó." });
    }

    const profile = await buildProfile(auth);
    res.json({ ok: true, player: profile });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Szerver hiba a belépésnél." });
  }
});

/** GET /api/player/:name – publikus profil jelszó nélkül */
app.get("/api/player/:name", async (req, res) => {
  try {
    const auth = await findAuth(req.params.name);
    if (!auth) return res.status(404).json({ error: "Nincs ilyen játékos." });
    const profile = await buildProfile(auth);
    res.json({ ok: true, player: profile });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Szerver hiba." });
  }
});

app.listen(Number(process.env.PORT || PORT), "0.0.0.0", () => {
  console.log(`Snoway API listening on port ${process.env.PORT || PORT}`);
  console.log(`Login DB=${DB_LOGIN} Economy=${DB_ECONOMY} World=${DB_WORLD}`);
});
