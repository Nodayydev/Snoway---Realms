import zlib from "node:zlib";
import { config } from "./config.js";
import { economyDb, loginDb, worldDb, escapeId } from "./db.js";

const t = config.tables;

function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function nullableNum(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function normalizeUuidClean(uuid) {
  const clean = String(uuid || "").replace(/-/g, "").toLowerCase().trim();
  return /^[0-9a-f]{32}$/.test(clean) ? clean : "";
}

function formatDashedUuid(clean) {
  if (!/^[0-9a-f]{32}$/.test(clean)) return clean;
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20)}`;
}

function uuidPair(uuid) {
  const raw = String(uuid || "").trim();
  const clean = normalizeUuidClean(raw) || raw.replace(/-/g, "").toLowerCase();
  const dashed = clean.length === 32 ? formatDashedUuid(clean) : raw;
  return [dashed || clean, clean || dashed];
}

function expandUuidVariants(uuids) {
  const set = new Set();
  for (const u of uuids) {
    if (!u) continue;
    const raw = String(u).trim().toLowerCase();
    if (raw) set.add(raw);
    const clean = normalizeUuidClean(raw);
    if (clean) {
      set.add(clean);
      set.add(formatDashedUuid(clean));
    }
  }
  return [...set];
}

async function collectAllPlayerUuids(initialUuids, username) {
  const collected = new Set();
  for (const u of initialUuids) {
    const clean = normalizeUuidClean(u);
    if (clean) collected.add(clean);
  }
  const lower = String(username || "").trim().toLowerCase();
  if (!lower) return [...collected];

  try {
    const authTable = escapeId(t.auth || "AUTH");
    const [cols] = await loginDb.query(`SHOW COLUMNS FROM ${authTable}`);
    const colNames = cols.map(c => String(c.Field).toLowerCase());
    const nameCol = ["lowercasenickname", "nickname", "username", "realname", "name"].find(c => colNames.includes(c));
    if (nameCol) {
      const [rows] = await loginDb.query(
        `SELECT * FROM ${authTable} WHERE LOWER(${escapeId(nameCol)}) = ? LIMIT 2`,
        [lower]
      );
      for (const r of rows || []) {
        for (const k of ["UUID", "uuid", "PREMIUMUUID", "premiumuuid"]) {
          const c = normalizeUuidClean(r[k]);
          if (c) collected.add(c);
        }
      }
    }
  } catch { /* ignore */ }

  try {
    const [rows] = await worldDb.query(
      "SELECT uuid FROM luckperms_players WHERE LOWER(username) = ? LIMIT 3",
      [lower]
    );
    for (const r of rows || []) {
      const c = normalizeUuidClean(r.uuid);
      if (c) collected.add(c);
    }
  } catch { /* ignore */ }

  try {
    const [rows] = await worldDb.query(
      "SELECT uuid, skin_identifier FROM sr_players WHERE LOWER(last_known_name) = ? LIMIT 3",
      [lower]
    );
    for (const r of rows || []) {
      const c1 = normalizeUuidClean(r.uuid);
      const c2 = normalizeUuidClean(r.skin_identifier);
      if (c1) collected.add(c1);
      if (c2) collected.add(c2);
    }
  } catch { /* ignore */ }

  return [...collected];
}

function warn(scope, error) {
  console.warn(`[profil] ${scope}: ${error.message}`);
}

function extractTextureInfoFromBase64(val) {
  if (!val) return null;
  try {
    const decoded = Buffer.from(String(val), "base64").toString("utf8");
    const parsed = JSON.parse(decoded);
    const url = parsed?.textures?.SKIN?.url || "";
    const match = url.match(/texture\/([0-9a-f]{32,64})$/i);
    const model = parsed?.textures?.SKIN?.metadata?.model || "default";
    return {
      url: url ? url.replace(/^http:\/\//i, "https://") : null,
      hash: match ? match[1].toLowerCase() : null,
      model: String(model).toLowerCase() === "slim" ? "slim" : "classic",
      profileName: parsed?.profileName || null,
      profileId: parsed?.profileId ? String(parsed.profileId).replace(/-/g, "").toLowerCase() : null
    };
  } catch {
    return null;
  }
}

async function resolveSkinData(uuid, username) {
  const [, clean] = uuidPair(uuid);
  const nameLower = String(username || "").toLowerCase();

  const candidateDbs = [
    { pool: worldDb, label: "world" },
    { pool: loginDb, label: "login" }
  ];

  let skinIdentifier = null;
  let textureUrl = null;
  let skinModel = "classic";
  let profileId = null;
  let profileName = null;

  for (const { pool, label } of candidateDbs) {
    try {
      const [tables] = await pool.query("SHOW TABLES LIKE 'sr_players'");
      if (tables.length > 0) {
        const [cols] = await pool.query("SHOW COLUMNS FROM `sr_players`");
        const colNames = cols.map(c => String(c.Field).toLowerCase());
        const whereParts = [];
        const params = [];

        if (colNames.includes("uuid")) {
          whereParts.push("REPLACE(LOWER(`uuid`), '-', '') = ?");
          params.push(clean);
        }
        if (colNames.includes("last_known_name")) {
          whereParts.push("LOWER(`last_known_name`) = ?");
          params.push(nameLower);
        } else if (colNames.includes("nickname")) {
          whereParts.push("LOWER(`nickname`) = ?");
          params.push(nameLower);
        }

        if (whereParts.length > 0) {
          const [rows] = await pool.query(
            `SELECT * FROM \`sr_players\` WHERE ${whereParts.join(" OR ")} LIMIT 1`,
            params
          );
          const row = rows[0];
          if (row) {
            const rawId = String(row.skin_identifier || row.skin_uuid || "").trim();
            if (rawId && !rawId.toLowerCase().startsWith("custom:") && !rawId.toLowerCase().startsWith("url:")) {
              skinIdentifier = rawId;
            }
            if (String(row.skin_variant || "").toLowerCase() === "slim") {
              skinModel = "slim";
            }
          }
        }
      }
    } catch (error) {
      warn(`skinsrestorer-players(${label})`, error);
    }
  }

  for (const { pool, label } of candidateDbs) {
    try {
      const [tables] = await pool.query("SHOW TABLES LIKE 'sr_player_skins'");
      if (tables.length > 0) {
        const [cols] = await pool.query("SHOW COLUMNS FROM `sr_player_skins`");
        const colNames = cols.map(c => String(c.Field).toLowerCase());
        const whereParts = [];
        const params = [];

        if (colNames.includes("uuid")) {
          whereParts.push("REPLACE(LOWER(`uuid`), '-', '') = ?");
          params.push(clean);
        }
        if (colNames.includes("last_known_name")) {
          whereParts.push("LOWER(`last_known_name`) = ?");
          params.push(nameLower);
        }

        if (whereParts.length > 0) {
          const [rows] = await pool.query(
            `SELECT * FROM \`sr_player_skins\` WHERE ${whereParts.join(" OR ")} LIMIT 1`,
            params
          );
          const row = rows[0];
          if (row) {
            const info = extractTextureInfoFromBase64(row.value);
            if (info) {
              if (info.url) textureUrl = info.url;
              if (info.model) skinModel = info.model;
              profileId = info.profileId;
              profileName = info.profileName;
            }
            if (!skinIdentifier) {
              const directId = String(row.skin_identifier || row.skin_uuid || "").trim();
              if (directId && !directId.toLowerCase().startsWith("custom:") && !directId.toLowerCase().startsWith("url:")) {
                skinIdentifier = directId;
              }
            }
            break;
          }
        }
      }
    } catch (error) {
      warn(`skinsrestorer-skins(${label})`, error);
    }
  }

  const cleanSkinId = skinIdentifier ? skinIdentifier.replace(/-/g, "").toLowerCase() : "";
  let key = username || "Steve";
  if (/^[0-9a-f]{32}$/i.test(cleanSkinId)) {
    key = cleanSkinId;
  } else if (skinIdentifier) {
    key = skinIdentifier;
  } else if (profileId && /^[0-9a-f]{32}$/i.test(profileId)) {
    key = profileId;
  } else if (profileName) {
    key = profileName;
  } else if (/^[0-9a-f]{32}$/i.test(clean)) {
    key = clean;
  }

  return { key, textureUrl, model: skinModel };
}

