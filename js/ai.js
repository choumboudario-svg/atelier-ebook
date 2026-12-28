import { getSettings, setSettings } from './store.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));

function parseJSON(txt) {
  if (typeof txt !== 'string') return txt;
  let t = txt.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(t); } catch {}
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch {} }
  const c = t.indexOf('['), d = t.lastIndexOf(']');
  if (c >= 0 && d > c) { try { return JSON.parse(t.slice(c, d + 1)); } catch {} }
  throw new Error("L'IA a répondu dans un format illisible. Réessaie.");
}

/* ---------- choix automatique d'un modèle Gemini qui a du quota gratuit ---------- */
const GBASE = 'https://generativelanguage.googleapis.com/v1beta/models';
async function gfetch(model, body, key, signal) {
  return fetch(`${GBASE}/${encodeURIComponent(model)}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal });
}
export async function listGeminiModels(key) {
  const r = await fetch(GBASE + '?pageSize=300', { headers: { 'x-goog-api-key': key } });
  if (!r.ok) { let m = ''; try { m = (await r.json()).error.message; } catch {} throw new Error('Clé Gemini refusée (' + r.status + '). ' + m); }
  const d = await r.json();
  const names = (d.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace('models/', ''))
    .filter(n => /^gemini/.test(n) && !/image|tts|audio|live|embed|vision|robot|computer|native|veo|imagen|omni|nano|transcribe|-latest$/.test(n));
  const ver = n => parseFloat((n.match(/(\d+(?:\.\d+)?)/) || [0, 0])[1]);
  const rank = n => (/flash-lite/.test(n) ? 2 : /flash/.test(n) ? 3 : /pro/.test(n) ? 1 : 0) * 100 + (/preview|exp|latest/.test(n) ? 0 : 50) + ver(n);
  return names.sort((a, b) => rank(b) - rank(a));
}
// « retry in 22h8m9.8s » → millisecondes
export const retryMs = msg => { const m = /retry in\s+(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:([\d.]+)s)?/i.exec(msg || ''); if (!m || !(m[1] || m[2] || m[3])) return null; return ((+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0)) * 1000; };
// quota du jour épuisé (ou inexistant) pour ce modèle : inutile d'attendre, on change de modèle
export const isNoQuota = msg => /limit:\s*0\b/.test(msg || '') || /per ?day/i.test(msg || '') || (retryMs(msg) ?? 0) > 70000;
// quota épuisé : on note jusqu'à quand le modèle est bloqué (les quotas repartent vers 9 h, pas à minuit)
const blockFor = (status, msg) => { const w = retryMs(msg); return status === 404 || /limit:\s*0\b/.test(msg) ? 864e5 : w > 70000 ? w + 60000 : 6 * 36e5; };
const errMsg = async r => { try { return (await r.json()).error?.message || ''; } catch { return ''; } };
export async function findFreeModel(s) {
  const now = Date.now(), blocked = s.blocked = Object.fromEntries(Object.entries(s.blocked || {}).filter(([, t]) => t > now));
  const list = (await listGeminiModels(s.geminiKey)).slice(0, 16);
  for (const m of list.filter(n => !blocked[n])) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 30000);
    try {
      const r = await gfetch(m, { contents: [{ role: 'user', parts: [{ text: 'Réponds OK' }] }] }, s.geminiKey, ctl.signal);
      if (r.ok) return m;
      const msg = await errMsg(r);
      if ((r.status === 400 || r.status === 403) && /api key|API_KEY|permission/i.test(msg)) throw Object.assign(new Error('Clé Gemini refusée. ' + msg), { fatal: true });
      if (r.status === 404 || (r.status === 429 && isNoQuota(msg))) blocked[m] = Date.now() + blockFor(r.status, msg);
    } catch (e) { if (e.fatal) throw e; } // modèle trop lent ou coupure : on essaie le suivant
    finally { clearTimeout(t); }
  }
  setSettings({ ...getSettings(), blocked });
  const times = list.map(n => blocked[n]).filter(t => t && t - Date.now() < 23 * 36e5);
  const when = times.length ? ' Réessaie après ' + new Date(Math.min(...times)).toLocaleString('fr-FR', { weekday: 'long', hour: '2-digit', minute: '2-digit' }) + '.' : ' Réessaie dans quelques minutes.';
  throw new Error('Tous les modèles Gemini gratuits ont atteint leur limite pour le moment.' + when);
}
let switching = null;
async function switchModel(s, status = 429, msg = '') {
  const failed = s.geminiModel;
  // deux chapitres s'écrivent en même temps : un seul cherche le nouveau modèle, l'autre attend le résultat
  while (switching) await switching.catch(() => {});
  const cur = getSettings(); cur.blocked = { ...(cur.blocked || {}), [failed]: Date.now() + blockFor(status, msg) };
  if (cur.geminiModel !== failed && !(cur.blocked[cur.geminiModel] > Date.now())) { setSettings(cur); s.geminiModel = cur.geminiModel; return s.geminiModel; }
  switching = (async () => { cur.geminiModel = await findFreeModel(cur); setSettings(cur); })();
  try { await switching; } finally { switching = null; }
  s.geminiModel = cur.geminiModel; return s.geminiModel;
}

async function gemini(prompt, json, s, retry = 0) {
  const body = { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.85 } };
  if (json) body.generationConfig.responseMimeType = 'application/json';
  const r = await gfetch(s.geminiModel, body, s.geminiKey);
  if (!r.ok) {
    let msg = ''; try { msg = (await r.json()).error.message; } catch {}
    // modèle inconnu ou sans quota gratuit : on en cherche un autre
    if ((r.status === 404 || (r.status === 429 && isNoQuota(msg))) && retry < 12) { await switchModel(s, r.status, msg); return gemini(prompt, json, s, retry + 1); }
    if ((r.status === 429 || r.status >= 500) && retry < 4) {
      const w = retryMs(msg); const wait = w ?? 4000 * (retry + 1);
      await sleep(wait + 500); return gemini(prompt, json, s, retry + 1);
    }
    if (r.status === 400 || r.status === 403) throw new Error('Clé Gemini refusée. Vérifie-la dans Réglages. ' + msg);
    throw new Error('Erreur IA (' + r.status + ') ' + msg);
  }
  const d = await r.json();
  const txt = (d.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
  if (!txt) throw new Error("L'IA n'a rien renvoyé (contenu bloqué ?). Change un peu le sujet.");
  return txt;
}

async function openaiCompat(prompt, json, s, retry = 0) {
  const r = await fetch(s.oaBase.replace(/\/$/, '') + '/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.oaKey },
    body: JSON.stringify({ model: s.oaModel, temperature: 0.85, messages: [{ role: 'user', content: prompt + (json ? '\n\nRéponds uniquement avec du JSON valide.' : '') }] })
  });
  if ((r.status === 429 || r.status >= 500) && retry < 4) { await sleep(4000 * (retry + 1)); return openaiCompat(prompt, json, s, retry + 1); }
  if (!r.ok) { let msg = ''; try { msg = JSON.stringify((await r.json()).error); } catch {} throw new Error('Erreur IA (' + r.status + ') ' + msg); }
  const d = await r.json();
  return d.choices?.[0]?.message?.content || '';
}

export async function ask(prompt, { json = false } = {}) {
  const s = getSettings();
  if (s.provider === 'gemini' && !s.geminiKey) throw new Error('Ajoute ta clé IA dans Réglages (gratuite chez Google).');
  if (s.provider === 'openai' && !s.oaKey) throw new Error('Ajoute ta clé IA dans Réglages.');
  const txt = s.provider === 'gemini' ? await gemini(prompt, json, s) : await openaiCompat(prompt, json, s);
  return json ? parseJSON(txt) : txt.trim();
}

export async function testAI() {
  const t = await ask('Réponds seulement le mot : OK');
  return t;
}

/* ---------- prompts eBook ---------- */
export const LANGS = { fr: 'français', en: 'anglais (américain)', de: 'allemand', es: 'espagnol', it: 'italien', pt: 'portugais' };

export async function suggestTitles(subject, lang) {
  const r = await ask(`Propose 5 titres d'eBook accrocheurs et vendeurs, en ${LANGS[lang]}, sur ce sujet : "${subject}".
Pour chacun, une phrase courte de description. JSON : {"titles":[{"title":"...","desc":"..."}]}`, { json: true });
  return r.titles || r;
}

export async function makeOutline(o) {
  return ask(`Tu es un auteur à succès et un expert du sujet. Crée le plan détaillé d'un eBook.
Langue d'écriture : ${LANGS[o.lang]}. Sujet : "${o.subject}". Ton : ${o.tone}.
${o.audience ? 'Public visé : ' + o.audience + '.' : ''}
${localRule(o.lang)}
Nombre de chapitres : exactement ${o.chapters}.
${o.chapterDir ? 'Consignes pour les chapitres : ' + o.chapterDir : ''}
${o.inspiration?.brief ? 'Inspiration tirée de la veille concurrentielle (sers-t\'en pour faire MIEUX et DIFFÉRENT, ne copie jamais un livre existant, ni ses titres ni ses phrases) : ' + o.inspiration.brief : ''}
Donne aussi pour la couverture et chaque chapitre 2 ou 3 recherches de photo EN ANGLAIS, de la plus précise à la plus générale, séparées par des virgules, 1 à 3 mots simples chacune (objets, lieux ou paysages, sans personnes, ex. "champagne glasses, champagne, fireworks").
JSON : {"title":"titre accrocheur","subtitle":"sous-titre qui promet un résultat","cover_query":"...","intro_title":"...","chapters":[{"title":"...","summary":"de quoi parle le chapitre","image_query":"..."}],"conclusion_title":"..."}`, { json: true });
}

// Pays visé par chaque langue : un livre inspiré du marché américain doit parler au lecteur français
const PLACES = { fr: 'France (euros, grammes et litres, °C)', en: 'États-Unis (dollars, cups, ounces, pounds, miles, °F)', de: 'Allemagne (euros, Gramm und Liter, °C)', es: 'Espagne (euros, grammes et litres, °C)', it: 'Italie (euros, grammes et litres, °C)', pt: 'Portugal (euros, grammes et litres, °C)' };
const localRule = lang => `Lecteurs visés : ${PLACES[lang]}. Utilise la monnaie, les mesures, les prénoms, les magasins et les usages de ce pays. Pour les lois, aides et organismes, cite seulement ceux du pays dont tu es sûr ; sinon reste général.`;

const STYLE = o => `Langue : ${LANGS[o.lang]}. Ton : ${o.tone}. ${o.audience ? 'Public : ' + o.audience + '.' : ''}
${localRule(o.lang)}
Écris un vrai contenu utile, concret, avec des exemples, des étapes et des conseils applicables. Pas de remplissage, pas de répétitions.
Paragraphes de 3 à 6 phrases. Pas de markdown, pas d'astérisques.`;

export async function writeIntro(o, outline) {
  return ask(`Tu écris l'introduction de l'eBook "${outline.title}" (${outline.subtitle}).
Titre de l'introduction : "${outline.intro_title}". Chapitres à venir : ${outline.chapters.map(c => c.title).join(' ; ')}.
${STYLE(o)} Environ ${Math.round(o.words * 0.6)} mots.
${o.introDir ? 'Consignes : ' + o.introDir : ''}
JSON : {"paragraphs":["...","..."]}`, { json: true });
}

export async function writeChapter(o, outline, i) {
  const c = outline.chapters[i];
  return ask(`Tu écris le chapitre ${i + 1} de l'eBook "${outline.title}".
Titre du chapitre : "${c.title}". Contenu attendu : ${c.summary}.
Autres chapitres (ne pas répéter leur contenu) : ${outline.chapters.filter((_, j) => j !== i).map(x => x.title).join(' ; ')}.
${STYLE(o)} Environ ${o.words} mots, découpés en 3 à 5 parties avec un intertitre chacune.
${o.chapterDir ? 'Consignes : ' + o.chapterDir : ''}
Pour chaque partie, donne aussi "image_query" : des recherches de photo EN ANGLAIS, de la plus précise à la plus générale, séparées par des virgules, 1 à 3 mots simples chacune (ex : "fried chicken wings, fried chicken, chicken"), qui illustrent exactement cette partie (objets, lieux, scènes concrètes, sans personnes reconnaissables ; mots sans double sens, ex. "kitchen sponge" et pas "sponge" ; la dernière recherche reste dans le thème du livre).
JSON : {"sections":[{"heading":"intertitre","image_query":"...","paragraphs":["...","..."]}]}`, { json: true });
}

export async function writeConclusion(o, outline) {
  return ask(`Tu écris la conclusion de l'eBook "${outline.title}". Titre : "${outline.conclusion_title}".
${STYLE(o)} Environ ${Math.round(o.words * 0.5)} mots.
${o.conclusionDir ? 'Consignes importantes : ' + o.conclusionDir : ''}
JSON : {"paragraphs":["...","..."]}`, { json: true });
}

// Les images restent dans la page : on ne les envoie jamais à l'IA (trop lourd), on les remet après
const FIG = /<figure\b[^>]*>[\s\S]*?<\/figure>|<img\b[^>]*>/gi;
export function maskImages(html) { const imgs = []; const out = String(html || '').replace(FIG, m => `<figure data-k="${imgs.push(m) - 1}"></figure>`); return { html: out, imgs }; }
export function unmaskImages(html, imgs) {
  if (!imgs.length) return html;
  const found = (String(html).match(/<figure data-k="\d+"><\/figure>/g) || []).length;
  if (found !== imgs.length) return null;
  return String(html).replace(/<figure data-k="(\d+)"><\/figure>/g, (_, k) => imgs[+k] || '');
}

export async function rewrite(text, mode, lang = 'fr') {
  const m = maskImages(text);
  const out = await rewriteRaw(m.html, mode, lang);
  const back = unmaskImages(out.replace(/^```(?:html)?\s*/i, '').replace(/```\s*$/, '').trim(), m.imgs);
  if (back === null) throw new Error("L'IA a abîmé les images de ce texte : rien n'a été changé. Réessaie.");
  return back;
}
async function rewriteRaw(text, mode, lang = 'fr') {
  const modes = {
    better: 'Améliore ce texte : plus clair, plus vivant, mêmes idées, même longueur.',
    shorter: 'Raccourcis ce texte de moitié en gardant l\'essentiel.',
    longer: 'Développe ce texte (environ deux fois plus long) avec des exemples concrets.',
    simple: 'Réécris ce texte avec des mots simples, phrases courtes.',
    pro: 'Réécris ce texte sur un ton professionnel et persuasif.',
    fix: 'Corrige uniquement l\'orthographe et la grammaire.',
    en: 'Traduis ce texte en anglais américain.', fr: 'Traduis ce texte en français.', de: 'Traduis ce texte en allemand.', es: 'Traduis ce texte en espagnol.'
  };
  return ask(`${modes[mode] || mode}
Garde exactement la même structure HTML (balises <p>, <h2>, <h3>, <ul>, <li>, <b>, <i>) et laisse chaque balise <figure data-k="…"></figure> telle quelle, à sa place. Réponds uniquement avec le HTML, sans explication.
Texte :
${text}`);
}

export async function writeFree(instr, lang = 'fr') {
  return ask(`${instr}
Écris en ${LANGS[lang] || 'français'}. Réponds en HTML simple (<h3>, <p>, <ul><li>), sans markdown ni explication.`);
}

/* ---------- relecture et vérification ---------- */
const wordCount = d => JSON.stringify(d).split(/\s+/).length;

// Nettoyage sans IA : markdown oublié, espaces, ponctuation
export function cleanText(s) {
  return String(s || '')
    .replace(/\*\*|__|`/g, '').replace(/^\s*#+\s*/gm, '').replace(/^\s*\*\s+/gm, '')
    .replace(/\s+([,.])/g, '$1').replace(/([,;!?])(?=[A-Za-zÀ-ÿ])/g, '$1 ')
    .replace(/\s{2,}/g, ' ').replace(/\.{4,}/g, '…').trim();
}
const cleanList = a => (Array.isArray(a) ? a : []).map(cleanText).filter(x => x.length > 2);
export const cleanParas = d => ({ ...d, paragraphs: dedupe(cleanList(d.paragraphs)) });
export const cleanSections = d => ({ ...d, sections: (d.sections || []).map(s => ({ heading: cleanText(s.heading), image_query: s.image_query ? String(s.image_query) : '', paragraphs: dedupe(cleanList(s.paragraphs)) })).filter(s => s.paragraphs.length) });
function dedupe(list) { const seen = new Set(); return list.filter(p => { const k = p.toLowerCase().replace(/\W+/g, '').slice(0, 120); if (seen.has(k)) return false; seen.add(k); return true; }); }

// L'IA relit une partie et renvoie la même structure corrigée + la liste des corrections
export async function reviewPart(o, outline, label, data, dir) {
  const key = data.sections ? 'sections' : 'paragraphs';
  let r;
  try {
    r = await ask(`Tu es un correcteur-éditeur professionnel très exigeant. Voici une partie (${label}) de l'eBook "${outline.title}", qui doit être écrite en ${LANGS[o.lang]}.
Relis TOUT, phrase par phrase, et corrige :
1. Orthographe, grammaire, accords, conjugaison, ponctuation, majuscules.
2. Tout le texte doit être en ${LANGS[o.lang]} (traduis ce qui ne l'est pas).
3. Phrases confuses, contradictions, répétitions, remplissage, phrases coupées.
4. Affirmations fausses, chiffres ou études inventés, conseils dangereux : rends-les exacts et prudents, ou supprime-les.
5. Respect des consignes de l'auteur : ${dir || 'aucune consigne particulière'}.
6. Aucun markdown, aucun astérisque, aucun symbole #.
Garde le ton (${o.tone}), le sens, la structure et à peu près la même longueur. Ne résume pas, ne supprime pas de partie.
Renvoie EXACTEMENT la même structure JSON (clé "${key}"), corrigée, avec en plus une clé "fixes" : liste courte des corrections faites (liste vide si tout était parfait).
JSON à relire :
${JSON.stringify({ [key]: data[key] })}`, { json: true });
  } catch { return { data, fixes: [], failed: true }; }
  const ok = Array.isArray(r?.[key]) && r[key].length && wordCount(r[key]) >= wordCount(data[key]) * 0.7;
  if (!ok) return { data, fixes: [], failed: true };
  // la relecture perd parfois les mots de recherche des photos : on remet ceux d'origine
  if (key === 'sections') r[key].forEach((s, i) => { if (s && !s.image_query) s.image_query = (data[key].find(x => x.heading === s.heading) || data[key][i])?.image_query || ''; });
  return { data: { ...data, [key]: r[key] }, fixes: Array.isArray(r.fixes) ? r.fixes.map(String) : [] };
}

// Vérification globale : titres, sous-titres et intertitres cohérents et sans doublon
export async function reviewStructure(o, book) {
  const s = { title: book.title, subtitle: book.subtitle, intro_title: book.intro_title, conclusion_title: book.conclusion_title, chapters: book.chapters.map(c => ({ title: c.title, headings: (c.sections || []).map(x => x.heading) })) };
  try {
    const r = await ask(`Tu es éditeur. Voici la structure complète de l'eBook (en ${LANGS[o.lang]}). Vérifie et corrige :
fautes, titres en double ou presque identiques, titres qui ne correspondent pas au sujet "${o.subject}", langue incorrecte, majuscules incohérentes.
Garde exactement le même nombre de chapitres et d'intertitres, dans le même ordre.
Renvoie la même structure JSON corrigée, avec en plus "fixes" (liste courte des corrections, vide si rien).
${JSON.stringify(s)}`, { json: true });
    if (!r?.chapters || r.chapters.length !== s.chapters.length) return { fixes: [] };
    for (const k of ['title', 'subtitle', 'intro_title', 'conclusion_title']) if (typeof r[k] === 'string' && r[k].trim()) book[k] = cleanText(r[k]);
    r.chapters.forEach((c, i) => {
      if (c.title) book.chapters[i].title = cleanText(c.title);
      (c.headings || []).forEach((h, j) => { if (h && book.chapters[i].sections?.[j]) book.chapters[i].sections[j].heading = cleanText(h); });
    });
    return { fixes: Array.isArray(r.fixes) ? r.fixes.map(String) : [] };
  } catch { return { fixes: [], failed: true }; }
}

// Relecture d'un livre déjà mis en page : une page à la fois, HTML conservé
export async function proofPage(items0, lang) {
  const masks = items0.map(maskImages), items = masks.map(m => m.html);
  const r = await ask(`Tu es correcteur professionnel. Voici les textes d'une page d'eBook (HTML), qui doivent être en ${LANGS[lang] || 'français'}.
Corrige : orthographe, grammaire, accords, ponctuation, mots dans une autre langue, répétitions, phrases confuses ou coupées.
Ne change pas le sens, ni le ton, ni la longueur. Garde exactement les mêmes balises HTML (<p>, <h2>, <h3>, <ul>, <li>, <b>, <i>, <div class="...">) et laisse chaque <figure data-k="…"></figure> telle quelle.
Renvoie un JSON : {"items":[...même nombre de textes, dans le même ordre...],"fixes":["courte liste des corrections, vide si rien"]}
${JSON.stringify({ items })}`, { json: true });
  if (!Array.isArray(r?.items) || r.items.length !== items.length) return { items: items0, fixes: [], failed: true };
  const txt = h => h.replace(/<[^>]+>/g, '').trim().length;
  const out = r.items.map((h, i) => { h = String(h || ''); const a = txt(items[i]), b = txt(h); const back = unmaskImages(h, masks[i].imgs); return back !== null && b >= a * 0.7 && b <= a * 1.35 ? back : items0[i]; });
  return { items: out, fixes: Array.isArray(r.fixes) ? r.fixes.map(String) : [] };
}

/* ---------- veille concurrentielle (recherche web) ---------- */
export const MARKETS = {
  fr: { name: 'France', flag: '🇫🇷', lang: 'fr', store: 'Amazon.fr (Kindle)', ol: 'fre' },
  de: { name: 'Allemagne', flag: '🇩🇪', lang: 'de', store: 'Amazon.de (Kindle)', ol: 'ger' },
  us: { name: 'États-Unis', flag: '🇺🇸', lang: 'en', store: 'Amazon.com (Kindle)', ol: 'eng' },
};

// Gemini + recherche Google, en 2 temps :
// 1) recherche web en texte libre (avec sources)  2) mise en forme JSON fiable (mode JSON)
export let lastWebError = '';
async function webSearchNotes(prompt, s) {
  const body = { contents: [{ role: 'user', parts: [{ text: prompt + '\n\nFais de vraies recherches sur le web. Donne des notes détaillées et factuelles en français, avec les titres de livres exacts, auteurs, prix, nombre d\'avis et rangs quand tu les trouves.' }] }], tools: [{ google_search: {} }], generationConfig: { temperature: 0.4 } };
  let r, lastErr = '', switched = false;
  for (let i = 0; i < 3; i++) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 120000);
    try { r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(s.geminiModel)}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': s.geminiKey }, body: JSON.stringify(body), signal: ctl.signal }); }
    catch (e) { lastErr = e.name === 'AbortError' ? 'la recherche a pris trop de temps' : e.message; r = null; }
    finally { clearTimeout(t); }
    if (r && r.status !== 429 && r.status < 500) break;
    if (r && r.status === 429) { let m = ''; try { m = (await r.clone().json()).error?.message || ''; } catch {} if (isNoQuota(m)) { if (!switched) { switched = true; try { await switchModel(s, 429, m); continue; } catch {} } lastErr = 'quota gratuit de la recherche Google épuisé pour aujourd\'hui'; r = null; break; } }
    if (r) { try { lastErr = r.status + ' ' + ((await r.clone().json()).error?.message || ''); } catch { lastErr = String(r.status); } }
    await sleep(5000 * (i + 1));
  }
  if (!r || !r.ok) {
    if (r) { try { lastErr = r.status + ' ' + ((await r.json()).error?.message || ''); } catch {} }
    return { text: '', sources: [], error: lastErr || 'erreur inconnue' };
  }
  const d = await r.json(), c = d.candidates?.[0] || {};
  const text = (c.content?.parts || []).map(p => p.text || '').join('').trim();
  const seen = new Set();
  const sources = (c.groundingMetadata?.groundingChunks || []).map(x => x.web).filter(Boolean)
    .map(w => ({ title: w.title || w.uri, uri: w.uri })).filter(x => !seen.has(x.title) && seen.add(x.title)).slice(0, 12);
  return { text, sources, error: text ? '' : 'réponse vide (' + (c.finishReason || 'sans raison') + ')' };
}

function unwrap(d, key) {
  if (Array.isArray(d)) d = d.length === 1 && typeof d[0] === 'object' ? d[0] : { [key]: d };
  if (d && typeof d === 'object' && !(key in d)) { const inner = Object.values(d).find(v => v && typeof v === 'object' && !Array.isArray(v) && key in v); if (inner) d = inner; }
  return d || {};
}

async function askWeb(prompt, format, key) {
  const s = getSettings();
  let notes = { text: '', sources: [], error: '' };
  if (s.provider === 'gemini') {
    if (!s.geminiKey) throw new Error('Ajoute ta clé IA dans Réglages.');
    notes = await webSearchNotes(prompt, s);
  } else notes.error = 'ton service IA ne fait pas de recherche web';
  lastWebError = notes.error;
  const base = notes.text
    ? `Voici des notes de recherche web récentes :\n"""${notes.text.slice(0, 30000)}"""\nÀ partir de ces notes (et de tes connaissances si une information manque), `
    : `Recherche web indisponible : base-toi sur tes connaissances, sans inventer de chiffres, et précise-le dans le résumé. `;
  const data = unwrap(await ask(`${base}réponds à cette demande :\n${prompt}\n\nRéponds en JSON exactement au format suivant :\n${format}`, { json: true }), key);
  if (!data[key] || (Array.isArray(data[key]) && !data[key].length)) {
    // 2e essai, plus strict
    const again = unwrap(await ask(`${base}${prompt}\nIMPORTANT : la clé "${key}" doit être remplie. Format JSON obligatoire :\n${format}`, { json: true }), key);
    if (again[key]) return { data: again, sources: notes.sources, web: !!notes.text, error: notes.error };
    throw new Error("L'IA n'a pas renvoyé de résultat exploitable. Réessaie, ou essaie un sujet plus précis.");
  }
  return { data, sources: notes.sources, web: !!notes.text, error: notes.error };
}

export async function analyzeNiche(niche, mk) {
  const m = MARKETS[mk];
  return askWeb(`Tu es expert en édition d'eBooks et en marketing (Kindle, Gumroad, boutiques en ligne). Fais une veille concurrentielle À JOUR (cherche sur le web, en priorité les meilleures ventes ${m.store} de 2025-2026) pour la niche « ${niche} », marché : ${m.name}.
Sois honnête : si la niche est saturée ou vend peu, dis-le. N'invente aucun chiffre : si tu ne sais pas, écris "inconnu".
Écris tout en français. 5 à 8 bestsellers, 4 sous-niches, 5 idées.`, `{"verdict":"bonne ou moyenne ou difficile","demand":7,"competition":5,"summary":"3-4 phrases","price_range":"ex. 2,99 € – 9,99 €",
"bestsellers":[{"title":"titre exact","author":"...","signal":"rang, nombre d'avis, prix… si connus","why":"pourquoi il se vend"}],
"subniches":[{"name":"...","why":"..."}],"reader_pains":["problèmes/attentes des lecteurs"],"complaints":["ce que les lecteurs reprochent aux livres existants"],
"gaps":["ce qui manque sur le marché"],"ideas":[{"title":"titre d'eBook original","angle":"ce qui le différencie","audience":"public"}]}
(demand et competition : notes de 0 à 10)`, 'summary');
}

export async function findNiches(mk, theme) {
  const m = MARKETS[mk];
  return askWeb(`Tu es expert en édition d'eBooks. Cherche sur le web les niches d'eBooks non-fiction qui se vendent bien EN CE MOMENT (2025-2026) sur ${m.store}, marché : ${m.name}${theme ? ', dans le domaine « ' + theme + ' »' : ''}.
Privilégie les niches avec une vraie demande et une concurrence encore raisonnable, faciles à traiter en 20-50 pages. N'invente aucun chiffre.
Écris en français. Donne 10 niches.`, `{"summary":"2 phrases","niches":[{"name":"niche précise","demand":7,"competition":5,"why":"preuve ou signal de demande","example":"un titre qui marche (si connu)"}]}
(demand et competition : notes de 0 à 10)`, 'niches');
}

export async function inspireFrom(book, extra, mk, lang = MARKETS[mk].lang) {
  const m = MARKETS[mk];
  return ask(`Tu es éditeur. Analyse ce livre concurrent pour en tirer des leçons, PAS pour le copier.
Livre : ${JSON.stringify(book)}
${extra ? 'Informations fournies par l\'utilisateur (sommaire, description, avis ou extraits) :\n"""' + extra.slice(0, 12000) + '"""' : ''}
Marché : ${m.name}. Objectif : créer un eBook 100 % ORIGINAL qui fait mieux : autre angle, autre structure, autres exemples, autres mots.
Interdit : reprendre ou traduire des phrases, des titres de chapitres, des listes ou des exemples du livre analysé.
Notre livre sera écrit en ${LANGS[lang]}. ${localRule(lang)}${lang !== m.lang ? ' Adapte l\'idée à ces lecteurs : dis dans "original_angle" ce qui change par rapport au marché d\'origine.' : ''}
Écris en français. JSON :
{"audience":"public visé","promise":"promesse principale du livre analysé","why_it_sells":["..."],"weaknesses":["points faibles / reproches"],
"original_angle":"notre angle différent",
"new_title":"titre original (en ${LANGS[lang]})","new_subtitle":"...",
"chapter_plan":["thème de chapitre 1 (original)","..."],
"intro_dir":"consignes pour l'intro","chapter_dir":"consignes pour les chapitres","conclusion_dir":"consignes pour la conclusion"}`, { json: true });
}

/* ---------- contrôle d'originalité ---------- */
const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
export function shingles(text, n = 7) { const w = norm(text), s = new Set(); for (let i = 0; i + n <= w.length; i++) s.add(w.slice(i, i + n).join(' ')); return s; }
export function overlap(text, srcSet, n = 7) { const w = norm(text); if (w.length < n) return 0; let hit = 0, tot = 0; for (let i = 0; i + n <= w.length; i++) { tot++; if (srcSet.has(w.slice(i, i + n).join(' '))) hit++; } return tot ? hit / tot : 0; }

// Mots de recherche de photos pour un livre déjà écrit (un seul appel à l'IA)
export async function imageQueries(title, items) {
  const r = await ask(`Voici les parties d'un eBook intitulé "${title}". Pour CHAQUE ligne, donne des recherches de photo EN ANGLAIS, de la plus précise à la plus générale, séparées par des virgules, 1 à 3 mots simples chacune (ex : "fried chicken wings, fried chicken, chicken") qui illustrent cette partie (objets, lieux, scènes concrètes, sans personnes reconnaissables ; mots sans double sens, ex. "kitchen sponge" et pas "sponge" ; la dernière recherche reste dans le thème du livre).
Donne aussi "cover" : la même chose pour le sujet du livre entier.
JSON : {"cover":"...","items":["une chaîne par ligne, même ordre, exactement ${items.length}"]}
${JSON.stringify(items)}`, { json: true });
  return { cover: String(r?.cover || ''), items: items.map((_, i) => String(r?.items?.[i] || '')) };
}

// Traduit une liste de textes ; renvoie une liste de même longueur, dans le même ordre
export async function translateItems(items, { from, to, adapt, title }) {
  const r = await ask(`Tu es traducteur littéraire professionnel, de langue maternelle : ${LANGS[to]}. Traduis ces passages de l'eBook "${title}" de ${LANGS[from] || 'la langue d\'origine'} vers : ${LANGS[to]}.
Le résultat doit se lire comme un livre écrit directement dans cette langue : naturel, fluide, jamais mot à mot. Garde le sens, le ton et la longueur. N'ajoute rien, ne résume rien, ne laisse rien dans la langue d'origine. Les titres doivent rester courts et accrocheurs.
${adapt ? localRule(to) + ' Convertis les mesures et les températures avec des valeurs justes et arrondies.' : 'Garde les mesures, monnaies et noms d\'origine.'}
Garde exactement les balises HTML présentes, et laisse chaque <figure data-k="…"></figure> telle quelle. N'ajoute pas de balise ni de markdown.
JSON : {"items":["exactement ${items.length} textes, dans le même ordre"]}
${JSON.stringify({ items })}`, { json: true });
  return Array.isArray(r) ? r : r?.items;
}

export async function rewriteOriginal(paragraph, lang) {
  const r = await ask(`Ce paragraphe ressemble trop à un livre existant. Réécris-le ENTIÈREMENT avec tes propres mots, une autre formulation et, si possible, un autre exemple, en gardant l'idée utile. Langue : ${LANGS[lang]}. Même longueur environ. Réponds seulement avec le nouveau paragraphe, sans guillemets.
Paragraphe : ${paragraph}`);
  return cleanText(r);
}
