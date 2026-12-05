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

function uuidPair(uuid) {
  const raw = String(uuid || "").trim().toLowerCase();
  const clean = raw.replace(/-/g, "");
  const dashed = clean.length === 32
    ? `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20)}`
    : raw;
  return [dashed || raw || clean, clean || raw];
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
  const [, clean] = uuidPair(uuid);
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

async function getBalance(uuid, name) {
  const [dashed, clean] = uuidPair(uuid);
  for (const pool of [worldDb, loginDb]) {
    try {
      const [rows] = await pool.query(
        "SELECT value AS balance FROM ajlb_vault_eco_balance WHERE REPLACE(LOWER(id), '-', '') = ? OR id IN (?, ?) LIMIT 1",
        [clean, dashed, clean]
      );
      if (rows[0]?.balance != null) return Math.round(num(rows[0].balance, 0) * 100) / 100;
    } catch { /* Keresés a másik adatbázisban / táblában */ }
  }

  try {
    const balanceCol = escapeId(t.economyBalanceCol);
    const table = escapeId(t.economy);
    const [rows] = t.economyNameCol
      ? await economyDb.query(`SELECT ${balanceCol} AS balance FROM ${table} WHERE ${escapeId(t.economyNameCol)} = ? LIMIT 1`, [name])
      : await economyDb.query(`SELECT ${balanceCol} AS balance FROM ${table} WHERE ${escapeId(t.economyUuidCol)} IN (?, ?) LIMIT 1`, [dashed, clean]);
    return rows[0]?.balance != null ? Math.round(num(rows[0].balance, 0) * 100) / 100 : null;
  } catch (error) {
    warn("economy", error);
    return null;
  }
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
async function findTableInPool(pool, label, pattern) {
  const key = `${label}:${pattern}`;
  if (tableCache.has(key)) return tableCache.get(key);
  try {
    const [tables] = await pool.query("SHOW TABLES LIKE ?", [pattern]);
    const name = tables[0] ? String(Object.values(tables[0])[0]) : null;
    tableCache.set(key, name);
    return name;
  } catch {
    tableCache.set(key, null);
    return null;
  }
}

async function getMineBlockPlaced(uuid, username) {
  const [dashed, clean] = uuidPair(uuid);
  const nameLower = String(username || "").toLowerCase();

  for (const [pool, label] of [[worldDb, "world"], [loginDb, "login"]]) {
    try {
      const [rows] = await pool.query(
        "SELECT COUNT(*) AS total FROM mb_blocks WHERE REPLACE(LOWER(owner), '-', '') = ? OR owner IN (?, ?) OR LOWER(owner) = ?",
        [clean, dashed, clean, nameLower]
      );
      if (rows[0]?.total != null) return num(rows[0].total, 0);
    } catch { /* Ha nem mb_blocks, próbáljuk a dinamikus keresést */ }
  }

  try {
    const table = await findTableInPool(worldDb, "world", "%mineblock%");
    if (!table) return null;
    const [cols] = await worldDb.query(`SHOW COLUMNS FROM ${escapeId(table)}`);
    const colNames = cols.map(c => String(c.Field).toLowerCase());

    const whereParts = [];
    const params = [];
    for (const uuidCol of ["uuid", "player_uuid", "owner_uuid", "creator_uuid", "owner", "id"]) {
      if (colNames.includes(uuidCol)) {
        whereParts.push(`REPLACE(LOWER(${escapeId(uuidCol)}), '-', '') = ?`);
        params.push(clean);
      }
    }
    for (const nameCol of ["username", "player_name", "nickname", "owner", "player"]) {
      if (colNames.includes(nameCol)) {
        whereParts.push(`LOWER(${escapeId(nameCol)}) = ?`);
        params.push(nameLower);
      }
    }
    if (!whereParts.length) return null;

    const countCol = ["blocks_placed", "placed_blocks", "placed", "count", "total", "amount", "value"]
      .find(col => colNames.includes(col));

    if (countCol) {
      const [rows] = await worldDb.query(
        `SELECT SUM(${escapeId(countCol)}) AS total FROM ${escapeId(table)} WHERE ${whereParts.join(" OR ")}`,
        params
      );
      if (rows[0]?.total != null) return num(rows[0].total);
    }

    const [rows] = await worldDb.query(
      `SELECT COUNT(*) AS total FROM ${escapeId(table)} WHERE ${whereParts.join(" OR ")}`,
      params
    );
    return rows[0]?.total != null ? num(rows[0].total) : null;
  } catch (error) {
    warn("mineblock", error);
    return null;
  }
}

async function getVanillaStats(uuid) {
  const out = { kills: null, deaths: null, blocksPlaced: null, playtimeTicks: null, xpLevel: null };
  const [dashed, clean] = uuidPair(uuid);

  for (const [pool, label] of [[loginDb, "login"], [worldDb, "world"]]) {
    try {
      const table = await findTableInPool(pool, label, "databridge%stat%");
      if (!table) continue;
      const [rows] = await pool.query(
        `SELECT * FROM ${escapeId(table)} WHERE REPLACE(LOWER(uuid), '-', '') = ? OR uuid IN (?, ?) LIMIT 1`,
        [clean, dashed, clean]
      );
      if (!rows[0]) continue;
      const row = rows[0];
      out.xpLevel = nullableNum(row.xp_level);

      let stats = row.vanilla_stats_json;
      if (typeof stats === "string") { try { stats = JSON.parse(stats); } catch { stats = null; } }
      if (stats && typeof stats === "object") {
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
      }
      return out;
    } catch (error) {
      warn(`vanilla stats (${label})`, error);
    }
  }
  return out;
}

async function getInventorySummary(uuid) {
  const [dashed, clean] = uuidPair(uuid);
  for (const [pool, label] of [[loginDb, "login"], [worldDb, "world"]]) {
    try {
      const table = await findTableInPool(pool, label, "databridge%inv%");
      if (!table) continue;
      const [rows] = await pool.query(
        `SELECT * FROM ${escapeId(table)} WHERE REPLACE(LOWER(uuid), '-', '') = ? OR uuid IN (?, ?) LIMIT 1`,
        [clean, dashed, clean]
      );
      if (!rows[0]) continue;
      const row = rows[0];
      const size = [row.inventory_blob, row.armor_blob, row.ender_chest_blob]
        .filter(Boolean)
        .reduce((sum, blob) => sum + (Buffer.isBuffer(blob) ? blob.length : String(blob).length), 0);
      return { hasInventory: size > 0, lastUpdated: row.last_updated || null };
    } catch (error) {
      warn(`inventory (${label})`, error);
    }
  }
  return null;
}

function kdRatio(kills, deaths) {
  const k = num(kills, 0), d = num(deaths, 0);
  if (d <= 0) return k.toFixed(2);
  return (k / d).toFixed(2);
}

export async function buildProfile(auth) {
  const name = String(auth.NICKNAME || auth.LOWERCASENICKNAME);
  const uuid = String(auth.UUID || auth.PREMIUMUUID || "");
  const [skinData, rank, balance, aura, playHours, counters, mineBlockPlaced, vanilla, inventory] = await Promise.all([
    resolveSkinData(uuid, name),
    getRank(uuid, name),
    getBalance(uuid, name),
    getAuraSkills(uuid),
    getPlaytimeHours(uuid),
    getKillsAndDeaths(uuid),
    getMineBlockPlaced(uuid, name),
    getVanillaStats(uuid),
    getInventorySummary(uuid)
  ]);

  const kills = counters.kills ?? vanilla.kills;
  const deaths = counters.deaths ?? vanilla.deaths;
  const blocksPlaced = mineBlockPlaced ?? vanilla.blocksPlaced;
  let hours = playHours;
  if (hours == null && vanilla.playtimeTicks != null) hours = Math.round(num(vanilla.playtimeTicks) / 20 / 3600);

  const rankObj = typeof rank === "object" && rank !== null
    ? rank
    : { name: String(rank || "default"), group: String(rank || "default"), raw: String(rank || "default") };

  return {
    name,
    uuid,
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
  const { name, uuid, rank, rankGroup, rankRaw, skins, registeredAt, lastLoginAt, balance, hoursPlayed, kills, deaths, kd, xpLevel, blocksPlaced, inventory, auraSkills } = profile;
  return {
    name, uuid, rank, rankGroup, rankRaw, skins, registeredAt, lastLoginAt, balance, hoursPlayed, kills, deaths, kd, xpLevel, blocksPlaced, inventory,
    auraSkills: auraSkills ? { totalLevel: auraSkills.totalLevel, maxLevel: auraSkills.maxLevel } : null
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
