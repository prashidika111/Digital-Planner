import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { usePlanner } from '../context/PlannerContext';
import { useDebouncedSave } from '../hooks/useDebouncedCallback';
import TopBar from '../components/layout/TopBar';
import RichTextEditor from '../components/features/RichTextEditor';

const MOODS = ['🌸', '☀️', '🍵', '🌧️', '🌙', '✨', '🌿', '🧸'];

export default function JournalPage() {
  const { trackSave } = usePlanner();
  const [searchParams] = useSearchParams();
  const [entries, setEntries] = useState([]);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadEntries = useCallback(async () => {
    try {
      const list = await window.plannerAPI.journal.list();
      setEntries(list || []);
      const paramId = Number(searchParams.get('id'));
      if (paramId) {
        const found = list.find((j) => j.id === paramId);
        if (found) setSelected(found);
      } else if (list.length > 0 && !selected) {
        setSelected(list[0]);
      }
    } finally {
      setLoading(false);
    }
  }, [searchParams, selected]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const list = await window.plannerAPI.journal.list();
        if (!active) return;
        setEntries(list || []);
        const paramId = Number(searchParams.get('id'));
        if (paramId) {
          const found = list.find((j) => j.id === paramId);
          if (found) setSelected(found);
        } else if (list.length > 0) {
          setSelected((cur) => cur || list[0]);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [searchParams]);

  const saver = useDebouncedSave('journal-active', async (draft) => {
    if (!draft) return;
    const saved = await trackSave(() => window.plannerAPI.journal.save(draft));
    setEntries((prev) => {
      const exists = prev.some((e) => e.id === saved.id);
      return exists ? prev.map((e) => (e.id === saved.id ? saved : e)) : [saved, ...prev];
    });
    setSelected((cur) => (cur && cur.id === saved.id ? saved : cur));
  });

  const createNewJournal = async () => {
    await saver.flush();
    const today = new Date().toISOString().slice(0, 10);
    const created = await trackSave(() =>
      window.plannerAPI.journal.save({
        entry_date: today,
        title: `Reflections — ${today}`,
        mood: '🌸',
        content_html: '',
        gratitude: '',
        reflection: '',
        is_favorite: false,
      })
    );
    setEntries((prev) => [created, ...prev]);
    setSelected(created);
  };

  const updateField = (field, value) => {
    if (!selected) return;
    const next = { ...selected, [field]: value };
    setSelected(next);
    setEntries((prev) => prev.map((e) => (e.id === next.id ? next : e)));
    saver.trigger(next);
  };

  const handleDelete = async (id) => {
    await trackSave(() => window.plannerAPI.journal.delete(id));
    const nextList = entries.filter((e) => e.id !== id);
    setEntries(nextList);
    if (selected?.id === id) {
      setSelected(nextList[0] || null);
    }
  };

  return (
    <div id="journalPage">
      <TopBar onDataChanged={loadEntries} />

      <div className="entry-container">
        <div className="journal-top">
          <div>
            <h2 className="section-title">📓 daily journal & reflections</h2>
            <p className="hint-text">capture thoughts, gratitude, moods, and quiet moments.</p>
          </div>
          <button type="button" onClick={createNewJournal}>+ new journal entry</button>
        </div>

        <div className="journal-layout">
          <div className="journal-sidebar">
            {loading && <p className="empty-hint">loading...</p>}
            {!loading && entries.length === 0 && (
              <p className="empty-hint">no journal entries yet. click &ldquo;+ new journal entry&rdquo; to write your first page.</p>
            )}
            {entries.map((item) => (
              <div
                key={item.id}
                className={`journal-list-item ${selected?.id === item.id ? 'active' : ''}`}
                onClick={async () => {
                  await saver.flush();
                  setSelected(item);
                }}
              >
                <div className="flex justify-between items-center">
                  <span>{item.mood} {item.title || item.entry_date}</span>
                  {item.is_favorite && <span>⭐</span>}
                </div>
                <div className="search-sub">{item.entry_date}</div>
              </div>
            ))}
          </div>

          <div className="journal-editor-pane">
            {!selected ? (
              <div className="empty-hint p-6">select or create a journal entry to begin writing.</div>
            ) : (
              <div className="page">
                <div className="journal-meta-row">
                  <input
                    type="date"
                    value={selected.entry_date || ''}
                    onChange={(e) => updateField('entry_date', e.target.value)}
                  />
                  <div className="mood-picker">
                    {MOODS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        className={selected.mood === m ? 'mood-btn active' : 'mood-btn'}
                        onClick={() => updateField('mood', m)}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className={selected.is_favorite ? 'pill-active' : ''}
                    onClick={() => updateField('is_favorite', !selected.is_favorite)}
                  >
                    ⭐
                  </button>
                  <button
                    type="button"
                    className="danger-btn"
                    onClick={() => handleDelete(selected.id)}
                  >
                    trash
                  </button>
                </div>

                <input
                  type="text"
                  className="journal-title-input"
                  placeholder="entry title..."
                  value={selected.title || ''}
                  onChange={(e) => updateField('title', e.target.value)}
                />

                <div className="journal-prompts">
                  <div>
                    <label>gratitude</label>
                    <input
                      type="text"
                      placeholder="three small things i'm grateful for..."
                      value={selected.gratitude || ''}
                      onChange={(e) => updateField('gratitude', e.target.value)}
                    />
                  </div>
                  <div>
                    <label>key reflection</label>
                    <input
                      type="text"
                      placeholder="what did i learn or notice today?"
                      value={selected.reflection || ''}
                      onChange={(e) => updateField('reflection', e.target.value)}
                    />
                  </div>
                </div>

                <RichTextEditor
                  key={selected.id}
                  value={selected.content_html || ''}
                  placeholder="dear diary..."
                  minHeight={240}
                  onChange={(html) => updateField('content_html', html)}
                  onBlurFlush={() => saver.flush()}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
