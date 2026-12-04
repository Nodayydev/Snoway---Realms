// Snoway Realms – főoldal. Nincs inline script (CSP: script-src 'self'),
// és minden szerverről jövő szöveg textContent-tel kerül az oldalra.
(() => {
  "use strict";

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const nf = new Intl.NumberFormat("hu-HU");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let publicAddress = $("[data-address]")?.textContent.trim() || "";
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

  // ---- Nyilvános beállítások (.env-ből) --------------------------------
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
    } catch { /* az alapértelmezett, HTML-ben lévő értékek maradnak */ }
  }

  // ---- Mobil menü ------------------------------------------------------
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

  // ---- Óra ---------------------------------------------------------------
  const clockFormat = new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const dateFormat = new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", year: "numeric", month: "long", day: "numeric", weekday: "long" });
  function updateClock() {
    const now = new Date();
    $("#clock").textContent = clockFormat.format(now);
    $("#date").textContent = dateFormat.format(now);
  }
  updateClock();
  setInterval(updateClock, 15_000);

  // ---- Szerverállapot ----------------------------------------------------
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
      if (data.version) $("#joinVersion").textContent = `Java kiadás, ${data.version} verzió.`;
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

  // ---- Cím másolása ------------------------------------------------------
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

  // ---- Spoiler -----------------------------------------------------------
  $$(".spoiler").forEach(button => button.addEventListener("click", () => {
    const shown = button.classList.toggle("is-revealed");
    button.setAttribute("aria-expanded", String(shown));
  }));

  // ---- Belépés -----------------------------------------------------------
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

  function parseDate(value) {
    if (value === null || value === undefined || value === "") return null;
    let input = value;
    if (typeof value === "number" || /^\d+$/.test(String(value))) {
      const n = Number(value);
      input = n < 1e11 ? n * 1000 : n; // másodperc vagy ezredmásodperc
    }
    const date = new Date(input);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const longDate = new Intl.DateTimeFormat("hu-HU", { year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const formatDate = value => { const d = parseDate(value); return d ? longDate.format(d) : "Nincs adat"; };
  const formatNumber = value => (value === null || value === undefined || !Number.isFinite(Number(value)) ? null : nf.format(Number(value)));

  function renderProfile(player) {
    currentPlayer = player;
    $("#profileName").textContent = player.name;
    $("#profileTitle").textContent = `${player.name} profilja`;
    $("#profileRank").textContent = player.rank || "default";
    $("#profileRegistered").textContent = formatDate(player.registeredAt);
    $("#profileLastLogin").textContent = formatDate(player.lastLoginAt);

    const avatar = $("#profileAvatar"), body = $("#profileBody");
    avatar.src = player.skins?.avatar || "";
    avatar.alt = "";
    body.src = player.skins?.body || "";
    body.alt = `${player.name} skinje`;

    const aura = player.auraSkills;
    const hours = formatNumber(player.hoursPlayed);
    const balance = formatNumber(player.balance);
    const entries = [
      ["Játékidő", hours === null ? null : `${hours} óra`],
      ["AuraSkills összszint", formatNumber(aura?.totalLevel)],
      ["Ölések", formatNumber(player.kills)],
      ["Halálok", formatNumber(player.deaths)],
      ["K/D arány", player.kd ?? null],
      ["Egyenleg", balance === null ? null : `${balance} EC`],
      ["XP szint", formatNumber(player.xpLevel)],
      ["Letett blokkok", formatNumber(player.blocksPlaced)],
      ["Inventory", player.inventory ? (player.inventory.hasInventory ? "Mentve" : "Üres") : null]
    ];
    $("#stats").replaceChildren(...entries.map(([label, value]) => {
      const slot = el("div", value === null ? "slot slot--empty" : "slot");
      slot.append(el("span", "", label), el("strong", "", value === null ? "—" : String(value)));
      return slot;
    }));

    const skills = Array.isArray(aura?.skills) ? [...aura.skills].sort((a, b) => b.level - a.level) : [];
    const maxLevel = Math.max(1, ...skills.map(skill => Number(skill.level) || 0));
    $("#skillsBox").hidden = skills.length === 0;
    $("#skills").replaceChildren(...skills.map(skill => {
      const li = el("li");
      const bar = el("span", "skills__bar");
      const fill = el("i");
      fill.style.width = `${Math.round(((Number(skill.level) || 0) / maxLevel) * 100)}%`;
      bar.append(fill);
      const name = String(skill.name || "").replace(/^.*:/, "").replace(/_/g, " ");
      li.append(el("span", "", name.charAt(0).toUpperCase() + name.slice(1)), el("b", "", `${skill.level}. szint`), bar);
      return li;
    }));

    $("#profil").hidden = false;
    $("#loginButtonText").textContent = player.name;
    loginButton.setAttribute("aria-label", `Belépve: ${player.name}. Profil megnyitása`);
  }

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

  // ---- Pixelhó a hero-ban -----------------------------------------------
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

  // ---- Görgetésre kivilágosodó kijelentés --------------------------------
  function startStatement() {
    const text = $("#statement");
    if (!text) return;
    const words = text.textContent.trim().split(/\s+/);
    const iceFrom = words.findIndex(word => word === "Amit");
    const spans = words.map((word, index) => {
      const span = el("span", index >= iceFrom && iceFrom >= 0 ? "word word--ice" : "word", word);
      return span;
    });
    text.replaceChildren(...spans.flatMap((span, i) => (i ? [document.createTextNode(" "), span] : [span])));
    if (reduceMotion) { spans.forEach(span => span.classList.add("is-lit")); return; }

    let ticking = false;
    function update() {
      ticking = false;
      const rect = text.getBoundingClientRect();
      const viewport = window.innerHeight;
      // 0, amikor a szöveg alja belép, 1, amikor a teteje a képernyő felső harmadához ér.
      const progress = Math.min(1, Math.max(0, (viewport - rect.top) / (viewport * 0.62 + rect.height * 0.5)));
      const lit = Math.round(progress * spans.length);
      spans.forEach((span, index) => span.classList.toggle("is-lit", index < lit));
    }
    const request = () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } };
    window.addEventListener("scroll", request, { passive: true });
    window.addEventListener("resize", request);
    update();
  }

  loadConfig();
  refreshServer();
  setInterval(refreshServer, 60_000);
  startSnow();
  startStatement();
})();
