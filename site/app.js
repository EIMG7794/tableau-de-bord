import { periode, parPub, actions, produits, div, google } from './calcul.js';
import { mini, colonnes } from './graph.js';
const $ = i => document.getElementById(i);
const nf = (o = {}) => new Intl.NumberFormat('fr-FR', o), N = nf(), N1 = nf({ maximumFractionDigits: 1 }), N2 = nf({ minimumFractionDigits: 2, maximumFractionDigits: 2 });
const E = nf({ style: 'currency', currency: 'EUR' }), E0 = nf({ style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const ou = (v, f) => v == null ? '–' : f(v);
const eur = v => E.format(v), nb = v => N.format(v), pct = v => nf({ style: 'percent', maximumFractionDigits: 1 }).format(v);
const quand = d => new Date(d).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
// Tout passe par textContent : aucun texte venu de la boutique n'est lu comme du code.
const el = (t, txt, cls, ...enfants) => { const e = document.createElement(t); if (txt != null) e.textContent = txt; if (cls) e.className = cls; e.append(...enfants.filter(Boolean)); return e; };
const oct = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
let base = null, donnees = null, iv = '', choix = 7, minuteur;

// Mémoire de l'appareil : on garde une clé que le navigateur refuse de montrer, jamais le mot de passe écrit.
// memoire() lit la clé, memoire(cle) l'enregistre, memoire(null) l'oublie.
const memoire = cle => new Promise((bon, rate) => {
  const o = indexedDB.open('tableau-de-bord', 1);
  o.onupgradeneeded = () => o.result.createObjectStore('acces'); o.onerror = () => rate(o.error);
  o.onsuccess = () => {
    const t = o.result.transaction('acces', cle === undefined ? 'readonly' : 'readwrite'), m = t.objectStore('acces');
    const r = cle === undefined ? m.get('cle') : cle ? m.put(cle, 'cle') : m.delete('cle');
    t.oncomplete = () => { o.result.close(); bon(cle === undefined ? r.result : undefined); }; t.onerror = t.onabort = () => { o.result.close(); rate(t.error); };
  };
});

async function lire() {
  let r; try { r = await fetch('data.enc.json?t=' + Date.now(), { cache: 'no-store' }); } catch { throw new Error('reseau'); }
  if (!r.ok) throw new Error('absent');
  const p = await r.json(); if (donnees && p.iv === iv) return donnees;
  const cle = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: oct(p.sel), iterations: p.tours }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const d = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: oct(p.iv) }, cle, oct(p.c))));
  iv = p.iv; return d;
}

