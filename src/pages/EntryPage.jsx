import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { usePlanner } from '../context/PlannerContext';
import { useDebouncedSave, useKeyedDebouncedSave } from '../hooks/useDebouncedCallback';
import TopBar from '../components/layout/TopBar';
import RichTextEditor from '../components/features/RichTextEditor';

export default function EntryPage() {
  const { categoryId, entryId } = useParams();
  const catId = Number(categoryId);
  const entId = Number(entryId);
  const navigate = useNavigate();
  const { trackSave } = usePlanner();

  const [entry, setEntry] = useState(null);
  const [pages, setPages] = useState([]);
  const [todos, setTodos] = useState([]);
  const [tags, setTags] = useState([]);
  const [attachments, setAttachments] = useState([]);
  const [dividerNote, setDividerNote] = useState('');
  const [newTagInput, setNewTagInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadEntry = useCallback(async () => {
    setError('');
    try {
      const detail = await window.plannerAPI.entries.detail(entId);
      setEntry(detail.entry);
      setDividerNote(detail.entry.divider_note || 'write your thoughts here...');
      setPages(detail.pages || []);
      setTodos(detail.todos || []);
      setTags(detail.tags || []);
      setAttachments(detail.attachments || []);
    } catch (err) {
      setError(err.message || 'Entry not found.');
    } finally {
      setLoading(false);
    }
  }, [entId]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const detail = await window.plannerAPI.entries.detail(entId);
        if (!active) return;
        setEntry(detail.entry);
        setDividerNote(detail.entry.divider_note || 'write your thoughts here...');
        setPages(detail.pages || []);
        setTodos(detail.todos || []);
        setTags(detail.tags || []);
        setAttachments(detail.attachments || []);
        setError('');
      } catch (err) {
        if (active) setError(err.message || 'Entry not found.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [entId]);

  const dividerSaver = useDebouncedSave(`entry-divider-${entId}`, async (val) => {
    await trackSave(() => window.plannerAPI.entries.update(entId, { divider_note: val }));
  });

  const todoSaver = useKeyedDebouncedSave(`entry-todo-${entId}`, async (id, text) => {
    await trackSave(() => window.plannerAPI.entries.updateTodo(id, { text }));
  });

  const addPage = async () => {
    const created = await trackSave(() => window.plannerAPI.entries.addPage(entId, ''));
    setPages((prev) => [...prev, created]);
  };

  const removePage = async (pageId) => {
    setPages((prev) => prev.filter((p) => p.id !== pageId));
    await trackSave(() => window.plannerAPI.entries.deletePage(pageId));
  };

  const addTodo = async () => {
    const created = await trackSave(() => window.plannerAPI.entries.addTodo(entId, ''));
    setTodos((prev) => [...prev, created]);
  };

  const updateTodoText = (id, text) => {
    setTodos((prev) => prev.map((t) => (t.id === id ? { ...t, text } : t)));
    todoSaver.trigger(id, id, text);
  };

  const toggleTodoChecked = async (id, checked) => {
    setTodos((prev) => prev.map((t) => (t.id === id ? { ...t, checked } : t)));
    await trackSave(() => window.plannerAPI.entries.updateTodo(id, { checked }));
  };

  const removeTodo = async (id) => {
    todoSaver.cancelKey(id);
    setTodos((prev) => prev.filter((t) => t.id !== id));
    await trackSave(() => window.plannerAPI.entries.deleteTodo(id));
  };

  const toggleEntryFlag = async (field) => {
    if (!entry) return;
    const nextVal = !entry[field];
    setEntry((prev) => ({ ...prev, [field]: nextVal }));
    await trackSave(() => window.plannerAPI.entries.update(entId, { [field]: nextVal }));
  };

  const handleAddTag = async (e) => {
    e.preventDefault();
    const clean = newTagInput.trim();
    if (!clean) return;
    setNewTagInput('');
    const tag = await trackSave(() => window.plannerAPI.tags.addToEntry(entId, clean));
    setTags((prev) => (prev.some((t) => t.id === tag.id) ? prev : [...prev, tag]));
  };

  const handleRemoveTag = async (tagId) => {
    setTags((prev) => prev.filter((t) => t.id !== tagId));
    await trackSave(() => window.plannerAPI.tags.removeFromEntry(entId, tagId));
  };

  const handleAttach = async () => {
    const res = await window.plannerAPI.attachments.pickAndAttach({ entryId: entId });
    if (!res.canceled && res.items?.length) {
      setAttachments((prev) => [...res.items, ...prev]);
    }
  };

  const handleRemoveAttachment = async (attId) => {
    setAttachments((prev) => prev.filter((a) => a.id !== attId));
    await trackSave(() => window.plannerAPI.attachments.delete(attId));
  };

  const handleExportPdf = async () => {
    await window.plannerAPI.exportImport.exportPdf({ scope: 'entry', entryId: entId });
  };

  return (
    <div id="entryPage">
      <TopBar onDataChanged={loadEntry} />

      <div className="entry-container">
        <div className="entry-top-actions">
          <button type="button" onClick={() => navigate(`/home/category/${catId}`)} className="back-btn">
            ← back
          </button>
          {entry && (
            <div className="entry-meta-actions">
              <button
                type="button"
                className={entry.is_pinned ? 'pill-active' : ''}
                onClick={() => toggleEntryFlag('is_pinned')}
              >
                📌 {entry.is_pinned ? 'pinned' : 'pin'}
              </button>
              <button
                type="button"
                className={entry.is_favorite ? 'pill-active' : ''}
                onClick={() => toggleEntryFlag('is_favorite')}
              >
                ⭐ {entry.is_favorite ? 'favorited' : 'favorite'}
              </button>
              <button
                type="button"
                className={entry.is_archived ? 'pill-active' : ''}
                onClick={() => toggleEntryFlag('is_archived')}
              >
                📦 {entry.is_archived ? 'archived' : 'archive'}
              </button>
              <button type="button" onClick={handleExportPdf}>
                📄 export PDF
              </button>
            </div>
          )}
        </div>

        {loading && <p className="empty-hint">loading entry...</p>}
        {error && (
          <div className="error-banner">
            {error} <button type="button" onClick={() => navigate(`/home/category/${catId}`)}>back to category</button>
          </div>
        )}

        {entry && (
          <>
            <div className="entry-header">
              <h2 id="entryCategoryTitle">
                {entry.category_icon || '📁'} {entry.category_name}
              </h2>
              <h3 id="entryTitle">{entry.name}</h3>

              <input
                type="text"
                className="entry-divider quote-input"
                value={dividerNote}
                onChange={(e) => {
                  setDividerNote(e.target.value);
                  dividerSaver.trigger(e.target.value);
                }}
              />

              <div className="tags-bar">
                {tags.map((t) => (
                  <span key={t.id} className="tag-chip">
                    #{t.name}
                    <button type="button" onClick={() => handleRemoveTag(t.id)} title="Remove tag">×</button>
                  </span>
                ))}
                <form onSubmit={handleAddTag} className="tag-add-form">
                  <input
                    type="text"
                    placeholder="+ add tag"
                    value={newTagInput}
                    onChange={(e) => setNewTagInput(e.target.value)}
                  />
                </form>
              </div>
            </div>

            <div className="entry-layout">
              {/* NOTES */}
              <div className="notes-section">
                <button type="button" className="add-page-btn" onClick={addPage}>
                  + add page
                </button>
                <div id="pagesContainer">
                  {pages.length === 0 && (
                    <p className="empty-hint">no notebook pages yet. click &ldquo;+ add page&rdquo; to start writing.</p>
                  )}
                  {pages.map((page, idx) => (
                    <NotebookPage
                      key={page.id}
                      page={page}
                      index={idx}
                      onUpdated={(updated) =>
                        setPages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
                      }
                      onRemove={() => removePage(page.id)}
                    />
                  ))}
                </div>
              </div>

              {/* RIGHT SIDEBAR: TODO + ATTACHMENTS */}
              <div className="entry-right-col">
                <div className="entry-todo">
                  <h3>to-do</h3>
                  <button type="button" onClick={addTodo}>+ add</button>
                  <div id="entryTodoList" className="mt-2">
                    {todos.length === 0 && <p className="empty-hint">no tasks for this entry.</p>}
                    {todos.map((item) => (
                      <div className="item" key={item.id}>
                        <input
                          type="checkbox"
                          checked={Boolean(item.checked)}
                          onChange={(e) => toggleTodoChecked(item.id, e.target.checked)}
                        />
                        <input
                          type="text"
                          placeholder="task"
                          className={item.checked ? 'checked-text' : ''}
                          value={item.text}
                          onChange={(e) => updateTodoText(item.id, e.target.value)}
                        />
                        <button type="button" onClick={() => removeTodo(item.id)} title="Move to Trash">x</button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="entry-attachments">
                  <div className="flex items-center justify-between mb-2">
                    <h3>attachments</h3>
                    <button type="button" onClick={handleAttach}>+ attach file</button>
                  </div>
                  {attachments.length === 0 && (
                    <p className="empty-hint">attach photos, PDFs, or reference docs.</p>
                  )}
                  <div className="attachments-list">
                    {attachments.map((att) => {
                      const isImage = att.mime_type?.startsWith('image/');
                      return (
                        <div key={att.id} className="attachment-card">
                          {isImage && (
                            <img
                              src={att.url}
                              alt={att.original_name}
                              className="attachment-thumb"
                              onClick={() => window.plannerAPI.attachments.open(att.stored_name)}
                            />
                          )}
                          <div className="attachment-meta">
                            <button
                              type="button"
                              className="attachment-name"
                              onClick={() => window.plannerAPI.attachments.open(att.stored_name)}
                              title="Open file"
                            >
                              📎 {att.original_name}
                            </button>
                            <span className="attachment-size">
                              {Math.max(1, Math.round(att.size_bytes / 1024))} KB
                            </span>
                          </div>
                          <button
                            type="button"
                            className="attachment-del"
                            onClick={() => handleRemoveAttachment(att.id)}
                            title="Move to Trash"
                          >
                            ×
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function NotebookPage({ page, index, onUpdated, onRemove }) {
  const { trackSave } = usePlanner();
  const [title, setTitle] = useState(page.title || '');
  const [html, setHtml] = useState(page.content_html || '');
  const updatedAtRef = useRef(page.updated_at);

  useEffect(() => {
    updatedAtRef.current = page.updated_at;
  }, [page.updated_at]);

  const saver = useDebouncedSave(`entry-page-${page.id}`, async (nextTitle, nextHtml) => {
    const saved = await trackSave(() =>
      window.plannerAPI.entries.updatePage(page.id, {
        title: nextTitle,
        content_html: nextHtml,
        expectedUpdatedAt: updatedAtRef.current,
      })
    );
    if (saved) {
      updatedAtRef.current = saved.updated_at;
      onUpdated(saved);
    }
  });

  return (
    <div className="page">
      <div className="page-header-row">
        <input
          type="text"
          className="page-title-input"
          placeholder={`page ${index + 1} title (optional)`}
          value={title}
          onChange={(e) => {
            const val = e.target.value;
            setTitle(val);
            saver.trigger(val, html);
          }}
          onBlur={() => saver.flush()}
        />
        <button type="button" className="page-delete-btn" onClick={onRemove} title="Move page to Trash">
          x
        </button>
      </div>

      <RichTextEditor
        value={html}
        placeholder="write your notes here..."
        onChange={(nextHtml) => {
          setHtml(nextHtml);
          saver.trigger(title, nextHtml);
        }}
        onBlurFlush={() => saver.flush()}
      />
    </div>
  );
}
