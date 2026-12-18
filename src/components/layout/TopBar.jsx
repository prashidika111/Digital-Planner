import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { usePlanner } from '../../context/PlannerContext';
import SearchModal from '../modals/SearchModal';
import TrashModal from '../modals/TrashModal';
import SettingsModal from '../modals/SettingsModal';

export default function TopBar({ onDataChanged }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { saveState, saveError, retryLastSave, lockApp, migrationBanner, setMigrationBanner } = usePlanner();

  const [searchOpen, setSearchOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const isPath = (p) => location.pathname === p || location.pathname.startsWith(p + '/');

  return (
    <>
      <div className="top-utility-bar">
        <div className="top-nav-group">
          <button
            type="button"
            className={location.pathname === '/home' ? 'active-pill' : ''}
            onClick={() => navigate('/home')}
          >
            🏠 home
          </button>
          <button
            type="button"
            className={isPath('/journal') ? 'active-pill' : ''}
            onClick={() => navigate('/journal')}
          >
            📓 journal
          </button>
          <button
            type="button"
            className={isPath('/habits-goals') ? 'active-pill' : ''}
            onClick={() => navigate('/habits-goals')}
          >
            ✨ habits & goals
          </button>
        </div>

        <div className="top-actions-group">
          <div className={`save-pill save-${saveState}`} title={saveError || ''}>
            {saveState === 'saving' && <span>Saving...</span>}
            {saveState === 'saved' && <span>Saved.</span>}
            {saveState === 'error' && (
              <span>
                Unable to save.{' '}
                <button type="button" className="retry-link" onClick={retryLastSave}>
                  Retry
                </button>
              </span>
            )}
          </div>

          <button type="button" onClick={() => setSearchOpen(true)} title="Search (Ctrl+K)">
            🔍 search
          </button>
          <button type="button" onClick={() => setTrashOpen(true)} title="Recycle Bin">
            🗑️ trash
          </button>
          <button type="button" onClick={() => setSettingsOpen(true)} title="Settings, Themes, Backup & Export">
            ⚙️ settings
          </button>
          <button type="button" onClick={lockApp} title="Lock Planner">
            🔒 lock
          </button>
        </div>
      </div>

      {migrationBanner && (
        <div className="migration-toast">
          <span>
            ✨ Migrated existing planner data into local SQLite ({migrationBanner.counts?.categories || 0} categories,{' '}
            {migrationBanner.counts?.entries || 0} entries, {migrationBanner.counts?.pages || 0} pages).
          </span>
          <button type="button" onClick={() => setMigrationBanner(null)}>dismiss</button>
        </div>
      )}

      <SearchModal isOpen={searchOpen} onClose={() => setSearchOpen(false)} />
      <TrashModal isOpen={trashOpen} onClose={() => setTrashOpen(false)} onChanged={onDataChanged} />
      <SettingsModal isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} onDataChanged={onDataChanged} />
    </>
  );
}