const SIGNES = { bien: '✓', attention: '!', mal: '!', neutre: '•' };
const etiquette = ([c, t]) => el('span', null, 'etiq ' + c, el('i', SIGNES[c]), document.createTextNode(t));
function carte(titre, note, ...contenu) { return el('section', null, 'carte', el('div', null, 'tete', el('h2', titre), note && el('p', note)), ...contenu); }
// Colonne : '>' = chiffre aligné à droite, '*' = seulement sur PC. Cellule : texte, [texte, détail, détail sur mobile] ou élément.
function tableau(cols, lignes, max = 8) {
  const t = el('table'), tr = el('tr'), b = el('tbody'), cl = cols.map(c => (c.includes('>') ? 'n ' : '') + (c.includes('*') ? 'pc' : ''));
  cols.forEach((c, i) => { const th = el('th', c.replace(/[>*]/g, ''), cl[i]); th.scope = 'col'; tr.append(th); });
  const rang = l => el('tr', null, '', ...l.map((c, i) => {
    if (c instanceof Node) return el('td', null, cl[i], c);
    const [a, s, m] = Array.isArray(c) ? c : [c];
    return el('td', String(a), cl[i], s && el('small', s), m && el('small', m, 'mob'));
  }));
  t.append(el('thead', null, '', tr), b); lignes.slice(0, max).forEach(l => b.append(rang(l)));
  const z = el('div', null, 'defile', t);
  if (lignes.length > max) { const p = el('button', `Voir les ${lignes.length - max} autres`, 'discret'); p.type = 'button'; p.onclick = () => { lignes.slice(max).forEach(l => b.append(rang(l))); p.remove(); }; z.append(p); }
  return z;
}
const liste = (l, vide, faire) => l == null ? el('p', 'Non disponible sur ce relevé.', 'vide') : l.length ? faire(l) : el('p', vide, 'vide');
function barres(l, noms = {}) {
  const r = l.map(([k, n]) => [noms[k] ?? (k || 'Inconnu'), n]), tete = r.slice(0, 6), reste = r.slice(6).reduce((a, x) => a + x[1], 0);
  if (reste) tete.push(['Autres', reste]);
  const max = Math.max(...tete.map(x => x[1])) || 1, tot = r.reduce((a, x) => a + x[1], 0);
  return el('ul', null, 'barres', ...tete.map(([k, n]) => { const j = el('span', null, 'jauge', el('i')); j.firstChild.style.width = 100 * n / max + '%'; const li = el('li', null, '', el('span', k), el('b', nb(n)), j); li.title = pct(n / (tot || 1)); return li; }));
}
function ecart(a, b, contre, type, sens = 1) {
  if (a == null || b == null) return el('p', 'Pas de comparaison', 'ecart');
  const f = type === 'eur' ? eur : type === 'pct' ? pct : type === 'x' ? v => N2.format(v) : nb, d = a - b, e = el('p', null, 'ecart');
  if (Math.abs(d) < (type === 'pct' ? 5e-4 : 1e-9)) e.append(el('b', '= stable'));
  else {
    const t = type === 'pct' ? N1.format(Math.abs(d * 100)) + ' pt' : type === 'diff' ? eur(Math.abs(d)) : b > 0 ? nf({ style: 'percent', maximumFractionDigits: 0 }).format(Math.abs(d / b)) : (type === 'eur' ? eur : f)(Math.abs(d));
    e.append(el('b', `${d > 0 ? '↑ +' : '↓ −'}${t}`, sens ? d * sens > 0 ? 'plus' : 'moins' : ''));
  }
  e.append(document.createTextNode(` contre ${type === 'diff' ? eur(b) : f(b)}`)); e.title = 'Comparé avec ' + contre; return e;
}
const tuile = (nom, val, note, ec, serie, large) => el('div', null, 'carte tuile' + (large ? ' large2' : ''), el('h3', nom), el('div', null, 'val', el('strong', val), serie && mini(serie)), ec, note && el('p', note, 'note'));
function graphe(titre, note, opt) {
  const det = el('details', null, '', el('summary', 'Voir les chiffres'));
  det.addEventListener('toggle', () => { if (det.open && det.children.length < 2) det.append(tableau(['Quand', '>' + opt.nom, '>' + opt.avantLib], opt.points.filter(p => !p.futur).map(p => [p.long, ou(p[opt.cle], opt.format), ou(p.avant[opt.cle], opt.format)]).reverse(), 31)); });
  return [colonnes(opt), det];
}

const SOURCES = { direct: 'Accès direct', social: 'Réseaux sociaux', search: 'Moteurs de recherche', email: 'E-mail', unknown: 'Inconnue', paid: 'Publicité', referral: 'Autres sites' }, APP = { desktop: 'Ordinateur', mobile: 'Téléphone', tablet: 'Tablette', other: 'Autre' };
const PAYS = { 'United States': 'États-Unis', Belgium: 'Belgique', Switzerland: 'Suisse', Germany: 'Allemagne', 'United Kingdom': 'Royaume-Uni', Spain: 'Espagne', Italy: 'Italie', Netherlands: 'Pays-Bas', Ireland: 'Irlande', Japan: 'Japon', 'South Korea': 'Corée du Sud', China: 'Chine', India: 'Inde', Morocco: 'Maroc', Algeria: 'Algérie', Tunisia: 'Tunisie', Singapore: 'Singapour', Sweden: 'Suède', Poland: 'Pologne', Brazil: 'Brésil' };
const PAY = { PAID: ['bien', 'Payée'], PENDING: ['attention', 'En attente'], REFUNDED: ['neutre', 'Remboursée'], PARTIALLY_REFUNDED: ['neutre', 'Remboursée en partie'], AUTHORIZED: ['attention', 'Autorisée'], PARTIALLY_PAID: ['attention', 'Payée en partie'], VOIDED: ['neutre', 'Annulée'], EXPIRED: ['neutre', 'Expirée'] };
const ENV = { UNFULFILLED: 'À expédier', FULFILLED: 'Expédiée', PARTIALLY_FULFILLED: 'Expédiée en partie', IN_PROGRESS: 'En préparation', ON_HOLD: 'En pause', SCHEDULED: 'Programmée' };

function entonnoir(e) {
  const noms = ['Visites', 'Ajout au panier', 'Paiement commencé', 'Achat'];
  return el('ol', null, 'entonnoir', ...e.map((n, i) => {
    const j = el('span', null, 'jauge', el('i')); j.firstChild.style.width = 100 * Math.min(1, div(n, e[0]) ?? 0) + '%';
    return el('li', null, '', el('span', noms[i]), el('b', nb(n)), j, i ? el('small', e[i - 1] ? `${pct(n / e[i - 1])} de l'étape d'avant` : "Rien à l'étape d'avant") : null);
  }));
}

