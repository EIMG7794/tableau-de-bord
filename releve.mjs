// Relève les chiffres (lecture seule), les chiffre avec le mot de passe, écrit site/data.enc.json.
// Les journaux GitHub sont publics : ne jamais y écrire de chiffres, de noms ni de réponses d'API.
import { webcrypto as wc, createSign } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const TZ = 'Europe/Paris', TOURS = 600000;
export const jour = d => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));
const num = x => Number(x || 0), argent = s => num(s?.shopMoney?.amount), court = t => (t || '').split(' – ')[0];
const JOUR = 864e5, moins = (j, n) => new Date(Date.parse(j + 'T12:00:00Z') - n * JOUR).toISOString().slice(0, 10);

export async function chiffrer(objet, mdp) {
  const sel = wc.getRandomValues(new Uint8Array(16)), iv = wc.getRandomValues(new Uint8Array(12));
  const base = await wc.subtle.importKey('raw', new TextEncoder().encode(mdp), 'PBKDF2', false, ['deriveKey']);
  const cle = await wc.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: sel, iterations: TOURS }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const c = await wc.subtle.encrypt({ name: 'AES-GCM', iv }, cle, new TextEncoder().encode(JSON.stringify(objet)));
  const b = u => Buffer.from(u).toString('base64');
  return { v: 2, tours: TOURS, sel: b(sel), iv: b(iv), c: b(c) };
}

// Met les réponses brutes en forme. Aucun nom, e-mail ni adresse de client n'est gardé.
export function resumer({ commandes, aTraiter, paniers, visites, france, heures, dims, produits, pubs, google }, config = {}, maintenant = new Date()) {
  const { _reglages: r = {}, ...fournisseurs } = config, ignorer = r.ignorerCommandes || [];
  const reel = o => !ignorer.includes(o.name) && !o.cancelledAt;
  const fr = new Map((france || []).map(x => [x.day, num(x.sessions)]));
  const etapes = x => ({ v: num(x.sessions), panier: num(x.sessions_with_cart_additions), paiement: num(x.sessions_that_reached_checkout), achat: num(x.sessions_that_completed_checkout) });
  const cmd = commandes?.filter(reel).map(o => {
    const art = o.lineItems.nodes.filter(l => l.currentQuantity > 0).map(l => ({ p: court(l.title), v: l.variantTitle || '', q: l.currentQuantity, ca: argent(l.discountedUnitPriceAfterAllDiscountsSet) * l.currentQuantity, cout: fournisseurs[l.sku]?.cout == null ? null : fournisseurs[l.sku].cout * l.currentQuantity }));
    return { n: o.name, date: o.createdAt, jour: jour(o.createdAt), total: argent(o.currentTotalPriceSet), paiement: o.displayFinancialStatus, envoi: o.displayFulfillmentStatus, art, cout: art.reduce((a, l) => a + (l.cout || 0), 0), coutComplet: art.every(l => l.cout != null) };
  });
  const traiter = aTraiter?.filter(reel), achats = {};
  for (const o of traiter || []) for (const l of o.lineItems.nodes) {
    const reste = Math.min(l.currentQuantity, l.unfulfilledQuantity ?? l.currentQuantity);
    if (reste <= 0) continue;
    const id = l.sku || l.title + l.variantTitle, f = fournisseurs[l.sku];
    const a = achats[id] ??= { p: court(l.title), v: l.variantTitle || '', ou: f?.ou || 'Fournisseur à vérifier', fiche: f?.fiche || '', cout: f?.cout ?? null, q: 0, commandes: [] };
    a.q += reste;
    if (!a.commandes.includes(o.name)) a.commandes.push(o.name);
  }
  return {
    releve: maintenant.toISOString(), auj: jour(maintenant),
    reglages: { tva: r.tva ?? 20, stockBas: r.stockBas ?? 10, equilibre: r.equilibre ?? null, cpcMax: r.cpcMax ?? null, coupe: r.coupe ?? null },
    jours: visites?.map(x => ({ j: x.day, ...etapes(x), fr: france ? fr.get(x.day) || 0 : null })) ?? null,
    heures: heures?.map(x => ({ t: x.hour, ...etapes(x) })) ?? null,
    commandes: cmd ?? null,
    aTraiter: traiter?.map(o => ({ n: o.name, date: o.createdAt })) ?? null, achats: traiter ? Object.values(achats) : null,
    paniers: paniers?.filter(p => !p.completedAt).map(p => ({ date: p.createdAt, jour: jour(p.createdAt), total: argent(p.totalPriceSet), art: p.lineItems.nodes.map(l => `${l.quantity} × ${court(l.title)}`) })) ?? null,
    dims: dims ?? null,
    stocks: produits?.flatMap(p => p.variants.nodes.filter(v => v.inventoryItem?.tracked).map(v => ({ p: court(p.title), v: v.title === 'Default Title' ? '' : v.title, q: v.inventoryQuantity, alerte: v.inventoryQuantity <= (r.stockBas ?? 10) && !(r.ignorerStock || []).includes(v.sku) }))) ?? null,
    pubs: pubs ?? null, google: google ?? null
  };
}

