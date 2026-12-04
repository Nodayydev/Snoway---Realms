# Snoway Realms – weboldal és játékosprofil

A [Snoway Realms](https://play.snoway.hu) Minecraft-szerver weboldala. Egyetlen Node.js (Express) alkalmazás szolgálja ki:

- **a weboldalt**: szerverállapot (MOTD, online játékosok, verzió), csatlakozási útmutató, a szerver története, játékos-kézikönyv;
- **a játékosprofilt**: a játékos a szerveren használt nevével és jelszavával lép be (LimboAuth/LibreLogin `AUTH` tábla), és látja a skinjét, a rangját, a játékidejét, az AuraSkills-szintjeit, a K/D arányát, az egyenlegét és a többi statisztikáját.

A böngésző csak a `public/` mappát éri el. A forráskód, a `.env` és a `.git` nem tölthető le.

## Mappaszerkezet

```
server.js            Express-alkalmazás: biztonsági fejlécek, rate limit, API, statikus fájlok
src/config.js        a .env beolvasása és ellenőrzése (hiányzó érték esetén nem indul el)
src/db.js            MySQL-kapcsolatok (login / economy / world adatbázis)
src/auth.js          belépés: jelszóellenőrzés (bcrypt / sha256 / sha256_salted)
src/profile.js       statisztikák lekérése a plugin-táblákból
src/status.js        Minecraft-szerverállapot (mcsrvstat.us), gyorsítótárazva
public/              minden, amit a böngésző lát (HTML, CSS, JS, képek, betűtípusok)
.env.example         minta beállítások – ebből készül a saját .env
```

## Gyors indítás

Követelmény: **Node.js 20 vagy újabb**, és egy MySQL/MariaDB, amelyet a gép elér.

```bash
npm install
cp .env.example .env      # majd töltsd ki (lásd lent)
npm start                 # vagy fejlesztéshez: npm run dev
```

Ezután az oldal a `http://localhost:3001` címen érhető el (vagy a `PORT`-ban megadott porton).

Ha egy kötelező beállítás hiányzik vagy hibás, a szerver nem indul el, és kiírja, mit kell javítani.

## A `.env` kitöltése

A `.env` tartalmazza az összes titkos és szerverfüggő adatot. **Soha ne töltsd fel gitbe, Discordra vagy nyilvános helyre.** A `.gitignore` már kizárja.

### Kötelező

| Kulcs | Mire való |
|---|---|
| `DB_LOGIN_HOST`, `DB_LOGIN_PORT`, `DB_LOGIN_USER`, `DB_LOGIN_PASSWORD`, `DB_LOGIN_NAME` | a LimboAuth/LibreLogin adatbázis (benne az `AUTH` tábla): cím, port, **csak olvasási jogú** felhasználó, jelszó és adatbázisnév |
| `DB_ECONOMY_HOST`, `DB_ECONOMY_PORT`, `DB_ECONOMY_USER`, `DB_ECONOMY_PASSWORD`, `DB_ECONOMY_NAME` | ugyanez a gazdaság adatbázisára |
| `DB_WORLD_HOST`, `DB_WORLD_PORT`, `DB_WORLD_USER`, `DB_WORLD_PASSWORD`, `DB_WORLD_NAME` | ugyanez a LuckPerms, AuraSkills, ajLeaderboards, Plan és DataBridge táblák adatbázisára |
| `MC_STATUS_HOST`, `MC_STATUS_PORT` | a Minecraft szerver IP-je/hosztneve és portja az állapotlekéréshez |
| `MC_PUBLIC_ADDRESS` | a játékosoknak mutatott cím, pl. `play.snoway.hu` |

### Ajánlott / opcionális

| Kulcs | Alapérték | Mire való |
|---|---|---|
| `NODE_ENV` | `production` | `production` módban a https-en érkező kérésekre HSTS és https-kényszerítés is jár (sima http-n, pl. IP:porton nem). Helyi géphez: `development` |
| `HOST` / `PORT` | `0.0.0.0` / `3001` | hol figyeljen a szerver. Pterodactylon a `PORT` maradjon üres: ilyenkor a panel `SERVER_PORT` változóját használja |
| `TRUST_PROXY` | `false` | ha Nginx, Cloudflare vagy Render mögött fut, a proxyk **száma** (általában `1`). Enélkül a rate limit mindenkit egy IP-nek látna |
| `CORS_ORIGIN` | üres | csak akkor kell, ha **másik domainről** hívod az API-t (vesszővel elválasztott lista) |
| `DB_LOGIN_SSL`, `DB_ECONOMY_SSL`, `DB_WORLD_SSL` | `false` | `true`, ha az adott MySQL másik gépen fut, és támogatja a titkosított kapcsolatot |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_SSL` | üres | közös alapértékek: ha egy adatbázisnál valamelyik `DB_<NÉV>_…` sor hiányzik, ezt használja. Ha minden egy szerveren van, elég ezeket kitölteni |
| `DB_CONNECTION_LIMIT` | `1` | MySQL-kapcsolatok száma adatbázisonként |
| `AUTH_HASH` | `sha256` | `sha256`, `bcrypt` vagy `sha256_salted` – a LimboAuth/LibreLogin beállításával egyezzen. A `$2…` kezdetű bcrypt hasheket mindig felismeri |
| `ECONOMY_TABLE`, `ECONOMY_UUID_COL`, `ECONOMY_BALANCE_COL`, `ECONOMY_NAME_COL` | `economy`, `player_uuid`, `balance`, üres | ha az egyenleg nem az `ajlb_vault_eco_balance` táblában van |
| `PLAN_USERS_TABLE`, `PLAN_SESSIONS_TABLE` | `plan_users`, `plan_sessions` | tartalék játékidő-forrás (Plan plugin) |
| `STATUS_CACHE_SECONDS` | `30` | ennyi ideig használja újra a lekért szerverállapotot |
| `DISCORD_URL` | üres | Discord-meghívó (`https://…`). Üresen a Discord-gombok el vannak rejtve |
| `CONTACT_EMAIL` | üres | az oldalon megjelenő kapcsolati e-mail-cím |
| `PUBLIC_PROFILES` | `false` | `true` esetén a `GET /api/player/:név` bárkinek megmutatja más játékos statisztikáit (egyenleg, utolsó belépés és inventory nélkül) |
| `LOGIN_RATE_LIMIT_WINDOW_MINUTES` | `15` | a belépési korlát időablaka percben |
| `LOGIN_RATE_LIMIT_MAX` | `10` | sikertelen belépés IP-címenként az időablakon belül |
| `LOGIN_RATE_LIMIT_MAX_PER_ACCOUNT` | `5` | sikertelen belépés fiókonként (több IP-ről érkező próbálgatás ellen) |
| `API_RATE_LIMIT_PER_MINUTE` | `60` | összes API-kérés percenként, IP-címenként |

A tábla- és oszlopneveket a szerver indításkor ellenőrzi: csak betűt, számot és aláhúzást tartalmazhatnak, így a `.env`-en keresztül sem lehet SQL-t becsempészni.

### Csak olvasási jogú MySQL-felhasználó

A weboldalnak semmit nem kell írnia az adatbázisba, ezért ne a `root` felhasználóval vagy a pluginok felhasználójával csatlakozz. Hozz létre egy külön felhasználót, és a `%` helyére írd azt a címet, ahonnan a weboldal csatlakozik. Ha az adatbázisok külön MySQL-szervereken vannak, mindegyiken csak a saját sorát futtasd (a `CREATE USER` sort mindegyiken), és a felhasználót a `DB_<NÉV>_USER` / `DB_<NÉV>_PASSWORD` sorba írd:

```sql
CREATE USER 'snoway_web'@'%' IDENTIFIED BY 'hosszu-veletlen-jelszo';
GRANT SELECT ON `s73_login`.`AUTH` TO 'snoway_web'@'%';
GRANT SELECT ON `s73_economy`.* TO 'snoway_web'@'%';
GRANT SELECT ON `s73_Nodayy`.* TO 'snoway_web'@'%';
FLUSH PRIVILEGES;
```

Ha a weboldalt feltörnék, ezzel a felhasználóval akkor sem lehetne adatot módosítani vagy törölni.

## Telepítés

### Pterodactyl

1. Node.js egget használj (Node 20+). A **MAIN FILE** értéke legyen `server.js`.
2. A startup parancs végén `node server.js` fusson (vagy `npm install; node server.js`).
   **Ne** használj `npx serve`-et a konténer gyökerén: az a `.env`-et és a forráskódot is kiszolgálná, és az API sem működne.
3. Töltsd fel a fájlokat a `node_modules` nélkül, majd hozd létre a `.env`-et a panel fájlkezelőjében. A `PORT` maradjon üres, a szerver a panel `SERVER_PORT` változóját használja.

### Render vagy más PaaS

- Build parancs: `npm install`, start parancs: `npm start`.
- A `.env` sorait a szolgáltató „Environment variables” felületén add meg, fájlként ne töltsd fel.
- Állítsd be: `TRUST_PROXY=1`.

### Saját VPS (Nginx mögött)

Futtasd a szervert `HOST=127.0.0.1`-en, és az Nginx proxyzza HTTPS-en. Ilyenkor `TRUST_PROXY=1`. A MySQL portját (3306) tűzfallal zárd el a külvilág elől.

## API

Minden válasz JSON, `Cache-Control: no-store` fejléccel.

| Végpont | Leírás |
|---|---|
| `GET /api/health` | életjel: `{ "ok": true }` |
| `GET /api/config` | az oldalon megjelenő nyilvános adatok: cím, Discord-link, e-mail |
| `GET /api/server-status` | online állapot, MOTD, verzió, játékosszám, legfeljebb 12 online játékos neve |
| `POST /api/login` | `{ "username": "Nixios", "password": "…" }` → `{ "ok": true, "player": { … } }` |
| `GET /api/player/:név` | csak ha `PUBLIC_PROFILES=true`; a profil nem érzékeny része |

A `player` objektum mezői: `name`, `uuid`, `rank`, `skins.avatar`, `skins.body`, `registeredAt`, `lastLoginAt`, `balance`, `auraSkills` (`totalLevel`, `maxLevel`, `skills[]`), `hoursPlayed`, `kills`, `deaths`, `kd`, `xpLevel`, `blocksPlaced`, `inventory.hasInventory`. Ha egy adat nem elérhető, az értéke `null`.

Hibás belépésnél a válasz `401` (ugyanaz az üzenet, ha a név vagy ha a jelszó hibás). Túl sok próbálkozás után `429`.

## Biztonság

A rendszer ezeket a védelmeket tartalmazza:

- **Titkok csak a `.env`-ben vannak.** A kódban nincs adatbázis-cím, felhasználó, jelszó vagy szerver-IP. Hiányzó beállítással a szerver nem indul el, így nem fut véletlenül `root` felhasználóval és üres jelszóval.
- **Csak a `public/` mappa érhető el.** A dotfájlok (`.env`, `.git`) tiltva vannak, ismeretlen útvonalra 404 a válasz.
- **Brute force elleni védelem:** a sikertelen belépéseket IP-címenként és fiókonként is korlátozza, és az egész API-n van egy általános kéréskorlát.
- **Nem árulja el, mely fiókok léteznek:** nem létező névnél is lefut egy bcrypt-ellenőrzés, és a hibaüzenet mindkét esetben ugyanaz. A hash-összehasonlítás időzítésbiztos (`timingSafeEqual`).
- **SQL injection ellen** minden érték paraméterezett lekérdezéssel megy az adatbázisba. A tábla- és oszlopneveket indításkor ellenőrzi, és `escapeId`-vel adja át.
- **Biztonsági fejlécek (Helmet):** szigorú Content-Security-Policy (csak saját szkriptek és stílusok, nincs inline JS), clickjacking elleni védelem, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, éles módban, https-en HSTS.
- **XSS ellen** a frontend minden szerverről jövő szöveget `textContent`-tel tesz ki, sehol nincs `innerHTML`.
- **Nincs stack trace a válaszokban:** a hibák csak a szerver naplójába kerülnek, a böngésző általános üzenetet kap.
- **Korlátozott bemenet:** legfeljebb 2 KB-os JSON-törzs, legfeljebb 16 karakteres név és 128 karakteres jelszó.
- **Nincs süti és munkamenet:** a profil csak a belépés válaszában érkezik, és az oldal frissítésekor eltűnik. Így nincs ellopható munkamenet, és CSRF-támadásnak sincs célpontja.
- **Betűtípusok saját szerverről:** nincs Google Fonts, így a látogatók IP-címe nem jut el harmadik félhez (GDPR). A skinképek az `mc-heads.net`-ről jönnek.
- **Gyorsítótárazott szerverállapot:** a Minecraft-állapotot legfeljebb `STATUS_CACHE_SECONDS`-onként egyszer kéri le, így az oldal nem használható a külső szolgáltatás terhelésére.

Teendők élesítéskor:

1. Használj csak olvasási jogú MySQL-felhasználót (lásd fent), és erős, egyedi jelszót.
2. Az oldal HTTPS-en fusson (Cloudflare, Nginx + Let's Encrypt, vagy a szolgáltató tanúsítványa).
3. A MySQL portja ne legyen elérhető az internetről.
4. Ha a DB-jelszó valaha publikus helyre került (git, Discord, képernyőkép), cseréld le.
5. Ha a LimboAuth kétlépcsős azonosítást (TOTP) használ, tudnod kell, hogy a webes belépés jelenleg csak jelszót kér.
6. Időnként futtasd: `npm audit --omit=dev`.

## Hibaelhárítás

**Minden belépésre „Hibás játékosnév vagy jelszó” jön.** Valószínűleg rossz az `AUTH_HASH`. Nézd meg a LimboAuth/LibreLogin `config.yml`-ben a hash beállítást, vagy próbáld sorban: `sha256`, `bcrypt`, `sha256_salted`.

**„A belépés most nem sikerült.”** A szerver nem éri el az adatbázist. A konzolban a `[belépés]` sor mutatja az okot (rossz jelszó, tűzfal, SSL).

**Egy statisztika „—”.** A hozzá tartozó tábla nem létezik, vagy más a neve. A konzolban `[profil]` sorként látszik, melyik lekérdezés hibázott. Hasznos SQL:

```sql
SHOW TABLES FROM s73_Nodayy LIKE 'ajlb_%';
SHOW COLUMNS FROM s73_economy.economy;
SHOW TABLES FROM s73_Nodayy LIKE 'databridge%';
```

**Az állapotnál „Nem elérhető” látszik.** Ellenőrizd az `MC_STATUS_HOST` és `MC_STATUS_PORT` értékét. A lekérést az `api.mcsrvstat.us` végzi, ezért a címnek az internetről elérhetőnek kell lennie.

## Licencek

A betűtípusok (Pixelify Sans, Rubik) a SIL Open Font License alatt állnak, a licencszövegük a `public/fonts/` mappában van.
A Snoway Realms nem áll kapcsolatban a Mojang AB-vel vagy a Microsofttal.
