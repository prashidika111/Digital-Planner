const fs = require('fs');
const path = require('path');
const { BrowserWindow, dialog, ipcMain, shell } = require('electron');
const authService = require('../services/authService.cjs');
const plannerService = require('../services/plannerService.cjs');
const migrationService = require('../services/migrationService.cjs');
const backupService = require('../services/backupService.cjs');
const exportImportService = require('../services/exportImportService.cjs');
const dbManager = require('../db/connection.cjs');
const logger = require('../utils/logger.cjs');

function assertObject(val, name = 'payload') {
  if (!val || typeof val !== 'object' || Array.isArray(val)) {
    throw new Error(`Invalid ${name}: expected object.`);
  }
  return val;
}

function assertPositiveInt(val, name = 'id') {
  const num = Number(val);
  if (!Number.isInteger(num) || num <= 0) {
    throw new Error(`Invalid ${name}: expected positive integer.`);
  }
  return num;
}

function assertString(val, name = 'value', { allowEmpty = true, maxLen = 500000 } = {}) {
  if (typeof val !== 'string') {
    throw new Error(`Invalid ${name}: expected string.`);
  }
  if (!allowEmpty && !val.trim()) {
    throw new Error(`Invalid ${name}: cannot be empty.`);
  }
  if (val.length > maxLen) {
    throw new Error(`Invalid ${name}: exceeds maximum length.`);
  }
  return val;
}

function registerSafeHandler(channel, handler, { requireAuth = true } = {}) {
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      if (requireAuth && !authService.isUnlocked()) {
        return { ok: false, error: 'LOCKED: Please unlock your planner first.' };
      }
      const data = await handler(event, ...args);
      return { ok: true, data };
    } catch (err) {
      logger.error(`IPC handler error on ${channel}`, { error: err.message });
      return { ok: false, error: err.message || 'An unexpected error occurred.' };
    }
  });
}