const LIGNES = 'lineItems(first:50){nodes{title sku variantTitle currentQuantity unfulfilledQuantity discountedUnitPriceAfterAllDiscountsSet{shopMoney{amount}}}}';
const CMD = `name createdAt cancelledAt displayFinancialStatus displayFulfillmentStatus currentTotalPriceSet{shopMoney{amount}} ${LIGNES}`;
const DIMS = { sources: 'referrer_source', pays: 'session_country', appareils: 'session_device_type', pages: 'landing_page_path' };
const PERIODES = { 1: 'SINCE today UNTIL today', 7: 'SINCE -6d UNTIL today', 30: 'SINCE -29d UNTIL today' };
const ETAPES = 'sessions, sessions_with_cart_additions, sessions_that_reached_checkout, sessions_that_completed_checkout';

async function principal() {
  const e = process.env;
  if (!e.MOT_DE_PASSE || e.MOT_DE_PASSE.length < 14) throw new Error('MOT_DE_PASSE absent ou trop court (14 caractères minimum)');
  for (const k of ['SHOPIFY_BOUTIQUE', 'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET']) if (!e[k]) throw new Error(k + ' absent');
  if (!/^[a-z0-9-]+\.myshopify\.com$/.test(e.SHOPIFY_BOUTIQUE)) throw new Error('SHOPIFY_BOUTIQUE : format attendu xxx.myshopify.com');
  let config = {}; try { config = JSON.parse(e.FOURNISSEURS || '{}'); } catch { throw new Error('FOURNISSEURS illisible'); }
  const manque = [], auj = jour(Date.now());
  const appel = async (url, opt) => { const r = await fetch(url, { ...opt, signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
  const { access_token: jeton } = await appel(`https://${e.SHOPIFY_BOUTIQUE}/admin/oauth/access_token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: e.SHOPIFY_CLIENT_ID, client_secret: e.SHOPIFY_CLIENT_SECRET }) });
  const lire = async (nom, query, prendre) => {
    for (let essai = 0; ; essai++) {
      try {
        const r = await appel(`https://${e.SHOPIFY_BOUTIQUE}/admin/api/2026-10/graphql.json`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': jeton }, body: JSON.stringify({ query }) });
        if (r.errors) throw new Error(r.errors[0]?.extensions?.code || 'refus');
        const v = prendre(r.data); if (v == null) throw new Error('vide');
        return v;
      } catch (x) {
        if (essai < 2 && x.message !== 'ACCESS_DENIED') { await new Promise(r => setTimeout(r, 3000 * (essai + 1))); continue; }
        if (!manque.includes(nom)) manque.push(nom);
        console.log(`Non disponible : ${nom} (${/^(HTTP \d+|[A-Z_]+|vide|refus)$/.test(x.message) ? x.message : 'erreur'})`); return undefined;
      }
    }
  };
  const rapport = q => `shopifyqlQuery(query:${JSON.stringify(q)}){tableData{rows} parseErrors}`;
  const lignes = q => q && !q.parseErrors?.length ? q.tableData?.rows : null;
  const ql = (nom, q) => lire(nom, `{q:${rapport(q)}}`, d => lignes(d.q));
  // Toutes les pages : un total ne doit jamais s'arrêter à la première. Une page manquante annule la liste entière.
  const toutes = async (nom, champ, filtre, champs, tri = '') => {
    let l = [], apres = null;
    do {
      const p = await lire(nom, `{${champ}(first:50,after:${JSON.stringify(apres)},reverse:true${tri},query:${JSON.stringify(filtre)}){pageInfo{hasNextPage endCursor} nodes{${champs}}}}`, d => d[champ]);
      if (!p) return undefined;
      l = l.concat(p.nodes); apres = p.pageInfo.hasNextPage ? p.pageInfo.endCursor : null;
    } while (apres && l.length < 5000);
    return l;
  };
  const pubs = async () => {
    if (!e.META_JETON || !e.META_COMPTE) return undefined;
    try {
      let l = [], apres = '';
      const v = (a, t) => num(a?.find(x => x.action_type === t)?.value);
      do {
        const u = new URL(`https://graph.facebook.com/v23.0/act_${e.META_COMPTE.replace(/\D/g, '')}/insights`);
        u.search = new URLSearchParams({ level: 'ad', time_increment: '1', limit: '200', time_range: JSON.stringify({ since: moins(auj, 59), until: auj }), fields: 'ad_id,ad_name,spend,impressions,inline_link_clicks,actions,action_values', ...(apres && { after: apres }) });
        const r = await appel(u, { headers: { Authorization: 'Bearer ' + e.META_JETON } });
        l = l.concat(r.data.map(a => ({ j: a.date_start, id: a.ad_id, nom: a.ad_name, dep: num(a.spend), vues: num(a.impressions), clics: num(a.inline_link_clicks), panier: v(a.actions, 'omni_add_to_cart'), achat: v(a.actions, 'omni_purchase'), ca: v(a.action_values, 'omni_purchase') })));
        apres = r.paging?.next ? r.paging.cursors.after : '';
      } while (apres && l.length < 20000);
      return l;
    } catch { manque.push('pubs Meta'); console.log('Non disponible : pubs Meta'); return undefined; }
  };
  // Search Console : clics et vues dans Google, en lecture seule, avec un compte de service.
  const google = async () => {
    if (!e.GOOGLE_COMPTE || !e.GOOGLE_SITE) return undefined;
    try {
      const k = JSON.parse(e.GOOGLE_COMPTE), t = Math.floor(Date.now() / 1000), b = o => Buffer.from(JSON.stringify(o)).toString('base64url');
      const corps = `${b({ alg: 'RS256', typ: 'JWT' })}.${b({ iss: k.client_email, scope: 'https://www.googleapis.com/auth/webmasters.readonly', aud: 'https://oauth2.googleapis.com/token', iat: t, exp: t + 600 })}`;
      const preuve = corps + '.' + createSign('RSA-SHA256').update(corps).sign(k.private_key, 'base64url');
      const { access_token: g } = await appel('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: preuve }) });
      const demande = async (dimension, n, rowLimit) => (await appel(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(e.GOOGLE_SITE)}/searchAnalytics/query`, { method: 'POST', headers: { Authorization: 'Bearer ' + g, 'Content-Type': 'application/json' }, body: JSON.stringify({ startDate: moins(auj, n - 1), endDate: auj, dimensions: [dimension], rowLimit, dataState: 'all' }) })).rows || [];
      const mots = async n => (await demande('query', n, 20)).map(x => ({ m: x.keys[0], clics: num(x.clicks), vues: num(x.impressions), pos: num(x.position) }));
      return { jours: (await demande('date', 60, 100)).map(x => ({ j: x.keys[0], clics: num(x.clicks), vues: num(x.impressions), pos: num(x.position) })), mots: { 7: await mots(7), 30: await mots(30) } };
    } catch { manque.push('Google'); console.log('Non disponible : Google'); return undefined; }
  };
  const commandes = await toutes('commandes', 'orders', `created_at:>=${moins(auj, 59)}`, CMD, ',sortKey:CREATED_AT');
  const aTraiter = await toutes('commandes à traiter', 'orders', '(fulfillment_status:unfulfilled OR fulfillment_status:partial) financial_status:paid', CMD, ',sortKey:CREATED_AT');
  const paniers = await toutes('paniers abandonnés', 'abandonedCheckouts', `created_at:>=${moins(auj, 59)}`, 'createdAt completedAt totalPriceSet{shopMoney{amount}} lineItems(first:10){nodes{title quantity}}');
  const visites = await ql('visites', `FROM sessions SHOW ${ETAPES} TIMESERIES day SINCE -59d UNTIL today`);
  const france = await ql('visites de France', "FROM sessions SHOW sessions WHERE session_country = 'France' TIMESERIES day SINCE -59d UNTIL today");
  const heures = await ql('visites par heure', `FROM sessions SHOW ${ETAPES} TIMESERIES hour SINCE -1d UNTIL today`);
  const dims = {};
  for (const [k, quand] of Object.entries(PERIODES)) dims[k] = await lire('détail des visites', '{' + Object.entries(DIMS).map(([n, c]) => `${n}:${rapport(`FROM sessions SHOW sessions GROUP BY ${c} ${quand} ORDER BY sessions DESC LIMIT 50`)}`).join(' ') + '}', d => Object.fromEntries(Object.entries(DIMS).map(([n, c]) => [n, lignes(d[n])?.map(x => [x[c] || '', num(x.sessions)]) ?? null]))) ?? null;
  const produits = await lire('stocks', '{products(first:50,query:"status:active"){nodes{title variants(first:50){nodes{sku title inventoryQuantity inventoryItem{tracked}}}}}}', d => d.products?.nodes);
  if (!commandes && !visites) throw new Error('Aucune donnée lue : le site garde le relevé précédent');
  const d = resumer({ commandes, aTraiter, paniers, visites, france, heures, dims, produits, pubs: await pubs(), google: await google() }, config);
  d.manque = manque;
  d.bouton = e.JETON_BOUTON && e.DEPOT ? { jeton: e.JETON_BOUTON, depot: e.DEPOT } : null;
  writeFileSync('site/data.enc.json', JSON.stringify(await chiffrer(d, e.MOT_DE_PASSE)));
  console.log('Relevé chiffré écrit.');
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) principal().catch(x => { console.error('Échec : ' + x.message); process.exit(1); });
