import { saveProject, uid, getSettings } from './store.js';
import { THEMES, FONTS, COLORS, theme, searchPhotos, aiImageUrl, fileToDataURL, urlToDataURL, findPhoto, mapLimit, spread } from './themes.js';
import { renderPage, styleEl, applyTheme, textEl, imgEl, shapeEl, newPage, chapterPage, blankTextPage, refreshCredits, chapterSpots, reflowChapter, IMG_H, W, H, FRAME, L, esc } from './layout.js';
import { rewrite, writeFree, proofPage, imageQueries } from './ai.js';
import { exportPDF, exportEPUB, exportPNG, exportAllPNG, exportMockup, exportJSON } from './export.js';
import { toast, busy } from './ui.js';

const ROLE_NAMES = { cover: 'Couverture', toc: 'Sommaire', chapter: 'Chapitre', text: 'Texte', credits: 'Crédits', blank: 'Page libre' };
const LOCKED = ['pagenum', 'toc'];

export function openEditor(root, project, { onBack, onSaveTemplate }) {
  const st = { sel: null, pageId: project.pages[0]?.id, zoom: Math.min(1, (window.innerWidth - 480) / 700) || 0.8, undo: [], redo: [], tab: 'themes', editing: null, photoMode: 'add', lastQuery: '' };
  st.zoom = Math.max(0.45, Math.round(st.zoom * 20) / 20);

  root.innerHTML = `
  <div class="ed">
    <div class="edtop">
      <button class="btn ghost small" id="back">← Retour</button>
      <div class="ttl"><input id="title" value="${esc(project.title)}" aria-label="Titre du projet"></div>
      <span class="saved" id="saved">Enregistré ✓</span>
      <button class="btn ghost small" id="undo" title="Annuler (Ctrl+Z)">↶</button>
      <button class="btn ghost small" id="redo" title="Rétablir (Ctrl+Y)">↷</button>
      <button class="btn ghost small" id="flip">📖 Aperçu livre</button>
      <button class="btn ghost small" id="tpl">⭐ Enregistrer comme modèle</button>
      <div style="position:relative">
        <button class="btn coral" id="exp">⬇ Exporter</button>
        <div class="menu hidden" id="expmenu">
          <button data-x="pdf">📄 PDF <small>Pour vendre ou imprimer</small></button>
          <button data-x="epub">📚 EPUB <small>Kindle, Kobo, Apple Livres</small></button>
          <button data-x="png">🖼 PNG de cette page</button>
          <button data-x="pngall">🗂 PNG de toutes les pages (.zip)</button>
          <button data-x="mock">📘 Maquette 3D du livre</button>
          <button data-x="json">💾 Sauvegarde du projet (.json)</button>
        </div>
      </div>
    </div>
    <div class="edbody">
      <div class="tools">
        ${[['themes', '🎨', 'Thèmes'], ['text', '✏️', 'Texte'], ['photos', '📷', 'Photos'], ['shapes', '⬛', 'Formes'], ['upload', '⬆️', 'Importer'], ['bg', '🖌', 'Fond'], ['pages', '📑', 'Pages']].map(([k, i, n]) => `<button data-tab="${k}"><span>${i}</span>${n}</button>`).join('')}
      </div>
      <div class="panel" id="panel"></div>
      <div class="stage" id="stage">
        <div class="ctx" id="ctx"></div>
        <div class="pages" id="pages"></div>
      </div>
    </div>
    <div class="zoom"><button class="btn small ghost" id="zout">−</button><span id="zv"></span><button class="btn small ghost" id="zin">+</button></div>
  </div>`;
  const $ = s => root.querySelector(s);
  const pagesEl = $('#pages'), ctx = $('#ctx'), panel = $('#panel');

  /* ---------- données ---------- */
  const page = id => project.pages.find(p => p.id === id);
  const curPage = () => page(st.pageId) || project.pages[0];
  const selEl = () => { if (!st.sel) return null; const p = page(st.sel.pageId); return p && p.els.find(e => e.id === st.sel.elId); };
  let saveT = null;
  function save() {
    $('#saved').textContent = 'Enregistrement…';
    clearTimeout(saveT);
    saveT = setTimeout(async () => { try { await saveProject(project); $('#saved').textContent = 'Enregistré ✓'; } catch (e) { $('#saved').textContent = '⚠ Non enregistré'; toast(e.message, true); } }, 500);
  }
  const snap = () => JSON.stringify(project.pages);
  function pushUndo(s) { st.undo.push(s); if (st.undo.length > 60) st.undo.shift(); st.redo = []; }
  function change(fn, full = true) { pushUndo(snap()); fn(); save(); full ? renderAll() : renderPageById(st.sel?.pageId || st.pageId); renderCtx(); }
  function undo() { if (!st.undo.length) return; st.redo.push(snap()); project.pages = JSON.parse(st.undo.pop()); st.sel = null; save(); renderAll(); renderCtx(); }
  function redo() { if (!st.redo.length) return; st.undo.push(snap()); project.pages = JSON.parse(st.redo.pop()); st.sel = null; save(); renderAll(); renderCtx(); }

  /* ---------- rendu ---------- */
  function wrapPage(p, i) {
    const w = document.createElement('div'); w.className = 'pwrap'; w.dataset.pid = p.id;
    w.innerHTML = `<div class="pbar"><span><b>Page ${i + 1}</b> · ${ROLE_NAMES[p.role] || 'Page'}</span><span>
      <button data-a="up" title="Monter">↑</button><button data-a="down" title="Descendre">↓</button>
      <button data-a="dup" title="Dupliquer">⧉</button><button data-a="add" title="Ajouter une page après">＋</button><button data-a="del" title="Supprimer">🗑</button></span></div>`;
    const sc = document.createElement('div');
    sc.style.width = W * st.zoom + 'px'; sc.style.height = H * st.zoom + 'px';
    const pg = renderPage(p, project, i);
    pg.classList.add('pscale'); pg.style.transform = `scale(${st.zoom})`;
    if (p.id === st.pageId) pg.style.outline = '3px solid #14b8a6';
    pg.querySelectorAll('.el').forEach(e => {
      if (st.sel && st.sel.elId === e.dataset.id) { e.classList.add('sel'); const h = document.createElement('div'); h.className = 'hdl'; e.appendChild(h); }
    });
    sc.appendChild(pg); w.appendChild(sc);
    w.querySelector('.pbar').addEventListener('click', ev => { const a = ev.target.dataset.a; if (a) pageAction(a, p.id); });
    return w;
  }
  function renderAll() {
    const y = $('#stage').scrollTop;
    pagesEl.innerHTML = '';
    project.pages.forEach((p, i) => pagesEl.appendChild(wrapPage(p, i)));
    $('#stage').scrollTop = y;
    $('#zv').textContent = Math.round(st.zoom * 100) + '%';
  }
  function renderPageById(pid) {
    const i = project.pages.findIndex(p => p.id === pid);
    const old = pagesEl.querySelector(`.pwrap[data-pid="${pid}"]`);
    if (i < 0 || !old) return renderAll();
    old.replaceWith(wrapPage(project.pages[i], i));
  }

  /* ---------- actions de page ---------- */
  function pageAction(a, pid) {
    const i = project.pages.findIndex(p => p.id === pid);
    change(() => {
      if (a === 'up' && i > 0) [project.pages[i - 1], project.pages[i]] = [project.pages[i], project.pages[i - 1]];
      if (a === 'down' && i < project.pages.length - 1) [project.pages[i + 1], project.pages[i]] = [project.pages[i], project.pages[i + 1]];
      if (a === 'dup') { const c = JSON.parse(JSON.stringify(project.pages[i])); c.id = uid(); c.els.forEach(e => e.id = uid()); project.pages.splice(i + 1, 0, c); }
      if (a === 'add') { const n = blankTextPage(project); project.pages.splice(i + 1, 0, n); st.pageId = n.id; }
      if (a === 'del') { if (project.pages.length <= 1) return toast('Il faut garder au moins une page.', true); project.pages.splice(i, 1); st.sel = null; if (st.pageId === pid) st.pageId = project.pages[Math.max(0, i - 1)].id; }
    });
  }
  function addPage(kind) {
    const i = project.pages.findIndex(p => p.id === st.pageId);
    const t = theme(project.theme);
    let n;
    if (kind === 'text') n = blankTextPage(project);
    if (kind === 'chapter') { const k = project.pages.filter(p => p.role === 'chapter').length + 1; n = chapterPage(project, `${L(project).chapter} ${k}`, 'Titre du chapitre', '', ''); }
    if (kind === 'blank') n = newPage('blank', [], { color: t.bg });
    if (kind === 'toc') n = newPage('toc', [textEl('toc', '', FRAME.x, FRAME.y, FRAME.w, FRAME.h, { fontSize: t.bodySize })], { color: t.bg });
    change(() => { project.pages.splice(i + 1, 0, n); st.pageId = n.id; });
    setTimeout(() => pagesEl.querySelector(`.pwrap[data-pid="${n.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
  }

  /* ---------- souris : sélection, déplacement, taille ---------- */
  pagesEl.addEventListener('pointerdown', ev => {
    const pg = ev.target.closest('.page'); if (!pg) return;
    const pid = pg.dataset.id;
    if (ev.target.closest('[contenteditable=true]')) return;
    if (st.editing) finishEdit();
    const elDiv = ev.target.closest('.el');
    if (st.pageId !== pid) { st.pageId = pid; }
    if (!elDiv) { if (st.sel || true) { st.sel = null; renderAll(); renderCtx(); } return; }
    const p = page(pid), el = p.els.find(e => e.id === elDiv.dataset.id);
    if (!el) return;
    const wasSel = st.sel && st.sel.elId === el.id;
    st.sel = { pageId: pid, elId: el.id };
    if (!wasSel) { renderAll(); renderCtx(); }
    const target = pagesEl.querySelector(`.el[data-id="${el.id}"]`);
    const resize = ev.target.classList.contains('hdl');
    const sx = ev.clientX, sy = ev.clientY, o = { x: el.x, y: el.y, w: el.w, h: el.h };
    const before = snap(); let moved = false;
    const mv = e => {
      const dx = (e.clientX - sx) / st.zoom, dy = (e.clientY - sy) / st.zoom;
      if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
      if (!moved) return;
      if (resize) { el.w = Math.max(20, Math.round(o.w + dx)); el.h = Math.max(14, Math.round(o.h + dy)); }
      else { el.x = Math.round(o.x + dx); el.y = Math.round(o.y + dy); }
      styleEl(target, el);
    };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); if (moved) { pushUndo(before); save(); } };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
    ev.preventDefault();
  });
  pagesEl.addEventListener('dblclick', ev => {
    const elDiv = ev.target.closest('.el.text'); if (!elDiv) return;
    const pid = elDiv.closest('.page').dataset.id, el = page(pid).els.find(e => e.id === elDiv.dataset.id);
    if (!el || LOCKED.includes(el.role)) return toast(el?.role === 'toc' ? 'Le sommaire se remplit tout seul avec tes chapitres.' : 'Le numéro de page est automatique.');
    startEdit(elDiv, pid, el);
  });
  function startEdit(div, pid, el) {
    st.editing = { div, pid, el, before: snap() };
    div.querySelector('.hdl')?.remove();
    div.contentEditable = 'true'; div.focus();
    const r = document.createRange(); r.selectNodeContents(div); r.collapse(false);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    div.addEventListener('blur', finishEdit, { once: true });
    renderCtx();
  }
  function finishEdit() {
    const ed = st.editing; if (!ed) return; st.editing = null;
    ed.div.contentEditable = 'false';
    const html = ed.div.innerHTML.replace(/<div class="hdl"><\/div>/g, '');
    if (html !== ed.el.html) { pushUndo(ed.before); ed.el.html = html; save(); }
    renderPageById(ed.pid); renderCtx();
  }

  /* ---------- barre d'outils contextuelle ---------- */
  function renderCtx() {
    const el = selEl();
    if (!el) {
      const p = curPage();
      ctx.innerHTML = `<b>Page ${project.pages.indexOf(p) + 1}</b><span class="sep"></span> Fond <input type="color" id="pbg" value="${toHex(p.bg?.color || '#ffffff')}">
        ${p.bg?.image ? `<button class="btn small ghost" id="pbgrm">Retirer l'image de fond</button> Voile <input type="range" id="pov" min="0" max="0.85" step="0.05" value="${ovAlpha(p.bg.overlay)}">` : ''}
        <span class="sep"></span><button class="btn small ghost" id="addtxt">+ Texte</button><button class="btn small ghost" id="addpg">+ Page</button>
        <span class="muted" style="margin-left:auto">Astuce : clique un élément pour le modifier, double-clique un texte pour écrire.</span>`;
      let s0 = null;
      ctx.querySelector('#pbg').oninput = e => { if (!s0) s0 = snap(); p.bg.color = e.target.value; renderPageById(p.id); save(); };
      ctx.querySelector('#pbg').onchange = () => { if (s0) pushUndo(s0); s0 = null; };
      const rm = ctx.querySelector('#pbgrm'); if (rm) rm.onclick = () => change(() => { delete p.bg.image; delete p.bg.overlay; });
      const ov = ctx.querySelector('#pov'); if (ov) ov.oninput = e => { p.bg.overlay = `rgba(0,0,0,${e.target.value})`; renderPageById(p.id); save(); };
      ctx.querySelector('#addtxt').onclick = () => addText('p');
      ctx.querySelector('#addpg').onclick = () => addPage('text');
      return;
    }
    const s = el.style || (el.style = {});
    const common = `<span class="sep"></span>
      <button class="t" data-c="front" title="Premier plan">⤒</button><button class="t" data-c="back" title="Arrière-plan">⤓</button>
      <button class="t" data-c="dup" title="Dupliquer (Ctrl+D)">⧉</button><button class="t" data-c="del" title="Supprimer (Suppr)">🗑</button>
      <span class="sep"></span>Opacité <input type="range" data-c="opacity" min="0.1" max="1" step="0.05" value="${s.opacity ?? 1}" style="width:80px">`;
    if (el.type === 'text') {
      ctx.innerHTML = `
        <select class="in" data-c="font"><option value="">Police du thème</option>${FONTS.map(f => `<option ${s.fontFamily === f ? 'selected' : ''}>${f}</option>`).join('')}</select>
        <input class="in" type="number" data-c="size" min="6" max="160" value="${s.fontSize || theme(project.theme).bodySize}" style="width:64px" title="Taille">
        <input type="color" data-c="color" value="${toHex(s.color || theme(project.theme).text)}" title="Couleur">
        <button class="t ${s.bold ? 'on' : ''}" data-c="bold"><b>B</b></button><button class="t ${s.italic ? 'on' : ''}" data-c="italic"><i>I</i></button><button class="t ${s.underline ? 'on' : ''}" data-c="underline"><u>U</u></button>
        <button class="t ${s.upper ? 'on' : ''}" data-c="upper" title="Majuscules">Aa</button>
        <span class="sep"></span>
        ${['left', 'center', 'right', 'justify'].map(a => `<button class="t ${s.align === a ? 'on' : ''}" data-c="align" data-v="${a}" title="${a}">${{ left: '⯇', center: '≡', right: '⯈', justify: '☰' }[a]}</button>`).join('')}
        <select class="in" data-c="lh" title="Interligne">${[1, 1.1, 1.15, 1.25, 1.35, 1.5, 1.6, 1.8, 2].map(v => `<option ${Number(s.lineHeight || 1.6) === v ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <button class="t ${s.bg ? 'on' : ''}" data-c="hl" title="Encadré coloré">▣</button>
        <button class="t ${s.shadow ? 'on' : ''}" data-c="shadow" title="Ombre du texte">S</button>
        <span class="sep"></span>
        <select class="in" data-c="ai" ${LOCKED.includes(el.role) ? 'disabled' : ''}><option value="">✨ IA : réécrire…</option><option value="better">Améliorer</option><option value="shorter">Raccourcir</option><option value="longer">Développer</option><option value="simple">Simplifier</option><option value="pro">Ton pro et vendeur</option><option value="fix">Corriger les fautes</option><option value="en">Traduire en anglais</option><option value="de">Traduire en allemand</option><option value="fr">Traduire en français</option><option value="es">Traduire en espagnol</option></select>
        ${common}`;
    } else if (el.type === 'image') {
      ctx.innerHTML = `<b>Image</b><span class="sep"></span>
        <button class="btn small ghost" data-c="replace">Remplacer</button>
        <button class="btn small ghost" data-c="tobg">Mettre en fond de page</button>
        Arrondi <input type="range" data-c="radius" min="0" max="300" value="${s.radius || 0}" style="width:80px">
        <button class="btn small ghost" data-c="full">Pleine page</button>${common}`;
    } else {
      ctx.innerHTML = `<b>Forme</b><span class="sep"></span>Couleur <input type="color" data-c="sbg" value="${toHex(s.bg || '#cccccc')}">
        Arrondi <input type="range" data-c="radius" min="0" max="300" value="${s.radius || 0}" style="width:80px">${common}`;
    }
  }
  const live = fn => { const el = selEl(); if (!el) return; fn(el, el.style); const d = pagesEl.querySelector(`.el[data-id="${el.id}"]`); if (d) styleEl(d, el); save(); };
  ctx.addEventListener('pointerdown', e => { if (st.editing && e.target.closest('button')) e.preventDefault(); });
  ctx.addEventListener('input', e => {
    const c = e.target.dataset.c; if (!c) return;
    if (!ctx._snap) { ctx._snap = snap(); }
    const v = e.target.value;
    if (c === 'size') live((el, s) => s.fontSize = Number(v) || 12);
    if (c === 'color') live((el, s) => s.color = v);
    if (c === 'opacity') live((el, s) => s.opacity = Number(v));
    if (c === 'radius') live((el, s) => s.radius = Number(v));
    if (c === 'sbg') live((el, s) => s.bg = v);
  });
  ctx.addEventListener('change', async e => {
    const c = e.target.dataset.c; if (!c) return;
    if (ctx._snap) { pushUndo(ctx._snap); ctx._snap = null; }
    const el = selEl(); if (!el) return;
    if (c === 'font') change(() => { if (e.target.value) el.style.fontFamily = e.target.value; else delete el.style.fontFamily; }, false);
    if (c === 'lh') change(() => el.style.lineHeight = Number(e.target.value), false);
    if (c === 'ai') {
      const mode = e.target.value; e.target.value = ''; if (!mode) return;
      const done = busy('L\'IA réécrit le texte…');
      try {
        let html = await rewrite(el.html, mode, project.lang);
        html = html.replace(/^```(?:html)?\s*/i, '').replace(/```\s*$/, '').trim();
        change(() => el.html = html, false);
        toast('Texte réécrit ✓ (Ctrl+Z pour annuler)');
      } catch (err) { toast(err.message, true); } finally { done(); }
    }
  });
  ctx.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const c = b.dataset.c; if (!c) return;
    const el = selEl(); if (!el) return;
    const p = page(st.sel.pageId);
    if (st.editing && ['bold', 'italic', 'underline'].includes(c) && !getSelection().isCollapsed) { document.execCommand(c); return; }
    const tog = k => change(() => el.style[k] = !el.style[k], false);
    if (c === 'bold' || c === 'italic' || c === 'underline' || c === 'upper' || c === 'shadow') tog(c);
    if (c === 'align') change(() => el.style.align = b.dataset.v, false);
    if (c === 'hl') change(() => { if (el.style.bg) { delete el.style.bg; delete el.style.radius; } else { el.style.bg = hexA(theme(project.theme).accent, 0.12); el.style.radius = 10; } }, false);
    if (c === 'front') change(() => el.z = Math.max(1, ...p.els.map(x => x.z || 1)) + 1, false);
    if (c === 'back') change(() => { p.els.forEach(x => x.z = (x.z || 1) + 1); el.z = 1; }, false);
    if (c === 'dup') duplicate();
    if (c === 'del') removeSel();
    if (c === 'replace') { st.photoMode = 'replace'; openTab('photos'); }
    if (c === 'tobg') change(() => { p.bg.image = el.src; p.bg.overlay = p.bg.overlay || 'rgba(0,0,0,0.2)'; p.els = p.els.filter(x => x.id !== el.id); st.sel = null; });
    if (c === 'full') change(() => { Object.assign(el, { x: 0, y: 0, w: W, h: H, z: 0 }); }, false);
  });
  function duplicate() { const el = selEl(); if (!el) return; const p = page(st.sel.pageId); change(() => { const c = JSON.parse(JSON.stringify(el)); c.id = uid(); c.x += 16; c.y += 16; if (c.role === 'pagenum' || c.role === 'toc') c.role = 'free'; p.els.push(c); st.sel = { pageId: p.id, elId: c.id }; }); }
  function removeSel() { const el = selEl(); if (!el) return; const p = page(st.sel.pageId); change(() => { p.els = p.els.filter(x => x.id !== el.id); st.sel = null; }); }

  /* ---------- ajout d'éléments ---------- */
  function addEl(el) { const p = curPage(); change(() => { el.z = Math.max(1, ...p.els.map(x => x.z || 1)) + 1; p.els.push(el); st.sel = { pageId: p.id, elId: el.id }; }); scrollToPage(p.id); }
  function addText(kind, html) {
    const t = theme(project.theme);
    const presets = {
      h: ['free', '<h2>Ton titre</h2>', { fontSize: t.bodySize }],
      big: ['free', 'Grand titre', { fontFamily: t.title, fontSize: 42, bold: true, align: 'center', lineHeight: 1.1 }],
      p: ['free', '<p>Double-clique pour écrire ton texte.</p>', { fontSize: t.bodySize }],
      quote: ['free', '<p><i>« Une citation qui marque les esprits. »</i></p>', { fontSize: t.bodySize + 3, bg: hexA(t.accent, 0.12), radius: 10, align: 'center' }],
      list: ['free', '<ul><li>Premier point</li><li>Deuxième point</li><li>Troisième point</li></ul>', { fontSize: t.bodySize }],
      cta: ['free', '<p><b>👉 Passe à l\'action :</b> réserve ton appel gratuit dès aujourd\'hui.</p>', { fontSize: t.bodySize + 2, bg: t.accent, color: '#ffffff', radius: 12, align: 'center' }],
    };
    const [role, h, style] = presets[kind] || presets.p;
    addEl(textEl(role, html || h, 80, 200, 435, kind === 'big' ? 120 : 160, style));
  }
  function scrollToPage(pid) { setTimeout(() => pagesEl.querySelector(`.pwrap[data-pid="${pid}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 30); }

  async function usePhoto(ph) {
    const el = selEl(), p = curPage();
    let src = ph.full;
    if (!src.startsWith('data:')) { const done = busy('Ajout de la photo…'); src = await urlToDataURL(src); done(); }
    const credit = ph.credit ? { ...ph.credit, src } : null;
    if (credit && !(project.credits || []).some(c => c.src === credit.src)) (project.credits = project.credits || []).push(credit);
    if (st.photoMode === 'replace' && el && el.type === 'image') { change(() => el.src = src, false); st.photoMode = 'add'; return; }
    if (st.photoMode === 'bg') { change(() => { p.bg.image = src; if (p.role === 'cover') p.bg.overlay = theme(project.theme).overlay; else p.bg.overlay = p.bg.overlay || 'rgba(0,0,0,0.15)'; }); return; }
    addEl(imgEl(src, 100, 160, 395, 280));
  }

  /* ---------- panneaux de gauche ---------- */
  function openTab(tab) {
    st.tab = tab;
    root.querySelectorAll('.tools button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    const t = theme(project.theme);
    if (tab === 'themes') {
      panel.innerHTML = `<h3>Thème du livre</h3><p class="muted">Change d'un clic les polices et couleurs de tout l'eBook.</p><div class="themes">${THEMES.map(th => `<button class="th ${th.id === project.theme ? 'on' : ''}" data-th="${th.id}"><div class="sw" style="background:${th.chapterBg};color:${th.chapterText || th.text}"><div style="font-family:'${th.title}';font-size:${20 * (th.titleScale || 1)}px;color:${th.accent};line-height:1.1">Titre</div><div style="font-family:'${th.body}';font-size:10px;margin-top:6px">Le texte de ton livre</div></div>${th.name}</button>`).join('')}</div>`;
      panel.querySelectorAll('[data-th]').forEach(b => b.onclick = () => { change(() => applyTheme(project, b.dataset.th)); openTab('themes'); toast('Thème appliqué ✓'); });
    }
    if (tab === 'text') {
      panel.innerHTML = `<h3>Ajouter du texte</h3>
        ${[['big', 'Grand titre'], ['h', 'Titre de section'], ['p', 'Paragraphe'], ['list', 'Liste à puces'], ['quote', 'Citation encadrée'], ['cta', 'Appel à l\'action']].map(([k, n]) => `<button class="tile" data-k="${k}">${n}</button>`).join('')}
        <h3 style="margin-top:20px">✨ Écrire avec l'IA</h3>
        <textarea class="in" id="aiw" placeholder="Ex : écris un encadré avec 5 conseils pour bien dormir"></textarea>
        <button class="btn primary" id="aigo" style="width:100%;margin-top:8px">Écrire et ajouter</button>`;
      panel.querySelectorAll('[data-k]').forEach(b => b.onclick = () => addText(b.dataset.k));
      panel.querySelector('#aigo').onclick = async () => {
        const q = panel.querySelector('#aiw').value.trim(); if (!q) return toast('Écris ta demande.', true);
        const done = busy('L\'IA écrit…');
        try { const html = (await writeFree(q, project.lang)).replace(/^```(?:html)?\s*/i, '').replace(/```\s*$/, ''); addEl(textEl('free', html, FRAME.x, 120, FRAME.w, 520, { fontSize: t.bodySize })); }
        catch (e) { toast(e.message, true); } finally { done(); }
      };
    }
    if (tab === 'photos') {
      const q = st.lastQuery || '';
      panel.innerHTML = `<h3>Photos libres de droits</h3>
        <div class="chips" style="margin-bottom:10px">${[['add', 'Ajouter'], ['bg', 'Fond de page'], ['replace', 'Remplacer']].map(([k, n]) => `<button class="chip ${st.photoMode === k ? 'on' : ''}" data-m="${k}">${n}</button>`).join('')}</div>
        <form id="psf" class="row"><input class="in" id="psq" placeholder="Recherche en anglais : coffee, beach…" value="${esc(q)}"><button class="btn small primary">🔍</button></form>
        <p class="muted" style="font-size:11px">Photos Openverse (usage commercial autorisé). Les crédits sont ajoutés à la fin du livre.</p>
        <div class="imgs" id="pres"></div><button class="btn small ghost hidden" id="pmore" style="width:100%;margin-top:8px">Plus de photos</button>
        <h3 style="margin-top:20px">🤖 Image créée par l'IA</h3>
        <textarea class="in" id="aiimg" placeholder="Décris l'image (en anglais c'est mieux)"></textarea>
        <button class="btn ghost" id="aiimgb" style="width:100%;margin-top:8px">Créer l'image (gratuit, peut être lent)</button>`;
      let pg = 1;
      const run = async (more) => {
        const val = panel.querySelector('#psq').value.trim(); if (!val) return;
        st.lastQuery = val; if (!more) { pg = 1; panel.querySelector('#pres').innerHTML = '<p class="muted">Recherche…</p>'; }
        try {
          const res = await searchPhotos(val, pg);
          if (!more) panel.querySelector('#pres').innerHTML = '';
          if (!res.length && !more) panel.querySelector('#pres').innerHTML = '<p class="muted">Aucun résultat. Essaie un autre mot en anglais.</p>';
          res.forEach(ph => { const d = document.createElement('div'); d.style.backgroundImage = `url("${ph.thumb}")`; d.title = ph.credit.title + ' — ' + ph.credit.creator; d.onclick = () => usePhoto(ph); panel.querySelector('#pres').appendChild(d); });
          panel.querySelector('#pmore').classList.toggle('hidden', res.length < 20);
        } catch (e) { toast(e.message, true); }
      };
      panel.querySelector('#psf').onsubmit = e => { e.preventDefault(); run(false); };
      panel.querySelector('#pmore').onclick = () => { pg++; run(true); };
      panel.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { st.photoMode = b.dataset.m; panel.querySelectorAll('[data-m]').forEach(x => x.classList.toggle('on', x === b)); });
      panel.querySelector('#aiimgb').onclick = () => {
        const d = panel.querySelector('#aiimg').value.trim(); if (!d) return toast('Décris l\'image.', true);
        const url = aiImageUrl(d, 768, 1024), done = busy('Création de l\'image…');
        const im = new Image(); im.crossOrigin = 'anonymous';
        im.onload = () => { done(); usePhoto({ full: url, credit: null }); };
        im.onerror = () => { done(); toast('Le service d\'images IA gratuit est saturé. Réessaie plus tard ou prends une photo.', true); };
        im.src = url;
      };
      if (q) run(false);
    }
    if (tab === 'shapes') {
      panel.innerHTML = `<h3>Formes</h3><div class="imgs">
        <div data-s="rect" style="background:${t.accent}"></div><div data-s="circle" style="background:${t.accent};border-radius:50%"></div>
        <div data-s="line" style="background:linear-gradient(${t.accent},${t.accent}) center/100% 6px no-repeat #fff"></div><div data-s="soft" style="background:${hexA(t.accent, 0.15)};border-radius:16px"></div></div>`;
      panel.querySelectorAll('[data-s]').forEach(b => b.onclick = () => {
        const k = b.dataset.s;
        if (k === 'rect') addEl(shapeEl('rect', 150, 300, 300, 160, t.accent));
        if (k === 'circle') addEl(shapeEl('circle', 220, 300, 160, 160, t.accent));
        if (k === 'line') addEl(shapeEl('rect', 60, 400, 475, 4, t.accent));
        if (k === 'soft') { const s = shapeEl('rect', 50, 250, 495, 260, hexA(t.accent, 0.15)); s.style.radius = 16; addEl(s); }
      });
    }
    if (tab === 'upload') {
      panel.innerHTML = `<h3>Importer tes images</h3><p class="muted">Logo, photo de toi, capture… (JPG ou PNG)</p>
        <input type="file" id="upf" accept="image/*" multiple class="in"><div class="imgs" id="upl" style="margin-top:12px"></div>`;
      panel.querySelector('#upf').onchange = async e => {
        for (const f of e.target.files) {
          try { const url = await fileToDataURL(f); const d = document.createElement('div'); d.style.backgroundImage = `url("${url}")`; d.onclick = () => usePhoto({ full: url }); panel.querySelector('#upl').appendChild(d); usePhoto({ full: url }); }
          catch { toast('Image illisible : ' + f.name, true); }
        }
      };
    }
    if (tab === 'bg') {
      const p = curPage();
      panel.innerHTML = `<h3>Fond de la page ${project.pages.indexOf(p) + 1}</h3>
        <div class="swatches">${[t.bg, t.chapterBg, ...COLORS].map(c => `<button style="background:${c}" data-bg="${c}" title="${c}"></button>`).join('')}</div>
        <label class="f">Couleur personnalisée</label><input type="color" id="bgc" value="${toHex(p.bg?.color || '#ffffff')}">
        <button class="btn ghost" id="bgall" style="width:100%;margin-top:16px">Appliquer ce fond à toutes les pages de texte</button>
        <button class="btn ghost" id="bgimg" style="width:100%;margin-top:8px">Mettre une photo en fond</button>
        ${p.bg?.image ? '<button class="btn danger" id="bgrm" style="width:100%;margin-top:8px">Retirer la photo de fond</button>' : ''}`;
      const setBg = c => change(() => { curPage().bg.color = c; });
      panel.querySelectorAll('[data-bg]').forEach(b => b.onclick = () => setBg(b.dataset.bg));
      panel.querySelector('#bgc').onchange = e => setBg(e.target.value);
      panel.querySelector('#bgall').onclick = () => { const c = curPage().bg.color; change(() => project.pages.forEach(x => { if (x.role === 'text' || x.role === 'credits' || x.role === 'toc') x.bg.color = c; })); toast('Fond appliqué ✓'); };
      panel.querySelector('#bgimg').onclick = () => { st.photoMode = 'bg'; openTab('photos'); };
      const rm = panel.querySelector('#bgrm'); if (rm) rm.onclick = () => { change(() => { delete curPage().bg.image; delete curPage().bg.overlay; }); openTab('bg'); };
    }
    if (tab === 'pages') {
      panel.innerHTML = `<h3>Ajouter une page</h3>
        <button class="tile" data-np="text">📄 Page de texte</button><button class="tile" data-np="chapter">🔖 Page de chapitre</button>
        <button class="tile" data-np="blank">⬜ Page libre</button><button class="tile" data-np="toc">📋 Sommaire automatique</button>
        <button class="btn primary" id="illu" style="width:100%;margin-top:8px">🖼️ Illustrer le livre</button>
        <button class="btn primary" id="proof" style="width:100%;margin-top:8px">✅ Relire et corriger tout le livre</button>
        ${project.review?.fixes ? `<button class="btn ghost" id="rep" style="width:100%;margin-top:8px">📋 Rapport de relecture (${project.review.fixes.length})</button>` : ''}
        <button class="btn ghost" id="cred" style="width:100%;margin:8px 0 18px">Mettre à jour les crédits photos</button>
        <h3>Toutes les pages (${project.pages.length})</h3>
        ${project.pages.map((p, i) => `<button class="tile" data-go="${p.id}">${i + 1}. ${ROLE_NAMES[p.role] || 'Page'} <small class="muted">${esc(firstText(p)).slice(0, 40)}</small></button>`).join('')}`;
      panel.querySelectorAll('[data-np]').forEach(b => b.onclick = () => { addPage(b.dataset.np); openTab('pages'); });
      panel.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { st.pageId = b.dataset.go; renderAll(); scrollToPage(b.dataset.go); });
      panel.querySelector('#proof').onclick = () => proofBook();
      panel.querySelector('#illu').onclick = () => illustrateBook();
      const rb = panel.querySelector('#rep'); if (rb) rb.onclick = () => showReport();
      panel.querySelector('#cred').onclick = () => { change(() => refreshCredits(project)); openTab('pages'); toast('Crédits mis à jour ✓'); };
    }
  }
  root.querySelectorAll('.tools button').forEach(b => b.onclick = () => openTab(b.dataset.tab));

  /* ---------- images dans tout le livre ---------- */
  async function illustrateBook() {
    if (st.editing) finishEdit();
    if (!confirm('Ajouter 2 photos libres de droits dans chaque chapitre, plus celles qui manquent sur la couverture et les ouvertures de chapitre ? Tu pourras annuler avec Ctrl+Z.')) return;
    const before = snap(), done = busy("L'IA choisit les photos…");
    try {
      const caps = chapterSpots(project), cover = project.pages.find(p => p.role === 'cover'), jobs = [];
      let skipped = 0;
      for (const c of caps) {
        if (!c.page.els.some(e => e.type === 'image')) jobs.push({ label: 'Chapitre : ' + c.title, chapter: c });
        if (!c.simple) { if (c.pages.length) skipped++; continue; }
        spread(c.spots.length, 2 - c.figs).forEach(k => jobs.push({ label: `${c.title} — ${c.spots[k].head}`, inText: c, at: c.spots[k].at }));
      }
      if (cover && !cover.bg?.image) jobs.push({ label: 'Couverture : ' + project.title, cover: true });
      const extra = skipped ? ` ${skipped} chapitre(s) que tu as modifié(s) à la main n'ont pas été touchés dans le texte.` : '';
      if (!jobs.length) return toast('Rien à ajouter : le livre a déjà ses images.' + extra);
      const qs = await imageQueries(project.title, jobs.map(j => j.label));
      const used = new Set(), have = new Set((project.credits || []).map(c => c.url).filter(Boolean)), credits = [];
      let n = 0, got = 0;
      await mapLimit(jobs, 3, async (j, i) => {
        const opt = j.inText ? { shape: 'wide', aspect: FRAME.w / IMG_H, max: 1000 } : { shape: j.cover ? 'tall' : 'wide' };
        let r = null;
        for (let k = 0; k < 4; k++) { r = await findPhoto([qs.items[i], qs.cover], { ...opt, used }).catch(() => null); if (!r || !have.has(r.credit.url)) break; r = null; }
        if (r) { j.src = r.src; credits.push(r.credit); got++; }
        done.set(`Photos : ${++n} / ${jobs.length}…`);
      });
      if (!got) throw new Error('Aucune photo trouvée. Vérifie ta connexion Internet, puis réessaie.');
      for (const j of jobs) {
        if (!j.src) continue;
        if (j.cover) cover.bg = { ...cover.bg, image: j.src, overlay: theme(project.theme).overlay };
        if (j.chapter) {
          const p = j.chapter.page, y = { chapnum: 480, chaptitle: 516, chapsum: 650 };
          p.els.forEach(e => { if (y[e.role] && e.y < y[e.role]) e.y = y[e.role]; });
          p.els.unshift(imgEl(j.src, 0, 0, W, 440));
        }
      }
      for (const c of caps) { const im = jobs.filter(j => j.inText === c && j.src); if (im.length) reflowChapter(project, c, im); }
      project.credits = [...(project.credits || []), ...credits]; refreshCredits(project);
      pushUndo(before);
      if (!project.pages.some(p => p.id === st.pageId)) st.pageId = project.pages[0].id;
      save(); renderAll(); renderCtx(); openTab('pages');
      toast(`${got} photo(s) ajoutée(s) sur ${jobs.length} ✓` + extra);
    } catch (e) { project.pages = JSON.parse(before); renderAll(); toast(e.message, true); } finally { done(); }
  }

  /* ---------- relecture complète ---------- */
  const PROOF_ROLES = ['body', 'free', 'title', 'subtitle', 'chaptitle', 'chapsum'];
  async function proofBook() {
    if (st.editing) finishEdit();
    if (!confirm("L'IA va relire toutes les pages et corriger les fautes. Tu pourras annuler avec Ctrl+Z. On y va ?")) return;
    const before = snap(), done = busy('Relecture…'), fixes = [];
    let fails = 0;
    try {
      for (let i = 0; i < project.pages.length; i++) {
        const p = project.pages[i], els = p.els.filter(e => e.type === 'text' && PROOF_ROLES.includes(e.role) && e.html.replace(/<[^>]+>/g, '').trim().length > 3);
        if (!els.length) continue;
        done.set(`Relecture de la page ${i + 1} / ${project.pages.length}…`);
        const r = await proofPage(els.map(e => e.html), project.lang);
        if (r.failed) fails++;
        els.forEach((e, k) => e.html = r.items[k]);
        r.fixes.forEach(f => fixes.push(`Page ${i + 1} : ${f}`));
      }
      pushUndo(before);
      project.review = { on: true, date: Date.now(), fixes };
      save(); renderAll(); renderCtx(); openTab('pages');
      toast(`Relecture terminée : ${fixes.length} corrections` + (fails ? ` (${fails} page(s) non relue(s), réessaie)` : '') + ' ✓');
      if (fixes.length) showReport();
    } catch (e) { project.pages = JSON.parse(before); renderAll(); toast(e.message, true); } finally { done(); }
  }
  function showReport() {
    const f = project.review?.fixes || [];
    const bg = document.createElement('div'); bg.className = 'modalbg';
    bg.innerHTML = `<div class="modal" style="max-width:640px"><header><div><h2>📋 Rapport de relecture</h2><div class="dots">${project.review?.date ? new Date(project.review.date).toLocaleString('fr-FR') : ''}</div></div><button class="btn small ghost" id="rx">✕</button></header>
      ${f.length ? '<ol>' + f.map(x => `<li style="margin:6px 0">${esc(x)}</li>`).join('') + '</ol>' : '<p>Aucune faute trouvée ✓</p>'}</div>`;
    document.body.appendChild(bg);
    bg.querySelector('#rx').onclick = () => bg.remove(); bg.onclick = e => { if (e.target === bg) bg.remove(); };
  }

  /* ---------- barre du haut ---------- */
  $('#back').onclick = async () => { if (st.editing) finishEdit(); clearTimeout(saveT); await saveProject(project); cleanup(); onBack(); };
  $('#title').oninput = e => { project.title = e.target.value; save(); };
  $('#undo').onclick = undo; $('#redo').onclick = redo;
  $('#zin').onclick = () => { st.zoom = Math.min(2, +(st.zoom + 0.1).toFixed(2)); renderAll(); };
  $('#zout').onclick = () => { st.zoom = Math.max(0.3, +(st.zoom - 0.1).toFixed(2)); renderAll(); };
  $('#flip').onclick = () => openFlipbook(project);
  $('#tpl').onclick = async () => { await onSaveTemplate(project); };
  $('#exp').onclick = e => { e.stopPropagation(); $('#expmenu').classList.toggle('hidden'); };
  const closeMenu = () => $('#expmenu')?.classList.add('hidden');
  document.addEventListener('click', closeMenu);
  $('#expmenu').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return; closeMenu();
    if (st.editing) finishEdit();
    const x = b.dataset.x;
    const done = busy('Préparation…');
    const prog = (i, n) => done.set(`Page ${i} / ${n}…`);
    try {
      if (x === 'pdf') await exportPDF(project, prog);
      if (x === 'epub') await exportEPUB(project, prog);
      if (x === 'png') await exportPNG(project, Math.max(0, project.pages.indexOf(curPage())));
      if (x === 'pngall') await exportAllPNG(project, prog);
      if (x === 'mock') await exportMockup(project);
      if (x === 'json') exportJSON(project);
      toast('Fichier téléchargé ✓');
    } catch (err) { console.error(err); toast('Export impossible : ' + err.message, true); } finally { done(); }
  };

  /* ---------- clavier ---------- */
  const onKey = e => {
    if (!root.isConnected) return;
    const typing = st.editing || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
    if (typing) { if (e.key === 'Escape' && st.editing) st.editing.div.blur(); return; }
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    else if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && st.sel) { e.preventDefault(); removeSel(); }
    else if (e.key === 'Escape') { st.sel = null; renderAll(); renderCtx(); }
    else if (st.sel && e.key.startsWith('Arrow')) {
      e.preventDefault(); const d = e.shiftKey ? 10 : 1;
      live(el => { if (e.key === 'ArrowLeft') el.x -= d; if (e.key === 'ArrowRight') el.x += d; if (e.key === 'ArrowUp') el.y -= d; if (e.key === 'ArrowDown') el.y += d; });
    }
  };
  document.addEventListener('keydown', onKey);
  function cleanup() { document.removeEventListener('keydown', onKey); document.removeEventListener('click', closeMenu); }

  renderAll(); renderCtx(); openTab('themes');
  document.fonts.ready.then(() => renderAll());
  return { cleanup };
}

