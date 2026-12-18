const fs = require('fs');
const dbManager = require('../db/connection.cjs');
const { stripHtml } = require('./plannerService.cjs');
const logger = require('../utils/logger.cjs');

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

class ExportImportService {
  buildFullExportPayload() {
    const db = dbManager.getDb();
    const profile = db
      .prepare('SELECT username, display_name, avatar_emoji, bio, created_at FROM profiles WHERE id = 1')
      .get();
    const settings = db
      .prepare(
        'SELECT theme, accent_palette, home_quote, dashboard_widgets FROM user_settings WHERE id = 1'
      )
      .get();

    const categories = db.prepare('SELECT * FROM categories WHERE deleted_at IS NULL ORDER BY sort_order ASC, id ASC').all();
    const reminders = db.prepare('SELECT * FROM category_reminders WHERE deleted_at IS NULL ORDER BY sort_order ASC, id ASC').all();
    const entries = db.prepare('SELECT * FROM entries WHERE deleted_at IS NULL ORDER BY sort_order ASC, id ASC').all();
    const pages = db.prepare('SELECT * FROM entry_pages WHERE deleted_at IS NULL ORDER BY sort_order ASC, id ASC').all();
    const entryTodos = db.prepare('SELECT * FROM entry_todos WHERE deleted_at IS NULL ORDER BY sort_order ASC, id ASC').all();
    const tags = db.prepare('SELECT * FROM tags ORDER BY name ASC').all();
    const entryTags = db.prepare('SELECT * FROM entry_tags').all();
    const daily = db.prepare('SELECT * FROM daily_routines WHERE deleted_at IS NULL ORDER BY sort_order ASC, id ASC').all();
    const todos = db.prepare('SELECT * FROM todos WHERE deleted_at IS NULL ORDER BY sort_order ASC, id ASC').all();
    const schedules = db.prepare('SELECT * FROM schedules WHERE deleted_at IS NULL ORDER BY sort_order ASC, id ASC').all();
    const journal = db.prepare('SELECT * FROM journal_entries WHERE deleted_at IS NULL ORDER BY entry_date DESC, id DESC').all();
    const habits = db.prepare('SELECT * FROM habits WHERE deleted_at IS NULL ORDER BY sort_order ASC, id ASC').all();
    const habitRecords = db.prepare('SELECT * FROM habit_records').all();
    const goals = db.prepare('SELECT * FROM goals WHERE deleted_at IS NULL ORDER BY id DESC').all();

    return {
      format: 'digital-planner-export',
      formatVersion: 1,
      exportedAt: new Date().toISOString(),
      profile: profile || null,
      settings: settings || null,
      data: {
        daily,
        todos,
        schedules,
        categories,
        reminders,
        entries,
        pages,
        entryTodos,
        tags,
        entryTags,
        journal,
        habits,
        habitRecords,
        goals,
      },
    };
  }

  exportJsonToFile(filePath) {
    const payload = this.buildFullExportPayload();
    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
    logger.info('Exported planner JSON', { filePath });
    return { filePath };
  }

