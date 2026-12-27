const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

let netlifyDbUrl = '';
try {
  const { getConnectionString } = require('@netlify/database');
  netlifyDbUrl = getConnectionString() || '';
} catch {
  netlifyDbUrl = '';
}

const isTestEnv =
  process.env.NODE_ENV === 'test' ||
  process.argv.some((arg) => arg.includes('--test'));

const isServerless = Boolean(
  process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME
);
const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = (nodeEnv === 'production' || isServerless) && !isTestEnv;

const databaseUrl =
  process.env.DATABASE_URL ||
  process.env.NETLIFY_DB_URL ||
  process.env.NETLIFY_DATABASE_URL ||
  netlifyDbUrl ||
  '';

const explicitDbType = (process.env.DB_TYPE || '').toLowerCase();
const dbType = isProduction
  ? explicitDbType || 'postgres'
  : explicitDbType || (databaseUrl.startsWith('postgres') ? 'postgres' : 'sqlite');

const jwtSecret = process.env.JWT_SECRET || 'chai_khata_dev_only_secret';

/**
 * Validate production configuration so serverless/production deployments
 * never silently fall back to ephemeral /tmp SQLite or insecure secrets.
 */
function validateProductionConfig(overrides = {}) {
  const prod = overrides.isProduction ?? isProduction;
  const type = (overrides.dbType ?? dbType).toLowerCase();
  const url = overrides.databaseUrl ?? databaseUrl;
  const secret = overrides.jwtSecret ?? jwtSecret;

  if (!prod) return;

  if (type !== 'postgres' || !url || !url.startsWith('postgres')) {
    throw new Error(
      'Production/serverless deployment requires a valid PostgreSQL DATABASE_URL (temporary SQLite fallback is disabled in production).'
    );
  }
  if (!secret || secret === 'chai_khata_dev_only_secret' || secret === 'chai_khata_fallback_secret' || secret.length < 16) {
    throw new Error(
      'Production deployment requires a strong JWT_SECRET (at least 16 characters).'
    );
  }
}

const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv,
  isProduction,
  isServerless,
  isTestEnv,
  dbType,
  sqlitePath:
    process.env.SQLITE_PATH ||
    path.resolve(__dirname, '../../data/chai_khata.db'),
  databaseUrl,
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  corsOrigin: process.env.CORS_ORIGIN || '*',
  backupEncryptionKey: process.env.BACKUP_ENCRYPTION_KEY || '',
  validateProductionConfig,
};

module.exports = env;
