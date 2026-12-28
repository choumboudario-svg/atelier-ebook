import { listProjects, getProject, saveProject, deleteProject, uid, getSettings, setSettings, hasAI } from './store.js';
import { THEMES, theme, findPhoto, mapLimit, spread } from './themes.js';
import { renderPage, buildBook, blankProject, esc, L, FRAME, IMG_H } from './layout.js';
import { suggestTitles, makeOutline, writeIntro, writeChapter, writeConclusion, testAI, LANGS, reviewPart, reviewStructure, cleanParas, cleanSections, shingles, overlap, rewriteOriginal } from './ai.js';
import { openEditor } from './editor.js';
import { viewVeille } from './veille.js';
import { exportJSON } from './export.js';
import { toast, busy } from './ui.js';
import { translateProject, openTranslate, FLAGS, LANG_NAMES } from './translate.js';

const app = document.getElementById('app');
let editor = null;

const MASCOT = `<svg class="mascot" viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
<ellipse cx="100" cy="188" rx="52" ry="8" fill="#0f766e" opacity=".15"/>
<rect x="48" y="28" width="104" height="138" rx="14" fill="#ff6b4a"/><rect x="58" y="36" width="90" height="122" rx="8" fill="#fff6ef"/>
<rect x="48" y="28" width="16" height="138" rx="8" fill="#e5532f"/>
<circle cx="88" cy="82" r="11" fill="#fff"/><circle cx="122" cy="82" r="11" fill="#fff"/><circle cx="90" cy="84" r="6" fill="#16212b"/><circle cx="124" cy="84" r="6" fill="#16212b"/>
<circle cx="92" cy="81" r="2" fill="#fff"/><circle cx="126" cy="81" r="2" fill="#fff"/>
<path d="M88 110 q17 16 34 0" stroke="#16212b" stroke-width="5" fill="none" stroke-linecap="round"/>
<circle cx="76" cy="104" r="7" fill="#ffb4a2"/><circle cx="134" cy="104" r="7" fill="#ffb4a2"/>
<g transform="rotate(35 160 60)"><rect x="152" y="18" width="14" height="80" rx="4" fill="#14b8a6"/><polygon points="152,98 166,98 159,114" fill="#fde68a"/><rect x="152" y="18" width="14" height="12" rx="4" fill="#0f766e"/></g>
<path d="M62 150 l-14 22 M138 150 l14 22" stroke="#e5532f" stroke-width="9" stroke-linecap="round"/>
</svg>`;
const LOGO = `<svg viewBox="0 0 64 64"><rect x="10" y="6" width="44" height="52" rx="8" fill="#ff6b4a"/><rect x="16" y="12" width="32" height="40" rx="4" fill="#fff"/><path d="M22 22h20M22 30h20M22 38h12" stroke="#0f766e" stroke-width="4" stroke-linecap="round"/></svg>`;

const fmtDate = t => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

/* ---------- squelette ---------- */
async function shell(active, html) {
  const all = await listProjects();
  const books = all.filter(p => !p.isTemplate);
  const pages = books.reduce((n, p) => n + (p.pages?.length || 0), 0);
  app.innerHTML = `<div class="shell">
    <aside class="side">
      <div class="logo">${LOGO}<span>Atelier <b>eBook</b></span></div>
      <nav class="nav">
        ${[['#/', '🏠', 'Tableau de bord', 'home'], ['#/veille', '🔎', 'Veille concurrentielle', 'veille'], ['#/ebooks', '📚', 'Mes eBooks', 'ebooks'], ['#/modeles', '⭐', 'Mes modèles', 'modeles'], ['#/reglages', '⚙️', 'Réglages IA', 'reglages'], ['#/aide', '🎓', 'Tutoriel', 'aide']]
          .map(([h, i, n, k]) => `<a href="${h}" class="${active === k ? 'on' : ''}"><span>${i}</span>${n}</a>`).join('')}
      </nav>
      <div class="stat">eBooks créés<b>${books.length}</b>Pages créées<b>${pages}</b><small style="opacity:.6">Version ${window.APP_V || ''}</small></div>
    </aside>
    <main class="main">${html}</main></div>`;
  return all;
}

