const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

// Automatically uses Railway Volume mount if attached, or UPLOADS_DIR, or local ./uploads
const UPLOADS_ROOT = path.resolve(
  process.env.UPLOADS_DIR
    ? process.env.UPLOADS_DIR
    : (process.env.RAILWAY_VOLUME_MOUNT_PATH
        ? path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH, 'uploads')
        : path.join(__dirname, '..', '..', 'uploads'))
);

fs.mkdirSync(UPLOADS_ROOT, { recursive: true });

const ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif'
]);

const ALLOWED_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

function sanitizeYearFolder(raw) {
  const clean = String(raw || 'general').replace(/[^0-9a-zA-Z_-]/g, '');
  return clean || 'general';
}

const storage = multer.diskStorage({
  destination(req, file, cb) {
    const folder = sanitizeYearFolder(req.uploadYearFolder || req.body.year || req.params.year || 'general');
    const dir = path.join(UPLOADS_ROOT, folder);
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename(req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
    const safeExt = ALLOWED_EXT.has(ext) ? ext : '.jpg';
    const base = path
      .basename(file.originalname, ext)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'photo';
    const stamp = Date.now();
    const rand = crypto.randomBytes(3).toString('hex');
    cb(null, `${base}-${stamp}-${rand}${safeExt}`);
  }
});

function fileFilter(req, file, cb) {
  const ext = path.extname(file.originalname).toLowerCase();
  if (ALLOWED_MIME.has(file.mimetype) && ALLOWED_EXT.has(ext)) {
    cb(null, true);
  } else {
    cb(new Error('Only JPG, JPEG, PNG, WEBP, and GIF image files are allowed.'));
  }
}

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB per image
    files: 30
  }
});

function toPublicUploadPath(absPath) {
  const rel = path.relative(UPLOADS_ROOT, absPath).split(path.sep).join('/');
  return `/uploads/${rel}`;
}

function toRelativeFilePath(absPath) {
  return path.relative(UPLOADS_ROOT, absPath).split(path.sep).join('/');
}

function removeLocalFile(relativePath) {
  if (!relativePath) return;
  const full = path.resolve(UPLOADS_ROOT, relativePath);
  if (!full.startsWith(UPLOADS_ROOT)) return;
  try {
    if (fs.existsSync(full)) {
      fs.unlinkSync(full);
    }
  } catch (err) {
    console.warn('Could not delete file:', full, err.message);
  }
}

module.exports = {
  UPLOADS_ROOT,
  upload,
  sanitizeYearFolder,
  toPublicUploadPath,
  toRelativeFilePath,
  removeLocalFile
};