/* ---------- aperçu feuilletable ---------- */
export function openFlipbook(project) {
  const sc = Math.min((window.innerHeight - 130) / H, (window.innerWidth - 80) / (2 * W));
  const pw = W * sc, ph = H * sc;
  const wrap = document.createElement('div'); wrap.className = 'flip';
  wrap.innerHTML = `<div class="spread" style="width:${2 * pw}px;height:${ph}px"></div>
    <div class="ctrl"><button class="btn" id="fp">◀</button><span id="fi"></span><button class="btn" id="fn">▶</button><button class="btn ghost" id="fx" style="color:#fff">Fermer ✕</button></div>`;
  document.body.appendChild(wrap);
  const spread = wrap.querySelector('.spread');
  const face = i => {
    const box = document.createElement('div'); box.className = 'side-page'; box.style.cssText = `width:${pw}px;height:${ph}px`;
    if (i >= 0 && i < project.pages.length) { const p = renderPage(project.pages[i], project, i); p.style.transform = `scale(${sc})`; p.style.transformOrigin = '0 0'; p.style.boxShadow = 'none'; box.appendChild(p); }
    else box.style.background = 'transparent';
    return box;
  };
  let s = 0; const last = Math.ceil(project.pages.length / 2);
  const left = k => 2 * k - 1, right = k => 2 * k;
  function show() {
    spread.innerHTML = '';
    spread.appendChild(face(left(s))); spread.appendChild(face(right(s)));
    wrap.querySelector('#fi').textContent = `${s * 2 || 1} / ${project.pages.length}`;
  }
  let anim = false;
  function go(dir) {
    if (anim) return; const n = s + dir; if (n < 0 || n > last) return;
    anim = true;
    const t = document.createElement('div'); t.className = 'turn';
    t.style.cssText = `width:${pw}px;height:${ph}px;left:${dir > 0 ? pw : 0}px;transform-origin:${dir > 0 ? 'left' : 'right'} center`;
    const f = face(dir > 0 ? right(s) : left(s)), b = face(dir > 0 ? left(n) : right(n));
    f.style.cssText += ';position:absolute;inset:0;backface-visibility:hidden';
    b.style.cssText += ';position:absolute;inset:0;backface-visibility:hidden;transform:rotateY(180deg)';
    t.append(f, b);
    const kids = spread.children;
    if (dir > 0) kids[1].replaceWith(face(right(n))); else kids[0].replaceWith(face(left(n)));
    spread.appendChild(t);
    requestAnimationFrame(() => requestAnimationFrame(() => t.style.transform = `rotateY(${dir > 0 ? -180 : 180}deg)`));
    setTimeout(() => { s = n; show(); anim = false; }, 720);
  }
  wrap.querySelector('#fp').onclick = () => go(-1);
  wrap.querySelector('#fn').onclick = () => go(1);
  const key = e => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); if (e.key === 'Escape') close(); };
  const close = () => { wrap.remove(); document.removeEventListener('keydown', key); };
  wrap.querySelector('#fx').onclick = close;
  document.addEventListener('keydown', key);
  show();
}

/* ---------- utilitaires couleurs ---------- */
function toHex(c) {
  if (!c) return '#ffffff'; if (/^#[0-9a-f]{6}$/i.test(c)) return c;
  if (/^#[0-9a-f]{3}$/i.test(c)) return '#' + c.slice(1).split('').map(x => x + x).join('');
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c); if (m) return '#' + [m[1], m[2], m[3]].map(x => (+x).toString(16).padStart(2, '0')).join('');
  return '#ffffff';
}
function hexA(hex, a) { const h = toHex(hex); return `rgba(${parseInt(h.slice(1, 3), 16)},${parseInt(h.slice(3, 5), 16)},${parseInt(h.slice(5, 7), 16)},${a})`; }
function ovAlpha(o) { const m = /,\s*([\d.]+)\)$/.exec(o || ''); return m ? m[1] : 0; }
function firstText(p) { const e = p.els.find(x => x.type === 'text' && x.html && !LOCKED.includes(x.role)); if (!e) return ''; const d = document.createElement('div'); d.innerHTML = e.html; return d.textContent; }
