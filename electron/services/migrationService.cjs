const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const dbManager = require('../db/connection.cjs');
const { stripHtml } = require('./plannerService.cjs');
const logger = require('../utils/logger.cjs');

function safeParseJson(raw, fallback) {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function normalizeSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return {};
  const cleaned = {};
  for (const [k, v] of Object.entries(snapshot)) {
    if (typeof k === 'string') cleaned[k] = v;
  }
  return cleaned;
}

function hasLegacyData(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return false;
  const knownKeys = ['daily', 'todos', 'categories', 'schedules'];
  for (const k of knownKeys) {
    const val = safeParseJson(snapshot[k], []);
    if (Array.isArray(val) && val.length > 0) return true;
  }
  for (const k of Object.keys(snapshot)) {
    if (
      k.startsWith('entries_') ||
      k.startsWith('reminders_') ||
      k.startsWith('pages_') ||
      k.startsWith('entryTodos_')
    ) {
      const val = safeParseJson(snapshot[k], []);
      if (Array.isArray(val) && val.length > 0) return true;
    }
  }
  return false;
}

class MigrationService {
  getMigrationStatus() {
    const db = dbManager.getDb();
    const migrated = db.prepare("SELECT value, updated_at FROM app_settings WHERE key = 'localstorage_migrated'").get();
    const summaryRow = db.prepare("SELECT value FROM app_settings WHERE key = 'localstorage_migration_summary'").get();
    let summary = null;
    if (summaryRow) {
      summary = safeParseJson(summaryRow.value, null);
    }
    return {
      migrated: Boolean(migrated && migrated.value === '1'),
      migratedAt: migrated ? migrated.updated_at : null,
      summary,
    };
  }