  buildMarkdownString() {
    const payload = this.buildFullExportPayload();
    const d = payload.data;
    const lines = [];
    lines.push(`# Digital Planner Archive`);
    lines.push(`Exported: ${payload.exportedAt}`);
    if (payload.profile) {
      lines.push(`Owner: ${payload.profile.display_name} (@${payload.profile.username})`);
    }
    lines.push('');

    lines.push('## Daily Routine');
    for (const item of d.daily) {
      lines.push(`- ${item.text}`);
    }
    lines.push('');

    lines.push('## Home To-Do List');
    for (const item of d.todos) {
      lines.push(`- [${item.checked ? 'x' : ' '}] ${item.text}`);
    }
    lines.push('');

    lines.push('## Schedule');
    for (const s of d.schedules) {
      lines.push(`- **${s.title || '(untitled)'}** — ${s.day} (${s.time1} - ${s.time2})`);
    }
    lines.push('');

    lines.push('## Categories & Notebooks');
    for (const cat of d.categories) {
      lines.push(`### ${cat.icon || '📁'} ${cat.name}`);
      if (cat.quote) lines.push(`> ${cat.quote}`);
      lines.push('');

      const catRems = d.reminders.filter((r) => r.category_id === cat.id);
      if (catRems.length) {
        lines.push('**Reminders:**');
        for (const r of catRems) {
          lines.push(`- [${r.checked ? 'x' : ' '}] ${r.text}`);
        }
        lines.push('');
      }

      const catEntries = d.entries.filter((e) => e.category_id === cat.id);
      for (const entry of catEntries) {
        lines.push(`#### ${entry.name}`);
        if (entry.divider_note) lines.push(`*${entry.divider_note}*`);
        lines.push('');

        const entryPages = d.pages.filter((p) => p.entry_id === entry.id);
        entryPages.forEach((p, idx) => {
          lines.push(`##### Page ${idx + 1}${p.title ? `: ${p.title}` : ''}`);
          lines.push(p.content_text || stripHtml(p.content_html));
          lines.push('');
        });

        const eTodos = d.entryTodos.filter((t) => t.entry_id === entry.id);
        if (eTodos.length) {
          lines.push('**Entry To-Do:**');
          for (const t of eTodos) {
            lines.push(`- [${t.checked ? 'x' : ' '}] ${t.text}`);
          }
          lines.push('');
        }
      }
    }

    if (d.journal.length) {
      lines.push('## Journal Entries');
      for (const j of d.journal) {
        lines.push(`### ${j.entry_date} ${j.mood} ${j.title || ''}`.trim());
        if (j.gratitude) lines.push(`- **Gratitude:** ${j.gratitude}`);
        if (j.reflection) lines.push(`- **Reflection:** ${j.reflection}`);
        lines.push('');
        lines.push(j.content_text || stripHtml(j.content_html));
        lines.push('');
      }
    }

    if (d.goals.length) {
      lines.push('## Goals');
      for (const g of d.goals) {
        lines.push(`- **${g.title}** (${g.progress}% — ${g.status})${g.description ? ': ' + g.description : ''}`);
      }
      lines.push('');
    }

    return lines.join('\n');
  }

  exportMarkdownToFile(filePath) {
    const md = this.buildMarkdownString();
    fs.writeFileSync(filePath, md, 'utf8');
    logger.info('Exported planner Markdown', { filePath });
    return { filePath };
  }