export function skinUrls(skinInput, textureUrl = null, model = "classic") {
  const isObj = typeof skinInput === "object" && skinInput !== null;
  const skinKey = isObj ? skinInput.key : skinInput;
  const resolvedTexture = isObj ? skinInput.textureUrl : textureUrl;
  const resolvedModel = isObj ? (skinInput.model || "classic") : model;
  const safeKey = encodeURIComponent(String(skinKey || "Steve"));
  return {
    avatar: `https://mc-heads.net/avatar/${safeKey}/128`,
    body: `https://mc-heads.net/body/${safeKey}/right`,
    texture: resolvedTexture || null,
    model: resolvedModel
  };
}

function stripMiniMessageTags(str) {
  return String(str || "")
    .replace(/<[^>]+>/g, "")
    .replace(/[&§][0-9a-fk-orx]/gi, "")
    .trim();
}

async function getRank(uuid, username) {
  const [a, b] = uuidPair(uuid);
  const [, clean] = [a, b];
  const nameLower = String(username || "").toLowerCase();
  let group = "default";
  let prefix = "";

  try {
    const [rows] = await worldDb.query(
      `SELECT primary_group FROM luckperms_players
       WHERE REPLACE(LOWER(uuid), '-', '') = ? OR LOWER(username) = ? LIMIT 1`,
      [clean, nameLower]
    );
    if (rows[0]?.primary_group) {
      group = String(rows[0].primary_group);
    }
  } catch (error) {
    warn("luckperms-players", error);
  }

  try {
    const [permRows] = await worldDb.query(
      `SELECT permission, expiry
       FROM luckperms_user_permissions
       WHERE REPLACE(LOWER(uuid), '-', '') = ?`,
      [clean]
    );

    const nowSec = Math.floor(Date.now() / 1000);
    const activePerms = (permRows || []).filter(r => {
      const exp = Number(r.expiry || 0);
      return exp === 0 || exp > nowSec;
    });

    if (group === "default") {
      const grpPerm = activePerms.find(r => /^group\./i.test(String(r.permission || "")));
      if (grpPerm) {
        group = String(grpPerm.permission).replace(/^group\./i, "").trim() || group;
      }
    }

    const prefixPerms = activePerms
      .map(r => String(r.permission || ""))
      .filter(p => /^prefix\./i.test(p))
      .map(p => {
        const m = p.match(/^prefix\.(-?\d+)\.(.+)$/i);
        return {
          weight: m ? Number(m[1]) : 0,
          value: m ? m[2] : p.replace(/^prefix\./i, "")
        };
      })
      .sort((x, y) => y.weight - x.weight);

    if (prefixPerms[0]?.value) {
      prefix = String(prefixPerms[0].value).trim();
    }
  } catch (error) {
    warn("luckperms-user-perms", error);
  }

  if (!prefix && group) {
    try {
      const [grpPermRows] = await worldDb.query(
        `SELECT permission, expiry
         FROM luckperms_group_permissions
         WHERE LOWER(name) = ?`,
        [group.toLowerCase()]
      );
      const nowSec = Math.floor(Date.now() / 1000);
      const prefixPerms = (grpPermRows || [])
        .filter(r => {
          const exp = Number(r.expiry || 0);
          return exp === 0 || exp > nowSec;
        })
        .map(r => String(r.permission || ""))
        .filter(p => /^prefix\./i.test(p))
        .map(p => {
          const m = p.match(/^prefix\.(-?\d+)\.(.+)$/i);
          return {
            weight: m ? Number(m[1]) : 0,
            value: m ? m[2] : p.replace(/^prefix\./i, "")
          };
        })
        .sort((x, y) => y.weight - x.weight);

      if (prefixPerms[0]?.value) {
        prefix = String(prefixPerms[0].value).trim();
      }
    } catch (error) {
      warn("luckperms-group-perms", error);
    }
  }

  const rawDisplay = prefix || group;
  const plain = stripMiniMessageTags(rawDisplay) || group;

  return {
    name: plain,
    group,
    raw: rawDisplay
  };
}

