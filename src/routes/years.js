const fs = require('fs');
const path = require('path');
const express = require('express');
const { pool } = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const {
  UPLOADS_ROOT,
  upload,
  sanitizeYearFolder,
  toPublicUploadPath,
  toRelativeFilePath,
  removeLocalFile
} = require('../config/upload');

const router = express.Router();
router.use(requireAuth);

function slugify(text) {
  const clean = String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return clean || 'album';
}

function extractYearFromText(text) {
  const m = String(text || '').match(/\b(19\d{2}|20\d{2}|2100)\b/);
  return m ? Number(m[1]) : null;
}

async function makeUniqueSlug(conn, baseText, excludeId = null) {
  const base = slugify(baseText);
  let candidate = base;
  let counter = 2;
  while (true) {
    const params = excludeId ? [candidate, excludeId] : [candidate];
    const sql = excludeId
      ? 'SELECT id FROM gallery_years WHERE slug = ? AND id <> ? LIMIT 1'
      : 'SELECT id FROM gallery_years WHERE slug = ? LIMIT 1';
    const [rows] = await conn.query(sql, params);
    if (!rows.length) return candidate;
    candidate = `${base}-${counter}`;
    counter += 1;
  }
}

function ensureFileInAlbumFolder(file, folderSlug) {
  const folder = sanitizeYearFolder(folderSlug);
  const targetDir = path.join(UPLOADS_ROOT, folder);
  fs.mkdirSync(targetDir, { recursive: true });
  const targetPath = path.join(targetDir, path.basename(file.path));
  if (path.resolve(file.path) !== path.resolve(targetPath)) {
    fs.renameSync(file.path, targetPath);
    file.path = targetPath;
  }
  return file;
}

// GET /api/years (and /api/albums) — list all albums with counts, covers, and summary stats
router.get('/', async (req, res, next) => {
  try {
    const [albums] = await pool.query(`
      SELECT
        y.id,
        y.slug,
        y.menu_name,
        y.year,
        y.title,
        y.description,
        y.archive_gid,
        y.is_published,
        y.created_at,
        y.updated_at,
        COUNT(i.id) AS image_count,
        (
          SELECT COALESCE(i2.thumb_url, i2.image_url)
          FROM gallery_images i2
          WHERE i2.year_id = y.id
          ORDER BY i2.sort_order ASC, i2.id ASC
          LIMIT 1
        ) AS cover_image
      FROM gallery_years y
      LEFT JOIN gallery_images i ON i.year_id = y.id
      GROUP BY y.id
      ORDER BY COALESCE(y.year, 9999) DESC, y.id DESC
    `);

    const [[stats]] = await pool.query(`
      SELECT
        (SELECT COUNT(*) FROM gallery_years) AS total_albums,
        (SELECT COUNT(*) FROM gallery_years WHERE is_published = 1) AS published_albums,
        (SELECT COUNT(*) FROM gallery_images) AS total_images,
        (SELECT COUNT(*) FROM gallery_images WHERE storage_type = 'local') AS local_images,
        (SELECT COUNT(*) FROM gallery_images WHERE storage_type = 'external') AS external_images
    `);

    return res.json({ albums, years: albums, stats });
  } catch (err) {
    return next(err);
  }
});

// GET /api/years/:id — single album details
router.get('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid album ID.' });
    }

    const [rows] = await pool.query(
      `SELECT y.*, COUNT(i.id) AS image_count
       FROM gallery_years y
       LEFT JOIN gallery_images i ON i.year_id = y.id
       WHERE y.id = ?
       GROUP BY y.id`,
      [id]
    );

    if (!rows.length) {
      return res.status(404).json({ error: 'Album not found.' });
    }

    return res.json({ album: rows[0], year: rows[0] });
  } catch (err) {
    return next(err);
  }
});

