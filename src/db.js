import mysql from "mysql2/promise";
import { config } from "./config.js";

function createPool(conn) {
  const { db } = config;
  return mysql.createPool({
    host: conn.host,
    port: conn.port,
    user: conn.user,
    password: conn.password,
    database: conn.database,
    ssl: db.ssl ? { rejectUnauthorized: db.sslRejectUnauthorized } : undefined,
    waitForConnections: true,
    connectionLimit: db.connectionLimit,
    queueLimit: 50,
    connectTimeout: 10_000,
    enableKeepAlive: true,
    multipleStatements: false,
    timezone: "Z"
  });
}

export const loginDb = createPool(config.db.connections.login);
export const worldDb = createPool(config.db.connections.world);
export const economyDb = worldDb;

export const escapeId = mysql.escapeId;

export async function closePools() {
  await Promise.allSettled([loginDb.end(), worldDb.end()]);
}
