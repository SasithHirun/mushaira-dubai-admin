require('dotenv').config();
const { pool } = require('../config/db');
const { seedPoetsIfEmpty, seedBlogsIfEmpty } = require('./bootstrap');

async function run() {
  await seedPoetsIfEmpty();
  await seedBlogsIfEmpty();
  await pool.end();
}

run().catch((err) => {
  console.error('Failed to seed poets and blogs:', err.message || err);
  process.exit(1);
});
