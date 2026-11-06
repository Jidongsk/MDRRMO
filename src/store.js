const { Store } = require('express-session');

class SQLiteStore extends Store {
  constructor(db, options = {}) {
    super();
    this.db = db;
    this.ttlMs = options.ttlMs || 8 * 60 * 60 * 1000;

    this.getStmt = db.prepare('SELECT data, expires_at FROM sessions WHERE sid = ?');
    this.setStmt = db.prepare(`
      INSERT INTO sessions (sid, data, expires_at) VALUES (?, ?, ?)
      ON CONFLICT (sid) DO UPDATE SET data = excluded.data, expires_at = excluded.expires_at
    `);
    this.touchStmt = db.prepare('UPDATE sessions SET expires_at = ? WHERE sid = ?');
    this.destroyStmt = db.prepare('DELETE FROM sessions WHERE sid = ?');
    this.cleanupStmt = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');

    this.cleanupStmt.run(Date.now());
    this.timer = setInterval(() => {
      try {
        this.cleanupStmt.run(Date.now());
      } catch (error) {
        console.error('Session cleanup failed:', error.message);
      }
    }, 15 * 60 * 1000);
    this.timer.unref();
  }

  expiryFor(sessionData) {
    if (sessionData && sessionData.cookie && sessionData.cookie.expires) {
      const timestamp = new Date(sessionData.cookie.expires).getTime();
      if (Number.isFinite(timestamp)) return timestamp;
    }
    return Date.now() + this.ttlMs;
  }

  get(sid, callback) {
    try {
      const row = this.getStmt.get(sid);
      if (!row) return callback(null, null);
      if (row.expires_at <= Date.now()) {
        this.destroyStmt.run(sid);
        return callback(null, null);
      }
      return callback(null, JSON.parse(row.data));
    } catch (error) {
      return callback(error);
    }
  }

  set(sid, sessionData, callback) {
    try {
      this.setStmt.run(sid, JSON.stringify(sessionData), this.expiryFor(sessionData));
      return callback(null);
    } catch (error) {
      return callback(error);
    }
  }

  touch(sid, sessionData, callback) {
    try {
      this.touchStmt.run(this.expiryFor(sessionData), sid);
      return callback(null);
    } catch (error) {
      return callback(error);
    }
  }

  destroy(sid, callback) {
    try {
      this.destroyStmt.run(sid);
      return callback(null);
    } catch (error) {
      return callback(error);
    }
  }

  close() {
    clearInterval(this.timer);
  }
}

module.exports = SQLiteStore;
