import { config } from "./config.js";

const { minecraft } = config;
let cached = null;      // { data, expires }
let inFlight = null;    // a párhuzamos kérések ugyanarra a lekérésre várnak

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

const PLAYER_NAME = /^[A-Za-z0-9_]{1,16}$/;

async function fetchStatus() {
  const url = `https://api.mcsrvstat.us/3/${encodeURIComponent(minecraft.statusHost)}:${minecraft.statusPort}`;
  const response = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "snoway-web-status/2.0" },
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error(`mcsrvstat HTTP ${response.status}`);
  const data = await response.json();

  const players = Array.isArray(data.players?.list) ? data.players.list : [];
  return {
    online: Boolean(data.online),
    address: minecraft.publicAddress,
    version: cleanText(data.version, 60),
    software: cleanText(data.software, 60),
    motd: { clean: (Array.isArray(data.motd?.clean) ? data.motd.clean : []).slice(0, 2).map(line => cleanText(line)) },
    players: {
      online: Math.max(0, Number(data.players?.online) || 0),
      max: Math.max(0, Number(data.players?.max) || 0),
      sample: players
        .map(player => String(player?.name ?? ""))
        .filter(name => PLAYER_NAME.test(name))
        .slice(0, 12)
    }
  };
}

/**
 * Gyorsítótárazott szerverállapot: STATUS_CACHE_SECONDS-onként legfeljebb egy
 * külső kérés megy ki, akárhányan frissítik is az oldalt.
 */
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
    // Ha a külső szolgáltatás épp nem válaszol, a legutóbbi ismert állapot még hasznos.
    if (cached) return cached.data;
    throw error;
  }
}
