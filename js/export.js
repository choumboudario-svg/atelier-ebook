import { renderPage, W, H, L, esc } from './layout.js';
import { theme } from './themes.js';

const slug = s => (s || 'ebook').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 60) || 'ebook';
export function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

async function withOffscreen(project, fn) {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-20000px;top:0;width:' + W + 'px';
  document.body.appendChild(host);
  try { await document.fonts.ready; return await fn(host); } finally { host.remove(); }
}

async function pageCanvas(host, project, i, scale = 2) {
  host.innerHTML = '';
  const el = renderPage(project.pages[i], project, i);
  el.style.boxShadow = 'none';
  host.appendChild(el);
  await waitImages(el);
  return html2canvas(el, { scale, useCORS: true, backgroundColor: null, logging: false, width: W, height: H });
}

function waitImages(root) {
  const urls = [];
  root.querySelectorAll('*').forEach(n => { const m = /url\("?(.*?)"?\)/.exec(n.style.backgroundImage || ''); if (m && m[1]) urls.push(m[1]); });
  return Promise.all(urls.map(u => new Promise(r => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = i.onerror = r; i.src = u; setTimeout(r, 15000); })));
}

export async function exportPDF(project, onProgress = () => {}) {
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ unit: 'pt', format: [W, H], orientation: 'portrait', compress: true });
  await withOffscreen(project, async host => {
    for (let i = 0; i < project.pages.length; i++) {
      onProgress(i + 1, project.pages.length);
      const c = await pageCanvas(host, project, i, 2);
      if (i > 0) pdf.addPage([W, H], 'portrait');
      pdf.addImage(c.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, W, H, undefined, 'FAST');
    }
  });
  pdf.setProperties({ title: project.title, author: project.author || '' });
  download(pdf.output('blob'), slug(project.title) + '.pdf');
}

export async function exportPNG(project, index) {
  await withOffscreen(project, async host => {
    const c = await pageCanvas(host, project, index, 2);
    download(await new Promise(r => c.toBlob(r, 'image/png')), `${slug(project.title)}-page-${index + 1}.png`);
  });
}

export async function exportAllPNG(project, onProgress = () => {}) {
  const zip = new JSZip();
  await withOffscreen(project, async host => {
    for (let i = 0; i < project.pages.length; i++) {
      onProgress(i + 1, project.pages.length);
      const c = await pageCanvas(host, project, i, 2);
      zip.file(`page-${String(i + 1).padStart(3, '0')}.png`, await new Promise(r => c.toBlob(r, 'image/png')));
    }
  });
  download(await zip.generateAsync({ type: 'blob' }), slug(project.title) + '-pages.zip');
}

/* ---------- maquette 3D du livre ---------- */
export async function exportMockup(project) {
  await withOffscreen(project, async host => {
    const cover = await pageCanvas(host, project, 0, 1.6);
    const cw = 600, ch = 849, Wc = 1600, Hc = 1200;
    const c = document.createElement('canvas'); c.width = Wc; c.height = Hc;
    const g = c.getContext('2d');
    const bg = g.createRadialGradient(Wc / 2, Hc / 2, 100, Wc / 2, Hc / 2, 900);
    bg.addColorStop(0, '#f4f4f2'); bg.addColorStop(1, '#c9cbc8'); g.fillStyle = bg; g.fillRect(0, 0, Wc, Hc);
    const x0 = 520, y0 = 175;
    // ombre portée
    g.save(); g.filter = 'blur(28px)'; g.fillStyle = 'rgba(0,0,0,.35)';
    g.beginPath(); g.moveTo(x0 + 40, y0 + ch + 10); g.lineTo(x0 + cw + 120, y0 + ch - 20); g.lineTo(x0 + cw + 60, y0 + ch + 60); g.lineTo(x0, y0 + ch + 70); g.fill(); g.restore();
    // tranche des pages (à droite)
    for (let k = 0; k < 26; k++) { g.fillStyle = k % 2 ? '#f1efe9' : '#e3e0d8'; g.fillRect(x0 + cw - 30 + k, y0 + 18 + k * 0.4, 2, ch - 28 - k * 0.8); }
    // couverture en légère perspective
    const step = 2;
    for (let x = 0; x < cw; x += step) {
      const k = x / cw, shrink = 18 * k;
      g.drawImage(cover, x * cover.width / cw, 0, step * cover.width / cw, cover.height, x0 + x, y0 + shrink, step + 0.6, ch - shrink * 2);
    }
    // dos + reflets
    const sp = g.createLinearGradient(x0, 0, x0 + 40, 0);
    sp.addColorStop(0, 'rgba(0,0,0,.45)'); sp.addColorStop(0.35, 'rgba(255,255,255,.18)'); sp.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = sp; g.fillRect(x0, y0, 40, ch);
    const gl = g.createLinearGradient(x0, y0, x0 + cw, y0 + ch);
    gl.addColorStop(0, 'rgba(255,255,255,.16)'); gl.addColorStop(0.5, 'rgba(255,255,255,0)'); gl.addColorStop(1, 'rgba(0,0,0,.12)');
    g.fillStyle = gl; g.fillRect(x0, y0, cw, ch);
    download(await new Promise(r => c.toBlob(r, 'image/png')), slug(project.title) + '-maquette.png');
  });
}

