import { uid } from './store.js';
import { theme } from './themes.js';

export const W = 595, H = 842;
export const FRAME = { x: 60, y: 62, w: 475, h: 700 };

export const LABELS = {
  fr: { chapter: 'Chapitre', toc: 'Sommaire', credits: 'Crédits photos', by: 'par', intro: 'Introduction', conclusion: 'Conclusion' },
  en: { chapter: 'Chapter', toc: 'Contents', credits: 'Photo credits', by: 'by', intro: 'Introduction', conclusion: 'Conclusion' },
  de: { chapter: 'Kapitel', toc: 'Inhalt', credits: 'Bildnachweise', by: 'von', intro: 'Einleitung', conclusion: 'Fazit' },
  es: { chapter: 'Capítulo', toc: 'Índice', credits: 'Créditos de fotos', by: 'por', intro: 'Introducción', conclusion: 'Conclusión' },
  it: { chapter: 'Capitolo', toc: 'Indice', credits: 'Crediti foto', by: 'di', intro: 'Introduzione', conclusion: 'Conclusione' },
  pt: { chapter: 'Capítulo', toc: 'Sumário', credits: 'Créditos das fotos', by: 'por', intro: 'Introdução', conclusion: 'Conclusão' },
};
export const L = p => LABELS[p.lang] || LABELS.fr;

export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const strip = h => { const d = document.createElement('div'); d.innerHTML = h || ''; return d.textContent.trim(); };

/* ---------- éléments ---------- */
export const textEl = (role, html, x, y, w, h, style = {}) => ({ id: uid(), type: 'text', role, html, x, y, w, h, style });
export const imgEl = (src, x, y, w, h, extra = {}) => ({ id: uid(), type: 'image', src, x, y, w, h, style: { radius: 0, opacity: 1 }, ...extra });
export const shapeEl = (shape, x, y, w, h, color) => ({ id: uid(), type: 'shape', shape, x, y, w, h, style: { bg: color, radius: shape === 'circle' ? 999 : 0, opacity: 1 } });
export const newPage = (role = 'text', els = [], bg = {}) => ({ id: uid(), role, bg, els });

/* ---------- styles par rôle (thème) ---------- */
function roleStyle(role, t) {
  const sc = t.titleScale || 1;
  switch (role) {
    case 'title': return { fontFamily: t.title, fontSize: Math.round(46 * sc), color: t.coverText, align: 'center', lineHeight: 1.1, bold: true };
    case 'subtitle': return { fontFamily: t.body, fontSize: 18, color: t.coverText, align: 'center', lineHeight: 1.35 };
    case 'author': return { fontFamily: t.body, fontSize: 14, color: t.coverText, align: 'center', letterSpacing: 2, upper: true };
    case 'chapnum': return { fontFamily: t.body, fontSize: 14, color: t.accent, align: 'left', letterSpacing: 3, upper: true, bold: true };
    case 'chaptitle': return { fontFamily: t.title, fontSize: Math.round(34 * sc), color: t.chapterText || t.text, align: 'left', lineHeight: 1.15, bold: true };
    case 'chapsum': return { fontFamily: t.body, fontSize: 14, color: t.chapterText || t.text, align: 'left', lineHeight: 1.5, italic: true };
    case 'pagenum': return { fontFamily: t.body, fontSize: 10, color: t.text, align: 'center', opacity: 0.7 };
    case 'body': case 'toc': return { fontSize: t.bodySize };
    default: return null;
  }
}
function pageBg(role, t) {
  if (role === 'chapter') return { color: t.chapterBg };
  if (role === 'cover') return { color: '#222', overlay: t.overlay };
  return { color: t.bg };
}

export function applyTheme(project, themeId) {
  const t = theme(themeId); project.theme = t.id;
  for (const pg of project.pages) {
    const keepImg = pg.bg?.image;
    pg.bg = Object.assign(pageBg(pg.role, t), keepImg ? { image: keepImg } : {});
    if (pg.role === 'cover' && keepImg) pg.bg.overlay = t.overlay;
    for (const el of pg.els) {
      if (el.type !== 'text') continue;
      const s = roleStyle(el.role, t);
      if (s) el.style = Object.assign({}, el.style, s);
      if (el.role === 'body' || el.role === 'toc') { delete el.style.fontFamily; delete el.style.color; }
    }
  }
  return project;
}