function registerAllIpcHandlers(getMainWindow) {
  // ===== AUTH & PROFILE =====
  registerSafeHandler('auth:status', () => authService.getStatus(), { requireAuth: false });

  registerSafeHandler(
    'auth:createProfile',
    (_e, payload) => {
      const p = assertObject(payload);
      return authService.createProfile({
        username: assertString(p.username, 'username', { allowEmpty: false, maxLen: 64 }),
        displayName:
          p.displayName !== undefined ? assertString(p.displayName, 'displayName', { maxLen: 64 }) : undefined,
        password: assertString(p.password, 'password', { allowEmpty: false, maxLen: 256 }),
        avatarEmoji: p.avatarEmoji !== undefined ? String(p.avatarEmoji) : '🐾',
        bio: p.bio !== undefined ? String(p.bio) : '',
      });
    },
    { requireAuth: false }
  );

  registerSafeHandler(
    'auth:login',
    (_e, payload) => {
      const p = assertObject(payload);
      return authService.login({
        username: p.username !== undefined ? String(p.username) : undefined,
        password: assertString(p.password, 'password', { allowEmpty: false, maxLen: 256 }),
        remember: p.remember !== false,
      });
    },
    { requireAuth: false }
  );

  registerSafeHandler('auth:lock', () => authService.lock(), { requireAuth: false });

  registerSafeHandler(
    'auth:recoverPassword',
    (_e, payload) => {
      const p = assertObject(payload);
      return authService.recoverPassword({
        recoveryKey: assertString(p.recoveryKey, 'recoveryKey', { allowEmpty: false, maxLen: 128 }),
        newPassword: assertString(p.newPassword, 'newPassword', { allowEmpty: false, maxLen: 256 }),
      });
    },
    { requireAuth: false }
  );

  registerSafeHandler('auth:changePassword', (_e, payload) => {
    const p = assertObject(payload);
    return authService.changePassword({
      currentPassword: assertString(p.currentPassword, 'currentPassword', { allowEmpty: false, maxLen: 256 }),
      newPassword: assertString(p.newPassword, 'newPassword', { allowEmpty: false, maxLen: 256 }),
    });
  });

  registerSafeHandler('auth:regenerateRecoveryKey', (_e, payload) => {
    const p = assertObject(payload);
    return authService.regenerateRecoveryKey({
      currentPassword: assertString(p.currentPassword, 'currentPassword', { allowEmpty: false, maxLen: 256 }),
    });
  });

  registerSafeHandler('auth:updateProfile', (_e, payload) => {
    const p = assertObject(payload);
    return authService.updateProfile(p);
  });

  // ===== SETTINGS =====
  registerSafeHandler('settings:get', () => plannerService.getSettings());
  registerSafeHandler('settings:update', (_e, patch) => {
    const res = plannerService.updateSettings(assertObject(patch, 'settings patch'));
    if (patch.lockOnStart) {
      authService.clearSessionToken();
    } else if (patch.lockOnStart === false && authService.isUnlocked()) {
      const status = authService.getStatus();
      if (status.profile) authService.saveSessionToken(status.profile.username);
    }
    return res;
  });

  // ===== HOME & DASHBOARD =====
  registerSafeHandler('home:get', () => plannerService.getHomeData());
  registerSafeHandler('home:summary', () => plannerService.getDashboardSummary());

  // Daily routines
  registerSafeHandler('daily:add', (_e, text = '') => plannerService.addDaily(String(text)));
  registerSafeHandler('daily:update', (_e, id, patch) =>
    plannerService.updateDaily(assertPositiveInt(id), assertObject(patch))
  );
  registerSafeHandler('daily:delete', (_e, id) => plannerService.deleteDaily(assertPositiveInt(id)));

  // Home Todos
  registerSafeHandler('todo:add', (_e, payload = {}) => plannerService.addTodo(assertObject(payload)));
  registerSafeHandler('todo:update', (_e, id, patch) =>
    plannerService.updateTodo(assertPositiveInt(id), assertObject(patch))
  );
  registerSafeHandler('todo:delete', (_e, id) => plannerService.deleteTodo(assertPositiveInt(id)));

  // Schedules
  registerSafeHandler('schedule:add', (_e, payload = {}) => plannerService.addSchedule(assertObject(payload)));
  registerSafeHandler('schedule:update', (_e, id, patch) =>
    plannerService.updateSchedule(assertPositiveInt(id), assertObject(patch))
  );
  registerSafeHandler('schedule:delete', (_e, id) => plannerService.deleteSchedule(assertPositiveInt(id)));

  // ===== CATEGORIES & REMINDERS =====
  registerSafeHandler('category:list', (_e, opts = {}) => plannerService.listCategories(opts));
  registerSafeHandler('category:add', (_e, payload) => plannerService.addCategory(assertObject(payload)));
  registerSafeHandler('category:update', (_e, id, patch) =>
    plannerService.updateCategory(assertPositiveInt(id), assertObject(patch))
  );
  registerSafeHandler('category:delete', (_e, id) => plannerService.deleteCategory(assertPositiveInt(id)));
  registerSafeHandler('category:detail', (_e, id, opts = {}) =>
    plannerService.getCategoryDetail(assertPositiveInt(id), opts)
  );

  registerSafeHandler('reminder:add', (_e, categoryId, text = '') =>
    plannerService.addReminder(assertPositiveInt(categoryId, 'categoryId'), String(text))
  );
  registerSafeHandler('reminder:update', (_e, id, patch) =>
    plannerService.updateReminder(assertPositiveInt(id), assertObject(patch))
  );
  registerSafeHandler('reminder:delete', (_e, id) => plannerService.deleteReminder(assertPositiveInt(id)));

  // ===== ENTRIES, PAGES, ENTRY TODOS, TAGS =====
  registerSafeHandler('entry:add', (_e, payload) => plannerService.addEntry(assertObject(payload)));
  registerSafeHandler('entry:update', (_e, id, patch) =>
    plannerService.updateEntry(assertPositiveInt(id), assertObject(patch))
  );
  registerSafeHandler('entry:reorder', (_e, categoryId, orderedIds) => {
    if (!Array.isArray(orderedIds)) throw new Error('orderedIds must be an array.');
    return plannerService.reorderEntries(
      assertPositiveInt(categoryId, 'categoryId'),
      orderedIds.map((id) => assertPositiveInt(id))
    );
  });
  registerSafeHandler('entry:delete', (_e, id) => plannerService.deleteEntry(assertPositiveInt(id)));
  registerSafeHandler('entry:detail', (_e, id) => plannerService.getEntryDetail(assertPositiveInt(id)));

  registerSafeHandler('page:add', (_e, entryId, title = '') =>
    plannerService.addEntryPage(assertPositiveInt(entryId, 'entryId'), String(title))
  );
  registerSafeHandler('page:update', (_e, pageId, patch) =>
    plannerService.updateEntryPage(assertPositiveInt(pageId, 'pageId'), assertObject(patch))
  );
  registerSafeHandler('page:delete', (_e, pageId) =>
    plannerService.deleteEntryPage(assertPositiveInt(pageId, 'pageId'))
  );

  registerSafeHandler('entryTodo:add', (_e, entryId, text = '') =>
    plannerService.addEntryTodo(assertPositiveInt(entryId, 'entryId'), String(text))
  );
  registerSafeHandler('entryTodo:update', (_e, id, patch) =>
    plannerService.updateEntryTodo(assertPositiveInt(id), assertObject(patch))
  );
  registerSafeHandler('entryTodo:delete', (_e, id) => plannerService.deleteEntryTodo(assertPositiveInt(id)));

  registerSafeHandler('tag:list', () => plannerService.listTags());
  registerSafeHandler('tag:addToEntry', (_e, entryId, name, color) =>
    plannerService.addTagToEntry(
      assertPositiveInt(entryId, 'entryId'),
      assertString(name, 'tag name', { allowEmpty: false, maxLen: 48 }),
      color
    )
  );
  registerSafeHandler('tag:removeFromEntry', (_e, entryId, tagId) =>
    plannerService.removeTagFromEntry(assertPositiveInt(entryId, 'entryId'), assertPositiveInt(tagId, 'tagId'))
  );

  // ===== ATTACHMENTS & GALLERY =====
  registerSafeHandler('attachment:pickAndAttach', async (_e, { entryId = null, journalId = null } = {}) => {
    const win = getMainWindow();
    const res = await dialog.showOpenDialog(win, {
      title: 'Attach Image or Document',
      properties: ['openFile', 'multiSelections'],
      filters: [
        {
          name: 'Supported Files',
          extensions: ['png', 'jpg', 'jpeg', 'jfif', 'gif', 'webp', 'svg', 'pdf', 'txt', 'md', 'csv', 'json', 'doc', 'docx'],
        },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true, items: [] };
    const items = res.filePaths.map((fp) =>
      plannerService.saveAttachmentFromPath({
        filePath: fp,
        entryId: entryId ? assertPositiveInt(entryId, 'entryId') : null,
        journalId: journalId ? assertPositiveInt(journalId, 'journalId') : null,
      })
    );
    return { canceled: false, items };
  });

  registerSafeHandler('attachment:delete', (_e, id) => plannerService.deleteAttachment(assertPositiveInt(id)));
  registerSafeHandler('attachment:open', async (_e, storedName) => {
    const fullPath = plannerService.getAttachmentPath(assertString(storedName, 'storedName', { allowEmpty: false }));
    if (!fs.existsSync(fullPath)) throw new Error('Attachment file is missing from disk.');
    const errMsg = await shell.openPath(fullPath);
    if (errMsg) throw new Error(errMsg);
    return { opened: true };
  });

  registerSafeHandler('gallery:pickAndReplace', async (_e, { slot = 'gallery', index = 0 } = {}) => {
    const win = getMainWindow();
    const res = await dialog.showOpenDialog(win, {
      title: 'Choose Aesthetic Image',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'jfif', 'gif', 'webp'] }],
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    const gallery = plannerService.replaceGalleryItem(String(slot), res.filePaths[0], Number(index) || 0);
    return { canceled: false, gallery };
  });

  registerSafeHandler('gallery:resetDefaults', () => plannerService.resetGalleryDefaults());

  // ===== JOURNAL, HABITS, GOALS =====
  registerSafeHandler('journal:list', () => plannerService.listJournalEntries());
  registerSafeHandler('journal:save', (_e, payload) => plannerService.saveJournalEntry(assertObject(payload)));
  registerSafeHandler('journal:delete', (_e, id) => plannerService.deleteJournalEntry(assertPositiveInt(id)));

  registerSafeHandler('habit:list', (_e, days = 7) => plannerService.listHabits(Number(days) || 7));
  registerSafeHandler('habit:add', (_e, payload) => plannerService.addHabit(assertObject(payload)));
  registerSafeHandler('habit:toggle', (_e, habitId, dateStr) =>
    plannerService.toggleHabitRecord(assertPositiveInt(habitId, 'habitId'), dateStr)
  );
  registerSafeHandler('habit:delete', (_e, id) => plannerService.deleteHabit(assertPositiveInt(id)));

  registerSafeHandler('goal:list', () => plannerService.listGoals());
  registerSafeHandler('goal:save', (_e, payload) => plannerService.saveGoal(assertObject(payload)));
  registerSafeHandler('goal:delete', (_e, id) => plannerService.deleteGoal(assertPositiveInt(id)));

  // ===== SEARCH & TRASH =====
  registerSafeHandler('search:query', (_e, query) => plannerService.globalSearch(String(query || '')));
  registerSafeHandler('trash:list', () => plannerService.listTrash());
  registerSafeHandler('trash:restore', (_e, table, id) =>
    plannerService.restoreTrashItem(assertString(table, 'table', { allowEmpty: false }), assertPositiveInt(id))
  );
  registerSafeHandler('trash:deletePermanent', (_e, table, id) =>
    plannerService.permanentDeleteTrashItem(assertString(table, 'table', { allowEmpty: false }), assertPositiveInt(id))
  );
  registerSafeHandler('trash:empty', () => plannerService.emptyTrash());

  // ===== LOCALSTORAGE MIGRATION =====
  registerSafeHandler('migration:status', () => migrationService.getMigrationStatus());
  registerSafeHandler('migration:run', (_e, snapshot, opts = {}) =>
    migrationService.migrateFromLocalStorage(assertObject(snapshot, 'localStorage snapshot'), opts)
  );

  // ===== BACKUP & RESTORE =====
  registerSafeHandler('backup:info', () => ({
    backupsDir: backupService.getBackupsRoot(),
    dbPath: dbManager.getPaths().dbPath,
    attachmentsDir: dbManager.getPaths().attachmentsDir,
    backups: backupService.listBackups(),
  }));

  registerSafeHandler('backup:create', async (_e, { chooseFolder = false } = {}) => {
    let targetDir = null;
    if (chooseFolder) {
      const win = getMainWindow();
      const res = await dialog.showOpenDialog(win, {
        title: 'Select Backup Destination Folder',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (res.canceled || !res.filePaths.length) return { canceled: true };
      targetDir = res.filePaths[0];
    }
    const result = await backupService.createBackup({ type: 'manual', targetDir });
    return { canceled: false, backup: result };
  });

  registerSafeHandler('backup:restore', async (_e, { backupPath = null } = {}) => {
    let targetPath = backupPath;
    if (!targetPath) {
      const win = getMainWindow();
      const res = await dialog.showOpenDialog(win, {
        title: 'Select Planner Backup Folder to Restore',
        defaultPath: backupService.getBackupsRoot(),
        properties: ['openDirectory'],
      });
      if (res.canceled || !res.filePaths.length) return { canceled: true };
      targetPath = res.filePaths[0];
    }
    const result = await backupService.restoreBackup(assertString(targetPath, 'backupPath', { allowEmpty: false }));
    return { canceled: false, ...result };
  });

  registerSafeHandler('backup:openFolder', async () => {
    const dir = backupService.getBackupsRoot();
    fs.mkdirSync(dir, { recursive: true });
    const errMsg = await shell.openPath(dir);
    if (errMsg) throw new Error(errMsg);
    return { opened: true };
  });

  // ===== EXPORT & IMPORT =====
  registerSafeHandler('export:json', async () => {
    const win = getMainWindow();
    const res = await dialog.showSaveDialog(win, {
      title: 'Export Planner as JSON',
      defaultPath: path.join(require('os').homedir(), `digital-planner-export-${new Date().toISOString().slice(0, 10)}.json`),
      filters: [{ name: 'JSON Files', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return { canceled: true };
    exportImportService.exportJsonToFile(res.filePath);
    return { canceled: false, filePath: res.filePath };
  });

  registerSafeHandler('export:markdown', async () => {
    const win = getMainWindow();
    const res = await dialog.showSaveDialog(win, {
      title: 'Export Planner as Markdown',
      defaultPath: path.join(require('os').homedir(), `digital-planner-export-${new Date().toISOString().slice(0, 10)}.md`),
      filters: [{ name: 'Markdown Files', extensions: ['md'] }],
    });
    if (res.canceled || !res.filePath) return { canceled: true };
    exportImportService.exportMarkdownToFile(res.filePath);
    return { canceled: false, filePath: res.filePath };
  });

  registerSafeHandler('export:pdf', async (_e, { scope = 'all', entryId = null } = {}) => {
    const win = getMainWindow();
    const res = await dialog.showSaveDialog(win, {
      title: 'Export Planner as PDF',
      defaultPath: path.join(require('os').homedir(), `digital-planner-${scope}-${new Date().toISOString().slice(0, 10)}.pdf`),
      filters: [{ name: 'PDF Files', extensions: ['pdf'] }],
    });
    if (res.canceled || !res.filePath) return { canceled: true };

    const html = exportImportService.buildPrintableHtml({ scope, entryId });
    const printWin = new BrowserWindow({
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    try {
      await printWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
      const pdfBuf = await printWin.webContents.printToPDF({
        printBackground: true,
        pageSize: 'A4',
      });
      fs.writeFileSync(res.filePath, pdfBuf);
      logger.info('Exported planner PDF', { filePath: res.filePath, scope });
      return { canceled: false, filePath: res.filePath };
    } finally {
      printWin.destroy();
    }
  });

  registerSafeHandler('import:pickAndPreview', async () => {
    const win = getMainWindow();
    const res = await dialog.showOpenDialog(win, {
      title: 'Select JSON Export File to Import',
      filters: [{ name: 'JSON Files', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    const filePath = res.filePaths[0];
    const raw = fs.readFileSync(filePath, 'utf8');
    const validation = exportImportService.validateImportJson(raw);
    return {
      canceled: false,
      filePath,
      valid: validation.valid,
      error: validation.error || null,
      summary: validation.summary || null,
    };
  });

  registerSafeHandler('import:confirmJson', (_e, filePath) =>
    exportImportService.importJsonFromFile(assertString(filePath, 'filePath', { allowEmpty: false }))
  );

  // ===== WINDOW / APP INFO =====
  registerSafeHandler(
    'app:flushBeforeClose',
    () => {
      try {
        dbManager.getDb().pragma('wal_checkpoint(PASSIVE)');
      } catch {
        // ignore
      }
      return { flushed: true };
    },
    { requireAuth: false }
  );
}

module.exports = { registerAllIpcHandlers };
