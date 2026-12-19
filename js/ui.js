export function toast(msg, err = false) {
  const t = document.createElement('div'); t.textContent = msg; if (err) t.className = 'err';
  document.getElementById('toast').appendChild(t);
  setTimeout(() => t.remove(), err ? 6500 : 3200);
}
export function busy(msg) {
  const bg = document.createElement('div'); bg.className = 'modalbg'; bg.style.zIndex = 90;
  bg.innerHTML = `<div class="card" style="min-width:300px;text-align:center"><div style="font-size:34px" class="spin">⏳</div><p id="bmsg" style="font-weight:700">${msg}</p></div>`;
  document.body.appendChild(bg);
  const done = () => bg.remove();
  done.set = m => { const p = bg.querySelector('#bmsg'); if (p) p.textContent = m; };
  return done;
}
