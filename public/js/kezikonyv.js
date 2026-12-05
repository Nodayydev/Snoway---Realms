(function () {
  "use strict";

  const statusEl = document.getElementById("handbookStatus");
  const rulesSec = document.getElementById("rulesSection");
  const rulesTitle = document.getElementById("rulesTitle");
  const rulesFeed = document.getElementById("rulesFeed");
  const infoSec = document.getElementById("infoSection");
  const infoTitle = document.getElementById("infoTitle");
  const infoFeed = document.getElementById("infoFeed");

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function parseDate(value) {
    if (value === null || value === undefined || value === "") return null;
    let input = value;
    if (typeof value === "number" || /^\d+$/.test(String(value))) {
      const n = Number(value);
      input = n < 1e11 ? n * 1000 : n;
    }
    const date = new Date(input);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const shortDiscordTime = new Intl.DateTimeFormat("hu-HU", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });

  function formatDiscordTime(value) {
    const d = parseDate(value);
    return d ? shortDiscordTime.format(d) : "";
  }

  function extractTextValue(val) {
    if (val === null || val === undefined) return "";
    if (typeof val === "string" || typeof val === "number") return String(val).trim();
    if (typeof val === "object") {
      return String(
        val.displayName || val.globalName || val.name || val.username || val.tag || val.text || val.label || ""
      ).trim();
    }
    return "";
  }

  function extractUrlValue(val) {
    if (!val) return "";
    if (typeof val === "string") return val.trim();
    if (typeof val === "object") {
      return String(val.url || val.avatar || val.avatarUrl || val.icon || "").trim();
    }
    return "";
  }

  function appendInlineMarkdown(parent, text) {
    const raw = String(text || "");
    const tokenPattern = /(\|\|[^|]+\|\||\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
    let lastIndex = 0;
    let match;

    while ((match = tokenPattern.exec(raw)) !== null) {
      if (match.index > lastIndex) {
        parent.append(raw.slice(lastIndex, match.index));
      }
      const token = match[0];
      if (token.startsWith("||") && token.endsWith("||")) {
        const spoiler = el("span", "dc-spoiler", token.slice(2, -2));
        spoiler.title = "Kattints a felfedéshez";
        spoiler.setAttribute("role", "button");
        spoiler.setAttribute("tabindex", "0");
        spoiler.addEventListener("click", () => spoiler.classList.toggle("is-revealed"));
        spoiler.addEventListener("keydown", e => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            spoiler.classList.toggle("is-revealed");
          }
        });
        parent.append(spoiler);
      } else if (token.startsWith("**") && token.endsWith("**")) {
        parent.append(el("strong", "", token.slice(2, -2)));
      } else if (token.startsWith("*") && token.endsWith("*")) {
        parent.append(el("em", "", token.slice(1, -1)));
      } else if (token.startsWith("`") && token.endsWith("`")) {
        parent.append(el("code", "", token.slice(1, -1)));
      } else {
        parent.append(token);
      }
      lastIndex = match.index + token.length;
    }

    if (lastIndex < raw.length) {
      parent.append(raw.slice(lastIndex));
    }
  }

  function appendDiscordMarkdown(container, markdown) {
    const lines = String(markdown || "").split(/\r?\n/);
    let quoteNode = null;
    let hasQuoteLines = false;
    let paraNode = null;
    let listNode = null;

    const flushQuote = () => {
      quoteNode = null;
      hasQuoteLines = false;
    };
    const flushPara = () => {
      paraNode = null;
    };
    const flushList = () => {
      listNode = null;
    };

    for (const rawLine of lines) {
      const line = rawLine.trimEnd();

      if (line.trim() === ">") {
        flushPara();
        flushList();
        if (!quoteNode) {
          quoteNode = el("blockquote", "dc-msg__quote");
          container.append(quoteNode);
        } else if (hasQuoteLines) {
          quoteNode.append(el("br"));
        }
        hasQuoteLines = true;
        continue;
      }

      const quoteMatch = line.match(/^>\s?(.*)$/);
      if (quoteMatch) {
        flushPara();
        flushList();
        if (!quoteNode) {
          quoteNode = el("blockquote", "dc-msg__quote");
          container.append(quoteNode);
        } else if (hasQuoteLines) {
          quoteNode.append(el("br"));
        }
        appendInlineMarkdown(quoteNode, quoteMatch[1]);
        hasQuoteLines = true;
        continue;
      }

      flushQuote();

      if (!line.trim()) {
        flushPara();
        flushList();
        continue;
      }

      const headingMatch = line.match(/^(#{1,4})\s+(.*)$/);
      if (headingMatch) {
        flushPara();
        flushList();
        const level = Math.min(4, headingMatch[1].length + 2);
        const heading = el(`h${level}`, "dc-msg__heading");
        appendInlineMarkdown(heading, headingMatch[2]);
        container.append(heading);
        continue;
      }

      const bulletMatch = line.match(/^\s*[-*•]\s+(.*)$/);
      if (bulletMatch) {
        flushPara();
        if (!listNode) {
          listNode = el("ul", "dc-msg__list");
          container.append(listNode);
        }
        const li = el("li");
        appendInlineMarkdown(li, bulletMatch[1]);
        listNode.append(li);
        continue;
      }

      flushList();
      if (!paraNode) {
        paraNode = el("p");
        container.append(paraNode);
      } else {
        paraNode.append(el("br"));
      }
      appendInlineMarkdown(paraNode, line);
    }
  }

  function renderDiscordChannel(container, channelName, items) {
    container.replaceChildren();
    if (!items || !items.length) {
      container.append(el("p", "dc-empty", "Jelenleg nincs megjeleníthető bejegyzés ebben a csatornában."));
      return;
    }

    const cleanChannelName = String(channelName || "kézikönyv").replace(/^#+\s*/, "") || "kézikönyv";
    const channelBox = el("div", "dc-channel");
    const channelHeader = el("div", "dc-channel__bar");
    channelHeader.append(
      el("span", "dc-channel__hash", "#"),
      el("span", "dc-channel__name", cleanChannelName)
    );

    const messageList = el("div", "dc-messages");
    for (const item of items) {
      const row = el("article", "dc-msg");
      const avatar = el("img", "dc-msg__avatar");
      const customAvatar =
        extractUrlValue(item.avatar) ||
        extractUrlValue(item.avatarUrl) ||
        extractUrlValue(item.author?.avatar) ||
        extractUrlValue(item.author?.avatarUrl);
      avatar.src = (customAvatar && /^(https?:\/\/|\/)/i.test(customAvatar)) ? customAvatar : "/img/snoway-logo.png";
      avatar.alt = "";
      avatar.width = 40;
      avatar.height = 40;
      avatar.loading = "lazy";

      const content = el("div", "dc-msg__content");
      const authorName =
        extractTextValue(item.author) ||
        extractTextValue(item.authorName) ||
        extractTextValue(item.username) ||
        "Snoway Realms";
      const stamp = formatDiscordTime(item.timestamp);

      const meta = el("div", "dc-msg__meta");
      meta.append(el("span", "dc-msg__author", authorName));
      if (stamp) {
        meta.append(el("time", "dc-msg__time dc-msg__time--inline", stamp));
      }
      content.append(meta);

      const bodyWrap = el("div", "dc-msg__body");
      if (item.title) {
        const heading = el("h3", "dc-msg__heading");
        appendInlineMarkdown(heading, item.title);
        bodyWrap.append(heading);
      }
      const bodyText = extractTextValue(item.body) || extractTextValue(item.rawBody) || extractTextValue(item.content) || "";
      if (bodyText) {
        appendDiscordMarkdown(bodyWrap, bodyText);
      }
      content.append(bodyWrap);

      row.append(avatar, content);
      messageList.append(row);
    }

    channelBox.append(channelHeader, messageList);
    container.append(channelBox);
  }

  async function loadHandbook() {
    try {
      const res = await fetch("/api/content/handbook", { cache: "no-store", headers: { Accept: "application/json" } });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Hiba a betöltéskor");
      if (!data.configured) {
        statusEl.textContent = "A Discord kézikönyv csatornák még nincsenek beállítva a szerveren.";
        return;
      }
      statusEl.textContent = "Frissítve a hivatalos Discord csatornák alapján.";
      if (Array.isArray(data.rules) && data.rules.length) {
        rulesTitle.textContent = `#${data.rulesChannelName || "szabályzat"}`;
        renderDiscordChannel(rulesFeed, data.rulesChannelName || "szabályzat", data.rules);
        rulesSec.hidden = false;
      }
      if (Array.isArray(data.info) && data.info.length) {
        infoTitle.textContent = `#${data.infoChannelName || "információk"}`;
        renderDiscordChannel(infoFeed, data.infoChannelName || "információk", data.info);
        infoSec.hidden = false;
      }
      if ((!data.rules || !data.rules.length) && (!data.info || !data.info.length) && Array.isArray(data.items)) {
        rulesTitle.textContent = `#${data.channelName || "kézikönyv"}`;
        renderDiscordChannel(rulesFeed, data.channelName || "kézikönyv", data.items);
        rulesSec.hidden = false;
      }
    } catch (err) {
      statusEl.textContent = err.message || "Nem sikerült betölteni a kézikönyvet.";
    }
  }

  loadHandbook();
})();
