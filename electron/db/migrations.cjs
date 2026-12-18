const fs = require('fs');
const path = require('path');
const logger = require('../utils/logger.cjs');

function getMigrationsDir() {
  return path.join(__dirname, 'migrations');
}

function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db.prepare('SELECT version FROM schema_migrations').all();
  const applied = new Set(appliedRows.map((r) => r.version));

  const dir = getMigrationsDir();
  const files = fs
    .readdirSync(dir)
    .filter((f) => /^\d+_.*\.sql$/i.test(f))
    .sort();

  for (const file of files) {
    const match = file.match(/^(\d+)_(.*)\.sql$/i);
    if (!match) continue;
    const version = parseInt(match[1], 10);
    const name = match[2];
    if (applied.has(version)) continue;

    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    const tx = db.transaction(() => {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        version,
        name,
        new Date().toISOString()
      );
    });
    tx();
    logger.info('Applied database migration', { version, name });
  }

  seedDefaults(db);
}

function seedDefaults(db) {
  const now = new Date().toISOString();

  // Ensure default user_settings row exists
  const settingsRow = db.prepare('SELECT id FROM user_settings WHERE id = 1').get();
  if (!settingsRow) {
    db.prepare('INSERT INTO user_settings (id, updated_at) VALUES (1, ?)').run(now);
  }

  // Seed default gallery items if empty
  const galleryCount = db.prepare('SELECT COUNT(*) as cnt FROM gallery_items').get().cnt;
  if (galleryCount === 0) {
    const insertGallery = db.prepare(
      'INSERT INTO gallery_items (slot, image_source, caption, is_builtin, sort_order, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?)'
    );
    const defaults = [
      ['gallery', './img1.jfif', 'cozy moment 1', 0],
      ['gallery', './img2.jfif', 'cozy moment 2', 1],
      ['gallery', './img3.jfif', 'cozy moment 3', 2],
      ['left_aesthetic', './sideimg.jfif', 'side aesthetic', 0],
      ['right_aesthetic', './right1.jfif', 'right aesthetic 1', 0],
      ['right_aesthetic', './right2.jfif', 'right aesthetic 2', 1],
    ];
    const tx = db.transaction(() => {
      for (const [slot, src, caption, sortOrder] of defaults) {
        insertGallery.run(slot, src, caption, sortOrder, now, now);
      }
    });
    tx();
  }
}

module.exports = { runMigrations, seedDefaults };