async function getBalance(uuids, name) {
  const variants = expandUuidVariants(uuids);
  if (variants.length) {
    const placeholders = variants.map(() => "?").join(", ");
    try {
      const [rows] = await worldDb.query(
        `SELECT value AS balance FROM ajlb_vault_eco_balance WHERE LOWER(id) IN (${placeholders}) ORDER BY value DESC LIMIT 1`,
        variants
      );
      if (rows[0]) return num(rows[0].balance, 0);
    } catch { /* ignore */ }
  }

  try {
    const balanceCol = escapeId(t.economyBalanceCol);
    const table = escapeId(t.economy);
    if (t.economyNameCol) {
      const [rows] = await economyDb.query(
        `SELECT ${balanceCol} AS balance FROM ${table} WHERE LOWER(${escapeId(t.economyNameCol)}) = ? LIMIT 1`,
        [String(name || "").toLowerCase()]
      );
      if (rows[0]) return num(rows[0].balance, 0);
    }
    if (variants.length && t.economyUuidCol) {
      const placeholders = variants.map(() => "?").join(", ");
      const [rows] = await economyDb.query(
        `SELECT ${balanceCol} AS balance FROM ${table} WHERE LOWER(${escapeId(t.economyUuidCol)}) IN (${placeholders}) LIMIT 1`,
        variants
      );
      if (rows[0]) return num(rows[0].balance, 0);
    }
  } catch (error) {
    warn("economy", error);
  }

  // Auto-discover economy table across worldDb and loginDb
  for (const pool of [worldDb, loginDb]) {
    try {
      const [tables] = await pool.query("SHOW TABLES");
      for (const tblRow of tables || []) {
        const tblName = String(Object.values(tblRow)[0]);
        if (!/(eco|bal|money|coin|point|vault|bank|currency|user|player)/i.test(tblName)) continue;
        if (/^(ajlb_|luckperms_|auraskills_|sr_|databridge_|plan_|auth$)/i.test(tblName)) continue;
        const [cols] = await pool.query(`SHOW COLUMNS FROM ${escapeId(tblName)}`);
        const colNames = cols.map(c => String(c.Field).toLowerCase());
        const balCol = ["balance", "money", "coins", "points", "amount", "value"].find(c => colNames.includes(c));
        if (!balCol) continue;
        const nameCol = ["username", "player_name", "nickname", "name", "player", "last_known_name"].find(c => colNames.includes(c));
        if (nameCol) {
          const [rows] = await pool.query(
            `SELECT ${escapeId(balCol)} AS balance FROM ${escapeId(tblName)} WHERE LOWER(${escapeId(nameCol)}) = ? LIMIT 1`,
            [String(name || "").toLowerCase()]
          );
          if (rows[0] && rows[0].balance != null) return num(rows[0].balance, 0);
        }
        const uuidCol = ["uuid", "player_uuid", "id"].find(c => colNames.includes(c));
        if (uuidCol && variants.length) {
          const placeholders = variants.map(() => "?").join(", ");
          const [rows] = await pool.query(
            `SELECT ${escapeId(balCol)} AS balance FROM ${escapeId(tblName)} WHERE LOWER(${escapeId(uuidCol)}) IN (${placeholders}) LIMIT 1`,
            variants
          );
          if (rows[0] && rows[0].balance != null) return num(rows[0].balance, 0);
        }
      }
    } catch { /* ignore */ }
  }

  return null;
}

async function getAuraSkills(uuid) {
  try {
    const [, clean] = uuidPair(uuid);
    const [users] = await worldDb.query(
      `SELECT user_id, mana, last_updated FROM auraskills_users
       WHERE REPLACE(LOWER(player_uuid), '-', '') = ? LIMIT 1`,
      [clean]
    );
    if (!users[0]) return null;

    const [levels] = await worldDb.query(
      "SELECT skill_name, skill_level, skill_xp FROM auraskills_skill_levels WHERE user_id = ?",
      [users[0].user_id]
    );

    return {
      mana: nullableNum(users[0].mana),
      totalLevel: levels.reduce((sum, row) => sum + num(row.skill_level), 0),
      totalXp: levels.reduce((sum, row) => sum + num(row.skill_xp), 0),
      maxLevel: levels.reduce((max, row) => Math.max(max, num(row.skill_level)), 0),
      skills: levels.map(row => ({ name: String(row.skill_name), level: num(row.skill_level), xp: num(row.skill_xp) })),
      lastUpdated: users[0].last_updated || null
    };
  } catch (error) {
    warn("auraskills", error);
    return null;
  }
}

