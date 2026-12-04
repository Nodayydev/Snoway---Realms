import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";

import { config } from "./src/config.js";
import { closePools } from "./src/db.js";
import { authenticate, findAuth, normalizeName, MAX_PASSWORD_LENGTH } from "./src/auth.js";
import { buildProfile, toPublicProfile } from "./src/profile.js";
import { getServerStatus } from "./src/status.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Csak a public/ mappa érhető el a böngészőből – a forráskód, a .env és a .git nem.
const publicDir = path.join(__dirname, "public");

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", config.server.trustProxy);

// ---- Biztonsági fejlécek -------------------------------------------------
// A https-kényszerítést (upgrade-insecure-requests, HSTS) csak akkor küldjük,
// ha a kérés tényleg https-en jött. Ha sima http-n fut (pl. Pterodactyl
// IP:port), a böngésző különben https-re írná át a CSS/JS/API kéréseket, és az
// oldal szétesne. Proxy mögött (Render, Cloudflare) ehhez TRUST_PROXY kell.
function securityHeaders(https) {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        "default-src": ["'self'"],
        "script-src": ["'self'"],
        "style-src": ["'self'"],
        "font-src": ["'self'"],
        "img-src": ["'self'", "data:", "https://mc-heads.net"],
        "connect-src": ["'self'"],
        "frame-ancestors": ["'none'"],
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

// ---- API ----------------------------------------------------------------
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

// IP-címenként: a sikertelen próbálkozások számítanak.
const loginIpLimiter = rateLimit({
  windowMs: loginWindowMs,
  limit: config.security.loginMaxPerIp,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: rateLimitMessage(loginLimitText)
});

// Fiókonként: több IP-ről érkező (elosztott) jelszópróbálgatás ellen.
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

api.get("/config", (_req, res) => {
  res.json({
    address: config.minecraft.publicAddress,
    discordUrl: config.site.discordUrl || null,
    contactEmail: config.site.contactEmail || null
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
  if (!config.security.publicProfiles) return res.status(404).json({ error: "Nem található." });
  const name = normalizeName(req.params.name);
  if (!name) return res.status(400).json({ error: "Érvénytelen játékosnév." });
  try {
    const auth = await findAuth(name);
    if (!auth) return res.status(404).json({ error: "Nincs ilyen játékos." });
    res.json({ ok: true, player: toPublicProfile(await buildProfile(auth)) });
  } catch (error) {
    console.error("[profil]", error);
    res.status(500).json({ error: "A profil most nem érhető el." });
  }
});

api.use((_req, res) => res.status(404).json({ error: "Nem található." }));

app.use("/api", api);

// ---- Statikus oldal -----------------------------------------------------
app.get(["/logo.png", "/IMG_0219.png"], (_req, res) => {
  res.sendFile(path.join(publicDir, "img", "snoway-logo.png"), { maxAge: "7d" });
});

app.use(express.static(publicDir, {
  dotfiles: "deny",
  index: "index.html",
  redirect: false,
  setHeaders(res, filePath) {
    // Képek és betűk ritkán változnak; a HTML/CSS/JS-t a böngésző mindig újraellenőrzi.
    if (/\.(woff2|png|webp|svg)$/i.test(filePath)) res.setHeader("Cache-Control", "public, max-age=604800");
    else res.setHeader("Cache-Control", "no-cache");
  }
}));

app.use((_req, res) => res.status(404).sendFile(path.join(publicDir, "404.html")));

// Hibakezelő: soha nem küld stack trace-t a böngészőnek.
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

// ---- Indítás és leállítás ------------------------------------------------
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
