// Traduction d'un eBook entier : nouvelle copie, même design, mêmes images, pages recalculées.
import { translateItems, maskImages, unmaskImages, LANGS } from './ai.js';
import { L, esc, strip, textGroups, reflowChapter, refreshCredits, fitText } from './layout.js';
import { saveProject, uid, hasAI } from './store.js';
import { toast, busy } from './ui.js';

export const FLAGS = { fr: '🇫🇷', en: '🇺🇸', de: '🇩🇪', es: '🇪🇸', it: '🇮🇹', pt: '🇵🇹' };
export const LANG_NAMES = { fr: 'Français', en: 'English', de: 'Deutsch', es: 'Español', it: 'Italiano', pt: 'Português' };

// Ce qui est déjà traduit est gardé si le quota s'arrête en route
const TKEY = 'atelier-ebook-traduction';
const loadMemo = () => { try { return JSON.parse(localStorage.getItem(TKEY)) || {}; } catch { return {}; } };
const saveMemo = m => { try { localStorage.setItem(TKEY, JSON.stringify(m)); } catch {} };

const BATCH = 7000;
export async function translateProject(src, lang, { adapt = true, onProgress = () => {} } = {}) {
  const from = src.lang || 'fr', p = JSON.parse(JSON.stringify(src));
  const labFrom = L(src); p.lang = lang; const labTo = L(p);
  Object.assign(p, { id: uid(), isTemplate: false, createdAt: Date.now(), translatedFrom: src.id });
  delete p.review; if (p.source) p.source = { ...p.source, lang };
  p.pages = p.pages.filter(x => x.role !== 'credits');

  // 1) liste de tous les textes, avec ce qu'il faut faire de chaque traduction
  const jobs = [];
  const add = (text, set) => { if (strip(text)) jobs.push({ text, set }); };
  add(esc(p.title), t => p.title = strip(t)); if (p.subtitle) add(esc(p.subtitle), t => p.subtitle = strip(t));
  const groups = textGroups(p), flowed = new Set(groups.flatMap(g => g.pages)), fit = [];
  for (const pg of p.pages) for (const el of pg.els) {
    if (el.type !== 'text' || el.role === 'pagenum' || el.role === 'toc' || (flowed.has(pg) && el.role === 'body')) continue;
    const plain = strip(el.html);
    if (el.role === 'chapnum' && plain.startsWith(labFrom.chapter)) { el.html = esc(plain.replace(labFrom.chapter, labTo.chapter)); continue; }
    if (el.role === 'author') { if (plain.startsWith(labFrom.by + ' ')) el.html = esc(labTo.by + plain.slice(labFrom.by.length)); continue; }
    add(el.html, t => { el.html = t; fit.push([el, pg]); });
  }
  for (const g of groups) for (const b of g.blocks) {
    if (b.t === 'raw') add(b.x, t => b.x = t); else add(esc(b.x), t => b.x = strip(t));
  }

  // 2) traduction par paquets, chaque texte une seule fois (les images ne partent jamais à l'IA)
  const uniq = [...new Set(jobs.map(j => j.text))], masks = uniq.map(maskImages);
  const key = [src.id, src.updatedAt, lang, adapt].join('|'), memo = loadMemo(), got = (memo[key] = memo[key] || {});
  const batches = []; let cur = [], size = 0;
  uniq.forEach((_, i) => {
    if (got[i]) return;
    const n = masks[i].html.length;
    if (cur.length && size + n > BATCH) { batches.push(cur); cur = []; size = 0; }
    cur.push(i); size += n;
  });
  if (cur.length) batches.push(cur);
  const run = async (idx, tries = 0) => {
    const out = await translateItems(idx.map(i => masks[i].html), { from, to: lang, adapt, title: strip(got[0] || '') || src.title });
    const back = idx.map((i, k) => { const t = out && typeof out[k] === 'string' ? unmaskImages(out[k], masks[i].imgs) : null; return t && strip(t) ? t : null; });
    if (out?.length === idx.length && back.every(Boolean)) { idx.forEach((i, k) => got[i] = back[k]); saveMemo(memo); return; }
    // réponse incomplète : on recommence avec deux paquets plus petits
    if (idx.length > 1) { const h = idx.length >> 1; await run(idx.slice(0, h)); await run(idx.slice(h)); return; }
    if (tries < 1) return run(idx, tries + 1);
    throw new Error('Un passage n\'a pas pu être traduit. Relance la traduction : elle reprendra là où elle s\'est arrêtée.');
  };
  for (let b = 0; b < batches.length; b++) { onProgress(b + 1, batches.length); await run(batches[b]); }
  const dict = new Map(uniq.map((t, i) => [t, got[i]]));
  jobs.forEach(j => j.set(dict.get(j.text)));

  // 3) nouvelle mise en page : un texte traduit n'a jamais la même longueur
  await document.fonts.ready;
  groups.forEach(g => reflowChapter(p, g, []));
  fit.forEach(([el, pg]) => fitText(el, pg, p));
  if (p.credits?.length) refreshCredits(p);
  await saveProject(p);
  delete memo[key]; saveMemo(memo);
  return p;
}

