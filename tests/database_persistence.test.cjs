const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dbManager = require('../electron/db/connection.cjs');
const plannerService = require('../electron/services/plannerService.cjs');

test('Database CRUD, persistence across close/reopen, soft delete/restore, search, and attachments', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dp-db-test-'));
  const sampleFile = path.join(tempDir, 'hello.txt');
  fs.writeFileSync(sampleFile, 'cozy attachment contents', 'utf8');

  try {
    dbManager.init(tempDir);

    // Foreign key check: adding entry to nonexistent category throws
    assert.throws(() => plannerService.addEntry({ categoryId: 99999, name: 'Orphan' }), /Category not found/);

    // Create category, entry, page, entry todo, tag, attachment
    const cat = plannerService.addCategory({ name: 'Projects', icon: '🌿', quote: 'build calmly' });
    const rem = plannerService.addReminder(cat.id, 'Review milestones');
    const entry = plannerService.addEntry({ categoryId: cat.id, name: 'Garden App', pattern: 'folder-3' });
    const page = plannerService.addEntryPage(entry.id, 'Architecture');
    const updatedPage = plannerService.updateEntryPage(page.id, {
      title: 'Architecture Notes',
      content_html: '<p>Build local <b>SQLite</b> database</p>',
      expectedUpdatedAt: page.updated_at,
    });
    assert.equal(updatedPage.content_text, 'Build local SQLite database');

    // Optimistic conflict guard prevents overwriting newer timestamp unless forced
    assert.throws(
      () =>
        plannerService.updateEntryPage(page.id, {
          content_html: '<p>Stale overwrite</p>',
          expectedUpdatedAt: '2000-01-01T00:00:00.000Z',
        }),
      /CONFLICT/
    );

    const eTodo = plannerService.addEntryTodo(entry.id, 'Write schema');
    plannerService.updateEntryTodo(eTodo.id, { checked: true });
    plannerService.addTagToEntry(entry.id, 'desktop');

    const att = plannerService.saveAttachmentFromPath({ filePath: sampleFile, entryId: entry.id });
    assert.ok(fs.existsSync(plannerService.getAttachmentPath(att.stored_name)));

    // Home modules + Journal + Habits + Goals + Settings
    const daily = plannerService.addDaily('8am matcha');
    const todo = plannerService.addTodo({ text: 'Ship installer', checked: false });
    const sched = plannerService.addSchedule({ title: 'Deep Work', day: 'Mon', time1: '09:00', time2: '11:00' });
    const journal = plannerService.saveJournalEntry({
      entry_date: '2026-12-18',
      title: 'Winter Progress',
      mood: '🍵',
      content_html: '<p>Everything feels peaceful and solid.</p>',
      gratitude: 'warm tea',
    });
    const habit = plannerService.addHabit({ name: 'Hydrate', emoji: '💧' });
    plannerService.toggleHabitRecord(habit.id, '2026-12-18');
    const goal = plannerService.saveGoal({
      title: 'Launch v1',
      milestones: [{ text: 'Schema', done: true }, { text: 'Installer', done: false }],
    });
    assert.equal(goal.progress, 50);
    plannerService.updateSettings({ theme: 'matcha', homeQuote: 'keep going gently' });

    // Close DB completely and reopen from disk to verify persistence!
    dbManager.close();
    dbManager.init(tempDir);

    const home = plannerService.getHomeData();
    assert.equal(home.categories.length, 1);
    assert.equal(home.categories[0].name, 'Projects');
    assert.equal(home.daily.length, 1);
    assert.equal(home.daily[0].id, daily.id);
    assert.equal(home.todos.length, 1);
    assert.equal(home.todos[0].id, todo.id);
    assert.equal(home.schedules.length, 1);
    assert.equal(home.schedules[0].id, sched.id);
    assert.equal(home.settings.theme, 'matcha');
    assert.equal(home.settings.homeQuote, 'keep going gently');

    const entryDetail = plannerService.getEntryDetail(entry.id);
    assert.equal(entryDetail.pages.length, 1);
    assert.equal(entryDetail.pages[0].title, 'Architecture Notes');
    assert.equal(entryDetail.todos[0].checked, true);
    assert.equal(entryDetail.tags[0].name, 'desktop');
    assert.equal(entryDetail.attachments.length, 1);

    const catDetail = plannerService.getCategoryDetail(cat.id);
    assert.equal(catDetail.reminders[0].id, rem.id);

    const journals = plannerService.listJournalEntries();
    assert.equal(journals.length, 1);
    assert.equal(journals[0].id, journal.id);

    const habits = plannerService.listHabits(7);
    assert.equal(habits.habits.length, 1);
    assert.ok(habits.habits[0].completedDates.includes('2026-12-18'));

    const goals = plannerService.listGoals();
    assert.equal(goals[0].progress, 50);

    // Global Search
    const hits = plannerService.globalSearch('SQLite');
    assert.ok(hits.some((h) => h.type === 'note' && h.id === page.id));

    // Soft delete & Trash restore
    plannerService.deleteEntry(entry.id);
    assert.equal(plannerService.getCategoryDetail(cat.id).entries.length, 0);
    const trash = plannerService.listTrash();
    assert.ok(trash.some((t) => t.table === 'entries' && t.id === entry.id));

    plannerService.restoreTrashItem('entries', entry.id);
    assert.equal(plannerService.getCategoryDetail(cat.id).entries.length, 1);

    // Permanent delete removes attachment file from disk too
    plannerService.deleteAttachment(att.id);
    plannerService.permanentDeleteTrashItem('attachments', att.id);
    assert.equal(fs.existsSync(plannerService.getAttachmentPath(att.stored_name)), false);
  } finally {
    dbManager.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
