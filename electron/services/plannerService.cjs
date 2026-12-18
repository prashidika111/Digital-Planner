const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const dbManager = require('../db/connection.cjs');
const logger = require('../utils/logger.cjs');

function nowIso() {
  return new Date().toISOString();
}

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.jfif': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.csv': 'text/csv',
  '.json': 'application/json',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024; // 50 MB

class PlannerService {
  // ===== USER SETTINGS =====
  getSettings() {
    const db = dbManager.getDb();
    const row = db.prepare('SELECT * FROM user_settings WHERE id = 1').get();
    if (!row) return null;
    let widgets;
    try {
      widgets = JSON.parse(row.dashboard_widgets || '{}');
    } catch {
      widgets = {};
    }
    return {
      theme: row.theme,
      accentPalette: row.accent_palette,
      homeQuote: row.home_quote,
      lockOnStart: Boolean(row.lock_on_start),
      autoBackupEnabled: Boolean(row.auto_backup_enabled),
      backupRetention: row.backup_retention,
      dashboardWidgets: widgets,
      updatedAt: row.updated_at,
    };
  }

  updateSettings(patch) {
    const db = dbManager.getDb();
    const current = db.prepare('SELECT * FROM user_settings WHERE id = 1').get();
    const now = nowIso();

    const theme = patch.theme !== undefined ? String(patch.theme) : current.theme;
    const accentPalette =
      patch.accentPalette !== undefined ? String(patch.accentPalette) : current.accent_palette;
    const homeQuote = patch.homeQuote !== undefined ? String(patch.homeQuote) : current.home_quote;
    const lockOnStart =
      patch.lockOnStart !== undefined ? (patch.lockOnStart ? 1 : 0) : current.lock_on_start;
    const autoBackupEnabled =
      patch.autoBackupEnabled !== undefined
        ? patch.autoBackupEnabled
          ? 1
          : 0
        : current.auto_backup_enabled;
    const backupRetention =
      patch.backupRetention !== undefined
        ? Math.max(1, Math.min(50, Number(patch.backupRetention) || 10))
        : current.backup_retention;
    const dashboardWidgets =
      patch.dashboardWidgets !== undefined
        ? JSON.stringify(patch.dashboardWidgets)
        : current.dashboard_widgets;

    db.prepare(
      `UPDATE user_settings SET
        theme = ?, accent_palette = ?, home_quote = ?, lock_on_start = ?,
        auto_backup_enabled = ?, backup_retention = ?, dashboard_widgets = ?, updated_at = ?
       WHERE id = 1`
    ).run(
      theme,
      accentPalette,
      homeQuote,
      lockOnStart,
      autoBackupEnabled,
      backupRetention,
      dashboardWidgets,
      now
    );

    return this.getSettings();
  }

  // ===== HOME DATA =====
  getHomeData() {
    const db = dbManager.getDb();
    const today = todayStr();

    const daily = db
      .prepare('SELECT * FROM daily_routines WHERE deleted_at IS NULL ORDER BY sort_order ASC, id ASC')
      .all()
      .map((r) => ({
        ...r,
        completed_today: r.last_completed_date === today ? Boolean(r.completed_today) : false,
      }));

    const todos = db
      .prepare('SELECT * FROM todos WHERE deleted_at IS NULL ORDER BY sort_order ASC, id ASC')
      .all()
      .map((t) => ({ ...t, checked: Boolean(t.checked) }));

    const schedules = db
      .prepare('SELECT * FROM schedules WHERE deleted_at IS NULL ORDER BY sort_order ASC, id ASC')
      .all();

    const categories = db
      .prepare(
        `SELECT c.*,
          (SELECT COUNT(*) FROM entries e WHERE e.category_id = c.id AND e.deleted_at IS NULL AND e.is_archived = 0) AS entry_count
         FROM categories c
         WHERE c.deleted_at IS NULL AND c.is_archived = 0
         ORDER BY c.sort_order ASC, c.id ASC`
      )
      .all();

    const gallery = db
      .prepare('SELECT * FROM gallery_items ORDER BY slot ASC, sort_order ASC, id ASC')
      .all()
      .map((g) => ({
        ...g,
        is_builtin: Boolean(g.is_builtin),
        url: g.is_builtin ? g.image_source : `planner-media://attachments/${encodeURIComponent(g.image_source)}`,
      }));

    const pinnedEntries = db
      .prepare(
        `SELECT e.id, e.name, e.pattern, e.is_pinned, e.is_favorite, e.updated_at, c.id AS category_id, c.name AS category_name
         FROM entries e
         JOIN categories c ON c.id = e.category_id
         WHERE e.deleted_at IS NULL AND c.deleted_at IS NULL AND e.is_archived = 0 AND (e.is_pinned = 1 OR e.is_favorite = 1)
         ORDER BY e.is_pinned DESC, e.updated_at DESC
         LIMIT 8`
      )
      .all();

    const settings = this.getSettings();
    const summary = this.getDashboardSummary();

    return {
      daily,
      todos,
      schedules,
      categories,
      gallery,
      pinnedEntries,
      settings,
      summary,
    };
  }

  getDashboardSummary() {
    const db = dbManager.getDb();
    const today = todayStr();

    const todoStats = db
      .prepare(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN checked = 1 THEN 1 ELSE 0 END) AS completed
         FROM todos WHERE deleted_at IS NULL`
      )
      .get();

    const habitTotal = db
      .prepare('SELECT COUNT(*) AS cnt FROM habits WHERE deleted_at IS NULL AND is_archived = 0')
      .get().cnt;

    const habitDoneToday = db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM habit_records hr
         JOIN habits h ON h.id = hr.habit_id
         WHERE hr.record_date = ? AND hr.completed = 1 AND h.deleted_at IS NULL AND h.is_archived = 0`
      )
      .get(today).cnt;