  migrateFromLocalStorage(rawSnapshot, { force = false } = {}) {
    const snapshot = normalizeSnapshot(rawSnapshot);
    if (!hasLegacyData(snapshot)) {
      return {
        status: 'empty',
        message: 'No legacy localStorage planner data found.',
        counts: null,
      };
    }

    const db = dbManager.getDb();
    const hash = crypto
      .createHash('sha256')
      .update(JSON.stringify(Object.entries(snapshot).sort(([a], [b]) => a.localeCompare(b))))
      .digest('hex');

    const alreadyFlag = db.prepare("SELECT value FROM app_settings WHERE key = 'localstorage_migrated'").get();
    const alreadyHash = db.prepare("SELECT value FROM app_settings WHERE key = 'localstorage_migrated_hash'").get();

    if (!force && alreadyFlag?.value === '1' && alreadyHash?.value === hash) {
      return {
        status: 'skipped',
        message: 'This localStorage data has already been migrated and verified.',
        counts: this.getMigrationStatus().summary,
      };
    }

    if (!force && alreadyFlag?.value === '1') {
      return {
        status: 'skipped',
        message: 'Legacy localStorage migration was already completed previously.',
        counts: this.getMigrationStatus().summary,
      };
    }

    // Save raw snapshot backup to disk before touching SQLite
    const { backupsDir } = dbManager.getPaths();
    const snapshotFile = path.join(backupsDir, `legacy-localstorage-${Date.now()}.json`);
    fs.writeFileSync(snapshotFile, JSON.stringify(snapshot, null, 2), 'utf8');

    const now = new Date().toISOString();
    const expectedCounts = {
      daily: 0,
      todos: 0,
      schedules: 0,
      categories: 0,
      reminders: 0,
      entries: 0,
      pages: 0,
      entryTodos: 0,
    };

    const insertedIds = {
      daily: [],
      todos: [],
      schedules: [],
      categories: [],
      reminders: [],
      entries: [],
      pages: [],
      entryTodos: [],
    };

    const tx = db.transaction(() => {
      // 1. Daily routines
      const dailyList = safeParseJson(snapshot.daily, []);
      if (Array.isArray(dailyList)) {
        const stmt = db.prepare(
          'INSERT INTO daily_routines (text, sort_order, completed_today, created_at, updated_at) VALUES (?, ?, 0, ?, ?)'
        );
        dailyList.forEach((item, idx) => {
          const text = typeof item === 'string' ? item : String(item?.text ?? '');
          const res = stmt.run(text, idx, now, now);
          insertedIds.daily.push(res.lastInsertRowid);
          expectedCounts.daily++;
        });
      }

      // 2. Home todos
      const todoList = safeParseJson(snapshot.todos, []);
      if (Array.isArray(todoList)) {
        const stmt = db.prepare(
          'INSERT INTO todos (text, checked, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
        );
        todoList.forEach((item, idx) => {
          const text = typeof item === 'string' ? item : String(item?.text ?? '');
          const checked = item && typeof item === 'object' && item.checked ? 1 : 0;
          const res = stmt.run(text, checked, idx, now, now);
          insertedIds.todos.push(res.lastInsertRowid);
          expectedCounts.todos++;
        });
      }

      // 3. Schedules
      const scheduleList = safeParseJson(snapshot.schedules, []);
      if (Array.isArray(scheduleList)) {
        const stmt = db.prepare(
          'INSERT INTO schedules (title, day, time1, time2, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        );
        scheduleList.forEach((item, idx) => {
          if (!item || typeof item !== 'object') return;
          const res = stmt.run(
            String(item.title ?? ''),
            String(item.day ?? ''),
            String(item.time1 ?? ''),
            String(item.time2 ?? ''),
            idx,
            now,
            now
          );
          insertedIds.schedules.push(res.lastInsertRowid);
          expectedCounts.schedules++;
        });
      }

      // 4. Categories (also discover orphaned category names from entries_* / reminders_* keys)
      const catNames = [];
      const seenCats = new Set();
      const rawCats = safeParseJson(snapshot.categories, []);
      if (Array.isArray(rawCats)) {
        for (const c of rawCats) {
          const name = String(typeof c === 'string' ? c : c?.name || '').trim();
          if (name && !seenCats.has(name)) {
            seenCats.add(name);
            catNames.push(name);
          }
        }
      }
      for (const k of Object.keys(snapshot)) {
        if (k.startsWith('entries_')) {
          const c = k.slice('entries_'.length).trim();
          if (c && !seenCats.has(c)) {
            seenCats.add(c);
            catNames.push(c);
          }
        } else if (k.startsWith('reminders_')) {
          const c = k.slice('reminders_'.length).trim();
          if (c && !seenCats.has(c)) {
            seenCats.add(c);
            catNames.push(c);
          }
        }
      }

      const catStmt = db.prepare(
        'INSERT INTO categories (name, icon, quote, sort_order, is_archived, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)'
      );
      const remStmt = db.prepare(
        'INSERT INTO category_reminders (category_id, text, checked, sort_order, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?)'
      );
      const entryStmt = db.prepare(
        'INSERT INTO entries (category_id, name, pattern, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
      );
      const pageStmt = db.prepare(
        'INSERT INTO entry_pages (entry_id, title, content_html, content_text, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      );
      const entryTodoStmt = db.prepare(
        'INSERT INTO entry_todos (entry_id, text, checked, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
      );

      catNames.forEach((catName, catIdx) => {
        const catRes = catStmt.run(catName, '📁', 'write your thoughts here...', catIdx, now, now);
        const categoryId = catRes.lastInsertRowid;
        insertedIds.categories.push(categoryId);
        expectedCounts.categories++;

        // Reminders for this category
        const rems = safeParseJson(snapshot[`reminders_${catName}`], []);
        if (Array.isArray(rems)) {
          rems.forEach((rem, remIdx) => {
            const text = typeof rem === 'string' ? rem : String(rem?.text ?? '');
            const rRes = remStmt.run(categoryId, text, remIdx, now, now);
            insertedIds.reminders.push(rRes.lastInsertRowid);
            expectedCounts.reminders++;
          });
        }

        // Entries for this category
        const entries = safeParseJson(snapshot[`entries_${catName}`], []);
        if (Array.isArray(entries)) {
          entries.forEach((entryItem, entryIdx) => {
            const entryName =
              typeof entryItem === 'string'
                ? entryItem.trim()
                : String(entryItem?.name || '').trim();
            if (!entryName) return;
            const pattern =
              typeof entryItem === 'object' && /^folder-[1-6]$/.test(String(entryItem?.pattern || ''))
                ? entryItem.pattern
                : 'folder-1';
            const eRes = entryStmt.run(categoryId, entryName, pattern, entryIdx, now, now);
            const entryId = eRes.lastInsertRowid;
            insertedIds.entries.push(entryId);
            expectedCounts.entries++;

            // Pages for this entry
            const pages = safeParseJson(snapshot[`pages_${catName}_${entryName}`], []);
            if (Array.isArray(pages)) {
              pages.forEach((html, pageIdx) => {
                const contentHtml = typeof html === 'string' ? html : String(html?.content_html ?? '');
                const pRes = pageStmt.run(
                  entryId,
                  '',
                  contentHtml,
                  stripHtml(contentHtml),
                  pageIdx,
                  now,
                  now
                );
                insertedIds.pages.push(pRes.lastInsertRowid);
                expectedCounts.pages++;
              });
            }

            // Todos for this entry
            const eTodos = safeParseJson(snapshot[`entryTodos_${catName}_${entryName}`], []);
            if (Array.isArray(eTodos)) {
              eTodos.forEach((et, etIdx) => {
                const text = typeof et === 'string' ? et : String(et?.text ?? '');
                const checked = et && typeof et === 'object' && et.checked ? 1 : 0;
                const etRes = entryTodoStmt.run(entryId, text, checked, etIdx, now, now);
                insertedIds.entryTodos.push(etRes.lastInsertRowid);
                expectedCounts.entryTodos++;
              });
            }
          });
        }
      });

      // Verify inserted rows actually exist in SQLite inside the transaction
      const verifyCount = (table, ids) => {
        if (ids.length === 0) return true;
        const placeholders = ids.map(() => '?').join(',');
        const row = db.prepare(`SELECT COUNT(*) AS cnt FROM ${table} WHERE id IN (${placeholders})`).get(...ids);
        return row.cnt === ids.length;
      };

      const verified =
        verifyCount('daily_routines', insertedIds.daily) &&
        verifyCount('todos', insertedIds.todos) &&
        verifyCount('schedules', insertedIds.schedules) &&
        verifyCount('categories', insertedIds.categories) &&
        verifyCount('category_reminders', insertedIds.reminders) &&
        verifyCount('entries', insertedIds.entries) &&
        verifyCount('entry_pages', insertedIds.pages) &&
        verifyCount('entry_todos', insertedIds.entryTodos);

      if (!verified) {
        throw new Error('Migration verification failed: inserted record count mismatch.');
      }

      const upsertSetting = db.prepare(
        `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      );
      upsertSetting.run('localstorage_migrated', '1', now);
      upsertSetting.run('localstorage_migrated_hash', hash, now);
      upsertSetting.run('localstorage_migration_summary', JSON.stringify(expectedCounts), now);
    });

    tx();
    logger.info('Completed localStorage migration into SQLite', {
      counts: expectedCounts,
      snapshotFile,
    });

    return {
      status: 'migrated',
      verified: true,
      message: 'Existing localStorage planner data migrated and verified successfully.',
      counts: expectedCounts,
      snapshotFile,
    };
  }
}

module.exports = new MigrationService();
module.exports.hasLegacyData = hasLegacyData;
