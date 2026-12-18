const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const dbManager = require('../db/connection.cjs');
const logger = require('../utils/logger.cjs');

function computeFileSha256(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function getDirSize(dirPath) {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) total += getDirSize(full);
    else if (entry.isFile()) total += fs.statSync(full).size;
  }
  return total;
}

function copyDirContents(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  if (!fs.existsSync(srcDir)) return 0;
  let count = 0;
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.isFile()) {
      fs.copyFileSync(path.join(srcDir, entry.name), path.join(destDir, entry.name));
      count++;
    }
  }
  return count;
}

class BackupService {
  getBackupsRoot() {
    return dbManager.getPaths().backupsDir;
  }

  async createBackup({ type = 'manual', targetDir = null } = {}) {
    const { backupsDir, attachmentsDir } = dbManager.getPaths();
    const root = targetDir || backupsDir;
    fs.mkdirSync(root, { recursive: true });

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const folderName = `planner-backup-${type}-${stamp}`;
    const backupFolder = path.join(root, folderName);
    const destDbPath = path.join(backupFolder, 'planner.db');
    const destAttachmentsDir = path.join(backupFolder, 'attachments');

    fs.mkdirSync(backupFolder, { recursive: true });
    await dbManager.backupTo(destDbPath);
    const attachmentCount = copyDirContents(attachmentsDir, destAttachmentsDir);

    // Verify backed-up database integrity
    const verifyDb = new Database(destDbPath, { readonly: true });
    let integrity;
    let tableCounts;
    try {
      integrity = verifyDb.pragma('integrity_check', { simple: true });
      const countOf = (t) => verifyDb.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c;
      tableCounts = {
        categories: countOf('categories'),
        entries: countOf('entries'),
        entry_pages: countOf('entry_pages'),
        journal_entries: countOf('journal_entries'),
        todos: countOf('todos'),
        habits: countOf('habits'),
        goals: countOf('goals'),
        attachments: countOf('attachments'),
      };
    } finally {
      verifyDb.close();
    }

    if (integrity !== 'ok') {
      throw new Error(`Backup integrity check failed: ${integrity}`);
    }

    const dbSha256 = computeFileSha256(destDbPath);
    const dbSizeBytes = fs.statSync(destDbPath).size;
    const totalSizeBytes = getDirSize(backupFolder);
    const now = new Date().toISOString();

    const manifest = {
      formatVersion: 1,
      createdAt: now,
      type,
      dbFile: 'planner.db',
      dbSha256,
      dbSizeBytes,
      totalSizeBytes,
      attachmentCount,
      tableCounts,
    };

    fs.writeFileSync(path.join(backupFolder, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

    const db = dbManager.getDb();
    db.prepare(
      'INSERT INTO backup_history (backup_path, backup_type, size_bytes, sha256, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(backupFolder, type, totalSizeBytes, dbSha256, now);

    if (type === 'auto') {
      db.prepare(
        `INSERT INTO app_settings (key, value, updated_at) VALUES ('last_auto_backup_at', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      ).run(now, now);
      this.rotateAutoBackups();
    }

    logger.info('Created backup successfully', { backupFolder, type, totalSizeBytes });
    return {
      path: backupFolder,
      name: folderName,
      ...manifest,
    };
  }

  rotateAutoBackups() {
    const db = dbManager.getDb();
    const settings = db.prepare('SELECT backup_retention FROM user_settings WHERE id = 1').get();
    const keep = Math.max(1, settings?.backup_retention || 10);
    const { backupsDir } = dbManager.getPaths();
    if (!fs.existsSync(backupsDir)) return;

    const autoFolders = fs
      .readdirSync(backupsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name.startsWith('planner-backup-auto-'))
      .map((d) => ({
        name: d.name,
        fullPath: path.join(backupsDir, d.name),
        mtime: fs.statSync(path.join(backupsDir, d.name)).mtimeMs,
      }))
      .sort((a, b) => b.mtime - a.mtime);

    for (const old of autoFolders.slice(keep)) {
      try {
        fs.rmSync(old.fullPath, { recursive: true, force: true });
        logger.info('Rotated old automatic backup', { path: old.fullPath });
      } catch (err) {
        logger.warn('Failed to rotate old backup', { path: old.fullPath, error: err.message });
      }
    }
  }

  listBackups() {
    const { backupsDir } = dbManager.getPaths();
    if (!fs.existsSync(backupsDir)) return [];

    const dirs = fs
      .readdirSync(backupsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name.startsWith('planner-backup-'));

    const list = [];
    for (const d of dirs) {
      const fullPath = path.join(backupsDir, d.name);
      const manifestPath = path.join(fullPath, 'manifest.json');
      if (!fs.existsSync(manifestPath)) continue;
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        list.push({
          name: d.name,
          path: fullPath,
          ...manifest,
        });
      } catch {
        // skip invalid manifest
      }
    }
    list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    return list;
  }

  verifyBackup(backupPath) {
    if (!backupPath || !fs.existsSync(backupPath)) {
      return { valid: false, reason: 'Backup folder does not exist.' };
    }
    const dbFile = path.join(backupPath, 'planner.db');
    const manifestPath = path.join(backupPath, 'manifest.json');
    if (!fs.existsSync(dbFile)) {
      return { valid: false, reason: 'planner.db missing in backup folder.' };
    }

    let manifest = null;
    if (fs.existsSync(manifestPath)) {
      try {
        manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      } catch {
        return { valid: false, reason: 'Backup manifest.json is corrupted.' };
      }
      if (manifest.dbSha256) {
        const actualSha = computeFileSha256(dbFile);
        if (actualSha !== manifest.dbSha256) {
          return { valid: false, reason: 'Backup SHA-256 checksum mismatch.' };
        }
      }
    }

    let checkDb = null;
    try {
      checkDb = new Database(dbFile, { readonly: true });
      const integrity = checkDb.pragma('integrity_check', { simple: true });
      if (integrity !== 'ok') {
        return { valid: false, reason: `SQLite integrity check failed: ${integrity}` };
      }
    } catch (err) {
      return { valid: false, reason: err.message };
    } finally {
      if (checkDb) checkDb.close();
    }

    return { valid: true, manifest };
  }

  async restoreBackup(backupPath) {
    const verification = this.verifyBackup(backupPath);
    if (!verification.valid) {
      throw new Error(`Backup verification failed: ${verification.reason}`);
    }

    // Create a pre-restore safety backup before replacing the live DB
    await this.createBackup({ type: 'pre-restore' });

    const { dbPath, attachmentsDir } = dbManager.getPaths();
    const srcDb = path.join(backupPath, 'planner.db');
    const srcAttachments = path.join(backupPath, 'attachments');

    dbManager.close();
    try {
      for (const suffix of ['', '-wal', '-shm']) {
        const target = dbPath + suffix;
        if (fs.existsSync(target)) fs.unlinkSync(target);
      }
      fs.copyFileSync(srcDb, dbPath);

      if (fs.existsSync(srcAttachments)) {
        copyDirContents(srcAttachments, attachmentsDir);
      }

      dbManager.openConnection();
      logger.info('Restored database from backup', { backupPath });
      return { restored: true, backupPath, manifest: verification.manifest };
    } catch (err) {
      logger.error('Restore failed; attempting to reopen database', { error: err.message });
      try {
        dbManager.openConnection();
      } catch {
        // handled by caller
      }
      throw err;
    }
  }

  async runScheduledBackupIfDue() {
    const db = dbManager.getDb();
    const settings = db.prepare('SELECT auto_backup_enabled FROM user_settings WHERE id = 1').get();
    if (!settings || !settings.auto_backup_enabled) return null;

    const last = db.prepare("SELECT value FROM app_settings WHERE key = 'last_auto_backup_at'").get();
    if (last && last.value) {
      const elapsedMs = Date.now() - new Date(last.value).getTime();
      if (elapsedMs < 24 * 60 * 60 * 1000) {
        return null;
      }
    }
    return this.createBackup({ type: 'auto' });
  }
}

module.exports = new BackupService();
