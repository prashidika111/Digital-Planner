import { useCallback, useEffect, useState } from 'react';
import { usePlanner } from '../../context/PlannerContext';

export default function SettingsModal({ isOpen, onClose, onDataChanged }) {
  if (!isOpen) return null;
  return <SettingsModalInner onClose={onClose} onDataChanged={onDataChanged} />;
}

function SettingsModalInner({ onClose, onDataChanged }) {
  const { authStatus, settings, updateSettings, refreshAuthAndSettings } = usePlanner();
  const [tab, setTab] = useState('profile');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const [displayName, setDisplayName] = useState(authStatus?.profile?.displayName || '');
  const [avatarEmoji, setAvatarEmoji] = useState(authStatus?.profile?.avatarEmoji || '🐾');
  const [bio, setBio] = useState(authStatus?.profile?.bio || '');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [generatedRecoveryKey, setGeneratedRecoveryKey] = useState('');

  const [backupInfo, setBackupInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [importPreview, setImportPreview] = useState(null);
  const [migrationStatus, setMigrationStatus] = useState(null);
  const [legacyJsonText, setLegacyJsonText] = useState('');

  const loadExtras = useCallback(async () => {
    try {
      const [bInfo, mStat] = await Promise.all([
        window.plannerAPI.backups.info(),
        window.plannerAPI.migration.status(),
      ]);
      setBackupInfo(bInfo);
      setMigrationStatus(mStat);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [bInfo, mStat] = await Promise.all([
          window.plannerAPI.backups.info(),
          window.plannerAPI.migration.status(),
        ]);
        if (active) {
          setBackupInfo(bInfo);
          setMigrationStatus(mStat);
        }
      } catch (err) {
        if (active) setError(err.message);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const showMsg = (msg) => {
    setError('');
    setNotice(msg);
  };

  const showErr = (err) => {
    setNotice('');
    setError(err?.message || String(err));
  };

  const saveProfile = async (e) => {
    e.preventDefault();
    try {
      await window.plannerAPI.auth.updateProfile({ displayName, avatarEmoji, bio });
      await refreshAuthAndSettings();
      showMsg('Profile updated.');
    } catch (err) {
      showErr(err);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      showErr('New password and confirmation do not match.');
      return;
    }
    try {
      await window.plannerAPI.auth.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showMsg('Password changed successfully.');
    } catch (err) {
      showErr(err);
    }
  };

  const handleRegenRecoveryKey = async (e) => {
    e.preventDefault();
    try {
      const res = await window.plannerAPI.auth.regenerateRecoveryKey({ currentPassword: recoveryPassword });
      setRecoveryPassword('');
      setGeneratedRecoveryKey(res.recoveryKey);
      showMsg('New recovery key generated. Save it somewhere safe!');
    } catch (err) {
      showErr(err);
    }
  };

  const handleCreateBackup = async (chooseFolder = false) => {
    setBusy(true);
    try {
      const res = await window.plannerAPI.backups.create({ chooseFolder });
      if (!res.canceled) {
        await loadExtras();
        showMsg(`Backup created & verified: ${res.backup.name}`);
      }
    } catch (err) {
      showErr(err);
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreBackup = async (backupPath = null) => {
    setBusy(true);
    try {
      const res = await window.plannerAPI.backups.restore({ backupPath });
      if (!res.canceled) {
        await refreshAuthAndSettings();
        await loadExtras();
        if (onDataChanged) onDataChanged();
        showMsg('Backup restored successfully! A pre-restore safety snapshot was saved automatically.');
      }
    } catch (err) {
      showErr(err);
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async (kind) => {
    setBusy(true);
    try {
      let res;
      if (kind === 'json') res = await window.plannerAPI.exportImport.exportJson();
      if (kind === 'md') res = await window.plannerAPI.exportImport.exportMarkdown();
      if (kind === 'pdf') res = await window.plannerAPI.exportImport.exportPdf({ scope: 'all' });
      if (res && !res.canceled) showMsg(`Exported successfully to ${res.filePath}`);
    } catch (err) {
      showErr(err);
    } finally {
      setBusy(false);
    }
  };

  const handlePickImport = async () => {
    try {
      const res = await window.plannerAPI.exportImport.pickAndPreviewImport();
      if (!res.canceled) setImportPreview(res);
    } catch (err) {
      showErr(err);
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview?.filePath) return;
    setBusy(true);
    try {
      const res = await window.plannerAPI.exportImport.confirmImportJson(importPreview.filePath);
      setImportPreview(null);
      if (onDataChanged) onDataChanged();
      showMsg(`Imported ${res.importedCounts.categories} categories, ${res.importedCounts.entries} entries, ${res.importedCounts.todos} tasks, ${res.importedCounts.journal} journal entries.`);
    } catch (err) {
      showErr(err);
    } finally {
      setBusy(false);
    }
  };

  const handleLegacyImport = async (e) => {
    e.preventDefault();
    if (!legacyJsonText.trim()) return;
    setBusy(true);
    try {
      const parsed = JSON.parse(legacyJsonText);
      const res = await window.plannerAPI.migration.run(parsed, { force: true });
      setLegacyJsonText('');
      await loadExtras();
      if (onDataChanged) onDataChanged();
      if (res.status === 'migrated') {
        showMsg(
          `Migrated ${res.counts.categories} categories, ${res.counts.entries} entries, ${res.counts.pages} pages, ${res.counts.todos} tasks, ${res.counts.daily} daily items.`
        );
      } else {
        showMsg(res.message || 'No legacy items found in the pasted JSON.');
      }
    } catch (err) {
      showErr(err);
    } finally {
      setBusy(false);
    }
  };

  const toggleWidget = (key) => {
    const next = { ...(settings.dashboardWidgets || {}), [key]: !(settings.dashboardWidgets?.[key] !== false) };
    updateSettings({ dashboardWidgets: next });
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card modal-wide settings-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>⚙️ planner settings & data</h3>
          <button type="button" onClick={onClose}>close</button>
        </div>

        <div className="settings-tabs">
          <button type="button" className={tab === 'profile' ? 'active' : ''} onClick={() => setTab('profile')}>profile & security</button>
          <button type="button" className={tab === 'theme' ? 'active' : ''} onClick={() => setTab('theme')}>themes & layout</button>
          <button type="button" className={tab === 'backup' ? 'active' : ''} onClick={() => setTab('backup')}>backup & restore</button>
          <button type="button" className={tab === 'export' ? 'active' : ''} onClick={() => setTab('export')}>export & import</button>
        </div>

        {notice && <div className="notice-banner">{notice}</div>}
        {error && <div className="error-banner">{error}</div>}

        {tab === 'profile' && (
          <div className="settings-section">
            <form onSubmit={saveProfile} className="settings-form">
              <h4>personal profile</h4>
              <div className="form-row">
                <label>display name</label>
                <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} required />
              </div>
              <div className="form-row">
                <label>avatar emoji</label>
                <input value={avatarEmoji} onChange={(e) => setAvatarEmoji(e.target.value)} maxLength={6} />
              </div>
              <div className="form-row">
                <label>personal motto / bio</label>
                <input value={bio} onChange={(e) => setBio(e.target.value)} placeholder="a cozy note about you..." />
              </div>
              <button type="submit">save profile</button>
            </form>

            <div className="settings-divider" />

            <div className="settings-form">
              <h4>app lock preferences</h4>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={Boolean(settings?.lockOnStart)}
                  onChange={(e) => updateSettings({ lockOnStart: e.target.checked })}
                />
                <span>require password every time the application starts</span>
              </label>
            </div>

            <div className="settings-divider" />

            <form onSubmit={handleChangePassword} className="settings-form">
              <h4>change password</h4>
              <input
                type="password"
                placeholder="current password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
              <input
                type="password"
                placeholder="new password (min 5 characters)"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                minLength={5}
                required
              />
              <input
                type="password"
                placeholder="confirm new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                minLength={5}
                required
              />
              <button type="submit">update password</button>
            </form>

            <div className="settings-divider" />

            <form onSubmit={handleRegenRecoveryKey} className="settings-form">
              <h4>offline recovery key</h4>
              <p className="hint-text">if you ever forget your password, this key resets it locally without internet.</p>
              <div className="flex gap-2">
                <input
                  type="password"
                  placeholder="enter current password to regenerate"
                  value={recoveryPassword}
                  onChange={(e) => setRecoveryPassword(e.target.value)}
                  required
                />
                <button type="submit">regenerate key</button>
              </div>
              {generatedRecoveryKey && (
                <div className="recovery-key-box">
                  <strong>save this key somewhere safe:</strong>
                  <code>{generatedRecoveryKey}</code>
                </div>
              )}
            </form>

            {authStatus?.securityInfo && (
              <div className="security-info-box">
                <strong>local security architecture:</strong>
                <div>• Password hashing: {authStatus.securityInfo.passwordHashing}</div>
                <div>• Session protection: {authStatus.securityInfo.sessionProtection}</div>
                <div>• Database storage: {authStatus.securityInfo.databaseEncryption}</div>
              </div>
            )}
          </div>
        )}

        {tab === 'theme' && (
          <div className="settings-section">
            <h4>color theme</h4>
            <div className="theme-grid">
              {[
                { id: 'light', label: '🥐 Pastel Cream' },
                { id: 'matcha', label: '🍵 Matcha Sage' },
                { id: 'strawberry', label: '🍓 Strawberry Milk' },
                { id: 'dark', label: '🌙 Cozy Night' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={settings?.theme === t.id ? 'theme-chip active' : 'theme-chip'}
                  onClick={() => updateSettings({ theme: t.id })}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="settings-divider" />

            <h4>home dashboard widgets</h4>
            <div className="widget-toggles">
              {[
                ['stats', 'Today Overview Strip'],
                ['routine', 'Daily Routine Panel'],
                ['clock', 'Flip Clock'],
                ['gallery', 'Aesthetic Gallery'],
                ['schedule', 'Schedule Events'],
                ['todos', 'To-Do List'],
              ].map(([key, label]) => (
                <label key={key} className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={settings?.dashboardWidgets?.[key] !== false}
                    onChange={() => toggleWidget(key)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>

            <div className="settings-divider" />

            <h4>customize aesthetic images</h4>
            <div className="flex flex-wrap gap-2">
              {[0, 1, 2].map((idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await window.plannerAPI.gallery.pickAndReplace({ slot: 'gallery', index: idx });
                      if (!res.canceled) {
                        if (onDataChanged) onDataChanged();
                        showMsg(`Updated gallery image #${idx + 1}.`);
                      }
                    } catch (err) {
                      showErr(err);
                    }
                  }}
                >
                  change gallery #{idx + 1}
                </button>
              ))}
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await window.plannerAPI.gallery.pickAndReplace({ slot: 'left_aesthetic', index: 0 });
                    if (!res.canceled) {
                      if (onDataChanged) onDataChanged();
                      showMsg('Updated left aesthetic image.');
                    }
                  } catch (err) {
                    showErr(err);
                  }
                }}
              >
                change left image
              </button>
              {[0, 1].map((idx) => (
                <button
                  key={`right-${idx}`}
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await window.plannerAPI.gallery.pickAndReplace({ slot: 'right_aesthetic', index: idx });
                      if (!res.canceled) {
                        if (onDataChanged) onDataChanged();
                        showMsg(`Updated right image #${idx + 1}.`);
                      }
                    } catch (err) {
                      showErr(err);
                    }
                  }}
                >
                  change right #{idx + 1}
                </button>
              ))}
              <button
                type="button"
                onClick={async () => {
                  try {
                    await window.plannerAPI.gallery.resetDefaults();
                    if (onDataChanged) onDataChanged();
                    showMsg('Restored default aesthetic images.');
                  } catch (err) {
                    showErr(err);
                  }
                }}
              >
                reset default images
              </button>
            </div>
          </div>
        )}

        {tab === 'backup' && (
          <div className="settings-section">
            {backupInfo && (
              <div className="security-info-box">
                <div><strong>Database file:</strong> <code>{backupInfo.dbPath}</code></div>
                <div><strong>Backups folder:</strong> <code>{backupInfo.backupsDir}</code></div>
                <div><strong>Attachments folder:</strong> <code>{backupInfo.attachmentsDir}</code></div>
              </div>
            )}

            <div className="flex flex-wrap gap-2 my-3">
              <button type="button" disabled={busy} onClick={() => handleCreateBackup(false)}>
                {busy ? 'working...' : 'create backup now'}
              </button>
              <button type="button" disabled={busy} onClick={() => handleCreateBackup(true)}>
                backup to custom folder...
              </button>
              <button type="button" disabled={busy} onClick={() => handleRestoreBackup(null)}>
                restore from folder...
              </button>
              <button type="button" onClick={() => window.plannerAPI.backups.openFolder()}>
                open backups folder
              </button>
            </div>

            <label className="checkbox-row mb-3">
              <input
                type="checkbox"
                checked={Boolean(settings?.autoBackupEnabled)}
                onChange={(e) => updateSettings({ autoBackupEnabled: e.target.checked })}
              />
              <span>automatic daily backups (keeps last {settings?.backupRetention || 10} auto backups)</span>
            </label>

            <h4>saved backups ({backupInfo?.backups?.length || 0})</h4>
            <div className="backup-list">
              {(backupInfo?.backups || []).map((b) => (
                <div key={b.path} className="trash-row">
                  <div>
                    <strong>{b.name}</strong>
                    <div className="search-sub">
                      {new Date(b.createdAt).toLocaleString()} • {Math.round((b.totalSizeBytes || 0) / 1024)} KB • entries: {b.tableCounts?.entries ?? '-'} • pages: {b.tableCounts?.entry_pages ?? '-'}
                    </div>
                  </div>
                  <button type="button" disabled={busy} onClick={() => handleRestoreBackup(b.path)}>
                    restore
                  </button>
                </div>
              ))}
              {(!backupInfo?.backups || backupInfo.backups.length === 0) && (
                <p className="empty-hint">no backups created yet.</p>
              )}
            </div>
          </div>
        )}

        {tab === 'export' && (
          <div className="settings-section">
            <h4>export your planner</h4>
            <div className="flex flex-wrap gap-2 mb-4">
              <button type="button" disabled={busy} onClick={() => handleExport('json')}>export full JSON</button>
              <button type="button" disabled={busy} onClick={() => handleExport('md')}>export Markdown archive</button>
              <button type="button" disabled={busy} onClick={() => handleExport('pdf')}>export PDF archive</button>
            </div>

            <div className="settings-divider" />

            <h4>import from JSON export</h4>
            <p className="hint-text">imports are validated and added alongside your current data without overwriting existing entries.</p>
            <button type="button" disabled={busy} onClick={handlePickImport}>choose JSON file to import...</button>

            {importPreview && (
              <div className="recovery-key-box mt-3">
                {importPreview.valid ? (
                  <>
                    <div><strong>ready to import:</strong> {importPreview.filePath}</div>
                    <div className="search-sub">
                      {importPreview.summary.categories} categories, {importPreview.summary.entries} entries, {importPreview.summary.pages} pages, {importPreview.summary.todos} todos, {importPreview.summary.journal} journal entries
                    </div>
                    <div className="flex gap-2 mt-2">
                      <button type="button" disabled={busy} onClick={handleConfirmImport}>confirm import</button>
                      <button type="button" onClick={() => setImportPreview(null)}>cancel</button>
                    </div>
                  </>
                ) : (
                  <div className="error-text">Invalid export file: {importPreview.error}</div>
                )}
              </div>
            )}

            <div className="settings-divider" />

            <h4>legacy browser data migration</h4>
            {migrationStatus?.migrated ? (
              <p className="hint-text">
                migrated on {new Date(migrationStatus.migratedAt).toLocaleString()} (
                {migrationStatus.summary?.categories || 0} categories, {migrationStatus.summary?.entries || 0} entries,{' '}
                {migrationStatus.summary?.pages || 0} pages).
              </p>
            ) : (
              <p className="hint-text">no automatic Electron localStorage data detected.</p>
            )}
            <p className="hint-text">
              If your old planner data is in Chrome/Edge, open the old site in your browser, press F12 → Console, run{' '}
              <code>copy(JSON.stringify(localStorage))</code>, and paste it below:
            </p>
            <form onSubmit={handleLegacyImport} className="settings-form">
              <textarea
                rows={3}
                placeholder='Paste browser localStorage JSON here...'
                value={legacyJsonText}
                onChange={(e) => setLegacyJsonText(e.target.value)}
                style={{ padding: '8px 12px', borderRadius: 12, border: '1px solid #e6cfc2', fontFamily: 'monospace', fontSize: 12 }}
              />
              <button type="submit" disabled={busy || !legacyJsonText.trim()}>
                migrate pasted browser data
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
