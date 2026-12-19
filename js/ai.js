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

async function pickGeminiModel(key) {
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } });
  if (!r.ok) return null;
  const d = await r.json();
  const ok = (d.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map(m => m.name.replace('models/', ''))
    .filter(n => /flash/.test(n) && !/image|tts|audio|live|thinking|exp|lite|preview/.test(n));
  ok.sort().reverse();
  return ok[0] || null;
}

async function gemini(prompt, json, s, retry = 0) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(s.geminiModel)}:generateContent`;
  const body = { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.85 } };
  if (json) body.generationConfig.responseMimeType = 'application/json';
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': s.geminiKey }, body: JSON.stringify(body) });
  if (r.status === 404 && retry < 1) {
    const m = await pickGeminiModel(s.geminiKey);
    if (m && m !== s.geminiModel) { s.geminiModel = m; setSettings(s); return gemini(prompt, json, s, retry + 1); }
  }
  if ((r.status === 429 || r.status >= 500) && retry < 4) { await sleep(4000 * (retry + 1)); return gemini(prompt, json, s, retry + 1); }
  if (!r.ok) {
    let msg = ''; try { msg = (await r.json()).error.message; } catch {}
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
Nombre de chapitres : exactement ${o.chapters}.
${o.chapterDir ? 'Consignes pour les chapitres : ' + o.chapterDir : ''}
Donne aussi pour la couverture et chaque chapitre une courte recherche de photo EN ANGLAIS (2 à 4 mots concrets décrivant des objets, des lieux ou des paysages, sans personnes, ex. "champagne glasses fireworks").
JSON : {"title":"titre accrocheur","subtitle":"sous-titre qui promet un résultat","cover_query":"...","intro_title":"...","chapters":[{"title":"...","summary":"de quoi parle le chapitre","image_query":"..."}],"conclusion_title":"..."}`, { json: true });
}

const STYLE = o => `Langue : ${LANGS[o.lang]}. Ton : ${o.tone}. ${o.audience ? 'Public : ' + o.audience + '.' : ''}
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
JSON : {"sections":[{"heading":"intertitre","paragraphs":["...","..."]}]}`, { json: true });
}

export async function writeConclusion(o, outline) {
  return ask(`Tu écris la conclusion de l'eBook "${outline.title}". Titre : "${outline.conclusion_title}".
${STYLE(o)} Environ ${Math.round(o.words * 0.5)} mots.
${o.conclusionDir ? 'Consignes importantes : ' + o.conclusionDir : ''}
JSON : {"paragraphs":["...","..."]}`, { json: true });
}

export async function rewrite(text, mode, lang = 'fr') {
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
Garde exactement la même structure HTML (balises <p>, <h2>, <h3>, <ul>, <li>, <b>, <i>). Réponds uniquement avec le HTML, sans explication.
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
export const cleanSections = d => ({ ...d, sections: (d.sections || []).map(s => ({ heading: cleanText(s.heading), paragraphs: dedupe(cleanList(s.paragraphs)) })).filter(s => s.paragraphs.length) });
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
export async function proofPage(items, lang) {
  const r = await ask(`Tu es correcteur professionnel. Voici les textes d'une page d'eBook (HTML), qui doivent être en ${LANGS[lang] || 'français'}.
Corrige : orthographe, grammaire, accords, ponctuation, mots dans une autre langue, répétitions, phrases confuses ou coupées.
Ne change pas le sens, ni le ton, ni la longueur. Garde exactement les mêmes balises HTML (<p>, <h2>, <h3>, <ul>, <li>, <b>, <i>, <div class="...">).
Renvoie un JSON : {"items":[...même nombre de textes, dans le même ordre...],"fixes":["courte liste des corrections, vide si rien"]}
${JSON.stringify({ items })}`, { json: true });
  if (!Array.isArray(r?.items) || r.items.length !== items.length) return { items, fixes: [], failed: true };
  const txt = h => h.replace(/<[^>]+>/g, '').trim().length;
  const out = r.items.map((h, i) => { h = String(h || ''); const a = txt(items[i]), b = txt(h); return b >= a * 0.7 && b <= a * 1.35 ? h : items[i]; });
  return { items: out, fixes: Array.isArray(r.fixes) ? r.fixes.map(String) : [] };
}
