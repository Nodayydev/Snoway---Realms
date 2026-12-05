const API = "https://discord.com/api/v10";
const CACHE_TTL = 120_000;
const cache = new Map();

function getDiscordEnv() {
  return {
    botToken: String(process.env.DISCORD_BOT_TOKEN || "").trim(),
    rulesChannelId: String(process.env.DISCORD_RULES_CHANNEL_ID || "").trim(),
    infoChannelId: String(process.env.DISCORD_INFO_CHANNEL_ID || "").trim(),
    storyChannelId: String(process.env.DISCORD_STORY_CHANNEL_ID || "").trim()
  };
}

function sanitizeBody(text) {
  return String(text || "")
    .replace(/<@!?\d+>/g, "@felhasználó")
    .replace(/<@&\d+>/g, "@rang")
    .replace(/<#\d+>/g, "#csatorna")
    .replace(/<a?:([a-zA-Z0-9_]+):\d+>/g, ":$1:")
    .trim();
}

function buildAvatarUrl(author) {
  if (!author || !author.id) return "";
  if (author.avatar) {
    const ext = author.avatar.startsWith("a_") ? "gif" : "png";
    return `https://cdn.discordapp.com/avatars/${author.id}/${author.avatar}.${ext}?size=80`;
  }
  const idx = Number(BigInt(author.id) >> 22n) % 6;
  return `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
}

function extractTitle(body, embeds) {
  const lines = body.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length) {
    const first = lines[0].replace(/^#+\s*/, "").replace(/[*_~`>|]/g, "").trim();
    if (first && first.length <= 90 && lines.length > 1) {
      return { title: first, rest: lines.slice(1).join("\n") };
    }
  }
  const embedTitle = embeds?.find(e => e?.title)?.title;
  return { title: embedTitle ? String(embedTitle).trim() : "", rest: body };
}

function parseEntry(msg) {
  const embedTexts = (msg.embeds || [])
    .flatMap(e => [e.title, e.description, ...(e.fields || []).map(f => `${f.name}: ${f.value}`)])
    .filter(Boolean);
  const rawBody = sanitizeBody(msg.content) || sanitizeBody(embedTexts.join("\n"));
  if (!rawBody) return null;
  const { title, rest } = extractTitle(rawBody, msg.embeds);
  const author = msg.author || {};
  const displayName = author.global_name || author.username || "Nodayy";
  return {
    id: msg.id,
    title,
    body: rest || rawBody,
    rawBody,
    timestamp: msg.timestamp,
    author: {
      name: displayName,
      avatar: buildAvatarUrl(author)
    }
  };
}

async function fetchSingleChannel(botToken, channelId, limit = 25, fallbackName = "csatorna") {
  const targetId = String(channelId || "").trim();
  if (!botToken || !targetId) {
    return { configured: Boolean(botToken), channelName: fallbackName, items: [] };
  }

  const key = `${targetId}:${limit}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL) return hit.data;

  const headers = { Authorization: `Bot ${botToken}` };
  const [msgRes, chRes] = await Promise.all([
    fetch(`${API}/channels/${encodeURIComponent(targetId)}/messages?limit=${limit}`, { headers }),
    fetch(`${API}/channels/${encodeURIComponent(targetId)}`, { headers }).catch(() => null)
  ]);
  if (!msgRes.ok) throw new Error(`Discord API hiba (${msgRes.status})`);

  const raw = await msgRes.json();
  let channelName = fallbackName;
  if (chRes && chRes.ok) {
    const ch = await chRes.json().catch(() => null);
    if (ch?.name) channelName = String(ch.name);
  }

  const items = (Array.isArray(raw) ? raw : [])
    .filter(m => m && (m.content || (m.embeds && m.embeds.length)))
    .reverse()
    .map(parseEntry)
    .filter(Boolean);

  const result = { configured: true, channelName, items };
  cache.set(key, { at: Date.now(), data: result });
  return result;
}

export async function getDiscordChannelFeed(feedOrChannelId, limit = 25) {
  const env = getDiscordEnv();
  const key = String(feedOrChannelId || "").trim();

  if (key === "story") {
    const story = await fetchSingleChannel(env.botToken, env.storyChannelId, limit, "történet").catch(() => null);
    return {
      configured: Boolean(env.botToken && env.storyChannelId),
      channelName: story?.channelName || "történet",
      items: story?.items ?? []
    };
  }

  if (key === "handbook") {
    const [rules, info] = await Promise.all([
      fetchSingleChannel(env.botToken, env.rulesChannelId, limit, "szabályzat").catch(() => null),
      fetchSingleChannel(env.infoChannelId, limit, "információk").catch(() => null)
    ]);
    const rulesItems = rules?.items ?? [];
    const infoItems = info?.items ?? [];
    return {
      configured: Boolean(env.botToken && (env.rulesChannelId || env.infoChannelId)),
      channelName: rules?.channelName || info?.channelName || "kézikönyv",
      rules: rulesItems,
      rulesChannelName: rules?.channelName || "szabályzat",
      info: infoItems,
      infoChannelName: info?.channelName || "információk",
      items: [...rulesItems, ...infoItems]
    };
  }

  return fetchSingleChannel(env.botToken, key, limit, "csatorna");
}

export async function getHandbookContent() {
  return getDiscordChannelFeed("handbook", 30);
}

export async function getStoryContent() {
  return getDiscordChannelFeed("story", 20);
}
