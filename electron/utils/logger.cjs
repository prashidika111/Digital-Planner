const fs = require('fs');
const path = require('path');

const SENSITIVE_KEYS = new Set([
  'password',
  'currentPassword',
  'newPassword',
  'confirmPassword',
  'password_hash',
  'password_salt',
  'recoveryKey',
  'recovery_key_hash',
  'recovery_key_salt',
  'token',
  'sessionToken',
]);

function redact(value, depth = 0) {
  if (depth > 4) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value.length > 500 ? value.slice(0, 500) + '...[truncated]' : value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redact(item, depth + 1));
  }
  if (typeof value === 'object') {
    if (value instanceof Error) {
      return { name: value.name, message: value.message, stack: value.stack };
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEYS.has(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redact(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

class Logger {
  constructor() {
    this.logFile = null;
    this.maxBytes = 2 * 1024 * 1024;
  }

  init(logsDir) {
    fs.mkdirSync(logsDir, { recursive: true });
    this.logFile = path.join(logsDir, 'planner.log');
    this.rotateIfNeeded();
  }

  rotateIfNeeded() {
    if (!this.logFile) return;
    try {
      if (fs.existsSync(this.logFile)) {
        const stat = fs.statSync(this.logFile);
        if (stat.size >= this.maxBytes) {
          const prev = path.join(path.dirname(this.logFile), 'planner.prev.log');
          if (fs.existsSync(prev)) fs.unlinkSync(prev);
          fs.renameSync(this.logFile, prev);
        }
      }
    } catch {
      // Never crash app due to logging rotation
    }
  }

  write(level, message, meta) {
    const entry = {
      ts: new Date().toISOString(),
      level,
      message: String(message),
    };
    if (meta !== undefined) {
      entry.meta = redact(meta);
    }
    const line = JSON.stringify(entry) + '\n';
    if (this.logFile) {
      try {
        this.rotateIfNeeded();
        fs.appendFileSync(this.logFile, line, 'utf8');
      } catch {
        // Ignore write error
      }
    }
  }

  info(message, meta) {
    this.write('INFO', message, meta);
  }

  warn(message, meta) {
    this.write('WARN', message, meta);
  }

  error(message, meta) {
    this.write('ERROR', message, meta);
  }
}

module.exports = new Logger();
