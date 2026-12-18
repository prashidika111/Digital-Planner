const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { runMigrations } = require('./migrations.cjs');
const logger = require('../utils/logger.cjs');

class DatabaseManager {
  constructor() {
    this.db = null;
    this.dbPath = null;
    this.paths = null;
  }

  init(baseDataDir) {
    const dataDir = path.join(baseDataDir, 'data');
    const attachmentsDir = path.join(baseDataDir, 'attachments');
    const backupsDir = path.join(baseDataDir, 'backups');
    const logsDir = path.join(baseDataDir, 'logs');

    fs.mkdirSync(dataDir, { recursive: true });
    fs.mkdirSync(attachmentsDir, { recursive: true });
    fs.mkdirSync(backupsDir, { recursive: true });
    fs.mkdirSync(logsDir, { recursive: true });

    this.paths = {
      baseDataDir,
      dataDir,
      attachmentsDir,
      backupsDir,
      logsDir,
      dbPath: path.join(dataDir, 'planner.db'),
    };
    this.dbPath = this.paths.dbPath;

    this.openConnection();
    return this.db;
  }

  openConnection() {
    if (this.db) {
      try {
        this.db.close();
      } catch {
        // ignore
      }
    }
    this.db = new Database(this.dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
    this.db.pragma('foreign_keys = ON');
    this.db.pragma('busy_timeout = 5000');

    const integrity = this.checkIntegrity();
    if (!integrity.ok) {
      logger.error('Database integrity check failed on open', integrity);
      throw new Error('Database integrity check failed: ' + integrity.message);
    }

    runMigrations(this.db);
    logger.info('Database initialized', { dbPath: this.dbPath });
  }

  getDb() {
    if (!this.db) {
      throw new Error('Database is not initialized.');
    }
    return this.db;
  }

  getPaths() {
    if (!this.paths) {
      throw new Error('Database paths are not initialized.');
    }
    return this.paths;
  }

  checkIntegrity() {
    try {
      const row = this.db.pragma('integrity_check', { simple: true });
      const ok = row === 'ok';
      return { ok, message: String(row) };
    } catch (err) {
      return { ok: false, message: err.message };
    }
  }

  transaction(fn) {
    const db = this.getDb();
    return db.transaction(fn)();
  }

  async backupTo(destFilePath) {
    const db = this.getDb();
    // Checkpoint WAL first so backup is completely self-contained
    try {
      db.pragma('wal_checkpoint(TRUNCATE)');
    } catch (err) {
      logger.warn('WAL checkpoint warning before backup', { error: err.message });
    }
    await db.backup(destFilePath);
  }

  close() {
    if (this.db) {
      try {
        this.db.pragma('wal_checkpoint(TRUNCATE)');
      } catch {
        // ignore
      }
      try {
        this.db.close();
        logger.info('Database closed cleanly');
      } catch (err) {
        logger.error('Error closing database', { error: err.message });
      }
      this.db = null;
    }
  }
}

module.exports = new DatabaseManager();
