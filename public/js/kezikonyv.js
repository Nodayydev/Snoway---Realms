// Kézikönyv: spoiler gombok és hó a fejlécben.
(() => {
  "use strict";

  document.querySelectorAll(".spoiler").forEach(button => button.addEventListener("click", () => {
    const shown = button.classList.toggle("is-revealed");
    button.setAttribute("aria-expanded", String(shown));
  }));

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