function bookCard(p) {
  const d = document.createElement('div'); d.className = 'book';
  d.innerHTML = `<div class="thumb"></div><div class="name" title="${esc(p.title)}">${esc(p.title)}</div><div class="date">${FLAGS[p.lang || 'fr'] || ''} Modifié le ${fmtDate(p.updatedAt)} · ${p.pages.length} pages</div>
    <div class="acts">${p.isTemplate ? '<button class="btn small primary" data-a="use">Utiliser</button>' : '<button class="btn small primary" data-a="open">Ouvrir</button>'}
    ${p.isTemplate ? '' : '<button class="btn small ghost" data-a="tr">🌍 Traduire</button>'}<button class="btn small ghost" data-a="dup">Dupliquer</button><button class="btn small ghost" data-a="json" title="Sauvegarde">💾</button><button class="btn small danger" data-a="del" title="Supprimer">🗑</button></div>`;
  const th = d.querySelector('.thumb');
  if (p.pages[0]) { const pg = renderPage(p.pages[0], p, 0); const k = 200 / 842; pg.style.transform = `scale(${k})`; pg.style.transformOrigin = '0 0'; const box = document.createElement('div'); box.style.cssText = `width:${595 * k}px;height:200px;overflow:hidden`; box.appendChild(pg); th.appendChild(box); }
  th.onclick = () => p.isTemplate ? fromTemplate(p) : (location.hash = '#/edit/' + p.id);
  d.querySelector('.acts').onclick = async e => {
    const a = e.target.dataset.a; if (!a) return;
    if (a === 'open') location.hash = '#/edit/' + p.id;
    if (a === 'use') fromTemplate(p);
    if (a === 'json') exportJSON(p);
    if (a === 'tr') openTranslate(p, () => route());
    if (a === 'dup') { const c = JSON.parse(JSON.stringify(p)); c.id = uid(); c.title = p.title + ' (copie)'; c.createdAt = Date.now(); await saveProject(c); route(); toast('Copie créée ✓'); }
    if (a === 'del') { if (confirm(`Supprimer « ${p.title} » ? Cette action est définitive.`)) { await deleteProject(p.id); route(); toast('Supprimé'); } }
  };
  return d;
}

async function fromTemplate(t) {
  const c = JSON.parse(JSON.stringify(t)); c.id = uid(); c.isTemplate = false; c.title = t.title.replace(/^Modèle : /, ''); c.createdAt = Date.now();
  await saveProject(c); location.hash = '#/edit/' + c.id;
}