export function openTranslate(project, onDone) {
  if (!hasAI()) return toast('Ajoute ta clé IA dans Réglages IA.', true);
  const from = project.lang || 'fr', pick = new Set();
  const bg = document.createElement('div'); bg.className = 'modalbg';
  bg.innerHTML = `<div class="modal" style="max-width:620px"><header><div><h2>🌍 Traduire cet eBook</h2><div class="dots">« ${esc(project.title)} » · ${FLAGS[from] || ''} ${LANG_NAMES[from] || from}</div></div><button class="btn small ghost" id="tx">✕</button></header>
    <label class="f">Traduire en <small>(tu peux en choisir plusieurs)</small></label>
    <div class="chips" id="tl">${Object.keys(LANGS).filter(k => k !== from).map(k => `<button class="chip" data-v="${k}">${FLAGS[k]} ${LANG_NAMES[k]}</button>`).join('')}</div>
    <label class="row" style="margin-top:18px;gap:10px;cursor:pointer"><input type="checkbox" id="ta" checked style="width:20px;height:20px"><span><b>Adapter au pays (conseillé)</b><br><small class="muted">Monnaie, mesures, prénoms et exemples du pays, au lieu d'une traduction mot à mot.</small></span></label>
    <p class="muted" style="font-size:13px">Ton livre d'origine ne change pas. Chaque langue crée une copie avec le même design et les mêmes images.</p>
    <div style="text-align:center"><button class="btn primary big" id="tg">🌍 Traduire</button></div></div>`;
  document.body.appendChild(bg);
  const $ = s => bg.querySelector(s);
  $('#tx').onclick = () => bg.remove();
  bg.querySelectorAll('#tl .chip').forEach(b => b.onclick = () => { const v = b.dataset.v; pick.has(v) ? pick.delete(v) : pick.add(v); b.classList.toggle('on', pick.has(v)); });
  $('#tg').onclick = async () => {
    if (!pick.size) return toast('Choisis au moins une langue.', true);
    const adapt = $('#ta').checked, done = busy('Traduction…'), made = [];
    try {
      for (const k of [...pick]) {
        made.push(await translateProject(project, k, { adapt, onProgress: (i, n) => done.set(`Traduction en ${LANGS[k]} : ${i} / ${n}…`) }));
        pick.delete(k); bg.querySelector(`#tl [data-v="${k}"]`)?.classList.remove('on');
      }
      bg.remove(); toast(`${made.length} eBook(s) traduit(s) ✓ Relis-les avant de les vendre.`);
      onDone && onDone(made);
    } catch (e) { toast((made.length ? `${made.length} langue(s) terminée(s). ` : '') + e.message + ' Ce qui est déjà traduit est gardé : relance pour continuer.', true); }
    finally { done(); }
  };
}
