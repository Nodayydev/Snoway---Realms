import dotenv from "dotenv";

dotenv.config({ quiet: true });

const errors = [];
const env = process.env;

function required(name) {
  const value = env[name];
  if (value === undefined || String(value).trim() === "") {
    errors.push(`${name} hiányzik`);
    return "";
  }
  return String(value).trim();
}

function optional(name, fallback = "") {
  const value = env[name];
  return value === undefined || String(value).trim() === "" ? fallback : String(value).trim();
}

function int(name, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const raw = optional(name, String(fallback));
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    errors.push(`${name} egész szám legyen ${min} és ${max} között (most: "${raw}")`);
    return fallback;
  }
  return value;
}

function bool(name, fallback) {
  const raw = optional(name, fallback ? "true" : "false").toLowerCase();
  if (["1", "true", "yes", "igen", "on"].includes(raw)) return true;
  if (["0", "false", "no", "nem", "off"].includes(raw)) return false;
  errors.push(`${name} értéke true vagy false legyen (most: "${raw}")`);
  return fallback;
}

const IDENTIFIER = /^[A-Za-z0-9_-]{1,64}$/;
function identifier(name, fallback, { allowEmpty = false, isRequired = false } = {}) {
  const value = isRequired ? required(name) : optional(name, fallback);
  if (value === "" && (allowEmpty || isRequired)) return value;
  if (!IDENTIFIER.test(value)) {
    errors.push(`${name} csak betűt, számot, aláhúzást és kötőjelet tartalmazhat (most: "${value}")`);
    return fallback;
  }
  return value;
}

function enumValue(name, fallback, allowed) {
  const value = optional(name, fallback).toLowerCase();
  if (!allowed.includes(value)) {
    errors.push(`${name} értéke ezek egyike legyen: ${allowed.join(", ")} (most: "${value}")`);
    return fallback;
  }
  return value;
}

function list(name) {
  return optional(name, "").split(",").map(item => item.trim()).filter(Boolean);
}

function trustProxy(raw) {
  if (raw === "" || raw === "false") return false;
  if (raw === "true") {
    errors.push("TRUST_PROXY=true nem biztonságos (bárki hamisíthatja az IP-jét); adj meg számot, pl. 1");
    return false;
  }
  if (/^\d+$/.test(raw)) return Number(raw);
  return raw;
}

function dbConnection(prefix, dbEnvName) {
  const host = optional(`${prefix}_HOST`, optional("DB_HOST", ""));
  const user = optional(`${prefix}_USER`, optional("DB_USER", ""));
  const password = optional(`${prefix}_PASSWORD`, optional("DB_PASSWORD", ""));
  const defaultPort = int("DB_PORT", 3306, { min: 1, max: 65535 });
  const port = int(`${prefix}_PORT`, defaultPort, { min: 1, max: 65535 });
  const database = identifier(dbEnvName, "", { isRequired: true });

  if (!host) errors.push(`${prefix}_HOST (vagy DB_HOST) hiányzik`);
  if (!user) errors.push(`${prefix}_USER (vagy DB_USER) hiányzik`);
  if (!password) errors.push(`${prefix}_PASSWORD (vagy DB_PASSWORD) hiányzik`);

  return { host, port, user, password, database };
}

const nodeEnv = optional("NODE_ENV", "production");

export const config = {
  isProduction: nodeEnv === "production",
  server: {
    host: optional("HOST", "0.0.0.0"),
    port: int("PORT", Number(env.SERVER_PORT) || 3001, { min: 1, max: 65535 }),
    trustProxy: trustProxy(optional("TRUST_PROXY", "false").toLowerCase()),
    corsOrigins: list("CORS_ORIGIN")
  },
  db: {
    ssl: bool("DB_SSL", false),
    sslRejectUnauthorized: bool("DB_SSL_REJECT_UNAUTHORIZED", true),
    connectionLimit: int("DB_CONNECTION_LIMIT", 1, { min: 1, max: 20 }),
    connections: {
      login: dbConnection("DB_LOGIN", "DB_LOGIN"),
      world: dbConnection("DB_WORLD", "DB_WORLD")
    }
  },
  auth: {
    hash: enumValue("AUTH_HASH", "sha256", ["bcrypt", "sha256", "sha256_salted"])
  },
  tables: {
    economy: identifier("ECONOMY_TABLE", "economy"),
    economyUuidCol: identifier("ECONOMY_UUID_COL", "player_uuid"),
    economyBalanceCol: identifier("ECONOMY_BALANCE_COL", "balance"),
    economyNameCol: identifier("ECONOMY_NAME_COL", "", { allowEmpty: true }),
    planUsers: identifier("PLAN_USERS_TABLE", "plan_users"),
    planSessions: identifier("PLAN_SESSIONS_TABLE", "plan_sessions")
  },
  minecraft: {
    statusHost: required("MC_STATUS_HOST"),
    statusPort: int("MC_STATUS_PORT", 25565, { min: 1, max: 65535 }),
    publicAddress: required("MC_PUBLIC_ADDRESS"),
    statusCacheSeconds: int("STATUS_CACHE_SECONDS", 30, { min: 5, max: 3600 })
  },
  site: {
    discordUrl: optional("DISCORD_URL", ""),
    contactEmail: optional("CONTACT_EMAIL", "")
  },
  discord: {
    botToken: optional("DISCORD_BOT_TOKEN", ""),
    guildId: optional("DISCORD_GUILD_ID", ""),
    storyChannelId: optional("DISCORD_STORY_CHANNEL_ID", ""),
    handbookChannelId: optional("DISCORD_HANDBOOK_CHANNEL_ID", ""),
    cacheSeconds: int("DISCORD_CACHE_SECONDS", 120, { min: 15, max: 3600 })
  },
  security: {
    publicProfiles: bool("PUBLIC_PROFILES", false),
    loginWindowMinutes: int("LOGIN_RATE_LIMIT_WINDOW_MINUTES", 15, { min: 1, max: 1440 }),
    loginMaxPerIp: int("LOGIN_RATE_LIMIT_MAX", 10, { min: 1, max: 1000 }),
    loginMaxPerAccount: int("LOGIN_RATE_LIMIT_MAX_PER_ACCOUNT", 5, { min: 1, max: 1000 }),
    apiMaxPerMinute: int("API_RATE_LIMIT_PER_MINUTE", 60, { min: 1, max: 10000 })
  }
};

if (config.site.discordUrl && !/^https:\/\/[^\s"'<>]+$/i.test(config.site.discordUrl)) {
  errors.push("DISCORD_URL https:// kezdetű, szóköz nélküli link legyen");
}
if (config.site.contactEmail && !/^[^\s@"'<>]+@[^\s@"'<>]+\.[^\s@"'<>]+$/.test(config.site.contactEmail)) {
  errors.push("CONTACT_EMAIL nem érvényes e-mail cím");
}
if (!/^[A-Za-z0-9.-]{1,253}$/.test(config.minecraft.statusHost)) {
  errors.push("MC_STATUS_HOST csak hosztnév vagy IP lehet (port nélkül, azt az MC_STATUS_PORT adja)");
}

if (errors.length) {
  console.error("Hibás vagy hiányzó beállítás a .env fájlban:\n  - " + errors.join("\n  - "));
  console.error("Másold le a .env.example fájlt .env néven, és töltsd ki. Részletek: README.md");
  process.exit(1);
}
