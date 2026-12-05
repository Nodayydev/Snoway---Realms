import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";

import { config } from "./src/config.js";
import { closePools } from "./src/db.js";
import { authenticate, findAuth, normalizeName, MAX_PASSWORD_LENGTH } from "./src/auth.js";
import { buildProfile, toPublicProfile, findPlayerRecordByName } from "./src/profile.js";
import { getServerStatus } from "./src/status.js";
import { getDiscordChannelFeed } from "./src/discord.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "public");

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", config.server.trustProxy);

function securityHeaders(https) {
  return helmet({
    xFrameOptions: false,
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        "default-src": ["'self'"],
        "script-src": ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
        "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        "font-src": ["'self'", "https://fonts.gstatic.com"],
        "img-src": ["'self'", "data:", "blob:", "https://mc-heads.net", "https://cdn.discordapp.com"],
        "connect-src": ["'self'", "ws:", "wss:"],
        "worker-src": ["'self'", "blob:"],
        "frame-src": ["'self'"],
        "frame-ancestors": ["'self'"],
        "form-action": ["'self'"],
        "base-uri": ["'self'"],
        "object-src": ["'none'"],
        "upgrade-insecure-requests": https ? [] : null
      }
    },
    strictTransportSecurity: https ? { maxAge: 15552000, includeSubDomains: false } : false,
    referrerPolicy: { policy: "strict-origin-when-cross-origin" }
  });
}
const httpsHeaders = securityHeaders(true);
const httpHeaders = securityHeaders(false);
app.use((req, res, next) => (config.isProduction && req.secure ? httpsHeaders : httpHeaders)(req, res, next));
app.use((_req, res, next) => {
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  next();
});

const api = express.Router();

if (config.server.corsOrigins.length) {
  api.use(cors({ origin: config.server.corsOrigins, methods: ["GET", "POST"], maxAge: 600 }));
}

api.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

const rateLimitMessage = message => ({ error: message });

api.use(rateLimit({
  windowMs: 60_000,
  limit: config.security.apiMaxPerMinute,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: rateLimitMessage("Túl sok kérés érkezett. Várj egy percet, és próbáld újra.")
}));

const loginWindowMs = config.security.loginWindowMinutes * 60_000;
const loginLimitText = `Túl sok sikertelen belépés. Próbáld újra ${config.security.loginWindowMinutes} perc múlva.`;

const loginIpLimiter = rateLimit({
  windowMs: loginWindowMs,
  limit: config.security.loginMaxPerIp,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: rateLimitMessage(loginLimitText)
});

const loginAccountLimiter = rateLimit({
  windowMs: loginWindowMs,
  limit: config.security.loginMaxPerAccount,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: req => `account:${req.loginName.toLowerCase()}`,
  message: rateLimitMessage(loginLimitText)
});

api.get("/health", (_req, res) => res.json({ ok: true }));

const rawBluemapTarget = String(process.env.BLUEMAP_URL || config.site?.bluemapUrl || "").trim().replace(/\/+$/, "");

api.get("/config", (_req, res) => {
  res.json({
    address: config.minecraft.publicAddress,
    discordUrl: config.site.discordUrl || null,
    contactEmail: config.site.contactEmail || null,
    bluemapEnabled: Boolean(rawBluemapTarget)
  });
});

api.get("/server-status", async (_req, res) => {
  try {
    res.json(await getServerStatus());
  } catch (error) {
    console.error("[státusz]", error.message);
    res.status(502).json({ error: "Nem sikerült lekérni a Minecraft szerver állapotát." });
  }
});

api.get("/content/story", async (_req, res) => {
  try {
    res.json(await getDiscordChannelFeed("story"));
  } catch (error) {
    console.error("[discord-történet]", error.message);
    res.status(502).json({ error: "Nem sikerült betölteni a Discord-bejegyzéseket." });
  }
});

api.get("/content/handbook", async (_req, res) => {
  try {
    res.json(await getDiscordChannelFeed("handbook"));
  } catch (error) {
    console.error("[discord-kézikönyv]", error.message);
    res.status(502).json({ error: "Nem sikerült betölteni a kézikönyv tartalmát." });
  }
});

