import { useCallback, useEffect, useState } from 'react';
import { usePlanner } from '../context/PlannerContext';
import TopBar from '../components/layout/TopBar';
import Popup from '../components/ui/Popup';

export default function HabitsGoalsPage() {
  const { trackSave } = usePlanner();
  const [habitData, setHabitData] = useState({ dates: [], habits: [] });
  const [goals, setGoals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [popup, setPopup] = useState({ isOpen: false });

  // New goal form
  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [newGoalDate, setNewGoalDate] = useState('');
  const [newGoalDesc, setNewGoalDesc] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [h, g] = await Promise.all([
        window.plannerAPI.habits.list(7),
        window.plannerAPI.goals.list(),
      ]);
      setHabitData(h || { dates: [], habits: [] });
      setGoals(g || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const addHabit = () => {
    setPopup({
      isOpen: true,
      text: 'New habit name (e.g., Drink water, Read 20 mins):',
      defaultValue: '',
      onSubmit: async (name) => {
        const clean = String(name || '').trim();
        setPopup({ isOpen: false });
        if (!clean) return;
        await trackSave(() => window.plannerAPI.habits.add({ name: clean }));
        loadAll();
      },
      onClose: () => setPopup({ isOpen: false }),
    });
  };

  const toggleHabitDay = async (habitId, dateStr) => {
    const updated = await trackSave(() => window.plannerAPI.habits.toggle(habitId, dateStr));
    setHabitData(updated);
  };

  const deleteHabit = async (habitId) => {
    await trackSave(() => window.plannerAPI.habits.delete(habitId));
    loadAll();
  };

  const handleAddGoal = async (e) => {
    e.preventDefault();
    if (!newGoalTitle.trim()) return;
    const saved = await trackSave(() =>
      window.plannerAPI.goals.save({
        title: newGoalTitle.trim(),
        description: newGoalDesc.trim(),
        target_date: newGoalDate || null,
        progress: 0,
        milestones: [],
      })
    );
    setGoals((prev) => [saved, ...prev]);
    setNewGoalTitle('');
    setNewGoalDate('');
    setNewGoalDesc('');
  };

  const updateGoal = async (goal, patch) => {
    const next = { ...goal, ...patch };
    const saved = await trackSave(() => window.plannerAPI.goals.save(next));
    setGoals((prev) => prev.map((g) => (g.id === saved.id ? saved : g)));
  };

  const addMilestone = (goal) => {
    setPopup({
      isOpen: true,
      text: `Add milestone for "${goal.title}":`,
      defaultValue: '',
      onSubmit: async (text) => {
        const clean = String(text || '').trim();
        setPopup({ isOpen: false });
        if (!clean) return;
        const milestones = [...(goal.milestones || []), { text: clean, done: false }];
        await updateGoal(goal, { milestones });
      },
      onClose: () => setPopup({ isOpen: false }),
    });
  };

  const toggleMilestone = async (goal, idx) => {
    const milestones = (goal.milestones || []).map((m, i) => (i === idx ? { ...m, done: !m.done } : m));
    await updateGoal(goal, { milestones });
  };

  const deleteGoal = async (id) => {
    await trackSave(() => window.plannerAPI.goals.delete(id));
    setGoals((prev) => prev.filter((g) => g.id !== id));
  };

  return (
    <>
      <div id="habitsGoalsPage">
        <TopBar onDataChanged={loadAll} />

        <div className="entry-container">
          <h2 className="section-title">✨ habits & goals</h2>

          {loading ? (
            <p className="empty-hint">loading...</p>
          ) : (
            <div className="hg-grid">
              {/* HABITS */}
              <div className="cat-left">
                <div className="flex items-center justify-between mb-3">
                  <h3>habit tracker (last 7 days)</h3>
                  <button type="button" onClick={addHabit}>+ add habit</button>
                </div>

                {habitData.habits.length === 0 ? (
                  <p className="empty-hint">no habits yet. start small — add one daily habit!</p>
                ) : (
                  <div className="habit-table-wrap">
                    <table className="habit-table">
                      <thead>
                        <tr>
                          <th>habit</th>
                          {habitData.dates.map((d) => (
                            <th key={d}>{d.slice(5)}</th>
                          ))}
                          <th>streak</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {habitData.habits.map((h) => (
                          <tr key={h.id}>
                            <td className="habit-name-cell">
                              {h.emoji} {h.name}
                            </td>
                            {habitData.dates.map((d) => {
                              const done = h.completedDates.includes(d);
                              return (
                                <td key={d}>
                                  <button
                                    type="button"
                                    className={`habit-dot ${done ? 'done' : ''}`}
                                    onClick={() => toggleHabitDay(h.id, d)}
                                    title={`${h.name} on ${d}`}
                                  >
                                    {done ? '✓' : ''}
                                  </button>
                                </td>
                              );
                            })}
                            <td>🔥 {h.streak}d</td>
                            <td>
                              <button type="button" onClick={() => deleteHabit(h.id)} title="Move to Trash">x</button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* GOALS */}
              <div className="cat-right">
                <h3>personal goals</h3>
                <form onSubmit={handleAddGoal} className="goal-create-form">
                  <input
                    type="text"
                    placeholder="goal title..."
                    value={newGoalTitle}
                    onChange={(e) => setNewGoalTitle(e.target.value)}
                    required
                  />
                  <input
                    type="text"
                    placeholder="why it matters (optional)"
                    value={newGoalDesc}
                    onChange={(e) => setNewGoalDesc(e.target.value)}
                  />
                  <div className="flex gap-2">
                    <input
                      type="date"
                      value={newGoalDate}
                      onChange={(e) => setNewGoalDate(e.target.value)}
                    />
                    <button type="submit">+ add goal</button>
                  </div>
                </form>

                <div className="goals-list">
                  {goals.length === 0 && <p className="empty-hint">no goals yet. set an inspiring intention!</p>}
                  {goals.map((g) => (
                    <div key={g.id} className="goal-card">
                      <div className="flex justify-between items-start gap-2">
                        <div>
                          <strong>{g.is_pinned ? '📌 ' : ''}{g.title}</strong>
                          {g.target_date && <div className="search-sub">target: {g.target_date}</div>}
                        </div>
                        <div className="flex gap-1">
                          <button type="button" onClick={() => updateGoal(g, { is_pinned: !g.is_pinned })} title="Pin">
                            📌
                          </button>
                          <button type="button" onClick={() => deleteGoal(g.id)} title="Trash">x</button>
                        </div>
                      </div>

                      {g.description && <p className="goal-desc">{g.description}</p>}

                      <div className="goal-progress-row">
                        <div className="goal-bar">
                          <div className="goal-bar-fill" style={{ width: `${g.progress}%` }} />
                        </div>
                        <span>{g.progress}%</span>
                      </div>

                      {(!g.milestones || g.milestones.length === 0) && (
                        <input
                          type="range"
                          min="0"
                          max="100"
                          value={g.progress}
                          onChange={(e) => updateGoal(g, { progress: Number(e.target.value) })}
                          className="w-full"
                        />
                      )}

                      <div className="goal-milestones">
                        {(g.milestones || []).map((m, idx) => (
                          <label key={idx} className="checkbox-row mini-check">
                            <input type="checkbox" checked={Boolean(m.done)} onChange={() => toggleMilestone(g, idx)} />
                            <span className={m.done ? 'checked-text' : ''}>{m.text}</span>
                          </label>
                        ))}
                        <button type="button" className="mt-1" onClick={() => addMilestone(g)}>
                          + milestone
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      <Popup {...popup} />
    </>
  );
}
