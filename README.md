# Snoway API – web login + profil

A Minecraft (LibreLogin / Velocity) fiókkal belépve a weboldalon megjelenik:

- **Skin** (mc-heads / UUID alapján – SkinsRestorer-kompatibilis kinézet)
- **Rang + név** (LuckPerms `primary_group`)
- **Órák** (Plan playtime)
- **AuraSkills** (AJLeaderboards tábla)
- **K/D, blokkok** (DataBridge `vanilla_stats_json`, ahol elérhető)
- **Csatlakozás** (`AUTH.REGDATE`)
- **Pénz** (`s73_economy.economy`)
- **Inventory** meta (van-e mentett inventory blob)

## Telepítés

```bash
cd snoway-api
cp .env.example .env
# szerkeszd a .env-et (DB host, jelszó, táblanevek)
npm install
npm start
```

API: `http://127.0.0.1:3001`

## .env – mit írj be

| Kulcs | Példa / jelentés |
|--------|------------------|
| `DB_HOST` | MySQL host |
| `DB_PORT` | `3306` |
| `DB_USER` / `DB_PASSWORD` | user + jelszó |
| `DB_LOGIN` | `s73_login` |
| `DB_ECONOMY` | `s73_economy` |
| `DB_WORLD` | `s73_Nodayy` |
| `AUTH_HASH` | `sha256` / `bcrypt` / `sha256_salted` (LibreLogin config!) |
| `ECONOMY_TABLE` | `economy` |
| `ECONOMY_UUID_COL` | oszlop a UUID-hoz |
| `ECONOMY_BALANCE_COL` | oszlop a pénzhez |
| `AURASKILLS_TABLE` | pl. `ajlb_auraskills_total` – `SHOW TABLES LIKE 'ajlb_auraskills%';` |

### Economy oszlopok (ha SSL miatt nem látszott)

```sql
SHOW COLUMNS FROM s73_economy.economy;
SELECT * FROM s73_economy.economy LIMIT 3;
```

### AuraSkills pontos tábla

```sql
SHOW TABLES FROM s73_Nodayy LIKE 'ajlb_auraskills%';
SELECT * FROM s73_Nodayy.AJLB_TABLA LIMIT 3;
```

### LibreLogin hash

A limbo / Velocity LibreLogin `config.yml`-ben keresd: `hasher` / `hash`.  
Ha a web login „hibás jelszó” mindenre, próbáld sorban: `sha256` → `bcrypt` → `sha256_salted`.

## API

### POST `/api/login`
```json
{ "username": "Nixios", "password": "titkos" }
```
Válasz (példa):
```json
{
  "ok": true,
  "player": {
    "name": "Nixios",
    "uuid": "...",
    "rank": "admin",
    "skins": {
      "avatar": "https://mc-heads.net/avatar/UUID/128",
      "body": "https://mc-heads.net/body/UUID/right"
    },
    "registeredAt": "...",
    "balance": 1200,
    "auraSkills": 78,
    "hoursPlayed": 642,
    "kills": 506,
    "deaths": 141,
    "kd": "3.59",
    "blocksPlaced": 1284660,
    "inventory": { "hasInventory": true, "inventoryBytes": 12345 }
  }
}
```

### GET `/api/player/:name`
Publikus profil (skin, rang, statok) – jelszó nélkül.

### GET `/api/health`
Életjel.

## Weboldal bekötés

A Snoway `index.html` login űrlapja jelenleg mock. Cseréld a belépés logikát erre:

```js
const res = await fetch("http://SZERVERED:3001/api/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ username, password }),
});
const data = await res.json();
if (!res.ok) throw new Error(data.error || "Login hiba");
// data.player → skin, rank, hours, aura, kd, blocks, balance...
```

A profil kártyán:
1. Felül: **body skin** + **LP rang** + **név**
2. Alatta: órák, AuraSkills, K/D, blokk, join dátum, egyenleg
3. Inventory: egyelőre „van mentett inventory” jelzés (NBT lista külön fejlesztés)

## Fontos

- Az API-nak el kell érnie a MySQL-t (ugyanaz a gép / privát hálózat).
- Ne tedd ki a MySQL portot a világra; csak az API-t.
- `CORS_ORIGIN`-t állítsd a web domainre élesben.