  buildPrintableHtml({ scope = 'all', entryId = null } = {}) {
    const payload = this.buildFullExportPayload();
    const d = payload.data;

    let bodyHtml = '';
    if (scope === 'entry' && entryId) {
      const entry = d.entries.find((e) => e.id === Number(entryId));
      if (!entry) throw new Error('Entry not found for PDF export.');
      const cat = d.categories.find((c) => c.id === entry.category_id);
      const pages = d.pages.filter((p) => p.entry_id === entry.id);
      const eTodos = d.entryTodos.filter((t) => t.entry_id === entry.id);

      bodyHtml += `<h1>${escapeHtml(cat?.name || '')} — ${escapeHtml(entry.name)}</h1>`;
      if (entry.divider_note) bodyHtml += `<blockquote>${escapeHtml(entry.divider_note)}</blockquote>`;
      pages.forEach((p, idx) => {
        bodyHtml += `<div class="card"><h3>Page ${idx + 1}${p.title ? `: ${escapeHtml(p.title)}` : ''}</h3><div>${p.content_html || '<p>(empty)</p>'}</div></div>`;
      });
      if (eTodos.length) {
        bodyHtml += `<h3>To-Do</h3><ul>${eTodos.map((t) => `<li>[${t.checked ? '✓' : ' '}] ${escapeHtml(t.text)}</li>`).join('')}</ul>`;
      }
    } else {
      bodyHtml += `<h1>Digital Planner Archive</h1><p class="meta">Exported ${escapeHtml(payload.exportedAt)}</p>`;
      if (d.todos.length) {
        bodyHtml += `<h2>Home To-Do List</h2><ul>${d.todos.map((t) => `<li>[${t.checked ? '✓' : ' '}] ${escapeHtml(t.text)}</li>`).join('')}</ul>`;
      }
      for (const cat of d.categories) {
        bodyHtml += `<h2>${escapeHtml(cat.icon)} ${escapeHtml(cat.name)}</h2>`;
        const catEntries = d.entries.filter((e) => e.category_id === cat.id);
        for (const entry of catEntries) {
          bodyHtml += `<h3>${escapeHtml(entry.name)}</h3>`;
          const pages = d.pages.filter((p) => p.entry_id === entry.id);
          for (const p of pages) {
            bodyHtml += `<div class="card">${p.content_html || ''}</div>`;
          }
        }
      }
      if (d.journal.length) {
        bodyHtml += `<h2>Journal</h2>`;
        for (const j of d.journal) {
          bodyHtml += `<div class="card"><h3>${escapeHtml(j.entry_date)} ${escapeHtml(j.mood)} ${escapeHtml(j.title)}</h3>${j.content_html || ''}</div>`;
        }
      }
    }

    return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  body { font-family: Georgia, serif; color: #3f4a3c; background: #fffdf7; padding: 32px; line-height: 1.6; }
  h1, h2, h3 { color: #5c4033; }
  .meta { color: #7a8a6f; font-size: 12px; }
  .card { background: #fff; border: 1px solid #e6cfc2; border-radius: 12px; padding: 14px 18px; margin: 12px 0; }
  blockquote { border-left: 3px solid #cfaea3; margin: 8px 0; padding: 6px 12px; background: #f7f3ef; }
</style>
</head>
<body>${bodyHtml}</body>
</html>`;
  }

  validateImportJson(rawTextOrObj) {
    let parsed = rawTextOrObj;
    if (typeof rawTextOrObj === 'string') {
      try {
        parsed = JSON.parse(rawTextOrObj);
      } catch {
        return { valid: false, error: 'File is not valid JSON.' };
      }
    }
    if (!parsed || typeof parsed !== 'object') {
      return { valid: false, error: 'Invalid export object.' };
    }
    if (parsed.format !== 'digital-planner-export' || !parsed.data || typeof parsed.data !== 'object') {
      return { valid: false, error: 'Not a recognized Digital Planner export file.' };
    }
    const d = parsed.data;
    const summary = {
      daily: Array.isArray(d.daily) ? d.daily.length : 0,
      todos: Array.isArray(d.todos) ? d.todos.length : 0,
      schedules: Array.isArray(d.schedules) ? d.schedules.length : 0,
      categories: Array.isArray(d.categories) ? d.categories.length : 0,
      entries: Array.isArray(d.entries) ? d.entries.length : 0,
      pages: Array.isArray(d.pages) ? d.pages.length : 0,
      journal: Array.isArray(d.journal) ? d.journal.length : 0,
      habits: Array.isArray(d.habits) ? d.habits.length : 0,
      goals: Array.isArray(d.goals) ? d.goals.length : 0,
    };
    return { valid: true, summary, payload: parsed };
  }

  importJsonFromFile(filePath) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const check = this.validateImportJson(raw);
    if (!check.valid) {
      throw new Error(check.error);
    }

    const d = check.payload.data;
    const db = dbManager.getDb();
    const now = new Date().toISOString();

    const importedCounts = {
      daily: 0,
      todos: 0,
      schedules: 0,
      categories: 0,
      entries: 0,
      pages: 0,
      journal: 0,
      habits: 0,
      goals: 0,
    };

    const tx = db.transaction(() => {
      if (Array.isArray(d.daily)) {
        const stmt = db.prepare(
          'INSERT INTO daily_routines (text, sort_order, completed_today, created_at, updated_at) VALUES (?, ?, 0, ?, ?)'
        );
        d.daily.forEach((item, idx) => {
          stmt.run(String(item.text || ''), idx, now, now);
          importedCounts.daily++;
        });
      }

      if (Array.isArray(d.todos)) {
        const stmt = db.prepare(
          'INSERT INTO todos (text, checked, priority, due_date, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        );
        d.todos.forEach((item, idx) => {
          stmt.run(
            String(item.text || ''),
            item.checked ? 1 : 0,
            String(item.priority || 'normal'),
            item.due_date || null,
            idx,
            now,
            now
          );
          importedCounts.todos++;
        });
      }

      if (Array.isArray(d.schedules)) {
        const stmt = db.prepare(
          'INSERT INTO schedules (title, day, time1, time2, color, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        );
        d.schedules.forEach((item, idx) => {
          stmt.run(
            String(item.title || ''),
            String(item.day || ''),
            String(item.time1 || ''),
            String(item.time2 || ''),
            String(item.color || '#f6dede'),
            idx,
            now,
            now
          );
          importedCounts.schedules++;
        });
      }

      // Map old category IDs -> new category IDs so we never overwrite existing categories
      const catIdMap = new Map();
      if (Array.isArray(d.categories)) {
        const catStmt = db.prepare(
          'INSERT INTO categories (name, icon, quote, sort_order, is_archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        );
        d.categories.forEach((c, idx) => {
          const res = catStmt.run(
            String(c.name || 'Imported Category'),
            String(c.icon || '📁'),
            String(c.quote || 'write your thoughts here...'),
            idx,
            c.is_archived ? 1 : 0,
            now,
            now
          );
          catIdMap.set(c.id, res.lastInsertRowid);
          importedCounts.categories++;
        });
      }

      if (Array.isArray(d.reminders)) {
        const remStmt = db.prepare(
          'INSERT INTO category_reminders (category_id, text, checked, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
        );
        d.reminders.forEach((r, idx) => {
          const newCatId = catIdMap.get(r.category_id);
          if (!newCatId) return;
          remStmt.run(newCatId, String(r.text || ''), r.checked ? 1 : 0, idx, now, now);
        });
      }

      const entryIdMap = new Map();
      if (Array.isArray(d.entries)) {
        const entryStmt = db.prepare(
          'INSERT INTO entries (category_id, name, pattern, divider_note, is_pinned, is_favorite, is_archived, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        d.entries.forEach((e, idx) => {
          const newCatId = catIdMap.get(e.category_id);
          if (!newCatId) return;
          const res = entryStmt.run(
            newCatId,
            String(e.name || 'Imported Entry'),
            String(e.pattern || 'folder-1'),
            String(e.divider_note || 'write your thoughts here...'),
            e.is_pinned ? 1 : 0,
            e.is_favorite ? 1 : 0,
            e.is_archived ? 1 : 0,
            idx,
            now,
            now
          );
          entryIdMap.set(e.id, res.lastInsertRowid);
          importedCounts.entries++;
        });
      }

      if (Array.isArray(d.pages)) {
        const pageStmt = db.prepare(
          'INSERT INTO entry_pages (entry_id, title, content_html, content_text, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        );
        d.pages.forEach((p, idx) => {
          const newEntryId = entryIdMap.get(p.entry_id);
          if (!newEntryId) return;
          const html = String(p.content_html || '');
          pageStmt.run(newEntryId, String(p.title || ''), html, stripHtml(html), idx, now, now);
          importedCounts.pages++;
        });
      }

      if (Array.isArray(d.entryTodos)) {
        const etStmt = db.prepare(
          'INSERT INTO entry_todos (entry_id, text, checked, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
        );
        d.entryTodos.forEach((t, idx) => {
          const newEntryId = entryIdMap.get(t.entry_id);
          if (!newEntryId) return;
          etStmt.run(newEntryId, String(t.text || ''), t.checked ? 1 : 0, idx, now, now);
        });
      }

      if (Array.isArray(d.journal)) {
        const jStmt = db.prepare(
          'INSERT INTO journal_entries (entry_date, title, mood, content_html, content_text, gratitude, reflection, is_favorite, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        d.journal.forEach((j) => {
          const html = String(j.content_html || '');
          jStmt.run(
            String(j.entry_date || now.slice(0, 10)),
            String(j.title || ''),
            String(j.mood || '🌸'),
            html,
            stripHtml(html),
            String(j.gratitude || ''),
            String(j.reflection || ''),
            j.is_favorite ? 1 : 0,
            now,
            now
          );
          importedCounts.journal++;
        });
      }

      if (Array.isArray(d.habits)) {
        const hStmt = db.prepare(
          'INSERT INTO habits (name, emoji, target_per_week, color, sort_order, is_archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        );
        d.habits.forEach((h, idx) => {
          hStmt.run(
            String(h.name || 'Habit'),
            String(h.emoji || '✨'),
            Number(h.target_per_week) || 7,
            String(h.color || '#e6eadf'),
            idx,
            0,
            now,
            now
          );
          importedCounts.habits++;
        });
      }

      if (Array.isArray(d.goals)) {
        const gStmt = db.prepare(
          'INSERT INTO goals (title, description, category, target_date, progress, status, milestones_json, is_pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        d.goals.forEach((g) => {
          gStmt.run(
            String(g.title || 'Goal'),
            String(g.description || ''),
            String(g.category || 'personal'),
            g.target_date || null,
            Number(g.progress) || 0,
            String(g.status || 'active'),
            String(g.milestones_json || '[]'),
            g.is_pinned ? 1 : 0,
            now,
            now
          );
          importedCounts.goals++;
        });
      }
    });

    tx();
    logger.info('Imported planner JSON without overwriting existing records', { importedCounts });
    return { importedCounts };
  }
}

module.exports = new ExportImportService();
