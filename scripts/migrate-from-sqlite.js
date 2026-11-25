// Copies the old local SQLite database (data/reports.db) into Supabase.
// Re-runnable: existing rows keep their ids and are skipped.
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');
const config = require('../src/config');
const { ensureSchema, pool } = require('../src/db');

const TABLES = [
  {
    name: 'admins',
    columns: [
      'id', 'username', 'password_hash', 'role', 'agency',
      'last_login_at', 'responder_seen_at', 'created_at',
    ],
  },
  {
    name: 'response_units',
    columns: [
      'id', 'name', 'kind', 'agency', 'contact', 'notes', 'status',
      'created_at', 'updated_at',
    ],
  },
  {
    name: 'reports',
    columns: [
      'id', 'reference', 'name', 'phone', 'email', 'barangay', 'location',
      'latitude', 'longitude', 'category', 'urgency', 'people_affected',
      'subject', 'message', 'status', 'admin_response', 'admin_note',
      'agency_response_status', 'agency_responded_by', 'agency_responded_at',
      'agency_decline_reason', 'ip', 'created_at', 'updated_at',
    ],
  },
  {
    name: 'dispatches',
    columns: [
      'id', 'report_id', 'unit_id', 'assigned_by', 'status', 'responder_token',
      'eta_at', 'notes', 'acknowledged_at', 'acknowledged_by', 'outcome',
      'outcome_notes', 'declined_at', 'decline_reason', 'assigned_at',
      'en_route_at', 'arrived_at', 'completed_at', 'cancelled_at', 'cancel_reason',
      'created_at', 'updated_at',
    ],
  },
  {
    name: 'report_events',
    columns: ['id', 'report_id', 'action', 'detail', 'actor', 'created_at'],
  },
];

async function copyTable(client, source, { name, columns }) {
  const available = new Set(
    source.prepare(`PRAGMA table_info(${name})`).all().map((column) => column.name)
  );
  const shared = columns.filter((column) => available.has(column));
  if (shared.length === 0) return 0;

  const rows = source.prepare(`SELECT ${shared.join(', ')} FROM ${name}`).all();
  if (rows.length === 0) return 0;

  const placeholders = shared.map((column, index) => `$${index + 1}`);
  const statement = `
    INSERT INTO ${name} (${shared.join(', ')})
    VALUES (${placeholders.join(', ')})
    ON CONFLICT (id) DO NOTHING
  `;

  let inserted = 0;
  for (const row of rows) {
    const result = await client.query(statement, shared.map((column) => row[column]));
    inserted += result.rowCount;
  }

  // Keep the id sequence ahead of the copied rows.
  await client.query(`
    SELECT setval(
      pg_get_serial_sequence('${name}', 'id'),
      GREATEST((SELECT COALESCE(MAX(id), 1) FROM ${name}), 1)
    )
  `);

  return inserted;
}

async function main() {
  if (!fs.existsSync(config.sqlitePath)) {
    throw new Error(`No SQLite database found at ${config.sqlitePath}.`);
  }

  await ensureSchema();
  const source = new DatabaseSync(config.sqlitePath, { readOnly: true });
  const client = await pool.connect();

  // Photos are not copied; the old /uploads files live on this machine only.
  await client.query("UPDATE reports SET photo_path = NULL WHERE photo_path LIKE '/uploads/%'");

  try {
    await client.query('BEGIN');
    for (const table of TABLES) {
      const inserted = await copyTable(client, source, table);
      console.log(`${table.name}: copied ${inserted} row${inserted === 1 ? '' : 's'}`);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    source.close();
  }

  console.log('');
  console.log('Migration finished. Start the app with `npm start`.');
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
