// Calculs du tableau de bord, sans affichage. null = donnée inconnue : on ne la remplace jamais par zéro.
const TZ = 'Europe/Paris', H = 36e5;
const fJour = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const fHeure = new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' });
export const jour = d => fJour.format(new Date(d));
export const heure = d => parseInt(fHeure.format(new Date(d)), 10);
export const recule = (j, n) => new Date(Date.parse(j + 'T12:00:00Z') - n * 24 * H).toISOString().slice(0, 10);
export const div = (a, b) => a == null || !b ? null : a / b;
const som = (l, k) => l.reduce((a, x) => a + (x[k] || 0), 0);
const NON_PAYE = ['PENDING', 'VOIDED', 'EXPIRED'];
export const payee = o => !NON_PAYE.includes(o.paiement);

function bilan(cmd, vis, pubs, tva) {
  const b = { ca: null, nb: null, panier: null, benef: null, complet: true, v: null, fr: null, conv: null, etapes: null, dep: null, roas: null, pubs };
  if (cmd) { b.ca = som(cmd, 'total'); b.nb = cmd.length; b.panier = div(b.ca, b.nb); b.complet = cmd.every(o => o.coutComplet); }
  if (vis) {
    b.etapes = ['v', 'panier', 'paiement', 'achat'].map(k => som(vis, k)); b.v = b.etapes[0]; b.conv = div(b.etapes[3], b.v);
    b.fr = vis.length && vis.every(x => x.fr != null) ? som(vis, 'fr') : null;
  }
  if (pubs) { b.dep = som(pubs, 'dep'); b.roas = div(som(pubs, 'ca'), b.dep); }
  if (cmd) b.benef = b.ca / (1 + tva / 100) - som(cmd, 'cout') - (b.dep || 0);
  return b;
}

export function periode(d, n) {
  const cmd = d.commandes?.filter(payee) ?? null, tva = d.reglages.tva;
  if (n === 1) {
    const hier = recule(d.auj, 1), limite = Date.parse(d.releve) - 24 * H, maint = heure(d.releve);
    const dj = d.jours?.find(x => x.j === d.auj);
    const h = (j, max) => d.heures?.filter(x => jour(x.t) === j && Date.parse(x.t) <= max) ?? null;
    const c1 = cmd?.filter(o => o.jour === d.auj) ?? null, c0 = cmd?.filter(o => o.jour === hier && Date.parse(o.date) <= limite) ?? null;
    const v1 = h(d.auj, Date.parse(d.releve)), v0 = h(hier, limite), p1 = d.pubs?.filter(x => x.j === d.auj) ?? null;
    const cur = bilan(c1, v1 ?? (dj ? [dj] : null), p1, tva), prec = bilan(c0, v0, null, tva);
    cur.fr = dj?.fr ?? null;
    if (d.pubs) prec.benef = null; // la dépense pub n'est connue que par journée entière
    const serie = Array.from({ length: 24 }, (_, i) => {
      const futur = i > maint, c = c1?.filter(o => heure(o.date) === i), v = v1?.filter(x => heure(x.t) === i);
      const cp = cmd?.filter(o => o.jour === hier && heure(o.date) === i), vp = d.heures?.filter(x => jour(x.t) === hier && heure(x.t) === i);
      return { court: i + ' h', long: `Aujourd'hui, ${i} h à ${i + 1} h`, futur, ...bilan(futur || !c ? null : c, futur || !v ? null : v, null, tva), avant: { ca: cp ? som(cp, 'total') : null, v: vp ? som(vp, 'v') : null } };
    });
    if (d.pubs) serie.forEach(s => { s.benef = null; });
    return { cur, prec, serie, contre: 'hier à la même heure', cmd: c1, avantLib: 'La veille' };
  }
  const tranche = debut => {
    const js = Array.from({ length: n }, (_, i) => recule(d.auj, debut + n - 1 - i)), S = new Set(js);
    const c = cmd?.filter(o => S.has(o.jour)) ?? null, v = d.jours?.filter(x => S.has(x.j)) ?? null, p = d.pubs?.filter(x => S.has(x.j)) ?? null;
    return { js, c, v, p, b: bilan(c, v, p, tva) };
  };
  const a = tranche(0), z = tranche(n);
  const point = (t, j) => bilan(t.c?.filter(o => o.jour === j) ?? null, t.v?.filter(x => x.j === j) ?? null, t.p?.filter(x => x.j === j) ?? null, tva);
  const dt = (j, o) => new Date(j + 'T12:00:00Z').toLocaleDateString('fr-FR', { timeZone: 'UTC', ...o });
  const serie = a.js.map((j, i) => { const q = point(z, z.js[i]); return { court: dt(j, { day: '2-digit', month: '2-digit' }), long: dt(j, { weekday: 'long', day: 'numeric', month: 'long' }), ...point(a, j), avant: { ca: q.ca, v: q.v } }; });
  return { cur: a.b, prec: z.b, serie, contre: `les ${n} jours d'avant`, cmd: a.c, avantLib: `${n} jours plus tôt` };
}

