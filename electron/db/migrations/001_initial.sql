-- 001_initial.sql: Core Digital Planner & Second Brain Schema

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profiles (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  username TEXT NOT NULL,
  display_name TEXT NOT NULL,
  avatar_emoji TEXT NOT NULL DEFAULT '🐾',
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  recovery_key_hash TEXT NOT NULL,
  recovery_key_salt TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  theme TEXT NOT NULL DEFAULT 'light',
  accent_palette TEXT NOT NULL DEFAULT 'pastel-cream',
  home_quote TEXT NOT NULL DEFAULT 'every small step i take is a promise to the future i''m building.',
  lock_on_start INTEGER NOT NULL DEFAULT 0,
  auto_backup_enabled INTEGER NOT NULL DEFAULT 1,
  backup_retention INTEGER NOT NULL DEFAULT 10,
  dashboard_widgets TEXT NOT NULL DEFAULT '{"stats":true,"routine":true,"clock":true,"gallery":true,"schedule":true,"todos":true}',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS daily_routines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  completed_today INTEGER NOT NULL DEFAULT 0,
  last_completed_date TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS todos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL DEFAULT '',
  checked INTEGER NOT NULL DEFAULT 0,
  priority TEXT NOT NULL DEFAULT 'normal',
  due_date TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL DEFAULT '',
  day TEXT NOT NULL DEFAULT '',
  time1 TEXT NOT NULL DEFAULT '',
  time2 TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#f6dede',
  sort_order INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '📁',
  quote TEXT NOT NULL DEFAULT 'write your thoughts here...',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS category_reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  text TEXT NOT NULL DEFAULT '',
  checked INTEGER NOT NULL DEFAULT 0,
  remind_at TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  pattern TEXT NOT NULL DEFAULT 'folder-1',
  divider_note TEXT NOT NULL DEFAULT 'write your thoughts here...',
  is_pinned INTEGER NOT NULL DEFAULT 0,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS entry_pages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  content_html TEXT NOT NULL DEFAULT '',
  content_text TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS entry_todos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  text TEXT NOT NULL DEFAULT '',
  checked INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  color TEXT NOT NULL DEFAULT '#f6dede',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS entry_tags (
  entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (entry_id, tag_id)
);

CREATE TABLE IF NOT EXISTS journal_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_date TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  mood TEXT NOT NULL DEFAULT '🌸',
  content_html TEXT NOT NULL DEFAULT '',
  content_text TEXT NOT NULL DEFAULT '',
  gratitude TEXT NOT NULL DEFAULT '',
  reflection TEXT NOT NULL DEFAULT '',
  is_favorite INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS habits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  emoji TEXT NOT NULL DEFAULT '✨',
  target_per_week INTEGER NOT NULL DEFAULT 7,
  color TEXT NOT NULL DEFAULT '#e6eadf',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS habit_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  habit_id INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
  record_date TEXT NOT NULL,
  completed INTEGER NOT NULL DEFAULT 1,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE(habit_id, record_date)
);

CREATE TABLE IF NOT EXISTS goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'personal',
  target_date TEXT,
  progress INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  milestones_json TEXT NOT NULL DEFAULT '[]',
  is_pinned INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id INTEGER REFERENCES entries(id) ON DELETE CASCADE,
  journal_id INTEGER REFERENCES journal_entries(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  deleted_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS gallery_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slot TEXT NOT NULL DEFAULT 'gallery',
  image_source TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  is_builtin INTEGER NOT NULL DEFAULT 1,
  attachment_id INTEGER REFERENCES attachments(id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS backup_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  backup_path TEXT NOT NULL,
  backup_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Indexes for query performance and referential lookups
CREATE INDEX IF NOT EXISTS idx_daily_routines_active ON daily_routines(deleted_at, sort_order);
CREATE INDEX IF NOT EXISTS idx_todos_active ON todos(deleted_at, sort_order);
CREATE INDEX IF NOT EXISTS idx_schedules_active ON schedules(deleted_at, sort_order);
CREATE INDEX IF NOT EXISTS idx_categories_active ON categories(deleted_at, sort_order);
CREATE INDEX IF NOT EXISTS idx_category_reminders_cat ON category_reminders(category_id, deleted_at, sort_order);
CREATE INDEX IF NOT EXISTS idx_entries_cat ON entries(category_id, deleted_at, sort_order);
CREATE INDEX IF NOT EXISTS idx_entry_pages_entry ON entry_pages(entry_id, deleted_at, sort_order);
CREATE INDEX IF NOT EXISTS idx_entry_todos_entry ON entry_todos(entry_id, deleted_at, sort_order);
CREATE INDEX IF NOT EXISTS idx_journal_date ON journal_entries(entry_date, deleted_at);
CREATE INDEX IF NOT EXISTS idx_habits_active ON habits(deleted_at, sort_order);
CREATE INDEX IF NOT EXISTS idx_habit_records_date ON habit_records(habit_id, record_date);
CREATE INDEX IF NOT EXISTS idx_goals_active ON goals(deleted_at, status);
CREATE INDEX IF NOT EXISTS idx_attachments_entry ON attachments(entry_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_attachments_journal ON attachments(journal_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_gallery_slot ON gallery_items(slot, sort_order);
