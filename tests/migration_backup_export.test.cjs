const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dbManager = require('../electron/db/connection.cjs');
const migrationService = require('../electron/services/migrationService.cjs');
const backupService = require('../electron/services/backupService.cjs');
const exportImportService = require('../electron/services/exportImportService.cjs');
const plannerService = require('../electron/services/plannerService.cjs');

test('Migration from localStorage, duplicate prevention, backup/restore, and export/import', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dp-mig-test-'));
  try {
    dbManager.init(tempDir);

    const legacySnapshot = {
      user: JSON.stringify('maya'),
      daily: JSON.stringify([{ text: '07:30 tea' }, { text: '08:00 walk' }]),
      todos: JSON.stringify([{ text: 'Buy pens', checked: true }, { text: 'Call mom', checked: false }]),
      schedules: JSON.stringify([{ title: 'Study', day: 'Tue', time1: '10:00', time2: '12:00' }]),
      categories: JSON.stringify(['University', 'Personal']),
      entries_University: JSON.stringify([{ name: 'Algorithms', pattern: 'folder-2' }, 'LegacyStringEntry']),
      reminders_University: JSON.stringify(['Submit lab 3']),
      pages_University_Algorithms: JSON.stringify(['<p>Dynamic <b>programming</b> notes</p>']),
      entryTodos_University_Algorithms: JSON.stringify([{ text: 'Solve 5 problems', checked: false }]),
    };

    const res1 = migrationService.migrateFromLocalStorage(legacySnapshot);
    assert.equal(res1.status, 'migrated');
    assert.equal(res1.verified, true);
    assert.equal(res1.counts.categories, 2);
    assert.equal(res1.counts.entries, 2);
    assert.equal(res1.counts.pages, 1);
    assert.equal(res1.counts.daily, 2);
    assert.equal(res1.counts.todos, 2);
    assert.ok(fs.existsSync(res1.snapshotFile));

    // Duplicate migration prevention
    const res2 = migrationService.migrateFromLocalStorage(legacySnapshot);
    assert.equal(res2.status, 'skipped');

    // Create manual backup & verify integrity
    const backup = await backupService.createBackup({ type: 'manual' });
    const verification = backupService.verifyBackup(backup.path);
    assert.equal(verification.valid, true);
    assert.equal(verification.manifest.tableCounts.entries, 2);

    // Export JSON and Markdown
    const jsonExportPath = path.join(tempDir, 'export.json');
    const mdExportPath = path.join(tempDir, 'export.md');
    exportImportService.exportJsonToFile(jsonExportPath);
    exportImportService.exportMarkdownToFile(mdExportPath);
    assert.ok(fs.readFileSync(mdExportPath, 'utf8').includes('Algorithms'));

    // Mutate DB destructively (delete categories), then restore backup!
    const homeBefore = plannerService.getHomeData();
    for (const c of homeBefore.categories) {
      plannerService.deleteCategory(c.id);
    }
    assert.equal(plannerService.getHomeData().categories.length, 0);

    const restoreRes = await backupService.restoreBackup(backup.path);
    assert.equal(restoreRes.restored, true);
    assert.equal(plannerService.getHomeData().categories.length, 2);

    // Import JSON non-destructively (adds alongside existing records)
    const impValidation = exportImportService.validateImportJson(fs.readFileSync(jsonExportPath, 'utf8'));
    assert.equal(impValidation.valid, true);
    const impRes = exportImportService.importJsonFromFile(jsonExportPath);
    assert.equal(impRes.importedCounts.categories, 2);
    assert.equal(plannerService.getHomeData().categories.length, 4);
  } finally {
    dbManager.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