/* ---------- rendu d'une page ---------- */
export function pageVars(page, project) {
  const t = theme(project.theme);
  const txt = page.role === 'chapter' && t.chapterText ? t.chapterText : t.text;
  return { '--tf': `'${t.title}'`, '--bf': `'${t.body}'`, '--accent': t.accent, '--txt': page.textColor || txt };
}

export function styleEl(div, el) {
  const s = el.style || {};
  Object.assign(div.style, { left: el.x + 'px', top: el.y + 'px', width: el.w + 'px', height: el.h + 'px', zIndex: el.z || 1 });
  div.style.opacity = s.opacity ?? 1;
  div.style.transform = el.rot ? `rotate(${el.rot}deg)` : '';
  if (el.type === 'text') {
    div.style.fontFamily = s.fontFamily ? `'${s.fontFamily}'` : '';
    div.style.fontSize = s.fontSize ? s.fontSize + 'px' : '';
    div.style.color = s.color || '';
    div.style.textAlign = s.align || '';
    div.style.lineHeight = s.lineHeight || '';
    div.style.fontWeight = s.bold ? '700' : '';
    div.style.fontStyle = s.italic ? 'italic' : '';
    div.style.textDecoration = s.underline ? 'underline' : '';
    div.style.letterSpacing = s.letterSpacing ? s.letterSpacing + 'px' : '';
    div.style.textTransform = s.upper ? 'uppercase' : '';
    div.style.background = s.bg || '';
    div.style.padding = s.bg ? '10px 14px' : '';
    div.style.borderRadius = s.radius ? s.radius + 'px' : '';
    div.style.textShadow = s.shadow ? '0 2px 12px rgba(0,0,0,.55)' : '';
  } else if (el.type === 'image') {
    div.style.backgroundImage = `url("${el.src}")`;
    div.style.borderRadius = (s.radius || 0) + 'px';
  } else {
    div.style.background = s.bg || '#ccc';
    div.style.borderRadius = (s.radius || 0) + 'px';
  }
}

export function tocHtml(project) {
  const lab = L(project);
  let rows = '';
  project.pages.forEach((p, i) => {
    if (p.role !== 'chapter') return;
    const n = p.els.find(e => e.role === 'chapnum'), t = p.els.find(e => e.role === 'chaptitle');
    const name = [n && strip(n.html), t && strip(t.html)].filter(Boolean).join(' — ');
    rows += `<div class="toc"><span>${esc(name)}</span><span>${i + 1}</span></div>`;
  });
  return `<h2>${esc(lab.toc)}</h2>` + (rows || '<p>Ajoute des pages « chapitre » pour remplir le sommaire.</p>');
}

export function renderPage(page, project, index) {
  const d = document.createElement('div');
  d.className = 'page';
  d.dataset.id = page.id;
  for (const [k, v] of Object.entries(pageVars(page, project))) d.style.setProperty(k, v);
  d.style.background = page.bg?.color || '#fff';
  if (page.bg?.image) { const b = document.createElement('div'); b.className = 'bgimg'; b.style.backgroundImage = `url("${page.bg.image}")`; d.appendChild(b); }
  if (page.bg?.image && page.bg?.overlay) { const o = document.createElement('div'); o.className = 'bgov'; o.style.background = page.bg.overlay; d.appendChild(o); }
  for (const el of page.els) {
    const e = document.createElement('div');
    e.className = 'el ' + (el.type === 'image' ? 'img' : el.type);
    e.dataset.id = el.id;
    if (el.type === 'text') {
      if (el.role === 'pagenum') e.textContent = String(index + 1);
      else if (el.role === 'toc') e.innerHTML = tocHtml(project);
      else e.innerHTML = el.html;
    }
    styleEl(e, el);
    d.appendChild(e);
  }
  return d;
}

