import { config } from "./config.js";

const cache = new Map();
const inFlight = new Map();

function buildMessageUrl(guildId, channelId, messageId) {
  if (!guildId || !channelId || !messageId) return config.site.discordUrl || null;
  return `https://discord.com/channels/${guildId}/${channelId}/${messageId}`;
}

function buildChannelUrl(guildId, channelId) {
  if (!guildId || !channelId) return config.site.discordUrl || null;
  return `https://discord.com/channels/${guildId}/${channelId}`;
}

function cleanContent(raw) {
  return String(raw || "")
    .replace(/<@!?(\d+)>/g, "@felhasználó")
    .replace(/<@&(\d+)>/g, "@rang")
    .replace(/<#(\d+)>/g, "#csatorna")
    .trim();
}

function splitTitleAndBody(content) {
  const lines = content.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lines.length) return { title: "Discord bejegyzés", body: "" };
  const firstLine = lines[0].replace(/^#+\s*|\*\*/g, "").trim();
  const title = firstLine.slice(0, 90) || "Discord bejegyzés";
  const body = lines.slice(1).join("\n") || (lines.length === 1 ? "" : lines[0]);
  return { title, body };
}

async function fetchChannelMessages(channelId) {
  const { botToken, guildId } = config.discord;
  if (!botToken || !channelId) {
    return {
      configured: false,
      channelUrl: buildChannelUrl(guildId, channelId),
      items: []
    };
  }

  const url = `https://discord.com/api/v10/channels/${encodeURIComponent(channelId)}/messages?limit=25`;
  const response = await fetch(url, {
    headers: {
      Authorization: `Bot ${botToken}`,
      "User-Agent": "SnowayRealmsWeb/2.0"
    },
    signal: AbortSignal.timeout(8000)
  });

  if (!response.ok) {
    throw new Error(`Discord API HTTP ${response.status}`);
  }

  const rawMessages = await response.json();
  const messages = Array.isArray(rawMessages) ? rawMessages : [];

  const items = messages
    .filter(msg => !msg.webhook_id || msg.content || (Array.isArray(msg.embeds) && msg.embeds.length))
    .reverse()
    .map(msg => {
      const embed = Array.isArray(msg.embeds) && msg.embeds[0] ? msg.embeds[0] : null;
      const rawText = cleanContent(msg.content || embed?.description || "");
      const parsed = splitTitleAndBody(rawText);
      const title = embed?.title ? String(embed.title).slice(0, 90) : parsed.title;
      const body = msg.content ? rawText : (embed?.description ? cleanContent(embed.description) : parsed.body);
      const authorName = msg.author?.global_name || msg.author?.username || "Snoway";
      const avatarUrl = msg.author?.id && msg.author?.avatar
        ? `https://cdn.discordapp.com/avatars/${msg.author.id}/${msg.author.avatar}.png?size=64`
        : null;

      return {
        id: String(msg.id),
        title,
        body,
        author: authorName,
        avatarUrl,
        timestamp: msg.timestamp || null,
        url: buildMessageUrl(guildId, channelId, msg.id)
      };
    })
    .filter(item => item.title || item.body);

  return {
    configured: true,
    channelUrl: buildChannelUrl(guildId, channelId),
    items
  };
}

export async function getDiscordChannelFeed(kind) {
  const channelId = kind === "handbook"
    ? config.discord.handbookChannelId
    : config.discord.storyChannelId;

  const cacheKey = `${kind}:${channelId}`;
  const now = Date.now();
  const hit = cache.get(cacheKey);
  if (hit && hit.expires > now) return hit.data;

  if (!inFlight.has(cacheKey)) {
    const promise = fetchChannelMessages(channelId)
      .then(data => {
        cache.set(cacheKey, { data, expires: Date.now() + config.discord.cacheSeconds * 1000 });
        return data;
      })
      .finally(() => inFlight.delete(cacheKey));
    inFlight.set(cacheKey, promise);
  }

  try {
    return await inFlight.get(cacheKey);
  } catch (error) {
    if (hit) return hit.data;
    throw error;
  }
}