api.post(
  "/login",
  loginIpLimiter,
  express.json({ limit: "2kb", strict: true }),
  (req, res, next) => {
    const name = normalizeName(req.body?.username);
    const password = req.body?.password;
    if (!name || typeof password !== "string" || password.length === 0 || password.length > MAX_PASSWORD_LENGTH) {
      return res.status(400).json({ error: "Add meg a játékosneved és a jelszavad." });
    }
    req.loginName = name;
    req.loginPassword = password;
    next();
  },
  loginAccountLimiter,
  async (req, res) => {
    try {
      const auth = await authenticate(req.loginName, req.loginPassword);
      if (!auth) return res.status(401).json({ error: "Hibás játékosnév vagy jelszó." });
      res.json({ ok: true, player: await buildProfile(auth) });
    } catch (error) {
      console.error("[belépés]", error);
      res.status(500).json({ error: "A belépés most nem sikerült. Próbáld újra később." });
    }
  }
);

api.get("/player/:name", async (req, res) => {
  const name = normalizeName(req.params.name);
  if (!name) return res.status(400).json({ error: "Érvénytelen játékosnév." });
  try {
    let auth = null;
    try {
      auth = await findAuth(name);
    } catch (authErr) {
      console.warn("[profil-auth-fallback]", authErr.message);
    }
    if (!auth) {
      auth = await findPlayerRecordByName(name);
    }
    if (!auth) return res.status(404).json({ error: "Nincs ilyen játékos." });
    res.json({ ok: true, player: toPublicProfile(await buildProfile(auth)) });
  } catch (error) {
    console.error("[profil]", error);
    res.status(500).json({ error: "A profil most nem érhető el." });
  }
});

api.use((_req, res) => res.status(404).json({ error: "Nem található." }));

app.use("/api", api);

app.get(["/logo.png", "/IMG_0219.png"], (_req, res) => {
  res.sendFile(path.join(publicDir, "img", "snoway-logo.png"), { maxAge: "7d" });
});

app.get(["/kezikonyv", "/kezikonyv.html"], (_req, res) => {
  const target = path.join(publicDir, "kezikonyv.html");
  if (fs.existsSync(target)) {
    return res.sendFile(target, { maxAge: "0" });
  }
  return res.status(404).sendFile(path.join(publicDir, "404.html"));
});

app.use("/bluemap", async (req, res) => {
  if (!rawBluemapTarget) {
    return res.status(503).type("text/plain; charset=utf-8").send("A BlueMap nincs beállítva.");
  }
  try {
    const suffix = req.url === "/" ? "/" : req.url;
    const targetUrl = `${rawBluemapTarget}${suffix}`;
    const upstream = await fetch(targetUrl, {
      headers: {
        "accept": req.headers["accept"] || "*/*",
        "accept-encoding": "identity"
      }
    });
    res.status(upstream.status);
    res.removeHeader("X-Frame-Options");
    const contentType = upstream.headers.get("content-type");
    if (contentType) res.setHeader("Content-Type", contentType);
    const cacheControl = upstream.headers.get("cache-control");
    if (cacheControl) res.setHeader("Cache-Control", cacheControl);
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.send(buf);
  } catch (error) {
    console.error("[bluemap-proxy]", error.message);
    res.status(502).type("text/plain; charset=utf-8").send("A BlueMap térkép jelenleg nem érhető el.");
  }
});

app.use(express.static(publicDir, {
  dotfiles: "deny",
  index: "index.html",
  redirect: false,
  setHeaders(res, filePath) {
    if (/\.(woff2|png|webp|svg)$/i.test(filePath)) res.setHeader("Cache-Control", "public, max-age=604800");
    else res.setHeader("Cache-Control", "no-cache");
  }
}));

app.use((_req, res) => res.status(404).sendFile(path.join(publicDir, "404.html")));

// eslint-disable-next-line no-unused-vars
app.use((error, req, res, _next) => {
  const status = Number(error.status || error.statusCode) || 500;
  if (status >= 500) console.error("[hiba]", error);
  const message = status === 413 ? "Túl nagy kérés."
    : status >= 400 && status < 500 ? "Hibás kérés."
    : "Váratlan szerverhiba.";
  if (req.path.startsWith("/api")) return res.status(status).json({ error: message });
  res.status(status).type("text/plain; charset=utf-8").send(message);
});

const server = app.listen(config.server.port, config.server.host, () => {
  console.log(`Snoway web + API: http://${config.server.host}:${config.server.port}`);
});

function shutdown(signal) {
  console.log(`${signal} – leállás…`);
  server.close(async () => {
    await closePools();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