/* ---------- EPUB 3 ---------- */
function toXhtml(html) {
  const d = document.createElement('div'); d.innerHTML = html;
  d.querySelectorAll('[style],[class],[contenteditable]').forEach(n => { n.removeAttribute('style'); n.removeAttribute('contenteditable'); if (n.className !== 'cont') n.removeAttribute('class'); });
  const s = new XMLSerializer();
  return Array.from(d.childNodes).map(n => n.nodeType === 3 ? (n.textContent.trim() ? `<p>${esc(n.textContent)}</p>` : '') : s.serializeToString(n).replace(/ xmlns="[^"]*"/g, '')).join('\n');
}
const xdoc = (title, body, lang) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${lang}" lang="${lang}">
<head><meta charset="UTF-8"/><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>
${body}
</body></html>`;

export async function exportEPUB(project, onProgress = () => {}) {
  const zip = new JSZip(), lab = L(project), t = theme(project.theme), lang = project.lang || 'fr';
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml', `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`);
  zip.file('OEBPS/style.css', `body{font-family:serif;line-height:1.55;margin:0 4%}h1,h2,h3{font-family:sans-serif;color:${t.accent}}p{text-align:justify;margin:0 0 .8em}p.cont{text-indent:0}img{max-width:100%;height:auto;display:block;margin:1em auto}.cover{margin:0;padding:0;text-align:center}.cover img{max-height:100%;margin:0}.num{text-transform:uppercase;letter-spacing:2px;font-size:.85em;color:${t.accent}}`);
  const manifest = [], spine = [], nav = [];
  let imgN = 0;
  async function addImage(src) {
    try {
      const b = await (await fetch(src, { mode: 'cors' })).blob();
      const ext = /png/.test(b.type) ? 'png' : 'jpg', name = `img${++imgN}.${ext}`;
      zip.file('OEBPS/' + name, b); manifest.push(`<item id="i${imgN}" href="${name}" media-type="image/${ext === 'png' ? 'png' : 'jpeg'}"/>`);
      return name;
    } catch { return null; }
  }
  // couverture = image rendue de la page 1
  await withOffscreen(project, async host => {
    const c = await pageCanvas(host, project, 0, 1.6);
    zip.file('OEBPS/cover.jpg', c.toDataURL('image/jpeg', 0.9).split(',')[1], { base64: true });
  });
  manifest.push('<item id="cover-img" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/>');
  zip.file('OEBPS/cover.xhtml', xdoc(project.title, '<div class="cover"><img src="cover.jpg" alt="cover"/></div>', lang));
  manifest.push('<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>'); spine.push('<itemref idref="cover"/>');

  // images placées dans le texte : on les sort en fichiers (les liseuses n'aiment pas les images intégrées)
  const inlineImgs = async html => {
    let out = html;
    for (const m of [...String(html).matchAll(/<img\b[^>]*src="([^"]+)"[^>]*>/gi)]) {
      let name = null, src = m[1];
      if (src.startsWith('data:image/')) {
        const ext = /^data:image\/png/.test(src) ? 'png' : 'jpg'; name = `img${++imgN}.${ext}`;
        zip.file('OEBPS/' + name, src.split(',')[1], { base64: true }); manifest.push(`<item id="i${imgN}" href="${name}" media-type="image/${ext === 'png' ? 'png' : 'jpeg'}"/>`);
      } else name = await addImage(src);
      out = out.replace(m[0], name ? `<img src="${name}" alt=""/>` : '');
    }
    return out;
  };
  let file = null, fn = 0;
  const flush = () => { if (!file) return; const id = 's' + fn; zip.file(`OEBPS/${id}.xhtml`, xdoc(file.title, file.body.join('\n'), lang)); manifest.push(`<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml"/>`); spine.push(`<itemref idref="${id}"/>`); nav.push(`<li><a href="${id}.xhtml">${esc(file.title)}</a></li>`); file = null; };
  const start = title => { flush(); fn++; file = { title, body: [] }; };

  for (let i = 1; i < project.pages.length; i++) {
    onProgress(i, project.pages.length);
    const p = project.pages[i];
    if (p.role === 'toc') continue;
    const els = p.els.filter(e => e.role !== 'pagenum' && e.role !== 'toc').sort((a, b) => a.y - b.y || a.x - b.x);
    if (p.role === 'chapter') {
      const num = els.find(e => e.role === 'chapnum'), tt = els.find(e => e.role === 'chaptitle');
      const title = [num, tt].filter(Boolean).map(e => e.html.replace(/<[^>]+>/g, '')).join(' — ') || 'Chapitre';
      start(title);
      for (const e of els) {
        if (e.type === 'image') { const n = await addImage(e.src); if (n) file.body.push(`<img src="${n}" alt=""/>`); }
        else if (e.role === 'chapnum') file.body.push(`<p class="num">${toXhtml(e.html).replace(/<\/?p>/g, '')}</p>`);
        else if (e.role === 'chaptitle') file.body.push(`<h1>${toXhtml(e.html).replace(/<\/?p>/g, '')}</h1>`);
        else if (e.type === 'text') file.body.push(toXhtml(await inlineImgs(e.html)));
      }
      continue;
    }
    const h = els.find(e => e.type === 'text');
    const m = h && /^\s*<h2[^>]*>(.*?)<\/h2>/i.exec(h.html);
    if (!file || m || (p.role === 'credits' && !file.credits)) {
      start(m ? m[1].replace(/<[^>]+>/g, '') : (p.role === 'credits' ? lab.credits : project.title));
      if (p.role === 'credits') file.credits = true;
    }
    for (const e of els) {
      if (e.type === 'image') { const n = await addImage(e.src); if (n) file.body.push(`<img src="${n}" alt=""/>`); }
      else if (e.type === 'text') file.body.push(toXhtml(await inlineImgs(e.html)));
    }
  }
  flush();
  zip.file('OEBPS/nav.xhtml', xdoc(lab.toc, `<nav epub:type="toc" id="toc"><h1>${esc(lab.toc)}</h1><ol>${nav.join('')}</ol></nav>`, lang));
  manifest.push('<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>', '<item id="css" href="style.css" media-type="text/css"/>');
  const uuid = 'urn:uuid:' + (crypto.randomUUID ? crypto.randomUUID() : project.id);
  zip.file('OEBPS/content.opf', `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="${lang}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="uid">${uuid}</dc:identifier><dc:title>${esc(project.title)}</dc:title><dc:language>${lang}</dc:language>
<dc:creator>${esc(project.author || 'Auteur')}</dc:creator><meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</meta>
<meta name="cover" content="cover-img"/>
</metadata>
<manifest>${manifest.join('\n')}</manifest>
<spine>${spine.join('\n')}</spine>
</package>`);
  download(await zip.generateAsync({ type: 'blob', mimeType: 'application/epub+zip' }), slug(project.title) + '.epub');
}

export function exportJSON(project) {
  download(new Blob([JSON.stringify(project)], { type: 'application/json' }), slug(project.title) + '.atelier.json');
}
