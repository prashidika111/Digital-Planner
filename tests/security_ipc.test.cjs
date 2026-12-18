const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dbManager = require('../electron/db/connection.cjs');
const plannerService = require('../electron/services/plannerService.cjs');
const logger = require('../electron/utils/logger.cjs');

test('Security checks: Electron hardening, preload isolation, path traversal guard, log redaction', () => {
  // 1. Verify Electron main process enforces contextIsolation, sandbox, and disables nodeIntegration
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.cjs'), 'utf8');
  assert.match(mainSrc, /contextIsolation:\s*true/);
  assert.match(mainSrc, /nodeIntegration:\s*false/);
  assert.match(mainSrc, /sandbox:\s*true/);
  assert.match(mainSrc, /webSecurity:\s*true/);

  // 2. Verify preload does not leak ipcRenderer or Node modules directly
  const preloadSrc = fs.readFileSync(path.join(__dirname, '..', 'electron', 'preload.cjs'), 'utf8');
  assert.match(preloadSrc, /contextBridge\.exposeInMainWorld\('plannerAPI'/);
  assert.doesNotMatch(preloadSrc, /exposeInMainWorld\(['"]ipcRenderer['"]/);
  assert.doesNotMatch(preloadSrc, /exposeInMainWorld\(['"]require['"]/);

  // 3. Verify IPC handlers enforce auth guard by default
  const handlersSrc = fs.readFileSync(path.join(__dirname, '..', 'electron', 'ipc', 'handlers.cjs'), 'utf8');
  assert.match(handlersSrc, /requireAuth = true/);
  assert.match(handlersSrc, /LOCKED: Please unlock your planner first/);

  // 4. Verify attachment path traversal protection
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dp-sec-test-'));
  try {
    dbManager.init(tempDir);
    assert.throws(() => plannerService.getAttachmentPath('../planner.db'), /Invalid attachment reference/);
    assert.throws(() => plannerService.getAttachmentPath('..\\..\\Windows\\win.ini'), /Invalid attachment reference/);

    // 5. Verify logger redacts sensitive fields
    logger.init(dbManager.getPaths().logsDir);
    logger.info('Auth attempt', { username: 'hana', password: 'super-secret-password', recoveryKey: 'AAAA-BBBB' });
    const logContent = fs.readFileSync(path.join(dbManager.getPaths().logsDir, 'planner.log'), 'utf8');
    assert.doesNotMatch(logContent, /super-secret-password/);
    assert.doesNotMatch(logContent, /AAAA-BBBB/);
    assert.match(logContent, /\[REDACTED\]/);
  } finally {
    dbManager.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
