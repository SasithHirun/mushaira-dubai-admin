require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const multer = require('multer');

const { testConnection, resolveDbParams } = require('./src/config/db');
const { UPLOADS_ROOT } = require('./src/config/upload');
const { ensureDatabaseReady } = require('./src/db/bootstrap');

const authRoutes = require('./src/routes/auth');
const yearsRoutes = require('./src/routes/years');
const imagesRoutes = require('./src/routes/images');
const poetsRoutes = require('./src/routes/poets');
const blogsRoutes = require('./src/routes/blogs');
const publicRoutes = require('./src/routes/public');

const app = express();
const PORT = Number(process.env.PORT || 4000);

// Required behind Railway / reverse proxy so req.protocol & secure cookies resolve to https
app.set('trust proxy', 1);

const corsOrigin = process.env.CORS_ORIGIN || '*';
app.use(
  cors({
    origin: corsOrigin === '*' ? true : corsOrigin.split(',').map((s) => s.trim()),
    credentials: true
  })
);
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));
app.use(cookieParser());

// Serve uploaded gallery, poet, and blog images (persisted on Railway Volume if attached)
app.use(
  '/uploads',
  (req, res, next) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Access-Control-Allow-Origin', '*');
    next();
  },
  express.static(UPLOADS_ROOT, {
    maxAge: '1h',
    etag: true
  })
);

let bootstrapState = 'initializing';
let bootstrapError = null;

// Health check (used by Railway healthcheck)
app.get('/api/health', async (req, res) => {
  try {
    await testConnection();
    res.json({
      status: 'ok',
      database: 'connected',
      bootstrap: bootstrapState,
      uploadsDir: UPLOADS_ROOT,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    res.status(503).json({
      status: 'degraded',
      database: 'disconnected',
      bootstrap: bootstrapState,
      error: bootstrapError || err.message
    });
  }
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/albums', yearsRoutes);
app.use('/api/years', yearsRoutes);
app.use('/api/images', imagesRoutes);
app.use('/api/poets', poetsRoutes);
app.use('/api/blogs', blogsRoutes);
app.use('/api/public', publicRoutes);

// Static Admin Portal UI mounted at /admin
const ADMIN_DIR = path.join(__dirname, 'public');
const SITE_DIR = path.join(__dirname, 'site');

app.get('/login', (req, res) => {
  res.redirect(302, '/admin/login');
});

app.get(['/admin/login', '/admin/login.html'], (req, res) => {
  res.sendFile(path.join(ADMIN_DIR, 'login.html'));
});

app.get(['/admin', '/admin/'], (req, res) => {
  res.sendFile(path.join(ADMIN_DIR, 'index.html'));
});

app.use('/admin', express.static(ADMIN_DIR, { redirect: false }));

app.get('/admin/*', (req, res) => {
  res.sendFile(path.join(ADMIN_DIR, 'index.html'));
});

// Public Website mounted at /
app.use(express.static(SITE_DIR));

app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API endpoint not found.' });
  }
  return res.sendFile(path.join(SITE_DIR, 'index.html'));
});

// Centralized Error Handler
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'Each image file must be 10 MB or smaller.' });
    }
    if (err.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({ error: 'You can upload up to 30 images per batch.' });
    }
    return res.status(400).json({ error: err.message });
  }
  if (err && err.message && err.message.includes('Only JPG')) {
    return res.status(400).json({ error: err.message });
  }
  if (err && err.code === 'ECONNREFUSED') {
    return res.status(503).json({
      error: 'Cannot connect to MySQL database. Verify your Railway MySQL variables or local MySQL service.'
    });
  }
  console.error('[Server Error]', err);
  return res.status(500).json({
    error: process.env.NODE_ENV === 'production' ? 'Internal server error.' : (err.message || 'Internal server error.')
  });
});

async function start() {
  const dbInfo = resolveDbParams();
  console.log(`Starting Mushaira Dubai Admin Portal...`);
  console.log(`MySQL target: ${dbInfo.host}:${dbInfo.port}/${dbInfo.database}`);
  console.log(`Uploads directory: ${UPLOADS_ROOT}`);

  if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
    console.warn('[Security Warning] JWT_SECRET is not set. Set a strong JWT_SECRET in Railway Variables.');
  }

  if (String(process.env.AUTO_INIT_DB || 'true').toLowerCase() !== 'false') {
    try {
      await ensureDatabaseReady();
      bootstrapState = 'ready';
    } catch (err) {
      bootstrapState = 'failed';
      bootstrapError = err.message || String(err);
      console.error('[Bootstrap Error]', bootstrapError);
    }
  } else {
    bootstrapState = 'skipped';
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`\nMushaira Dubai Website & Admin Portal listening on 0.0.0.0:${PORT}`);
    console.log(`Website:      /`);
    console.log(`Admin Portal: /admin`);
    console.log(`Admin Login:  /admin/login`);
    console.log(`Health check: /api/health`);
    console.log(`Public API:   /api/public/gallery\n`);
  });
}

start();
