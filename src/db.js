const bcrypt = require('bcryptjs');
const { Pool, types } = require('pg');
const config = require('./config');
const { toPg } = require('./sql');

// Postgres returns int8 (COUNT, SUM) and numeric (AVG) as strings. Everything
// in this app treats them as numbers.
types.setTypeParser(20, (value) => Number(value));
types.setTypeParser(1700, (value) => Number(value));

const isLocal = /@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(config.databaseUrl);

const pool = new Pool({
  connectionString: config.databaseUrl,
  max: 5,
  ssl: isLocal ? undefined : { rejectUnauthorized: false },
});

pool.on('error', (error) => {
  console.error('Database pool error:', error.message);
});

// Keeps the previous `db.prepare(sql).get(...)` call shape, now asynchronous.
function createQueryable(run) {
  return {
    prepare(sql) {
      const text = toPg(sql);
      return {
        get: async (...params) => (await run(text, params)).rows[0],
        all: async (...params) => (await run(text, params)).rows,
        run: async (...params) => {
          const result = await run(text, params);
          return { changes: result.rowCount, rows: result.rows };
        },
      };
    },
    exec: async (sql) => run(sql, []),
  };
}

const db = createQueryable((text, params) => pool.query(text, params));

async function withTransaction(work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(createQueryable((text, params) => client.query(text, params)));
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS admins (
    id SERIAL PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'admin'
      CHECK (role IN ('admin', 'staff', 'department_head', 'responder')),
    agency TEXT,
    last_login_at TEXT,
    responder_seen_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS reports (
    id SERIAL PRIMARY KEY,
    reference TEXT NOT NULL UNIQUE,
    name TEXT,
    phone TEXT,
    email TEXT,
    barangay TEXT,
    location TEXT,
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    category TEXT NOT NULL,
    urgency TEXT NOT NULL DEFAULT 'medium',
    people_affected INTEGER,
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new'
      CHECK (status IN ('new', 'in_progress', 'resolved', 'closed')),
    admin_response TEXT,
    admin_note TEXT,
    agency_response_status TEXT
      CHECK (agency_response_status IN ('accepted', 'declined') OR agency_response_status IS NULL),
    agency_responded_by TEXT,
    agency_responded_at TEXT,
    agency_decline_reason TEXT,
    photo_path TEXT,
    ip TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_reports_status ON reports (status);
  CREATE INDEX IF NOT EXISTS idx_reports_created ON reports (created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_reports_urgency ON reports (urgency);
  CREATE INDEX IF NOT EXISTS idx_reports_barangay ON reports (barangay);

  CREATE TABLE IF NOT EXISTS report_events (
    id SERIAL PRIMARY KEY,
    report_id INTEGER NOT NULL REFERENCES reports (id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    detail TEXT,
    actor TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_events_report ON report_events (report_id, created_at);

  CREATE TABLE IF NOT EXISTS response_units (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL
      CHECK (kind IN ('ambulance', 'rescue', 'fire', 'medical', 'relief', 'other')),
    agency TEXT
      CHECK (agency IN ('bfp', 'pnp', 'marine') OR agency IS NULL),
    contact TEXT,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'available'
      CHECK (status IN ('available', 'deployed', 'off_duty')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS dispatches (
    id SERIAL PRIMARY KEY,
    report_id INTEGER NOT NULL REFERENCES reports (id) ON DELETE CASCADE,
    unit_id INTEGER NOT NULL REFERENCES response_units (id) ON DELETE RESTRICT,
    assigned_by INTEGER REFERENCES admins (id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'assigned'
      CHECK (status IN ('assigned', 'en_route', 'on_scene', 'completed', 'cancelled')),
    responder_token TEXT,
    eta_at TEXT,
    notes TEXT,
    acknowledged_at TEXT,
    acknowledged_by TEXT,
    outcome TEXT,
    outcome_notes TEXT,
    declined_at TEXT,
    decline_reason TEXT,
    assigned_at TEXT NOT NULL,
    en_route_at TEXT,
    arrived_at TEXT,
    completed_at TEXT,
    cancelled_at TEXT,
    cancel_reason TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_dispatches_report ON dispatches (report_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_dispatches_unit ON dispatches (unit_id, created_at DESC);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_dispatch_per_unit
    ON dispatches (unit_id)
    WHERE status IN ('assigned', 'en_route', 'on_scene');
  CREATE UNIQUE INDEX IF NOT EXISTS idx_dispatches_responder_token
    ON dispatches (responder_token);

  CREATE TABLE IF NOT EXISTS sessions (
    sid TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    expires_at BIGINT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);
`;

async function seedAccount({ username, password, role, agency }) {
  const existing = await db.prepare('SELECT id FROM admins WHERE username = ?').get(username);
  if (existing) return false;

  const now = new Date().toISOString();
  const hash = bcrypt.hashSync(password, 12);
  // ON CONFLICT because two serverless instances can cold start at the same time.
  const result = await db.prepare(`
    INSERT INTO admins (username, password_hash, role, agency, responder_seen_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (username) DO NOTHING
  `).run(username, hash, role, agency || null, agency ? now : null, now);
  return result.changes > 0;
}

let seeded = null;

async function ensureSchema() {
  await db.exec(SCHEMA);
}

// Memoised as a promise so concurrent first requests share one run.
async function initDb() {
  if (!seeded) {
    seeded = seedDatabase().catch((error) => {
      seeded = null;
      throw error;
    });
  }
  return seeded;
}

async function seedDatabase() {
  await ensureSchema();

  const adminSeeded = await seedAccount({
    username: config.adminUsername,
    password: config.adminPassword,
    role: 'admin',
  });
  const staffSeeded = await seedAccount({
    username: config.staffUsername,
    password: config.staffPassword,
    role: 'staff',
  });
  const departmentHeadSeeded = await seedAccount({
    username: config.departmentHeadUsername,
    password: config.departmentHeadPassword,
    role: 'department_head',
  });

  const respondersSeeded = [];
  const responders = [
    { username: config.bfpUsername, password: config.bfpPassword, agency: 'bfp' },
    { username: config.pnpUsername, password: config.pnpPassword, agency: 'pnp' },
    { username: config.marineUsername, password: config.marinePassword, agency: 'marine' },
  ];
  for (const responder of responders) {
    const created = await seedAccount({ ...responder, role: 'responder' });
    if (created) respondersSeeded.push(responder);
  }

  const marine = await db.prepare("SELECT id FROM response_units WHERE agency = 'marine'").get();
  if (!marine) {
    const now = new Date().toISOString();
    await db.prepare(`
      INSERT INTO response_units (name, kind, agency, notes, status, created_at, updated_at)
      VALUES ('MARINE Rescue Boat 1', 'rescue', 'marine', ?, 'available', ?, ?)
    `).run(
      'Coastal and maritime response boat with life vests and rescue equipment.',
      now,
      now
    );
  }

  return { adminSeeded, staffSeeded, departmentHeadSeeded, respondersSeeded };
}

module.exports = {
  db,
  pool,
  withTransaction,
  initDb,
  ensureSchema,
};
