import { useEffect, useRef, useState } from 'react';
import DOMPurify from 'dompurify';

function sanitizeHtml(html) {
  return DOMPurify.sanitize(String(html || ''), {
    ALLOWED_TAGS: [
      'p', 'br', 'b', 'strong', 'i', 'em', 'u', 's',
      'h1', 'h2', 'h3', 'ul', 'ol', 'li', 'a', 'div', 'span',
      'input', 'label', 'blockquote',
    ],
    ALLOWED_ATTR: ['href', 'target', 'rel', 'type', 'checked', 'class', 'data-checklist'],
  });
}

export default function RichTextEditor({
  value = '',
  placeholder = 'write here...',
  onChange,
  onBlurFlush,
  minHeight = 140,
  lined = true,
}) {
  const editorRef = useRef(null);
  const lastExternalRef = useRef(value);
  const [linkPrompt, setLinkPrompt] = useState(false);
  const [linkUrl, setLinkUrl] = useState('https://');
  const savedRangeRef = useRef(null);

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (value !== lastExternalRef.current && el.innerHTML !== value) {
      el.innerHTML = sanitizeHtml(value);
      lastExternalRef.current = value;
    }
  }, [value]);

  useEffect(() => {
    const el = editorRef.current;
    if (el && !el.innerHTML && value) {
      el.innerHTML = sanitizeHtml(value);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const emitChange = () => {
    const el = editorRef.current;
    if (!el) return;
    // Sync checkbox attributes into DOM HTML so innerHTML persists checked state!
    el.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
      if (cb.checked) cb.setAttribute('checked', 'checked');
      else cb.removeAttribute('checked');
    });
    const clean = sanitizeHtml(el.innerHTML);
    lastExternalRef.current = clean;
    if (onChange) onChange(clean);
  };

  const exec = (cmd, arg = null) => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    document.execCommand(cmd, false, arg);
    emitChange();
  };

  const insertChecklistItem = () => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const html = `<div class="rt-check-row" data-checklist="1"><input type="checkbox" /> <span>to-do item</span></div>`;
    document.execCommand('insertHTML', false, html);
    emitChange();
  };

  const openLinkModal = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange();
    }
    setLinkUrl('https://');
    setLinkPrompt(true);
  };

  const applyLink = (e) => {
    e.preventDefault();
    setLinkPrompt(false);
    let url = linkUrl.trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url) && !/^mailto:/i.test(url)) {
      url = 'https://' + url;
    }
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    if (savedRangeRef.current) {
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
    document.execCommand('createLink', false, url);
    el.querySelectorAll('a').forEach((a) => {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    });
    emitChange();
  };

  const handleKeyDown = (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey) {
      const key = e.key.toLowerCase();
      if (key === 'b') {
        e.preventDefault();
        exec('bold');
      } else if (key === 'i') {
        e.preventDefault();
        exec('italic');
      } else if (key === 'u') {
        e.preventDefault();
        exec('underline');
      } else if (key === 'k') {
        e.preventDefault();
        openLinkModal();
      }
    }
  };

  return (
    <div className="rich-editor-wrap">
      <div className="editor-toolbar">
        <button type="button" title="Heading 1" onMouseDown={(e) => { e.preventDefault(); exec('formatBlock', 'H2'); }}>
          H1
        </button>
        <button type="button" title="Heading 2" onMouseDown={(e) => { e.preventDefault(); exec('formatBlock', 'H3'); }}>
          H2
        </button>
        <button type="button" title="Normal text" onMouseDown={(e) => { e.preventDefault(); exec('formatBlock', 'P'); }}>
          P
        </button>
        <button type="button" title="Bold (Ctrl+B)" onMouseDown={(e) => { e.preventDefault(); exec('bold'); }}>
          <b>B</b>
        </button>
        <button type="button" title="Italic (Ctrl+I)" onMouseDown={(e) => { e.preventDefault(); exec('italic'); }}>
          <i>I</i>
        </button>
        <button type="button" title="Underline (Ctrl+U)" onMouseDown={(e) => { e.preventDefault(); exec('underline'); }}>
          <u>U</u>
        </button>
        <button type="button" title="Bullet List" onMouseDown={(e) => { e.preventDefault(); exec('insertUnorderedList'); }}>
          • List
        </button>
        <button type="button" title="Numbered List" onMouseDown={(e) => { e.preventDefault(); exec('insertOrderedList'); }}>
          1. List
        </button>
        <button type="button" title="Insert Checklist Item" onMouseDown={(e) => { e.preventDefault(); insertChecklistItem(); }}>
          ☑ Check
        </button>
        <button type="button" title="Insert Link (Ctrl+K)" onMouseDown={(e) => { e.preventDefault(); openLinkModal(); }}>
          🔗 Link
        </button>
      </div>

      {linkPrompt && (
        <form className="inline-link-bar" onSubmit={applyLink}>
          <input
            type="url"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder="https://example.com"
            autoFocus
          />
          <button type="submit">Insert</button>
          <button type="button" onClick={() => setLinkPrompt(false)}>Cancel</button>
        </form>
      )}

      <div
        ref={editorRef}
        className={`editor ${lined ? 'editor-lined' : ''}`}
        style={{ minHeight }}
        contentEditable
        suppressContentEditableWarning
        data-placeholder={placeholder}
        onInput={emitChange}
        onChange={emitChange}
        onClick={(e) => {
          if (e.target && e.target.tagName === 'INPUT' && e.target.type === 'checkbox') {
            setTimeout(emitChange, 0);
          }
        }}
        onKeyDown={handleKeyDown}
        onBlur={() => {
          emitChange();
          if (onBlurFlush) onBlurFlush();
        }}
      />
    </div>
  );
}
