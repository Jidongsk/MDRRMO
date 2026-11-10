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
      CHECK (role IN ('admin', 'staff', 'department_head')),
    last_login_at TEXT,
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

// Older databases restrict admins.role to admin/staff. Rebuild the table so
// department-head accounts can be stored without losing existing accounts.
function migrateAdminRoles() {
  const table = db.prepare(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'admins'"
  ).get();

  if (!table || !table.sql.includes('CHECK') || table.sql.includes("'department_head'")) {
    return;
  }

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
          CHECK (role IN ('admin', 'staff', 'department_head')),
        last_login_at TEXT,
        created_at TEXT NOT NULL
      );
    `);
    db.exec(`
      INSERT INTO admins_new (id, username, password_hash, role, last_login_at, created_at)
      SELECT id, username, password_hash, role, last_login_at, created_at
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

const adminSeeded = seedAdmin();
const staffSeeded = seedStaff();
const departmentHeadSeeded = seedDepartmentHead();

module.exports = { db, adminSeeded, staffSeeded, departmentHeadSeeded };
