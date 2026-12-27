// Petits graphiques en SVG, sans bibliothèque.
const NS = 'http://www.w3.org/2000/svg';
const s = (t, a = {}, txt) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); if (txt != null) e.textContent = txt; return e; };
const h = (t, txt, c) => { const e = document.createElement(t); if (txt != null) e.textContent = txt; if (c) e.className = c; return e; };

function echelle(max, entier) {
  if (!(max > 0)) return [0];
  const brut = max / 3, p = 10 ** Math.floor(Math.log10(brut));
  let pas = [1, 2, 5, 10].map(m => m * p).find(x => x >= brut); if (entier) pas = Math.max(1, Math.round(pas));
  const t = []; for (let v = 0; v < max + pas; v += pas) t.push(+v.toFixed(6)); return t;
}

export function mini(vals) {
  const v = vals.filter(x => x != null); if (v.length < 2 || !v.some(x => x)) return null;
  const min = Math.min(0, ...v), max = Math.max(...v), W = 100, HT = 28, e = max - min || 1;
  const pts = v.map((x, i) => [3 + i * (W - 6) / (v.length - 1), HT - 4 - (x - min) * (HT - 8) / e]);
  const g = s('svg', { viewBox: `0 0 ${W} ${HT}`, class: 'mini', 'aria-hidden': 'true' });
  g.append(s('polyline', { points: pts.map(p => p.map(n => n.toFixed(1)).join()).join(' '), class: 'mini-l' }), s('circle', { cx: pts.at(-1)[0], cy: pts.at(-1)[1], r: 2.5, class: 'mini-p' }));
  return g;
}

export function colonnes({ nom, points, cle, format, axe, entier, avantLib, vide }) {
  const box = h('div', null, 'plot'), bulle = h('div', null, 'bulle'), svgH = 210, G = { g: 46, d: 8, h: 12, b: 26 };
  bulle.hidden = true; let sel = -1, geo = null;
  const total = points.reduce((a, p) => a + (p[cle] || 0), 0);
  const dessine = () => {
    const W = Math.round(box.clientWidth); if (!W) return;
    box.querySelector('svg')?.remove();
    const g = s('svg', { width: W, height: svgH, viewBox: `0 0 ${W} ${svgH}`, tabindex: 0, role: 'img', 'aria-label': `${nom}, total ${format(total)}. Flèches gauche et droite pour lire chaque colonne.` });
    const t = echelle(Math.max(...points.map(p => p[cle] || 0)), entier), haut = t.at(-1) || 1, base = svgH - G.b, y = v => base - v / haut * (base - G.h);
    for (const v of t) { g.append(s('line', { x1: G.g, x2: W - G.d, y1: y(v), y2: y(v), class: v ? 'grille' : 'base' })); g.append(s('text', { x: G.g - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'tic' }, axe(v))); }
    const pas = (W - G.g - G.d) / points.length, l = Math.min(24, Math.max(3, pas - (pas > 14 ? pas * .35 : 2)));
    const survol = s('rect', { y: G.h, height: base - G.h, width: pas, class: 'survol' }); g.append(survol);
    const saut = Math.ceil(points.length / Math.max(2, Math.floor((W - G.g) / 58)));
    const barres = points.map((p, i) => {
      const x = G.g + i * pas + (pas - l) / 2, v = p[cle];
      if ((points.length - 1 - i) % saut === 0) g.append(s('text', { x: x + l / 2, y: svgH - 7, 'text-anchor': i === points.length - 1 && pas < 40 ? 'end' : 'middle', ...(i === points.length - 1 && pas < 40 && { dx: pas / 2 }), class: 'tic' }, p.court));
      if (!v || v < 0) return null;
      const r = Math.min(4, l / 2, base - y(v)), b = s('path', { d: `M${x},${base}V${y(v) + r}q0,${-r} ${r},${-r}H${x + l - r}q${r},0 ${r},${r}V${base}Z`, class: 'barre' });
      g.append(b); return b;
    });
    geo = { W, pas, y, barres, survol };
    g.addEventListener('pointermove', e => montre(Math.floor((e.clientX - g.getBoundingClientRect().left - G.g) / pas)));
    g.addEventListener('pointerdown', e => montre(Math.floor((e.clientX - g.getBoundingClientRect().left - G.g) / pas)));
    g.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') cache(); });
    g.addEventListener('focus', () => { if (g.matches(':focus-visible') && sel < 0) montre(dernier()); });
    g.addEventListener('blur', cache);
    g.addEventListener('keydown', e => {
      const k = { ArrowLeft: sel - 1, ArrowRight: sel + 1, Home: 0, End: dernier() }[e.key];
      if (e.key === 'Escape') cache(); else if (k != null) { e.preventDefault(); montre(Math.max(0, Math.min(dernier(), k))); }
    });
    box.prepend(g); if (sel >= 0) montre(sel);
  };
  const dernier = () => { const i = points.findIndex(p => p.futur); return i < 0 ? points.length - 1 : i - 1; };
  const cache = () => { sel = -1; bulle.hidden = true; geo?.barres.forEach(b => b?.classList.remove('vif')); geo?.survol.classList.remove('on'); };
  const montre = i => {
    if (!points[i] || points[i].futur) return cache();
    sel = i; const p = points[i]; geo.barres.forEach((b, k) => b?.classList.toggle('vif', k === i));
    geo.survol.setAttribute('x', G.g + i * geo.pas); geo.survol.classList.add('on');
    bulle.replaceChildren(h('strong', p[cle] == null ? '–' : format(p[cle])), h('span', p.long));
    if (p.avant?.[cle] != null) bulle.append(h('span', `${avantLib} : ${format(p.avant[cle])}`));
    bulle.hidden = false;
    const L = bulle.offsetWidth, c = G.g + (i + .5) * geo.pas;
    bulle.style.left = Math.max(0, Math.min(geo.W - L, c + 12 + L > geo.W ? c - L - 12 : c + 12)) + 'px';
  };
  box.append(bulle); if (!total) box.append(h('p', points.every(p => p[cle] == null) ? 'Non disponible sur ce relevé.' : vide, 'plot-vide'));
  new ResizeObserver(dessine).observe(box);
  return box;
}