// POST /api/years (and /api/albums) — create a new album (optionally with initial uploaded images)
router.post('/', upload.array('images', 30), async (req, res, next) => {
  const uploadedFiles = req.files || [];
  const conn = await pool.getConnection();
  try {
    const rawMenuName = String(req.body.menu_name || req.body.name || '').trim();
    const fallbackYear = req.body.year ? String(req.body.year).trim() : '';
    const menuName = rawMenuName || (fallbackYear ? `Gallery ${fallbackYear}` : '');
    const title = String(req.body.title || '').trim() || menuName;
    const description = String(req.body.description || '').trim() || null;
    const isPublished =
      req.body.is_published === 'false' ||
      req.body.is_published === '0' ||
      req.body.is_published === false
        ? 0
        : 1;

    if (!menuName) {
      uploadedFiles.forEach((f) => removeLocalFile(toRelativeFilePath(f.path)));
      return res.status(400).json({ error: 'Please enter an Album Name (for example, Gallery 2026).' });
    }

    const [dupName] = await conn.query(
      'SELECT id FROM gallery_years WHERE LOWER(menu_name) = LOWER(?) LIMIT 1',
      [menuName]
    );
    if (dupName.length) {
      uploadedFiles.forEach((f) => removeLocalFile(toRelativeFilePath(f.path)));
      return res.status(409).json({ error: `An album named "${menuName}" already exists.` });
    }

    const detectedYear =
      (fallbackYear && /^\d{4}$/.test(fallbackYear) ? Number(fallbackYear) : null) ||
      extractYearFromText(menuName) ||
      extractYearFromText(title);

    const slug = await makeUniqueSlug(conn, req.body.slug || menuName);

    await conn.beginTransaction();

    const [result] = await conn.query(
      'INSERT INTO gallery_years (slug, menu_name, year, title, description, is_published) VALUES (?, ?, ?, ?, ?, ?)',
      [slug, menuName.slice(0, 120), detectedYear, title.slice(0, 180), description, isPublished]
    );
    const albumId = result.insertId;

    let addedImages = 0;
    if (uploadedFiles.length) {
      const captionPrefix = String(req.body.caption_prefix || '').trim();
      for (let i = 0; i < uploadedFiles.length; i += 1) {
        const file = ensureFileInAlbumFolder(uploadedFiles[i], slug);
        const publicUrl = toPublicUploadPath(file.path);
        const relPath = toRelativeFilePath(file.path);
        const photoTitle = captionPrefix
          ? (uploadedFiles.length > 1 ? `${captionPrefix} ${i + 1}` : captionPrefix)
          : `${menuName} — Photo ${i + 1}`;

        await conn.query(
          `INSERT INTO gallery_images
            (year_id, title, image_url, thumb_url, storage_type, file_path, file_size, sort_order)
           VALUES (?, ?, ?, ?, 'local', ?, ?, ?)`,
          [albumId, photoTitle.slice(0, 250), publicUrl, publicUrl, relPath, file.size || null, i + 1]
        );
        addedImages += 1;
      }
    }

    await conn.commit();

    const [createdRows] = await pool.query(
      'SELECT * FROM gallery_years WHERE id = ? LIMIT 1',
      [albumId]
    );

    const albumObj = { ...createdRows[0], image_count: addedImages };
    return res.status(201).json({
      message: addedImages
        ? `Album "${menuName}" created with ${addedImages} photo${addedImages === 1 ? '' : 's'}.`
        : `Album "${menuName}" created successfully.`,
      album: albumObj,
      year: albumObj
    });
  } catch (err) {
    try { await conn.rollback(); } catch (_) {}
    uploadedFiles.forEach((f) => removeLocalFile(toRelativeFilePath(f.path)));
    return next(err);
  } finally {
    conn.release();
  }
});

// PUT /api/years/:id (and /api/albums/:id) — update album name, title, description, or publish status
router.put('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid album ID.' });
    }

    const [existingRows] = await pool.query('SELECT * FROM gallery_years WHERE id = ? LIMIT 1', [id]);
    if (!existingRows.length) {
      return res.status(404).json({ error: 'Album not found.' });
    }

    const current = existingRows[0];
    const menuName =
      req.body.menu_name !== undefined
        ? String(req.body.menu_name).trim()
        : (req.body.name !== undefined ? String(req.body.name).trim() : current.menu_name);
    const title =
      req.body.title !== undefined
        ? (String(req.body.title).trim() || menuName)
        : current.title;
    const description =
      req.body.description !== undefined
        ? (String(req.body.description).trim() || null)
        : current.description;
    const isPublished =
      req.body.is_published !== undefined
        ? (req.body.is_published === false || req.body.is_published === 0 || req.body.is_published === '0' || req.body.is_published === 'false' ? 0 : 1)
        : current.is_published;

    if (!menuName) {
      return res.status(400).json({ error: 'Album Name cannot be empty.' });
    }

    const [dup] = await pool.query(
      'SELECT id FROM gallery_years WHERE LOWER(menu_name) = LOWER(?) AND id <> ? LIMIT 1',
      [menuName, id]
    );
    if (dup.length) {
      return res.status(409).json({ error: `An album named "${menuName}" already exists.` });
    }

    const detectedYear =
      extractYearFromText(menuName) ||
      extractYearFromText(title) ||
      current.year;

    await pool.query(
      'UPDATE gallery_years SET menu_name = ?, year = ?, title = ?, description = ?, is_published = ? WHERE id = ?',
      [menuName.slice(0, 120), detectedYear, title.slice(0, 180), description, isPublished, id]
    );

    const [updated] = await pool.query('SELECT * FROM gallery_years WHERE id = ? LIMIT 1', [id]);
    return res.json({
      message: `Album "${menuName}" updated successfully.`,
      album: updated[0],
      year: updated[0]
    });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/years/:id (and /api/albums/:id) — delete album and all its photos
router.delete('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid album ID.' });
    }

    const [albumRows] = await pool.query('SELECT id, menu_name FROM gallery_years WHERE id = ? LIMIT 1', [id]);
    if (!albumRows.length) {
      return res.status(404).json({ error: 'Album not found.' });
    }

    const [localFiles] = await pool.query(
      "SELECT file_path FROM gallery_images WHERE year_id = ? AND storage_type = 'local' AND file_path IS NOT NULL",
      [id]
    );

    await pool.query('DELETE FROM gallery_years WHERE id = ?', [id]);
    localFiles.forEach((row) => removeLocalFile(row.file_path));

    return res.json({
      message: `Album "${albumRows[0].menu_name}" and all its photos were deleted.`
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
