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
    const tokenPattern = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
    let lastIndex = 0;
    let match;

    while ((match = tokenPattern.exec(raw)) !== null) {
      if (match.index > lastIndex) {
        parent.append(raw.slice(lastIndex, match.index));
      }
      const token = match[0];
      if (token.startsWith("**") && token.endsWith("**")) {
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

    for (const rawLine of lines) {
      const line = rawLine.trimEnd();

      if (line.trim() === ">") {
        if (!quoteNode) {
          quoteNode = el("blockquote", "story__quote");
          container.append(quoteNode);
        } else {
          quoteNode.append(el("br"));
        }
        continue;
      }

      const quoteMatch = line.match(/^>\s?(.*)$/);
      if (quoteMatch) {
        if (!quoteNode) {
          quoteNode = el("blockquote", "story__quote");
          container.append(quoteNode);
        } else {
          quoteNode.append(el("br"));
        }
        appendInlineMarkdown(quoteNode, quoteMatch[1]);
        continue;
      }

      quoteNode = null;
      if (!line.trim()) continue;

      const headingMatch = line.match(/^(#{1,4})\s+(.*)$/);
      if (headingMatch) {
        const level = Math.min(4, headingMatch[1].length + 2);
        const heading = el(`h${level}`, "story__heading");
        appendInlineMarkdown(heading, headingMatch[2]);
        container.append(heading);
        continue;
      }

      const p = el("p");
      appendInlineMarkdown(p, line);
      container.append(p);
    }
  }

  async function loadHandbook() {
    const feed = document.getElementById("handbookFeed");
    const channelLink = document.getElementById("handbookChannelLink");
    if (!feed) return;
    try {
      const response = await fetch("/api/content/handbook", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Nem sikerült betölteni a kézikönyvet.");

      if (channelLink) {
        channelLink.hidden = true;
      }

      const items = Array.isArray(data.items) ? data.items : [];
      if (!items.length) {
        feed.replaceChildren(el("p", "", "Még nincsenek bejegyzések a kézikönyv Discord-szobájában."));
        return;
      }

      const entries = items.map(item => {
        const article = el("article", "entry");
        const head = el("div", "entry__head");
        const titleEl = el("h3");
        appendInlineMarkdown(titleEl, item.title || "Bejegyzés");
        head.append(titleEl);
        article.append(head);
        if (item.body) {
          const bodyWrap = el("div", "story__body");
          appendDiscordMarkdown(bodyWrap, item.body);
          article.append(bodyWrap);
        }
        return article;
      });
      feed.replaceChildren(...entries);
    } catch (error) {
      feed.replaceChildren(el("p", "", error.message || "Hiba történt a kézikönyv betöltésekor."));
    }
  }

  loadHandbook();

  const canvas = document.getElementById("snow");
  if (!canvas || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const ctx = canvas.getContext("2d");
  let flakes = [], width = 0, height = 0, frame = 0, visible = true;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    width = canvas.width = Math.round(rect.width * scale);
    height = canvas.height = Math.round(rect.height * scale);
    flakes = Array.from({ length: Math.round(Math.min(60, (rect.width * rect.height) / 16000)) }, () => ({
      x: Math.random() * width, y: Math.random() * height,
      size: (Math.random() < 0.25 ? 4 : 2) * scale * 1.5,
      speed: (0.25 + Math.random() * 0.5) * scale, drift: Math.random() * 6.28
    }));
  }

  function tick() {
    frame = 0;
    if (!visible || document.hidden) return;
    ctx.clearRect(0, 0, width, height);
    for (const f of flakes) {
      f.y += f.speed; f.drift += 0.01; f.x += Math.sin(f.drift) * 0.3;
      if (f.y > height) { f.y = -f.size; f.x = Math.random() * width; }
      ctx.fillStyle = f.size > 5 ? "rgba(238,246,255,.85)" : "rgba(200,228,255,.55)";
      ctx.fillRect(Math.round(f.x), Math.round(f.y), Math.round(f.size), Math.round(f.size));
    }
    frame = requestAnimationFrame(tick);
  }
  const kick = () => { if (!frame) frame = requestAnimationFrame(tick); };

  new IntersectionObserver(entries => { visible = entries[0].isIntersecting; kick(); }).observe(canvas);
  document.addEventListener("visibilitychange", kick);
  window.addEventListener("resize", resize);
  resize();
  kick();
})();
