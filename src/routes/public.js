const express = require('express');
const { pool } = require('../config/db');

const router = express.Router();

// Ensure live CRUD edits are never served stale from browser cache
router.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

function resolveUrl(req, url) {
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = req.get('host');
  return `${proto}://${host}${url.startsWith('/') ? '' : '/'}${url}`;
}

async function listPublishedAlbums(req) {
  const [rows] = await pool.query(`
    SELECT
      y.id,
      y.slug,
      y.menu_name,
      y.year,
      y.title,
      y.description,
      y.archive_gid,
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
    WHERE y.is_published = 1
    GROUP BY y.id
    ORDER BY COALESCE(y.year, 9999) DESC, y.id DESC
  `);

  return rows.map((y) => ({
    id: y.id,
    slug: y.slug,
    menu_name: y.menu_name,
    year: y.year,
    title: y.title,
    description: y.description,
    archive_gid: y.archive_gid,
    image_count: Number(y.image_count || 0),
    cover_image: resolveUrl(req, y.cover_image)
  }));
}

// GET /api/public/gallery/albums & /api/public/gallery/years — lightweight published albums list for header menus
router.get(['/gallery/albums', '/gallery/years'], async (req, res, next) => {
  try {
    const albums = await listPublishedAlbums(req);
    return res.json({ albums, years: albums });
  } catch (err) {
    return next(err);
  }
});

// GET /api/public/gallery — published albums + photos (supports optional ?album=<slug> or ?year=<slug-or-year>)
router.get('/gallery', async (req, res, next) => {
  try {
    const filterKey = String(req.query.album || req.query.year || '').trim();
    const albums = await listPublishedAlbums(req);

    const params = [];
    let filterClause = '';
    if (filterKey) {
      filterClause = 'AND (y.slug = ? OR CAST(y.year AS CHAR) = ?)';
      params.push(filterKey, filterKey);
    }

    const [rows] = await pool.query(
      `SELECT
        i.id,
        y.id AS album_id,
        y.slug AS album_slug,
        y.menu_name AS album_name,
        y.year,
        i.title,
        i.image_url,
        i.thumb_url,
        i.storage_type,
        i.sort_order
       FROM gallery_images i
       JOIN gallery_years y ON y.id = i.year_id
       WHERE y.is_published = 1 ${filterClause}
       ORDER BY COALESCE(y.year, 9999) DESC, y.id DESC, i.sort_order ASC, i.id ASC`,
      params
    );

    const photos = rows.map((r) => ({
      id: r.id,
      album_id: r.album_id,
      album_slug: r.album_slug,
      album_name: r.album_name,
      year: r.year,
      title: r.title,
      thumb: resolveUrl(req, r.thumb_url || r.image_url),
      full: resolveUrl(req, r.image_url),
      storage_type: r.storage_type
    }));

    return res.json({ albums, years: albums, photos });
  } catch (err) {
    return next(err);
  }
});

// GET /api/public/gallery/:key — single published album by slug or year
router.get('/gallery/:key', async (req, res, next) => {
  try {
    const key = String(req.params.key || '').trim();
    if (!key) {
      return res.status(400).json({ error: 'Invalid album identifier.' });
    }

    const [albumRows] = await pool.query(
      `SELECT id, slug, menu_name, year, title, description, archive_gid
       FROM gallery_years
       WHERE is_published = 1 AND (slug = ? OR CAST(year AS CHAR) = ?)
       LIMIT 1`,
      [key, key]
    );
    if (!albumRows.length) {
      return res.status(404).json({ error: 'Album not found.' });
    }

    const album = albumRows[0];
    const [rows] = await pool.query(
      `SELECT id, title, image_url, thumb_url, storage_type, sort_order
       FROM gallery_images
       WHERE year_id = ?
       ORDER BY sort_order ASC, id ASC`,
      [album.id]
    );

    return res.json({
      album,
      year: album,
      photos: rows.map((r) => ({
        id: r.id,
        album_id: album.id,
        album_slug: album.slug,
        album_name: album.menu_name,
        year: album.year,
        title: r.title,
        thumb: resolveUrl(req, r.thumb_url || r.image_url),
        full: resolveUrl(req, r.image_url),
        storage_type: r.storage_type
      }))
    });
  } catch (err) {
    return next(err);
  }
});

// ==================== PUBLIC POETS API ====================
// GET /api/public/poets — all published poet editions + nested poets + featured homepage poets
router.get('/poets', async (req, res, next) => {
  try {
    const [edRows] = await pool.query(`
      SELECT id, slug, menu_name, year, title, description
      FROM poet_editions
      WHERE is_published = 1
      ORDER BY COALESCE(year, 9999) DESC, id DESC
    `);

    const [poetRows] = await pool.query(`
      SELECT
        p.id,
        p.edition_id,
        e.slug AS edition_slug,
        e.menu_name AS edition_name,
        e.year AS edition_year,
        p.name,
        p.role,
        p.bio,
        p.photo_url,
        p.featured_home,
        p.sort_order
      FROM poets p
      JOIN poet_editions e ON e.id = p.edition_id
      WHERE e.is_published = 1
      ORDER BY COALESCE(e.year, 9999) DESC, e.id DESC, p.sort_order ASC, p.id ASC
    `);

    const byEdition = {};
    const featured = [];
    poetRows.forEach((p) => {
      const obj = {
        id: p.id,
        name: p.name,
        role: p.role || '',
        bio: p.bio || '',
        photo: resolveUrl(req, p.photo_url),
        edition_slug: p.edition_slug,
        edition_name: p.edition_name,
        year: p.edition_year,
        featured_home: Boolean(p.featured_home)
      };
      if (!byEdition[p.edition_id]) byEdition[p.edition_id] = [];
      byEdition[p.edition_id].push(obj);
      if (p.featured_home) featured.push(obj);
    });

    const editions = edRows.map((e) => ({
      id: e.id,
      slug: e.slug,
      menu_name: e.menu_name,
      year: e.year,
      title: e.title,
      description: e.description || '',
      poets: byEdition[e.id] || []
    }));

    return res.json({ editions, featured });
  } catch (err) {
    return next(err);
  }
});

// ==================== PUBLIC BLOGS API ====================
function formatPublicBlog(req, row) {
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
    date: row.published_date,
    shortDate: row.short_date,
    readTime: row.read_time,
    image: resolveUrl(req, row.cover_url),
    caption: row.caption || '',
    excerpt: row.excerpt,
    lead: row.lead || row.excerpt,
    sections: content.sections || [],
    quote: content.quote || '',
    quoteBy: content.quoteBy || '',
    highlights: content.highlights || [],
    tags: content.tags || [],
    featured_home: Boolean(row.featured_home)
  };
}

// GET /api/public/blogs
router.get('/blogs', async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      'SELECT * FROM blogs WHERE is_published = 1 ORDER BY sort_order ASC, id DESC'
    );
    const blogs = rows.map((r) => formatPublicBlog(req, r));
    const featured = blogs.filter((b) => b.featured_home);
    return res.json({
      blogs,
      featured: (featured.length ? featured : blogs).slice(0, 3)
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/public/blogs/:key
router.get('/blogs/:key', async (req, res, next) => {
  try {
    const key = String(req.params.key || '').trim();
    const numId = /^\d+$/.test(key) ? Number(key) : -1;
    const [rows] = await pool.query(
      'SELECT * FROM blogs WHERE is_published = 1 AND (id = ? OR slug = ?) LIMIT 1',
      [numId, key]
    );
    if (!rows.length) return res.status(404).json({ error: 'Blog post not found.' });
    return res.json({ blog: formatPublicBlog(req, rows[0]) });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