    const goalStats = db
      .prepare(
        `SELECT COUNT(*) AS active_count, COALESCE(AVG(progress), 0) AS avg_progress
         FROM goals WHERE deleted_at IS NULL AND status = 'active'`
      )
      .get();

    const entriesCount = db
      .prepare('SELECT COUNT(*) AS cnt FROM entries WHERE deleted_at IS NULL AND is_archived = 0')
      .get().cnt;

    const journalCount = db
      .prepare('SELECT COUNT(*) AS cnt FROM journal_entries WHERE deleted_at IS NULL')
      .get().cnt;

    const trashCount = this.getTrashCount();

    return {
      todosTotal: todoStats.total || 0,
      todosCompleted: todoStats.completed || 0,
      habitsTotal: habitTotal || 0,
      habitsDoneToday: habitDoneToday || 0,
      activeGoals: goalStats.active_count || 0,
      avgGoalProgress: Math.round(goalStats.avg_progress || 0),
      entriesCount: entriesCount || 0,
      journalCount: journalCount || 0,
      trashCount,
    };
  }

  // ===== DAILY ROUTINES =====
  addDaily(text = '') {
    const db = dbManager.getDb();
    const now = nowIso();
    const maxOrder =
      db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM daily_routines WHERE deleted_at IS NULL').get()
        .m + 1;
    const res = db
      .prepare(
        'INSERT INTO daily_routines (text, sort_order, completed_today, created_at, updated_at) VALUES (?, ?, 0, ?, ?)'
      )
      .run(String(text), maxOrder, now, now);
    return db.prepare('SELECT * FROM daily_routines WHERE id = ?').get(res.lastInsertRowid);
  }

  updateDaily(id, patch) {
    const db = dbManager.getDb();
    const existing = db.prepare('SELECT * FROM daily_routines WHERE id = ?').get(id);
    if (!existing) throw new Error('Daily routine item not found.');
    const now = nowIso();
    const today = todayStr();

    const text = patch.text !== undefined ? String(patch.text) : existing.text;
    let completedToday = existing.completed_today;
    let lastCompletedDate = existing.last_completed_date;

    if (patch.completed_today !== undefined) {
      completedToday = patch.completed_today ? 1 : 0;
      lastCompletedDate = completedToday ? today : null;
    }

    db.prepare(
      'UPDATE daily_routines SET text = ?, completed_today = ?, last_completed_date = ?, updated_at = ? WHERE id = ?'
    ).run(text, completedToday, lastCompletedDate, now, id);
    const updated = db.prepare('SELECT * FROM daily_routines WHERE id = ?').get(id);
    return {
      ...updated,
      completed_today: updated.last_completed_date === today ? Boolean(updated.completed_today) : false,
    };
  }

  deleteDaily(id) {
    const db = dbManager.getDb();
    db.prepare('UPDATE daily_routines SET deleted_at = ?, updated_at = ? WHERE id = ?').run(nowIso(), nowIso(), id);
    return { id };
  }

  // ===== TODOS =====
  addTodo(payload = {}) {
    const db = dbManager.getDb();
    const now = nowIso();
    const maxOrder =
      db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM todos WHERE deleted_at IS NULL').get().m + 1;
    const res = db
      .prepare(
        'INSERT INTO todos (text, checked, priority, due_date, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        String(payload.text || ''),
        payload.checked ? 1 : 0,
        String(payload.priority || 'normal'),
        payload.due_date || null,
        maxOrder,
        now,
        now
      );
    const row = db.prepare('SELECT * FROM todos WHERE id = ?').get(res.lastInsertRowid);
    return { ...row, checked: Boolean(row.checked) };
  }

  updateTodo(id, patch) {
    const db = dbManager.getDb();
    const existing = db.prepare('SELECT * FROM todos WHERE id = ?').get(id);
    if (!existing) throw new Error('To-do item not found.');
    const now = nowIso();
    db.prepare(
      'UPDATE todos SET text = ?, checked = ?, priority = ?, due_date = ?, updated_at = ? WHERE id = ?'
    ).run(
      patch.text !== undefined ? String(patch.text) : existing.text,
      patch.checked !== undefined ? (patch.checked ? 1 : 0) : existing.checked,
      patch.priority !== undefined ? String(patch.priority) : existing.priority,
      patch.due_date !== undefined ? patch.due_date : existing.due_date,
      now,
      id
    );
    const row = db.prepare('SELECT * FROM todos WHERE id = ?').get(id);
    return { ...row, checked: Boolean(row.checked) };
  }

  deleteTodo(id) {
    const db = dbManager.getDb();
    db.prepare('UPDATE todos SET deleted_at = ?, updated_at = ? WHERE id = ?').run(nowIso(), nowIso(), id);
    return { id };
  }

  // ===== SCHEDULES =====
  addSchedule(payload = {}) {
    const db = dbManager.getDb();
    const now = nowIso();
    const maxOrder =
      db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM schedules WHERE deleted_at IS NULL').get().m + 1;
    const res = db
      .prepare(
        'INSERT INTO schedules (title, day, time1, time2, color, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        String(payload.title || ''),
        String(payload.day || ''),
        String(payload.time1 || ''),
        String(payload.time2 || ''),
        String(payload.color || '#f6dede'),
        maxOrder,
        now,
        now
      );
    return db.prepare('SELECT * FROM schedules WHERE id = ?').get(res.lastInsertRowid);
  }

  updateSchedule(id, patch) {
    const db = dbManager.getDb();
    const existing = db.prepare('SELECT * FROM schedules WHERE id = ?').get(id);
    if (!existing) throw new Error('Schedule item not found.');
    const now = nowIso();
    db.prepare(
      'UPDATE schedules SET title = ?, day = ?, time1 = ?, time2 = ?, color = ?, updated_at = ? WHERE id = ?'
    ).run(
      patch.title !== undefined ? String(patch.title) : existing.title,
      patch.day !== undefined ? String(patch.day) : existing.day,
      patch.time1 !== undefined ? String(patch.time1) : existing.time1,
      patch.time2 !== undefined ? String(patch.time2) : existing.time2,
      patch.color !== undefined ? String(patch.color) : existing.color,
      now,
      id
    );
    return db.prepare('SELECT * FROM schedules WHERE id = ?').get(id);
  }

  deleteSchedule(id) {
    const db = dbManager.getDb();
    db.prepare('UPDATE schedules SET deleted_at = ?, updated_at = ? WHERE id = ?').run(nowIso(), nowIso(), id);
    return { id };
  }

  // ===== CATEGORIES =====
  listCategories({ includeArchived = false } = {}) {
    const db = dbManager.getDb();
    const sql = includeArchived
      ? 'SELECT * FROM categories WHERE deleted_at IS NULL ORDER BY sort_order ASC, id ASC'
      : 'SELECT * FROM categories WHERE deleted_at IS NULL AND is_archived = 0 ORDER BY sort_order ASC, id ASC';
    return db.prepare(sql).all();
  }

  addCategory({ name, icon = '📁', quote = 'write your thoughts here...' }) {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Category name cannot be empty.');
    const db = dbManager.getDb();
    const now = nowIso();
    const maxOrder =
      db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM categories WHERE deleted_at IS NULL').get().m + 1;
    const res = db
      .prepare(
        'INSERT INTO categories (name, icon, quote, sort_order, is_archived, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)'
      )
      .run(cleanName, String(icon || '📁').slice(0, 8), String(quote), maxOrder, now, now);
    return db.prepare('SELECT * FROM categories WHERE id = ?').get(res.lastInsertRowid);
  }

  updateCategory(id, patch) {
    const db = dbManager.getDb();
    const existing = db.prepare('SELECT * FROM categories WHERE id = ? AND deleted_at IS NULL').get(id);
    if (!existing) throw new Error('Category not found.');
    const now = nowIso();
    const name = patch.name !== undefined ? String(patch.name).trim() : existing.name;
    if (!name) throw new Error('Category name cannot be empty.');
    db.prepare(
      'UPDATE categories SET name = ?, icon = ?, quote = ?, is_archived = ?, updated_at = ? WHERE id = ?'
    ).run(
      name,
      patch.icon !== undefined ? String(patch.icon).slice(0, 8) : existing.icon,
      patch.quote !== undefined ? String(patch.quote) : existing.quote,
      patch.is_archived !== undefined ? (patch.is_archived ? 1 : 0) : existing.is_archived,
      now,
      id
    );
    return db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  }

  deleteCategory(id) {
    const db = dbManager.getDb();
    const now = nowIso();
    db.prepare('UPDATE categories SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
    return { id };
  }

  getCategoryDetail(categoryId, { includeArchived = false } = {}) {
    const db = dbManager.getDb();
    const category = db.prepare('SELECT * FROM categories WHERE id = ? AND deleted_at IS NULL').get(categoryId);
    if (!category) throw new Error('Category not found.');

    const entries = db
      .prepare(
        `SELECT e.*,
          (SELECT COUNT(*) FROM entry_pages p WHERE p.entry_id = e.id AND p.deleted_at IS NULL) AS page_count,
          (SELECT COUNT(*) FROM entry_todos t WHERE t.entry_id = e.id AND t.deleted_at IS NULL) AS todo_count
         FROM entries e
         WHERE e.category_id = ? AND e.deleted_at IS NULL ${includeArchived ? '' : 'AND e.is_archived = 0'}
         ORDER BY e.is_pinned DESC, e.sort_order ASC, e.id ASC`
      )
      .all(categoryId)
      .map((e) => {
        const tags = db
          .prepare(
            `SELECT t.* FROM tags t
             JOIN entry_tags et ON et.tag_id = t.id
             WHERE et.entry_id = ?
             ORDER BY t.name ASC`
          )
          .all(e.id);
        return {
          ...e,
          is_pinned: Boolean(e.is_pinned),
          is_favorite: Boolean(e.is_favorite),
          is_archived: Boolean(e.is_archived),
          tags,
        };
      });

    const reminders = db
      .prepare(
        'SELECT * FROM category_reminders WHERE category_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, id ASC'
      )
      .all(categoryId)
      .map((r) => ({ ...r, checked: Boolean(r.checked) }));

    return { category, entries, reminders };
  }

  // ===== CATEGORY REMINDERS =====
  addReminder(categoryId, text = '') {
    const db = dbManager.getDb();
    const cat = db.prepare('SELECT id FROM categories WHERE id = ? AND deleted_at IS NULL').get(categoryId);
    if (!cat) throw new Error('Category not found.');
    const now = nowIso();
    const maxOrder =
      db
        .prepare(
          'SELECT COALESCE(MAX(sort_order), -1) AS m FROM category_reminders WHERE category_id = ? AND deleted_at IS NULL'
        )
        .get(categoryId).m + 1;
    const res = db
      .prepare(
        'INSERT INTO category_reminders (category_id, text, checked, sort_order, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?)'
      )
      .run(categoryId, String(text), maxOrder, now, now);
    const row = db.prepare('SELECT * FROM category_reminders WHERE id = ?').get(res.lastInsertRowid);
    return { ...row, checked: Boolean(row.checked) };
  }

  updateReminder(id, patch) {
    const db = dbManager.getDb();
    const existing = db.prepare('SELECT * FROM category_reminders WHERE id = ?').get(id);
    if (!existing) throw new Error('Reminder not found.');
    const now = nowIso();
    db.prepare('UPDATE category_reminders SET text = ?, checked = ?, remind_at = ?, updated_at = ? WHERE id = ?').run(
      patch.text !== undefined ? String(patch.text) : existing.text,
      patch.checked !== undefined ? (patch.checked ? 1 : 0) : existing.checked,
      patch.remind_at !== undefined ? patch.remind_at : existing.remind_at,
      now,
      id
    );
    const row = db.prepare('SELECT * FROM category_reminders WHERE id = ?').get(id);
    return { ...row, checked: Boolean(row.checked) };
  }

  deleteReminder(id) {
    const db = dbManager.getDb();
    db.prepare('UPDATE category_reminders SET deleted_at = ?, updated_at = ? WHERE id = ?').run(
      nowIso(),
      nowIso(),
      id
    );
    return { id };
  }

  // ===== ENTRIES =====
  addEntry({ categoryId, name, pattern }) {
    const db = dbManager.getDb();
    const cat = db.prepare('SELECT id FROM categories WHERE id = ? AND deleted_at IS NULL').get(categoryId);
    if (!cat) throw new Error('Category not found.');
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Entry name cannot be empty.');
    const patterns = ['folder-1', 'folder-2', 'folder-3', 'folder-4', 'folder-5', 'folder-6'];
    const chosenPattern = patterns.includes(pattern)
      ? pattern
      : patterns[Math.floor(Math.random() * patterns.length)];

    const now = nowIso();
    const maxOrder =
      db
        .prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM entries WHERE category_id = ? AND deleted_at IS NULL')
        .get(categoryId).m + 1;

    const res = db
      .prepare(
        `INSERT INTO entries (category_id, name, pattern, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(categoryId, cleanName, chosenPattern, maxOrder, now, now);

    const row = db.prepare('SELECT * FROM entries WHERE id = ?').get(res.lastInsertRowid);
    return {
      ...row,
      is_pinned: Boolean(row.is_pinned),
      is_favorite: Boolean(row.is_favorite),
      is_archived: Boolean(row.is_archived),
      tags: [],
    };
  }

  updateEntry(id, patch) {
    const db = dbManager.getDb();
    const existing = db.prepare('SELECT * FROM entries WHERE id = ? AND deleted_at IS NULL').get(id);
    if (!existing) throw new Error('Entry not found.');
    const now = nowIso();
    const name = patch.name !== undefined ? String(patch.name).trim() : existing.name;
    if (!name) throw new Error('Entry name cannot be empty.');

    db.prepare(
      `UPDATE entries SET
        name = ?, pattern = ?, divider_note = ?,
        is_pinned = ?, is_favorite = ?, is_archived = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      name,
      patch.pattern !== undefined ? String(patch.pattern) : existing.pattern,
      patch.divider_note !== undefined ? String(patch.divider_note) : existing.divider_note,
      patch.is_pinned !== undefined ? (patch.is_pinned ? 1 : 0) : existing.is_pinned,
      patch.is_favorite !== undefined ? (patch.is_favorite ? 1 : 0) : existing.is_favorite,
      patch.is_archived !== undefined ? (patch.is_archived ? 1 : 0) : existing.is_archived,
      now,
      id
    );
    const row = db.prepare('SELECT * FROM entries WHERE id = ?').get(id);
    return {
      ...row,
      is_pinned: Boolean(row.is_pinned),
      is_favorite: Boolean(row.is_favorite),
      is_archived: Boolean(row.is_archived),
    };
  }

  reorderEntries(categoryId, orderedIds) {
    const db = dbManager.getDb();
    const now = nowIso();
    const stmt = db.prepare('UPDATE entries SET sort_order = ?, updated_at = ? WHERE id = ? AND category_id = ?');
    const tx = db.transaction(() => {
      orderedIds.forEach((id, idx) => {
        stmt.run(idx, now, id, categoryId);
      });
    });
    tx();
    return { ok: true };
  }

  deleteEntry(id) {
    const db = dbManager.getDb();
    const now = nowIso();
    db.prepare('UPDATE entries SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
    return { id };
  }

  getEntryDetail(entryId) {
    const db = dbManager.getDb();
    const entry = db
      .prepare(
        `SELECT e.*, c.name AS category_name, c.icon AS category_icon
         FROM entries e
         JOIN categories c ON c.id = e.category_id
         WHERE e.id = ? AND e.deleted_at IS NULL AND c.deleted_at IS NULL`
      )
      .get(entryId);
    if (!entry) throw new Error('Entry not found.');

    const pages = db
      .prepare('SELECT * FROM entry_pages WHERE entry_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, id ASC')
      .all(entryId);

    const todos = db
      .prepare('SELECT * FROM entry_todos WHERE entry_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, id ASC')
      .all(entryId)
      .map((t) => ({ ...t, checked: Boolean(t.checked) }));

    const tags = db
      .prepare(
        `SELECT t.* FROM tags t
         JOIN entry_tags et ON et.tag_id = t.id
         WHERE et.entry_id = ?
         ORDER BY t.name ASC`
      )
      .all(entryId);

    const attachments = db
      .prepare('SELECT * FROM attachments WHERE entry_id = ? AND deleted_at IS NULL ORDER BY id DESC')
      .all(entryId)
      .map((a) => ({
        ...a,
        url: `planner-media://attachments/${encodeURIComponent(a.stored_name)}`,
      }));

    const allTags = db.prepare('SELECT * FROM tags ORDER BY name ASC').all();

    return {
      entry: {
        ...entry,
        is_pinned: Boolean(entry.is_pinned),
        is_favorite: Boolean(entry.is_favorite),
        is_archived: Boolean(entry.is_archived),
      },
      pages,
      todos,
      tags,
      allTags,
      attachments,
    };
  }

  // ===== ENTRY PAGES =====
  addEntryPage(entryId, title = '') {
    const db = dbManager.getDb();
    const entry = db.prepare('SELECT id FROM entries WHERE id = ? AND deleted_at IS NULL').get(entryId);
    if (!entry) throw new Error('Entry not found.');
    const now = nowIso();
    const maxOrder =
      db
        .prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM entry_pages WHERE entry_id = ? AND deleted_at IS NULL')
        .get(entryId).m + 1;
    const res = db
      .prepare(
        'INSERT INTO entry_pages (entry_id, title, content_html, content_text, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(entryId, String(title), '', '', maxOrder, now, now);
    return db.prepare('SELECT * FROM entry_pages WHERE id = ?').get(res.lastInsertRowid);
  }

  updateEntryPage(pageId, patch) {
    const db = dbManager.getDb();
    const existing = db.prepare('SELECT * FROM entry_pages WHERE id = ? AND deleted_at IS NULL').get(pageId);
    if (!existing) throw new Error('Notebook page not found.');

    // Prevent overwriting newer data if client passes expectedUpdatedAt and a newer version exists
    if (patch.expectedUpdatedAt && existing.updated_at > patch.expectedUpdatedAt && !patch.force) {
      throw new Error('CONFLICT: A newer version of this page was already saved.');
    }

    const now = nowIso();
    const contentHtml = patch.content_html !== undefined ? String(patch.content_html) : existing.content_html;
    const contentText = patch.content_html !== undefined ? stripHtml(contentHtml) : existing.content_text;
    const title = patch.title !== undefined ? String(patch.title) : existing.title;

    db.prepare('UPDATE entry_pages SET title = ?, content_html = ?, content_text = ?, updated_at = ? WHERE id = ?').run(
      title,
      contentHtml,
      contentText,
      now,
      pageId
    );
    return db.prepare('SELECT * FROM entry_pages WHERE id = ?').get(pageId);
  }

  deleteEntryPage(pageId) {
    const db = dbManager.getDb();
    const now = nowIso();
    db.prepare('UPDATE entry_pages SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, pageId);
    return { id: pageId };
  }

  // ===== ENTRY TODOS =====
  addEntryTodo(entryId, text = '') {
    const db = dbManager.getDb();
    const entry = db.prepare('SELECT id FROM entries WHERE id = ? AND deleted_at IS NULL').get(entryId);
    if (!entry) throw new Error('Entry not found.');
    const now = nowIso();
    const maxOrder =
      db
        .prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM entry_todos WHERE entry_id = ? AND deleted_at IS NULL')
        .get(entryId).m + 1;
    const res = db
      .prepare(
        'INSERT INTO entry_todos (entry_id, text, checked, sort_order, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?)'
      )
      .run(entryId, String(text), maxOrder, now, now);
    const row = db.prepare('SELECT * FROM entry_todos WHERE id = ?').get(res.lastInsertRowid);
    return { ...row, checked: Boolean(row.checked) };
  }

  updateEntryTodo(id, patch) {
    const db = dbManager.getDb();
    const existing = db.prepare('SELECT * FROM entry_todos WHERE id = ?').get(id);
    if (!existing) throw new Error('Entry task not found.');
    const now = nowIso();
    db.prepare('UPDATE entry_todos SET text = ?, checked = ?, updated_at = ? WHERE id = ?').run(
      patch.text !== undefined ? String(patch.text) : existing.text,
      patch.checked !== undefined ? (patch.checked ? 1 : 0) : existing.checked,
      now,
      id
    );
    const row = db.prepare('SELECT * FROM entry_todos WHERE id = ?').get(id);
    return { ...row, checked: Boolean(row.checked) };
  }

  deleteEntryTodo(id) {
    const db = dbManager.getDb();
    db.prepare('UPDATE entry_todos SET deleted_at = ?, updated_at = ? WHERE id = ?').run(nowIso(), nowIso(), id);
    return { id };
  }

  // ===== TAGS =====
  listTags() {
    return dbManager.getDb().prepare('SELECT * FROM tags ORDER BY name ASC').all();
  }

  addTagToEntry(entryId, tagName, color = '#f6dede') {
    const clean = String(tagName || '').trim().toLowerCase();
    if (!clean) throw new Error('Tag name cannot be empty.');
    const db = dbManager.getDb();
    const now = nowIso();

    const tx = db.transaction(() => {
      let tag = db.prepare('SELECT * FROM tags WHERE name = ?').get(clean);
      if (!tag) {
        const res = db.prepare('INSERT INTO tags (name, color, created_at) VALUES (?, ?, ?)').run(clean, color, now);
        tag = db.prepare('SELECT * FROM tags WHERE id = ?').get(res.lastInsertRowid);
      }
      db.prepare('INSERT OR IGNORE INTO entry_tags (entry_id, tag_id) VALUES (?, ?)').run(entryId, tag.id);
      return tag;
    });

    return tx();
  }

  removeTagFromEntry(entryId, tagId) {
    dbManager.getDb().prepare('DELETE FROM entry_tags WHERE entry_id = ? AND tag_id = ?').run(entryId, tagId);
    return { entryId, tagId };
  }

  // ===== ATTACHMENTS & GALLERY =====
  saveAttachmentFromPath({ filePath, entryId = null, journalId = null }) {
    if (!filePath || !fs.existsSync(filePath)) {
      throw new Error('Selected file does not exist.');
    }
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      throw new Error('Selected item is not a file.');
    }
    if (stat.size > MAX_ATTACHMENT_BYTES) {
      throw new Error('File exceeds the 50 MB attachment limit.');
    }

    const originalName = path.basename(filePath);
    const ext = path.extname(originalName).toLowerCase();
    const mimeType = MIME_BY_EXT[ext] || 'application/octet-stream';
    const storedName = `${crypto.randomUUID()}${ext}`;

    const { attachmentsDir } = dbManager.getPaths();
    const destPath = path.join(attachmentsDir, storedName);
    const buf = fs.readFileSync(filePath);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    fs.writeFileSync(destPath, buf);

    const db = dbManager.getDb();
    const now = nowIso();
    const res = db
      .prepare(
        `INSERT INTO attachments (entry_id, journal_id, original_name, stored_name, mime_type, size_bytes, sha256, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(entryId || null, journalId || null, originalName, storedName, mimeType, stat.size, sha256, now);

    const row = db.prepare('SELECT * FROM attachments WHERE id = ?').get(res.lastInsertRowid);
    return {
      ...row,
      url: `planner-media://attachments/${encodeURIComponent(row.stored_name)}`,
    };
  }

  deleteAttachment(id) {
    const db = dbManager.getDb();
    db.prepare('UPDATE attachments SET deleted_at = ? WHERE id = ?').run(nowIso(), id);
    return { id };
  }

  getAttachmentPath(storedName) {
    const safeName = path.basename(String(storedName || ''));
    if (!safeName || safeName !== storedName) {
      throw new Error('Invalid attachment reference.');
    }
    const { attachmentsDir } = dbManager.getPaths();
    const full = path.join(attachmentsDir, safeName);
    if (!full.startsWith(attachmentsDir)) {
      throw new Error('Invalid attachment path.');
    }
    return full;
  }

  replaceGalleryItem(slot, filePath, index = 0) {
    const attachment = this.saveAttachmentFromPath({ filePath });
    const db = dbManager.getDb();
    const now = nowIso();

    const items = db
      .prepare('SELECT * FROM gallery_items WHERE slot = ? ORDER BY sort_order ASC, id ASC')
      .all(slot);

    if (items[index]) {
      db.prepare(
        'UPDATE gallery_items SET image_source = ?, is_builtin = 0, attachment_id = ?, updated_at = ? WHERE id = ?'
      ).run(attachment.stored_name, attachment.id, now, items[index].id);
    } else {
      db.prepare(
        'INSERT INTO gallery_items (slot, image_source, caption, is_builtin, attachment_id, sort_order, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?, ?, ?)'
      ).run(slot, attachment.stored_name, attachment.original_name, attachment.id, index, now, now);
    }

    return this.getHomeData().gallery;
  }

  resetGalleryDefaults() {
    const db = dbManager.getDb();
    db.prepare('DELETE FROM gallery_items').run();
    const { seedDefaults } = require('../db/migrations.cjs');
    seedDefaults(db);
    return this.getHomeData().gallery;
  }

  // ===== JOURNAL =====
  listJournalEntries() {
    const db = dbManager.getDb();
    return db
      .prepare('SELECT * FROM journal_entries WHERE deleted_at IS NULL ORDER BY entry_date DESC, id DESC')
      .all()
      .map((j) => ({ ...j, is_favorite: Boolean(j.is_favorite) }));
  }

  saveJournalEntry(payload) {
    const db = dbManager.getDb();
    const now = nowIso();
    const entryDate = String(payload.entry_date || todayStr());
    const title = String(payload.title || '');
    const mood = String(payload.mood || '🌸');
    const contentHtml = String(payload.content_html || '');
    const contentText = stripHtml(contentHtml);
    const gratitude = String(payload.gratitude || '');
    const reflection = String(payload.reflection || '');
    const isFavorite = payload.is_favorite ? 1 : 0;

    if (payload.id) {
      const existing = db.prepare('SELECT * FROM journal_entries WHERE id = ? AND deleted_at IS NULL').get(payload.id);
      if (!existing) throw new Error('Journal entry not found.');
      db.prepare(
        `UPDATE journal_entries SET
          entry_date = ?, title = ?, mood = ?, content_html = ?, content_text = ?,
          gratitude = ?, reflection = ?, is_favorite = ?, updated_at = ?
         WHERE id = ?`
      ).run(entryDate, title, mood, contentHtml, contentText, gratitude, reflection, isFavorite, now, payload.id);
      const row = db.prepare('SELECT * FROM journal_entries WHERE id = ?').get(payload.id);
      return { ...row, is_favorite: Boolean(row.is_favorite) };
    } else {
      const res = db
        .prepare(
          `INSERT INTO journal_entries (
            entry_date, title, mood, content_html, content_text, gratitude, reflection, is_favorite, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(entryDate, title, mood, contentHtml, contentText, gratitude, reflection, isFavorite, now, now);
      const row = db.prepare('SELECT * FROM journal_entries WHERE id = ?').get(res.lastInsertRowid);
      return { ...row, is_favorite: Boolean(row.is_favorite) };
    }
  }

  deleteJournalEntry(id) {
    const db = dbManager.getDb();
    db.prepare('UPDATE journal_entries SET deleted_at = ?, updated_at = ? WHERE id = ?').run(nowIso(), nowIso(), id);
    return { id };
  }

  // ===== HABITS =====
  listHabits(days = 7) {
    const db = dbManager.getDb();
    const habits = db
      .prepare('SELECT * FROM habits WHERE deleted_at IS NULL AND is_archived = 0 ORDER BY sort_order ASC, id ASC')
      .all();

    const dateList = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      dateList.push(d.toISOString().slice(0, 10));
    }

    const recordsStmt = db.prepare('SELECT record_date, completed FROM habit_records WHERE habit_id = ?');
    return {
      dates: dateList,
      habits: habits.map((h) => {
        const recs = recordsStmt.all(h.id);
        const completedDates = new Set(recs.filter((r) => r.completed).map((r) => r.record_date));
        // Compute current streak ending today or yesterday
        let streak = 0;
        const cursor = new Date();
        if (!completedDates.has(cursor.toISOString().slice(0, 10))) {
          cursor.setDate(cursor.getDate() - 1);
        }
        while (completedDates.has(cursor.toISOString().slice(0, 10))) {
          streak++;
          cursor.setDate(cursor.getDate() - 1);
        }
        return {
          ...h,
          completedDates: Array.from(completedDates),
          streak,
        };
      }),
    };
  }

  addHabit({ name, emoji = '✨', target_per_week = 7, color = '#e6eadf' }) {
    const clean = String(name || '').trim();
    if (!clean) throw new Error('Habit name cannot be empty.');
    const db = dbManager.getDb();
    const now = nowIso();
    const maxOrder =
      db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM habits WHERE deleted_at IS NULL').get().m + 1;
    const res = db
      .prepare(
        'INSERT INTO habits (name, emoji, target_per_week, color, sort_order, is_archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)'
      )
      .run(clean, String(emoji || '✨').slice(0, 8), Math.max(1, Math.min(7, Number(target_per_week) || 7)), String(color), maxOrder, now, now);
    return db.prepare('SELECT * FROM habits WHERE id = ?').get(res.lastInsertRowid);
  }

  toggleHabitRecord(habitId, recordDate) {
    const db = dbManager.getDb();
    const habit = db.prepare('SELECT id FROM habits WHERE id = ? AND deleted_at IS NULL').get(habitId);
    if (!habit) throw new Error('Habit not found.');
    const dateStr = String(recordDate || todayStr());
    const existing = db
      .prepare('SELECT * FROM habit_records WHERE habit_id = ? AND record_date = ?')
      .get(habitId, dateStr);
    if (existing) {
      const next = existing.completed ? 0 : 1;
      db.prepare('UPDATE habit_records SET completed = ? WHERE id = ?').run(next, existing.id);
    } else {
      db.prepare('INSERT INTO habit_records (habit_id, record_date, completed, created_at) VALUES (?, ?, 1, ?)').run(
        habitId,
        dateStr,
        nowIso()
      );
    }
    return this.listHabits(7);
  }

  deleteHabit(id) {
    const db = dbManager.getDb();
    db.prepare('UPDATE habits SET deleted_at = ?, updated_at = ? WHERE id = ?').run(nowIso(), nowIso(), id);
    return { id };
  }

  // ===== GOALS =====
  listGoals() {
    const db = dbManager.getDb();
    return db
      .prepare('SELECT * FROM goals WHERE deleted_at IS NULL ORDER BY is_pinned DESC, id DESC')
      .all()
      .map((g) => {
        let milestones;
        try {
          milestones = JSON.parse(g.milestones_json || '[]');
        } catch {
          milestones = [];
        }
        return { ...g, is_pinned: Boolean(g.is_pinned), milestones };
      });
  }

  saveGoal(payload) {
    const db = dbManager.getDb();
    const now = nowIso();
    const title = String(payload.title || '').trim();
    if (!title) throw new Error('Goal title cannot be empty.');
    const description = String(payload.description || '');
    const category = String(payload.category || 'personal');
    const targetDate = payload.target_date || null;
    const milestones = Array.isArray(payload.milestones) ? payload.milestones : [];
    const progress =
      milestones.length > 0
        ? Math.round((milestones.filter((m) => m.done).length / milestones.length) * 100)
        : Math.max(0, Math.min(100, Number(payload.progress) || 0));
    const status = payload.status || (progress >= 100 ? 'completed' : 'active');
    const isPinned = payload.is_pinned ? 1 : 0;

    if (payload.id) {
      db.prepare(
        `UPDATE goals SET
          title = ?, description = ?, category = ?, target_date = ?,
          progress = ?, status = ?, milestones_json = ?, is_pinned = ?, updated_at = ?
         WHERE id = ? AND deleted_at IS NULL`
      ).run(title, description, category, targetDate, progress, status, JSON.stringify(milestones), isPinned, now, payload.id);
      return this.listGoals().find((g) => g.id === payload.id);
    } else {
      const res = db
        .prepare(
          `INSERT INTO goals (
            title, description, category, target_date, progress, status, milestones_json, is_pinned, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(title, description, category, targetDate, progress, status, JSON.stringify(milestones), isPinned, now, now);
      return this.listGoals().find((g) => g.id === res.lastInsertRowid);
    }
  }

  deleteGoal(id) {
    const db = dbManager.getDb();
    db.prepare('UPDATE goals SET deleted_at = ?, updated_at = ? WHERE id = ?').run(nowIso(), nowIso(), id);
    return { id };
  }

  // ===== GLOBAL SEARCH =====
  globalSearch(query) {
    const q = String(query || '').trim();
    if (!q) return [];
    const like = `%${q}%`;
    const db = dbManager.getDb();
    const results = [];

    const cats = db
      .prepare('SELECT id, name, icon, quote FROM categories WHERE deleted_at IS NULL AND (name LIKE ? OR quote LIKE ?) LIMIT 10')
      .all(like, like);
    for (const c of cats) {
      results.push({ type: 'category', id: c.id, title: c.name, subtitle: c.quote, route: `/home/category/${c.id}` });
    }

    const entries = db
      .prepare(
        `SELECT e.id, e.name, e.divider_note, e.category_id, c.name AS category_name
         FROM entries e
         JOIN categories c ON c.id = e.category_id
         WHERE e.deleted_at IS NULL AND c.deleted_at IS NULL
           AND (e.name LIKE ? OR e.divider_note LIKE ?
                OR EXISTS (SELECT 1 FROM entry_tags et JOIN tags t ON t.id = et.tag_id WHERE et.entry_id = e.id AND t.name LIKE ?))
         LIMIT 15`
      )
      .all(like, like, like);
    for (const e of entries) {
      results.push({
        type: 'entry',
        id: e.id,
        title: e.name,
        subtitle: `in ${e.category_name}`,
        route: `/home/category/${e.category_id}/entry/${e.id}`,
      });
    }

    const pages = db
      .prepare(
        `SELECT p.id, p.entry_id, p.title, p.content_text, e.name AS entry_name, e.category_id, c.name AS category_name
         FROM entry_pages p
         JOIN entries e ON e.id = p.entry_id
         JOIN categories c ON c.id = e.category_id
         WHERE p.deleted_at IS NULL AND e.deleted_at IS NULL AND c.deleted_at IS NULL
           AND (p.title LIKE ? OR p.content_text LIKE ?)
         LIMIT 20`
      )
      .all(like, like);
    for (const p of pages) {
      results.push({
        type: 'note',
        id: p.id,
        title: p.title || `${p.entry_name} (page)`,
        subtitle: `${p.category_name} › ${p.entry_name}: ${p.content_text.slice(0, 80)}`,
        route: `/home/category/${p.category_id}/entry/${p.entry_id}`,
      });
    }

    const journals = db
      .prepare(
        `SELECT id, entry_date, title, mood, content_text, gratitude, reflection
         FROM journal_entries
         WHERE deleted_at IS NULL AND (title LIKE ? OR content_text LIKE ? OR gratitude LIKE ? OR reflection LIKE ?)
         LIMIT 15`
      )
      .all(like, like, like, like);
    for (const j of journals) {
      results.push({
        type: 'journal',
        id: j.id,
        title: `${j.mood} ${j.title || j.entry_date}`,
        subtitle: j.content_text.slice(0, 80) || j.entry_date,
        route: `/journal?id=${j.id}`,
      });
    }

    const todos = db
      .prepare('SELECT id, text, checked FROM todos WHERE deleted_at IS NULL AND text LIKE ? LIMIT 10')
      .all(like);
    for (const t of todos) {
      results.push({
        type: 'todo',
        id: t.id,
        title: t.text,
        subtitle: t.checked ? 'Home To-Do (completed)' : 'Home To-Do',
        route: '/home',
      });
    }

    const routines = db
      .prepare('SELECT id, text FROM daily_routines WHERE deleted_at IS NULL AND text LIKE ? LIMIT 10')
      .all(like);
    for (const r of routines) {
      results.push({ type: 'routine', id: r.id, title: r.text, subtitle: 'Daily Routine', route: '/home' });
    }

    const schedules = db
      .prepare('SELECT id, title, day, time1, time2 FROM schedules WHERE deleted_at IS NULL AND (title LIKE ? OR day LIKE ?) LIMIT 10')
      .all(like, like);
    for (const s of schedules) {
      results.push({
        type: 'schedule',
        id: s.id,
        title: s.title || '(untitled event)',
        subtitle: `${s.day} ${s.time1}${s.time2 ? ' - ' + s.time2 : ''}`.trim(),
        route: '/home',
      });
    }

    const goals = db
      .prepare('SELECT id, title, description FROM goals WHERE deleted_at IS NULL AND (title LIKE ? OR description LIKE ?) LIMIT 10')
      .all(like, like);
    for (const g of goals) {
      results.push({ type: 'goal', id: g.id, title: g.title, subtitle: g.description.slice(0, 80), route: '/habits-goals' });
    }

    return results;
  }

  // ===== TRASH & RECOVERY =====
  getTrashCount() {
    const db = dbManager.getDb();
    const tables = [
      'categories',
      'entries',
      'entry_pages',
      'entry_todos',
      'category_reminders',
      'daily_routines',
      'todos',
      'schedules',
      'journal_entries',
      'habits',
      'goals',
      'attachments',
    ];
    let total = 0;
    for (const t of tables) {
      total += db.prepare(`SELECT COUNT(*) AS c FROM ${t} WHERE deleted_at IS NOT NULL`).get().c;
    }
    return total;
  }

  listTrash() {
    const db = dbManager.getDb();
    const items = [];
    const add = (table, type, labelCol) => {
      const rows = db.prepare(`SELECT id, ${labelCol} AS label, deleted_at FROM ${table} WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC`).all();
      for (const r of rows) {
        items.push({ table, type, id: r.id, label: r.label || '(untitled)', deletedAt: r.deleted_at });
      }
    };
    add('categories', 'Category', 'name');
    add('entries', 'Entry Folder', 'name');
    add('entry_pages', 'Notebook Page', 'COALESCE(NULLIF(title, \'\'), substr(content_text, 1, 50))');
    add('journal_entries', 'Journal Entry', 'COALESCE(NULLIF(title, \'\'), entry_date)');
    add('daily_routines', 'Daily Routine', 'text');
    add('todos', 'Home To-Do', 'text');
    add('schedules', 'Schedule Event', 'title');
    add('category_reminders', 'Reminder', 'text');
    add('entry_todos', 'Entry To-Do', 'text');
    add('habits', 'Habit', 'name');
    add('goals', 'Goal', 'title');
    add('attachments', 'Attachment', 'original_name');

    items.sort((a, b) => (b.deletedAt || '').localeCompare(a.deletedAt || ''));
    return items;
  }

  restoreTrashItem(table, id) {
    const allowed = new Set([
      'categories',
      'entries',
      'entry_pages',
      'entry_todos',
      'category_reminders',
      'daily_routines',
      'todos',
      'schedules',
      'journal_entries',
      'habits',
      'goals',
      'attachments',
    ]);
    if (!allowed.has(table)) throw new Error('Invalid trash item type.');
    const db = dbManager.getDb();
    db.prepare(`UPDATE ${table} SET deleted_at = NULL WHERE id = ?`).run(id);
    return { table, id };
  }

  permanentDeleteTrashItem(table, id) {
    const allowed = new Set([
      'categories',
      'entries',
      'entry_pages',
      'entry_todos',
      'category_reminders',
      'daily_routines',
      'todos',
      'schedules',
      'journal_entries',
      'habits',
      'goals',
      'attachments',
    ]);
    if (!allowed.has(table)) throw new Error('Invalid trash item type.');
    const db = dbManager.getDb();

    if (table === 'attachments') {
      const att = db.prepare('SELECT stored_name FROM attachments WHERE id = ?').get(id);
      if (att) {
        try {
          const fullPath = this.getAttachmentPath(att.stored_name);
          if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
        } catch (err) {
          logger.warn('Failed to remove attachment file during permanent delete', { error: err.message });
        }
      }
    }

    db.prepare(`DELETE FROM ${table} WHERE id = ? AND deleted_at IS NOT NULL`).run(id);
    return { table, id };
  }

  emptyTrash() {
    const items = this.listTrash();
    for (const item of items) {
      this.permanentDeleteTrashItem(item.table, item.id);
    }
    return { deleted: items.length };
  }
}

module.exports = new PlannerService();
module.exports.stripHtml = stripHtml;
