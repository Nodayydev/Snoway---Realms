# Pterodactyl beállítás (panel.tejaa.eu)

## Fontos probléma

A mostani **STARTUP COMMAND** vége:

```bash
npx serve -s /home/container -l ${SERVER_PORT}
```

Ez **csak statikus fájlokat** szolgál ki. Az Express API (`server.js`) **nem indul el**.

A felső sort nem tudod átírni → kérd a hosztot / admin, hogy Node egg legyen, startup pl.:

```bash
if [[ ! -z ${NODE_PACKAGES} ]]; then /usr/local/bin/npm install ${NODE_PACKAGES}; fi; if [ -f /home/container/package.json ]; then /usr/local/bin/npm install; fi; /usr/local/bin/node /home/container/${MAIN_FILE}
```

vagy egyszerűen:

```bash
npm install; node server.mjs
```

Docker image: **Nodejs 21** (ez jó).

---

## Amit te beállíthatsz (alsó mezők)

| Mező | Érték |
|------|--------|
| **MAIN FILE** | `server.mjs` |
| **ADDITIONAL NODE PACKAGES** | `express cors dotenv mysql2 bcryptjs` |
| **GIT REPO** | üres (fájlokat feltöltöd) |
| **USER UPLOADED FILES** | ha van ilyen: kapcsold be, ha csak upload van |
| **AUTO UPDATE** | ki |

A `package.json` miatt az `npm install` felhúzza a függőségeket; az Additional packages csak extra biztonság.

---

## Feltöltendő fájlok a containerbe

```
/home/container/
  package.json
  server.mjs          ← MAIN FILE
  .env                ← te töltöd ki (NE töltsd fel publikusra a jelszót gitbe)
  public/
    index.html
    logo.png
```

---

## .env példa (Variables / fájl)

Pterodactylon gyakran a Startup Variables-be is mehet, vagy `.env` fájl a gyökérbe:

```
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=...
DB_PASSWORD=...
DB_LOGIN=s73_login
DB_ECONOMY=s73_economy
DB_WORLD=s73_Nodayy
AUTH_HASH=sha256
ECONOMY_TABLE=economy
ECONOMY_UUID_COL=player_uuid
ECONOMY_BALANCE_COL=balance
AURASKILLS_TABLE=ajlb_auraskills_total
```

`SERVER_PORT`-ot a panel adja automatikusan – a kód ezt használja.

---

## Ha a startup marad `serve`

Akkor **csak a web** megy, **login/API nem**.  
Addig a mock login marad a HTML-ben.

Amint `node server.mjs` fut, egy porton lesz a web + `/api/login`.
