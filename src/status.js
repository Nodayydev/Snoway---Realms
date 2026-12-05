import { config } from "./config.js";

const { minecraft } = config;
let cached = null;
let inFlight = null;

function decodeEntities(value) {
  return String(value ?? "").replace(/&(?:amp|gt|lt|quot|apos|#39|#\d{1,7}|#x[\da-f]{1,6});/gi, entity => {
    const named = { "&amp;": "&", "&gt;": ">", "&lt;": "<", "&quot;": '"', "&apos;": "'", "&#39;": "'" };
    const key = entity.toLowerCase();
    if (named[key] !== undefined) return named[key];
    const code = key.startsWith("&#x") ? parseInt(key.slice(3, -1), 16) : Number(key.slice(2, -1));
    return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

function cleanText(value, maxLength = 120) {
  let text = String(value ?? "");
  for (let i = 0; i < 3; i++) {
    const decoded = decodeEntities(text);
    if (decoded === text) break;
    text = decoded;
  }
  return text
    .replace(/[§&][0-9a-fk-orx]/gi, "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function cleanRawMotdLine(value, maxLength = 240) {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .slice(0, maxLength);
}

function detectSoftware(rawSoftware, rawVersion) {
  if (rawSoftware) return rawSoftware;
  const match = rawVersion.match(
    /\b(Velocity|Paper|Purpur|Pufferfish|Folia|Spigot|Bukkit|CraftBukkit|BungeeCord|Waterfall|Fabric|Quilt|Forge|NeoForge|Sponge|Leaf|Gale)\b/i
  );
  return match ? match[1] : "";
}

const PLAYER_NAME = /^[\p{L}\p{N}_.-]{1,16}$/u;

async function queryMcSrvStat(target) {
  const url = `https://api.mcsrvstat.us/3/${encodeURIComponent(target)}`;
  const response = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "snoway-web-status/2.0" },
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error(`mcsrvstat HTTP ${response.status}`);
  return response.json();
}

async function fetchStatus() {
  const hostWithPort = `${minecraft.statusHost}:${minecraft.statusPort}`;
  let data = await queryMcSrvStat(hostWithPort);

  if (!data?.online && Number(minecraft.statusPort) === 25565) {
    const srvData = await queryMcSrvStat(minecraft.statusHost).catch(() => null);
    if (srvData?.online) {
      data = srvData;
    }
  }

  const players = Array.isArray(data?.players?.list) ? data.players.list : [];
  const version = cleanText(data?.version, 60);
  const software = detectSoftware(cleanText(data?.software, 60), version);

  return {
    online: Boolean(data?.online),
    address: minecraft.publicAddress,
    version,
    software,
    motd: {
      raw: (Array.isArray(data?.motd?.raw) ? data.motd.raw : []).slice(0, 2).map(line => cleanRawMotdLine(line)),
      clean: (Array.isArray(data?.motd?.clean) ? data.motd.clean : []).slice(0, 2).map(line => cleanText(line))
    },
    players: {
      online: Math.max(0, Number(data?.players?.online) || 0),
      max: Math.max(0, Number(data?.players?.max) || 0),
      sample: players
        .map(player => String(player?.name ?? ""))
        .filter(name => PLAYER_NAME.test(name))
        .slice(0, 12)
    }
  };
}

export async function getServerStatus() {
  const now = Date.now();
  if (cached && cached.expires > now) return cached.data;
  if (!inFlight) {
    inFlight = fetchStatus()
      .then(data => {
        cached = { data, expires: Date.now() + minecraft.statusCacheSeconds * 1000 };
        return data;
      })
      .finally(() => { inFlight = null; });
  }
  try {
    return await inFlight;
  } catch (error) {
    if (cached) return cached.data;
    throw error;
  }
}
