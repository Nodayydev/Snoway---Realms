(() => {
  "use strict";

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const drawer = $("#drawer"), scrim = $("#scrim"), menuButton = $("#menuButton");
  function setMenu(open) {
    if (!drawer || !scrim || !menuButton) return;
    drawer.hidden = !open;
    scrim.hidden = !open;
    menuButton.setAttribute("aria-expanded", String(open));
    menuButton.setAttribute("aria-label", open ? "Menü bezárása" : "Menü megnyitása");
    if (open) drawer.querySelector("a")?.focus();
  }
  menuButton?.addEventListener("click", () => setMenu(drawer?.hidden));
  scrim?.addEventListener("click", () => { setMenu(false); menuButton?.focus(); });
  $("#drawerClose")?.addEventListener("click", () => { setMenu(false); menuButton?.focus(); });
  drawer?.addEventListener("click", event => { if (event.target.closest("a")) setMenu(false); });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && drawer && !drawer.hidden) { setMenu(false); menuButton?.focus(); }
  });

  function renderFallback(container, items) {
    if (!container) return;
    container.replaceChildren(...items.map(item => {
      const article = el("article", "entry");
      if (item.title) article.append(el("h3", "", item.title));
      String(item.body || "").split(/\n{2,}/).forEach(part => {
        if (part.trim()) article.append(el("p", "", part.trim()));
      });
      return article;
    }));
  }

  async function loadHandbook() {
    const rulesList = $("#rulesList");
    const infoList = $("#infoList");
    try {
      const res = await fetch("/api/content/handbook", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();

      const rulesItems = Array.isArray(data.rules) && data.rules.length
        ? data.rules
        : (Array.isArray(data.items) ? data.items : []);

      if (rulesItems.length && rulesList) {
        if (window.SnowayDiscord?.renderDiscordChannel) {
          window.SnowayDiscord.renderDiscordChannel(rulesList, {
            channelName: data.rulesChannelName || data.channelName || "szabályzat",
            items: rulesItems,
            emptyText: "Jelenleg nincs megjeleníthető szabályzat."
          });
        } else {
          renderFallback(rulesList, rulesItems);
        }
      }

      if (Array.isArray(data.info) && data.info.length && infoList) {
        if (window.SnowayDiscord?.renderDiscordChannel) {
          window.SnowayDiscord.renderDiscordChannel(infoList, {
            channelName: data.infoChannelName || "információk",
            items: data.info,
            emptyText: "Jelenleg nincs megjeleníthető információ."
          });
        } else {
          renderFallback(infoList, data.info);
        }
      }
    } catch { /* A statikus tartalom marad látható, ha a Discord nem elérhető */ }
  }

  async function loadConfig() {
    try {
      const res = await fetch("/api/config", { cache: "no-store" });
      if (!res.ok) return;
      const cfg = await res.json();
      if (cfg.address) $$("[data-address]").forEach(node => { node.textContent = cfg.address; });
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
    } catch { /* Alapértelmezett értékek maradnak */ }
  }

  function startSnow() {
    const canvas = $("#snow");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let flakes = [], width = 0, height = 0, visible = true, frame = 0;

    function resize() {
      const rect = canvas.getBoundingClientRect();
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.round(rect.width * scale);
      height = Math.round(rect.height * scale);
      canvas.width = width;
      canvas.height = height;
      const count = Math.round(Math.min(70, (rect.width * rect.height) / 15000));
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
      if (reduceMotion || !visible || document.hidden) return;
      for (const flake of flakes) {
        flake.y += flake.speed;
        flake.drift += 0.01;
        flake.x += Math.sin(flake.drift) * 0.3;
        if (flake.y > height) { flake.y = -flake.size; flake.x = Math.random() * width; }
      }
      draw();
      frame = requestAnimationFrame(tick);
    }
    const kick = () => { if (!frame && !reduceMotion) frame = requestAnimationFrame(tick); };
    new IntersectionObserver(entries => { visible = entries[0].isIntersecting; kick(); }).observe(canvas);
    document.addEventListener("visibilitychange", kick);
    let resizeTimer;
    window.addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(resize, 150); });
    resize();
    kick();
  }

  loadConfig();
  loadHandbook();
  startSnow();
})();
