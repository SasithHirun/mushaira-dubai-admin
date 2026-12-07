const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const { pool, resolveDbParams } = require('../config/db');
const { UPLOADS_ROOT } = require('../config/upload');

const ARCHIVE_BASE = 'https://www.mushairakvsdubai.org/';
const ARCHIVE_SEED_FILE = path.join(__dirname, 'archive_seed.json');
const POETS_SEED_FILE = path.join(__dirname, 'poets_seed.json');
const BLOGS_SEED_FILE = path.join(__dirname, 'blogs_seed.json');
const SEED_BLOG_ASSETS_DIR = path.resolve(__dirname, '..', '..', 'seed-assets', 'blogs');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120) || 'item';
}

function toArchiveUrl(relPath) {
  if (!relPath) return '';
  if (/^https?:\/\//i.test(relPath)) return relPath;
  const clean = String(relPath).replace(/^\/+/, '');
  return ARCHIVE_BASE + encodeURI(clean);
}

async function columnExists(conn, dbName, tableName, colName) {
  const [rows] = await conn.query(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
    [dbName, tableName, colName]
  );
  return rows.length > 0;
}

async function indexExists(conn, dbName, tableName, idxName) {
  const [rows] = await conn.query(
    `SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1`,
    [dbName, tableName, idxName]
  );
  return rows.length > 0;
}

async function openInitConnection() {
  const cfg = resolveDbParams();
  const baseOpts = {
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    multipleStatements: true,
    charset: 'utf8mb4',
    ...(cfg.ssl ? { ssl: cfg.ssl } : {})
  };

  try {
    // On Railway and managed MySQL hosts, the target database already exists
    const conn = await mysql.createConnection({ ...baseOpts, database: cfg.database });
    return { conn, database: cfg.database };
  } catch (err) {
    if (err && err.code === 'ER_BAD_DB_ERROR') {
      const conn = await mysql.createConnection(baseOpts);
      await conn.query(
        `CREATE DATABASE IF NOT EXISTS \`${cfg.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      );
      await conn.query(`USE \`${cfg.database}\``);
      return { conn, database: cfg.database };
    }
    throw err;
  }
}

async function initSchemaAndAdmin() {
  const { conn, database } = await openInitConnection();
  try {
    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`admins\` (
        \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
        \`name\` VARCHAR(120) NOT NULL,
        \`email\` VARCHAR(180) NOT NULL,
        \`password_hash\` VARCHAR(255) NOT NULL,
        \`role\` VARCHAR(40) NOT NULL DEFAULT 'admin',
        \`last_login_at\` DATETIME NULL DEFAULT NULL,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_admins_email\` (\`email\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

      CREATE TABLE IF NOT EXISTS \`gallery_years\` (
        \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
        \`slug\` VARCHAR(140) NOT NULL,
        \`menu_name\` VARCHAR(120) NOT NULL,
        \`year\` SMALLINT UNSIGNED NULL DEFAULT NULL,
        \`title\` VARCHAR(180) NOT NULL,
        \`description\` TEXT NULL,
        \`archive_gid\` INT UNSIGNED NULL DEFAULT NULL,
        \`is_published\` TINYINT(1) NOT NULL DEFAULT 1,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_gallery_years_slug\` (\`slug\`),
        KEY \`idx_gallery_years_published\` (\`is_published\`, \`year\`, \`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

      CREATE TABLE IF NOT EXISTS \`gallery_images\` (
        \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
        \`year_id\` INT UNSIGNED NOT NULL,
        \`title\` VARCHAR(255) NOT NULL,
        \`image_url\` VARCHAR(600) NOT NULL,
        \`thumb_url\` VARCHAR(600) NULL DEFAULT NULL,
        \`storage_type\` ENUM('local', 'external') NOT NULL DEFAULT 'local',
        \`file_path\` VARCHAR(400) NULL DEFAULT NULL,
        \`file_size\` INT UNSIGNED NULL DEFAULT NULL,
        \`sort_order\` INT NOT NULL DEFAULT 0,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_gallery_images_year_sort\` (\`year_id\`, \`sort_order\`, \`id\`),
        CONSTRAINT \`fk_gallery_images_year\`
          FOREIGN KEY (\`year_id\`) REFERENCES \`gallery_years\` (\`id\`)
          ON DELETE CASCADE
          ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

      CREATE TABLE IF NOT EXISTS \`poet_editions\` (
        \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
        \`slug\` VARCHAR(140) NOT NULL,
        \`menu_name\` VARCHAR(120) NOT NULL,
        \`year\` SMALLINT UNSIGNED NULL DEFAULT NULL,
        \`title\` VARCHAR(180) NOT NULL,
        \`description\` TEXT NULL,
        \`is_published\` TINYINT(1) NOT NULL DEFAULT 1,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_poet_editions_slug\` (\`slug\`),
        KEY \`idx_poet_editions_pub\` (\`is_published\`, \`year\`, \`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

      CREATE TABLE IF NOT EXISTS \`poets\` (
        \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
        \`edition_id\` INT UNSIGNED NOT NULL,
        \`name\` VARCHAR(180) NOT NULL,
        \`role\` VARCHAR(140) NULL DEFAULT NULL,
        \`bio\` TEXT NULL,
        \`photo_url\` VARCHAR(600) NULL DEFAULT NULL,
        \`storage_type\` ENUM('local', 'external') NOT NULL DEFAULT 'external',
        \`file_path\` VARCHAR(400) NULL DEFAULT NULL,
        \`featured_home\` TINYINT(1) NOT NULL DEFAULT 0,
        \`sort_order\` INT NOT NULL DEFAULT 0,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_poets_edition_sort\` (\`edition_id\`, \`sort_order\`, \`id\`),
        CONSTRAINT \`fk_poets_edition\`
          FOREIGN KEY (\`edition_id\`) REFERENCES \`poet_editions\` (\`id\`)
          ON DELETE CASCADE
          ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

      CREATE TABLE IF NOT EXISTS \`blogs\` (
        \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
        \`slug\` VARCHAR(180) NOT NULL,
        \`title\` VARCHAR(240) NOT NULL,
        \`category\` VARCHAR(80) NOT NULL DEFAULT 'Event Highlights',
        \`author\` VARCHAR(120) NOT NULL DEFAULT 'Editorial Desk',
        \`published_date\` VARCHAR(60) NOT NULL,
        \`short_date\` VARCHAR(30) NOT NULL,
        \`read_time\` VARCHAR(30) NOT NULL DEFAULT '5 min read',
        \`cover_url\` VARCHAR(600) NULL DEFAULT NULL,
        \`storage_type\` ENUM('local', 'external') NOT NULL DEFAULT 'local',
        \`file_path\` VARCHAR(400) NULL DEFAULT NULL,
        \`caption\` VARCHAR(320) NULL DEFAULT NULL,
        \`excerpt\` TEXT NOT NULL,
        \`lead\` TEXT NULL,
        \`content_json\` LONGTEXT NULL,
        \`is_published\` TINYINT(1) NOT NULL DEFAULT 1,
        \`featured_home\` TINYINT(1) NOT NULL DEFAULT 0,
        \`sort_order\` INT NOT NULL DEFAULT 0,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_blogs_slug\` (\`slug\`),
        KEY \`idx_blogs_pub_order\` (\`is_published\`, \`featured_home\`, \`sort_order\`, \`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Non-destructive migrations for older gallery_years installations
    if (!(await columnExists(conn, database, 'gallery_years', 'menu_name'))) {
      await conn.query("ALTER TABLE `gallery_years` ADD COLUMN `menu_name` VARCHAR(120) NOT NULL DEFAULT '' AFTER `id`");
      await conn.query("UPDATE `gallery_years` SET `menu_name` = CASE WHEN `year` IS NOT NULL THEN CONCAT('Gallery ', `year`) ELSE `title` END WHERE `menu_name` = ''");
    }
    if (!(await columnExists(conn, database, 'gallery_years', 'slug'))) {
      await conn.query("ALTER TABLE `gallery_years` ADD COLUMN `slug` VARCHAR(140) NOT NULL DEFAULT '' AFTER `id`");
      await conn.query("UPDATE `gallery_years` SET `slug` = CASE WHEN `year` IS NOT NULL THEN CAST(`year` AS CHAR) ELSE CONCAT('album-', `id`) END WHERE `slug` = ''");
    }
    if (await indexExists(conn, database, 'gallery_years', 'uq_gallery_years_year')) {
      await conn.query('ALTER TABLE `gallery_years` DROP INDEX `uq_gallery_years_year`');
    }
    await conn.query('ALTER TABLE `gallery_years` MODIFY COLUMN `year` SMALLINT UNSIGNED NULL DEFAULT NULL');
    if (!(await indexExists(conn, database, 'gallery_years', 'uq_gallery_years_slug'))) {
      await conn.query('ALTER TABLE `gallery_years` ADD UNIQUE KEY `uq_gallery_years_slug` (`slug`)');
    }

    // Create default admin only if no admins exist yet
    const [[adminCount]] = await conn.query('SELECT COUNT(*) AS cnt FROM admins');
    if (Number(adminCount.cnt) === 0) {
      const adminName = process.env.ADMIN_NAME || 'Administrator';
      const adminEmail = String(process.env.ADMIN_EMAIL || 'admin@mushairakvsdubai.org').trim().toLowerCase();
      const adminPassword = process.env.ADMIN_PASSWORD || 'Admin@2026';
      const hash = await bcrypt.hash(adminPassword, 10);
      await conn.query(
        'INSERT INTO admins (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
        [adminName, adminEmail, hash, 'superadmin']
      );
      console.log(`[Bootstrap] Created default admin account: ${adminEmail}`);
    }
  } finally {
    await conn.end();
  }
}

function ensureSeededBlogCoversPresent() {
  if (!fs.existsSync(SEED_BLOG_ASSETS_DIR)) return;
  const targetDir = path.join(UPLOADS_ROOT, 'blogs');
  fs.mkdirSync(targetDir, { recursive: true });
  const files = fs.readdirSync(SEED_BLOG_ASSETS_DIR).filter((f) => /\.(jpe?g|png|webp|gif)$/i.test(f));
  for (const fname of files) {
    const src = path.join(SEED_BLOG_ASSETS_DIR, fname);
    const dst = path.join(targetDir, fname);
    if (!fs.existsSync(dst)) {
      fs.copyFileSync(src, dst);
    }
  }
}

async function seedGalleryIfEmpty() {
  if (!fs.existsSync(ARCHIVE_SEED_FILE)) return { albumsCreated: 0, imagesInserted: 0 };

  const [[existing]] = await pool.query('SELECT COUNT(*) AS cnt FROM gallery_years');
  if (Number(existing.cnt) > 0) {
    return { albumsCreated: 0, imagesInserted: 0, skipped: true };
  }

  const manifest = JSON.parse(fs.readFileSync(ARCHIVE_SEED_FILE, 'utf8'));
  const yearKeys = Object.keys(manifest)
    .map(Number)
    .filter((y) => Number.isInteger(y))
    .sort((a, b) => b - a);

  let albumsCreated = 0;
  let imagesInserted = 0;

  for (const yearNum of yearKeys) {
    const entry = manifest[String(yearNum)] || {};
    const gid = entry.gid ? Number(entry.gid) : null;
    const slug = String(yearNum);
    const menuName = `Gallery ${yearNum}`;
    const title = `Indian Republic Day Mushaira ${yearNum}`;
    const description = `Official photographic archive from the ${yearNum} edition of the Indian Republic Day Kavi Sammelan & Mushaira in Dubai.`;

    const [res] = await pool.query(
      'INSERT INTO gallery_years (slug, menu_name, year, title, description, archive_gid, is_published) VALUES (?, ?, ?, ?, ?, ?, 1)',
      [slug, menuName, yearNum, title, description, gid]
    );
    const albumId = res.insertId;
    albumsCreated += 1;

    const images = Array.isArray(entry.images) ? entry.images : [];
    const batchSize = 250;
    for (let start = 0; start < images.length; start += batchSize) {
      const chunk = images.slice(start, start + batchSize);
      const values = chunk.map((img, offset) => {
        const idx = start + offset + 1;
        const fullUrl = toArchiveUrl(img.org || img.thumb);
        const thumbUrl = toArchiveUrl(img.thumb || img.org);
        return [albumId, `${menuName} — Photo ${idx}`, fullUrl, thumbUrl, 'external', idx];
      });
      await pool.query(
        'INSERT INTO gallery_images (year_id, title, image_url, thumb_url, storage_type, sort_order) VALUES ?',
        [values]
      );
      imagesInserted += chunk.length;
    }
  }

  console.log(`[Bootstrap] Seeded ${albumsCreated} gallery albums (${imagesInserted} archive photos).`);
  return { albumsCreated, imagesInserted };
}

async function seedPoetsIfEmpty() {
  if (!fs.existsSync(POETS_SEED_FILE)) return { editionsCreated: 0, poetsCreated: 0 };

  const [[existing]] = await pool.query('SELECT COUNT(*) AS cnt FROM poet_editions');
  if (Number(existing.cnt) > 0) {
    return { editionsCreated: 0, poetsCreated: 0, skipped: true };
  }

  const editions = JSON.parse(fs.readFileSync(POETS_SEED_FILE, 'utf8'));
  let editionsCreated = 0;
  let poetsCreated = 0;

  for (const ed of editions) {
    const yearNum = Number(ed.year);
    const slug = String(yearNum);
    const menuName = `Poets ${yearNum}`;
    const title = `Poets ${yearNum}`;
    const description = `Celebrated Hindi kavis and Urdu shayars featured in the ${yearNum} Indian Republic Day Kavi Sammelan & Mushaira, Dubai.`;

    const [res] = await pool.query(
      'INSERT INTO poet_editions (slug, menu_name, year, title, description, is_published) VALUES (?, ?, ?, ?, ?, 1)',
      [slug, menuName, yearNum, title, description]
    );
    const editionId = res.insertId;
    editionsCreated += 1;

    const list = Array.isArray(ed.poets) ? ed.poets : [];
    if (list.length > 0) {
      const values = list.map((p, idx) => [
        editionId,
        p.n,
        `Featured Poet · ${yearNum}`,
        null,
        p.u || '',
        'external',
        yearNum === 2026 ? 1 : 0,
        idx + 1
      ]);
      await pool.query(
        `INSERT INTO poets (edition_id, name, role, bio, photo_url, storage_type, featured_home, sort_order)
         VALUES ?`,
        [values]
      );
      poetsCreated += list.length;
    }
  }

  console.log(`[Bootstrap] Seeded ${editionsCreated} poet editions (${poetsCreated} poets).`);
  return { editionsCreated, poetsCreated };
}

async function seedBlogsIfEmpty() {
  ensureSeededBlogCoversPresent();
  if (!fs.existsSync(BLOGS_SEED_FILE)) return { blogsCreated: 0 };

  const [[existing]] = await pool.query('SELECT COUNT(*) AS cnt FROM blogs');
  if (Number(existing.cnt) > 0) {
    return { blogsCreated: 0, skipped: true };
  }

  const blogs = JSON.parse(fs.readFileSync(BLOGS_SEED_FILE, 'utf8'));
  let blogsCreated = 0;

  for (let i = 0; i < blogs.length; i += 1) {
    const b = blogs[i];
    const slug = slugify(b.title);
    let coverUrl = b.image || '';
    let storageType = 'external';
    let filePath = null;

    if (coverUrl && !/^https?:\/\//i.test(coverUrl)) {
      const fname = path.basename(coverUrl);
      const dstFile = path.join(UPLOADS_ROOT, 'blogs', fname);
      if (fs.existsSync(dstFile)) {
        coverUrl = `/uploads/blogs/${fname}`;
        storageType = 'local';
        filePath = `blogs/${fname}`;
      }
    }

    const contentJson = JSON.stringify({
      sections: b.sections || [],
      quote: b.quote || '',
      quoteBy: b.quoteBy || '',
      highlights: b.highlights || [],
      tags: b.tags || []
    });

    await pool.query(
      `INSERT INTO blogs
        (id, slug, title, category, author, published_date, short_date, read_time, cover_url, storage_type, file_path, caption, excerpt, lead, content_json, is_published, featured_home, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      [
        b.id,
        slug,
        b.title,
        b.category || 'Event Highlights',
        b.author || 'Editorial Desk',
        b.date || '',
        b.shortDate || '',
        b.readTime || '5 min read',
        coverUrl,
        storageType,
        filePath,
        b.caption || '',
        b.excerpt || '',
        b.lead || '',
        contentJson,
        i < 3 ? 1 : 0,
        i + 1
      ]
    );
    blogsCreated += 1;
  }

  console.log(`[Bootstrap] Seeded ${blogsCreated} blog articles.`);
  return { blogsCreated };
}

async function seedAllIfEmpty() {
  const gallery = await seedGalleryIfEmpty();
  const poets = await seedPoetsIfEmpty();
  const blogs = await seedBlogsIfEmpty();
  return { gallery, poets, blogs };
}

async function ensureDatabaseReady({ retries = 6, delayMs = 2500 } = {}) {
  let lastErr = null;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      await initSchemaAndAdmin();
      if (String(process.env.AUTO_SEED_DB || 'true').toLowerCase() !== 'false') {
        await seedAllIfEmpty();
      } else {
        ensureSeededBlogCoversPresent();
      }
      return true;
    } catch (err) {
      lastErr = err;
      const msg = err.message || err.code || String(err);
      console.warn(`[Bootstrap] Attempt ${attempt}/${retries} waiting for MySQL: ${msg}`);
      if (attempt < retries) await sleep(delayMs);
    }
  }
  throw lastErr;
}

module.exports = {
  initSchemaAndAdmin,
  seedGalleryIfEmpty,
  seedPoetsIfEmpty,
  seedBlogsIfEmpty,
  seedAllIfEmpty,
  ensureSeededBlogCoversPresent,
  ensureDatabaseReady
};
