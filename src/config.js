const path = require('path');

require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });

const root = path.resolve(__dirname, '..');
const env = process.env.NODE_ENV || 'development';
const defaultSecret = 'dev-only-insecure-secret-change-me';

const config = {
  root,
  env,
  isProduction: env === 'production',
  port: Number(process.env.PORT) || 3000,
  sessionSecret: process.env.SESSION_SECRET || defaultSecret,
  sessionMaxAgeMs: 8 * 60 * 60 * 1000,
  adminUsername: process.env.ADMIN_USERNAME || 'admin',
  adminPassword: process.env.ADMIN_PASSWORD || 'ChangeMe123!',
  staffUsername: process.env.STAFF_USERNAME || 'staff',
  staffPassword: process.env.STAFF_PASSWORD || 'ChangeMeStaff123!',
  departmentHeadUsername: process.env.DEPARTMENT_HEAD_USERNAME || 'head',
  departmentHeadPassword: process.env.DEPARTMENT_HEAD_PASSWORD || 'head123',
  bfpUsername: process.env.BFP_USERNAME || 'bfp',
  bfpPassword: process.env.BFP_PASSWORD || 'BFP1234567',
  pnpUsername: process.env.PNP_USERNAME || 'pnp',
  pnpPassword: process.env.PNP_PASSWORD || 'PNP1234567',
  marineUsername: process.env.MARINE_USERNAME || 'marine',
  marinePassword: process.env.MARINE_PASSWORD || 'MARINE12345',
  databaseUrl: process.env.DATABASE_URL || '',
  // Only used by scripts/migrate-from-sqlite.js to read the old local database.
  sqlitePath: path.resolve(root, process.env.SQLITE_PATH || 'data/reports.db'),
  supabaseUrl: (process.env.SUPABASE_URL || '').replace(/\/+$/, ''),
  supabaseKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  supabaseBucket: process.env.SUPABASE_BUCKET || 'reports',
};

const missing = [];
if (!config.databaseUrl) missing.push('DATABASE_URL');
if (!config.supabaseUrl) missing.push('SUPABASE_URL');
if (!config.supabaseKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');

if (config.isProduction && config.sessionSecret === defaultSecret) {
  console.error('FATAL: SESSION_SECRET must be set to a strong random value in production.');
  process.exit(1);
}

if (missing.length > 0) {
  console.error(`FATAL: ${missing.join(', ')} must be set. See README.md for the Supabase setup steps.`);
  process.exit(1);
}

module.exports = config;
