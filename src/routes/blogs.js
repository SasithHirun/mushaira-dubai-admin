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
    .slice(0, 120) || 'blog-post';
}

async function uniqueBlogSlug(conn, baseText, excludeId = null) {
  const base = slugify(baseText);
  let candidate = base;
  let counter = 2;
  while (true) {
    const params = excludeId ? [candidate, excludeId] : [candidate];
    const sql = excludeId
      ? 'SELECT id FROM blogs WHERE slug = ? AND id <> ? LIMIT 1'
      : 'SELECT id FROM blogs WHERE slug = ? LIMIT 1';
    const [rows] = await conn.query(sql, params);
    if (!rows.length) return candidate;
    candidate = `${base}-${counter}`;
    counter += 1;
  }
}

function moveIntoBlogsFolder(file) {
  const targetDir = path.join(UPLOADS_ROOT, 'blogs');
  fs.mkdirSync(targetDir, { recursive: true });
  const targetPath = path.join(targetDir, path.basename(file.path));
  if (path.resolve(file.path) !== path.resolve(targetPath)) {
    fs.renameSync(file.path, targetPath);
    file.path = targetPath;
  }
  return file;
}

function formatShortDate(fullDateStr) {
  const s = String(fullDateStr || '').trim();
  const m = s.match(/^(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})$/);
  if (m) return `${m[1].padStart(2, '0')} ${m[2].slice(0, 3)} ${m[3]}`;
  return s.slice(0, 24) || 'Recent';
}

function parseBodyToSections(bodyText) {
  const raw = String(bodyText || '').trim();
  if (!raw) return [];
  const blocks = raw.split(/\r?\n\s*\r?\n/).map((b) => b.trim()).filter(Boolean);
  const sections = [];
  let current = { heading: '', paragraphs: [] };
  blocks.forEach((blk) => {
    if (blk.startsWith('## ')) {
      if (current.heading || current.paragraphs.length) sections.push(current);
      current = { heading: blk.slice(3).trim(), paragraphs: [] };
    } else {
      current.paragraphs.push(blk.replace(/\r?\n/g, ' '));
    }
  });
  if (current.heading || current.paragraphs.length) sections.push(current);
  return sections;
}

function sectionsToBodyText(sections) {
  if (!Array.isArray(sections)) return '';
  return sections
    .map((sec) => {
      const parts = [];
      if (sec.heading) parts.push(`## ${sec.heading}`);
      (sec.paragraphs || []).forEach((p) => parts.push(p));
      return parts.join('\n\n');
    })
    .filter(Boolean)
    .join('\n\n');
}

