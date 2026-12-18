const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dbManager = require('../electron/db/connection.cjs');
const authService = require('../electron/services/authService.cjs');
const plannerService = require('../electron/services/plannerService.cjs');

function createMockSafeStorage() {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (str) => Buffer.from('ENC:' + Buffer.from(str, 'utf8').toString('base64'), 'utf8'),
    decryptString: (buf) => {
      const s = buf.toString('utf8');
      if (!s.startsWith('ENC:')) throw new Error('Invalid cipher');
      return Buffer.from(s.slice(4), 'base64').toString('utf8');
    },
  };
}

test('Auth: setup, scrypt hashing, login, persistent session, lock_on_start, password change, recovery', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dp-auth-test-'));
  try {
    dbManager.init(tempDir);
    const safeStorage = createMockSafeStorage();
    authService.init({ safeStorageAdapter: safeStorage, dataDir: dbManager.getPaths().dataDir });

    // 1. Initially no profile
    let status = authService.getStatus();
    assert.equal(status.hasProfile, false);
    assert.equal(status.unlocked, false);

    // 2. First-time setup
    const setupRes = authService.createProfile({
      username: 'hana',
      displayName: 'Hana',
      password: 'cozy-password-123',
      bio: 'second brain',
    });
    assert.equal(setupRes.status.hasProfile, true);
    assert.equal(setupRes.status.unlocked, true);
    assert.equal(setupRes.status.profile.displayName, 'Hana');
    assert.match(setupRes.recoveryKey, /^[A-Z0-9]{4}(-[A-Z0-9]{4}){5}$/);

    // Verify password is NOT stored in plaintext
    const rawRow = dbManager.getDb().prepare('SELECT * FROM profiles WHERE id = 1').get();
    assert.notEqual(rawRow.password_hash, 'cozy-password-123');
    assert.equal(rawRow.password_hash.length, 128); // 64 bytes hex
    assert.equal(rawRow.password_salt.length, 32); // 16 bytes hex

    // 3. Reopen app (ordinary restart): persistent session keeps user logged in
    dbManager.close();
    dbManager.init(tempDir);
    authService.init({ safeStorageAdapter: safeStorage, dataDir: dbManager.getPaths().dataDir });
    assert.equal(authService.getStatus().unlocked, true);

    // 4. Explicit lock clears saved session token -> next restart stays locked
    status = authService.lock();
    assert.equal(status.unlocked, false);
    dbManager.close();
    dbManager.init(tempDir);
    authService.init({ safeStorageAdapter: safeStorage, dataDir: dbManager.getPaths().dataDir });
    assert.equal(authService.getStatus().unlocked, false);

    // 5. Wrong password fails, right password succeeds
    assert.throws(() => authService.login({ username: 'hana', password: 'wrong' }), /Invalid/);
    status = authService.login({ username: 'hana', password: 'cozy-password-123', remember: true });
    assert.equal(status.unlocked, true);

    // 6. Enable lock_on_start -> next restart requires password even if not locked manually
    plannerService.updateSettings({ lockOnStart: true });
    dbManager.close();
    dbManager.init(tempDir);
    authService.init({ safeStorageAdapter: safeStorage, dataDir: dbManager.getPaths().dataDir });
    assert.equal(authService.getStatus().unlocked, false);

    // 7. Unlock & change password
    authService.login({ username: 'hana', password: 'cozy-password-123' });
    authService.changePassword({ currentPassword: 'cozy-password-123', newPassword: 'new-secret-password' });
    authService.lock();
    assert.throws(() => authService.login({ username: 'hana', password: 'cozy-password-123' }), /Invalid/);
    assert.equal(authService.login({ username: 'hana', password: 'new-secret-password' }).unlocked, true);

    // 8. Password recovery using offline recovery key
    authService.lock();
    assert.throws(
      () => authService.recoverPassword({ recoveryKey: 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF', newPassword: 'abcde' }),
      /Invalid recovery key/
    );
    const recRes = authService.recoverPassword({
      recoveryKey: setupRes.recoveryKey,
      newPassword: 'recovered-password',
    });
    assert.equal(recRes.status.unlocked, true);
    assert.notEqual(recRes.newRecoveryKey, setupRes.recoveryKey);

    authService.lock();
    assert.equal(authService.login({ username: 'hana', password: 'recovered-password' }).unlocked, true);
  } finally {
    dbManager.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