/* ---------- découpage du texte en pages ---------- */
let meas = null;
function measurer(project, style = {}) {
  if (!meas) {
    const host = document.createElement('div');
    host.className = 'page'; host.style.cssText = 'position:absolute;left:-10000px;top:0;visibility:hidden;height:auto;overflow:visible';
    meas = document.createElement('div'); meas.className = 'el text';
    meas.style.cssText = `position:relative;width:${FRAME.w}px;height:auto`;
    host.appendChild(meas); document.body.appendChild(host);
  }
  const host = meas.parentElement;
  for (const [k, v] of Object.entries(pageVars({ role: 'text' }, project))) host.style.setProperty(k, v);
  meas.style.fontSize = (style.fontSize || theme(project.theme).bodySize) + 'px';
  meas.style.lineHeight = style.lineHeight || '';
  meas.style.fontFamily = style.fontFamily ? `'${style.fontFamily}'` : '';
  return meas;
}
export const IMG_H = 190;
const blockHtml = b => b.t === 'raw' ? b.x : b.t === 'img' ? `<figure class="fig"><img src="${b.src}" alt="" style="height:${IMG_H}px"></figure>` : b.t === 'p' ? `<p${b.cont ? ' class="cont"' : ''}>${esc(b.x)}</p>` : `<${b.t}>${esc(b.x)}</${b.t}>`;

export function paginate(blocks, project, style) {
  const m = measurer(project, style);
  const fits = list => { m.innerHTML = list.map(blockHtml).join(''); return m.offsetHeight <= FRAME.h; };
  const pages = []; let cur = [];
  const flush = () => {
    // pas de titre seul (ni titre + image) en bas de page
    const isH = b => b && /^h/.test(b.t);
    while (cur.length > 1 && (isH(cur[cur.length - 1]) || (cur[cur.length - 1].t === 'img' && isH(cur[cur.length - 2])))) queue.unshift(cur.pop());
    if (cur.length) pages.push(cur.map(blockHtml).join(''));
    cur = [];
  };
  const queue = blocks.slice();
  let guard = 0;
  while (queue.length && guard++ < 5000) {
    const b = queue.shift();
    if (fits([...cur, b])) { cur.push(b); continue; }
    if (b.t !== 'p') {
      if (!cur.length) { cur.push(b); continue; }
      queue.unshift(b); flush(); continue;
    }
    const words = b.x.split(/\s+/);
    let lo = 0, hi = words.length;
    while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (fits([...cur, { ...b, x: words.slice(0, mid).join(' ') }])) lo = mid; else hi = mid - 1; }
    if (lo < 12 && cur.length) { queue.unshift(b); flush(); continue; }
    if (lo === 0) lo = Math.min(words.length, 20);
    cur.push({ ...b, x: words.slice(0, lo).join(' ') });
    if (lo < words.length) queue.unshift({ t: 'p', x: words.slice(lo).join(' '), cont: true });
    flush();
  }
  flush();
  return pages;
}

function textPages(blocks, project) {
  return paginate(blocks, project).map(html => newPage('text', [
    textEl('body', html, FRAME.x, FRAME.y, FRAME.w, FRAME.h + 20, { fontSize: theme(project.theme).bodySize }),
    textEl('pagenum', '', 0, 796, W, 20, roleStyle('pagenum', theme(project.theme)))
  ], { color: theme(project.theme).bg }));
}

