const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const dbManager = require('../db/connection.cjs');
const logger = require('../utils/logger.cjs');

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEY_LEN = 64;

function hashSecret(secret) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, KEY_LEN, SCRYPT_PARAMS);
  return { hash: derived.toString('hex'), salt };
}

function verifySecret(secret, expectedHashHex, salt) {
  if (!secret || !expectedHashHex || !salt) return false;
  const derived = crypto.scryptSync(secret, salt, KEY_LEN, SCRYPT_PARAMS);
  const expected = Buffer.from(expectedHashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function generateRecoveryKey() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(24);
  let raw = '';
  for (let i = 0; i < 24; i++) {
    raw += alphabet[bytes[i] % alphabet.length];
  }
  return raw.match(/.{1,4}/g).join('-');
}

function normalizeRecoveryKey(key) {
  return String(key || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

class AuthService {
  constructor() {
    this.unlocked = false;
    this.safeStorageAdapter = null;
    this.sessionFilePath = null;
  }

  init({ safeStorageAdapter, dataDir }) {
    this.safeStorageAdapter = safeStorageAdapter || null;
    this.sessionFilePath = path.join(dataDir, 'session.bin');
    this.unlocked = false;

    // Auto-unlock if profile exists, lock_on_start is off, and valid encrypted session token exists
    const profile = this.getProfileRow();
    if (!profile) return;

    const settings = this.getSettingsRow();
    if (settings && settings.lock_on_start) {
      this.unlocked = false;
      return;
    }

    if (this.hasValidSavedSession(profile.username)) {
      this.unlocked = true;
      logger.info('Restored local session via OS-protected token');
    }
  }

  getProfileRow() {
    const db = dbManager.getDb();
    return db.prepare('SELECT * FROM profiles WHERE id = 1').get() || null;
  }

  getSettingsRow() {
    const db = dbManager.getDb();
    return db.prepare('SELECT * FROM user_settings WHERE id = 1').get() || null;
  }

  getStatus() {
    const profile = this.getProfileRow();
    const settings = this.getSettingsRow();
    return {
      hasProfile: Boolean(profile),
      unlocked: this.unlocked,
      lockOnStart: Boolean(settings && settings.lock_on_start),
      profile: profile
        ? {
            username: profile.username,
            displayName: profile.display_name,
            avatarEmoji: profile.avatar_emoji,
            bio: profile.bio,
            createdAt: profile.created_at,
            updatedAt: profile.updated_at,
          }
        : null,
      securityInfo: {
        passwordHashing: 'scrypt (N=16384, r=8, p=1, 16-byte random salt, 64-byte key)',
        sessionProtection:
          this.safeStorageAdapter && this.safeStorageAdapter.isEncryptionAvailable()
            ? 'Windows DPAPI via Electron safeStorage'
            : 'In-memory session only',
        databaseEncryption:
          'Standard local SQLite file (unencrypted at rest; protected by Windows user account permissions and app-level lock)',
      },
    };
  }

  isUnlocked() {
    return this.unlocked;
  }

  saveSessionToken(username) {
    if (!this.sessionFilePath || !this.safeStorageAdapter) return;
    try {
      if (!this.safeStorageAdapter.isEncryptionAvailable()) return;
      const payload = JSON.stringify({
        profileId: 1,
        username,
        nonce: crypto.randomBytes(16).toString('hex'),
        issuedAt: new Date().toISOString(),
      });
      const encrypted = this.safeStorageAdapter.encryptString(payload);
      fs.writeFileSync(this.sessionFilePath, encrypted);
    } catch (err) {
      logger.warn('Failed to write encrypted session token', { error: err.message });
    }
  }

  hasValidSavedSession(expectedUsername) {
    if (!this.sessionFilePath || !this.safeStorageAdapter) return false;
    try {
      if (!fs.existsSync(this.sessionFilePath)) return false;
      if (!this.safeStorageAdapter.isEncryptionAvailable()) return false;
      const encrypted = fs.readFileSync(this.sessionFilePath);
      const decrypted = this.safeStorageAdapter.decryptString(encrypted);
      const parsed = JSON.parse(decrypted);
      return parsed && parsed.profileId === 1 && parsed.username === expectedUsername;
    } catch {
      return false;
    }
  }

  clearSessionToken() {
    if (!this.sessionFilePath) return;
    try {
      if (fs.existsSync(this.sessionFilePath)) {
        fs.unlinkSync(this.sessionFilePath);
      }
    } catch (err) {
      logger.warn('Failed to remove session token', { error: err.message });
    }
  }

  createProfile({ username, displayName, password, avatarEmoji = '🐾', bio = '' }) {
    const existing = this.getProfileRow();
    if (existing) {
      throw new Error('A local profile already exists.');
    }

    const cleanUser = String(username || '').trim();
    const cleanDisplay = String(displayName || cleanUser).trim();
    if (cleanUser.length < 3) {
      throw new Error('Username must be at least 3 characters.');
    }
    if (typeof password !== 'string' || password.length < 5) {
      throw new Error('Password must be at least 5 characters.');
    }

    const pwd = hashSecret(password);
    const recoveryKey = generateRecoveryKey();
    const rec = hashSecret(normalizeRecoveryKey(recoveryKey));
    const now = new Date().toISOString();

    const db = dbManager.getDb();
    db.prepare(
      `INSERT INTO profiles (
        id, username, display_name, avatar_emoji,
        password_hash, password_salt,
        recovery_key_hash, recovery_key_salt,
        bio, created_at, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      cleanUser,
      cleanDisplay,
      String(avatarEmoji || '🐾').slice(0, 8),
      pwd.hash,
      pwd.salt,
      rec.hash,
      rec.salt,
      String(bio || '').slice(0, 500),
      now,
      now
    );

    this.unlocked = true;
    const settings = this.getSettingsRow();
    if (!settings || !settings.lock_on_start) {
      this.saveSessionToken(cleanUser);
    }

    logger.info('Local profile created', { username: cleanUser });
    return {
      status: this.getStatus(),
      recoveryKey,
    };
  }

  login({ username, password, remember = true }) {
    const profile = this.getProfileRow();
    if (!profile) {
      throw new Error('No profile found. Please complete first-time setup.');
    }

    if (username !== undefined && username !== null && String(username).trim() !== '') {
      const cleanUser = String(username).trim();
      if (cleanUser.toLowerCase() !== profile.username.toLowerCase()) {
        throw new Error('Invalid username or password.');
      }
    }

    const valid = verifySecret(String(password || ''), profile.password_hash, profile.password_salt);
    if (!valid) {
      logger.warn('Failed login attempt');
      throw new Error('Invalid username or password.');
    }

    this.unlocked = true;
    const settings = this.getSettingsRow();
    if (remember && (!settings || !settings.lock_on_start)) {
      this.saveSessionToken(profile.username);
    } else {
      this.clearSessionToken();
    }

    logger.info('Profile unlocked');
    return this.getStatus();
  }

  lock() {
    this.unlocked = false;
    this.clearSessionToken();
    logger.info('Application locked by user');
    return this.getStatus();
  }

  changePassword({ currentPassword, newPassword }) {
    if (!this.unlocked) throw new Error('Application is locked.');
    const profile = this.getProfileRow();
    if (!profile) throw new Error('Profile not found.');

    if (!verifySecret(String(currentPassword || ''), profile.password_hash, profile.password_salt)) {
      throw new Error('Current password is incorrect.');
    }
    if (typeof newPassword !== 'string' || newPassword.length < 5) {
      throw new Error('New password must be at least 5 characters.');
    }

    const pwd = hashSecret(newPassword);
    const now = new Date().toISOString();
    dbManager
      .getDb()
      .prepare('UPDATE profiles SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = 1')
      .run(pwd.hash, pwd.salt, now);

    const settings = this.getSettingsRow();
    if (!settings || !settings.lock_on_start) {
      this.saveSessionToken(profile.username);
    }
    logger.info('Password changed successfully');
    return { updatedAt: now };
  }

  regenerateRecoveryKey({ currentPassword }) {
    if (!this.unlocked) throw new Error('Application is locked.');
    const profile = this.getProfileRow();
    if (!profile) throw new Error('Profile not found.');

    if (!verifySecret(String(currentPassword || ''), profile.password_hash, profile.password_salt)) {
      throw new Error('Current password is incorrect.');
    }

    const recoveryKey = generateRecoveryKey();
    const rec = hashSecret(normalizeRecoveryKey(recoveryKey));
    const now = new Date().toISOString();
    dbManager
      .getDb()
      .prepare('UPDATE profiles SET recovery_key_hash = ?, recovery_key_salt = ?, updated_at = ? WHERE id = 1')
      .run(rec.hash, rec.salt, now);

    logger.info('Recovery key regenerated');
    return { recoveryKey };
  }

  recoverPassword({ recoveryKey, newPassword }) {
    const profile = this.getProfileRow();
    if (!profile) throw new Error('Profile not found.');

    const normalized = normalizeRecoveryKey(recoveryKey);
    if (!verifySecret(normalized, profile.recovery_key_hash, profile.recovery_key_salt)) {
      logger.warn('Failed password recovery attempt');
      throw new Error('Invalid recovery key.');
    }
    if (typeof newPassword !== 'string' || newPassword.length < 5) {
      throw new Error('New password must be at least 5 characters.');
    }

    const pwd = hashSecret(newPassword);
    const nextRecoveryKey = generateRecoveryKey();
    const rec = hashSecret(normalizeRecoveryKey(nextRecoveryKey));
    const now = new Date().toISOString();

    dbManager
      .getDb()
      .prepare(
        `UPDATE profiles
         SET password_hash = ?, password_salt = ?, recovery_key_hash = ?, recovery_key_salt = ?, updated_at = ?
         WHERE id = 1`
      )
      .run(pwd.hash, pwd.salt, rec.hash, rec.salt, now);

    this.unlocked = true;
    const settings = this.getSettingsRow();
    if (!settings || !settings.lock_on_start) {
      this.saveSessionToken(profile.username);
    }

    logger.info('Password recovered and reset via recovery key');
    return {
      status: this.getStatus(),
      newRecoveryKey: nextRecoveryKey,
    };
  }

  updateProfile({ displayName, avatarEmoji, bio }) {
    if (!this.unlocked) throw new Error('Application is locked.');
    const profile = this.getProfileRow();
    if (!profile) throw new Error('Profile not found.');

    const nextDisplay = displayName !== undefined ? String(displayName).trim() : profile.display_name;
    if (!nextDisplay) throw new Error('Display name cannot be empty.');
    const nextAvatar = avatarEmoji !== undefined ? String(avatarEmoji).slice(0, 8) : profile.avatar_emoji;
    const nextBio = bio !== undefined ? String(bio).slice(0, 500) : profile.bio;
    const now = new Date().toISOString();

    dbManager
      .getDb()
      .prepare('UPDATE profiles SET display_name = ?, avatar_emoji = ?, bio = ?, updated_at = ? WHERE id = 1')
      .run(nextDisplay, nextAvatar, nextBio, now);

    return this.getStatus();
  }
}

module.exports = new AuthService();
module.exports.hashSecret = hashSecret;
module.exports.verifySecret = verifySecret;
