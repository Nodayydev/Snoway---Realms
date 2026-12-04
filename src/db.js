import mysql from "mysql2/promise";
import { config } from "./config.js";

// Minden adatbázis saját kapcsolatot kap (host, port, felhasználó, jelszó, SSL).
function createPool(db) {
  return mysql.createPool({
    host: db.host,
    port: db.port,
    user: db.user,
    password: db.password,
    database: db.name,
    ssl: db.ssl ? { rejectUnauthorized: db.sslRejectUnauthorized } : undefined,
    waitForConnections: true,
    connectionLimit: config.db.connectionLimit,
    queueLimit: 50,
    connectTimeout: 10_000,
    enableKeepAlive: true,
    multipleStatements: false,
    timezone: "Z"
  });
}

export const loginDb = createPool(config.db.databases.login);
export const economyDb = createPool(config.db.databases.economy);
export const worldDb = createPool(config.db.databases.world);

export const escapeId = mysql.escapeId;

export async function closePools() {
  await Promise.allSettled([loginDb.end(), economyDb.end(), worldDb.end()]);
}
