// Thèmes visuels : polices, couleurs et fonds appliqués à tout l'eBook.
export const THEMES = [
  { id: 'nuit', name: 'Nuit dorée', title: 'Great Vibes', body: 'Cormorant Garamond', bodySize: 15, text: '#f1ece2', accent: '#d9b25f', bg: '#0d0d0f', chapterBg: '#000000', coverText: '#ffffff', overlay: 'rgba(0,0,0,0.45)', titleScale: 1.25 },
  { id: 'classique', name: 'Classique', title: 'Playfair Display', body: 'Lora', bodySize: 13, text: '#25221e', accent: '#9b2c2c', bg: '#fffdf8', chapterBg: '#f5eee2', coverText: '#ffffff', overlay: 'rgba(20,10,5,0.5)' },
  { id: 'minimal', name: 'Minimal', title: 'Montserrat', body: 'Inter', bodySize: 12, text: '#1f2328', accent: '#111111', bg: '#ffffff', chapterBg: '#f3f4f6', coverText: '#ffffff', overlay: 'rgba(0,0,0,0.38)' },
  { id: 'business', name: 'Business', title: 'Poppins', body: 'Merriweather', bodySize: 12, text: '#1e293b', accent: '#1d4ed8', bg: '#ffffff', chapterBg: '#e8eefc', coverText: '#ffffff', overlay: 'rgba(10,25,70,0.55)' },
  { id: 'nature', name: 'Nature', title: 'Raleway', body: 'Lora', bodySize: 13, text: '#1f2a1f', accent: '#2f6b3a', bg: '#fbfaf3', chapterBg: '#e7efe0', coverText: '#ffffff', overlay: 'rgba(15,40,20,0.45)' },
  { id: 'rose', name: 'Douceur rose', title: 'Dancing Script', body: 'Poppins', bodySize: 12, text: '#3b2a33', accent: '#c2417a', bg: '#fff7fa', chapterBg: '#fde4ee', coverText: '#ffffff', overlay: 'rgba(80,20,50,0.35)', titleScale: 1.15 },
  { id: 'impact', name: 'Impact', title: 'Bebas Neue', body: 'Inter', bodySize: 12, text: '#111111', accent: '#ff5a1f', bg: '#ffffff', chapterBg: '#111111', chapterText: '#ffffff', coverText: '#ffffff', overlay: 'rgba(0,0,0,0.5)', titleScale: 1.2 },
  { id: 'carnet', name: 'Carnet', title: 'Caveat', body: 'Libre Baskerville', bodySize: 12, text: '#2b2620', accent: '#b4532a', bg: '#f6efe1', chapterBg: '#ece0c8', coverText: '#ffffff', overlay: 'rgba(40,25,10,0.45)', titleScale: 1.2 },
];
export const theme = id => THEMES.find(t => t.id === id) || THEMES[1];

export const FONTS = ['Inter', 'Poppins', 'Montserrat', 'Raleway', 'Oswald', 'Bebas Neue', 'Playfair Display', 'Lora', 'Merriweather', 'Libre Baskerville', 'Cormorant Garamond', 'Dancing Script', 'Great Vibes', 'Caveat'];
export const COLORS = ['#000000', '#ffffff', '#1f2937', '#64748b', '#0f766e', '#14b8a6', '#1d4ed8', '#7c3aed', '#c2417a', '#dc2626', '#ff6b4a', '#f59e0b', '#d9b25f', '#2f6b3a', '#f5eee2', '#fde4ee', '#e8eefc', '#e7efe0'];

/* ---------- photos libres (Openverse, licences commerciales) ---------- */
// Source 1 : Wikimedia Commons (sans clé, limites larges). Source 2 : Openverse.
const stripTags = h => { const d = document.createElement('div'); d.innerHTML = h || ''; return d.textContent.trim(); };
async function searchWikimedia(q, page = 1, shape = '') {
  const u = `https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrsearch=${encodeURIComponent('filetype:bitmap ' + q)}&gsrnamespace=6&gsrlimit=30&gsroffset=${(page - 1) * 30}&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=1280&iiextmetadatafilter=LicenseShortName|Artist|ObjectName`;
  const r = await fetch(u);
  if (!r.ok) throw new Error('Wikimedia ' + r.status);
  const d = await r.json();
  const pages = Object.values(d.query?.pages || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
  const out = [];
  for (const p of pages) {
    const ii = p.imageinfo?.[0]; if (!ii || !ii.thumburl) continue;
    const m = ii.extmetadata || {}, lic = (m.LicenseShortName?.value || '').trim();
    if (!/^(cc0|public domain|pd|cc[ -]by(-sa)?[ -]\d)/i.test(lic)) continue;
    if (ii.width < 500 || ii.height < 400) continue;
    if (shape === 'tall' && ii.height < ii.width * 0.95) continue;
    if (shape === 'wide' && ii.width < ii.height * 1.15) continue;
    out.push({
      id: 'wm' + p.pageid,
      thumb: ii.thumburl.replace(/\/1280px-/, '/330px-'),
      full: ii.thumburl,
      credit: { title: stripTags(m.ObjectName?.value) || p.title.replace(/^File:/, ''), creator: stripTags(m.Artist?.value).slice(0, 80) || 'Wikimedia Commons', license: lic, url: ii.descriptionurl || '' }
    });
  }
  return out;
}

export async function searchPhotos(q, page = 1, shape = '') {
  let res = [];
  try { res = await searchWikimedia(q, page, shape); } catch {}
  if (res.length < 6) { try { res = res.concat(await searchOpenverse(q, page, shape)); } catch (e) { if (!res.length) throw e; } }
  return res;
}

let ovBlocked = 0; // Openverse limite les recherches : après un refus, on ne perd plus de temps avec
async function searchOpenverse(q, page = 1, shape = '') {
  if (Date.now() < ovBlocked) throw new Error('Aucune photo trouvée. Essaie avec un ou deux mots simples en anglais.');
  const u = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=20&page=${page}&license_type=commercial,modification&mature=false&category=photograph${shape ? '&aspect_ratio=' + shape : ''}`;
  const r = await fetch(u);
  if (r.status === 429) ovBlocked = Date.now() + 36e5;
  if (!r.ok) throw new Error('Recherche photo indisponible pour le moment (' + r.status + '). Réessaie plus tard ou importe tes images.');
  const d = await r.json();
  return (d.results || []).map(x => ({
    id: x.id,
    thumb: `https://api.openverse.org/v1/images/${x.id}/thumb/`,
    full: `https://api.openverse.org/v1/images/${x.id}/thumb/?full_size=true`,
    credit: { title: x.title || 'Photo', creator: x.creator || 'Inconnu', license: ('CC ' + (x.license || '').toUpperCase() + ' ' + (x.license_version || '')).trim(), url: x.foreign_landing_url || '' }
  }));
}

