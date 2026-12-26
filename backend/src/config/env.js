const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

let netlifyDbUrl = '';
try {
  // @netlify/database provides NETLIFY_DB_URL via Netlify runtime context
  const { getConnectionString } = require('@netlify/database');
  netlifyDbUrl = getConnectionString() || '';
} catch {
  netlifyDbUrl = '';
}

const databaseUrl =
  process.env.DATABASE_URL ||
  process.env.NETLIFY_DB_URL ||
  process.env.NETLIFY_DATABASE_URL ||
  netlifyDbUrl ||
  '';
const dbType =
  databaseUrl
    ? (process.env.DB_TYPE || (databaseUrl.startsWith('postgres') ? 'postgres' : 'sqlite'))
    : 'sqlite';

const isServerless = Boolean(process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME);
const defaultSqlitePath = isServerless
  ? '/tmp/chai_khata.db'
  : path.resolve(__dirname, '../../data/chai_khata.db');

const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  dbType: dbType.toLowerCase(),
  sqlitePath: process.env.SQLITE_PATH || defaultSqlitePath,
  databaseUrl,
  jwtSecret: process.env.JWT_SECRET || 'chai_khata_fallback_secret',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '30d',
  corsOrigin: process.env.CORS_ORIGIN || '*',
};

module.exports = env;
