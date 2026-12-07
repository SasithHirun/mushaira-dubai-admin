require('dotenv').config();
const { pool } = require('../config/db');
const { seedGalleryIfEmpty } = require('./bootstrap');

seedGalleryIfEmpty()
  .then(async () => {
    await pool.end();
    process.exit(0);
  })
  .catch((err) => {
    console.error('Failed to seed gallery archive:', err.message || err);
    process.exit(1);
  });