async function getPlaytimeHours(uuid) {
  const [a, b] = uuidPair(uuid);
  try {
    const [rows] = await worldDb.query(
      "SELECT value FROM ajlb_statistic_hours_played WHERE id IN (?, ?) LIMIT 1",
      [a, b]
    );
    if (rows[0]?.value != null) return num(rows[0].value);
  } catch (error) { warn("hours played", error); }

  try {
    const [users] = await worldDb.query(
      `SELECT * FROM ${escapeId(t.planUsers)} WHERE uuid IN (?, ?) LIMIT 1`,
      [a, b]
    );
    if (users[0]?.playtime != null) {
      const raw = num(users[0].playtime);
      return raw > 1e9 ? Math.round(raw / 3_600_000) : Math.round(raw / 3600);
    }
  } catch (error) { warn("plan users", error); }

  try {
    const [sessions] = await worldDb.query(
      `SELECT SUM(session_end - session_start) AS total FROM ${escapeId(t.planSessions)}
       WHERE uuid IN (?, ?) AND session_end > session_start`,
      [a, b]
    );
    if (sessions[0]?.total != null) return Math.round(num(sessions[0].total) / 3_600_000);
  } catch (error) { warn("plan sessions", error); }
  return null;
}

async function getKillsAndDeaths(uuid) {
  const out = { kills: null, deaths: null };
  const [a, b] = uuidPair(uuid);
  try {
    const [rows] = await worldDb.query("SELECT value FROM ajlb_statistic_player_kills WHERE id IN (?, ?) LIMIT 1", [a, b]);
    if (rows[0]) out.kills = num(rows[0].value);
  } catch (error) { warn("kills", error); }
  try {
    const [rows] = await worldDb.query("SELECT value FROM ajlb_statistic_deaths WHERE id IN (?, ?) LIMIT 1", [a, b]);
    if (rows[0]) out.deaths = num(rows[0].value);
  } catch (error) { warn("deaths", error); }
  return out;
}

const tableCache = new Map();
const dbPools = [
  { name: "world", pool: worldDb },
  { name: "login", pool: loginDb },
  { name: "economy", pool: economyDb }
];

async function findAllTablesAcrossDbs(pattern) {
  const key = `list:${pattern}`;
  if (tableCache.has(key)) return tableCache.get(key);
  const matches = [];
  for (const entry of dbPools) {
    try {
      const [tables] = await entry.pool.query("SHOW TABLES LIKE ?", [pattern]);
      for (const tRow of tables || []) {
        matches.push({ dbName: entry.name, pool: entry.pool, table: String(Object.values(tRow)[0]) });
      }
    } catch { /* ignore */ }
  }
  tableCache.set(key, matches);
  return matches;
}

async function findTableAcrossDbs(pattern) {
  const matches = await findAllTablesAcrossDbs(pattern);
  if (!matches.length) return null;
  // Prefer exact/non-gamemode inventory table if multiple match
  const preferred = matches.find(m => m.table.toLowerCase() === "databridge_inventories")
    || matches.find(m => !m.table.toLowerCase().includes("gamemode"))
    || matches[0];
  return preferred;
}

async function findTable(pattern) {
  const found = await findTableAcrossDbs(pattern);
  return found ? found.table : null;
}

async function getMineBlockPlaced(uuids, username) {
  const cleans = uuids.map(normalizeUuidClean).filter(Boolean);
  const variants = expandUuidVariants(uuids);
  try {
    const found = await findTableAcrossDbs("mb_blocks");
    if (found && cleans.length) {
      const { pool: db, table } = found;
      const [cols] = await db.query(`SHOW COLUMNS FROM ${escapeId(table)}`);
      const colNames = cols.map(c => String(c.Field).toLowerCase());
      const ownerCol = ["owner", "uuid", "player_uuid", "creator_uuid"].find(c => colNames.includes(c));
      if (ownerCol) {
        const ph = cleans.map(() => "?").join(", ");
        const [rows] = await db.query(
          `SELECT COUNT(*) AS total FROM ${escapeId(table)} WHERE REPLACE(LOWER(${escapeId(ownerCol)}), '-', '') IN (${ph})`,
          cleans
        );
        if (rows[0]?.total != null) return num(rows[0].total, 0);
      }
    }

    let fallbackTbl = await findTableAcrossDbs("mb_blocks").then(r => r || findTableAcrossDbs("%mineblock%"));
    if (!fallbackTbl) fallbackTbl = await findTableAcrossDbs("%block%placed%");
    if (!fallbackTbl) fallbackTbl = await findTableAcrossDbs("%placed%block%");
    if (!fallbackTbl) {
      const ajlb = await findTableAcrossDbs("ajlb_%place%");
      if (ajlb && variants.length) {
        const ph = variants.map(() => "?").join(", ");
        const [rows] = await ajlb.pool.query(
          `SELECT value FROM ${escapeId(ajlb.table)} WHERE LOWER(id) IN (${ph}) ORDER BY value DESC LIMIT 1`,
          variants
        );
        if (rows[0]?.value != null) return num(rows[0].value);
      }
      return null;
    }

    const { pool: db, table } = fallbackTbl;
    const [cols] = await db.query(`SHOW COLUMNS FROM ${escapeId(table)}`);
    const colNames = cols.map(c => String(c.Field).toLowerCase());
    const whereParts = [];
    const params = [];
    if (cleans.length) {
      const ph = cleans.map(() => "?").join(", ");
      for (const uuidCol of ["owner", "uuid", "player_uuid", "owner_uuid", "creator_uuid", "id"]) {
        if (colNames.includes(uuidCol)) {
          whereParts.push(`REPLACE(LOWER(${escapeId(uuidCol)}), '-', '') IN (${ph})`);
          params.push(...cleans);
        }
      }
    }
    for (const nameCol of ["username", "player_name", "nickname", "player"]) {
      if (colNames.includes(nameCol) && username) {
        whereParts.push(`LOWER(${escapeId(nameCol)}) = ?`);
        params.push(username.toLowerCase());
      }
    }
    if (!whereParts.length) return null;

    const [rows] = await db.query(
      `SELECT COUNT(*) AS total FROM ${escapeId(table)} WHERE ${whereParts.join(" OR ")}`,
      params
    );
    return rows[0]?.total != null ? num(rows[0].total) : null;
  } catch (error) {
    warn("mineblock", error);
    return null;
  }
}