/* ---------- recherche automatique : on élargit les mots jusqu'à trouver ---------- */
const found = new Map();
async function searchRetry(q, shape) {
  const k = shape + '|' + q; if (found.has(k)) return found.get(k);
  for (let i = 0; i < 2; i++) {
    try { const r = await searchWikimedia(q, 1, shape); found.set(k, r); return r; }
    catch { await new Promise(r => setTimeout(r, 1500)); }
  }
  try { return await searchOpenverse(q, 1, shape); } catch { return []; }
}
export function photoVariants(queries) {
  const base = queries.flatMap(q => String(q || '').split(/[,;|\n]/)).map(q => q.replace(/["'’]/g, ' ').replace(/\b(close[- ]?up|photo(graph)?|picture|image)\b/gi, '').replace(/\s+/g, ' ').trim().toLowerCase()).filter(Boolean);
  // « golden crispy chicken wings » ne donne rien : « chicken wings » oui
  const short = q => { const w = q.split(' '); return w.length > 2 ? [w.slice(0, 2).join(' '), w.slice(-2).join(' ')] : []; };
  return [...new Set([...base, ...base.flatMap(short)])]; // d'abord les mots exacts, ensuite les versions raccourcies
}
// Renvoie { src, credit } ou null. queries : de la plus précise à la plus générale.
export async function findPhoto(queries, { shape = 'wide', aspect = 0, max = 1400, used = new Set() } = {}) {
  for (const q of photoVariants(queries).slice(0, 9)) {
    let tries = 0;
    // les photos dont le titre contient les mots cherchés passent devant
    const words = q.split(' ').map(w => w.replace(/s$/, '')), score = ph => words.filter(w => ph.credit.title.toLowerCase().includes(w)).length;
    for (const ph of [...await searchRetry(q, shape)].sort((a, b) => score(b) - score(a))) {
      if (used.has(ph.id)) continue;
      if (/bacteri|microscop|micrograph|histolog|\b(map|logo|diagram|chart|screenshot|coat of arms|stamp|scan)\b/i.test(ph.credit.title) && !/bacteri|microscop|map|logo|diagram|chart|stamp/i.test(q)) continue;
      if (tries++ >= 3) break;
      used.add(ph.id);
      const src = await urlToDataURL(ph.full, max, aspect);
      if (src.startsWith('data:')) return { src, credit: { ...ph.credit, src } };
    }
  }
  return null;
}
// Plusieurs recherches à la fois, sans surcharger la banque de photos
export async function mapLimit(list, n, fn) {
  let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < list.length) { const k = i++; await fn(list[k], k); } }));
}
export const spread = (len, n) => n <= 0 ? [] : len <= n ? Array.from({ length: len }, (_, i) => i) : n === 1 ? [0] : [...new Set(Array.from({ length: n }, (_, k) => Math.round(k * (len - 1) / (n - 1))))];

export function aiImageUrl(prompt, w = 768, h = 1024) {
  return `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=${w}&height=${h}&nologo=true&seed=${Math.floor(Math.random() * 1e6)}`;
}

// Copie une image distante dans le projet (marche hors ligne, exports fiables)
export async function urlToDataURL(url, max = 1400, aspect = 0) {
  try {
    const b = await (await fetch(url, { mode: 'cors' })).blob();
    if (!/^image\//.test(b.type)) return url;
    const bm = await createImageBitmap(b);
    // recadrage au centre si un format est demandé (ex. 2.5 = bandeau large)
    let sx = 0, sy = 0, sw = bm.width, sh = bm.height;
    if (aspect) { if (sw / sh > aspect) { sw = Math.round(sh * aspect); sx = Math.round((bm.width - sw) / 2); } else { sh = Math.round(sw / aspect); sy = Math.round((bm.height - sh) / 2); } }
    const k = Math.min(1, max / Math.max(sw, sh));
    const c = document.createElement('canvas'); c.width = Math.round(sw * k); c.height = Math.round(sh * k);
    c.getContext('2d').drawImage(bm, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.86);
  } catch { return url; }
}

// Réduit une image importée pour ne pas alourdir le projet
export function fileToDataURL(file, max = 1600) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.86));
      };
      img.onerror = rej; img.src = fr.result;
    };
    fr.onerror = rej; fr.readAsDataURL(file);
  });
}
