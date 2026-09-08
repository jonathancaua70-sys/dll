const mysql = require("mysql2/promise");

let pool = null;

function buildPool() {
  const host = process.env.MYSQL_HOST;
  const port = Number(process.env.MYSQL_PORT || 3306);
  const user = process.env.MYSQL_USER;
  const password = process.env.MYSQL_PASSWORD;
  const database = process.env.MYSQL_DATABASE || "defaultdb";
  const useSsl = String(process.env.MYSQL_SSL || "REQUIRED").toUpperCase() !== "DISABLED";
  const rejectUnauthorized = String(process.env.MYSQL_SSL_REJECT || "false").toLowerCase() === "true";

  if (!host || !user || !password) {
    throw new Error("MYSQL_HOST / MYSQL_USER / MYSQL_PASSWORD nao configurados");
  }

  const config = {
    host,
    port,
    user,
    password,
    database,
    waitForConnections: true,
    connectionLimit: 5,
    namedPlaceholders: true,
    timezone: "Z"
  };

  if (useSsl) {
    config.ssl = {
      minVersion: "TLSv1.2",
      rejectUnauthorized
    };
  }

  return mysql.createPool(config);
}

function getPool() {
  if (!pool) pool = buildPool();
  return pool;
}

async function initSchema() {
  const p = getPool();
  await p.query(`
    CREATE TABLE IF NOT EXISTS license_keys (
      \`key\` VARCHAR(64) NOT NULL PRIMARY KEY,
      active TINYINT(1) NOT NULL DEFAULT 1,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at DATETIME NULL,
      max_devices INT NOT NULL DEFAULT 1,
      username VARCHAR(128) NOT NULL DEFAULT 'User',
      note VARCHAR(512) NOT NULL DEFAULT '',
      created_by VARCHAR(64) NOT NULL DEFAULT '',
      last_login_at DATETIME NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await p.query(`
    CREATE TABLE IF NOT EXISTS license_hwids (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`key\` VARCHAR(64) NOT NULL,
      hwid VARCHAR(128) NOT NULL,
      bound_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_key_hwid (\`key\`, hwid),
      CONSTRAINT fk_hwid_key FOREIGN KEY (\`key\`)
        REFERENCES license_keys(\`key\`) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  // Seed demo key se a tabela estiver vazia
  const [rows] = await p.query("SELECT COUNT(*) AS c FROM license_keys");
  if (Number(rows[0].c) === 0) {
    await p.query(
      `INSERT INTO license_keys (\`key\`, active, expires_at, max_devices, username, note)
       VALUES (:key, 1, NULL, 1, 'Demo', 'demo key')`,
      { key: "7ALEM-TEST-KEY-0001" }
    );
  }
}

function normalizeKey(key) {
  return String(key || "").trim().toUpperCase();
}

function isExpired(entry) {
  if (!entry || !entry.expires_at) return false;
  return new Date(entry.expires_at).getTime() < Date.now();
}

function makeKey() {
  const crypto = require("crypto");
  const part = () => crypto.randomBytes(3).toString("hex").toUpperCase();
  return `7ALEM-${part()}-${part()}-${part()}`;
}

function mapEntry(row, hwids = []) {
  if (!row) return null;
  return {
    key: row.key,
    active: Boolean(row.active),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    maxDevices: row.max_devices,
    hwids,
    note: row.note || "",
    username: row.username || "User",
    createdBy: row.created_by || "",
    lastLoginAt: row.last_login_at ? new Date(row.last_login_at).toISOString() : null,
    // aliases usados pelo server antigo
    expires_at: row.expires_at,
    max_devices: row.max_devices
  };
}

async function getHwids(key) {
  const p = getPool();
  const [rows] = await p.query(
    "SELECT hwid FROM license_hwids WHERE `key` = :key ORDER BY id ASC",
    { key: normalizeKey(key) }
  );
  return rows.map((r) => r.hwid);
}

async function getKey(key) {
  const k = normalizeKey(key);
  const p = getPool();
  const [rows] = await p.query("SELECT * FROM license_keys WHERE `key` = :key LIMIT 1", { key: k });
  if (!rows.length) return null;
  const hwids = await getHwids(k);
  return mapEntry(rows[0], hwids);
}

async function listKeys() {
  const p = getPool();
  const [rows] = await p.query("SELECT * FROM license_keys ORDER BY created_at DESC");
  const out = {};
  for (const row of rows) {
    const hwids = await getHwids(row.key);
    out[row.key] = mapEntry(row, hwids);
  }
  return out;
}

/**
 * @param {{ days?: number, maxDevices?: number, note?: string, username?: string, key?: string, createdBy?: string }} opts
 */
async function createKey(opts = {}) {
  const days = Number(opts.days ?? 30);
  const maxDevices = Math.max(1, Number(opts.maxDevices ?? 1));
  const note = String(opts.note || "").slice(0, 512);
  const username = String(opts.username || "User").slice(0, 128);
  const customKey = opts.key ? normalizeKey(opts.key) : makeKey();
  const createdBy = String(opts.createdBy || "").slice(0, 64);

  const existing = await getKey(customKey);
  if (existing) {
    return { success: false, message: "Key ja existe." };
  }

  const expiresAt =
    days > 0 ? new Date(Date.now() + days * 24 * 60 * 60 * 1000) : null;

  const p = getPool();
  await p.query(
    `INSERT INTO license_keys
      (\`key\`, active, expires_at, max_devices, username, note, created_by)
     VALUES
      (:key, 1, :expires_at, :max_devices, :username, :note, :created_by)`,
    {
      key: customKey,
      expires_at: expiresAt,
      max_devices: maxDevices,
      username,
      note,
      created_by: createdBy
    }
  );

  return {
    success: true,
    message: "Key criada.",
    key: customKey,
    expiresAt: expiresAt ? expiresAt.toISOString() : null,
    maxDevices,
    days: days > 0 ? days : 0,
    lifetime: !(days > 0)
  };
}

async function deleteKey(key) {
  const k = normalizeKey(key);
  const p = getPool();
  const [result] = await p.query("DELETE FROM license_keys WHERE `key` = :key", { key: k });
  if (!result.affectedRows) return { success: false, message: "Key nao encontrada." };
  return { success: true, message: "Key removida.", key: k };
}

async function resetHwid(key) {
  const k = normalizeKey(key);
  const entry = await getKey(k);
  if (!entry) return { success: false, message: "Key nao encontrada." };
  const p = getPool();
  await p.query("DELETE FROM license_hwids WHERE `key` = :key", { key: k });
  return { success: true, message: "HWIDs resetados.", key: k };
}

async function bindOrCheckHwid(key, hwid) {
  const k = normalizeKey(key);
  const entry = await getKey(k);
  if (!entry) return { ok: false, code: 401, message: "Login nao encontrado / key invalida." };
  if (!entry.active) return { ok: false, code: 403, message: "Key desativada." };
  if (isExpired(entry)) return { ok: false, code: 403, message: "Sua key expirou." };

  const p = getPool();
  const hwids = entry.hwids || [];

  if (hwids.includes(hwid)) {
    await p.query("UPDATE license_keys SET last_login_at = UTC_TIMESTAMP() WHERE `key` = :key", { key: k });
    return {
      ok: true,
      username: entry.username || "User",
      expiresAt: entry.expiresAt
    };
  }

  if (hwids.length >= (entry.maxDevices || 1)) {
    return { ok: false, code: 403, message: "HWID nao autorizado para esta key." };
  }

  await p.query(
    "INSERT INTO license_hwids (`key`, hwid) VALUES (:key, :hwid)",
    { key: k, hwid }
  );
  await p.query("UPDATE license_keys SET last_login_at = UTC_TIMESTAMP() WHERE `key` = :key", { key: k });

  return {
    ok: true,
    username: entry.username || "User",
    expiresAt: entry.expiresAt
  };
}

async function ensureDataFile() {
  // compat: agora inicializa o schema MySQL
  await initSchema();
}

module.exports = {
  getPool,
  initSchema,
  ensureDataFile,
  normalizeKey,
  isExpired,
  makeKey,
  createKey,
  deleteKey,
  resetHwid,
  getKey,
  listKeys,
  bindOrCheckHwid
};