async function getVanillaStats(uuids, username) {
  const out = { kills: null, deaths: null, blocksPlaced: null, playtimeTicks: null, xpLevel: null };
  const cleans = uuids.map(normalizeUuidClean).filter(Boolean);
  try {
    const found = await findTableAcrossDbs("databridge%stat%");
    if (!found) return out;
    const { pool: db, table } = found;
    const [cols] = await db.query(`SHOW COLUMNS FROM ${escapeId(table)}`);
    const colNames = cols.map(c => String(c.Field).toLowerCase());
    const whereParts = [];
    const params = [];
    if (cleans.length) {
      const ph = cleans.map(() => "?").join(", ");
      for (const uCol of ["uuid", "player_uuid", "id"]) {
        if (colNames.includes(uCol)) {
          whereParts.push(`REPLACE(LOWER(${escapeId(uCol)}), '-', '') IN (${ph})`);
          params.push(...cleans);
        }
      }
    }
    for (const nameCol of ["username", "player_name", "name", "nickname"]) {
      if (colNames.includes(nameCol) && username) {
        whereParts.push(`LOWER(${escapeId(nameCol)}) = ?`);
        params.push(username.toLowerCase());
      }
    }
    if (!whereParts.length) return out;
    const [rows] = await db.query(`SELECT * FROM ${escapeId(table)} WHERE ${whereParts.join(" OR ")} LIMIT 10`, params);
    if (!rows || !rows[0]) return out;
    const row = rows.find(r => Number(r.xp_level) > 0 || (r.vanilla_stats_json && String(r.vanilla_stats_json).length > 10))
      || rows.find(r => r.xp_level != null || r.vanilla_stats_json != null)
      || rows[0];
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
  } catch (error) { warn("vanilla stats", error); }
  return out;
}

/* ===== DataBridge ItemStack NBT (Base64 + GZIP) dekódoló ===== */

function parseNbtBuffer(buf) {
  let offset = 0;

  function readByte() {
    if (offset + 1 > buf.length) throw new Error("EOF");
    const v = buf.readInt8(offset);
    offset += 1;
    return v;
  }
  function readUShort() {
    if (offset + 2 > buf.length) throw new Error("EOF");
    const v = buf.readUInt16BE(offset);
    offset += 2;
    return v;
  }
  function readShort() {
    if (offset + 2 > buf.length) throw new Error("EOF");
    const v = buf.readInt16BE(offset);
    offset += 2;
    return v;
  }
  function readInt() {
    if (offset + 4 > buf.length) throw new Error("EOF");
    const v = buf.readInt32BE(offset);
    offset += 4;
    return v;
  }
  function readLong() {
    if (offset + 8 > buf.length) throw new Error("EOF");
    const v = buf.readBigInt64BE(offset);
    offset += 8;
    return Number(v);
  }
  function readFloat() {
    if (offset + 4 > buf.length) throw new Error("EOF");
    const v = buf.readFloatBE(offset);
    offset += 4;
    return v;
  }
  function readDouble() {
    if (offset + 8 > buf.length) throw new Error("EOF");
    const v = buf.readDoubleBE(offset);
    offset += 8;
    return v;
  }
  function readString() {
    const len = readUShort();
    if (offset + len > buf.length) throw new Error("EOF");
    const str = buf.toString("utf8", offset, offset + len);
    offset += len;
    return str;
  }

  function readPayload(typeId, depth = 0) {
    if (depth > 24) throw new Error("NBT max depth");
    switch (typeId) {
      case 0: return null;
      case 1: return readByte();
      case 2: return readShort();
      case 3: return readInt();
      case 4: return readLong();
      case 5: return readFloat();
      case 6: return readDouble();
      case 7: {
        const len = readInt();
        if (len < 0 || offset + len > buf.length) throw new Error("Invalid byte array");
        offset += len;
        return null;
      }
      case 8: return readString();
      case 9: {
        const elemType = readByte();
        const len = readInt();
        if (len < 0 || len > 10000) throw new Error("Invalid list");
        const arr = [];
        for (let i = 0; i < len; i++) {
          arr.push(readPayload(elemType, depth + 1));
        }
        return arr;
      }
      case 10: {
        const obj = {};
        while (offset < buf.length) {
          const tagType = readByte();
          if (tagType === 0) break;
          const name = readString();
          obj[name] = readPayload(tagType, depth + 1);
        }
        return obj;
      }
      case 11: {
        const len = readInt();
        if (len < 0 || offset + len * 4 > buf.length) throw new Error("Invalid int array");
        const arr = [];
        for (let i = 0; i < len; i++) arr.push(readInt());
        return arr;
      }
      case 12: {
        const len = readInt();
        if (len < 0 || offset + len * 8 > buf.length) throw new Error("Invalid long array");
        offset += len * 8;
        return null;
      }
      default:
        throw new Error(`Unknown NBT tag ${typeId}`);
    }
  }

  const rootType = readByte();
  if (rootType !== 10) return null;
  readString();
  return readPayload(10, 0);
}

function extractTextComponent(raw) {
  if (!raw) return null;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
      try {
        return extractTextComponent(JSON.parse(trimmed));
      } catch {
        return stripMiniMessageTags(trimmed);
      }
    }
    return stripMiniMessageTags(trimmed);
  }
  if (Array.isArray(raw)) {
    return raw.map(extractTextComponent).filter(Boolean).join("");
  }
  if (typeof raw === "object") {
    const own = typeof raw.text === "string" ? raw.text : "";
    const extra = Array.isArray(raw.extra) ? raw.extra.map(extractTextComponent).filter(Boolean).join("") : "";
    return stripMiniMessageTags(own + extra) || null;
  }
  return null;
}

