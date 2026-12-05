(() => {
  "use strict";

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function appendInlineMarkdown(parent, text) {
    const raw = String(text || "");
    // Sorrend: spoiler ||...||, félkövér **...**, dőlt *...*, kód `...`
    const tokenPattern = /(\|\|[^|]+\|\||\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
    let lastIndex = 0;
    let match;

    while ((match = tokenPattern.exec(raw)) !== null) {
      if (match.index > lastIndex) {
        parent.append(raw.slice(lastIndex, match.index));
      }
      const token = match[0];
      if (token.startsWith("||") && token.endsWith("||")) {
        const spoiler = el("span", "dc-spoiler");
        spoiler.setAttribute("role", "button");
        spoiler.setAttribute("tabindex", "0");
        spoiler.setAttribute("aria-label", "Rejtett szöveg megjelenítése");
        appendInlineMarkdown(spoiler, token.slice(2, -2));
        const reveal = () => spoiler.classList.add("is-revealed");
        spoiler.addEventListener("click", reveal);
        spoiler.addEventListener("keydown", e => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            reveal();
          }
        });
        parent.append(spoiler);
      } else if (token.startsWith("**") && token.endsWith("**")) {
        const strong = el("strong");
        appendInlineMarkdown(strong, token.slice(2, -2));
        parent.append(strong);
      } else if (token.startsWith("*") && token.endsWith("*")) {
        const em = el("em");
        appendInlineMarkdown(em, token.slice(1, -1));
        parent.append(em);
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

    for (const rawLine of lines) {
      const line = rawLine.trimEnd();

      if (line.trim() === ">") {
        if (!quoteNode) {
          quoteNode = el("blockquote", "dc-msg__quote");
          container.append(quoteNode);
        } else {
          quoteNode.append(el("div", "dc-msg__quote-gap"));
        }
        continue;
      }

      const quoteMatch = line.match(/^>\s?(.*)$/);
      if (quoteMatch) {
        if (!quoteNode) {
          quoteNode = el("blockquote", "dc-msg__quote");
          container.append(quoteNode);
        } else {
          quoteNode.append(el("br"));
        }
        appendInlineMarkdown(quoteNode, quoteMatch[1]);
        continue;
      }

      quoteNode = null;

      if (!line.trim()) {
        container.append(el("div", "dc-msg__spacer"));
        continue;
      }

      const headingMatch = line.match(/^(#{1,4})\s+(.*)$/);
      if (headingMatch) {
        const level = Math.min(4, headingMatch[1].length + 2);
        const heading = el(`h${level}`, `dc-msg__heading dc-msg__h${headingMatch[1].length}`);
        appendInlineMarkdown(heading, headingMatch[2]);
        container.append(heading);
        continue;
      }

      const p = el("p");
      appendInlineMarkdown(p, line);
      container.append(p);
    }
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

  const timeOnly = new Intl.DateTimeFormat("hu-HU", { hour: "2-digit", minute: "2-digit" });
  const fullDiscordDate = new Intl.DateTimeFormat("hu-HU", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });

  function formatDiscordStamp(value) {
    const d = parseDate(value);
    if (!d) return "";
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const diffDays = Math.round((today - target) / 86_400_000);
    if (diffDays === 0) return `ma ${timeOnly.format(d)}-kor`;
    if (diffDays === 1) return `tegnap ${timeOnly.format(d)}-kor`;
    return fullDiscordDate.format(d);
  }

  function renderDiscordChannel(target, { channelName, items, emptyText }) {
    if (!target) return;
    if (!Array.isArray(items) || !items.length) {
      target.replaceChildren(el("p", "dc-empty", emptyText || "Jelenleg nincs megjeleníthető Discord-üzenet."));
      return;
    }

    const channelBox = el("div", "dc-channel");
    const channelHeader = el("div", "dc-channel__bar");
    channelHeader.append(
      el("span", "dc-channel__hash", "#"),
      el("span", "dc-channel__name", channelName || "csatorna")
    );

    const messageList = el("div", "dc-messages");
    const rows = items.map(item => {
      const row = el("article", "dc-msg");
      const avatar = el("img", "dc-msg__avatar");
      avatar.src = item.author?.avatar || "/img/server-icon.png";
      avatar.alt = "";
      avatar.width = 40;
      avatar.height = 40;
      avatar.loading = "lazy";
      avatar.onerror = () => { avatar.src = "/img/server-icon.png"; };

      const content = el("div", "dc-msg__content");
      const meta = el("div", "dc-msg__meta");
      const authorName = el("span", "dc-msg__author", item.author?.name || "Nodayy");
      meta.append(authorName);

      const stamp = formatDiscordStamp(item.timestamp);
      if (stamp) {
        meta.append(el("time", "dc-msg__time", stamp));
      }
      content.append(meta);

      const bodyWrap = el("div", "dc-msg__body");
      const sourceText = item.rawBody || item.body || "";
      appendDiscordMarkdown(bodyWrap, sourceText);
      content.append(bodyWrap);

      row.append(avatar, content);
      return row;
    });

    messageList.replaceChildren(...rows);
    channelBox.append(channelHeader, messageList);
    target.replaceChildren(channelBox);
  }

  window.SnowayDiscord = {
    appendDiscordMarkdown,
    renderDiscordChannel,
    formatDiscordStamp
  };
})();
