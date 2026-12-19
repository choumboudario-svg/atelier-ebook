// Stockage local (IndexedDB) : tout reste dans le navigateur de l'utilisateur.
const DB = 'atelier-ebook', STORE = 'projects';
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
function tx(mode, fn) {
  return db().then(d => new Promise((res, rej) => {
    const t = d.transaction(STORE, mode), s = t.objectStore(STORE);
    const out = fn(s);
    t.oncomplete = () => res(out && out.result !== undefined ? out.result : out);
    t.onerror = () => rej(t.error);
  }));
}
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const listProjects = () => tx('readonly', s => s.getAll()).then(a => (a || []).sort((x, y) => y.updatedAt - x.updatedAt));
export const getProject = id => tx('readonly', s => s.get(id));
export const saveProject = p => { p.updatedAt = Date.now(); return tx('readwrite', s => s.put(JSON.parse(JSON.stringify(p)))); };
export const deleteProject = id => tx('readwrite', s => s.delete(id));

// Réglages IA (clé gardée uniquement dans ce navigateur)
const SKEY = 'atelier-ebook-settings';
export function getSettings() {
  try { return Object.assign({ provider: 'gemini', geminiKey: '', geminiModel: 'gemini-2.5-flash', oaBase: 'https://openrouter.ai/api/v1', oaKey: '', oaModel: 'google/gemini-2.5-flash', author: '' }, JSON.parse(localStorage.getItem(SKEY) || '{}')); }
  catch { return { provider: 'gemini' }; }
}
export function setSettings(s) { localStorage.setItem(SKEY, JSON.stringify(s)); }
export function hasAI() { const s = getSettings(); return s.provider === 'gemini' ? !!s.geminiKey : !!(s.oaKey && s.oaBase); }