function decodeDataBridgeItemSlot(entry) {
  if (!entry) return null;
  let obj = entry;
  if (typeof obj === "string") {
    try {
      obj = JSON.parse(obj);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== "object") return null;

  if (obj.material || obj.type) {
    const id = String(obj.material || obj.type).toLowerCase().replace(/^minecraft:/, "");
    if (!id || id === "air") return null;
    return {
      id,
      count: Math.max(1, num(obj.amount ?? obj.count, 1)),
      displayName: obj.displayName ? stripMiniMessageTags(obj.displayName) : null,
      enchanted: Boolean(obj.enchantments && Object.keys(obj.enchantments).length > 0)
    };
  }

  const b64 = obj.itemAsBase64 || obj.base64 || obj.item;
  if (!b64 || typeof b64 !== "string") return null;

  try {
    let rawBuf = Buffer.from(b64, "base64");
    if (rawBuf.length >= 2 && rawBuf[0] === 0x1f && rawBuf[1] === 0x8b) {
      rawBuf = zlib.gunzipSync(rawBuf);
    }
    const nbt = parseNbtBuffer(rawBuf);
    if (!nbt || typeof nbt !== "object") return null;

    const rawId = String(nbt.id || nbt.Id || nbt.type || "").toLowerCase().replace(/^minecraft:/, "");
    if (!rawId || rawId === "air") return null;

    const count = Math.max(1, num(nbt.count ?? nbt.Count ?? nbt.amount, 1));
    const components = nbt.components && typeof nbt.components === "object" ? nbt.components : {};
    const tag = nbt.tag && typeof nbt.tag === "object" ? nbt.tag : {};

    const customNameRaw =
      components["minecraft:custom_name"] ||
      components["minecraft:item_name"] ||
      tag.display?.Name ||
      null;
    const displayName = extractTextComponent(customNameRaw);

    const hasEnchants = Boolean(
      (components["minecraft:enchantments"] && Object.keys(components["minecraft:enchantments"]).length > 0) ||
      (components["minecraft:stored_enchantments"] && Object.keys(components["minecraft:stored_enchantments"]).length > 0) ||
      (Array.isArray(tag.Enchantments) && tag.Enchantments.length > 0) ||
      (Array.isArray(tag.StoredEnchantments) && tag.StoredEnchantments.length > 0) ||
      components["minecraft:enchantment_glint_override"] === 1
    );

    return {
      id: rawId,
      count,
      displayName: displayName || null,
      enchanted: hasEnchants
    };
  } catch {
    return null;
  }
}

function decompressMaybeGzip(blob) {
  if (!blob) return null;
  let buf = Buffer.isBuffer(blob) ? blob : Buffer.from(String(blob), "utf8");
  if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
    try {
      buf = zlib.gunzipSync(buf);
    } catch {
      return buf;
    }
  }
  return buf;
}

function parseDataBridgeBlobArray(blob, expectedLength) {
  const empty = Array.from({ length: expectedLength }, () => null);
  if (!blob) return empty;
  try {
    const buf = decompressMaybeGzip(blob);
    if (!buf || !buf.length) return empty;

    // 1) Try UTF-8 JSON array (DataBridge standard format: JSON array of serialized ItemStacks)
    const text = buf.toString("utf8").trim();
    if (text.startsWith("[") || text.startsWith("{")) {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        return Array.from({ length: expectedLength }, (_, idx) => decodeDataBridgeItemSlot(parsed[idx]));
      }
      if (parsed && typeof parsed === "object") {
        // Object keyed by slot index {"0": ..., "1": ...}
        return Array.from({ length: expectedLength }, (_, idx) => decodeDataBridgeItemSlot(parsed[String(idx)]));
      }
    }

    // 2) Try direct Compound NBT root containing items/slots list
    const nbt = parseNbtBuffer(buf);
    if (nbt && typeof nbt === "object") {
      const list = nbt.items || nbt.Items || nbt.slots || nbt.inventory || Object.values(nbt).find(Array.isArray);
      if (Array.isArray(list)) {
        const out = [...empty];
        for (let i = 0; i < list.length; i++) {
          const entry = list[i];
          if (!entry || typeof entry !== "object") continue;
          const slotIdx = Number.isInteger(entry.Slot) ? entry.Slot : (Number.isInteger(entry.slot) ? entry.slot : i);
          if (slotIdx >= 0 && slotIdx < expectedLength) {
            const rawId = String(entry.id || entry.Id || "").toLowerCase().replace(/^minecraft:/, "");
            if (rawId && rawId !== "air") {
              out[slotIdx] = {
                id: rawId,
                count: Math.max(1, num(entry.count ?? entry.Count, 1)),
                displayName: extractTextComponent(entry.components?.["minecraft:custom_name"] || entry.tag?.display?.Name) || null,
                enchanted: Boolean(entry.components?.["minecraft:enchantments"] || entry.tag?.Enchantments)
              };
            }
          }
        }
        return out;
      }
    }
  } catch (err) {
    warn("blob-parse", err);
  }
  return empty;
}

