const fs = require('fs');
const path = require('path');
const express = require('express');
const { pool } = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const {
  UPLOADS_ROOT,
  upload,
  toPublicUploadPath,
  toRelativeFilePath,
  removeLocalFile
} = require('../config/upload');

const router = express.Router();
router.use(requireAuth);

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'edition';
}

function extractYear(text) {
  const m = String(text || '').match(/\b(19\d{2}|20\d{2}|2100)\b/);
  return m ? Number(m[1]) : null;
}

async function uniqueEditionSlug(conn, baseText, excludeId = null) {
  const base = slugify(baseText);
  let candidate = base;
  let counter = 2;
  while (true) {
    const params = excludeId ? [candidate, excludeId] : [candidate];
    const sql = excludeId
      ? 'SELECT id FROM poet_editions WHERE slug = ? AND id <> ? LIMIT 1'
      : 'SELECT id FROM poet_editions WHERE slug = ? LIMIT 1';
    const [rows] = await conn.query(sql, params);
    if (!rows.length) return candidate;
    candidate = `${base}-${counter}`;
    counter += 1;
  }
}

function moveIntoPoetsFolder(file) {
  const targetDir = path.join(UPLOADS_ROOT, 'poets');
  fs.mkdirSync(targetDir, { recursive: true });
  const targetPath = path.join(targetDir, path.basename(file.path));
  if (path.resolve(file.path) !== path.resolve(targetPath)) {
    fs.renameSync(file.path, targetPath);
    file.path = targetPath;
  }
  return file;
}

// ==================== POET EDITIONS ====================

// GET /api/poets/editions
router.get('/editions', async (req, res, next) => {
  try {
    const [editions] = await pool.query(`
      SELECT
        e.id,
        e.slug,
        e.menu_name,
        e.year,
        e.title,
        e.description,
        e.is_published,
        e.created_at,
        e.updated_at,
        COUNT(p.id) AS poet_count,
        (
          SELECT p2.photo_url
          FROM poets p2
          WHERE p2.edition_id = e.id AND p2.photo_url IS NOT NULL AND p2.photo_url <> ''
          ORDER BY p2.sort_order ASC, p2.id ASC
          LIMIT 1
        ) AS cover_photo
      FROM poet_editions e
      LEFT JOIN poets p ON p.edition_id = e.id
      GROUP BY e.id
      ORDER BY COALESCE(e.year, 9999) DESC, e.id DESC
    `);

    const [[stats]] = await pool.query(`
      SELECT
        (SELECT COUNT(*) FROM poet_editions) AS total_editions,
        (SELECT COUNT(*) FROM poet_editions WHERE is_published = 1) AS published_editions,
        (SELECT COUNT(*) FROM poets) AS total_poets,
        (SELECT COUNT(*) FROM poets WHERE featured_home = 1) AS featured_poets
    `);

    return res.json({ editions, stats });
  } catch (err) {
    return next(err);
  }
});

// POST /api/poets/editions
router.post('/editions', async (req, res, next) => {
  try {
    const menuName = String(req.body.menu_name || req.body.name || '').trim();
    const title = String(req.body.title || '').trim() || menuName;
    const description = String(req.body.description || '').trim() || null;
    const isPublished =
      req.body.is_published === false || req.body.is_published === 0 || req.body.is_published === '0' || req.body.is_published === 'false'
        ? 0
        : 1;

    if (!menuName) {
      return res.status(400).json({ error: 'Please enter a Poet Edition Name (e.g. Poets 2027).' });
    }

    const [dup] = await pool.query(
      'SELECT id FROM poet_editions WHERE LOWER(menu_name) = LOWER(?) LIMIT 1',
      [menuName]
    );
    if (dup.length) {
      return res.status(409).json({ error: `A poet edition named "${menuName}" already exists.` });
    }

    const yearNum = extractYear(menuName) || extractYear(title);
    const slug = await uniqueEditionSlug(pool, req.body.slug || menuName);

    const [r] = await pool.query(
      'INSERT INTO poet_editions (slug, menu_name, year, title, description, is_published) VALUES (?, ?, ?, ?, ?, ?)',
      [slug, menuName.slice(0, 120), yearNum, title.slice(0, 180), description, isPublished]
    );

    const [created] = await pool.query('SELECT * FROM poet_editions WHERE id = ? LIMIT 1', [r.insertId]);
    return res.status(201).json({
      message: `Poet edition "${menuName}" created successfully.`,
      edition: { ...created[0], poet_count: 0 }
    });
  } catch (err) {
    return next(err);
  }
});

