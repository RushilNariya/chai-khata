try {
  const { getConnectionString } = require('@netlify/database');
  const conn = getConnectionString();
  if (conn && !process.env.DATABASE_URL) {
    process.env.NETLIFY_DB_URL = conn;
  }
} catch {
  // Fallback to DATABASE_URL or SQLite if NETLIFY_DB_URL is unavailable
}

const handler = require('../../backend/src/serverless');

exports.handler = handler;
