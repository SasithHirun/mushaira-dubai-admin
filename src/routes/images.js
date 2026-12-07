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

// GET /api/images — paginated list of images with optional album_id/year_id, album slug, and search query
router.get('/', async (req, res, next) => {
  try {
    const albumId = req.query.album_id
      ? Number(req.query.album_id)
      : (req.query.year_id ? Number(req.query.year_id) : null);
    const albumSlug = req.query.album ? String(req.query.album).trim() : null;
    const q = String(req.query.q || '').trim();
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(200, Math.max(1, Number(req.query.limit || 48)));
    const offset = (page - 1) * limit;

    const where = [];
    const params = [];

    if (albumId && Number.isInteger(albumId)) {
      where.push('i.year_id = ?');
      params.push(albumId);
    }
    if (albumSlug) {
      where.push('(y.slug = ? OR CAST(y.year AS CHAR) = ?)');
      params.push(albumSlug, albumSlug);
    }
    if (q) {
      where.push('(i.title LIKE ? OR y.menu_name LIKE ? OR y.title LIKE ?)');
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const [[countRow]] = await pool.query(
      `SELECT COUNT(*) AS total
       FROM gallery_images i
       JOIN gallery_years y ON y.id = i.year_id
       ${whereSql}`,
      params
    );

    const [images] = await pool.query(
      `SELECT
        i.id,
        i.year_id,
        i.year_id AS album_id,
        y.slug AS album_slug,
        y.menu_name AS album_name,
        y.year,
        y.title AS album_title,
        i.title,
        i.image_url,
        i.thumb_url,
        i.storage_type,
        i.file_path,
        i.file_size,
        i.sort_order,
        i.created_at,
        i.updated_at
       FROM gallery_images i
       JOIN gallery_years y ON y.id = i.year_id
       ${whereSql}
       ORDER BY COALESCE(y.year, 9999) DESC, y.id DESC, i.sort_order ASC, i.id DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    const total = Number(countRow.total || 0);
    return res.json({
      images,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit))
      }
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/images/upload — upload 1..30 local images to a specific album
router.post('/upload', upload.array('images', 30), async (req, res, next) => {
  const uploadedFiles = req.files || [];
  const conn = await pool.getConnection();
  try {
    if (!uploadedFiles.length) {
      return res.status(400).json({ error: 'Please select at least one image file to upload.' });
    }

    const albumId = Number(req.body.album_id || req.body.year_id);
    if (!Number.isInteger(albumId) || albumId <= 0) {
      uploadedFiles.forEach((f) => removeLocalFile(toRelativeFilePath(f.path)));
      return res.status(400).json({ error: 'Please choose a valid album.' });
    }

    const [albumRows] = await conn.query(
      'SELECT id, slug, menu_name, year FROM gallery_years WHERE id = ? LIMIT 1',
      [albumId]
    );
    if (!albumRows.length) {
      uploadedFiles.forEach((f) => removeLocalFile(toRelativeFilePath(f.path)));
      return res.status(404).json({ error: 'Selected album does not exist.' });
    }

    const album = albumRows[0];
    const [[maxRow]] = await conn.query(
      'SELECT COALESCE(MAX(sort_order), 0) AS max_sort FROM gallery_images WHERE year_id = ?',
      [albumId]
    );
    let nextSort = Number(maxRow.max_sort || 0);

    let customTitles = [];
    if (req.body.titles) {
      try {
        const parsed = JSON.parse(req.body.titles);
        if (Array.isArray(parsed)) customTitles = parsed;
      } catch (_) {}
    }
    const baseTitle = String(req.body.title || '').trim();

    await conn.beginTransaction();

    const inserted = [];
    for (let i = 0; i < uploadedFiles.length; i += 1) {
      const file = ensureFileInAlbumFolder(uploadedFiles[i], album.slug);
      const publicUrl = toPublicUploadPath(file.path);
      const relPath = toRelativeFilePath(file.path);
      nextSort += 1;

      const fallbackName = path
        .basename(file.originalname, path.extname(file.originalname))
        .replace(/[_-]+/g, ' ')
        .trim();

      const photoTitle =
        (customTitles[i] && String(customTitles[i]).trim()) ||
        (baseTitle ? (uploadedFiles.length > 1 ? `${baseTitle} ${i + 1}` : baseTitle) : '') ||
        (fallbackName ? `${album.menu_name} — ${fallbackName}` : `${album.menu_name} — Photo ${nextSort}`);

      const [r] = await conn.query(
        `INSERT INTO gallery_images
          (year_id, title, image_url, thumb_url, storage_type, file_path, file_size, sort_order)
         VALUES (?, ?, ?, ?, 'local', ?, ?, ?)`,
        [albumId, photoTitle.slice(0, 250), publicUrl, publicUrl, relPath, file.size || null, nextSort]
      );

      inserted.push({
        id: r.insertId,
        album_id: albumId,
        year_id: albumId,
        album_slug: album.slug,
        album_name: album.menu_name,
        year: album.year,
        title: photoTitle.slice(0, 250),
        image_url: publicUrl,
        thumb_url: publicUrl,
        storage_type: 'local',
        sort_order: nextSort
      });
    }

    await conn.commit();
    return res.status(201).json({
      message: `Uploaded ${inserted.length} photo${inserted.length === 1 ? '' : 's'} to "${album.menu_name}".`,
      images: inserted
    });
  } catch (err) {
    try { await conn.rollback(); } catch (_) {}
    uploadedFiles.forEach((f) => removeLocalFile(toRelativeFilePath(f.path)));
    return next(err);
  } finally {
    conn.release();
  }
});

// POST /api/images/url — add an image via external URL
router.post('/url', async (req, res, next) => {
  try {
    const albumId = Number(req.body.album_id || req.body.year_id);
    const imageUrl = String(req.body.image_url || '').trim();
    const thumbUrl = String(req.body.thumb_url || '').trim() || imageUrl;
    const title = String(req.body.title || '').trim();

    if (!Number.isInteger(albumId) || albumId <= 0) {
      return res.status(400).json({ error: 'Please select a valid album.' });
    }
    if (!imageUrl || !/^https?:\/\//i.test(imageUrl)) {
      return res.status(400).json({ error: 'Please provide a valid http:// or https:// image URL.' });
    }

    const [albumRows] = await pool.query(
      'SELECT id, menu_name FROM gallery_years WHERE id = ? LIMIT 1',
      [albumId]
    );
    if (!albumRows.length) {
      return res.status(404).json({ error: 'Selected album not found.' });
    }

    const [[maxRow]] = await pool.query(
      'SELECT COALESCE(MAX(sort_order), 0) AS max_sort FROM gallery_images WHERE year_id = ?',
      [albumId]
    );
    const nextSort = Number(maxRow.max_sort || 0) + 1;
    const finalTitle = title || `${albumRows[0].menu_name} — Photo ${nextSort}`;

    const [r] = await pool.query(
      `INSERT INTO gallery_images
        (year_id, title, image_url, thumb_url, storage_type, sort_order)
       VALUES (?, ?, ?, ?, 'external', ?)`,
      [albumId, finalTitle.slice(0, 250), imageUrl, thumbUrl, nextSort]
    );

    const [created] = await pool.query('SELECT * FROM gallery_images WHERE id = ? LIMIT 1', [r.insertId]);
    return res.status(201).json({
      message: `Image added to "${albumRows[0].menu_name}".`,
      image: created[0]
    });
  } catch (err) {
    return next(err);
  }
});

// PUT /api/images/:id — update caption, album, sort order, external URL, or replace image file
router.put('/:id', upload.single('image'), async (req, res, next) => {
  const newFile = req.file || null;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      if (newFile) removeLocalFile(toRelativeFilePath(newFile.path));
      return res.status(400).json({ error: 'Invalid image ID.' });
    }

    const [rows] = await pool.query('SELECT * FROM gallery_images WHERE id = ? LIMIT 1', [id]);
    if (!rows.length) {
      if (newFile) removeLocalFile(toRelativeFilePath(newFile.path));
      return res.status(404).json({ error: 'Image not found.' });
    }

    const current = rows[0];
    const targetAlbumId = (req.body.album_id || req.body.year_id)
      ? Number(req.body.album_id || req.body.year_id)
      : current.year_id;
    const [albumRows] = await pool.query(
      'SELECT id, slug, menu_name, year FROM gallery_years WHERE id = ? LIMIT 1',
      [targetAlbumId]
    );
    if (!albumRows.length) {
      if (newFile) removeLocalFile(toRelativeFilePath(newFile.path));
      return res.status(404).json({ error: 'Target album not found.' });
    }

    const title = req.body.title !== undefined ? String(req.body.title).trim() : current.title;
    const sortOrder = req.body.sort_order !== undefined ? Number(req.body.sort_order) : current.sort_order;

    if (!title) {
      if (newFile) removeLocalFile(toRelativeFilePath(newFile.path));
      return res.status(400).json({ error: 'Image caption/title cannot be empty.' });
    }

    let imageUrl = current.image_url;
    let thumbUrl = current.thumb_url;
    let storageType = current.storage_type;
    let filePath = current.file_path;
    let fileSize = current.file_size;
    let oldLocalFileToDelete = null;

    if (newFile) {
      const moved = ensureFileInAlbumFolder(newFile, albumRows[0].slug);
      imageUrl = toPublicUploadPath(moved.path);
      thumbUrl = imageUrl;
      storageType = 'local';
      filePath = toRelativeFilePath(moved.path);
      fileSize = moved.size || null;
      if (current.storage_type === 'local' && current.file_path) {
        oldLocalFileToDelete = current.file_path;
      }
    } else if (req.body.image_url && String(req.body.image_url).trim() !== current.image_url) {
      const candidate = String(req.body.image_url).trim();
      if (!/^https?:\/\//i.test(candidate)) {
        return res.status(400).json({ error: 'External image URL must start with http:// or https://.' });
      }
      imageUrl = candidate;
      thumbUrl = String(req.body.thumb_url || '').trim() || candidate;
      if (current.storage_type === 'local' && current.file_path) {
        oldLocalFileToDelete = current.file_path;
      }
      storageType = 'external';
      filePath = null;
      fileSize = null;
    }

    await pool.query(
      `UPDATE gallery_images
       SET year_id = ?, title = ?, image_url = ?, thumb_url = ?, storage_type = ?, file_path = ?, file_size = ?, sort_order = ?
       WHERE id = ?`,
      [
        targetAlbumId,
        title.slice(0, 250),
        imageUrl,
        thumbUrl,
        storageType,
        filePath,
        fileSize,
        Number.isFinite(sortOrder) ? sortOrder : current.sort_order,
        id
      ]
    );

    if (oldLocalFileToDelete) {
      removeLocalFile(oldLocalFileToDelete);
    }

    const [updated] = await pool.query(
      `SELECT i.*, y.slug AS album_slug, y.menu_name AS album_name, y.year
       FROM gallery_images i
       JOIN gallery_years y ON y.id = i.year_id
       WHERE i.id = ? LIMIT 1`,
      [id]
    );

    return res.json({
      message: 'Photo updated successfully.',
      image: updated[0]
    });
  } catch (err) {
    if (newFile) removeLocalFile(toRelativeFilePath(newFile.path));
    return next(err);
  }
});

// POST /api/images/bulk-delete — delete multiple selected images
router.post('/bulk-delete', async (req, res, next) => {
  try {
    const rawIds = Array.isArray(req.body.ids) ? req.body.ids : [];
    const ids = rawIds.map(Number).filter((n) => Number.isInteger(n) && n > 0);
    if (!ids.length) {
      return res.status(400).json({ error: 'No valid image IDs provided.' });
    }

    const placeholders = ids.map(() => '?').join(',');
    const [localFiles] = await pool.query(
      `SELECT file_path FROM gallery_images WHERE id IN (${placeholders}) AND storage_type = 'local' AND file_path IS NOT NULL`,
      ids
    );

    const [result] = await pool.query(
      `DELETE FROM gallery_images WHERE id IN (${placeholders})`,
      ids
    );

    localFiles.forEach((row) => removeLocalFile(row.file_path));

    return res.json({
      message: `Deleted ${result.affectedRows} photo${result.affectedRows === 1 ? '' : 's'}.`,
      deletedCount: result.affectedRows
    });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/images/:id — delete a single image
router.delete('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid image ID.' });
    }

    const [rows] = await pool.query(
      'SELECT id, storage_type, file_path FROM gallery_images WHERE id = ? LIMIT 1',
      [id]
    );
    if (!rows.length) {
      return res.status(404).json({ error: 'Image not found.' });
    }

    await pool.query('DELETE FROM gallery_images WHERE id = ?', [id]);

    if (rows[0].storage_type === 'local' && rows[0].file_path) {
      removeLocalFile(rows[0].file_path);
    }

    return res.json({ message: 'Photo deleted successfully.' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