// PUT /api/poets/editions/:id
router.put('/editions/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid edition ID.' });
    }

    const [rows] = await pool.query('SELECT * FROM poet_editions WHERE id = ? LIMIT 1', [id]);
    if (!rows.length) {
      return res.status(404).json({ error: 'Poet edition not found.' });
    }

    const cur = rows[0];
    const menuName = req.body.menu_name !== undefined ? String(req.body.menu_name).trim() : cur.menu_name;
    const title = req.body.title !== undefined ? (String(req.body.title).trim() || menuName) : cur.title;
    const description = req.body.description !== undefined ? (String(req.body.description).trim() || null) : cur.description;
    const isPublished =
      req.body.is_published !== undefined
        ? (req.body.is_published === false || req.body.is_published === 0 || req.body.is_published === '0' || req.body.is_published === 'false' ? 0 : 1)
        : cur.is_published;

    if (!menuName) {
      return res.status(400).json({ error: 'Edition name cannot be empty.' });
    }

    const [dup] = await pool.query(
      'SELECT id FROM poet_editions WHERE LOWER(menu_name) = LOWER(?) AND id <> ? LIMIT 1',
      [menuName, id]
    );
    if (dup.length) {
      return res.status(409).json({ error: `A poet edition named "${menuName}" already exists.` });
    }

    const yearNum = extractYear(menuName) || extractYear(title) || cur.year;
    await pool.query(
      'UPDATE poet_editions SET menu_name = ?, year = ?, title = ?, description = ?, is_published = ? WHERE id = ?',
      [menuName.slice(0, 120), yearNum, title.slice(0, 180), description, isPublished, id]
    );

    const [updated] = await pool.query('SELECT * FROM poet_editions WHERE id = ? LIMIT 1', [id]);
    return res.json({
      message: `Poet edition "${menuName}" updated.`,
      edition: updated[0]
    });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/poets/editions/:id
router.delete('/editions/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid edition ID.' });
    }

    const [edRows] = await pool.query('SELECT id, menu_name FROM poet_editions WHERE id = ? LIMIT 1', [id]);
    if (!edRows.length) {
      return res.status(404).json({ error: 'Poet edition not found.' });
    }

    const [localFiles] = await pool.query(
      "SELECT file_path FROM poets WHERE edition_id = ? AND storage_type = 'local' AND file_path IS NOT NULL",
      [id]
    );

    await pool.query('DELETE FROM poet_editions WHERE id = ?', [id]);
    localFiles.forEach((f) => removeLocalFile(f.file_path));

    return res.json({ message: `Deleted "${edRows[0].menu_name}" and all its poets.` });
  } catch (err) {
    return next(err);
  }
});

// ==================== POETS CRUD ====================

