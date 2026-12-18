const { contextBridge, ipcRenderer } = require('electron');

async function invoke(channel, ...args) {
  const res = await ipcRenderer.invoke(channel, ...args);
  if (!res || typeof res !== 'object') {
    throw new Error(`Invalid IPC response from ${channel}`);
  }
  if (!res.ok) {
    const err = new Error(res.error || 'Operation failed');
    err.code = res.error && res.error.startsWith('LOCKED:') ? 'LOCKED' : 'IPC_ERROR';
    throw err;
  }
  return res.data;
}

contextBridge.exposeInMainWorld('plannerAPI', {
  isDesktop: true,
  auth: {
    status: () => invoke('auth:status'),
    createProfile: (payload) => invoke('auth:createProfile', payload),
    login: (payload) => invoke('auth:login', payload),
    lock: () => invoke('auth:lock'),
    recoverPassword: (payload) => invoke('auth:recoverPassword', payload),
    changePassword: (payload) => invoke('auth:changePassword', payload),
    regenerateRecoveryKey: (payload) => invoke('auth:regenerateRecoveryKey', payload),
    updateProfile: (payload) => invoke('auth:updateProfile', payload),
  },
  settings: {
    get: () => invoke('settings:get'),
    update: (patch) => invoke('settings:update', patch),
  },
  home: {
    get: () => invoke('home:get'),
    summary: () => invoke('home:summary'),
    addDaily: (text) => invoke('daily:add', text),
    updateDaily: (id, patch) => invoke('daily:update', id, patch),
    deleteDaily: (id) => invoke('daily:delete', id),
    addTodo: (payload) => invoke('todo:add', payload),
    updateTodo: (id, patch) => invoke('todo:update', id, patch),
    deleteTodo: (id) => invoke('todo:delete', id),
    addSchedule: (payload) => invoke('schedule:add', payload),
    updateSchedule: (id, patch) => invoke('schedule:update', id, patch),
    deleteSchedule: (id) => invoke('schedule:delete', id),
  },
  categories: {
    list: (opts) => invoke('category:list', opts),
    add: (payload) => invoke('category:add', payload),
    update: (id, patch) => invoke('category:update', id, patch),
    delete: (id) => invoke('category:delete', id),
    detail: (id, opts) => invoke('category:detail', id, opts),
    addReminder: (categoryId, text) => invoke('reminder:add', categoryId, text),
    updateReminder: (id, patch) => invoke('reminder:update', id, patch),
    deleteReminder: (id) => invoke('reminder:delete', id),
  },
  entries: {
    add: (payload) => invoke('entry:add', payload),
    update: (id, patch) => invoke('entry:update', id, patch),
    reorder: (categoryId, orderedIds) => invoke('entry:reorder', categoryId, orderedIds),
    delete: (id) => invoke('entry:delete', id),
    detail: (id) => invoke('entry:detail', id),
    addPage: (entryId, title) => invoke('page:add', entryId, title),
    updatePage: (pageId, patch) => invoke('page:update', pageId, patch),
    deletePage: (pageId) => invoke('page:delete', pageId),
    addTodo: (entryId, text) => invoke('entryTodo:add', entryId, text),
    updateTodo: (id, patch) => invoke('entryTodo:update', id, patch),
    deleteTodo: (id) => invoke('entryTodo:delete', id),
  },
  tags: {
    list: () => invoke('tag:list'),
    addToEntry: (entryId, name, color) => invoke('tag:addToEntry', entryId, name, color),
    removeFromEntry: (entryId, tagId) => invoke('tag:removeFromEntry', entryId, tagId),
  },
  attachments: {
    pickAndAttach: (opts) => invoke('attachment:pickAndAttach', opts),
    delete: (id) => invoke('attachment:delete', id),
    open: (storedName) => invoke('attachment:open', storedName),
  },
  gallery: {
    pickAndReplace: (opts) => invoke('gallery:pickAndReplace', opts),
    resetDefaults: () => invoke('gallery:resetDefaults'),
  },
  journal: {
    list: () => invoke('journal:list'),
    save: (payload) => invoke('journal:save', payload),
    delete: (id) => invoke('journal:delete', id),
  },
  habits: {
    list: (days) => invoke('habit:list', days),
    add: (payload) => invoke('habit:add', payload),
    toggle: (habitId, dateStr) => invoke('habit:toggle', habitId, dateStr),
    delete: (id) => invoke('habit:delete', id),
  },
  goals: {
    list: () => invoke('goal:list'),
    save: (payload) => invoke('goal:save', payload),
    delete: (id) => invoke('goal:delete', id),
  },
  search: {
    query: (q) => invoke('search:query', q),
  },
  trash: {
    list: () => invoke('trash:list'),
    restore: (table, id) => invoke('trash:restore', table, id),
    deletePermanent: (table, id) => invoke('trash:deletePermanent', table, id),
    empty: () => invoke('trash:empty'),
  },
  migration: {
    status: () => invoke('migration:status'),
    run: (snapshot, opts) => invoke('migration:run', snapshot, opts),
  },
  backups: {
    info: () => invoke('backup:info'),
    create: (opts) => invoke('backup:create', opts),
    restore: (opts) => invoke('backup:restore', opts),
    openFolder: () => invoke('backup:openFolder'),
  },
  exportImport: {
    exportJson: () => invoke('export:json'),
    exportMarkdown: () => invoke('export:markdown'),
    exportPdf: (opts) => invoke('export:pdf', opts),
    pickAndPreviewImport: () => invoke('import:pickAndPreview'),
    confirmImportJson: (filePath) => invoke('import:confirmJson', filePath),
  },
  lifecycle: {
    flushBeforeClose: () => invoke('app:flushBeforeClose'),
    onBeforeClose: (callback) => {
      const listener = () => callback();
      ipcRenderer.on('app:before-close', listener);
      return () => ipcRenderer.removeListener('app:before-close', listener);
    },
    confirmReadyToClose: () => ipcRenderer.send('app:ready-to-close'),
  },
});
