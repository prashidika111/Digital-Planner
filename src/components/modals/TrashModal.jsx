import { useCallback, useEffect, useState } from 'react';
import Popup from '../ui/Popup';

export default function TrashModal({ isOpen, onClose, onChanged }) {
  if (!isOpen) return null;
  return <TrashModalInner onClose={onClose} onChanged={onChanged} />;
}

function TrashModalInner({ onClose, onChanged }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [confirmPopup, setConfirmPopup] = useState({ isOpen: false });

  const loadTrash = useCallback(async () => {
    try {
      const list = await window.plannerAPI.trash.list();
      setItems(list || []);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const list = await window.plannerAPI.trash.list();
        if (active) setItems(list || []);
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleRestore = async (item) => {
    await window.plannerAPI.trash.restore(item.table, item.id);
    await loadTrash();
    if (onChanged) onChanged();
  };

  const handlePermanentDelete = (item) => {
    setConfirmPopup({
      isOpen: true,
      confirmOnly: true,
      danger: true,
      confirmLabel: 'Delete Permanently',
      text: `Permanently delete "${item.label}"? This cannot be undone.`,
      onSubmit: async () => {
        setConfirmPopup({ isOpen: false });
        await window.plannerAPI.trash.deletePermanent(item.table, item.id);
        await loadTrash();
        if (onChanged) onChanged();
      },
      onClose: () => setConfirmPopup({ isOpen: false }),
    });
  };

  const handleEmptyTrash = () => {
    setConfirmPopup({
      isOpen: true,
      confirmOnly: true,
      danger: true,
      confirmLabel: 'Empty Trash',
      text: `Permanently delete all ${items.length} item(s) in Trash? This cannot be undone.`,
      onSubmit: async () => {
        setConfirmPopup({ isOpen: false });
        await window.plannerAPI.trash.empty();
        await loadTrash();
        if (onChanged) onChanged();
      },
      onClose: () => setConfirmPopup({ isOpen: false }),
    });
  };

  return (
    <>
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
          <div className="modal-header">
            <h3>🗑️ recycle bin & recovery</h3>
            <div className="flex gap-2">
              {items.length > 0 && (
                <button type="button" className="danger-btn" onClick={handleEmptyTrash}>
                  empty trash
                </button>
              )}
              <button type="button" onClick={onClose}>close</button>
            </div>
          </div>

          {error && <p className="error-text">{error}</p>}
          {loading && <p className="empty-hint">loading deleted items...</p>}

          {!loading && items.length === 0 && (
            <p className="empty-hint">trash is empty. deleted folders, notes, tasks, and attachments appear here so you can recover them.</p>
          )}

          <div className="trash-list">
            {items.map((item) => (
              <div key={`${item.table}-${item.id}`} className="trash-row">
                <div>
                  <span className="search-badge">{item.type}</span>
                  <strong>{item.label}</strong>
                  <div className="search-sub">deleted {new Date(item.deletedAt).toLocaleString()}</div>
                </div>
                <div className="trash-actions">
                  <button type="button" onClick={() => handleRestore(item)}>restore</button>
                  <button type="button" className="danger-btn" onClick={() => handlePermanentDelete(item)}>delete forever</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <Popup {...confirmPopup} />
    </>
  );
}
