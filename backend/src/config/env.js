const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const databaseUrl = process.env.DATABASE_URL || '';
const dbType =
  process.env.DB_TYPE ||
  (databaseUrl.startsWith('postgres') ? 'postgres' : 'sqlite');

const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  dbType: dbType.toLowerCase(),
  sqlitePath: process.env.SQLITE_PATH || path.resolve(__dirname, '../../data/chai_khata.db'),
  databaseUrl,
  jwtSecret: process.env.JWT_SECRET || 'chai_khata_fallback_secret',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '30d',
  corsOrigin: process.env.CORS_ORIGIN || '*',
};

module.exports = env;
