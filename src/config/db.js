const mysql = require('mysql2/promise');

function parseMysqlUrl(rawUrl) {
  if (!rawUrl) return null;
  try {
    const u = new URL(rawUrl);
    if (!u.protocol.startsWith('mysql')) return null;
    return {
      host: u.hostname,
      port: Number(u.port || 3306),
      user: decodeURIComponent(u.username || 'root'),
      password: decodeURIComponent(u.password || ''),
      database: (u.pathname || '').replace(/^\/+/, '') || 'railway'
    };
  } catch (_) {
    return null;
  }
}

function resolveDbParams() {
  const fromUrl =
    parseMysqlUrl(process.env.MYSQL_URL) ||
    parseMysqlUrl(process.env.DATABASE_URL) ||
    parseMysqlUrl(process.env.MYSQL_PUBLIC_URL);

  const host = process.env.DB_HOST || process.env.MYSQLHOST || (fromUrl && fromUrl.host) || '127.0.0.1';
  const port = Number(process.env.DB_PORT || process.env.MYSQLPORT || (fromUrl && fromUrl.port) || 3306);
  const user = process.env.DB_USER || process.env.MYSQLUSER || (fromUrl && fromUrl.user) || 'root';
  const password =
    process.env.DB_PASSWORD !== undefined
      ? process.env.DB_PASSWORD
      : (process.env.MYSQLPASSWORD !== undefined
          ? process.env.MYSQLPASSWORD
          : (fromUrl ? fromUrl.password : ''));
  const database =
    process.env.DB_NAME ||
    process.env.MYSQLDATABASE ||
    (fromUrl && fromUrl.database) ||
    'mushaira_gallery';

  const useSsl =
    String(process.env.DB_SSL || '').toLowerCase() === 'true' ||
    String(process.env.DB_SSL || '') === '1';

  return {
    host,
    port,
    user,
    password,
    database,
    ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {})
  };
}

const resolved = resolveDbParams();

const dbConfig = {
  ...resolved,
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 10),
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  charset: 'utf8mb4'
};

const pool = mysql.createPool(dbConfig);

async function testConnection() {
  const conn = await pool.getConnection();
  try {
    await conn.ping();
    return true;
  } finally {
    conn.release();
  }
}

module.exports = {
  pool,
  dbConfig,
  resolveDbParams,
  testConnection
};