function afficher() {
  const d = donnees, P = periode(d, choix), { cur: c, prec: a, serie: s } = P, R = d.reglages, C = $('corps'), id = (n, x) => { x.id = n; return x; };
  document.querySelectorAll('#periodes button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.p === choix));
  fraicheur();
  const suite = k => s.map(x => x[k]);
  const af = actions(d), faire = carte('À faire maintenant', '', af.length ? el('ul', null, 'faire', ...af.map(([g, t, x, vers]) => {
    const z = [el('i', SIGNES[g], g), el('div', null, '', el('b', t), el('span', x))];
    if (!vers) return el('li', null, '', el('div', null, 'ligne', ...z));
    const b = el('button', null, 'ligne', ...z, el('span', '›', 'va')); b.type = 'button'; b.onclick = () => $(vers)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); return el('li', null, '', b);
  })) : el('p', "Rien d'urgent.", 'vide'));
  const rien = 'Aucune vente sur la période.';
  const hero = el('section', null, 'carte hero', el('h2', "Chiffre d'affaires"), el('p', ou(c.ca, eur), 'gros'), ecart(c.ca, a.ca, P.contre, 'eur'),
    ...graphe('', '', { nom: "Chiffre d'affaires", points: s, cle: 'ca', format: eur, axe: v => E0.format(v), avantLib: P.avantLib, vide: rien }));
  const sansPub = !d.pubs, notes = ['Après TVA, fournisseurs' + (sansPub ? '' : ' et pub') + ', hors frais de paiement.', sansPub && 'Avant pub.', !c.complet && 'Incomplet : un coût fournisseur manque.'].filter(Boolean).join(' ');
  const tuiles = el('div', null, 'tuiles',
    tuile('Bénéfice estimé', ou(c.benef, eur), notes, ecart(c.benef, a.benef, P.contre, 'diff'), suite('benef'), true),
    tuile('Commandes', ou(c.nb, nb), null, ecart(c.nb, a.nb, P.contre, 'nb'), suite('nb')),
    tuile('Panier moyen', ou(c.panier, eur), null, ecart(c.panier, a.panier, P.contre, 'eur')),
    tuile('Visites', ou(c.v, nb), c.fr == null ? null : `Dont ${nb(c.fr)} de France`, ecart(c.v, a.v, P.contre, 'nb'), suite('v')),
    tuile('Taux de conversion', ou(c.conv, pct), null, ecart(c.conv, a.conv, P.contre, 'pct')),
    tuile('Dépense pub', ou(c.dep, eur), sansPub ? 'Meta pas encore relié' : null, sansPub ? null : ecart(c.dep, a.dep, P.contre, 'eur', 0), choix > 1 && suite('dep')),
    tuile('ROAS', ou(c.roas, v => N2.format(v)), sansPub ? 'Meta pas encore relié' : R.equilibre != null ? `Équilibre à ${N2.format(R.equilibre)}` : null, sansPub ? null : ecart(c.roas, a.roas, P.contre, 'x')));
  const visites = carte('Visites', choix === 1 ? 'Par heure' : 'Par jour', ...graphe('', '', { nom: 'Visites', points: s, cle: 'v', format: nb, axe: nb, entier: true, avantLib: P.avantLib, vide: 'Aucune visite sur la période.' }));
  const achats = id('achats', carte('À acheter pour les clients', d.aTraiter?.length ? `${d.aTraiter.length} commande${d.aTraiter.length > 1 ? 's' : ''} à expédier` : '', liste(d.achats, "Rien à acheter pour l'instant.", l => tableau(['Article', 'Où', '>Qté', '*>Coût estimé'], l.map(x => [[x.p, [x.v, x.commandes.join(', ')].filter(Boolean).join(' · ')], [x.ou, x.fiche, x.cout == null ? null : 'environ ' + eur(x.cout * x.q)], nb(x.q), x.cout == null ? '–' : eur(x.cout * x.q)]), 20))));
  const lp = d.pubs && parPub(c.pubs, R), pubs = id('pubs', carte('Pubs Meta', '', d.pubs ? liste(lp, 'Aucune pub diffusée sur la période.', l => tableau(['Pub', '*Avis', '>Dépensé', '*>Coût du clic', '*>Taux de clic', '*>Paniers', '>Achats', '>ROAS'], l.map(x => {
    const nom = el('div', null, '', document.createTextNode(x.nom), el('small', `Clic ${ou(x.cpc, eur)} · ${ou(x.ctr, pct)} · ${nb(x.panier)} panier${x.panier > 1 ? 's' : ''}`, 'mob'), el('div', null, 'mob', etiquette(x.verdict)));
    return [nom, etiquette(x.verdict), eur(x.dep), ou(x.cpc, eur), ou(x.ctr, pct), nb(x.panier), nb(x.achat), ou(x.roas, v => N2.format(v))];
  }), 10)) : el('p', d.manque?.includes('pubs Meta') ? 'Non disponible sur ce relevé.' : 'Meta pas encore relié.', 'vide')));
  const G = google(d, choix), chiffre = (nom, val, ec) => el('div', null, '', el('h3', nom), el('div', null, 'val', el('strong', val)), ec);
  const recherche = carte('Recherches Google', G ? `${G.p} jours, jusqu'au ${G.fin.slice(8)}/${G.fin.slice(5, 7)}` : '', ...(G ? [
    el('div', null, 'trois', chiffre('Clics', nb(G.cur.clics), ecart(G.cur.clics, G.prec.clics, `les ${G.p} jours d'avant`, 'nb')), chiffre('Vues dans Google', nb(G.cur.vues), ecart(G.cur.vues, G.prec.vues, `les ${G.p} jours d'avant`, 'nb')), chiffre('Position moyenne', ou(G.cur.pos, v => N1.format(v)), el('p', '1 = tout en haut', 'ecart'))),
    liste(G.mots, 'Aucune recherche relevée sur la période.', l => tableau(['Recherche tapée', '>Clics', '>Vues', '*>Position'], l.map(x => [x.m, nb(x.clics), nb(x.vues), N1.format(x.pos)]), 6))
  ] : [el('p', d.manque?.includes('Google') ? 'Non disponible sur ce relevé.' : 'Google pas encore relié.', 'vide')]));
  const jours = new Set(P.cmd?.map(o => o.n));
  const cmds = d.commandes?.filter(o => jours.has(o.n) || (!PAY[o.paiement] || ['PENDING', 'VOIDED', 'EXPIRED'].includes(o.paiement)) && dansPeriode(o.jour, d.auj)).sort((x, y) => y.date.localeCompare(x.date)) ?? null;
  const commandes = id('commandes', carte('Dernières commandes', '', liste(cmds, 'Aucune commande sur la période.', l => tableau(['Commande', '*Articles', 'État', '>Montant'], l.map(o => { const art = o.art.map(x => `${x.q} × ${x.p}${x.v ? ' (' + x.v + ')' : ''}`).join(', '); return [[o.n, quand(o.date), art], art, el('div', null, '', etiquette(PAY[o.paiement] || ['neutre', o.paiement]), el('small', ENV[o.envoi] || o.envoi)), eur(o.total)]; })))));
  const top = carte('Meilleurs produits', '', liste(P.cmd && produits(P.cmd), rien, l => tableau(['Produit', '>Vendus', '>Ventes'], l.map(x => [x.p, nb(x.q), eur(x.ca)]))));
  const pan = d.paniers?.filter(p => dansPeriode(p.jour, d.auj)) ?? null, paniers = carte('Paniers abandonnés', pan?.length ? `${eur(pan.reduce((x, p) => x + p.total, 0))} au total` : '', liste(pan, 'Aucun panier abandonné sur la période.', l => tableau(['Quand', 'Articles', '>Montant'], l.map(p => [quand(p.date), p.art.join(', '), eur(p.total)]), 6)));
  const D = d.dims?.[choix], dim = (t, k, noms) => carte(t, '', liste(D?.[k]?.filter(x => x[1]), 'Aucune visite sur la période.', l => barres(l, noms)));
  const ts = [...(d.stocks || [])].sort((x, y) => x.q - y.q), stocks = id('stocks', carte('Stocks', 'Produits en vente', liste(d.stocks && ts, 'Aucun produit suivi.', l => tableau(['Produit', '>Reste'], l.map(x => [x.alerte ? el('div', null, '', document.createTextNode(x.p), x.v && el('small', x.v), el('div', null, '', etiquette(['attention', 'Stock bas']))) : [x.p, x.v], nb(x.q)]), 6))));
  C.replaceChildren(faire, hero, tuiles, el('div', null, 'g2 g-visites', visites, carte('Du clic à l’achat', '', c.etapes ? entonnoir(c.etapes) : el('p', 'Non disponible sur ce relevé.', 'vide'))),
    achats, pubs, recherche, el('div', null, 'g2', commandes, el('div', null, 'pile', top, paniers)), el('div', null, 'g4', dim("D'où viennent les visites", 'sources', SOURCES), dim('Pays', 'pays', PAYS), dim('Appareils', 'appareils', APP), dim("Pages d'arrivée", 'pages', { '/': 'Accueil' })), stocks,
    el('p', `Écarts calculés contre ${P.contre}. Chiffres en lecture seule.`, 'pied'));
}
const dansPeriode = (j, auj) => { const e = (Date.parse(auj) - Date.parse(j)) / 864e5; return e >= 0 && e < choix; };
function fraicheur() { const m = Math.max(0, Math.round((Date.now() - Date.parse(donnees.releve)) / 6e4)); $('quand').textContent = `Relevé ${m < 1 ? "à l'instant" : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.floor(m / 60)} h` : 'du ' + quand(donnees.releve)}`; $('quand').title = quand(donnees.releve); }
const recevoir = d => { if (d === donnees) return false; const y = scrollY; donnees = d; afficher(); requestAnimationFrame(() => { document.documentElement.scrollTop = y; }); return true; };
const pause = ms => new Promise(r => setTimeout(r, ms));
async function actualiser() {
  const b = $('maj'), e = $('etat'); b.disabled = true; $('corps').classList.add('charge');
  try {
    if (donnees.bouton) {
      e.textContent = 'Nouveau relevé en cours, environ 1 à 2 minutes…'; $('corps').classList.remove('charge');
      const r = await fetch(`https://api.github.com/repos/${donnees.bouton.depot}/actions/workflows/actualiser.yml/dispatches`, { method: 'POST', headers: { Authorization: 'Bearer ' + donnees.bouton.jeton, Accept: 'application/vnd.github+json' }, body: '{"ref":"main"}' });
      if (!r.ok) throw new Error('bouton');
      for (let i = 0; i < 30; i++) { await pause(10000); try { if (recevoir(await lire())) { e.textContent = 'À jour.'; return; } } catch {} }
      e.textContent = 'Le relevé prend plus de temps que prévu. Réessaie dans quelques minutes.';
    } else e.textContent = recevoir(await lire()) ? 'À jour.' : 'Pas de relevé plus récent pour le moment.';
  } catch { e.textContent = 'Actualisation impossible. Les chiffres affichés sont ceux du dernier relevé.'; }
  finally { b.disabled = false; $('corps').classList.remove('charge'); }
}
async function ouvrir() {
  const d = await lire(); $('mdp').value = ''; $('porte').hidden = true; $('app').hidden = false; recevoir(d);
  minuteur = setInterval(async () => { fraicheur(); try { recevoir(await lire()); } catch {} }, 3e5);
}
const probleme = x => x.message === 'absent' ? 'Aucun relevé en ligne pour le moment.' : x.message === 'reseau' ? 'Connexion impossible. Vérifie internet.' : "Le relevé n'a pas pu être affiché.";
$('porte').addEventListener('submit', async ev => {
  ev.preventDefault(); const b = ev.target.querySelector('button'); b.disabled = true; b.textContent = 'Ouverture…'; $('err').textContent = '';
  try {
    base = await crypto.subtle.importKey('raw', new TextEncoder().encode($('mdp').value), 'PBKDF2', false, ['deriveKey']);
    await ouvrir(); await memoire($('garder').checked ? base : null).catch(() => {});
  } catch (x) {
    base = null; $('err').textContent = x.name === 'OperationError' ? 'Mot de passe incorrect.' : probleme(x);
  }
  b.disabled = false; b.textContent = 'Ouvrir';
});
// Appareil déjà connu : on ouvre sans redemander le mot de passe.
(async () => {
  try { base = await memoire(); } catch {}
  if (!base) { $('porte').hidden = false; return; }
  try { await ouvrir(); } catch (x) {
    if (x.name === 'OperationError') { await memoire(null).catch(() => {}); $('err').textContent = 'Le mot de passe a changé. Tape le nouveau.'; } else $('err').textContent = probleme(x) + ' Recharge la page pour réessayer.';
    base = null; $('porte').hidden = false;
  }
})();
$('periodes').addEventListener('click', e => { const p = +e.target.dataset?.p; if (p && p !== choix) { choix = p; afficher(); } });
$('maj').addEventListener('click', actualiser);
$('sortir').addEventListener('click', async () => { clearInterval(minuteur); base = donnees = null; await memoire(null).catch(() => {}); location.reload(); });