function hydrateBlogRow(row) {
  let content = { sections: [], quote: '', quoteBy: '', highlights: [], tags: [] };
  if (row.content_json) {
    try {
      const parsed = JSON.parse(row.content_json);
      if (parsed && typeof parsed === 'object') content = { ...content, ...parsed };
    } catch (_) {}
  }
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    category: row.category,
    author: row.author,
    published_date: row.published_date,
    short_date: row.short_date,
    read_time: row.read_time,
    cover_url: row.cover_url,
    storage_type: row.storage_type,
    caption: row.caption,
    excerpt: row.excerpt,
    lead: row.lead,
    sections: content.sections || [],
    body_text: sectionsToBodyText(content.sections || []),
    quote: content.quote || '',
    quote_by: content.quoteBy || '',
    highlights: content.highlights || [],
    tags: content.tags || [],
    is_published: Boolean(row.is_published),
    featured_home: Boolean(row.featured_home),
    sort_order: row.sort_order,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

// GET /api/blogs
router.get('/', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const category = String(req.query.category || '').trim();

    const where = [];
    const params = [];
    if (q) {
      where.push('(title LIKE ? OR excerpt LIKE ? OR category LIKE ? OR author LIKE ?)');
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (category && category !== 'all') {
      where.push('category = ?');
      params.push(category);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [rows] = await pool.query(
      `SELECT * FROM blogs ${whereSql} ORDER BY sort_order ASC, id DESC`,
      params
    );

    const [[stats]] = await pool.query(`
      SELECT
        (SELECT COUNT(*) FROM blogs) AS total_blogs,
        (SELECT COUNT(*) FROM blogs WHERE is_published = 1) AS published_blogs,
        (SELECT COUNT(*) FROM blogs WHERE featured_home = 1 AND is_published = 1) AS featured_blogs
    `);

    return res.json({
      blogs: rows.map(hydrateBlogRow),
      stats
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/blogs/:id
router.get('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid blog ID.' });
    }
    const [rows] = await pool.query('SELECT * FROM blogs WHERE id = ? LIMIT 1', [id]);
    if (!rows.length) return res.status(404).json({ error: 'Blog post not found.' });
    return res.json({ blog: hydrateBlogRow(rows[0]) });
  } catch (err) {
    return next(err);
  }
});

// POST /api/blogs
router.post('/', upload.single('cover'), async (req, res, next) => {
  const file = req.file || null;
  try {
    const title = String(req.body.title || '').trim();
    const category = String(req.body.category || 'Event Highlights').trim();
    const author = String(req.body.author || 'Editorial Desk').trim();
    const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
    const publishedDate = String(req.body.published_date || today).trim();
    const shortDate = String(req.body.short_date || formatShortDate(publishedDate)).trim();
    const readTime = String(req.body.read_time || '5 min read').trim();
    const caption = String(req.body.caption || '').trim() || null;
    const excerpt = String(req.body.excerpt || '').trim();
    const lead = String(req.body.lead || '').trim() || excerpt;

    if (!title) {
      if (file) removeLocalFile(toRelativeFilePath(file.path));
      return res.status(400).json({ error: 'Blog title is required.' });
    }
    if (!excerpt) {
      if (file) removeLocalFile(toRelativeFilePath(file.path));
      return res.status(400).json({ error: 'Short summary / excerpt is required.' });
    }

    let coverUrl = String(req.body.cover_url || '').trim() || null;
    let storageType = 'external';
    let filePath = null;
    if (file) {
      const moved = moveIntoBlogsFolder(file);
      coverUrl = toPublicUploadPath(moved.path);
      storageType = 'local';
      filePath = toRelativeFilePath(moved.path);
    }

    const sections = req.body.sections_json
      ? JSON.parse(req.body.sections_json)
      : parseBodyToSections(req.body.body_text || req.body.body || '');

    const highlights = Array.isArray(req.body.highlights)
      ? req.body.highlights
      : String(req.body.highlights || '')
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean);

    const tags = Array.isArray(req.body.tags)
      ? req.body.tags
      : String(req.body.tags || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

    const contentJson = JSON.stringify({
      sections,
      quote: String(req.body.quote || '').trim(),
      quoteBy: String(req.body.quote_by || '').trim(),
      highlights,
      tags
    });

    const isPublished =
      req.body.is_published === false || req.body.is_published === 0 || req.body.is_published === '0' || req.body.is_published === 'false'
        ? 0
        : 1;
    const featuredHome =
      req.body.featured_home === true || req.body.featured_home === 1 || req.body.featured_home === '1' || req.body.featured_home === 'true'
        ? 1
        : 0;

    const slug = await uniqueBlogSlug(pool, req.body.slug || title);
    const sortOrder = req.body.sort_order !== undefined && req.body.sort_order !== '' ? Number(req.body.sort_order) : 0;

    const [r] = await pool.query(
      `INSERT INTO blogs
        (slug, title, category, author, published_date, short_date, read_time, cover_url, storage_type, file_path, caption, excerpt, lead, content_json, is_published, featured_home, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        slug,
        title.slice(0, 240),
        category.slice(0, 80),
        author.slice(0, 120),
        publishedDate.slice(0, 60),
        shortDate.slice(0, 30),
        readTime.slice(0, 30),
        coverUrl,
        storageType,
        filePath,
        caption ? caption.slice(0, 320) : null,
        excerpt,
        lead,
        contentJson,
        isPublished,
        featuredHome,
        Number.isFinite(sortOrder) ? sortOrder : 0
      ]
    );

    const [created] = await pool.query('SELECT * FROM blogs WHERE id = ? LIMIT 1', [r.insertId]);
    return res.status(201).json({
      message: `Blog "${title}" published successfully.`,
      blog: hydrateBlogRow(created[0])
    });
  } catch (err) {
    if (file) removeLocalFile(toRelativeFilePath(file.path));
    return next(err);
  }
});

// PUT /api/blogs/:id
router.put('/:id', upload.single('cover'), async (req, res, next) => {
  const newFile = req.file || null;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      if (newFile) removeLocalFile(toRelativeFilePath(newFile.path));
      return res.status(400).json({ error: 'Invalid blog ID.' });
    }

    const [rows] = await pool.query('SELECT * FROM blogs WHERE id = ? LIMIT 1', [id]);
    if (!rows.length) {
      if (newFile) removeLocalFile(toRelativeFilePath(newFile.path));
      return res.status(404).json({ error: 'Blog post not found.' });
    }

    const cur = hydrateBlogRow(rows[0]);
    const rawCur = rows[0];

    const title = req.body.title !== undefined ? String(req.body.title).trim() : cur.title;
    const category = req.body.category !== undefined ? String(req.body.category).trim() : cur.category;
    const author = req.body.author !== undefined ? String(req.body.author).trim() : cur.author;
    const publishedDate = req.body.published_date !== undefined ? String(req.body.published_date).trim() : cur.published_date;
    const shortDate =
      req.body.short_date !== undefined && String(req.body.short_date).trim()
        ? String(req.body.short_date).trim()
        : formatShortDate(publishedDate);
    const readTime = req.body.read_time !== undefined ? String(req.body.read_time).trim() : cur.read_time;
    const caption = req.body.caption !== undefined ? (String(req.body.caption).trim() || null) : cur.caption;
    const excerpt = req.body.excerpt !== undefined ? String(req.body.excerpt).trim() : cur.excerpt;
    const lead = req.body.lead !== undefined ? String(req.body.lead).trim() : cur.lead;

    if (!title) {
      if (newFile) removeLocalFile(toRelativeFilePath(newFile.path));
      return res.status(400).json({ error: 'Blog title cannot be empty.' });
    }

    const sections =
      req.body.body_text !== undefined || req.body.body !== undefined
        ? parseBodyToSections(req.body.body_text !== undefined ? req.body.body_text : req.body.body)
        : cur.sections;

    const highlights =
      req.body.highlights !== undefined
        ? (Array.isArray(req.body.highlights)
            ? req.body.highlights
            : String(req.body.highlights).split(/\r?\n/).map((s) => s.trim()).filter(Boolean))
        : cur.highlights;

    const tags =
      req.body.tags !== undefined
        ? (Array.isArray(req.body.tags)
            ? req.body.tags
            : String(req.body.tags).split(',').map((s) => s.trim()).filter(Boolean))
        : cur.tags;

    const contentJson = JSON.stringify({
      sections,
      quote: req.body.quote !== undefined ? String(req.body.quote).trim() : cur.quote,
      quoteBy: req.body.quote_by !== undefined ? String(req.body.quote_by).trim() : cur.quote_by,
      highlights,
      tags
    });

    const isPublished =
      req.body.is_published !== undefined
        ? (req.body.is_published === false || req.body.is_published === 0 || req.body.is_published === '0' || req.body.is_published === 'false' ? 0 : 1)
        : rawCur.is_published;
    const featuredHome =
      req.body.featured_home !== undefined
        ? (req.body.featured_home === true || req.body.featured_home === 1 || req.body.featured_home === '1' || req.body.featured_home === 'true' ? 1 : 0)
        : rawCur.featured_home;
    const sortOrder =
      req.body.sort_order !== undefined && req.body.sort_order !== ''
        ? Number(req.body.sort_order)
        : rawCur.sort_order;

    let coverUrl = rawCur.cover_url;
    let storageType = rawCur.storage_type;
    let filePath = rawCur.file_path;
    let oldFileToDelete = null;

    if (newFile) {
      const moved = moveIntoBlogsFolder(newFile);
      coverUrl = toPublicUploadPath(moved.path);
      storageType = 'local';
      filePath = toRelativeFilePath(moved.path);
      if (rawCur.storage_type === 'local' && rawCur.file_path) oldFileToDelete = rawCur.file_path;
    } else if (req.body.cover_url !== undefined && String(req.body.cover_url).trim() && String(req.body.cover_url).trim() !== (rawCur.cover_url || '')) {
      coverUrl = String(req.body.cover_url).trim();
      if (rawCur.storage_type === 'local' && rawCur.file_path) oldFileToDelete = rawCur.file_path;
      storageType = 'external';
      filePath = null;
    }

    await pool.query(
      `UPDATE blogs
       SET title = ?, category = ?, author = ?, published_date = ?, short_date = ?, read_time = ?,
           cover_url = ?, storage_type = ?, file_path = ?, caption = ?, excerpt = ?, lead = ?,
           content_json = ?, is_published = ?, featured_home = ?, sort_order = ?
       WHERE id = ?`,
      [
        title.slice(0, 240),
        category.slice(0, 80),
        author.slice(0, 120),
        publishedDate.slice(0, 60),
        shortDate.slice(0, 30),
        readTime.slice(0, 30),
        coverUrl,
        storageType,
        filePath,
        caption ? caption.slice(0, 320) : null,
        excerpt,
        lead,
        contentJson,
        isPublished,
        featuredHome,
        Number.isFinite(sortOrder) ? sortOrder : rawCur.sort_order,
        id
      ]
    );

    if (oldFileToDelete) removeLocalFile(oldFileToDelete);

    const [updated] = await pool.query('SELECT * FROM blogs WHERE id = ? LIMIT 1', [id]);
    return res.json({
      message: `Blog "${title}" updated successfully.`,
      blog: hydrateBlogRow(updated[0])
    });
  } catch (err) {
    if (newFile) removeLocalFile(toRelativeFilePath(newFile.path));
    return next(err);
  }
});

// DELETE /api/blogs/:id
router.delete('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid blog ID.' });
    }

    const [rows] = await pool.query('SELECT id, title, storage_type, file_path FROM blogs WHERE id = ? LIMIT 1', [id]);
    if (!rows.length) {
      return res.status(404).json({ error: 'Blog post not found.' });
    }

    await pool.query('DELETE FROM blogs WHERE id = ?', [id]);
    if (rows[0].storage_type === 'local' && rows[0].file_path) {
      removeLocalFile(rows[0].file_path);
    }

    return res.json({ message: `Deleted blog "${rows[0].title}".` });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
