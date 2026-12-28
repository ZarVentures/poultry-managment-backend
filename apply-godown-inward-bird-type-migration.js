/**
 * Additive bird_type on godown_inward_entries.
 *   node apply-godown-inward-bird-type-migration.js
 */
const { Client } = require('pg');
const fs = require('fs');
const path = require('path');

require('dotenv').config();
require('dotenv').config({ path: path.join(__dirname, '.env.local'), override: true });
require('dotenv').config({ path: path.join(__dirname, '.env.staging'), override: false });

async function applyMigration() {
  const config = process.env.DATABASE_URL
    ? {
        connectionString: process.env.DATABASE_URL,
        ssl: process.env.DB_SSL === 'true' || process.env.DB_HOST?.includes('rds.amazonaws.com')
          ? { rejectUnauthorized: false }
          : undefined,
      }
    : {
        host: process.env.DB_HOST || 'localhost',
        port: parseInt(process.env.DB_PORT || '5432', 10),
        database: process.env.DB_NAME || 'poultry_management',
        user: process.env.DB_USERNAME || process.env.DB_USER || 'postgres',
        password: process.env.DB_PASSWORD || 'postgres',
      };

  const client = new Client(config);
  const sql = fs.readFileSync(
    path.join(__dirname, 'src', 'migrations', '007_godown_inward_bird_type.sql'),
    'utf8',
  );

  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('COMMIT');
    console.log('Applied src/migrations/007_godown_inward_bird_type.sql');
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Migration failed', error);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}

applyMigration();