/* ---------- illustrer un livre déjà créé ---------- */
// Retrouve les paragraphes, titres et images d'une suite de pages de texte
function parseBlocks(pages) {
  const blocks = [];
  for (const p of pages) {
    const d = document.createElement('div'); d.innerHTML = p.els.find(e => e.role === 'body')?.html || '';
    for (const n of [...d.childNodes]) {
      if (n.nodeType === 3) { if (n.textContent.trim()) blocks.push({ t: 'p', x: n.textContent.trim() }); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName.toLowerCase(), last = blocks[blocks.length - 1];
      const plain = !n.children.length && !n.getAttribute('style');
      if (tag === 'p' && n.classList.contains('cont') && plain && last?.t === 'p') last.x += ' ' + n.textContent.trim();
      else if (/^(p|h[1-4])$/.test(tag) && plain) { if (n.textContent.trim()) blocks.push({ t: tag, x: n.textContent.trim() }); }
      else blocks.push({ t: 'raw', x: n.outerHTML, fig: tag === 'figure' || !!n.querySelector('img') });
    }
  }
  return blocks;
}
const isSimple = p => p.els.every(e => e.role === 'body' || e.role === 'pagenum') && p.els.filter(e => e.role === 'body').length === 1;
// Suites de pages de texte qu'on peut remettre en page ; un grand titre (h2) commence une nouvelle suite
export function textGroups(project) {
  const out = []; let cur = null;
  project.pages.forEach(p => {
    if (p.role !== 'text' || !isSimple(p)) { cur = null; return; }
    if (!cur || /^\s*<h2/i.test(p.els.find(e => e.role === 'body').html)) out.push(cur = { pages: [] });
    cur.pages.push(p);
  });
  out.forEach(g => g.blocks = parseBlocks(g.pages));
  return out;
}
// Réduit un peu la taille d'un texte s'il dépasse de sa zone (titres allemands, par exemple)
export function fitText(el, page, project) {
  const host = document.createElement('div'); host.className = 'page'; host.style.cssText = 'position:absolute;left:-10000px;top:0;visibility:hidden';
  for (const [k, v] of Object.entries(pageVars(page, project))) host.style.setProperty(k, v);
  const d = document.createElement('div'); d.className = 'el text'; d.innerHTML = el.html; host.appendChild(d); document.body.appendChild(host);
  styleEl(d, el);
  const start = el.style.fontSize || parseFloat(getComputedStyle(d).fontSize);
  for (let f = start; (d.scrollHeight > el.h + 2 || d.scrollWidth > el.w + 2) && f > start * 0.6; ) { f -= 1; el.style.fontSize = f; d.style.fontSize = f + 'px'; }
  host.remove();
}
// Découpe les pages de texte de chaque chapitre en blocs, avec les endroits où mettre une image
export function chapterSpots(project) {
  const out = []; let cur = null;
  project.pages.forEach(p => {
    if (p.role === 'chapter') { out.push(cur = { page: p, title: strip(p.els.find(e => e.role === 'chaptitle')?.html), pages: [] }); return; }
    // la conclusion commence par un grand titre : elle ne fait pas partie du chapitre
    const body = p.els.find(e => e.role === 'body');
    if (!cur || p.role !== 'text' || !body || /^\s*<h2/i.test(body.html)) { cur = null; return; }
    cur.pages.push(p);
  });
  for (const c of out) {
    c.simple = c.pages.length > 0 && c.pages.every(isSimple);
    c.blocks = parseBlocks(c.pages);
    // un endroit par partie : juste après son premier paragraphe
    c.figs = c.blocks.filter(b => b.fig).length;
    c.spots = [];
    let head = c.title, open = true, spot = null;
    c.blocks.forEach((b, i) => {
      if (/^h/.test(b.t)) { head = b.x; open = true; spot = null; }
      else if (b.fig && spot) { c.spots.splice(c.spots.indexOf(spot), 1); spot = null; }
      else if (open && !b.fig) { c.spots.push(spot = { at: i, head }); open = false; }
    });
  }
  return out;
}
// images : [{ at, src }] ; refait les pages du chapitre
export function reflowChapter(project, c, images) {
  const blocks = c.blocks.flatMap((b, i) => { const im = images.find(x => x.at === i); return im ? [b, { t: 'img', src: im.src }] : [b]; });
  const first = c.pages[0], body = first.els.find(e => e.role === 'body');
  const pages = paginate(blocks, project, body.style).map(html => ({ ...first, id: uid(), bg: { ...first.bg }, els: first.els.map(e => ({ ...e, id: uid(), style: { ...e.style }, ...(e === body ? { html, x: FRAME.x, y: FRAME.y, w: FRAME.w, h: FRAME.h + 20 } : {}) })) }));
  project.pages.splice(project.pages.indexOf(first), c.pages.length, ...pages);
}

/* ---------- construction complète de l'eBook ---------- */
export function coverPage(project, title, subtitle, author, image) {
  const t = theme(project.theme);
  return newPage('cover', [
    textEl('title', esc(title), 50, 230, 495, 230, { ...roleStyle('title', t), shadow: true }),
    textEl('subtitle', esc(subtitle), 70, 480, 455, 110, { ...roleStyle('subtitle', t), shadow: true }),
    textEl('author', esc(author || ''), 70, 760, 455, 30, { ...roleStyle('author', t), shadow: true }),
  ], { color: '#222', image: image || '', overlay: t.overlay });
}

export function chapterPage(project, num, title, summary, image) {
  const t = theme(project.theme);
  const els = [];
  if (image) els.push(imgEl(image, 0, 0, W, 440));
  els.push(textEl('chapnum', esc(num), 60, image ? 480 : 260, 475, 26, roleStyle('chapnum', t)));
  els.push(textEl('chaptitle', esc(title), 60, image ? 516 : 300, 475, 160, roleStyle('chaptitle', t)));
  if (summary) els.push(textEl('chapsum', esc(summary), 60, image ? 650 : 440, 475, 120, roleStyle('chapsum', t)));
  return newPage('chapter', els, { color: t.chapterBg });
}

export function buildBook(project, c, photos) {
  const lab = L(project), t = theme(project.theme);
  const pages = [];
  pages.push(coverPage(project, c.title, c.subtitle, project.author ? lab.by + ' ' + project.author : '', photos.cover));
  pages.push(newPage('toc', [textEl('toc', '', FRAME.x, FRAME.y, FRAME.w, FRAME.h, { fontSize: t.bodySize })], { color: t.bg }));
  const intro = [{ t: 'h2', x: c.intro_title || lab.intro }, ...(c.intro || []).map(x => ({ t: 'p', x }))];
  pages.push(...textPages(intro, project));
  c.chapters.forEach((ch, i) => {
    pages.push(chapterPage(project, `${lab.chapter} ${i + 1}`, ch.title, ch.summary, photos.chapters[i]));
    const blocks = [];
    (ch.sections || []).forEach(s => {
      if (s.heading) blocks.push({ t: 'h3', x: s.heading });
      (s.paragraphs || []).forEach((x, k) => { blocks.push({ t: 'p', x }); if (k === 0 && s.image) blocks.push({ t: 'img', src: s.image }); });
    });
    pages.push(...textPages(blocks, project));
  });
  const concl = [{ t: 'h2', x: c.conclusion_title || lab.conclusion }, ...(c.conclusion || []).map(x => ({ t: 'p', x }))];
  pages.push(...textPages(concl, project));
  if (project.credits?.length) pages.push(...creditPages(project));
  project.pages = pages;
  return project;
}

export function creditPages(project) {
  const lab = L(project);
  const blocks = [{ t: 'h2', x: lab.credits }, ...project.credits.map(c => ({ t: 'p', x: `« ${c.title} » — ${c.creator} — ${c.license} — ${c.url}` }))];
  return textPages(blocks, project).map(p => { p.role = 'credits'; return p; });
}

export function refreshCredits(project) {
  project.pages = project.pages.filter(p => p.role !== 'credits');
  const used = new Set();
  project.pages.forEach(p => { if (p.bg?.image) used.add(p.bg.image); p.els.forEach(e => { if (e.type === 'image') used.add(e.src); if (e.type === 'text') for (const m of (e.html || '').matchAll(/<img[^>]+src="([^"]+)"/g)) used.add(m[1]); }); });
  project.credits = (project.credits || []).filter(c => used.has(c.src));
  if (project.credits.length) project.pages.push(...creditPages(project));
}

export function blankProject(id, title, themeId, lang, author) {
  const p = { id, title, subtitle: '', author: author || '', lang: lang || 'fr', theme: themeId || 'classique', createdAt: Date.now(), credits: [], pages: [] };
  const lab = L(p);
  p.pages = [coverPage(p, title, 'Ton sous-titre ici', author ? lab.by + ' ' + author : '', ''),
    newPage('text', [textEl('body', `<h2>${esc(lab.intro)}</h2><p>Double-clique ici pour écrire ton texte.</p>`, FRAME.x, FRAME.y, FRAME.w, FRAME.h + 20, { fontSize: theme(p.theme).bodySize }), textEl('pagenum', '', 0, 796, W, 20, roleStyle('pagenum', theme(p.theme)))], { color: theme(p.theme).bg })];
  p.pages[0].bg.color = theme(p.theme).accent;
  return p;
}

export function blankTextPage(project) {
  const t = theme(project.theme);
  return newPage('text', [textEl('body', '<p>Double-clique pour écrire…</p>', FRAME.x, FRAME.y, FRAME.w, FRAME.h + 20, { fontSize: t.bodySize }), textEl('pagenum', '', 0, 796, W, 20, roleStyle('pagenum', t))], { color: t.bg });
}
