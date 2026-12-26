let cachedHandler = null;

exports.handler = async (event, context) => {
  if (!process.env.DATABASE_URL && !process.env.NETLIFY_DB_URL) {
    try {
      const { getConnectionString } = require('@netlify/database');
      const conn = getConnectionString();
      if (conn) {
        process.env.NETLIFY_DB_URL = conn;
      }
    } catch {
      // Ignore if @netlify/database is not configured
    }
  }

  if (!cachedHandler) {
    cachedHandler = require('../../backend/src/serverless');
  }

  return cachedHandler(event, context);
};
