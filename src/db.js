const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

fs.mkdirSync(path.dirname(config.databasePath), { recursive: true });

const db = new DatabaseSync(config.databasePath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

db.exec(`
  CREATE TABLE IF NOT EXISTS admins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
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
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reference TEXT NOT NULL UNIQUE,
    name TEXT,
    phone TEXT,
    email TEXT,
    location TEXT,
    latitude REAL,
    longitude REAL,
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

  CREATE TABLE IF NOT EXISTS report_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id INTEGER NOT NULL REFERENCES reports (id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    detail TEXT,
    actor TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_events_report ON report_events (report_id, created_at);

  CREATE TABLE IF NOT EXISTS response_units (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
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
    id INTEGER PRIMARY KEY AUTOINCREMENT,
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

  CREATE TABLE IF NOT EXISTS sessions (
    sid TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);
`);

// Add disaster-assistance fields to databases created by older versions.
function migrateReports() {
  const existing = new Set(
    db.prepare('PRAGMA table_info(reports)').all().map((column) => column.name)
  );

  const additions = [
    ['phone', 'TEXT'],
    ['barangay', 'TEXT'],
    ['location', 'TEXT'],
    ['latitude', 'REAL'],
    ['longitude', 'REAL'],
    ['urgency', "TEXT NOT NULL DEFAULT 'medium'"],
    ['people_affected', 'INTEGER'],
    ['agency_response_status', 'TEXT'],
    ['agency_responded_by', 'TEXT'],
    ['agency_responded_at', 'TEXT'],
    ['agency_decline_reason', 'TEXT'],
    ['photo_path', 'TEXT'],
  ];

  for (const [name, type] of additions) {
    if (!existing.has(name)) {
      db.exec(`ALTER TABLE reports ADD COLUMN ${name} ${type}`);
    }
  }

  db.exec('CREATE INDEX IF NOT EXISTS idx_reports_urgency ON reports (urgency);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_reports_barangay ON reports (barangay);');
}

migrateReports();

// Add the responding agency to units created by older versions and make the
// existing vehicle units match their agency responder accounts.
function migrateResponseUnits() {
  const existing = new Set(
    db.prepare('PRAGMA table_info(response_units)').all().map((column) => column.name)
  );

  if (!existing.has('agency')) {
    db.exec('ALTER TABLE response_units ADD COLUMN agency TEXT');
  }

  db.exec(`
    UPDATE response_units SET agency = 'bfp'
    WHERE agency IS NULL AND (kind = 'fire' OR name LIKE '%FIRE%');

    UPDATE response_units SET agency = 'pnp'
    WHERE agency IS NULL AND (name LIKE '%POLICE%' OR name LIKE '%PNP%');

    UPDATE response_units SET agency = 'marine'
    WHERE agency IS NULL
      AND (name LIKE '%MARINE%' OR name LIKE '%BOAT%' OR name LIKE '%COAST GUARD%');
  `);

  const marine = db.prepare("SELECT id FROM response_units WHERE agency = 'marine'").get();
  if (!marine) {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO response_units (name, kind, agency, notes, status, created_at, updated_at)
      VALUES (?, 'rescue', 'marine', ?, 'available', ?, ?)
    `).run(
      'MARINE Rescue Boat 1',
      'Coastal and maritime response boat with life vests and rescue equipment.',
      now,
      now
    );
  }
}

migrateResponseUnits();

// Add responder-link and response-outcome fields to existing dispatches.
function migrateDispatches() {
  const existing = new Set(
    db.prepare('PRAGMA table_info(dispatches)').all().map((column) => column.name)
  );

  const additions = [
    ['responder_token', 'TEXT'],
    ['acknowledged_at', 'TEXT'],
    ['acknowledged_by', 'TEXT'],
    ['outcome', 'TEXT'],
    ['outcome_notes', 'TEXT'],
    ['declined_at', 'TEXT'],
    ['decline_reason', 'TEXT'],
  ];

  for (const [name, type] of additions) {
    if (!existing.has(name)) {
      db.exec(`ALTER TABLE dispatches ADD COLUMN ${name} ${type}`);
    }
  }

  const setToken = db.prepare('UPDATE dispatches SET responder_token = ? WHERE id = ?');
  const missing = db.prepare('SELECT id FROM dispatches WHERE responder_token IS NULL').all();
  for (const row of missing) {
    setToken.run(crypto.randomBytes(32).toString('hex'), row.id);
  }

  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_dispatches_responder_token
      ON dispatches (responder_token);
    DROP INDEX IF EXISTS idx_one_active_dispatch_per_report;
  `);
}

migrateDispatches();

// Add staff/admin roles to accounts created by older versions.
function migrateAdmins() {
  const existing = new Set(
    db.prepare('PRAGMA table_info(admins)').all().map((column) => column.name)
  );

  if (!existing.has('role')) {
    db.exec("ALTER TABLE admins ADD COLUMN role TEXT NOT NULL DEFAULT 'admin'");
  }
}

migrateAdmins();

// Older databases restrict admins.role and lack responder fields. Rebuild the
// table only when the role constraint is outdated, preserving existing accounts.
function migrateAdminRoles() {
  let table = db.prepare(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'admins'"
  ).get();

  if (!table) return;

  if (!table.sql.includes("'responder'")) {
    const existing = new Set(
      db.prepare('PRAGMA table_info(admins)').all().map((column) => column.name)
    );
    const sharedColumns = [
      'id',
      'username',
      'password_hash',
      'role',
      'last_login_at',
      'created_at',
    ].filter((column) => existing.has(column));
    const columnList = sharedColumns.join(', ');

    db.exec('DROP TABLE IF EXISTS admins_new;');
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN');
    try {
      db.exec(`
        CREATE TABLE admins_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'admin'
            CHECK (role IN ('admin', 'staff', 'department_head', 'responder')),
          agency TEXT,
          last_login_at TEXT,
          responder_seen_at TEXT,
          created_at TEXT NOT NULL
        );
      `);
      db.exec(`
        INSERT INTO admins_new (${columnList})
        SELECT ${columnList}
        FROM admins;
      `);
      db.exec('DROP TABLE admins;');
      db.exec('ALTER TABLE admins_new RENAME TO admins;');
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }

    table = db.prepare(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'admins'"
    ).get();
  }

  const existing = new Set(
    db.prepare('PRAGMA table_info(admins)').all().map((column) => column.name)
  );

  if (!existing.has('agency')) {
    db.exec('ALTER TABLE admins ADD COLUMN agency TEXT');
  }
  if (!existing.has('responder_seen_at')) {
    db.exec('ALTER TABLE admins ADD COLUMN responder_seen_at TEXT');
  }
}

migrateAdminRoles();

function seedAdmin() {
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM admins').get();
  if (count > 0) return false;

  const hash = bcrypt.hashSync(config.adminPassword, 12);
  db.prepare(
    'INSERT INTO admins (username, password_hash, role, created_at) VALUES (?, ?, ?, ?)'
  ).run(config.adminUsername, hash, 'admin', new Date().toISOString());

  return true;
}

function seedStaff() {
  const existing = db.prepare('SELECT id FROM admins WHERE username = ? COLLATE NOCASE').get(config.staffUsername);
  if (existing) return false;

  const hash = bcrypt.hashSync(config.staffPassword, 12);
  db.prepare(
    'INSERT INTO admins (username, password_hash, role, created_at) VALUES (?, ?, ?, ?)'
  ).run(config.staffUsername, hash, 'staff', new Date().toISOString());

  return true;
}

function seedDepartmentHead() {
  const existing = db.prepare(
    'SELECT id FROM admins WHERE username = ? COLLATE NOCASE'
  ).get(config.departmentHeadUsername);
  if (existing) return false;

  const hash = bcrypt.hashSync(config.departmentHeadPassword, 12);
  db.prepare(
    'INSERT INTO admins (username, password_hash, role, created_at) VALUES (?, ?, ?, ?)'
  ).run(config.departmentHeadUsername, hash, 'department_head', new Date().toISOString());

  return true;
}

function seedResponder({ username, password, agency }) {
  const existing = db.prepare(
    'SELECT id FROM admins WHERE username = ? COLLATE NOCASE'
  ).get(username);
  if (existing) return null;

  const now = new Date().toISOString();
  const hash = bcrypt.hashSync(password, 12);
  db.prepare(`
    INSERT INTO admins (
      username, password_hash, role, agency, responder_seen_at, created_at
    )
    VALUES (?, ?, 'responder', ?, ?, ?)
  `).run(username, hash, agency, now, now);

  return { username, password, agency };
}

const adminSeeded = seedAdmin();
const staffSeeded = seedStaff();
const departmentHeadSeeded = seedDepartmentHead();
const respondersSeeded = [
  { username: config.bfpUsername, password: config.bfpPassword, agency: 'bfp' },
  { username: config.pnpUsername, password: config.pnpPassword, agency: 'pnp' },
  { username: config.marineUsername, password: config.marinePassword, agency: 'marine' },
].map(seedResponder).filter(Boolean);

module.exports = {
  db,
  adminSeeded,
  staffSeeded,
  departmentHeadSeeded,
  respondersSeeded,
};
