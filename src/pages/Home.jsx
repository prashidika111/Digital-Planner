import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePlanner } from '../context/PlannerContext';
import { useDebouncedSave, useKeyedDebouncedSave } from '../hooks/useDebouncedCallback';
import TopBar from '../components/layout/TopBar';
import FlipClock from '../components/features/FlipClock';
import Popup from '../components/ui/Popup';

export default function Home() {
  const navigate = useNavigate();
  const { authStatus, settings, trackSave, updateSettings } = usePlanner();

  const [daily, setDaily] = useState([]);
  const [todos, setTodos] = useState([]);
  const [categories, setCategories] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [gallery, setGallery] = useState([]);
  const [pinnedEntries, setPinnedEntries] = useState([]);
  const [summary, setSummary] = useState(null);
  const [quoteText, setQuoteText] = useState(settings?.homeQuote || '');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [popup, setPopup] = useState({ isOpen: false });

  const loadHome = useCallback(async () => {
    setLoadError('');
    try {
      const data = await window.plannerAPI.home.get();
      setDaily(data.daily || []);
      setTodos(data.todos || []);
      setCategories(data.categories || []);
      setSchedules(data.schedules || []);
      setGallery(data.gallery || []);
      setPinnedEntries(data.pinnedEntries || []);
      setSummary(data.summary || null);
      if (data.settings?.homeQuote !== undefined) {
        setQuoteText(data.settings.homeQuote);
      }
    } catch (err) {
      setLoadError(err.message || 'Failed to load planner data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const data = await window.plannerAPI.home.get();
        if (!active) return;
        setDaily(data.daily || []);
        setTodos(data.todos || []);
        setCategories(data.categories || []);
        setSchedules(data.schedules || []);
        setGallery(data.gallery || []);
        setPinnedEntries(data.pinnedEntries || []);
        setSummary(data.summary || null);
        if (data.settings?.homeQuote !== undefined) {
          setQuoteText(data.settings.homeQuote);
        }
      } catch (err) {
        if (active) setLoadError(err.message || 'Failed to load planner data.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const refreshSummary = useCallback(async () => {
    try {
      const s = await window.plannerAPI.home.summary();
      setSummary(s);
    } catch {
      // ignore
    }
  }, []);

  // Debounced auto-savers
  const quoteSaver = useDebouncedSave('home-quote', async (val) => {
    await updateSettings({ homeQuote: val });
  });

  const dailySaver = useKeyedDebouncedSave('home-daily', async (id, text) => {
    await trackSave(() => window.plannerAPI.home.updateDaily(id, { text }));
  });

  const todoSaver = useKeyedDebouncedSave('home-todo', async (id, text) => {
    await trackSave(() => window.plannerAPI.home.updateTodo(id, { text }));
    refreshSummary();
  });

  const scheduleSaver = useKeyedDebouncedSave('home-schedule', async (id, patch) => {
    await trackSave(() => window.plannerAPI.home.updateSchedule(id, patch));
  });

  // Daily handlers
  const addDaily = async () => {
    const created = await trackSave(() => window.plannerAPI.home.addDaily(''));
    setDaily((prev) => [...prev, created]);
  };

  const updateDailyText = (id, text) => {
    setDaily((prev) => prev.map((d) => (d.id === id ? { ...d, text } : d)));
    dailySaver.trigger(id, id, text);
  };

  const toggleDailyCheck = async (id, completed_today) => {
    setDaily((prev) => prev.map((d) => (d.id === id ? { ...d, completed_today } : d)));
    await trackSave(() => window.plannerAPI.home.updateDaily(id, { completed_today }));
  };

  const removeDaily = async (id) => {
    dailySaver.cancelKey(id);
    setDaily((prev) => prev.filter((d) => d.id !== id));
    await trackSave(() => window.plannerAPI.home.deleteDaily(id));
  };

  // Todo handlers
  const addTodo = async () => {
    const created = await trackSave(() => window.plannerAPI.home.addTodo({ text: '', checked: false }));
    setTodos((prev) => [...prev, created]);
    refreshSummary();
  };

  const updateTodoText = (id, text) => {
    setTodos((prev) => prev.map((t) => (t.id === id ? { ...t, text } : t)));
    todoSaver.trigger(id, id, text);
  };

  const toggleTodoChecked = async (id, checked) => {
    setTodos((prev) => prev.map((t) => (t.id === id ? { ...t, checked } : t)));
    await trackSave(() => window.plannerAPI.home.updateTodo(id, { checked }));
    refreshSummary();
  };

  const removeTodo = async (id) => {
    todoSaver.cancelKey(id);
    setTodos((prev) => prev.filter((t) => t.id !== id));
    await trackSave(() => window.plannerAPI.home.deleteTodo(id));
    refreshSummary();
  };

  // Schedule handlers
  const addSchedule = async () => {
    const created = await trackSave(() =>
      window.plannerAPI.home.addSchedule({ title: '', day: '', time1: '', time2: '' })
    );
    setSchedules((prev) => [...prev, created]);
  };

  const updateScheduleField = (id, field, val) => {
    setSchedules((prev) => prev.map((s) => (s.id === id ? { ...s, [field]: val } : s)));
    scheduleSaver.trigger(id, id, { [field]: val });
  };

  const removeSchedule = async (id) => {
    scheduleSaver.cancelKey(id);
    setSchedules((prev) => prev.filter((s) => s.id !== id));
    await trackSave(() => window.plannerAPI.home.deleteSchedule(id));
  };

  // Category Nav handlers
  const addNav = () => {
    setPopup({
      isOpen: true,
      text: 'Enter category name',
      defaultValue: '',
      onSubmit: async (name) => {
        const clean = String(name || '').trim();
        setPopup({ isOpen: false });
        if (!clean) return;
        const created = await trackSave(() => window.plannerAPI.categories.add({ name: clean }));
        setCategories((prev) => [...prev, { ...created, entry_count: 0 }]);
      },
      onClose: () => setPopup({ isOpen: false }),
    });
  };

  const openNavOptions = (e, cat) => {
    e.preventDefault();
    setPopup({
      isOpen: true,
      text: `${cat.icon || '📁'} ${cat.name}`,
      options: [
        {
          label: 'Open',
          action: () => {
            setPopup({ isOpen: false });
            navigate(`/home/category/${cat.id}`);
          },
        },
        {
          label: 'Rename',
          action: () => {
            setPopup({
              isOpen: true,
              text: 'New category name:',
              defaultValue: cat.name,
              onSubmit: async (newName) => {
                const clean = String(newName || '').trim();
                setPopup({ isOpen: false });
                if (!clean) return;
                const updated = await trackSave(() => window.plannerAPI.categories.update(cat.id, { name: clean }));
                setCategories((prev) => prev.map((c) => (c.id === cat.id ? { ...c, ...updated } : c)));
              },
              onClose: () => setPopup({ isOpen: false }),
            });
          },
        },
        {
          label: 'Change Icon (emoji)',
          action: () => {
            setPopup({
              isOpen: true,
              text: 'Category emoji icon:',
              defaultValue: cat.icon || '📁',
              onSubmit: async (icon) => {
                setPopup({ isOpen: false });
                if (!icon) return;
                const updated = await trackSave(() =>
                  window.plannerAPI.categories.update(cat.id, { icon: icon.trim() })
                );
                setCategories((prev) => prev.map((c) => (c.id === cat.id ? { ...c, ...updated } : c)));
              },
              onClose: () => setPopup({ isOpen: false }),
            });
          },
        },
        {
          label: 'Move to Trash',
          danger: true,
          action: async () => {
            setPopup({ isOpen: false });
            await trackSave(() => window.plannerAPI.categories.delete(cat.id));
            setCategories((prev) => prev.filter((c) => c.id !== cat.id));
          },
        },
      ],
      onClose: () => setPopup({ isOpen: false }),
    });
  };

  const widgets = settings?.dashboardWidgets || {};
  const galleryMain = gallery.filter((g) => g.slot === 'gallery');
  const leftImg = gallery.find((g) => g.slot === 'left_aesthetic')?.url || './sideimg.jfif';
  const rightImgs = gallery.filter((g) => g.slot === 'right_aesthetic');
  const displayName = authStatus?.profile?.displayName || authStatus?.profile?.username || 'friend';

  return (
    <>
      <div id="home">
        <TopBar onDataChanged={loadHome} />

        <div className="home-header">
          <div className="header-banner"></div>
          <h2 id="welcomeUser">
            °❀⋆.ೃ࿔*:･ goodluck, {displayName}! {authStatus?.profile?.avatarEmoji || ''}
          </h2>
        </div>

        <input
          type="text"
          className="quote-strip quote-input"
          value={quoteText}
          onChange={(e) => {
            setQuoteText(e.target.value);
            quoteSaver.trigger(e.target.value);
          }}
          aria-label="Daily motivational quote"
        />

        {loadError && (
          <div className="error-banner mx-5">
            {loadError} <button type="button" onClick={loadHome}>retry</button>
          </div>
        )}

        {widgets.stats !== false && summary && (
          <div className="dashboard-overview-strip">
            <div className="stat-chip">
              <span>☑ tasks</span>
              <strong>{summary.todosCompleted}/{summary.todosTotal}</strong>
            </div>
            <div className="stat-chip clickable" onClick={() => navigate('/habits-goals')}>
              <span>✨ habits today</span>
              <strong>{summary.habitsDoneToday}/{summary.habitsTotal}</strong>
            </div>
            <div className="stat-chip clickable" onClick={() => navigate('/habits-goals')}>
              <span>🎯 goals</span>
              <strong>{summary.activeGoals} ({summary.avgGoalProgress}%)</strong>
            </div>
            <div className="stat-chip">
              <span>🗂️ entries</span>
              <strong>{summary.entriesCount}</strong>
            </div>
            <div className="stat-chip clickable" onClick={() => navigate('/journal')}>
              <span>📓 journal</span>
              <strong>{summary.journalCount}</strong>
            </div>
            {pinnedEntries.length > 0 && (
              <div className="pinned-quick-row">
                <span className="pinned-label">📌 pinned:</span>
                {pinnedEntries.map((pe) => (
                  <button
                    key={pe.id}
                    type="button"
                    className="pinned-chip"
                    onClick={() => navigate(`/home/category/${pe.category_id}/entry/${pe.id}`)}
                  >
                    {pe.is_favorite ? '⭐ ' : ''}{pe.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {loading ? (
          <div className="empty-hint p-6">loading your planner...</div>
        ) : (
          <div className="main-layout">
            {/* LEFT */}
            <div className="left-panel">
              {widgets.routine !== false && (
                <>
                  <h3>daily routine !!</h3>
                  <button type="button" onClick={addDaily}>+ add</button>
                  <div id="dailyList">
                    {daily.length === 0 && <p className="empty-hint">add your daily habits or routine steps.</p>}
                    {daily.map((item) => (
                      <div className="item" key={item.id}>
                        <input
                          type="checkbox"
                          checked={Boolean(item.completed_today)}
                          onChange={(e) => toggleDailyCheck(item.id, e.target.checked)}
                          title="Mark done today"
                        />
                        <input
                          type="text"
                          placeholder="time + task"
                          className={item.completed_today ? 'checked-text' : ''}
                          value={item.text}
                          onChange={(e) => updateDailyText(item.id, e.target.value)}
                        />
                        <button type="button" onClick={() => removeDaily(item.id)} title="Move to Trash">x</button>
                      </div>
                    ))}
                  </div>
                </>
              )}

              <div className="left-aesthetic">
                <img src={leftImg} alt="cozy aesthetic" />
              </div>

              {widgets.clock !== false && <FlipClock />}
            </div>

            {/* CENTER */}
            <div className="center-panel">
              {widgets.gallery !== false && (
                <div className="gallery">
                  {(galleryMain.length
                    ? galleryMain
                    : [{ id: 'g1', url: './img1.jfif' }, { id: 'g2', url: './img2.jfif' }, { id: 'g3', url: './img3.jfif' }]
                  ).map((g) => (
                    <img key={g.id} src={g.url} alt={g.caption || ''} />
                  ))}
                </div>
              )}

              <h3>navigation</h3>
              <div id="navList">
                {categories.length === 0 && (
                  <p className="empty-hint">create categories like journal, projects, study, ideas...</p>
                )}
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => navigate(`/home/category/${cat.id}`)}
                    onContextMenu={(e) => openNavOptions(e, cat)}
                    title="Click to open • Right-click for options"
                  >
                    {cat.icon || '📁'} {cat.name}
                    {cat.entry_count > 0 ? ` (${cat.entry_count})` : ''}
                  </button>
                ))}
              </div>
              <button type="button" onClick={addNav}>+ add category</button>

              {widgets.schedule !== false && (
                <>
                  <h3>schedule</h3>
                  <div id="scheduleList">
                    {schedules.length === 0 && <p className="empty-hint">no time blocks yet.</p>}
                    {schedules.map((item) => (
                      <div className="schedule-item" key={item.id}>
                        <input
                          type="text"
                          placeholder="Title"
                          value={item.title}
                          onChange={(e) => updateScheduleField(item.id, 'title', e.target.value)}
                        />
                        <input
                          type="text"
                          placeholder="Day"
                          value={item.day}
                          onChange={(e) => updateScheduleField(item.id, 'day', e.target.value)}
                        />
                        <input
                          type="time"
                          value={item.time1}
                          onChange={(e) => updateScheduleField(item.id, 'time1', e.target.value)}
                        />
                        <input
                          type="time"
                          value={item.time2}
                          onChange={(e) => updateScheduleField(item.id, 'time2', e.target.value)}
                        />
                        <button type="button" onClick={() => removeSchedule(item.id)} title="Move to Trash">x</button>
                      </div>
                    ))}
                  </div>
                  <button type="button" onClick={addSchedule}>+ add event</button>
                </>
              )}
            </div>

            {/* RIGHT */}
            <div className="right-panel">
              {widgets.todos !== false && (
                <>
                  <h3>to-do list !!</h3>
                  <button type="button" onClick={addTodo}>+ add</button>
                  <div id="todoList">
                    {todos.length === 0 && <p className="empty-hint">nothing on your list yet ✨</p>}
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
                </>
              )}

              <div className="right-aesthetic">
                {(rightImgs.length
                  ? rightImgs
                  : [{ id: 'r1', url: './right1.jfif' }, { id: 'r2', url: './right2.jfif' }]
                ).map((img) => (
                  <img key={img.id} src={img.url} alt="" />
                ))}
              </div>
            </div>
          </div>
        )}

        {/* FOOTER */}
        <div className="bottom-footer">
          <div className="simplified-lines">
            <div className="line light"></div>
            <div className="line pink"></div>
            <div className="footer-repeat-banner"></div>
          </div>
        </div>
      </div>
      <Popup {...popup} />
    </>
  );
}
