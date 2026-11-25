const { Store } = require('express-session');

class PostgresStore extends Store {
  constructor(db, options = {}) {
    super();
    this.db = db;
    this.ttlMs = options.ttlMs || 8 * 60 * 60 * 1000;

    const cleanup = () => this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now())
      .catch((error) => console.error('Session cleanup failed:', error.message));
    cleanup();
    this.timer = setInterval(cleanup, 15 * 60 * 1000);
    this.timer.unref();
  }

  expiryFor(sessionData) {
    if (sessionData && sessionData.cookie && sessionData.cookie.expires) {
      const timestamp = new Date(sessionData.cookie.expires).getTime();
      if (Number.isFinite(timestamp)) return timestamp;
    }
    return Date.now() + this.ttlMs;
  }

  async get(sid, callback) {
    try {
      const row = await this.db.prepare('SELECT data, expires_at FROM sessions WHERE sid = ?').get(sid);
      if (!row) return callback(null, null);
      if (row.expires_at <= Date.now()) {
        await this.db.prepare('DELETE FROM sessions WHERE sid = ?').run(sid);
        return callback(null, null);
      }
      return callback(null, JSON.parse(row.data));
    } catch (error) {
      return callback(error);
    }
  }

  async set(sid, sessionData, callback) {
    try {
      await this.db.prepare(`
        INSERT INTO sessions (sid, data, expires_at) VALUES (?, ?, ?)
        ON CONFLICT (sid) DO UPDATE SET data = EXCLUDED.data, expires_at = EXCLUDED.expires_at
      `).run(sid, JSON.stringify(sessionData), this.expiryFor(sessionData));
      return callback(null);
    } catch (error) {
      return callback(error);
    }
  }

  async touch(sid, sessionData, callback) {
    try {
      await this.db.prepare('UPDATE sessions SET expires_at = ? WHERE sid = ?')
        .run(this.expiryFor(sessionData), sid);
      return callback(null);
    } catch (error) {
      return callback(error);
    }
  }

  async destroy(sid, callback) {
    try {
      await this.db.prepare('DELETE FROM sessions WHERE sid = ?').run(sid);
      return callback(null);
    } catch (error) {
      return callback(error);
    }
  }

  close() {
    clearInterval(this.timer);
  }
}

module.exports = PostgresStore;
