require('dotenv').config();
const { initSchemaAndAdmin } = require('./bootstrap');

initSchemaAndAdmin()
  .then(() => {
    console.log('Database initialization & migration complete.');
    process.exit(0);
  })
  .catch((err) => {
    console.error('Failed to initialize MySQL database:', err.message || err.code || err);
    process.exit(1);
  });
