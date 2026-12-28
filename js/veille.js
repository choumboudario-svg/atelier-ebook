import { MARKETS, LANGS, analyzeNiche, findNiches, inspireFrom } from './ai.js';
import { FLAGS, LANG_NAMES } from './translate.js';
import { hasAI } from './store.js';
import { esc } from './layout.js';
import { toast, busy } from './ui.js';

const HKEY = 'atelier-ebook-veille';
const history = () => { try { return JSON.parse(localStorage.getItem(HKEY) || '[]'); } catch { return []; } };
const remember = item => { const h = history().filter(x => !(x.kind === item.kind && x.q === item.q && x.mk === item.mk)); h.unshift(item); localStorage.setItem(HKEY, JSON.stringify(h.slice(0, 20))); };

// Open Library : nombre de livres (concurrence) et parutions récentes (sans clé)
async function openLibrary(q, mk) {
  const lang = MARKETS[mk].ol, f = 'key,title,author_name,first_publish_year,ratings_count,ratings_average,want_to_read_count,number_of_pages_median,cover_i';
  const get = async sort => { const r = await fetch(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&language=${lang}&limit=12&sort=${sort}&fields=${f}`); if (!r.ok) throw new Error('Open Library ' + r.status); return r.json(); };
  const [pop, recent] = await Promise.all([get('rating'), get('new')]);
  return { total: pop.numFound || 0, popular: pop.docs || [], recent: (recent.docs || []).filter(d => d.first_publish_year >= new Date().getFullYear() - 3) };
}

const bar = (v, color) => `<div style="background:var(--soft);border-radius:99px;height:10px;width:160px;overflow:hidden;display:inline-block;vertical-align:middle"><i style="display:block;height:100%;width:${Math.max(0, Math.min(10, +v || 0)) * 10}%;background:${color}"></i></div> <b>${esc(v ?? '?')}/10</b>`;
const list = (title, arr) => arr?.length ? `<div class="card"><h2>${title}</h2><ul style="margin:0;padding-left:18px">${arr.map(x => `<li style="margin:5px 0">${esc(x)}</li>`).join('')}</ul></div>` : '';

// Langue du futur livre : celle choisie, sinon celle du marché
let chosenLang = '';
const bookLang = mk => chosenLang || MARKETS[mk].lang;
const langChips = on => Object.keys(LANGS).map(k => `<button type="button" class="chip ${k === on ? 'on' : ''}" data-lg="${k}">${FLAGS[k]} ${LANG_NAMES[k]}</button>`).join('');

export async function viewVeille(shell, openWizard, init = {}) {
  await shell('veille', `<h1>🔎 Veille concurrentielle</h1>
    <p class="sub">Trouve les niches qui se vendent déjà, regarde ce que font les concurrents, puis crée un eBook original qui fait mieux.</p>
    <div class="card">
      <label class="f" style="margin-top:0">Niche ou sujet</label>
      <form id="vf" class="row" style="flex-wrap:wrap"><input class="in" id="vq" style="flex:1;min-width:220px" placeholder="Ex : sommeil de bébé, budget familial, jeûne intermittent…" value="${esc(init.q || '')}">
        <button class="btn primary">🔍 Analyser cette niche</button></form>
      <label class="f">Marché</label>
      <div class="chips" id="vm">${Object.entries(MARKETS).map(([k, m]) => `<button class="chip ${k === (init.mk || 'fr') ? 'on' : ''}" data-v="${k}">${m.flag} ${m.name}</button>`).join('')}</div>
      <label class="f">Langue de ton livre <small>(tu peux t'inspirer des États-Unis et écrire en français)</small></label>
      <div class="chips" data-langs>${langChips(bookLang(init.mk || 'fr'))}</div>
      <div class="row" style="margin-top:16px;flex-wrap:wrap"><button class="btn coral" id="vfind">💡 Trouver des niches qui marchent en ce moment</button><span class="muted">(le champ « Niche » sert alors de domaine, ou laisse-le vide)</span></div>
      ${hasAI() ? '' : '<div class="notice">Il faut ta clé IA : <a href="#/reglages">Réglages IA</a>.</div>'}
      <div class="notice ok" style="margin-bottom:0">✅ <b>On s'inspire, on ne copie pas.</b> L'IA analyse ce qui marche (public, promesse, points faibles) et écrit un livre 100 % nouveau. Copier ou traduire le livre de quelqu'un d'autre est interdit par le droit d'auteur et fait bannir de Kindle.</div>
    </div>
    <div id="vh"></div>
    <div id="vr" class="grid" style="margin-top:22px"></div>`);
  let mk = init.mk || 'fr';
  const $ = s => document.querySelector(s);
  const syncLang = () => document.querySelectorAll('[data-lg]').forEach(x => x.classList.toggle('on', x.dataset.lg === bookLang(mk)));
  const bindLang = root => root.querySelectorAll('[data-lg]').forEach(b => b.onclick = () => { chosenLang = b.dataset.lg; syncLang(); });
  const setMarket = k => { mk = k; document.querySelectorAll('#vm .chip').forEach(c => c.classList.toggle('on', c.dataset.v === k)); syncLang(); };
  bindLang(document);
  document.querySelectorAll('#vm .chip').forEach(b => b.onclick = () => setMarket(b.dataset.v));
  const out = $('#vr');

  function drawHistory() {
    const h = history();
    $('#vh').innerHTML = h.length ? `<div class="row" style="flex-wrap:wrap;margin-top:14px"><span class="muted">Recherches récentes :</span>${h.slice(0, 8).map((x, i) => `<button class="chip" data-h="${i}">${MARKETS[x.mk]?.flag || ''} ${esc(x.q || 'Niches du moment')}</button>`).join('')}</div>` : '';
    $('#vh').querySelectorAll('[data-h]').forEach(b => b.onclick = () => { const x = h[b.dataset.h]; setMarket(x.mk); $('#vq').value = x.q || ''; x.kind === 'niche' ? drawNiche(x.q, x.res, x.ol) : drawFind(x.res); });
  }
  drawHistory();

  $('#vf').onsubmit = async e => {
    e.preventDefault();
    const q = $('#vq').value.trim(); if (!q) return toast('Écris une niche.', true);
    if (!hasAI()) return toast('Ajoute ta clé IA dans Réglages IA.', true);
    const done = busy('Recherche sur le web et analyse de la niche… (environ 30 s)');
    try {
      const [res, ol] = await Promise.all([analyzeNiche(q, mk), openLibrary(q, mk).catch(() => null)]);
      remember({ kind: 'niche', q, mk, res, ol, date: Date.now() }); drawHistory();
      drawNiche(q, res, ol);
    } catch (err) { toast(err.message, true); } finally { done(); }
  };
  $('#vfind').onclick = async () => {
    if (!hasAI()) return toast('Ajoute ta clé IA dans Réglages IA.', true);
    const theme = $('#vq').value.trim();
    const done = busy('Recherche des niches qui se vendent… (environ 30 s)');
    try { const res = await findNiches(mk, theme); remember({ kind: 'find', q: theme ? 'Niches : ' + theme : '', mk, res, date: Date.now() }); drawHistory(); drawFind(res); }
    catch (err) { toast(err.message, true); } finally { done(); }
  };

  const sourcesHtml = res => res.sources?.length ? `<div class="card"><h2>📎 Sources consultées</h2>${res.sources.map(s => `<div><a href="${esc(s.uri)}" target="_blank" rel="noopener">${esc(s.title)}</a></div>`).join('')}</div>`
    : `<div class="notice">${res.web === false ? 'Recherche Google indisponible' + (res.error ? ' (' + esc(res.error) + ')' : '') + ' : cette analyse vient des connaissances de l\'IA, vérifie-la sur Amazon.' : ''}</div>`;

  function drawFind(res) {
    const d = res.data || {};
    out.innerHTML = `<div class="card"><h2>💡 Niches qui marchent — ${MARKETS[mk].flag} ${MARKETS[mk].name}</h2><p>${esc(d.summary || '')}</p>
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(280px,1fr))">${(d.niches || []).map((n, i) => `<div class="card" style="box-shadow:none">
        <h3 style="margin:0 0 8px">${esc(n.name)}</h3>
        <div>Demande ${bar(n.demand, '#0f766e')}</div><div>Concurrence ${bar(n.competition, '#ff6b4a')}</div>
        <p class="muted" style="font-size:13px">${esc(n.why || '')}${n.example ? '<br>Exemple : <i>' + esc(n.example) + '</i>' : ''}</p>
        <button class="btn small primary" data-n="${i}">Analyser cette niche →</button></div>`).join('')}</div></div>${sourcesHtml(res)}`;
    out.querySelectorAll('[data-n]').forEach(b => b.onclick = () => { $('#vq').value = d.niches[b.dataset.n].name; $('#vf').requestSubmit(); });
  }

  function drawNiche(q, res, ol) {
    const d = res.data || {};
    const vcol = { bonne: '#0f766e', moyenne: '#f59e0b', difficile: '#dc2626' }[d.verdict] || '#64748b';
    out.innerHTML = `
      <div class="card"><div class="row" style="justify-content:space-between;flex-wrap:wrap"><h2 style="margin:0">« ${esc(q)} » — ${MARKETS[mk].flag} ${MARKETS[mk].name}</h2>
        <span class="chip" style="background:${vcol};color:#fff;border:0">Niche ${esc(d.verdict || '?')}</span></div>
        <div style="margin:14px 0;display:grid;gap:6px"><div>Demande ${bar(d.demand, '#0f766e')}</div><div>Concurrence ${bar(d.competition, '#ff6b4a')}</div><div>Prix habituel : <b>${esc(d.price_range || 'inconnu')}</b></div>
        ${ol ? `<div>Livres référencés (Open Library) : <b>${ol.total.toLocaleString('fr-FR')}</b> · parus ces 3 dernières années : <b>${ol.recent.length}${ol.recent.length >= 12 ? '+' : ''}</b></div>` : ''}</div>
        <p style="margin:0">${esc(d.summary || '')}</p>
        <div class="row" style="flex-wrap:wrap;margin-top:14px"><span class="muted">Vérifier la même niche ailleurs :</span>${Object.entries(MARKETS).filter(([k]) => k !== mk).map(([k, m]) => `<button class="btn small ghost" data-mk="${k}">${m.flag} ${m.name}</button>`).join('')}</div></div>
      ${d.bestsellers?.length ? `<div class="card"><h2>🏆 Livres qui se vendent</h2><div class="grid">${d.bestsellers.map((b, i) => `<div class="row" style="justify-content:space-between;border-bottom:1px solid var(--line);padding-bottom:10px;align-items:flex-start">
        <div><b>${esc(b.title)}</b> <span class="muted">— ${esc(b.author || '')}</span><br><small class="muted">${esc(b.signal || '')}</small><br><small>${esc(b.why || '')}</small></div>
        <button class="btn small ghost" data-b="${i}">✨ S'inspirer</button></div>`).join('')}</div></div>` : ''}
      ${d.ideas?.length ? `<div class="card"><h2>🚀 Idées de livres originaux</h2><div class="grid">${d.ideas.map((x, i) => `<div class="row" style="justify-content:space-between;border-bottom:1px solid var(--line);padding-bottom:10px">
        <div><b>${esc(x.title)}</b><br><small class="muted">${esc(x.angle || '')} · ${esc(x.audience || '')}</small></div><button class="btn small primary" data-i="${i}">Créer ce livre</button></div>`).join('')}</div></div>` : ''}
      ${d.subniches?.length ? `<div class="card"><h2>🧩 Sous-niches</h2><div class="chips">${d.subniches.map((s, i) => `<button class="chip" data-s="${i}" title="${esc(s.why || '')}">${esc(s.name)}</button>`).join('')}</div><p class="muted" style="font-size:12px">Clique pour analyser une sous-niche.</p></div>` : ''}
      ${list('😟 Ce que veulent les lecteurs', d.reader_pains)}
      ${list('👎 Ce qu\'ils reprochent aux livres actuels', d.complaints)}
      ${list('🎯 Ce qui manque sur le marché (ton opportunité)', d.gaps)}
      ${ol && (ol.recent.length || ol.popular.length) ? `<div class="card"><h2>📚 Livres trouvés sur Open Library</h2><div class="books">${[...ol.recent, ...ol.popular].slice(0, 12).map((b, i) => `<div class="book"><div class="thumb" style="height:150px;cursor:default">${b.cover_i ? `<img src="https://covers.openlibrary.org/b/id/${b.cover_i}-M.jpg" style="height:100%;object-fit:cover" alt="">` : '📖'}</div>
        <div class="name" title="${esc(b.title)}">${esc(b.title)}</div><div class="date">${esc((b.author_name || [])[0] || '')} · ${b.first_publish_year || ''}${b.ratings_count ? ' · ★' + (+b.ratings_average).toFixed(1) + ' (' + b.ratings_count + ')' : ''}</div>
        <div class="acts"><button class="btn small ghost" data-o="${i}">✨ S'inspirer</button></div></div>`).join('')}</div></div>` : ''}
      ${sourcesHtml(res)}`;
    out.querySelectorAll('[data-mk]').forEach(b => b.onclick = () => { $('#vq').value = q; setMarket(b.dataset.mk); $('#vf').requestSubmit(); });
    const olList = ol ? [...ol.recent, ...ol.popular].slice(0, 12) : [];
    out.querySelectorAll('[data-b]').forEach(b => b.onclick = () => inspire({ title: d.bestsellers[b.dataset.b].title, author: d.bestsellers[b.dataset.b].author, why_it_sells: d.bestsellers[b.dataset.b].why, niche: q }, d));
    out.querySelectorAll('[data-o]').forEach(b => { const x = olList[b.dataset.o]; b.onclick = () => inspire({ title: x.title, author: (x.author_name || [])[0], year: x.first_publish_year, pages: x.number_of_pages_median, niche: q }, d); });
    out.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { $('#vq').value = d.subniches[b.dataset.s].name; $('#vf').requestSubmit(); });
    out.querySelectorAll('[data-i]').forEach(b => b.onclick = () => {
      const x = d.ideas[b.dataset.i];
      openWizard({ subject: x.title.slice(0, 150), audience: x.audience || '', lang: bookLang(mk), chapterDir: `Angle original : ${x.angle || ''}. Réponds aux attentes des lecteurs : ${(d.reader_pains || []).join(' ; ')}. Évite les défauts des livres existants : ${(d.complaints || []).join(' ; ')}.`, inspiration: { brief: `Niche « ${q} ». Angle : ${x.angle}. Manques du marché : ${(d.gaps || []).join(' ; ')}` } });
    });
    out.scrollIntoView({ behavior: 'smooth' });
  }

  function inspire(book, niche) {
    const bg = document.createElement('div'); bg.className = 'modalbg';
    bg.innerHTML = `<div class="modal" style="max-width:760px"><header><div><h2>✨ S'inspirer de « ${esc(book.title)} »</h2><div class="dots">${esc(book.author || '')}</div></div><button class="btn small ghost" id="ix">✕</button></header>
      <label class="f">Langue de ton livre</label><div class="chips">${langChips(bookLang(mk))}</div>
      <label class="f">Ajoute ce que tu sais du livre <small>(facultatif mais conseillé)</small></label>
      <textarea class="in" id="iex" style="min-height:150px" placeholder="Colle ici la description Amazon, le sommaire, des avis de lecteurs (surtout les avis négatifs), ou quelques extraits."></textarea>
      <p class="muted" style="font-size:12px">Ces textes servent seulement à l'analyse et au contrôle d'originalité. Ils ne sont jamais recopiés dans ton livre.</p>
      <div style="text-align:center"><button class="btn primary big" id="igo">Analyser et proposer un livre original</button></div><div id="ires"></div></div>`;
    document.body.appendChild(bg);
    bindLang(bg);
    bg.querySelector('#ix').onclick = () => bg.remove();
    bg.querySelector('#igo').onclick = async () => {
      const extra = bg.querySelector('#iex').value.trim();
      const done = busy('Analyse du livre…'), lang = bookLang(mk);
      try {
        const a = await inspireFrom({ ...book, niche_context: { pains: niche?.reader_pains, complaints: niche?.complaints, gaps: niche?.gaps } }, extra, mk, lang);
        bg.querySelector('#ires').innerHTML = `<div class="grid" style="margin-top:18px">
          <div class="card"><h2>Ce qu'on apprend</h2><p><b>Public :</b> ${esc(a.audience)}<br><b>Promesse :</b> ${esc(a.promise)}</p>
          <b>Pourquoi il se vend</b><ul>${(a.why_it_sells || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul><b>Points faibles</b><ul>${(a.weaknesses || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
          <div class="card" style="border-color:var(--brand2)"><h2>Ton livre original</h2><h3 style="margin:0">${esc(a.new_title)}</h3><p class="muted">${esc(a.new_subtitle || '')}</p>
          <p><b>Angle différent :</b> ${esc(a.original_angle)}</p><b>Plan proposé</b><ol>${(a.chapter_plan || []).map(x => `<li>${esc(x)}</li>`).join('')}</ol>
          <div style="text-align:center"><button class="btn primary big" id="icr">✏️ Créer mon eBook original</button></div></div></div>`;
        bg.querySelector('#icr').onclick = () => {
          bg.remove();
          openWizard({
            subject: (a.new_title || book.title).slice(0, 150), audience: a.audience || '', lang,
            introDir: a.intro_dir || '', conclusionDir: a.conclusion_dir || '',
            chapterDir: `${a.chapter_dir || ''} Plan conseillé : ${(a.chapter_plan || []).join(' ; ')}.`,
            inspiration: { brief: `Angle original : ${a.original_angle}. Points faibles du concurrent à corriger : ${(a.weaknesses || []).join(' ; ')}. Ne reprends rien du livre « ${book.title} ».`, source: extra, sourceTitle: book.title }
          });
        };
      } catch (err) { toast(err.message, true); } finally { done(); }
    };
  }

  if (init.q && init.res) drawNiche(init.q, init.res, init.ol);
}