async function getInventoryDetails(uuids, username) {
  const cleans = uuids.map(normalizeUuidClean).filter(Boolean);
  try {
    const candidates = await findAllTablesAcrossDbs("databridge%inv%");
    if (!candidates.length) return null;
    // Sort so databridge_inventories comes before databridge_gamemode_inventories
    const ordered = [...candidates].sort((a, b) => {
      const aScore = a.table.toLowerCase() === "databridge_inventories" ? 0 : (a.table.toLowerCase().includes("gamemode") ? 2 : 1);
      const bScore = b.table.toLowerCase() === "databridge_inventories" ? 0 : (b.table.toLowerCase().includes("gamemode") ? 2 : 1);
      return aScore - bScore;
    });

    for (const { pool: db, table } of ordered) {
      const [cols] = await db.query(`SHOW COLUMNS FROM ${escapeId(table)}`);
      const colNames = cols.map(c => String(c.Field).toLowerCase());
      const whereParts = [];
      const params = [];
      if (cleans.length) {
        const ph = cleans.map(() => "?").join(", ");
        for (const uCol of ["uuid", "player_uuid", "id"]) {
          if (colNames.includes(uCol)) {
            whereParts.push(`REPLACE(LOWER(${escapeId(uCol)}), '-', '') IN (${ph})`);
            params.push(...cleans);
          }
        }
      }
      for (const nameCol of ["username", "player_name", "name", "nickname"]) {
        if (colNames.includes(nameCol) && username) {
          whereParts.push(`LOWER(${escapeId(nameCol)}) = ?`);
          params.push(username.toLowerCase());
        }
      }
      if (!whereParts.length) continue;
      const [rows] = await db.query(
        `SELECT * FROM ${escapeId(table)} WHERE ${whereParts.join(" OR ")} LIMIT 15`,
        params
      );
      if (!rows || !rows.length) continue;
    const [cols] = await db.query(`SHOW COLUMNS FROM ${escapeId(table)}`);
    const colNames = cols.map(c => String(c.Field).toLowerCase());
    const whereParts = [];
    const params = [];
    if (cleans.length) {
      const ph = cleans.map(() => "?").join(", ");
      for (const uCol of ["uuid", "player_uuid", "id"]) {
        if (colNames.includes(uCol)) {
          whereParts.push(`REPLACE(LOWER(${escapeId(uCol)}), '-', '') IN (${ph})`);
          params.push(...cleans);
        }
      }
    }
    for (const nameCol of ["username", "player_name", "name", "nickname"]) {
      if (colNames.includes(nameCol) && username) {
        whereParts.push(`LOWER(${escapeId(nameCol)}) = ?`);
        params.push(username.toLowerCase());
      }
    }
    if (!whereParts.length) return null;
    const [rows] = await db.query(
      `SELECT * FROM ${escapeId(table)} WHERE ${whereParts.join(" OR ")} LIMIT 15`,
      params
    );
    if (!rows || !rows[0]) return null;
    const pickInvCol = (r) => r.inventory_blob ?? r.inventory ?? r.contents ?? r.items ?? r.data ?? null;
    const pickArmorCol = (r) => r.armor_blob ?? r.armor ?? r.equipment ?? null;
    const pickOffhandCol = (r) => r.offhand_blob ?? r.offhand ?? r.extra_slots ?? null;

    const hasNonEmptyBlob = (val) => {
      if (!val) return false;
      const s = Buffer.isBuffer(val) ? val.toString("utf8").trim() : String(val).trim();
      return s.length > 4 && s !== "[]" && s !== "{}" && s.toLowerCase() !== "null";
    };
    const bestRow = rows.find(r =>
      hasNonEmptyBlob(pickInvCol(r)) ||
      hasNonEmptyBlob(pickArmorCol(r)) ||
      hasNonEmptyBlob(pickOffhandCol(r)) ||
      hasNonEmptyBlob(r.enderchest_blob ?? r.enderchest)
    ) || rows[0];
    const row = bestRow;

    const slots = parseDataBridgeBlobArray(pickInvCol(row), 36);
    const armor = parseDataBridgeBlobArray(pickArmorCol(row), 4);
    const rawOff = pickOffhandCol(row);
    const offhand = rawOff ? decodeDataBridgeItemSlot(
      (() => {
        try {
          const txt = Buffer.isBuffer(rawOff) ? rawOff.toString("utf8") : String(rawOff);
          const p = JSON.parse(txt);
          return Array.isArray(p) ? p[0] : p;
        } catch {
          return null;
        }
      })()
    ) : null;

      const nonEmptyCount = [...slots, ...armor, offhand].filter(Boolean).length;

      if (nonEmptyCount > 0 || table.toLowerCase() === "databridge_inventories") {
        return {
          hasInventory: nonEmptyCount > 0,
          itemCount: nonEmptyCount,
          slots,
          armor,
          offhand,
          lastUpdated: row.last_updated || null
        };
      }
    }
    return null;
  } catch (error) {
    warn("inventory", error);
    return null;
  }
}

function kdRatio(kills, deaths) {
  const k = num(kills, 0), d = num(deaths, 0);
  if (d <= 0) return k.toFixed(2);
  return (k / d).toFixed(2);
}

