import { useState, useEffect } from 'react';

export default function Popup(props) {
  if (!props.isOpen) return null;
  return <PopupInner key={`${props.text}-${props.defaultValue || ''}`} {...props} />;
}

function PopupInner({
  text,
  defaultValue = '',
  options = [],
  confirmOnly = false,
  confirmLabel = 'OK',
  danger = false,
  onSubmit,
  onClose,
}) {
  const [inputValue, setInputValue] = useState(defaultValue);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && onClose) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleFormSubmit = (e) => {
    e.preventDefault();
    if (onSubmit) onSubmit(inputValue);
  };

  return (
    <div id="popup" className="popup" onClick={onClose}>
      <div className="popup-box" onClick={(e) => e.stopPropagation()}>
        <p id="popupText">{text}</p>

        {options.length === 0 && !confirmOnly && (
          <form onSubmit={handleFormSubmit}>
            <input
              type="text"
              id="popupInput"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              autoFocus
            />
            <div className="popup-actions">
              <button type="submit">{confirmLabel}</button>
              <button type="button" onClick={onClose}>
                Cancel
              </button>
            </div>
          </form>
        )}

        {options.length === 0 && confirmOnly && (
          <div className="popup-actions">
            <button
              type="button"
              className={danger ? 'danger-btn' : ''}
              onClick={() => onSubmit && onSubmit(true)}
            >
              {confirmLabel}
            </button>
            <button type="button" onClick={onClose}>
              Cancel
            </button>
          </div>
        )}

        {options.length > 0 && (
          <>
            <div id="popupOptions">
              {options.map((opt, i) => (
                <button
                  key={i}
                  type="button"
                  className={opt.danger ? 'danger-btn' : ''}
                  onClick={() => {
                    if (opt.action) opt.action();
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="popup-actions">
              <button type="button" onClick={onClose}>
                Cancel
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
