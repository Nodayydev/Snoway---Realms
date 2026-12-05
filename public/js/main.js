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

  const FALLBACK_IMAGES = ["/img/snoway-logo.png", "/img/logo.svg", "/img/server-icon.png", "/img/favicon.svg"];
  function attachImageFallback(img, candidates = FALLBACK_IMAGES) {
    if (!img) return;
    let idx = 0;
    img.addEventListener("error", () => {
      while (idx < candidates.length) {
        const next = candidates[idx++];
        if (next && img.getAttribute("src") !== next) {
          img.setAttribute("src", next);
          return;
        }
      }
    });
  }

  const MM_NAMED_COLORS = {
    black: "#000000",
    dark_blue: "#0000aa",
    dark_green: "#00aa00",
    dark_aqua: "#00aaaa",
    dark_red: "#aa0000",
    dark_purple: "#aa00aa",
    gold: "#ffaa00",
    gray: "#aaaaaa",
    dark_gray: "#555555",
    blue: "#5555ff",
    green: "#55ff55",
    aqua: "#55ffff",
    red: "#ff5555",
    light_purple: "#ff55ff",
    yellow: "#ffff55",
    white: "#ffffff"
  };

  function parseHexColor(hex) {
    const clean = String(hex || "").replace(/^#/, "").trim();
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

  function renderMiniMessageInto(targetEl, rawText, fallbackText = "default") {
    if (!targetEl) return;
    const raw = String(rawText || "").trim();
    targetEl.replaceChildren();

    if (!raw) {
      targetEl.textContent = fallbackText;
      return;
    }

    if (!raw.includes("<") && !raw.includes(">")) {
      targetEl.textContent = raw;
      return;
    }

    const tokenRegex = /(<[^>]+>)/g;
    const tokens = raw.split(tokenRegex).filter(Boolean);

    let activeColor = null;
    let activeGradient = null;
    let bold = false;
    let italic = false;
    let underline = false;
    let strike = false;

    const styledChars = [];

    for (const tok of tokens) {
      if (tok.startsWith("<") && tok.endsWith(">")) {
        const inner = tok.slice(1, -1).trim();
        const lower = inner.toLowerCase();

        if (lower === "/gradient" || lower === "reset" || lower === "/reset") {
          activeGradient = null;
          activeColor = null;
          bold = false;
          italic = false;
          underline = false;
          strike = false;
        } else if (lower.startsWith("gradient:")) {
          const parts = inner.slice("gradient:".length).split(":").map(s => s.trim()).filter(Boolean);
          const parsedStops = parts.map(parseHexColor).filter(Boolean);
          if (parsedStops.length >= 2) {
            activeGradient = { stops: parsedStops };
            activeColor = null;
          }
        } else if (lower === "rainbow" || lower.startsWith("rainbow:")) {
          activeGradient = {
            stops: [
              [255, 85, 85],
              [255, 170, 0],
              [255, 255, 85],
              [85, 255, 85],
              [85, 255, 255],
              [170, 85, 255]
            ]
          };
          activeColor = null;
        } else if (lower === "b" || lower === "bold") {
          bold = true;
        } else if (lower === "/b" || lower === "/bold") {
          bold = false;
        } else if (lower === "i" || lower === "italic" || lower === "em") {
          italic = true;
        } else if (lower === "/i" || lower === "/italic" || lower === "/em") {
          italic = false;
        } else if (lower === "u" || lower === "underlined") {
          underline = true;
        } else if (lower === "/u" || lower === "/underlined") {
          underline = false;
        } else if (lower === "st" || lower === "strikethrough") {
          strike = true;
        } else if (lower === "/st" || lower === "/strikethrough") {
          strike = false;
        } else if (lower.startsWith("#")) {
          const rgb = parseHexColor(lower);
          if (rgb) {
            activeColor = `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
            activeGradient = null;
          }
        } else if (lower.startsWith("color:#") || lower.startsWith("#")) {
          const hexPart = lower.replace(/^color:/, "");
          const rgb = parseHexColor(hexPart);
          if (rgb) {
            activeColor = `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
            activeGradient = null;
          }
        } else if (MM_NAMED_COLORS[lower]) {
          activeColor = MM_NAMED_COLORS[lower];
          activeGradient = null;
        } else if (lower.startsWith("/") && MM_NAMED_COLORS[lower.slice(1)]) {
          activeColor = null;
        }
      } else {
        for (const ch of tok) {
          styledChars.push({
            ch,
            color: activeColor,
            gradient: activeGradient ? activeGradient.stops : null,
            bold,
            italic,
            underline,
            strike
          });
        }
      }
    }

    if (styledChars.length === 0) {
      targetEl.textContent = fallbackText;
      return;
    }

    const gradIndices = styledChars.map((item, idx) => (item.gradient ? idx : -1)).filter(i => i !== -1);
    const totalGrad = gradIndices.length;

    styledChars.forEach((item, idx) => {
      const span = document.createElement("span");
      span.textContent = item.ch;

      if (item.gradient && item.gradient.length >= 2 && totalGrad > 0) {
        const posInGrad = gradIndices.indexOf(idx);
        const t = totalGrad <= 1 ? 0 : posInGrad / (totalGrad - 1);
        const segCount = item.gradient.length - 1;
        const scaled = t * segCount;
        const segIdx = Math.min(segCount - 1, Math.floor(scaled));
        const localT = scaled - segIdx;
        span.style.color = interpolateHex(item.gradient[segIdx], item.gradient[segIdx + 1], localT);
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

  function enableSkinRotator(modelBox, imgEl) {
    if (!modelBox || !imgEl) return;
    if (modelBox.dataset.rotatorBound === "1") return;
    modelBox.dataset.rotatorBound = "1";

    let yaw = 24;
    let dragging = false;
    let startX = 0;
    let startYaw = 24;

    modelBox.style.touchAction = "none";
    modelBox.style.cursor = "grab";
    modelBox.style.perspective = "700px";
    modelBox.title = "Húzd balra vagy jobbra a forgatáshoz";

    imgEl.draggable = false;
    imgEl.style.userSelect = "none";
    imgEl.style.webkitUserDrag = "none";
    imgEl.style.transformStyle = "preserve-3d";
    imgEl.style.transition = "transform 140ms ease-out";

    function applyTransform() {
      const rad = (yaw * Math.PI) / 180;
      const scaleX = Math.max(0.28, Math.abs(Math.cos(rad)));
      imgEl.style.transform = `rotateY(${yaw}deg) scaleX(${scaleX.toFixed(3)})`;
    }

    applyTransform();

    modelBox.addEventListener("pointerdown", event => {
      if (event.button !== undefined && event.button !== 0 && event.pointerType === "mouse") return;
      dragging = true;
      startX = event.clientX;
      startYaw = yaw;
      modelBox.style.cursor = "grabbing";
      imgEl.style.transition = "none";
      try { modelBox.setPointerCapture(event.pointerId); } catch { /* ignore */ }
    });

    modelBox.addEventListener("pointermove", event => {
      if (!dragging) return;
      const dx = event.clientX - startX;
      yaw = startYaw + dx * 0.9;
      applyTransform();
    });

    function stopDrag(event) {
      if (!dragging) return;
      dragging = false;
      modelBox.style.cursor = "grab";
      imgEl.style.transition = "transform 180ms ease-out";
      if (event && event.pointerId !== undefined) {
        try { modelBox.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
      }
    }

    modelBox.addEventListener("pointerup", stopDrag);
    modelBox.addEventListener("pointercancel", stopDrag);
    modelBox.addEventListener("lostpointercapture", stopDrag);
  }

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
      if (!iframe.src) {
        iframe.src = bluemapUrl;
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
      bluemapUrl = cfg.bluemapUrl && /^https?:\/\//i.test(cfg.bluemapUrl) ? cfg.bluemapUrl : "";
      syncBluemapUi();
    } catch {
      syncBluemapUi();
    }
  }

  const drawer = $("#drawer"), scrim = $("#scrim"), menuButton = $("#menuButton");
  function setMenu(open) {
    drawer.hidden = !open;
    scrim.hidden = !open;
    menuButton.setAttribute("aria-expanded", String(open));
    menuButton.setAttribute("aria-label", open ? "Menü bezárása" : "Menü megnyitása");
    if (open) drawer.querySelector("a")?.focus();
  }
  menuButton.addEventListener("click", () => setMenu(drawer.hidden));
  scrim.addEventListener("click", () => { setMenu(false); menuButton.focus(); });
  $("#drawerClose").addEventListener("click", () => { setMenu(false); menuButton.focus(); });
  drawer.addEventListener("click", event => {
    const link = event.target.closest("a");
    if (!link) return;
    setMenu(false);
    if (link.hasAttribute("data-needs-login") && !currentPlayer) {
      event.preventDefault();
      openLogin();
    }
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !drawer.hidden) { setMenu(false); menuButton.focus(); }
  });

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
      attachImageFallback(img, ["/img/snoway-logo.png", "/img/favicon.svg"]);
      li.append(img);
      return li;
    });
    if (total > names.length && names.length) items.push(el("li", "heads__more", `+${nf.format(total - names.length)}`));
    list.replaceChildren(...items);
  }

  function setOnlineState(online, text, bigNumber, bigLabel) {
    ["#signal", "#heroDot", "#bigDot"].forEach(sel => $(sel).classList.toggle("is-online", online));
    $("#heroOnline").textContent = text;
    $("#bigCount").textContent = bigNumber;
    $("#bigLabel").textContent = bigLabel;
  }

  async function refreshServer() {
    const count = $("#playerCount");
    try {
      const data = await getJson("/api/server-status");
      const online = Boolean(data.online);
      const players = data.players || {};
      const current = Number(players.online) || 0;
      if (online) {
        setOnlineState(true, `${nf.format(current)} játékos online`, nf.format(current),
          players.max ? `játékos online most, ${nf.format(players.max)} hely van` : "játékos online most");
        count.textContent = `${nf.format(current)} / ${nf.format(players.max || 0)}`;
      } else {
        setOnlineState(false, "A szerver most offline", "0", "a szerver most offline");
        count.textContent = "Offline";
      }
      $("#version").textContent = data.version || "—";
      $("#software").textContent = data.software || "—";
      const lines = (data.motd?.clean || []).filter(Boolean);
      $("#motd").replaceChildren(...(lines.length ? lines : [online ? "A havas birodalom" : "A szerver most nem érhető el."]).map(line => el("p", "", line)));
      renderHeads(Array.isArray(players.sample) ? players.sample : [], current);
    } catch (error) {
      setOnlineState(false, "Állapot ismeretlen", "–", "az állapot most nem kérhető le");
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
  const formatDate = value => { const d = parseDate(value); return d ? longDate.format(d) : "Nincs adat"; };

  async function loadStoryFeed() {
    const feed = $("#storyFeed");
    const channelLink = $("#storyChannelLink");
    if (!feed) return;
    try {
      const data = await getJson("/api/content/story");
      if (channelLink && channelLink.getAttribute("href") && channelLink.getAttribute("href") !== "#") {
        channelLink.hidden = false;
      }
      const items = Array.isArray(data.items) ? data.items.slice(-5).reverse() : [];
      if (window.SnowayDiscord?.renderDiscordChannel) {
        window.SnowayDiscord.renderDiscordChannel(feed, {
          channelName: data.channelName || "történet",
          items,
          emptyText: "Jelenleg nincs megjeleníthető Discord-üzenet."
        });
      }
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
    message.textContent = "";
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    form.elements.username.focus();
  }
  function closeLogin() {
    if (dialog.open) dialog.close();
    loginButton.focus();
  }
  loginButton.addEventListener("click", () => {
    if (currentPlayer) $("#profil").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
    else openLogin();
  });
  $("#loginClose").addEventListener("click", closeLogin);
  dialog.addEventListener("click", event => { if (event.target === dialog) closeLogin(); });

  const formatNumber = value => (value === null || value === undefined || !Number.isFinite(Number(value)) ? null : nf.format(Number(value)));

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
      ["Inventory", player.inventory ? (player.inventory.hasInventory ? "Mentve" : "Üres") : null]
    ];
  }

  function renderStatsGrid(container, entries) {
    container.replaceChildren(...entries.map(([label, value]) => {
      const slot = el("div", value === null ? "slot slot--empty" : "slot");
      slot.append(el("span", "", label), el("strong", "", value === null ? "—" : String(value)));
      return slot;
    }));
  }

  function renderSkillsList(boxEl, listEl, aura) {
    const skills = Array.isArray(aura?.skills) ? [...aura.skills].sort((a, b) => b.level - a.level) : [];
    const maxLevel = Math.max(1, ...skills.map(skill => Number(skill.level) || 0));
    boxEl.hidden = skills.length === 0;
    listEl.replaceChildren(...skills.map(skill => {
      const li = el("li");
      const bar = el("span", "skills__bar");
      const fill = el("i");
      fill.style.width = `${Math.round(((Number(skill.level) || 0) / maxLevel) * 100)}%`;
      bar.append(fill);
      const name = String(skill.name || "").replace(/^.*:/, "").replace(/_/g, " ");
      li.append(el("span", "", name.charAt(0).toUpperCase() + name.slice(1)), el("b", "", `${skill.level}. szint`), bar);
      return li;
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
    enableSkinRotator(body?.closest(".profile__model"), body);
    avatar.src = player.skins?.avatar || "/img/snoway-logo.png";
    avatar.alt = "";
    body.src = player.skins?.body || "/img/snoway-logo.png";
    body.alt = `${player.name} skinje`;

    renderStatsGrid($("#stats"), buildPlayerEntries(player));
    renderSkillsList($("#skillsBox"), $("#skills"), player.auraSkills);

    $("#profil").hidden = false;
    $("#loginButtonText").textContent = player.name;
    loginButton.setAttribute("aria-label", `Belépve: ${player.name}. Profil megnyitása`);
  }

  function renderLookupPlayer(player) {
    const resultBox = $("#lookupResult");
    if (!resultBox) return;
    $("#lookupName").textContent = player.name;
    renderMiniMessageInto($("#lookupRank"), player.rankRaw || player.rank || "default", player.rank || "default");
    $("#lookupRegistered").textContent = formatDate(player.registeredAt);
    $("#lookupLastLogin").textContent = formatDate(player.lastLoginAt);

    const avatar = $("#lookupAvatar"), body = $("#lookupBody");
    enableSkinRotator(body?.closest(".profile__model"), body);
    avatar.src = player.skins?.avatar || "/img/snoway-logo.png";
    avatar.alt = "";
    body.src = player.skins?.body || "/img/snoway-logo.png";
    body.alt = `${player.name} skinje`;

    renderStatsGrid($("#lookupStats"), buildPlayerEntries(player));
    renderSkillsList($("#lookupSkillsBox"), $("#lookupSkills"), player.auraSkills);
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
      dialog.close();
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

  $("#logoutButton").addEventListener("click", () => {
    currentPlayer = null;
    $("#profil").hidden = true;
    $("#stats").replaceChildren();
    $("#skills").replaceChildren();
    $("#loginButtonText").textContent = "Belépés";
    loginButton.removeAttribute("aria-label");
    loginButton.focus();
  });

  function startSnow() {
    const canvas = $("#snow");
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    let flakes = [];
    let cssWidth = 0;
    let cssHeight = 0;
    let scale = 1;
    let running = !reduceMotion;
    let visible = true;
    let frame = 0;
    let lastTime = 0;

    function createFlake(w, h, randomY = true) {
      const large = Math.random() < 0.25;
      return {
        x: Math.random() * w,
        y: randomY ? Math.random() * h : -(large ? 6 : 3),
        size: large ? 5.5 : 3,
        speedY: large ? (28 + Math.random() * 22) : (16 + Math.random() * 18),
        driftSpeed: 0.8 + Math.random() * 1.1,
        driftAmp: large ? 12 : 7,
        phase: Math.random() * Math.PI * 2,
        large
      };
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      cssWidth = Math.max(1, rect.width);
      cssHeight = Math.max(1, rect.height);
      scale = Math.min(window.devicePixelRatio || 1, 1.5);

      const targetWidth = Math.round(cssWidth * scale);
      const targetHeight = Math.round(cssHeight * scale);
      if (canvas.width !== targetWidth) canvas.width = targetWidth;
      if (canvas.height !== targetHeight) canvas.height = targetHeight;

      const targetCount = Math.max(18, Math.min(75, Math.round((cssWidth * cssHeight) / 16000)));
      if (flakes.length === 0) {
        flakes = Array.from({ length: targetCount }, () => createFlake(cssWidth, cssHeight, true));
      } else if (flakes.length > targetCount) {
        flakes.length = targetCount;
      } else {
        while (flakes.length < targetCount) {
          flakes.push(createFlake(cssWidth, cssHeight, true));
        }
      }

      draw();
    }

    function draw() {
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, cssWidth, cssHeight);

      ctx.fillStyle = "rgba(200,228,255,.55)";
      ctx.beginPath();
      for (const flake of flakes) {
        if (!flake.large) {
          const x = flake.x + Math.sin(flake.phase) * flake.driftAmp;
          ctx.rect(x, flake.y, flake.size, flake.size);
        }
      }
      ctx.fill();

      ctx.fillStyle = "rgba(238,246,255,.85)";
      ctx.beginPath();
      for (const flake of flakes) {
        if (flake.large) {
          const x = flake.x + Math.sin(flake.phase) * flake.driftAmp;
          ctx.rect(x, flake.y, flake.size, flake.size);
        }
      }
      ctx.fill();
    }

    function tick(now) {
      frame = 0;
      if (!running || !visible || document.hidden) {
        lastTime = 0;
        return;
      }

      if (!lastTime) lastTime = now;
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      for (const flake of flakes) {
        flake.y += flake.speedY * dt;
        flake.phase += flake.driftSpeed * dt;
        if (flake.y > cssHeight + 8) {
          flake.y = -flake.size - 2;
          flake.x = Math.random() * cssWidth;
          flake.phase = Math.random() * Math.PI * 2;
        }
      }

      draw();
      frame = requestAnimationFrame(tick);
    }

    const kick = () => {
      if (running && visible && !document.hidden && !frame) {
        lastTime = 0;
        frame = requestAnimationFrame(tick);
      }
    };

    new IntersectionObserver(entries => {
      visible = Boolean(entries[0]?.isIntersecting);
      kick();
    }).observe(canvas);

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        lastTime = 0;
        if (frame) {
          cancelAnimationFrame(frame);
          frame = 0;
        }
      } else {
        kick();
      }
    });

    let lastWidth = window.innerWidth;
    let resizeTimer;
    window.addEventListener("resize", () => {
      const nextWidth = window.innerWidth;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (Math.abs(nextWidth - lastWidth) > 2 || flakes.length === 0) {
          lastWidth = nextWidth;
        }
        resize();
      }, 150);
    });

    resize();
    kick();
  }

  attachImageFallback($("#heroLogo"), ["/img/logo.svg", "/img/server-icon.png", "/img/favicon.svg"]);
  attachImageFallback($("#serverIcon"), ["/img/logo.svg", "/img/server-icon.png", "/img/favicon.svg"]);
  attachImageFallback($("#glowAvatar"), ["/img/logo.svg", "/img/server-icon.png", "/img/favicon.svg"]);
  attachImageFallback($("#profileAvatar"), ["/img/snoway-logo.png", "/img/favicon.svg"]);
  attachImageFallback($("#profileBody"), ["/img/snoway-logo.png", "/img/favicon.svg"]);
  attachImageFallback($("#lookupAvatar"), ["/img/snoway-logo.png", "/img/favicon.svg"]);
  attachImageFallback($("#lookupBody"), ["/img/snoway-logo.png", "/img/favicon.svg"]);
  enableSkinRotator($("#profileBody")?.closest(".profile__model"), $("#profileBody"));
  enableSkinRotator($("#lookupBody")?.closest(".profile__model"), $("#lookupBody"));
  loadConfig();
  refreshServer();
  loadStoryFeed();
  setInterval(refreshServer, 60_000);
  setInterval(loadStoryFeed, 120_000);
  startSnow();
})();