export async function buildProfile(auth) {
  const name = String(auth.NICKNAME || auth.LOWERCASENICKNAME);
  const initialUuids = [auth.UUID, auth.uuid, auth.PREMIUMUUID, auth.premiumuuid].filter(Boolean);
  const allUuids = await collectAllPlayerUuids(initialUuids, name);
  const primaryUuid = String(auth.UUID || auth.PREMIUMUUID || allUuids[0] || "");
  const effectiveUuids = allUuids.length ? allUuids : (primaryUuid ? [primaryUuid] : []);

  const [skinData, rank, balance, aura, playHours, counters, mineBlockPlaced, vanilla, inventory] = await Promise.all([
    resolveSkinData(primaryUuid, name),
    getRank(primaryUuid, name),
    getBalance(effectiveUuids, name),
    getAuraSkills(primaryUuid),
    getPlaytimeHours(primaryUuid),
    getKillsAndDeaths(primaryUuid),
    getMineBlockPlaced(effectiveUuids, name),
    getVanillaStats(effectiveUuids, name),
    getInventoryDetails(effectiveUuids, name)
  ]);
  const uuid = primaryUuid;

  const kills = counters.kills ?? vanilla.kills;
  const deaths = counters.deaths ?? vanilla.deaths;
  const blocksPlaced = mineBlockPlaced ?? vanilla.blocksPlaced;
  let hours = playHours;
  if (hours == null && vanilla.playtimeTicks != null) hours = Math.round(num(vanilla.playtimeTicks) / 20 / 3600);

  const rankObj = typeof rank === "object" && rank !== null
    ? rank
    : { name: String(rank || "default"), group: String(rank || "default"), raw: String(rank || "default") };

  const [mbTbl, stTbl, invTbl, worldTablesRaw, loginTablesRaw] = await Promise.all([
    findTableAcrossDbs("%mineblock%"),
    findTableAcrossDbs("databridge%stat%"),
    findTableAcrossDbs("databridge%inv%"),
    worldDb.query("SHOW TABLES").then(([r]) => r.map(x => String(Object.values(x)[0]))).catch(() => []),
    loginDb.query("SHOW TABLES").then(([r]) => r.map(x => String(Object.values(x)[0]))).catch(() => [])
  ]);

  let invSampleDebug = null;
  if (invTbl) {
    try {
      const [sampleRows] = await invTbl.pool.query(`SELECT * FROM ${escapeId(invTbl.table)} LIMIT 2`);
      if (sampleRows && sampleRows[0]) {
        invSampleDebug = Object.fromEntries(
          Object.entries(sampleRows[0]).map(([k, v]) => [
            k,
            v == null ? null : (Buffer.isBuffer(v) ? `<Buffer ${v.length}B>` : String(v).slice(0, 80))
          ])
        );
      }
    } catch (e) {
      invSampleDebug = { error: e.message };
    }
  }

  return {
    name,
    uuid,
    _debug: {
      candidateUuids: effectiveUuids,
      mineblockTable: mbTbl ? `${mbTbl.dbName}.${mbTbl.table}` : null,
      statsTable: stTbl ? `${stTbl.dbName}.${stTbl.table}` : null,
      inventoryTable: invTbl ? `${invTbl.dbName}.${invTbl.table}` : null,
      worldTables: worldTablesRaw,
      loginTables: loginTablesRaw,
      invSample: invSampleDebug
    },
    rank: rankObj.name || "default",
    rankGroup: rankObj.group || "default",
    rankRaw: rankObj.raw || rankObj.name || "default",
    skins: skinUrls(skinData),
    registeredAt: auth.REGDATE || null,
    lastLoginAt: auth.LOGINDATE || null,
    balance,
    auraSkills: aura,
    hoursPlayed: hours,
    kills: kills ?? null,
    deaths: deaths ?? null,
    kd: kdRatio(kills, deaths),
    xpLevel: vanilla.xpLevel,
    blocksPlaced,
    inventory
  };
}

export function toPublicProfile(profile) {
  const {
    name, uuid, rank, rankGroup, rankRaw, skins,
    registeredAt, lastLoginAt, hoursPlayed, kills, deaths, kd, xpLevel, blocksPlaced, auraSkills, inventory
  } = profile;
  return {
    name,
    uuid,
    rank,
    rankGroup,
    rankRaw,
    skins,
    registeredAt,
    lastLoginAt,
    hoursPlayed,
    kills,
    deaths,
    kd,
    xpLevel,
    blocksPlaced,
    auraSkills: auraSkills ? { totalLevel: auraSkills.totalLevel, maxLevel: auraSkills.maxLevel } : null,
    inventory
  };
}

export async function findPlayerRecordByName(username) {
  const cleanName = String(username || "").trim();
  if (!cleanName) return null;
  const lower = cleanName.toLowerCase();

  try {
    const authTable = escapeId(t.auth || "AUTH");
    const [cols] = await loginDb.query(`SHOW COLUMNS FROM ${authTable}`);
    const colNames = cols.map(c => String(c.Field).toLowerCase());
    const nameCol = ["lowercasenickname", "nickname", "username", "realname", "name"].find(c => colNames.includes(c));
    if (nameCol) {
      const [rows] = await loginDb.query(
        `SELECT * FROM ${authTable} WHERE LOWER(${escapeId(nameCol)}) = ? LIMIT 1`,
        [lower]
      );
      if (rows[0]) {
        const r = rows[0];
        return {
          NICKNAME: r.NICKNAME || r.nickname || r.REALNAME || r.realname || r.USERNAME || r.username || cleanName,
          LOWERCASENICKNAME: lower,
          UUID: r.UUID || r.uuid || r.PREMIUMUUID || r.premiumuuid || "",
          REGDATE: r.REGDATE || r.regdate || r.ISSUEDTIME || r.issuedtime || null,
          LOGINDATE: r.LOGINDATE || r.logindate || r.LASTLOGIN || r.lastlogin || null
        };
      }
    }
  } catch (error) {
    warn("findPlayer-auth", error);
  }

  try {
    const [rows] = await worldDb.query(
      "SELECT uuid, username FROM luckperms_players WHERE LOWER(username) = ? LIMIT 1",
      [lower]
    );
    if (rows[0]) {
      return {
        NICKNAME: rows[0].username || cleanName,
        LOWERCASENICKNAME: lower,
        UUID: rows[0].uuid || "",
        REGDATE: null,
        LOGINDATE: null
      };
    }
  } catch (error) {
    warn("findPlayer-luckperms", error);
  }

  try {
    const [rows] = await worldDb.query(
      "SELECT uuid, last_known_name FROM sr_players WHERE LOWER(last_known_name) = ? LIMIT 1",
      [lower]
    );
    if (rows[0]) {
      return {
        NICKNAME: rows[0].last_known_name || cleanName,
        LOWERCASENICKNAME: lower,
        UUID: rows[0].uuid || "",
        REGDATE: null,
        LOGINDATE: null
      };
    }
  } catch (error) {
    warn("findPlayer-sr", error);
  }

  return null;
}