/* ---------- pages ---------- */
async function viewHome() {
  const draft = loadDraft();
  const all = await shell('home', `
    <div class="hero"><h1>Bienvenue sur <b>Atelier eBook</b> ✨</h1><p>Quel best-seller allons-nous créer aujourd'hui ?</p>${MASCOT}
      <button class="btn primary big" id="new">✏️ Créer un eBook</button>
      ${hasAI() ? '' : '<div class="notice" style="max-width:560px;margin:18px auto">Pour écrire avec l\'IA, ajoute d\'abord ta clé gratuite dans <a href="#/reglages">Réglages IA</a>. Tu peux aussi créer un eBook à la main sans clé.</div>'}
    </div>
    ${draft ? `<div class="notice ok" id="drf">📖 <b>${esc(draft.parts.plan?.title || draft.o.subject)}</b> n'est pas terminé (${draftCount(draft)} partie(s) déjà écrites). <span class="row" style="margin-top:10px"><button class="btn small primary" id="dgo">Reprendre</button><button class="btn small ghost" id="ddel">Abandonner</button></span></div>` : ''}
    <div class="sechead"><h2 style="margin:0">eBooks récents</h2><a class="btn small ghost" href="#/ebooks">Voir tous les eBooks</a></div>
    <div class="books" id="books"></div>`);
  const books = all.filter(p => !p.isTemplate).slice(0, 8);
  const box = document.getElementById('books');
  if (!books.length) box.outerHTML = '<div class="empty">Aucun eBook pour l\'instant. Clique sur « Créer un eBook » 🚀</div>';
  books.forEach(p => box.appendChild(bookCard(p)));
  document.getElementById('new').onclick = () => wizard(all.filter(p => p.isTemplate));
  if (draft) {
    document.getElementById('dgo').onclick = resumeDraft;
    document.getElementById('ddel').onclick = () => { if (confirm('Abandonner ce livre non terminé ? Les parties déjà écrites seront effacées.')) { clearDraft(); route(); } };
  }
}

async function viewList(tpl) {
  const all = await shell(tpl ? 'modeles' : 'ebooks', `
    <div class="sechead" style="margin-top:0"><div><h1>${tpl ? 'Mes modèles' : 'Mes eBooks'}</h1><p class="sub">${tpl ? 'Enregistre un eBook comme modèle (bouton ⭐ dans l\'éditeur) pour réutiliser son design.' : 'Tous tes projets, enregistrés dans ce navigateur.'}</p></div>
    <div class="row"><label class="btn ghost">📂 Importer une sauvegarde<input type="file" id="imp" accept=".json" hidden></label>${tpl ? '' : '<button class="btn primary" id="new">✏️ Créer un eBook</button>'}</div></div>
    <input class="in" id="q" placeholder="🔍 Rechercher…" style="max-width:340px;margin-bottom:18px">
    <div class="books" id="books"></div>`);
  const list = all.filter(p => !!p.isTemplate === !!tpl);
  const draw = q => { const box = document.getElementById('books'); box.innerHTML = ''; const l = list.filter(p => p.title.toLowerCase().includes(q.toLowerCase())); if (!l.length) box.innerHTML = '<div class="empty" style="grid-column:1/-1">Rien ici pour l\'instant.</div>'; l.forEach(p => box.appendChild(bookCard(p))); };
  draw('');
  document.getElementById('q').oninput = e => draw(e.target.value);
  const n = document.getElementById('new'); if (n) n.onclick = () => wizard(all.filter(p => p.isTemplate));
  document.getElementById('imp').onchange = async e => {
    try { const p = JSON.parse(await e.target.files[0].text()); if (!p.pages) throw 0; p.id = uid(); await saveProject(p); toast('Projet importé ✓'); route(); }
    catch { toast('Fichier de sauvegarde invalide.', true); }
  };
}

async function viewSettings() {
  const s = getSettings();
  await shell('reglages', `<h1>Réglages IA</h1><p class="sub">Ta clé reste uniquement dans ce navigateur. Elle n'est jamais envoyée ailleurs qu'au service d'IA choisi.</p>
  <div class="card" style="max-width:720px">
    <h2>1. Choisis ton IA</h2>
    <div class="chips"><button class="chip ${s.provider === 'gemini' ? 'on' : ''}" data-p="gemini">Google Gemini (gratuit, conseillé)</button><button class="chip ${s.provider === 'openai' ? 'on' : ''}" data-p="openai">Autre service (OpenRouter, Groq, OpenAI…)</button></div>
    <div id="pg" class="${s.provider === 'gemini' ? '' : 'hidden'}">
      <div class="notice ok">Clé gratuite en 1 minute : va sur <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a>, connecte-toi avec Google, clique « Create API key », copie la clé et colle-la ci-dessous.</div>
      <label class="f">Clé API Gemini</label><div class="row"><input class="in" type="password" id="gk" value="${esc(s.geminiKey)}" placeholder="AIza… ou AQ.…" autocomplete="off"><button class="btn small ghost" id="show">👁</button></div>
      <label class="f">Modèle <small>(laisse tel quel ; il se règle tout seul si besoin)</small></label><input class="in" id="gm" value="${esc(s.geminiModel)}">
    </div>
    <div id="po" class="${s.provider === 'openai' ? '' : 'hidden'}">
      <label class="f">Adresse de l'API <small>(compatible OpenAI)</small></label><input class="in" id="ob" value="${esc(s.oaBase)}">
      <label class="f">Clé API</label><input class="in" type="password" id="ok" value="${esc(s.oaKey)}" autocomplete="off">
      <label class="f">Modèle</label><input class="in" id="om" value="${esc(s.oaModel)}">
    </div>
    <h2 style="margin-top:26px">2. Ton nom d'auteur</h2>
    <input class="in" id="au" value="${esc(s.author)}" placeholder="Ex : Marie Dupont (affiché sur la couverture)">
    <div class="row" style="margin-top:22px"><button class="btn primary" id="sv">Enregistrer</button><button class="btn ghost" id="tst">Tester la clé</button><span id="res" class="muted"></span></div>
  </div>`);
  let prov = s.provider;
  document.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { prov = b.dataset.p; document.querySelectorAll('[data-p]').forEach(x => x.classList.toggle('on', x === b)); document.getElementById('pg').classList.toggle('hidden', prov !== 'gemini'); document.getElementById('po').classList.toggle('hidden', prov !== 'openai'); });
  document.getElementById('show').onclick = () => { const i = document.getElementById('gk'); i.type = i.type === 'password' ? 'text' : 'password'; };
  const collect = () => { const v = id => document.getElementById(id).value.trim(); setSettings({ ...getSettings(), provider: prov, geminiKey: v('gk'), geminiModel: v('gm') || 'gemini-2.5-flash', oaBase: v('ob'), oaKey: v('ok'), oaModel: v('om'), author: v('au') }); };
  document.getElementById('sv').onclick = () => { collect(); toast('Réglages enregistrés ✓'); };
  document.getElementById('tst').onclick = async () => {
    collect(); const r = document.getElementById('res'); r.textContent = 'Test en cours…';
    try { await testAI(); r.textContent = '✅ La clé fonctionne (' + (getSettings().provider === 'gemini' ? getSettings().geminiModel : getSettings().oaModel) + ')'; document.getElementById('gm').value = getSettings().geminiModel; }
    catch (e) { r.textContent = '❌ ' + e.message; }
  };
}

async function viewHelp() {
  await shell('aide', `<h1>Tutoriel</h1><p class="sub">Créer un eBook en 3 minutes.</p>
  <div class="grid" style="max-width:820px">
  ${[['1', 'Ajoute ta clé IA', 'Dans « Réglages IA », colle ta clé Gemini gratuite. Une seule fois.'],
    ['2', 'Décris ton eBook', 'Clique « Créer un eBook » → « Avec l\'IA ». Écris ton sujet, clique la baguette ✨ pour avoir des idées de titres, choisis le nombre de pages, la langue, le ton et le design.'],
    ['3', 'Donne tes consignes', 'Dans « Directives », dis à l\'IA ce que tu veux. Exemple pour la conclusion : « Invite le lecteur à réserver un appel gratuit sur mon site ».'],
    ['4', 'Génère', 'Clique « Générer mon eBook ». L\'IA écrit le plan, chaque chapitre, choisit des photos libres de droits et met tout en page.'],
    ['5', 'Personnalise', 'Dans l\'éditeur : clique un élément pour le déplacer ou changer sa couleur, double-clique un texte pour l\'écrire, utilise « ✨ IA : réécrire » pour améliorer un passage. Change tout le design d\'un clic dans « Thèmes ».'],
    ['6', 'Exporte et vends', '« Exporter » → PDF (pour vendre sur ta boutique), EPUB (Kindle/Kobo), PNG (pour tes réseaux) et la maquette 3D pour ta page de vente.'],
    ['💾', 'Garde une copie', 'Tes eBooks sont enregistrés dans ce navigateur. Fais de temps en temps « 💾 Sauvegarde » pour garder un fichier de secours, et « Importer une sauvegarde » pour le retrouver sur un autre ordinateur.']]
    .map(([n, t, d]) => `<div class="card"><h2>${n}. ${t}</h2><p style="margin:0">${d}</p></div>`).join('')}
  </div>`);
}

/* ---------- assistant de création ---------- */
const PAGE_OPTS = { '10': { label: "Jusqu'à 10 pages", chapters: 3, words: 420 }, '25': { label: 'Entre 20 et 25 pages', chapters: 5, words: 800 }, '40': { label: 'Entre 30 et 40 pages', chapters: 7, words: 1100 }, '50': { label: "Jusqu'à 50 pages", chapters: 9, words: 1250 } };
const TONES = ['Formel', 'Décontracté', 'Pédagogique', 'Amusant', 'Inspirant', 'Sarcastique', 'Lyrique', 'Persuasif'];

function wizard(templates, prefill) {
  const bg = document.createElement('div'); bg.className = 'modalbg';
  bg.innerHTML = '<div class="modal"></div>'; document.body.appendChild(bg);
  const m = bg.querySelector('.modal');
  const close = () => bg.remove();
  const o = { subject: '', pages: '10', lang: 'fr', tone: 'Pédagogique', theme: 'classique', audience: '', author: getSettings().author, introDir: '', chapterDir: '', conclusionDir: '', ...(prefill || {}) };
  const head = (step, n) => `<header><div><h2>Configurez votre eBook</h2><div class="dots">${Array.from({ length: n }, (_, i) => `<i class="${i < step ? 'on' : ''}"></i>`).join('')} Étape ${step}/${n}</div></div><div class="row">${step > 1 ? '<button class="btn small ghost" id="wb">←</button>' : ''}<button class="btn small ghost" id="wx">✕</button></div></header>`;
  const bindHead = back => { m.querySelector('#wx').onclick = close; const b = m.querySelector('#wb'); if (b) b.onclick = back; };

  function step1() {
    m.innerHTML = head(1, 2) + `<div class="choices">
      <div class="choice"><div class="ico">🤖</div><h3>Avec l'IA</h3><p>L'IA écrit tout le livre, choisit les photos et fait la mise en page.</p><button class="btn primary" id="c-ai">Choisir</button></div>
      <div class="choice"><div class="ico">📝</div><h3>À partir de zéro</h3><p>Tu commences avec une page blanche et tu écris toi-même.</p><button class="btn ghost" id="c-zero">Choisir</button></div>
      ${templates.length ? '<div class="choice"><div class="ico">⭐</div><h3>D\'un modèle</h3><p>Reprends le design d\'un de tes modèles.</p><button class="btn ghost" id="c-tpl">Choisir</button></div>' : ''}
    </div>`;
    bindHead();
    m.querySelector('#c-ai').onclick = stepAI;
    m.querySelector('#c-zero').onclick = stepZero;
    const t = m.querySelector('#c-tpl'); if (t) t.onclick = () => { close(); location.hash = '#/modeles'; };
  }

  function themeGrid(sel) { return `<div class="themes">${THEMES.map(th => `<button type="button" class="th ${th.id === sel ? 'on' : ''}" data-th="${th.id}"><div class="sw" style="background:${th.chapterBg};color:${th.chapterText || th.text}"><div style="font-family:'${th.title}';font-size:${18 * (th.titleScale || 1)}px;color:${th.accent};line-height:1.1">Titre</div><div style="font-family:'${th.body}';font-size:9px;margin-top:6px">Le texte de ton livre</div></div>${th.name}</button>`).join('')}</div>`; }
  function bindThemes(cb) { m.querySelectorAll('[data-th]').forEach(b => b.onclick = () => { o.theme = b.dataset.th; m.querySelectorAll('[data-th]').forEach(x => x.classList.toggle('on', x === b)); cb && cb(); }); }

  function stepZero() {
    m.innerHTML = head(2, 2) + `<label class="f">Titre de l'eBook</label><input class="in" id="zt" placeholder="Ex : 30 recettes faciles pour la semaine">
      <label class="f">Langue</label><select class="in" id="zl">${Object.entries(LANGS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      <label class="f">Design</label>${themeGrid(o.theme)}
      <div style="text-align:center;margin-top:22px"><button class="btn primary big" id="zgo">Créer</button></div>`;
    bindHead(step1); bindThemes();
    m.querySelector('#zgo').onclick = async () => {
      const t = m.querySelector('#zt').value.trim() || 'Mon eBook';
      const p = blankProject(uid(), t, o.theme, m.querySelector('#zl').value, o.author);
      await saveProject(p); close(); location.hash = '#/edit/' + p.id;
    };
  }

  function preview() {
    const p = blankProject('x', o.subject || 'Le titre de ton eBook', o.theme, o.lang, o.author);
    const pg = renderPage(p.pages[0], p, 0); const k = 230 / 595; pg.style.transform = `scale(${k})`; pg.style.transformOrigin = '0 0';
    const box = m.querySelector('#pv'); if (!box) return; box.innerHTML = ''; const w = document.createElement('div'); w.style.cssText = `width:230px;height:${842 * k}px;overflow:hidden;border-radius:6px`; w.appendChild(pg); box.appendChild(w);
  }

  function stepAI() {
    m.innerHTML = head(2, 2) + `
      ${hasAI() ? '' : '<div class="notice">Il faut d\'abord ta clé IA gratuite. <a href="#/reglages" id="gos">Ouvrir les Réglages IA</a></div>'}
      ${o.inspiration ? `<div class="notice ok">🔎 Préparé depuis la veille concurrentielle${o.inspiration.sourceTitle ? ' (inspiré de « ' + esc(o.inspiration.sourceTitle) + ' »)' : ''}. Le livre sera écrit avec un angle nouveau${o.inspiration.source ? ', puis comparé à la source pour vérifier qu\'aucune phrase n\'est reprise' : ''}.</div>` : ''}
      <div class="wz"><div class="preview"><div id="pv"></div><p class="muted" style="font-size:12px;text-align:center">Voici à quoi ressemblera ta couverture</p></div>
      <div>
        <label class="f">Sujet de l'eBook *</label>
        <div class="row"><input class="in" id="sj" maxlength="150" placeholder="Ex : Comment réussir son nouvel an ?" value="${esc(o.subject)}"><button class="btn primary" id="magic" title="Idées de titres avec l'IA">✨</button></div>
        <small class="muted">Sois précis pour de meilleurs résultats · <span id="cnt">0</span>/150</small>
        <div id="sugg"></div>
        <label class="f">Nombre de pages *</label><div class="chips" id="pgs">${Object.entries(PAGE_OPTS).map(([k, v]) => `<button class="chip ${o.pages === k ? 'on' : ''}" data-v="${k}">${v.label}</button>`).join('')}</div>
        <label class="f">Langue *</label><div class="chips" id="lgs">${Object.entries({ fr: '🇫🇷 Français', en: '🇺🇸 English', de: '🇩🇪 Deutsch', es: '🇪🇸 Español', it: '🇮🇹 Italiano', pt: '🇵🇹 Português' }).map(([k, v]) => `<button class="chip ${o.lang === k ? 'on' : ''}" data-v="${k}">${v}</button>`).join('')}</div>
        <label class="f">Traduire aussi en <small>(facultatif, plusieurs choix possibles)</small></label><div class="chips" id="als">${Object.keys(LANGS).map(k => `<button class="chip ${(o.also || []).includes(k) ? 'on' : ''} ${k === o.lang ? 'hidden' : ''}" data-v="${k}">${FLAGS[k]} ${LANG_NAMES[k]}</button>`).join('')}</div>
        <small class="muted">Une copie du livre par langue, adaptée au pays, avec le même design. Chaque langue utilise quelques demandes en plus.</small>
        <label class="f">Design</label>${themeGrid(o.theme)}
        <div class="box">
          <label class="f">Ton d'écriture</label><div class="chips" id="tns">${TONES.map(t => `<button class="chip ${o.tone === t ? 'on' : ''}" data-v="${t}">${t}</button>`).join('')}</div>
          <label class="f">Public visé <small>(facultatif)</small></label><input class="in" id="au" placeholder="Ex : jeunes mamans qui travaillent" value="${esc(o.audience)}">
          <label class="f">Nom de l'auteur <small>(sur la couverture)</small></label><input class="in" id="an" value="${esc(o.author)}">
          <h3 style="margin:20px 0 0">Directives de contenu</h3>
          <label class="f">Directives d'introduction</label><textarea class="in" id="d1" placeholder="Ex : commencer par une statistique choc, se présenter">${esc(o.introDir)}</textarea>
          <label class="f">Directives des chapitres</label><textarea class="in" id="d2" placeholder="Ex : se concentrer sur des exemples pratiques et des listes d'actions">${esc(o.chapterDir)}</textarea>
          <label class="f">Directives de conclusion</label><textarea class="in" id="d3" placeholder="Ex : appel à l'action vers mon programme, inviter à prendre un appel gratuit">${esc(o.conclusionDir)}</textarea>
        </div>
        <label class="f">Images dans les chapitres</label><div class="chips" id="ims">${[['0', 'Aucune'], ['1', '1 par chapitre'], ['2', '2 par chapitre'], ['3', '3 par chapitre']].map(([k, n]) => `<button class="chip ${String(o.images ?? 2) === k ? 'on' : ''}" data-v="${k}">${n}</button>`).join('')}</div>
        <small class="muted">Des photos libres de droits choisies selon le contenu de chaque partie.</small>
        <label class="row" style="margin-top:18px;gap:10px;cursor:pointer"><input type="checkbox" id="rv" ${o.review !== false ? 'checked' : ''} style="width:20px;height:20px"><span><b>Relecture automatique (conseillé)</b><br><small class="muted">Après avoir écrit chaque partie, l'IA relit tout : fautes, langue, répétitions, infos douteuses, respect de tes consignes. Puis une vérification finale du livre entier. Un peu plus long.</small></span></label>
        <div style="text-align:center;margin-top:22px"><button class="btn primary big" id="gen">✏️ Générer mon eBook</button><p class="muted" style="font-size:12px">La génération prend en général 2 à 6 minutes.</p></div>
      </div></div>`;
    bindHead(step1); bindThemes(preview);
    const gos = m.querySelector('#gos'); if (gos) gos.onclick = close;
    const sj = m.querySelector('#sj'), cnt = m.querySelector('#cnt');
    let pt; sj.oninput = () => { o.subject = sj.value; cnt.textContent = sj.value.length; clearTimeout(pt); pt = setTimeout(preview, 300); };
    cnt.textContent = sj.value.length;
    const chips = (id, key) => m.querySelectorAll(`#${id} .chip`).forEach(b => b.onclick = () => { o[key] = b.dataset.v; m.querySelectorAll(`#${id} .chip`).forEach(x => x.classList.toggle('on', x === b)); if (key === 'lang') { m.querySelectorAll('#als .chip').forEach(x => x.classList.toggle('hidden', x.dataset.v === o.lang)); preview(); } });
    m.querySelectorAll('#als .chip').forEach(b => b.onclick = () => { const s = new Set(o.also || []); s.has(b.dataset.v) ? s.delete(b.dataset.v) : s.add(b.dataset.v); o.also = [...s]; b.classList.toggle('on', s.has(b.dataset.v)); });
    chips('pgs', 'pages'); chips('lgs', 'lang'); chips('tns', 'tone'); chips('ims', 'images');
    m.querySelector('#magic').onclick = async () => {
      if (!sj.value.trim()) return toast('Écris d\'abord une idée de sujet.', true);
      const box = m.querySelector('#sugg'); box.innerHTML = '<p class="muted">L\'IA cherche des titres…</p>';
      try {
        const list = await suggestTitles(sj.value.trim(), o.lang);
        box.innerHTML = '<div class="sugg">' + list.map((x, i) => `<div data-i="${i}"><b>${esc(x.title)}</b><small>${esc(x.desc || '')}</small></div>`).join('') + '</div>';
        box.querySelectorAll('[data-i]').forEach(d => d.onclick = () => { sj.value = list[d.dataset.i].title.slice(0, 150); sj.oninput(); box.innerHTML = ''; });
      } catch (e) { box.innerHTML = ''; toast(e.message, true); }
    };
    m.querySelector('#gen').onclick = () => {
      Object.assign(o, { subject: sj.value.trim(), audience: m.querySelector('#au').value.trim(), author: m.querySelector('#an').value.trim(), introDir: m.querySelector('#d1').value.trim(), chapterDir: m.querySelector('#d2').value.trim(), conclusionDir: m.querySelector('#d3').value.trim(), review: m.querySelector('#rv').checked });
      if (!o.subject) return toast('Écris le sujet de ton eBook.', true);
      if (!hasAI()) return toast('Ajoute ta clé IA dans Réglages IA.', true);
      generate(o, m, close, stepAI);
    };
    preview();
  }
  prefill ? stepAI() : step1();
}

/* ---------- brouillon : ce qui est déjà écrit est gardé si la création s'arrête ---------- */
const DKEY = 'atelier-ebook-draft';
const loadDraft = () => { try { return JSON.parse(localStorage.getItem(DKEY)) || null; } catch { return null; } };
const clearDraft = () => localStorage.removeItem(DKEY);
const draftCount = d => Object.keys(d?.parts || {}).length;
function resumeDraft() {
  const d = loadDraft(); if (!d) return;
  const bg = document.createElement('div'); bg.className = 'modalbg'; bg.innerHTML = '<div class="modal"></div>'; document.body.appendChild(bg);
  const close = () => bg.remove();
  generate(d.o, bg.firstChild, close, () => { close(); wizard([], d.o); });
}

async function generate(o, m, close, back) {
  // mêmes choix qu'avant : on reprend là où ça s'était arrêté
  const key = JSON.stringify(o); let draft = loadDraft();
  if (!draft || JSON.stringify(draft.o) !== key) draft = { o: JSON.parse(key), parts: {} };
  const part = async (name, fn) => {
    if (!draft.parts[name]) { draft.parts[name] = await fn(); draft.date = Date.now(); try { localStorage.setItem(DKEY, JSON.stringify(draft)); } catch {} }
    return JSON.parse(JSON.stringify(draft.parts[name]));
  };
  const opt = PAGE_OPTS[o.pages];
  const rv = o.review !== false, plus = rv ? ' (écriture + relecture)' : '';
  const steps = ['Plan du livre', 'Introduction' + plus, ...Array.from({ length: opt.chapters }, (_, i) => `Chapitre ${i + 1}` + plus), 'Conclusion' + plus, 'Vérification finale du livre' + (o.inspiration?.source ? ' + originalité' : ''), 'Photos', 'Mise en page'];
  const also = (o.also || []).filter(k => k !== o.lang && LANGS[k]);
  also.forEach(k => steps.push('Traduction : ' + LANG_NAMES[k]));
  m.innerHTML = `<header><div><h2>✨ Création de ton eBook…</h2><div class="dots">Ne ferme pas cette page</div></div></header>
    <h3 id="gt" style="margin:0">${esc(o.subject)}</h3><div class="progress"><i id="gp"></i></div><ol class="steps" id="gs">${steps.map(s => `<li>${s}</li>`).join('')}</ol>`;
  const lis = m.querySelectorAll('#gs li');
  let done = 0;
  const mark = (i, state) => { lis[i].className = state; if (state === 'done') { done++; m.querySelector('#gp').style.width = Math.round(done / steps.length * 100) + '%'; } };
  const opts = { ...o, chapters: opt.chapters, words: opt.words };
  try {
    mark(0, 'cur');
    const outline = await part('plan', async () => {
      const r = await makeOutline(opts);
      if (!r.chapters?.length) throw new Error('Le plan reçu est vide. Réessaie.');
      return r;
    });
    outline.chapters = outline.chapters.slice(0, opt.chapters);
    m.querySelector('#gt').textContent = outline.title;
    mark(0, 'done');
    // les chapitres réels peuvent être moins nombreux
    for (let i = outline.chapters.length; i < opt.chapters; i++) mark(2 + i, 'done');
    const fixes = draft.fixes = draft.fixes || [];
    const check = async (label, data, dir) => {
      if (!rv) return data;
      const r = await reviewPart(opts, outline, label, data, dir);
      r.fixes.forEach(f => fixes.push(label + ' : ' + f));
      return r.data;
    };
    mark(1, 'cur');
    const intro = await part('intro', async () => cleanParas(await check('Introduction', cleanParas(await writeIntro(opts, outline)), o.introDir))); mark(1, 'done');
    const chapters = new Array(outline.chapters.length);
    let next = 0, failed = null;
    const worker = async () => {
      while (!failed && next < outline.chapters.length) {
        const i = next++; mark(2 + i, 'cur');
        const done = await part('ch' + i, async () => {
        let r = cleanSections(await writeChapter(opts, outline, i));
        // chapitre vide ou beaucoup trop court : on le réécrit une fois
        const words = JSON.stringify(r.sections).split(/\s+/).length;
        if (!r.sections.length || words < opts.words * 0.45) { const r2 = cleanSections(await writeChapter(opts, outline, i)); if (JSON.stringify(r2.sections).length > JSON.stringify(r.sections).length) r = r2; }
        if (!r.sections.length) throw new Error(`Le chapitre ${i + 1} est revenu vide. Réessaie.`);
        return cleanSections(await check(`Chapitre ${i + 1}`, r, o.chapterDir));
        });
        chapters[i] = { ...outline.chapters[i], sections: done.sections }; mark(2 + i, 'done');
      }
    };
    // si un chapitre échoue, on laisse l'autre se terminer (il est gardé), puis on s'arrête
    await Promise.all([worker(), worker()].map(w => w.catch(e => { failed = failed || e; })));
    if (failed) throw failed;
    const ci = 2 + opt.chapters; mark(ci, 'cur');
    const concl = await part('conclusion', async () => cleanParas(await check('Conclusion', cleanParas(await writeConclusion(opts, outline)), o.conclusionDir))); mark(ci, 'done');
    // vérification finale : structure complète + contrôles automatiques
    mark(ci + 1, 'cur');
    const book = { title: outline.title, subtitle: outline.subtitle, intro_title: outline.intro_title, conclusion_title: outline.conclusion_title, chapters };
    if (rv) (await reviewStructure(opts, book)).fixes.forEach(f => fixes.push('Structure : ' + f));
    // contrôle d'originalité : aucune phrase proche du livre concurrent collé
    let rewritten = 0;
    if (o.inspiration?.source && o.inspiration.source.length > 200) {
      const src = shingles(o.inspiration.source);
      const fixPara = async list => { for (let k = 0; k < list.length; k++) if (overlap(list[k], src) > 0.1) { list[k] = await rewriteOriginal(list[k], o.lang); rewritten++; } };
      await fixPara(intro.paragraphs); await fixPara(concl.paragraphs);
      for (const c of chapters) for (const s of c.sections) await fixPara(s.paragraphs);
      fixes.push(rewritten ? `Originalité : ${rewritten} paragraphe(s) trop proches de « ${o.inspiration.sourceTitle || 'la source'} » réécrits` : `Originalité : aucune phrase reprise de « ${o.inspiration.sourceTitle || 'la source'} » ✓`);
    }
    if (!intro.paragraphs.length) throw new Error("L'introduction est vide. Réessaie.");
    if (!concl.paragraphs.length) throw new Error('La conclusion est vide. Réessaie.');
    Object.assign(outline, { title: book.title, subtitle: book.subtitle, intro_title: book.intro_title, conclusion_title: book.conclusion_title });
    outline.chapters.forEach((c, i) => c.title = chapters[i].title);
    mark(ci + 1, 'done');
    mark(ci + 2, 'cur');
    const credits = [], used = new Set(), photos = { cover: '', chapters: [] }, jobs = [];
    const general = [outline.cover_query || o.subject];
    jobs.push({ q: general, opt: { shape: 'tall' }, set: x => photos.cover = x });
    // images dans le texte : réparties sur les parties de chaque chapitre
    const nImg = Number(o.images ?? 2);
    chapters.forEach((ch, i) => {
      const cq = outline.chapters[i].image_query || '';
      jobs.push({ q: [cq, ch.title, ...general], opt: { shape: 'wide' }, set: x => photos.chapters[i] = x });
      const secs = ch.sections || [];
      spread(secs.length, nImg).forEach(k => jobs.push({ q: [secs[k].image_query, cq, secs[k].heading, ...general], opt: { shape: 'wide', aspect: FRAME.w / IMG_H, max: 1000 }, set: x => secs[k].image = x }));
    });
    let got = 0;
    await mapLimit(jobs, 3, async j => {
      const r = await findPhoto(j.q, { ...j.opt, used }).catch(() => null);
      if (r) { j.set(r.src); credits.push(r.credit); got++; }
      lis[ci + 2].textContent = `Photos (${got} / ${jobs.length})`;
    });
    mark(ci + 2, 'done'); mark(ci + 3, 'cur');
    const t = theme(o.theme);
    await Promise.all([document.fonts.load(`16px "${t.body}"`), document.fonts.load(`bold 16px "${t.title}"`), document.fonts.load(`italic 16px "${t.body}"`)]).catch(() => {});
    await document.fonts.ready;
    const project = { id: uid(), title: outline.title, subtitle: outline.subtitle, author: o.author, lang: o.lang, theme: o.theme, createdAt: Date.now(), credits, source: { ...o, inspiration: o.inspiration ? { brief: o.inspiration.brief, sourceTitle: o.inspiration.sourceTitle } : undefined }, review: { on: rv, date: Date.now(), fixes }, pages: [] };
    buildBook(project, { title: outline.title, subtitle: outline.subtitle, intro_title: outline.intro_title, intro: intro.paragraphs || [], chapters, conclusion_title: outline.conclusion_title, conclusion: concl.paragraphs || [] }, photos);
    await saveProject(project); clearDraft();
    mark(ci + 3, 'done');
    // le livre est déjà enregistré : si une traduction échoue, rien n'est perdu
    let trFail = '';
    for (let k = 0; k < also.length && !trFail; k++) {
      const li = lis[ci + 4 + k]; mark(ci + 4 + k, 'cur');
      try { await translateProject(project, also[k], { onProgress: (i, n) => li.textContent = `Traduction : ${LANG_NAMES[also[k]]} (${i} / ${n})` }); mark(ci + 4 + k, 'done'); }
      catch (e) { console.error(e); trFail = e.message; }
    }
    close(); toast(`eBook créé : ${project.pages.length} pages ✓` + (rv ? ` · relu et vérifié (${fixes.length} corrections)` : ''));
    if (got < jobs.length) toast(`${got} photos trouvées sur ${jobs.length}. Pour compléter : onglet Pages → « Illustrer le livre ».`, true);
    if (trFail) toast('Le livre est prêt, mais une traduction s\'est arrêtée. ' + trFail + ' Relance-la dans Mes eBooks avec « 🌍 Traduire ».', true);
    location.hash = also.length ? '#/ebooks' : '#/edit/' + project.id;
  } catch (e) {
    console.error(e);
    m.insertAdjacentHTML('beforeend', `<div class="notice">❌ ${esc(e.message)}${draftCount(draft) ? '<br><b>Rien n\'est perdu</b> : ce qui est déjà écrit est gardé. Tu peux fermer et reprendre plus tard depuis le Tableau de bord.' : ''}</div><div class="row"><button class="btn primary" id="rt">${draftCount(draft) ? 'Reprendre' : 'Réessayer'}</button><button class="btn ghost" id="bk">Modifier mes choix</button><button class="btn ghost" id="cl">Fermer</button></div>`);
    m.querySelector('#cl').onclick = () => { close(); route(); };
    m.querySelector('#rt').onclick = () => generate(o, m, close, back);
    m.querySelector('#bk').onclick = back;
  }
}

/* ---------- éditeur ---------- */
async function viewEdit(id) {
  const p = await getProject(id);
  if (!p) { toast('eBook introuvable.', true); location.hash = '#/'; return; }
  editor = openEditor(app, p, {
    onBack: () => { editor = null; location.hash = '#/ebooks'; },
    onSaveTemplate: async proj => {
      const t = JSON.parse(JSON.stringify(proj)); t.id = uid(); t.isTemplate = true; t.title = 'Modèle : ' + proj.title.replace(/^Modèle : /, '');
      await saveProject(t); toast('Enregistré dans « Mes modèles » ✓');
    }
  });
}

/* ---------- routeur ---------- */
async function route() {
  if (editor) { editor.cleanup(); editor = null; }
  document.querySelectorAll('.modalbg,.flip').forEach(x => x.remove());
  const h = location.hash || '#/';
  try {
    if (h.startsWith('#/edit/')) return await viewEdit(h.slice(7));
    if (h === '#/veille') return await viewVeille(shell, async pre => wizard((await listProjects()).filter(p => p.isTemplate), pre));
    if (h === '#/ebooks') return await viewList(false);
    if (h === '#/modeles') return await viewList(true);
    if (h === '#/reglages') return await viewSettings();
    if (h === '#/aide') return await viewHelp();
    return await viewHome();
  } catch (e) { console.error(e); app.innerHTML = `<div class="main"><div class="notice">Erreur : ${esc(e.message)}</div><a href="#/">Retour à l'accueil</a></div>`; }
}
window.addEventListener('hashchange', route);
route();