// GET /api/poets
router.get('/', async (req, res, next) => {
  try {
    const editionId = req.query.edition_id ? Number(req.query.edition_id) : null;
    const q = String(req.query.q || '').trim();

    const where = [];
    const params = [];
    if (editionId && Number.isInteger(editionId)) {
      where.push('p.edition_id = ?');
      params.push(editionId);
    }
    if (q) {
      where.push('(p.name LIKE ? OR p.role LIKE ? OR e.menu_name LIKE ?)');
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [poets] = await pool.query(
      `SELECT
        p.*,
        e.slug AS edition_slug,
        e.menu_name AS edition_name,
        e.year AS edition_year
       FROM poets p
       JOIN poet_editions e ON e.id = p.edition_id
       ${whereSql}
       ORDER BY COALESCE(e.year, 9999) DESC, e.id DESC, p.sort_order ASC, p.id ASC`,
      params
    );

    return res.json({ poets });
  } catch (err) {
    return next(err);
  }
});

// POST /api/poets
router.post('/', upload.single('photo'), async (req, res, next) => {
  const file = req.file || null;
  try {
    const editionId = Number(req.body.edition_id);
    const name = String(req.body.name || '').trim();
    const role = String(req.body.role || '').trim() || null;
    const bio = String(req.body.bio || '').trim() || null;
    const featuredHome =
      req.body.featured_home === true || req.body.featured_home === 'true' || req.body.featured_home === '1' || req.body.featured_home === 1
        ? 1
        : 0;

    if (!Number.isInteger(editionId) || editionId <= 0) {
      if (file) removeLocalFile(toRelativeFilePath(file.path));
      return res.status(400).json({ error: 'Please select a Poet Edition.' });
    }
    if (!name) {
      if (file) removeLocalFile(toRelativeFilePath(file.path));
      return res.status(400).json({ error: 'Poet name is required.' });
    }

    const [edRows] = await pool.query('SELECT id, menu_name FROM poet_editions WHERE id = ? LIMIT 1', [editionId]);
    if (!edRows.length) {
      if (file) removeLocalFile(toRelativeFilePath(file.path));
      return res.status(404).json({ error: 'Selected poet edition not found.' });
    }

    let photoUrl = String(req.body.photo_url || '').trim() || null;
    let storageType = 'external';
    let filePath = null;

    if (file) {
      const moved = moveIntoPoetsFolder(file);
      photoUrl = toPublicUploadPath(moved.path);
      storageType = 'local';
      filePath = toRelativeFilePath(moved.path);
    }

    const [[maxRow]] = await pool.query('SELECT COALESCE(MAX(sort_order), 0) AS m FROM poets WHERE edition_id = ?', [editionId]);
    const sortOrder = req.body.sort_order !== undefined && req.body.sort_order !== ''
      ? Number(req.body.sort_order)
      : Number(maxRow.m || 0) + 1;

    const [r] = await pool.query(
      `INSERT INTO poets (edition_id, name, role, bio, photo_url, storage_type, file_path, featured_home, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [editionId, name.slice(0, 180), role ? role.slice(0, 140) : null, bio, photoUrl, storageType, filePath, featuredHome, sortOrder]
    );

    const [created] = await pool.query(
      `SELECT p.*, e.slug AS edition_slug, e.menu_name AS edition_name
       FROM poets p JOIN poet_editions e ON e.id = p.edition_id
       WHERE p.id = ? LIMIT 1`,
      [r.insertId]
    );

    return res.status(201).json({
      message: `Added "${name}" to ${edRows[0].menu_name}.`,
      poet: created[0]
    });
  } catch (err) {
    if (file) removeLocalFile(toRelativeFilePath(file.path));
    return next(err);
  }
});

// PUT /api/poets/:id
router.put('/:id', upload.single('photo'), async (req, res, next) => {
  const newFile = req.file || null;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      if (newFile) removeLocalFile(toRelativeFilePath(newFile.path));
      return res.status(400).json({ error: 'Invalid poet ID.' });
    }

    const [rows] = await pool.query('SELECT * FROM poets WHERE id = ? LIMIT 1', [id]);
    if (!rows.length) {
      if (newFile) removeLocalFile(toRelativeFilePath(newFile.path));
      return res.status(404).json({ error: 'Poet not found.' });
    }

    const cur = rows[0];
    const editionId = req.body.edition_id ? Number(req.body.edition_id) : cur.edition_id;
    const name = req.body.name !== undefined ? String(req.body.name).trim() : cur.name;
    const role = req.body.role !== undefined ? (String(req.body.role).trim() || null) : cur.role;
    const bio = req.body.bio !== undefined ? (String(req.body.bio).trim() || null) : cur.bio;
    const featuredHome =
      req.body.featured_home !== undefined
        ? (req.body.featured_home === true || req.body.featured_home === 'true' || req.body.featured_home === '1' || req.body.featured_home === 1 ? 1 : 0)
        : cur.featured_home;
    const sortOrder = req.body.sort_order !== undefined && req.body.sort_order !== ''
      ? Number(req.body.sort_order)
      : cur.sort_order;

    if (!name) {
      if (newFile) removeLocalFile(toRelativeFilePath(newFile.path));
      return res.status(400).json({ error: 'Poet name cannot be empty.' });
    }

    let photoUrl = cur.photo_url;
    let storageType = cur.storage_type;
    let filePath = cur.file_path;
    let oldFileToDelete = null;

    if (newFile) {
      const moved = moveIntoPoetsFolder(newFile);
      photoUrl = toPublicUploadPath(moved.path);
      storageType = 'local';
      filePath = toRelativeFilePath(moved.path);
      if (cur.storage_type === 'local' && cur.file_path) oldFileToDelete = cur.file_path;
    } else if (req.body.photo_url !== undefined && String(req.body.photo_url).trim() !== (cur.photo_url || '')) {
      const candidate = String(req.body.photo_url).trim();
      if (candidate) {
        photoUrl = candidate;
        if (cur.storage_type === 'local' && cur.file_path) oldFileToDelete = cur.file_path;
        storageType = 'external';
        filePath = null;
      }
    }

    await pool.query(
      `UPDATE poets
       SET edition_id = ?, name = ?, role = ?, bio = ?, photo_url = ?, storage_type = ?, file_path = ?, featured_home = ?, sort_order = ?
       WHERE id = ?`,
      [editionId, name.slice(0, 180), role ? role.slice(0, 140) : null, bio, photoUrl, storageType, filePath, featuredHome, Number.isFinite(sortOrder) ? sortOrder : cur.sort_order, id]
    );

    if (oldFileToDelete) removeLocalFile(oldFileToDelete);

    const [updated] = await pool.query(
      `SELECT p.*, e.slug AS edition_slug, e.menu_name AS edition_name
       FROM poets p JOIN poet_editions e ON e.id = p.edition_id
       WHERE p.id = ? LIMIT 1`,
      [id]
    );

    return res.json({
      message: `Updated "${name}" successfully.`,
      poet: updated[0]
    });
  } catch (err) {
    if (newFile) removeLocalFile(toRelativeFilePath(newFile.path));
    return next(err);
  }
});

// DELETE /api/poets/:id
router.delete('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid poet ID.' });
    }

    const [rows] = await pool.query('SELECT id, name, storage_type, file_path FROM poets WHERE id = ? LIMIT 1', [id]);
    if (!rows.length) {
      return res.status(404).json({ error: 'Poet not found.' });
    }

    await pool.query('DELETE FROM poets WHERE id = ?', [id]);
    if (rows[0].storage_type === 'local' && rows[0].file_path) {
      removeLocalFile(rows[0].file_path);
    }

    return res.json({ message: `Deleted poet "${rows[0].name}".` });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
