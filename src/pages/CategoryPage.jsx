import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { usePlanner } from '../context/PlannerContext';
import { useDebouncedSave, useKeyedDebouncedSave } from '../hooks/useDebouncedCallback';
import TopBar from '../components/layout/TopBar';
import Popup from '../components/ui/Popup';

export default function CategoryPage() {
  const { categoryId } = useParams();
  const catId = Number(categoryId);
  const navigate = useNavigate();
  const { trackSave } = usePlanner();

  const [category, setCategory] = useState(null);
  const [entries, setEntries] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [quoteText, setQuoteText] = useState('');
  const [filterText, setFilterText] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [popup, setPopup] = useState({ isOpen: false });

  const draggedItemIndex = useRef(null);
  const dragOverItemIndex = useRef(null);

  const loadCategory = useCallback(async () => {
    setError('');
    try {
      const detail = await window.plannerAPI.categories.detail(catId, { includeArchived: showArchived });
      setCategory(detail.category);
      setQuoteText(detail.category.quote || 'write your thoughts here...');
      setEntries(detail.entries || []);
      setReminders(detail.reminders || []);
    } catch (err) {
      setError(err.message || 'Category not found.');
    } finally {
      setLoading(false);
    }
  }, [catId, showArchived]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const detail = await window.plannerAPI.categories.detail(catId, { includeArchived: showArchived });
        if (!active) return;
        setCategory(detail.category);
        setQuoteText(detail.category.quote || 'write your thoughts here...');
        setEntries(detail.entries || []);
        setReminders(detail.reminders || []);
        setError('');
      } catch (err) {
        if (active) setError(err.message || 'Category not found.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [catId, showArchived]);

  const quoteSaver = useDebouncedSave(`cat-quote-${catId}`, async (quote) => {
    await trackSave(() => window.plannerAPI.categories.update(catId, { quote }));
  });

  const reminderSaver = useKeyedDebouncedSave(`cat-rem-${catId}`, async (id, text) => {
    await trackSave(() => window.plannerAPI.categories.updateReminder(id, { text }));
  });

  const handleSort = async () => {
    if (draggedItemIndex.current === null || dragOverItemIndex.current === null) return;
    if (draggedItemIndex.current === dragOverItemIndex.current) return;
    const _entries = [...entries];
    const [draggedItem] = _entries.splice(draggedItemIndex.current, 1);
    _entries.splice(dragOverItemIndex.current, 0, draggedItem);
    draggedItemIndex.current = null;
    dragOverItemIndex.current = null;
    setEntries(_entries);
    await trackSave(() =>
      window.plannerAPI.entries.reorder(
        catId,
        _entries.map((e) => e.id)
      )
    );
  };

  const addEntry = () => {
    setPopup({
      isOpen: true,
      text: 'Entry name:',
      defaultValue: '',
      onSubmit: async (name) => {
        const clean = String(name || '').trim();
        setPopup({ isOpen: false });
        if (!clean) return;
        const created = await trackSave(() => window.plannerAPI.entries.add({ categoryId: catId, name: clean }));
        setEntries((prev) => [...prev, created]);
      },
      onClose: () => setPopup({ isOpen: false }),
    });
  };

  const openEntryOptions = (e, entry) => {
    e.preventDefault();
    setPopup({
      isOpen: true,
      text: `Options: ${entry.name}`,
      options: [
        {
          label: 'Open',
          action: () => {
            setPopup({ isOpen: false });
            navigate(`/home/category/${catId}/entry/${entry.id}`);
          },
        },
        {
          label: 'Rename',
          action: () => {
            setPopup({
              isOpen: true,
              text: 'New name:',
              defaultValue: entry.name,
              onSubmit: async (newName) => {
                const clean = String(newName || '').trim();
                setPopup({ isOpen: false });
                if (!clean) return;
                const updated = await trackSave(() => window.plannerAPI.entries.update(entry.id, { name: clean }));
                setEntries((prev) => prev.map((item) => (item.id === entry.id ? { ...item, ...updated } : item)));
              },
              onClose: () => setPopup({ isOpen: false }),
            });
          },
        },
        {
          label: entry.is_pinned ? 'Unpin' : 'Pin to top',
          action: async () => {
            setPopup({ isOpen: false });
            await trackSave(() => window.plannerAPI.entries.update(entry.id, { is_pinned: !entry.is_pinned }));
            loadCategory();
          },
        },
        {
          label: entry.is_favorite ? 'Remove Favorite' : 'Mark Favorite ⭐',
          action: async () => {
            setPopup({ isOpen: false });
            await trackSave(() => window.plannerAPI.entries.update(entry.id, { is_favorite: !entry.is_favorite }));
            loadCategory();
          },
        },
        {
          label: 'Switch Folder Pattern',
          action: async () => {
            const patterns = ['folder-1', 'folder-2', 'folder-3', 'folder-4', 'folder-5', 'folder-6'];
            const nextPat = patterns[(patterns.indexOf(entry.pattern) + 1) % patterns.length];
            setPopup({ isOpen: false });
            const updated = await trackSave(() => window.plannerAPI.entries.update(entry.id, { pattern: nextPat }));
            setEntries((prev) => prev.map((item) => (item.id === entry.id ? { ...item, ...updated } : item)));
          },
        },
        {
          label: entry.is_archived ? 'Unarchive' : 'Archive',
          action: async () => {
            setPopup({ isOpen: false });
            await trackSave(() => window.plannerAPI.entries.update(entry.id, { is_archived: !entry.is_archived }));
            loadCategory();
          },
        },
        {
          label: 'Move to Trash',
          danger: true,
          action: async () => {
            setPopup({ isOpen: false });
            await trackSave(() => window.plannerAPI.entries.delete(entry.id));
            setEntries((prev) => prev.filter((item) => item.id !== entry.id));
          },
        },
      ],
      onClose: () => setPopup({ isOpen: false }),
    });
  };

  // Reminders
  const addReminder = async () => {
    const created = await trackSave(() => window.plannerAPI.categories.addReminder(catId, ''));
    setReminders((prev) => [...prev, created]);
  };

  const updateReminderText = (id, text) => {
    setReminders((prev) => prev.map((r) => (r.id === id ? { ...r, text } : r)));
    reminderSaver.trigger(id, id, text);
  };

  const toggleReminderCheck = async (id, checked) => {
    setReminders((prev) => prev.map((r) => (r.id === id ? { ...r, checked } : r)));
    await trackSave(() => window.plannerAPI.categories.updateReminder(id, { checked }));
  };

  const removeReminder = async (id) => {
    reminderSaver.cancelKey(id);
    setReminders((prev) => prev.filter((r) => r.id !== id));
    await trackSave(() => window.plannerAPI.categories.deleteReminder(id));
  };

  const filteredEntries = entries.filter((e) => {
    if (!filterText.trim()) return true;
    const q = filterText.toLowerCase();
    return (
      e.name.toLowerCase().includes(q) ||
      (e.tags || []).some((t) => t.name.toLowerCase().includes(q))
    );
  });

  return (
    <>
      <div id="categoryPage">
        <TopBar onDataChanged={loadCategory} />

        <div className="page-nav-strip">
          <button type="button" onClick={() => navigate('/home')} className="back-btn">
            ← back
          </button>
        </div>

        {loading && <div className="empty-hint p-6">loading category...</div>}
        {error && (
          <div className="error-banner mx-5">
            {error} <button type="button" onClick={() => navigate('/home')}>return home</button>
          </div>
        )}

        {category && (
          <>
            <div className="category-header">
              <input
                type="text"
                className="quote-strip editable-quote quote-input"
                value={quoteText}
                onChange={(e) => {
                  setQuoteText(e.target.value);
                  quoteSaver.trigger(e.target.value);
                }}
              />
              <h2 id="categoryTitle">
                °❀⋆.ೃ࿔*:･ {category.icon || '📁'} {category.name}
              </h2>
            </div>

            <div className="category-layout">
              {/* DASHBOARD */}
              <div className="cat-left">
                <div className="cat-toolbar">
                  <h3>dashboard</h3>
                  <div className="cat-controls">
                    <input
                      type="text"
                      className="mini-filter-input"
                      placeholder="filter entries or #tag..."
                      value={filterText}
                      onChange={(e) => setFilterText(e.target.value)}
                    />
                    <label className="checkbox-row mini-check">
                      <input
                        type="checkbox"
                        checked={showArchived}
                        onChange={(e) => setShowArchived(e.target.checked)}
                      />
                      <span>archived</span>
                    </label>
                    <button type="button" onClick={addEntry}>+ add new entry</button>
                  </div>
                </div>

                {filteredEntries.length === 0 && (
                  <p className="empty-hint mt-4">no entries yet. click &ldquo;+ add new entry&rdquo; to create a folder.</p>
                )}

                <div id="entryList" className="entry-list">
                  {filteredEntries.map((entry, idx) => (
                    <div
                      key={entry.id}
                      className={`entry-folder ${entry.pattern || 'folder-1'} ${entry.is_archived ? 'archived-folder' : ''}`}
                      draggable={!filterText.trim()}
                      onDragStart={() => (draggedItemIndex.current = idx)}
                      onDragEnter={() => (dragOverItemIndex.current = idx)}
                      onDragEnd={handleSort}
                      onDragOver={(e) => e.preventDefault()}
                      onClick={() => navigate(`/home/category/${catId}/entry/${entry.id}`)}
                      onContextMenu={(e) => openEntryOptions(e, entry)}
                      title="Click to open • Drag to reorder • Right-click for options"
                    >
                      <div className="folder-badges">
                        {entry.is_pinned && <span title="Pinned">📌</span>}
                        {entry.is_favorite && <span title="Favorite">⭐</span>}
                      </div>
                      <span className="folder-title">{entry.name}</span>
                      {(entry.tags || []).length > 0 && (
                        <div className="folder-tags">
                          {entry.tags.slice(0, 2).map((t) => (
                            <span key={t.id} className="mini-tag">#{t.name}</span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* REMINDERS */}
              <div className="cat-right">
                <h3>reminders</h3>
                <button type="button" onClick={addReminder}>+ add</button>
                <div id="reminderList" className="mt-2">
                  {reminders.length === 0 && <p className="empty-hint">no reminders in this category.</p>}
                  {reminders.map((rem) => (
                    <div className="item" key={rem.id}>
                      <input
                        type="checkbox"
                        checked={Boolean(rem.checked)}
                        onChange={(e) => toggleReminderCheck(rem.id, e.target.checked)}
                      />
                      <input
                        type="text"
                        placeholder="reminder"
                        className={rem.checked ? 'checked-text' : ''}
                        value={rem.text}
                        onChange={(e) => updateReminderText(rem.id, e.target.value)}
                      />
                      <button type="button" onClick={() => removeReminder(rem.id)} title="Move to Trash">x</button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
      <Popup {...popup} />
    </>
  );
}