export function parPub(pubs, r) {
  const m = new Map();
  for (const x of pubs || []) {
    const a = m.get(x.id) || { id: x.id, nom: x.nom, dep: 0, vues: 0, clics: 0, panier: 0, achat: 0, ca: 0 };
    for (const k of ['dep', 'vues', 'clics', 'panier', 'achat', 'ca']) a[k] += x[k];
    m.set(x.id, a);
  }
  return [...m.values()].map(a => ({ ...a, cpc: div(a.dep, a.clics), ctr: div(a.clics, a.vues), roas: div(a.ca, a.dep), verdict: verdict(a, r) })).sort((a, b) => b.dep - a.dep);
}
function verdict(a, r) {
  const roas = div(a.ca, a.dep), cpc = div(a.dep, a.clics);
  if (!a.dep) return ['neutre', 'Pas diffusée'];
  if (r.coupe != null && !a.achat && a.dep >= r.coupe) return ['mal', 'À revoir'];
  if (r.equilibre != null && roas >= r.equilibre + 1) return ['bien', 'Rentable'];
  if (r.equilibre != null && roas >= r.equilibre) return ['neutre', "À l'équilibre"];
  if (r.coupe != null && !a.achat && a.dep < r.coupe / 2) return ['neutre', 'Trop tôt'];
  if (r.cpcMax != null && cpc != null && cpc > r.cpcMax) return ['attention', 'Clic trop cher'];
  if (a.achat && r.equilibre != null) return ['attention', "Sous l'équilibre"];
  return ['neutre', 'À suivre'];
}

export function actions(d, maintenant = Date.now()) {
  const l = [], s = n => n > 1 ? 's' : '';
  const age = (maintenant - Date.parse(d.releve)) / H;
  if (age > 3) l.push(['attention', `Relevé vieux de ${Math.floor(age)} heures`, "Appuie sur Actualiser. Si rien ne change, l'actualisation automatique est arrêtée."]);
  if (d.manque?.length) l.push(['attention', 'Données non lues cette fois', d.manque.join(', ')]);
  const q = som(d.achats || [], 'q');
  if (q) l.push(['mal', `${q} article${s(q)} à acheter`, `Pour ${d.aTraiter.length} commande${s(d.aTraiter.length)} à expédier`, 'achats']);
  const tard = (d.aTraiter || []).filter(o => maintenant - Date.parse(o.date) > 48 * H);
  if (tard.length) l.push(['mal', `${tard.length} commande${s(tard.length)} en attente depuis plus de 2 jours`, tard.map(o => o.n).join(', '), 'commandes']);
  const couper = parPub(d.pubs, d.reglages).filter(a => a.verdict[1] === 'À revoir');
  if (couper.length) l.push(['mal', `${couper.length} pub${s(couper.length)} sans achat à revoir`, couper.map(a => a.nom).join(', '), 'pubs']);
  const bas = (d.stocks || []).filter(x => x.alerte);
  if (bas.length) l.push(['attention', `${bas.length} stock${s(bas.length)} bas`, bas.map(x => `${x.p}${x.v ? ' ' + x.v : ''} (${x.q})`).join(', '), 'stocks']);
  return l;
}

export function produits(cmd) {
  const m = new Map();
  for (const o of cmd || []) for (const a of o.art) { const x = m.get(a.p) || { p: a.p, q: 0, ca: 0 }; x.q += a.q; x.ca += a.ca; m.set(a.p, x); }
  return [...m.values()].sort((a, b) => b.ca - a.ca || b.q - a.q);
}

// Google publie ses chiffres avec environ 2 jours de retard : on compte à partir du dernier jour connu, et « Aujourd'hui » montre 7 jours.
export function google(d, n) {
  if (!d.google) return null;
  const p = n === 30 ? 30 : 7, fin = d.google.jours.reduce((a, x) => x.j > a ? x.j : a, '') || recule(d.auj, 2);
  const t = debut => {
    const S = new Set(Array.from({ length: p }, (_, i) => recule(fin, debut + i))), l = d.google.jours.filter(x => S.has(x.j)), vues = som(l, 'vues');
    return { clics: som(l, 'clics'), vues, pos: vues ? l.reduce((a, x) => a + x.pos * x.vues, 0) / vues : null };
  };
  return { p, fin, cur: t(0), prec: t(p), mots: d.google.mots?.[p] ?? null };
}
