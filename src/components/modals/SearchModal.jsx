import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

export default function SearchModal({ isOpen, onClose }) {
  if (!isOpen) return null;
  return <SearchModalInner onClose={onClose} />;
}

function SearchModalInner({ onClose }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) return;
    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await window.plannerAPI.search.query(trimmed);
        if (active) setResults(res || []);
      } catch {
        if (active) setResults([]);
      } finally {
        if (active) setLoading(false);
      }
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);

  const displayedResults = query.trim() ? results : [];

  const badgeLabel = {
    category: '📁 category',
    entry: '🗂️ entry',
    note: '📝 note',
    journal: '📓 journal',
    todo: '☑ to-do',
    routine: '☀️ routine',
    schedule: '🗓️ schedule',
    goal: '🎯 goal',
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>🔍 search your second brain</h3>
          <button type="button" onClick={onClose}>close</button>
        </div>
        <input
          type="text"
          className="modal-search-input"
          placeholder="search notes, journals, folders, tasks, goals, tags..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
        />
        <div className="search-results">
          {loading && <p className="empty-hint">searching...</p>}
          {!loading && query.trim() && displayedResults.length === 0 && (
            <p className="empty-hint">no matching items found.</p>
          )}
          {!loading && !query.trim() && (
            <p className="empty-hint">type to search across all saved entries, notes, journals, tasks, and goals.</p>
          )}
          {displayedResults.map((item, i) => (
            <div
              key={`${item.type}-${item.id}-${i}`}
              className="search-result-item"
              onClick={() => {
                onClose();
                navigate(item.route);
              }}
            >
              <div className="search-result-top">
                <span className="search-badge">{badgeLabel[item.type] || item.type}</span>
                <strong>{item.title}</strong>
              </div>
              {item.subtitle && <div className="search-sub">{item.subtitle}</div>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
