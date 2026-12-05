(() => {
  "use strict";

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const nf = new Intl.NumberFormat("hu-HU");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let publicAddress = $("[data-address]")?.textContent.trim() || "";
  let bluemapUrl = "";
  let bluemapOpened = false;
  let currentPlayer = null;

  async function getJson(url, options) {
    const response = await fetch(url, { cache: "no-store", ...options });
    let data = {};
    try { data = await response.json(); } catch { /* nem JSON válasz */ }
    if (!response.ok) throw new Error(data.error || "A kérés nem sikerült.");
    return data;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const MM_NAMED_COLORS = {
    black: "#000000", dark_blue: "#0000aa", dark_green: "#00aa00", dark_aqua: "#00aaaa",
    dark_red: "#aa0000", dark_purple: "#aa00aa", gold: "#ffaa00", gray: "#aaaaaa",
    dark_gray: "#555555", blue: "#5555ff", green: "#55ff55", aqua: "#55ffff",
    red: "#ff5555", light_purple: "#ff55ff", yellow: "#ffff55", white: "#ffffff"
  };

  const LEGACY_CODE_TO_MM = {
    "0": "<black>", "1": "<dark_blue>", "2": "<dark_green>", "3": "<dark_aqua>",
    "4": "<dark_red>", "5": "<dark_purple>", "6": "<gold>", "7": "<gray>",
    "8": "<dark_gray>", "9": "<blue>", "a": "<green>", "b": "<aqua>",
    "c": "<red>", "d": "<light_purple>", "e": "<yellow>", "f": "<white>",
    "l": "<bold>", "m": "<strikethrough>", "n": "<underlined>", "o": "<italic>",
    "r": "<reset>"
  };

  function legacyToMiniMessage(input) {
    let text = String(input || "");
    text = text.replace(/[§&]x(?:[§&]([0-9a-f])){6}/gi, match => {
      const hex = match.replace(/[§&]x/i, "").replace(/[§&]/g, "");
      return `<#${hex}>`;
    });
    text = text.replace(/[§&]#([0-9a-f]{6})/gi, "<#$1>");
    text = text.replace(/[§&]([0-9a-fk-or])/gi, (_, code) => {
      const lower = code.toLowerCase();
      if (lower === "k") return "";
      return LEGACY_CODE_TO_MM[lower] || "";
    });
    return text;
  }

  function parseHexColor(hex) {
    let clean = String(hex || "").replace(/^#/, "").trim();
    if (/^[0-9a-f]{3}$/i.test(clean)) {
      clean = clean.split("").map(c => c + c).join("");
    }
    if (!/^[0-9a-f]{6}$/i.test(clean)) return null;
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16)
    ];
  }

  function interpolateHex(c1, c2, t) {
    const r = Math.round(c1[0] + (c2[0] - c1[0]) * t);
    const g = Math.round(c1[1] + (c2[1] - c1[1]) * t);
    const b = Math.round(c1[2] + (c2[2] - c1[2]) * t);
    return `rgb(${r}, ${g}, ${b})`;
  }

  function renderMiniMessageInto(targetEl, rawText, fallbackText = "default", { preserveWhitespace = false } = {}) {
    if (!targetEl) return;
    const normalized = legacyToMiniMessage(rawText);
    const raw = preserveWhitespace ? normalized.replace(/[\r\n]+$/g, "") : normalized.trim();
    targetEl.replaceChildren();
    if (!raw) {
      if (fallbackText) targetEl.textContent = fallbackText;
      return;
    }
    if (!raw.includes("<") && !raw.includes(">")) {
      targetEl.textContent = raw;
      return;
    }
    const tokens = raw.split(/(<[^>]+>)/g).filter(Boolean);
    let activeColor = null;
    let activeGradient = null;
    let bold = false, italic = false, underline = false, strike = false;
    const styledChars = [];

    for (const tok of tokens) {
      if (tok.startsWith("<") && tok.endsWith(">")) {
        const inner = tok.slice(1, -1).trim();
        const lower = inner.toLowerCase();
        if (lower === "reset" || lower === "/reset") {
          activeGradient = null; activeColor = null; bold = false; italic = false; underline = false; strike = false;
        } else if (lower === "/gradient" || lower === "/rainbow") {
          activeGradient = null;
        } else if (lower === "/color" || lower === "/colour" || lower === "/c" || lower.startsWith("/#") || (lower.startsWith("/") && MM_NAMED_COLORS[lower.slice(1)])) {
          activeColor = null;
        } else if (lower.startsWith("gradient:")) {
          const stops = inner.slice("gradient:".length).split(":").map(s => parseHexColor(s.trim())).filter(Boolean);
          if (stops.length >= 2) { activeGradient = { stops }; activeColor = null; }
        } else if (lower === "rainbow" || lower.startsWith("rainbow:")) {
          activeGradient = { stops: [[255,85,85],[255,170,0],[255,255,85],[85,255,85],[85,255,255],[170,85,255]] };
          activeColor = null;
        } else if (lower === "b" || lower === "bold") bold = true;
        else if (lower === "/b" || lower === "/bold") bold = false;
        else if (lower === "i" || lower === "italic" || lower === "em") italic = true;
        else if (lower === "/i" || lower === "/italic" || lower === "/em") italic = false;
        else if (lower === "u" || lower === "underlined") underline = true;
        else if (lower === "/u" || lower === "/underlined") underline = false;
        else if (lower === "st" || lower === "strikethrough") strike = true;
        else if (lower === "/st" || lower === "/strikethrough") strike = false;
        else if (lower.startsWith("color:") || lower.startsWith("colour:") || lower.startsWith("c:")) {
          const val = lower.split(":")[1]?.trim() || "";
          const rgb = parseHexColor(val);
          if (rgb) { activeColor = `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`; activeGradient = null; }
          else if (MM_NAMED_COLORS[val]) { activeColor = MM_NAMED_COLORS[val]; activeGradient = null; }
        } else if (lower.startsWith("#")) {
          const rgb = parseHexColor(lower);
          if (rgb) { activeColor = `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`; activeGradient = null; }
        } else if (MM_NAMED_COLORS[lower]) {
          activeColor = MM_NAMED_COLORS[lower]; activeGradient = null;
        }
      } else {
        for (const ch of tok) {
          styledChars.push({ ch, color: activeColor, gradient: activeGradient ? activeGradient.stops : null, bold, italic, underline, strike });
        }
      }
    }

    if (!styledChars.length) {
      if (fallbackText) targetEl.textContent = fallbackText;
      return;
    }

    const gradIndices = styledChars.map((item, idx) => (item.gradient ? idx : -1)).filter(i => i !== -1);
    const totalGrad = gradIndices.length;

    styledChars.forEach((item, idx) => {
      const span = document.createElement("span");
      span.textContent = item.ch;
      if (item.gradient && item.gradient.length >= 2 && totalGrad > 0) {
        const pos = gradIndices.indexOf(idx);
        const t = totalGrad <= 1 ? 0 : pos / (totalGrad - 1);
        const segCount = item.gradient.length - 1;
        const scaled = t * segCount;
        const segIdx = Math.min(segCount - 1, Math.floor(scaled));
        span.style.color = interpolateHex(item.gradient[segIdx], item.gradient[segIdx + 1], scaled - segIdx);
      } else if (item.color) {
        span.style.color = item.color;
      }
      if (item.bold) span.style.fontWeight = "700";
      if (item.italic) span.style.fontStyle = "italic";
      const decos = [];
      if (item.underline) decos.push("underline");
      if (item.strike) decos.push("line-through");
      if (decos.length) span.style.textDecoration = decos.join(" ");
      targetEl.appendChild(span);
    });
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

    const flushQuote = () => {
      quoteNode = null;
      hasQuoteLines = false;
    };

    const flushPara = () => {
      paraNode = null;
    };

    for (const rawLine of lines) {
      const line = rawLine.trimEnd();

      if (line.trim() === ">") {
        flushPara();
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
        continue;
      }

      const headingMatch = line.match(/^(#{1,4})\s+(.*)$/);
      if (headingMatch) {
        flushPara();
        const level = Math.min(4, headingMatch[1].length + 2);
        const heading = el(`h${level}`, "dc-msg__heading");
        appendInlineMarkdown(heading, headingMatch[2]);
        container.append(heading);
        continue;
      }

      if (!paraNode) {
        paraNode = el("p");
        container.append(paraNode);
      } else {
        paraNode.append(el("br"));
      }
      appendInlineMarkdown(paraNode, line);
    }
  }

  function syncBluemapUi() {
    const wrap = $("#bluemapFrameWrap");
    const iframe = $("#bluemapFrame");
    const overlay = $("#bluemapOverlay");
    const openBtn = $("#bluemapOpenBtn");
    const hint = $("#bluemapHint");
    if (!wrap || !iframe || !overlay || !openBtn) return;

    if (!bluemapUrl) {
      wrap.classList.add("is-blurred");
      overlay.hidden = false;
      openBtn.disabled = true;
      if (hint) hint.textContent = "A BlueMap cím (BLUEMAP_URL) még nincs beállítva a .env fájlban.";
      return;
    }

    openBtn.disabled = false;
    if (!bluemapOpened) {
      wrap.classList.add("is-blurred");
      overlay.hidden = false;
      if (hint) hint.textContent = "A térkép megnyitásához kattints a Megnyitás gombra.";
    } else {
      if (!iframe.getAttribute("src")) {
        iframe.setAttribute("src", bluemapUrl);
      }
      wrap.classList.remove("is-blurred");
      overlay.hidden = true;
    }
  }

  $("#bluemapOpenBtn")?.addEventListener("click", () => {
    if (!bluemapUrl) return;
    bluemapOpened = true;
    syncBluemapUi();
  });

  async function loadConfig() {
    try {
      const cfg = await getJson("/api/config");
      if (cfg.address) {
        publicAddress = cfg.address;
        $$("[data-address]").forEach(node => { node.textContent = cfg.address; });
      }
      if (cfg.discordUrl && /^https:\/\//i.test(cfg.discordUrl)) {
        $$("[data-discord-link]").forEach(link => { link.href = cfg.discordUrl; });
        $$("[data-discord]").forEach(node => { node.hidden = false; });
      }
      if (cfg.contactEmail) {
        $$("[data-contact-link]").forEach(link => {
          link.href = `mailto:${cfg.contactEmail}`;
          link.textContent = cfg.contactEmail;
        });
        $$("[data-contact]").forEach(node => { node.hidden = false; });
      }
      bluemapUrl = cfg.bluemapEnabled ? "/bluemap/" : (cfg.bluemapUrl && /^(\/|https?:\/\/)/i.test(cfg.bluemapUrl) ? cfg.bluemapUrl : "");
      syncBluemapUi();
    } catch {
      syncBluemapUi();
    }
  }

  const navLinks = $("#navLinks"), menuButton = $("#menuButton"), navBubble = $("#navBubble");
  const mobileNavMq = window.matchMedia("(max-width: 760px)");

  function closeNavBubble() {
    if (!navBubble) return;
    navBubble.hidden = true;
    if (mobileNavMq.matches && menuButton) {
      menuButton.setAttribute("aria-expanded", "false");
      menuButton.setAttribute("aria-label", "Menü megnyitása");
    }
  }

  function syncMenuMode() {
    if (!navLinks || !menuButton) return;
    if (mobileNavMq.matches) {
      closeNavBubble();
      menuButton.setAttribute("aria-controls", "navBubble");
    } else {
      closeNavBubble();
      const visible = !navLinks.classList.contains("is-collapsed");
      menuButton.setAttribute("aria-controls", "navLinks");
      menuButton.setAttribute("aria-expanded", String(visible));
      menuButton.setAttribute("aria-label", visible ? "Menü elrejtése" : "Menü megjelenítése");
    }
  }

  menuButton?.addEventListener("click", event => {
    event.stopPropagation();
    if (mobileNavMq.matches) {
      if (!navBubble) return;
      const willOpen = navBubble.hidden;
      navBubble.hidden = !willOpen;
      menuButton.setAttribute("aria-expanded", String(willOpen));
      menuButton.setAttribute("aria-label", willOpen ? "Menü bezárása" : "Menü megnyitása");
    } else if (navLinks) {
      const willShow = navLinks.classList.contains("is-collapsed");
      navLinks.classList.toggle("is-collapsed", !willShow);
      menuButton.setAttribute("aria-expanded", String(willShow));
      menuButton.setAttribute("aria-label", willShow ? "Menü elrejtése" : "Menü megjelenítése");
    }
  });

  navBubble?.addEventListener("click", event => {
    if (event.target.closest("a")) closeNavBubble();
  });

  document.addEventListener("click", event => {
    if (navBubble && !navBubble.hidden && !navBubble.contains(event.target) && !menuButton?.contains(event.target)) {
      closeNavBubble();
    }
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && navBubble && !navBubble.hidden) {
      closeNavBubble();
      menuButton?.focus();
    }
  });

  if (typeof mobileNavMq.addEventListener === "function") {
    mobileNavMq.addEventListener("change", syncMenuMode);
  }
  syncMenuMode();

  const clockFormat = new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const dateFormat = new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", year: "numeric", month: "long", day: "numeric", weekday: "long" });
  function updateClock() {
    const now = new Date();
    $("#clock").textContent = clockFormat.format(now);
    $("#date").textContent = dateFormat.format(now);
  }
  updateClock();
  setInterval(updateClock, 15_000);

  function renderHeads(names, total) {
    const list = $("#onlineHeads");
    const items = names.map(name => {
      const li = el("li");
      const img = el("img");
      img.src = `https://mc-heads.net/avatar/${encodeURIComponent(name)}/36`;
      img.alt = name;
      img.title = name;
      img.width = 36;
      img.height = 36;
      img.loading = "lazy";
      li.append(img);
      return li;
    });
    if (total > names.length && names.length) items.push(el("li", "heads__more", `+${nf.format(total - names.length)}`));
    list.replaceChildren(...items);
  }

  function setOnlineState(online, text) {
    ["#signal", "#heroDot"].forEach(sel => $(sel)?.classList.toggle("is-online", online));
    const heroOnline = $("#heroOnline");
    if (heroOnline) heroOnline.textContent = text;
  }

  async function refreshServer() {
    const count = $("#playerCount");
    try {
      const data = await getJson("/api/server-status");
      const online = Boolean(data.online);
      const players = data.players || {};
      const current = Number(players.online) || 0;
      if (online) {
        setOnlineState(true, `${nf.format(current)} játékos online`);
        count.textContent = `${nf.format(current)} / ${nf.format(players.max || 0)}`;
      } else {
        setOnlineState(false, "A szerver most offline");
        count.textContent = "Offline";
      }
      $("#version").textContent = data.version || "—";
      $("#software").textContent = data.software || "—";
      const sourceLines = Array.isArray(data.motd?.raw) && data.motd.raw.length
        ? data.motd.raw
        : (Array.isArray(data.motd?.clean) ? data.motd.clean : []);
      const expandedLines = sourceLines
        .flatMap(entry => String(entry ?? "").split(/\r?\n/))
        .map(line => line.replace(/\s+$/g, ""));
      const nonEmptyLines = expandedLines.filter(line => line.length > 0);
      const motdBox = $("#motd");
      if (nonEmptyLines.length) {
        motdBox.replaceChildren(...expandedLines.map(line => {
          const p = el("p", "server-row__motd-line");
          if (line.length > 0) {
            renderMiniMessageInto(p, line, "", { preserveWhitespace: true });
          } else {
            p.textContent = " ";
          }
          return p;
        }));
      } else {
        motdBox.replaceChildren(...(online ? [] : [el("p", "", "A szerver most nem érhető el.")]));
      }
      renderHeads(Array.isArray(players.sample) ? players.sample : [], current);
    } catch (error) {
      setOnlineState(false, "Állapot ismeretlen");
      count.textContent = "Nem elérhető";
      $("#motd").replaceChildren(el("p", "", error.message || "Nem sikerült lekérni a szerver állapotát."));
    }
  }
  $("#refreshButton").addEventListener("click", refreshServer);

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
  const longDate = new Intl.DateTimeFormat("hu-HU", { year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const shortDiscordTime = new Intl.DateTimeFormat("hu-HU", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const formatDate = value => { const d = parseDate(value); return d ? longDate.format(d) : "Nincs adat"; };
  const formatDiscordTime = value => { const d = parseDate(value); return d ? shortDiscordTime.format(d) : ""; };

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

  async function loadStoryFeed() {
    const feed = $("#storyFeed");
    const channelLink = $("#storyChannelLink");
    if (!feed) return;
    try {
      const data = await getJson("/api/content/story");
      if (channelLink && channelLink.getAttribute("href") && channelLink.getAttribute("href") !== "#") {
        channelLink.hidden = false;
      }
      const items = Array.isArray(data.items) ? data.items : [];
      if (!items.length) {
        feed.replaceChildren(el("p", "dc-empty", "Jelenleg nincs megjeleníthető Discord-üzenet."));
        return;
      }

      const rawChannelName =
        extractTextValue(data.channelName) ||
        extractTextValue(data.channel) ||
        extractTextValue(items[0]?.channelName) ||
        extractTextValue(items[0]?.channel) ||
        "történet";
      const cleanChannelName = rawChannelName.replace(/^#+\s*/, "") || "történet";

      const channelBox = el("div", "dc-channel");
      const channelHeader = el("div", "dc-channel__bar");
      const hash = el("span", "dc-channel__hash", "#");
      const chName = el("span", "dc-channel__name", cleanChannelName);
      channelHeader.append(hash, chName);

      const messageList = el("div", "dc-messages");
      const rows = items.slice(-5).reverse().map(item => {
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
          "";
        const authorTag =
          extractTextValue(item.tag) ||
          extractTextValue(item.roleBadge) ||
          extractTextValue(item.badge) ||
          extractTextValue(item.author?.tag) ||
          extractTextValue(item.author?.role) ||
          "";
        const stamp = formatDiscordTime(item.timestamp);
        if (authorName || stamp) {
          const meta = el("div", "dc-msg__meta");
          if (authorName) {
            meta.append(el("span", "dc-msg__author", authorName));
          }
          if (authorTag) {
            meta.append(el("span", "dc-msg__tag", authorTag));
          }
          if (stamp) {
            meta.append(el("time", authorName ? "dc-msg__time dc-msg__time--inline" : "dc-msg__time", stamp));
          }
          content.append(meta);
        }

        const bodyWrap = el("div", "dc-msg__body");
        const bodyText = extractTextValue(item.body) || extractTextValue(item.content) || "";
        if (bodyText) {
          appendDiscordMarkdown(bodyWrap, bodyText);
        }
        content.append(bodyWrap);

        row.append(avatar, content);
        return row;
      });

      messageList.replaceChildren(...rows);
      channelBox.append(channelHeader, messageList);
      feed.replaceChildren(channelBox);
    } catch (error) {
      feed.replaceChildren(el("p", "dc-empty", error.message || "Nem sikerült betölteni a Discord-üzeneteket."));
    }
  }

  let copyTimer;
  async function copyAddress() {
    const status = $("[data-copy-status]");
    try {
      await navigator.clipboard.writeText(publicAddress);
      status.textContent = `Kimásolva: ${publicAddress} – illeszd be a Minecraftban.`;
    } catch {
      status.textContent = `Másold ki kézzel: ${publicAddress}`;
    }
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => { status.textContent = ""; }, 4000);
  }
  $$("[data-copy-ip]").forEach(button => button.addEventListener("click", copyAddress));

  const dialog = $("#loginDialog"), form = $("#loginForm"), message = $("#loginMessage");
  const loginButton = $("#loginButton");

  function openLogin() {
    if (!dialog || !form) return;
    if (message) message.textContent = "";
    if (!dialog.open) {
      try {
        if (typeof dialog.showModal === "function") {
          dialog.showModal();
        } else {
          dialog.setAttribute("open", "");
        }
      } catch {
        dialog.setAttribute("open", "");
      }
    }
    const userField = form.elements?.username || form.querySelector('input[name="username"]');
    userField?.focus();
  }
  function closeLogin() {
    if (!dialog) return;
    try {
      if (typeof dialog.close === "function" && dialog.open) dialog.close();
      else dialog.removeAttribute("open");
    } catch {
      dialog.removeAttribute("open");
    }
    loginButton?.focus();
  }
  loginButton?.addEventListener("click", event => {
    event.preventDefault();
    if (currentPlayer) {
      const prof = $("#profil");
      if (prof) {
        prof.hidden = false;
        prof.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
      }
    } else {
      openLogin();
    }
  });
  $("#loginClose")?.addEventListener("click", closeLogin);
  dialog?.addEventListener("click", event => { if (event.target === dialog) closeLogin(); });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && dialog?.open) closeLogin();
  });

  const formatNumber = value => (value === null || value === undefined || !Number.isFinite(Number(value)) ? null : nf.format(Number(value)));

  function prettyItemName(id) {
    return String(id || "")
      .replace(/^minecraft:/i, "")
      .split("_")
      .filter(Boolean)
      .map(w => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
  }

  function itemIconUrls(id) {
    const clean = String(id || "").toLowerCase().replace(/^minecraft:/, "");
    return [
      `https://raw.githubusercontent.com/InventivetalentDev/minecraft-assets/1.21.4/assets/minecraft/textures/item/${clean}.png`,
      `https://raw.githubusercontent.com/InventivetalentDev/minecraft-assets/1.21.4/assets/minecraft/textures/block/${clean}.png`,
      `https://mc.nerothe.com/img/1.21.4/minecraft_${clean}.png`
    ];
  }

  function createMcSlotElement(item, placeholderLabel = "") {
    const slot = el("div", item ? "mc-slot mc-slot--filled" : "mc-slot");
    if (!item) {
      if (placeholderLabel) {
        slot.append(el("span", "mc-slot__placeholder", placeholderLabel));
      }
      return slot;
    }

    if (item.enchanted) slot.classList.add("mc-slot--enchanted");
    const label = item.displayName || prettyItemName(item.id);
    const fullTitle = item.count > 1 ? `${label} (${item.count} db)` : label;
    slot.title = fullTitle;
    slot.setAttribute("aria-label", fullTitle);

    const urls = itemIconUrls(item.id);
    const img = el("img", "mc-slot__icon");
    img.alt = label;
    img.loading = "lazy";
    let urlIdx = 0;
    img.src = urls[0];
    img.addEventListener("error", () => {
      urlIdx += 1;
      if (urlIdx < urls.length) {
        img.src = urls[urlIdx];
      } else {
        img.remove();
        const fallback = el("span", "mc-slot__fallback", prettyItemName(item.id).slice(0, 6));
        slot.prepend(fallback);
      }
    });
    slot.append(img);

    if (item.count > 1) {
      slot.append(el("span", "mc-slot__count", String(item.count)));
    }

    const tip = el("span", "mc-slot__tip", fullTitle);
    slot.append(tip);
    return slot;
  }

  function renderInventorySection(hostContainer, inventory) {
    if (!hostContainer) return;
    let invWrap = hostContainer.querySelector(".mc-inv-panel");
    if (!invWrap) {
      invWrap = el("div", "mc-inv-panel");
      hostContainer.append(invWrap);
    }
    invWrap.replaceChildren();

    const header = el("div", "mc-inv-panel__head");
    header.append(el("h4", "mc-inv-panel__title", "Játékos Inventory"));
    if (inventory && inventory.hasInventory) {
      header.append(el("span", "mc-inv-panel__badge", `${inventory.itemCount} tárgy`));
    }
    invWrap.append(header);

    if (!inventory || !Array.isArray(inventory.slots)) {
      invWrap.append(el("p", "mc-inv-panel__empty", "Nincs mentett inventory adat ehhez a játékoshoz."));
      if (currentPlayer?._debug) {
        const det = document.createElement("details");
        det.style.marginTop = "10px";
        det.style.fontSize = "0.78rem";
        det.style.color = "var(--muted)";
        const sum = document.createElement("summary");
        sum.textContent = "Adatbázis diagnosztika (táblák & oszlopok)";
        sum.style.cursor = "pointer";
        const pre = document.createElement("pre");
        pre.style.whiteSpace = "pre-wrap";
        pre.style.wordBreak = "break-all";
        pre.style.marginTop = "6px";
        pre.textContent = JSON.stringify(currentPlayer._debug, null, 2);
        det.append(sum, pre);
        invWrap.append(det);
      }
      return;
    }

    const board = el("div", "mc-inv-board");

    const gearCol = el("div", "mc-inv-gear");
    const armorOrder = [
      { idx: 3, label: "Sisak" },
      { idx: 2, label: "Mellvért" },
      { idx: 1, label: "Nadrág" },
      { idx: 0, label: "Csizma" }
    ];
    for (const { idx, label } of armorOrder) {
      gearCol.append(createMcSlotElement(inventory.armor?.[idx] || null, label));
    }
    gearCol.append(createMcSlotElement(inventory.offhand || null, "Bal kéz"));

    const storageCol = el("div", "mc-inv-storage");
    const mainGrid = el("div", "mc-inv-grid");
    for (let i = 9; i < 36; i++) {
      mainGrid.append(createMcSlotElement(inventory.slots[i] || null));
    }
    const hotbarGrid = el("div", "mc-inv-grid mc-inv-grid--hotbar");
    for (let i = 0; i < 9; i++) {
      hotbarGrid.append(createMcSlotElement(inventory.slots[i] || null));
    }
    storageCol.append(mainGrid, hotbarGrid);

    board.append(gearCol, storageCol);
    invWrap.append(board);
  }

  function buildPlayerEntries(player) {
    const aura = player.auraSkills;
    const hours = formatNumber(player.hoursPlayed);
    const balance = formatNumber(player.balance);
    return [
      ["Játékidő", hours === null ? null : `${hours} óra`],
      ["AuraSkills összszint", formatNumber(aura?.totalLevel)],
      ["Ölések", formatNumber(player.kills)],
      ["Halálok", formatNumber(player.deaths)],
      ["K/D arány", player.kd ?? null],
      ["Egyenleg", balance === null ? null : `${balance}`],
      ["XP szint", formatNumber(player.xpLevel)],
      ["Letett blokkok", formatNumber(player.blocksPlaced)],
      ["Inventory", player.inventory ? (player.inventory.hasInventory ? `${player.inventory.itemCount} tárgy` : "Üres") : null]
    ];
  }

  function renderStatsGrid(container, entries) {
    container.replaceChildren(...entries.map(([label, value]) => {
      const slot = el("div", value === null ? "slot slot--empty" : "slot");
      slot.append(el("span", "", label), el("strong", "", value === null ? "—" : String(value)));
      return slot;
    }));
  }

  function renderProfile(player) {
    currentPlayer = player;
    $("#profileName").textContent = player.name;
    $("#profileTitle").textContent = `${player.name} profilja`;
    renderMiniMessageInto($("#profileRank"), player.rankRaw || player.rank || "default", player.rank || "default");
    $("#profileRegistered").textContent = formatDate(player.registeredAt);
    $("#profileLastLogin").textContent = formatDate(player.lastLoginAt);

    const avatar = $("#profileAvatar"), body = $("#profileBody");
    avatar.src = player.skins?.avatar || "";
    avatar.alt = "";
    body.src = player.skins?.body || "";
    body.alt = `${player.name} skinje`;

    const statsGrid = $("#stats");
    renderStatsGrid(statsGrid, buildPlayerEntries(player));
    renderInventorySection(statsGrid?.parentElement, player.inventory);

    $("#profil").hidden = false;
    const btnText = $("#loginButtonText");
    if (btnText) {
      btnText.textContent = player.name;
      btnText.hidden = false;
    }
    loginButton?.classList.add("is-logged-in");
    const navIcon = $("#loginButtonIcon");
    const navAvatar = $("#loginButtonAvatar");
    if (navAvatar && player.skins?.avatar) {
      navAvatar.src = player.skins.avatar;
      navAvatar.hidden = false;
      navAvatar.style.display = "block";
      if (navIcon) {
        navIcon.hidden = true;
        navIcon.style.display = "none";
      }
    } else {
      if (navAvatar) {
        navAvatar.hidden = true;
        navAvatar.style.display = "none";
      }
      if (navIcon) {
        navIcon.hidden = false;
        navIcon.style.display = "";
      }
    }
    loginButton?.setAttribute("aria-label", `Belépve: ${player.name}. Profil megnyitása`);
  }

  function renderLookupPlayer(player) {
    const resultBox = $("#lookupResult");
    if (!resultBox) return;
    $("#lookupName").textContent = player.name;
    renderMiniMessageInto($("#lookupRank"), player.rankRaw || player.rank || "default", player.rank || "default");
    $("#lookupRegistered").textContent = formatDate(player.registeredAt);
    $("#lookupLastLogin").textContent = formatDate(player.lastLoginAt);

    const avatar = $("#lookupAvatar"), body = $("#lookupBody");
    avatar.src = player.skins?.avatar || "";
    avatar.alt = "";
    body.src = player.skins?.body || "";
    body.alt = `${player.name} skinje`;

    const lookupStats = $("#lookupStats");
    renderStatsGrid(lookupStats, buildPlayerEntries(player));
    renderInventorySection(lookupStats?.parentElement, player.inventory);
    resultBox.hidden = false;
  }

  $("#playerLookupForm")?.addEventListener("submit", async event => {
    event.preventDefault();
    const input = $("#lookupUsername");
    const msg = $("#lookupMessage");
    const btn = $("#lookupSubmitBtn");
    const resultBox = $("#lookupResult");
    const username = String(input?.value || "").trim();

    if (!username) {
      if (resultBox) resultBox.hidden = true;
      msg.classList.remove("is-info");
      msg.textContent = "Írj be egy játékosnevet.";
      input?.focus();
      return;
    }

    btn.disabled = true;
    msg.classList.add("is-info");
    msg.textContent = "Adatok lekérése…";
    try {
      const data = await getJson(`/api/player/${encodeURIComponent(username)}`);
      if (!data.ok || !data.player) throw new Error("Nem található ilyen játékos.");
      msg.textContent = "";
      renderLookupPlayer(data.player);
    } catch (error) {
      if (resultBox) resultBox.hidden = true;
      msg.classList.remove("is-info");
      msg.textContent = error.message || "Nem sikerült lekérdezni a játékos adatait.";
    } finally {
      btn.disabled = false;
    }
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const username = form.elements.username.value.trim();
    const password = form.elements.password.value;
    if (!username || !password) {
      message.classList.remove("is-info");
      message.textContent = "Add meg a játékosneved és a jelszavad.";
      return;
    }
    const submit = form.querySelector("button[type=submit]");
    submit.disabled = true;
    message.classList.add("is-info");
    message.textContent = "Belépés…";
    try {
      const result = await getJson("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password })
      });
      if (!result.ok || !result.player) throw new Error("A belépés nem sikerült.");
      form.reset();
      message.textContent = "";
      closeLogin();
      renderProfile(result.player);
      $("#profil").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
      $("#profileTitle").setAttribute("tabindex", "-1");
      $("#profileTitle").focus({ preventScroll: true });
    } catch (error) {
      message.classList.remove("is-info");
      message.textContent = error.message || "Nem sikerült elérni a belépési szolgáltatást.";
      form.elements.password.value = "";
      form.elements.password.focus();
    } finally {
      submit.disabled = false;
    }
  });

  $("#loginSubmitBtn")?.addEventListener("click", event => {
    if (form && typeof form.requestSubmit === "function") {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  $("#logoutButton").addEventListener("click", () => {
    currentPlayer = null;
    $("#profil").hidden = true;
    $("#stats").replaceChildren();
    $("#profil .mc-inv-panel")?.remove();
    const btnText = $("#loginButtonText");
    if (btnText) {
      btnText.textContent = "";
      btnText.hidden = true;
    }
    loginButton?.classList.remove("is-logged-in");
    const navIcon = $("#loginButtonIcon");
    const navAvatar = $("#loginButtonAvatar");
    if (navAvatar) { navAvatar.hidden = true; navAvatar.src = ""; }
    if (navIcon) { navIcon.hidden = false; navIcon.style.display = ""; }
    loginButton?.setAttribute("aria-label", "Játékos belépés");
    loginButton?.focus();
  });

  function startSnow() {
    const canvas = $("#snow");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    let flakes = [], width = 0, height = 0, running = !reduceMotion, visible = true, frame = 0;

    function resize() {
      const rect = canvas.getBoundingClientRect();
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.round(rect.width * scale);
      height = Math.round(rect.height * scale);
      canvas.width = width;
      canvas.height = height;
      const count = Math.round(Math.min(90, (rect.width * rect.height) / 14000));
      flakes = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        size: (Math.random() < 0.25 ? 4 : 2) * scale * 1.5,
        speed: (0.25 + Math.random() * 0.6) * scale,
        drift: Math.random() * Math.PI * 2
      }));
      draw();
    }

    function draw() {
      ctx.clearRect(0, 0, width, height);
      for (const flake of flakes) {
        ctx.fillStyle = flake.size > 5 ? "rgba(238,246,255,.85)" : "rgba(200,228,255,.55)";
        ctx.fillRect(Math.round(flake.x), Math.round(flake.y), Math.round(flake.size), Math.round(flake.size));
      }
    }

    function tick() {
      frame = 0;
      if (!running || !visible || document.hidden) return;
      for (const flake of flakes) {
        flake.y += flake.speed;
        flake.drift += 0.01;
        flake.x += Math.sin(flake.drift) * 0.3;
        if (flake.y > height) { flake.y = -flake.size; flake.x = Math.random() * width; }
      }
      draw();
      frame = requestAnimationFrame(tick);
    }
    const kick = () => { if (!frame && running) frame = requestAnimationFrame(tick); };

    new IntersectionObserver(entries => { visible = entries[0].isIntersecting; kick(); }).observe(canvas);
    document.addEventListener("visibilitychange", kick);
    let resizeTimer;
    window.addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(resize, 150); });
    resize();
    kick();
  }

  loadConfig();
  refreshServer();
  loadStoryFeed();
  setInterval(refreshServer, 60_000);
  setInterval(loadStoryFeed, 120_000);
  startSnow();
})();
