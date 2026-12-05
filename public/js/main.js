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

  // Valódi 3D-s Minecraft skin-renderelő (64x64 / 64x32 textúrához, külső könyvtár nélkül)
  const SKIN_PARTS_64 = [
    // Fej (8x8x8)
    {
      name: "head",
      w: 8, h: 8, d: 8,
      ox: 0, oy: -20, oz: 0,
      uv: {
        top:    [8, 0, 8, 8],
        bottom: [16, 0, 8, 8],
        right:  [0, 8, 8, 8],
        front:  [8, 8, 8, 8],
        left:   [16, 8, 8, 8],
        back:   [24, 8, 8, 8]
      }
    },
    // Fej overlay / kalap (8x8x8, kissé nagyobb)
    {
      name: "hat",
      w: 8.9, h: 8.9, d: 8.9,
      ox: 0, oy: -20, oz: 0,
      uv: {
        top:    [40, 0, 8, 8],
        bottom: [48, 0, 8, 8],
        right:  [32, 8, 8, 8],
        front:  [40, 8, 8, 8],
        left:   [48, 8, 8, 8],
        back:   [56, 8, 8, 8]
      }
    },
    // Törzs (8x12x4)
    {
      name: "torso",
      w: 8, h: 12, d: 4,
      ox: 0, oy: -10, oz: 0,
      uv: {
        top:    [20, 16, 8, 4],
        bottom: [28, 16, 8, 4],
        right:  [16, 20, 4, 12],
        front:  [20, 20, 8, 12],
        left:   [28, 20, 4, 12],
        back:   [32, 20, 8, 12]
      }
    },
    // Törzs overlay (8x12x4)
    {
      name: "jacket",
      w: 8.6, h: 12.6, d: 4.6,
      ox: 0, oy: -10, oz: 0,
      uv: {
        top:    [20, 32, 8, 4],
        bottom: [28, 32, 8, 4],
        right:  [16, 36, 4, 12],
        front:  [20, 36, 8, 12],
        left:   [28, 36, 4, 12],
        back:   [32, 36, 8, 12]
      }
    },
    // Jobb kar (4x12x4 vagy 3x12x4 slim)
    {
      name: "rightArm",
      slim: true,
      w: 4, h: 12, d: 4,
      slimW: 3,
      ox: -6, oy: -10, oz: 0,
      slimOx: -5.5,
      uv: {
        top:    [44, 16, 4, 4],
        bottom: [48, 16, 4, 4],
        right:  [40, 20, 4, 12],
        front:  [44, 20, 4, 12],
        left:   [48, 20, 4, 12],
        back:   [52, 20, 4, 12]
      },
      slimUv: {
        top:    [44, 16, 3, 4],
        bottom: [47, 16, 3, 4],
        right:  [40, 20, 4, 12],
        front:  [44, 20, 3, 12],
        left:   [47, 20, 4, 12],
        back:   [51, 20, 3, 12]
      }
    },
    // Jobb kar overlay
    {
      name: "rightSleeve",
      slim: true,
      w: 4.6, h: 12.6, d: 4.6,
      slimW: 3.6,
      ox: -6, oy: -10, oz: 0,
      slimOx: -5.5,
      uv: {
        top:    [44, 32, 4, 4],
        bottom: [48, 32, 4, 4],
        right:  [40, 36, 4, 12],
        front:  [44, 36, 4, 12],
        left:   [48, 36, 4, 12],
        back:   [52, 36, 4, 12]
      },
      slimUv: {
        top:    [44, 32, 3, 4],
        bottom: [47, 32, 3, 4],
        right:  [40, 36, 4, 12],
        front:  [44, 36, 3, 12],
        left:   [47, 36, 4, 12],
        back:   [51, 36, 3, 12]
      }
    },
    // Bal kar
    {
      name: "leftArm",
      slim: true,
      w: 4, h: 12, d: 4,
      slimW: 3,
      ox: 6, oy: -10, oz: 0,
      slimOx: 5.5,
      uv: {
        top:    [36, 48, 4, 4],
        bottom: [40, 48, 4, 4],
        right:  [32, 52, 4, 12],
        front:  [36, 52, 4, 12],
        left:   [40, 52, 4, 12],
        back:   [44, 52, 4, 12]
      },
      slimUv: {
        top:    [36, 48, 3, 4],
        bottom: [39, 48, 3, 4],
        right:  [32, 52, 4, 12],
        front:  [36, 52, 3, 12],
        left:   [39, 52, 4, 12],
        back:   [43, 52, 3, 12]
      }
    },
    // Bal kar overlay
    {
      name: "leftSleeve",
      slim: true,
      w: 4.6, h: 12.6, d: 4.6,
      slimW: 3.6,
      ox: 6, oy: -10, oz: 0,
      slimOx: 5.5,
      uv: {
        top:    [52, 48, 4, 4],
        bottom: [56, 48, 4, 4],
        right:  [48, 52, 4, 12],
        front:  [52, 52, 4, 12],
        left:   [56, 52, 4, 12],
        back:   [60, 52, 4, 12]
      },
      slimUv: {
        top:    [52, 48, 3, 4],
        bottom: [55, 48, 3, 4],
        right:  [48, 52, 4, 12],
        front:  [52, 52, 3, 12],
        left:   [55, 52, 4, 12],
        back:   [59, 52, 3, 12]
      }
    },
    // Jobb láb (4x12x4)
    {
      name: "rightLeg",
      w: 4, h: 12, d: 4,
      ox: -2, oy: 2, oz: 0,
      uv: {
        top:    [4, 16, 4, 4],
        bottom: [8, 16, 4, 4],
        right:  [0, 20, 4, 12],
        front:  [4, 20, 4, 12],
        left:   [8, 20, 4, 12],
        back:   [12, 20, 4, 12]
      }
    },
    // Jobb láb overlay
    {
      name: "rightPants",
      w: 4.6, h: 12.6, d: 4.6,
      ox: -2, oy: 2, oz: 0,
      uv: {
        top:    [4, 32, 4, 4],
        bottom: [8, 32, 4, 4],
        right:  [0, 36, 4, 12],
        front:  [4, 36, 4, 12],
        left:   [8, 36, 4, 12],
        back:   [12, 36, 4, 12]
      }
    },
    // Bal láb (4x12x4)
    {
      name: "leftLeg",
      w: 4, h: 12, d: 4,
      ox: 2, oy: 2, oz: 0,
      uv: {
        top:    [20, 48, 4, 4],
        bottom: [24, 48, 4, 4],
        right:  [16, 52, 4, 12],
        front:  [20, 52, 4, 12],
        left:   [24, 52, 4, 12],
        back:   [28, 52, 4, 12]
      }
    },
    // Bal láb overlay
    {
      name: "leftPants",
      w: 4.6, h: 12.6, d: 4.6,
      ox: 2, oy: 2, oz: 0,
      uv: {
        top:    [4, 48, 4, 4],
        bottom: [8, 48, 4, 4],
        right:  [0, 52, 4, 12],
        front:  [4, 52, 4, 12],
        left:   [8, 52, 4, 12],
        back:   [12, 52, 4, 12]
      }
    }
  ];

  // Egy 3D-s doboz 6 oldalát (top, bottom, front, back, left, right) rácspontokkal rajzolja ki a textúra alapján
  function buildCuboidQuads(part, isSlim, scaleFactor) {
    const w = (isSlim && part.slimW ? part.slimW : part.w) * scaleFactor;
    const h = part.h * scaleFactor;
    const d = part.d * scaleFactor;
    const ox = (isSlim && part.slimOx !== undefined ? part.slimOx : part.ox) * scaleFactor;
    const oy = part.oy * scaleFactor;
    const oz = part.oz * scaleFactor;
    const uvMap = isSlim && part.slimUv ? part.slimUv : part.uv;

    const hw = w / 2;
    const hh = h / 2;
    const hd = d / 2;

    // 8 sarokpont (x: jobbra+, y: lefelé+, z: előre+)
    const p000 = { x: ox - hw, y: oy - hh, z: oz - hd };
    const p100 = { x: ox + hw, y: oy - hh, z: oz - hd };
    const p110 = { x: ox + hw, y: oy + hh, z: oz - hd };
    const p010 = { x: ox - hw, y: oy + hh, z: oz - hd };

    const p001 = { x: ox - hw, y: oy - hh, z: oz + hd };
    const p101 = { x: ox + hw, y: oy - hh, z: oz + hd };
    const p111 = { x: ox + hw, y: oy + hh, z: oz + hd };
    const p011 = { x: ox - hw, y: oy + hh, z: oz + hd };

    const faces = [
      { key: "front",  a: p001, b: p101, c: p111, d: p011, uv: uvMap.front },
      { key: "back",   a: p100, b: p000, c: p010, d: p110, uv: uvMap.back },
      { key: "right",  a: p101, b: p100, c: p110, d: p111, uv: uvMap.right },
      { key: "left",   a: p000, b: p001, c: p011, d: p010, uv: uvMap.left },
      { key: "top",    a: p000, b: p100, c: p101, d: p001, uv: uvMap.top },
      { key: "bottom", a: p011, b: p111, c: p110, d: p010, uv: uvMap.bottom }
    ];

    const quads = [];
    for (const f of faces) {
      if (!f.uv) continue;
      const [u0, v0, uw, uh] = f.uv;
      const cols = Math.max(2, Math.round(uw));
      const rows = Math.max(2, Math.round(uh));

      for (let r = 0; r < rows; r++) {
        const vFrac0 = r / rows;
        const vFrac1 = (r + 1) / rows;
        for (let c = 0; c < cols; c++) {
          const uFrac0 = c / cols;
          const uFrac1 = (c + 1) / cols;

          const lerp2D = (pA, pB, pC, pD, u, v) => {
            const topX = pA.x + (pB.x - pA.x) * u;
            const topY = pA.y + (pB.y - pA.y) * u;
            const topZ = pA.z + (pB.z - pA.z) * u;
            const botX = pD.x + (pC.x - pD.x) * u;
            const botY = pD.y + (pC.y - pD.y) * u;
            const botZ = pD.z + (pC.z - pD.z) * u;
            return {
              x: topX + (botX - topX) * v,
              y: topY + (botY - topY) * v,
              z: topZ + (botZ - topZ) * v
            };
          };

          const q0 = lerp2D(f.a, f.b, f.c, f.d, uFrac0, vFrac0);
          const q1 = lerp2D(f.a, f.b, f.c, f.d, uFrac1, vFrac0);
          const q2 = lerp2D(f.a, f.b, f.c, f.d, uFrac1, vFrac1);
          const q3 = lerp2D(f.a, f.b, f.c, f.d, uFrac0, vFrac1);

          quads.push({
            pts: [q0, q1, q2, q3],
            sx: Math.floor(u0 + uFrac0 * uw),
            sy: Math.floor(v0 + vFrac0 * uh),
            sw: Math.max(1, Math.ceil(uw / cols)),
            sh: Math.max(1, Math.ceil(uh / rows)),
            isOverlay: part.name === "hat" || part.name === "jacket" || part.name.endsWith("Sleeve") || part.name.endsWith("Pants")
          });
        }
      }
    }
    return quads;
  }

  function render3DSkinCanvas(canvas, skinImg, isSlim, yawDeg, pitchDeg) {
    if (!canvas || !skinImg || !skinImg.width) return;
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(180, Math.round(rect.width || 240));
    const cssH = Math.max(220, Math.round(rect.height || 300));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (canvas.width !== cssW * dpr || canvas.height !== cssH * dpr) {
      canvas.width = cssW * dpr;
      canvas.height = cssH * dpr;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    // Készítsünk egy offscreen 64x64-es canvas-t a pixel-adatok olvasásához (átlátszó pixelek kiszűréséhez)
    const texCanvas = document.createElement("canvas");
    texCanvas.width = 64;
    texCanvas.height = 64;
    const texCtx = texCanvas.getContext("2d");
    texCtx.imageSmoothingEnabled = false;
    texCtx.clearRect(0, 0, 64, 64);
    texCtx.drawImage(skinImg, 0, 0, 64, 64);

    let imgData = null;
    try {
      imgData = texCtx.getImageData(0, 0, 64, 64).data;
    } catch {
      imgData = null;
    }

    const scale = Math.min(cssW / 24, cssH / 36);
    const yaw = (yawDeg * Math.PI) / 180;
    const pitch = (pitchDeg * Math.PI) / 180;
    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    const cosP = Math.cos(pitch), sinP = Math.sin(pitch);

    const project = pt => {
      // Forgatás Y (yaw) körül
      const x1 = pt.x * cosY + pt.z * sinY;
      const z1 = -pt.x * sinY + pt.z * cosY;
      // Forgatás X (pitch) körül
      const y2 = pt.y * cosP - z1 * sinP;
      const z2 = pt.y * sinP + z1 * cosP;

      const fov = 420;
      const factor = fov / (fov + z2 + 120);
      return {
        x: cssW / 2 + x1 * factor,
        y: cssH / 2 + y2 * factor,
        z: z2
      };
    };

    const allQuads = [];
    for (const part of SKIN_PARTS_64) {
      allQuads.push(...buildCuboidQuads(part, isSlim, scale));
    }

    const projectedQuads = allQuads.map(q => {
      const p0 = project(q.pts[0]);
      const p1 = project(q.pts[1]);
      const p2 = project(q.pts[2]);
      const p3 = project(q.pts[3]);

      // Hátsó lapok eldobása (backface culling)
      const crossZ = (p1.x - p0.x) * (p2.y - p0.y) - (p1.y - p0.y) * (p2.x - p0.x);
      if (crossZ <= 0.01) return null;

      let alpha = 255;
      if (imgData) {
        const px = Math.min(63, Math.max(0, q.sx));
        const py = Math.min(63, Math.max(0, q.sy));
        alpha = imgData[(py * 64 + px) * 4 + 3];
      }
      if (alpha < 25) return null;

      const avgZ = (p0.z + p1.z + p2.z + p3.z) / 4;
      return { p0, p1, p2, p3, sx: q.sx, sy: q.sy, sw: q.sw, sh: q.sh, avgZ, alpha };
    }).filter(Boolean);

    // Távolabbi oldalak előbb (painter's algorithm)
    projectedQuads.sort((a, b) => a.avgZ - b.avgZ);

    ctx.imageSmoothingEnabled = false;
    for (const pq of projectedQuads) {
      const { p0, p1, p2, p3, sx, sy, sw, sh, alpha } = pq;
      // Két háromszögként rajzoljuk a négyszöget a 3D-s perspektíva pontossága miatt
      drawTexturedTriangle(ctx, texCanvas, sx, sy, sw, sh, p0, p1, p2, 0, 0, 1, 0, 1, 1, alpha / 255);
      drawTexturedTriangle(ctx, texCanvas, sx, sy, sw, sh, p0, p2, p3, 0, 0, 1, 1, 0, 1, alpha / 255);
    }
  }

  function drawTexturedTriangle(ctx, texCanvas, sx, sy, sw, sh, d0, d1, d2, u0, v0, u1, v1, u2, v2, globalAlpha) {
    const s0x = sx + u0 * sw, s0y = sy + v0 * sh;
    const s1x = sx + u1 * sw, s1y = sy + v1 * sh;
    const s2x = sx + u2 * sw, s2y = sy + v2 * sh;

    const denom = (s0x * (s1y - s2y) + s1x * (s2y - s0y) + s2x * (s0y - s1y));
    if (Math.abs(denom) < 1e-5) return;

    const m11 = (d0.x * (s1y - s2y) + d1.x * (s2y - s0y) + d2.x * (s0y - s1y)) / denom;
    const m12 = (d0.y * (s1y - s2y) + d1.y * (s2y - s0y) + d2.y * (s0y - s1y)) / denom;
    const m21 = (d0.x * (s2x - s1x) + d1.x * (s0x - s2x) + d2.x * (s1x - s0x)) / denom;
    const m22 = (d0.y * (s2x - s1x) + d1.y * (s0x - s2x) + d2.y * (s1x - s0x)) / denom;
    const dx  = (d0.x * (s1x * s2y - s2x * s1y) + d1.x * (s2x * s0y - s0x * s2y) + d2.x * (s0x * s1y - s1x * s0y)) / denom;
    const dy  = (d0.y * (s1x * s2y - s2x * s1y) + d1.y * (s2x * s0y - s0x * s2y) + d2.y * (s0x * s1y - s1x * s0y)) / denom;

    ctx.save();
    ctx.globalAlpha = globalAlpha;
    ctx.beginPath();
    ctx.moveTo(d0.x, d0.y);
    ctx.lineTo(d1.x, d1.y);
    ctx.lineTo(d2.x, d2.y);
    ctx.closePath();
    ctx.clip();
    // Pici átfedés a hézagok elkerülésére
    ctx.transform(m11, m12, m21, m22, dx, dy);
    ctx.drawImage(texCanvas, sx - 0.15, sy - 0.15, sw + 0.3, sh + 0.3, sx - 0.15, sy - 0.15, sw + 0.3, sh + 0.3);
    ctx.restore();
  }

  function setup3DSkinViewer(imgEl, player) {
    if (!imgEl) return;
    const container = imgEl.parentElement;
    if (!container) return;

    let canvas = container.querySelector("canvas[data-skin3d='1']");
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.dataset.skin3d = "1";
      canvas.style.width = "100%";
      canvas.style.maxWidth = "240px";
      canvas.style.height = "290px";
      canvas.style.display = "block";
      canvas.style.margin = "0 auto";
      canvas.style.cursor = "grab";
      canvas.style.touchAction = "none";
      canvas.title = "Húzd balra vagy jobbra a 3D-s skin forgatásához";
      container.insertBefore(canvas, imgEl);
    }

    let yaw = 28;
    let pitch = 8;
    let dragging = false;
    let startX = 0, startY = 0;
    let startYaw = 28, startPitch = 8;
    let loadedSkinImg = null;
    const isSlim = String(player?.skins?.model || "").toLowerCase() === "slim";

    const redraw = () => {
      canvas.hidden = false;
      imgEl.style.display = "none";
      if (loadedSkinImg) {
        render3DSkinCanvas(canvas, loadedSkinImg, isSlim, yaw, pitch);
      } else {
        // Részletes 3D-s Minecraft karakter renderelő (fej + sapka, törzs + kabát, karok, lábak) forgatható nézettel
        const rect = canvas.getBoundingClientRect();
        const cssW = Math.max(180, Math.round(rect.width || 240));
        const cssH = Math.max(220, Math.round(rect.height || 290));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        if (canvas.width !== cssW * dpr || canvas.height !== cssH * dpr) {
          canvas.width = cssW * dpr;
          canvas.height = cssH * dpr;
        }
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);

        // Megpróbálunk domináns színt kinyerni az imgEl-ből (ha már betöltött), egyébként havas/sötét karakter színséma
        let headColor = "#cfa37e";
        let hairColor = "#4a3b32";
        let shirtColor = "#1f2937";
        let accentColor = "#991b1b";
        let pantsColor = "#111827";

        try {
          if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
            const cTmp = document.createElement("canvas");
            cTmp.width = 16;
            cTmp.height = 16;
            const tCtx = cTmp.getContext("2d");
            tCtx.drawImage(imgEl, 0, 0, 16, 16);
            const px = tCtx.getImageData(8, 4, 1, 1).data;
            if (px[3] > 30) {
              hairColor = `rgb(${px[0]}, ${px[1]}, ${px[2]})`;
            }
            const pxFace = tCtx.getImageData(8, 7, 1, 1).data;
            if (pxFace[3] > 30) {
              headColor = `rgb(${pxFace[0]}, ${pxFace[1]}, ${pxFace[2]})`;
            }
            const pxBody = tCtx.getImageData(8, 11, 1, 1).data;
            if (pxBody[3] > 30) {
              shirtColor = `rgb(${pxBody[0]}, ${pxBody[1]}, ${pxBody[2]})`;
            }
          }
        } catch {
          // CORS esetén maradnak az alapértelmezett színek
        }

        const yawRad = (yaw * Math.PI) / 180;
        const pitchRad = (pitch * Math.PI) / 180;
        const cosY = Math.cos(yawRad), sinY = Math.sin(yawRad);
        const cosP = Math.cos(pitchRad), sinP = Math.sin(pitchRad);
        const s = Math.min(cssW / 24, cssH / 36);

        const proj = pt => {
          const x1 = pt.x * cosY + pt.z * sinY;
          const z1 = -pt.x * sinY + pt.z * cosY;
          const y2 = pt.y * cosP - z1 * sinP;
          const z2 = pt.y * sinP + z1 * cosP;
          const fov = 420;
          const f = fov / (fov + z2 + 120);
          return { x: cssW / 2 + x1 * f, y: cssH / 2 + y2 * f, z: z2 };
        };

        const boxes = [
          // Fej + hajréteg
          { w: 8, h: 8, d: 8, ox: 0, oy: -20, oz: 0, front: headColor, side: headColor, top: hairColor, back: hairColor },
          { w: 8.6, h: 8.6, d: 8.6, ox: 0, oy: -20, oz: 0, front: null, side: hairColor, top: hairColor, back: hairColor },
          // Törzs + kabát
          { w: 8, h: 12, d: 4, ox: 0, oy: -10, oz: 0, front: shirtColor, side: shirtColor, top: shirtColor, back: shirtColor },
          { w: 8.4, h: 12.3, d: 4.4, ox: 0, oy: -10, oz: 0, front: accentColor, side: shirtColor, top: shirtColor, back: shirtColor },
          // Jobb kar
          { w: isSlim ? 3 : 4, h: 12, d: 4, ox: isSlim ? -5.5 : -6, oy: -10, oz: 0, front: shirtColor, side: shirtColor, top: shirtColor, back: shirtColor },
          // Bal kar
          { w: isSlim ? 3 : 4, h: 12, d: 4, ox: isSlim ? 5.5 : 6, oy: -10, oz: 0, front: shirtColor, side: shirtColor, top: shirtColor, back: shirtColor },
          // Jobb láb
          { w: 4, h: 12, d: 4, ox: -2, oy: 2, oz: 0, front: pantsColor, side: pantsColor, top: pantsColor, back: pantsColor },
          // Bal láb
          { w: 4, h: 12, d: 4, ox: 2, oy: 2, oz: 0, front: pantsColor, side: pantsColor, top: pantsColor, back: pantsColor }
        ];

        const faces = [];
        for (const b of boxes) {
          const hw = (b.w * s) / 2, hh = (b.h * s) / 2, hd = (b.d * s) / 2;
          const cx = b.ox * s, cy = b.oy * s, cz = b.oz * s;
          const pts = [
            proj({ x: cx - hw, y: cy - hh, z: cz + hd }),
            proj({ x: cx + hw, y: cy - hh, z: cz + hd }),
            proj({ x: cx + hw, y: cy + hh, z: cz + hd }),
            proj({ x: cx - hw, y: cy + hh, z: cz + hd }),
            proj({ x: cx - hw, y: cy - hh, z: cz - hd }),
            proj({ x: cx + hw, y: cy - hh, z: cz - hd }),
            proj({ x: cx + hw, y: cy + hh, z: cz - hd }),
            proj({ x: cx - hw, y: cy + hh, z: cz - hd })
          ];
          const quads = [
            { idx: [0, 1, 2, 3], color: b.front, shade: 1.0 },
            { idx: [5, 4, 7, 6], color: b.back || b.side, shade: 0.72 },
            { idx: [1, 5, 6, 2], color: b.side, shade: 0.85 },
            { idx: [4, 0, 3, 7], color: b.side, shade: 0.85 },
            { idx: [4, 5, 1, 0], color: b.top || b.side, shade: 1.05 },
            { idx: [3, 2, 6, 7], color: b.side, shade: 0.65 }
          ];
          for (const q of quads) {
            if (!q.color) continue;
            const p0 = pts[q.idx[0]], p1 = pts[q.idx[1]], p2 = pts[q.idx[2]], p3 = pts[q.idx[3]];
            const cross = (p1.x - p0.x) * (p2.y - p0.y) - (p1.y - p0.y) * (p2.x - p0.x);
            if (cross <= 0.01) continue;
            faces.push({ p0, p1, p2, p3, color: q.color, shade: q.shade, z: (p0.z + p1.z + p2.z + p3.z) / 4 });
          }
        }
        faces.sort((a, b) => a.z - b.z);
        for (const f of faces) {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(f.p0.x, f.p0.y);
          ctx.lineTo(f.p1.x, f.p1.y);
          ctx.lineTo(f.p2.x, f.p2.y);
          ctx.lineTo(f.p3.x, f.p3.y);
          ctx.closePath();
          ctx.fillStyle = f.color;
          ctx.fill();
          if (f.shade !== 1.0) {
            ctx.fillStyle = f.shade > 1 ? "rgba(255,255,255,0.08)" : `rgba(2,6,23,${Math.min(0.45, (1 - f.shade) * 0.8)})`;
            ctx.fill();
          }
          ctx.strokeStyle = "rgba(15, 23, 42, 0.28)";
          ctx.lineWidth = 0.8;
          ctx.stroke();
          ctx.restore();
        }
      }
    };

    if (!canvas.dataset.bound) {
      canvas.dataset.bound = "1";
      canvas.addEventListener("pointerdown", e => {
        if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
        dragging = true;
        startX = e.clientX;
        startY = e.clientY;
        startYaw = yaw;
        startPitch = pitch;
        canvas.style.cursor = "grabbing";
        try { canvas.setPointerCapture(e.pointerId); } catch {}
      });
      canvas.addEventListener("pointermove", e => {
        if (!dragging) return;
        yaw = startYaw + (e.clientX - startX) * 0.9;
        pitch = Math.max(-35, Math.min(35, startPitch - (e.clientY - startY) * 0.45));
        redraw();
      });
      const stop = e => {
        if (!dragging) return;
        dragging = false;
        canvas.style.cursor = "grab";
        if (e && e.pointerId !== undefined) {
          try { canvas.releasePointerCapture(e.pointerId); } catch {}
        }
      };
      canvas.addEventListener("pointerup", stop);
      canvas.addEventListener("pointercancel", stop);
      canvas.addEventListener("lostpointercapture", stop);
    }

    // Próbáljuk meg betölteni a textúra PNG-t (előbb a player.skins.texture-t, majd a player.skins.body / avatar fallbackot)
    const texUrl = player?.skins?.texture || null;
    if (texUrl) {
      const probe = new Image();
      probe.crossOrigin = "anonymous";
      probe.onload = () => {
        if (probe.width === 64 && (probe.height === 64 || probe.height === 32)) {
          loadedSkinImg = probe;
          redraw();
        } else {
          loadedSkinImg = null;
          redraw();
        }
      };
      probe.onerror = () => {
        loadedSkinImg = null;
        redraw();
      };
      probe.src = texUrl;
    } else {
      loadedSkinImg = null;
      redraw();
    }
  }


  const MM_NAMED_COLORS = {
    black: "#000000", dark_blue: "#0000aa", dark_green: "#00aa00", dark_aqua: "#00aaaa",
    dark_red: "#aa0000", dark_purple: "#aa00aa", gold: "#ffaa00", gray: "#aaaaaa",
    dark_gray: "#555555", blue: "#5555ff", green: "#55ff55", aqua: "#55ffff",
    red: "#ff5555", light_purple: "#ff55ff", yellow: "#ffff55", white: "#ffffff"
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
    const tokens = raw.split(/(<[^>]+>)/g).filter(Boolean);
    let activeColor = null;
    let activeGradient = null;
    let bold = false, italic = false, underline = false, strike = false;
    const styledChars = [];

    for (const tok of tokens) {
      if (tok.startsWith("<") && tok.endsWith(">")) {
        const inner = tok.slice(1, -1).trim();
        const lower = inner.toLowerCase();
        if (lower === "/gradient" || lower === "reset" || lower === "/reset") {
          activeGradient = null; activeColor = null; bold = false; italic = false; underline = false; strike = false;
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
        else if (lower.startsWith("#")) {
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
      targetEl.textContent = fallbackText;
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
    avatar.src = player.skins?.avatar || "/img/snoway-logo.png";
    avatar.alt = "";
    body.src = player.skins?.body || "/img/snoway-logo.png";
    body.alt = `${player.name} skinje`;
    setup3DSkinViewer(body, player);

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
    avatar.src = player.skins?.avatar || "/img/snoway-logo.png";
    avatar.alt = "";
    body.src = player.skins?.body || "/img/snoway-logo.png";
    body.alt = `${player.name} skinje`;
    setup3DSkinViewer(body, player);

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
  loadConfig();
  refreshServer();
  loadStoryFeed();
  setInterval(refreshServer, 60_000);
  setInterval(loadStoryFeed, 120_000);
  startSnow();
})();
