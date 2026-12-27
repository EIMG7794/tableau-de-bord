// Relève les chiffres (lecture seule), les chiffre avec le mot de passe, écrit site/data.enc.json.
// Les journaux GitHub sont publics : ne jamais y écrire de chiffres, de noms ni de réponses d'API.
import { webcrypto as wc } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const TZ = 'Europe/Paris', TOURS = 600000;
const jour = d => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));
const num = x => Number(x || 0);

export async function chiffrer(objet, mdp) {
  const sel = wc.getRandomValues(new Uint8Array(16)), iv = wc.getRandomValues(new Uint8Array(12));
  const base = await wc.subtle.importKey('raw', new TextEncoder().encode(mdp), 'PBKDF2', false, ['deriveKey']);
  const cle = await wc.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: sel, iterations: TOURS }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const c = await wc.subtle.encrypt({ name: 'AES-GCM', iv }, cle, new TextEncoder().encode(JSON.stringify(objet)));
  const b = u => Buffer.from(u).toString('base64');
  return { v: 1, tours: TOURS, sel: b(sel), iv: b(iv), c: b(c) };
}

// Transforme les réponses brutes en chiffres utiles. Aucune donnée client n'est gardée.
export function resumer({ commandes, aTraiter, paniers, visites, sources, pages, appareils, produits, pubs }, fournisseurs = {}, maintenant = new Date()) {
  const auj = jour(maintenant), hier = jour(+maintenant - 864e5);
  const reel = o => o.name !== '#1001' && !o.cancelledAt;
  const total = o => num(o.currentTotalPriceSet?.shopMoney?.amount);
  const cmd = commandes?.filter(reel).map(o => ({
    n: o.name, date: o.createdAt, jour: jour(o.createdAt), total: total(o), paiement: o.displayFinancialStatus, envoi: o.displayFulfillmentStatus,
    articles: o.lineItems.nodes.filter(l => l.currentQuantity > 0).map(l => `${l.currentQuantity} × ${l.title.split(' – ')[0]}${l.variantTitle ? ' (' + l.variantTitle + ')' : ''}`)
  }));
  const somme = l => l && { nb: l.length, ca: l.reduce((a, o) => a + o.total, 0) };
  const traiter = aTraiter?.filter(reel), achats = {};
  for (const o of traiter || []) for (const l of o.lineItems.nodes) {
    if (!l.currentQuantity) continue;
    const id = l.sku || l.title, f = fournisseurs[l.sku];
    const a = achats[id] ??= { sku: l.sku || '', produit: l.title.split(' – ')[0], variante: l.variantTitle || '', ou: f?.ou || 'Fournisseur à vérifier', fiche: f?.fiche || '', cout: f?.cout ?? null, qte: 0, commandes: [] };
    a.qte += l.currentQuantity;
    if (!a.commandes.includes(o.name)) a.commandes.push(o.name);
  }
  return {
    releve: maintenant.toISOString(), auj,
    jours: cmd ? { auj: somme(cmd.filter(o => o.jour === auj)), hier: somme(cmd.filter(o => o.jour === hier)), sept: somme(cmd) } : null,
    commandes: cmd ?? null, aTraiter: traiter ? traiter.length : null, achats: traiter ? Object.values(achats) : null,
    paniers: paniers?.filter(p => !p.completedAt).map(p => ({ date: p.createdAt, jour: jour(p.createdAt), total: num(p.totalPriceSet?.shopMoney?.amount), articles: p.lineItems.nodes.map(l => `${l.quantity} × ${l.title.split(' – ')[0]}`) })) ?? null,
    visites: visites?.map(r => ({ jour: r.day, v: num(r.sessions), panier: num(r.sessions_with_cart_additions), paiement: num(r.sessions_that_reached_checkout), achat: num(r.sessions_that_completed_checkout) })) ?? null,
    sources: sources?.map(r => [r.referrer_source || 'inconnue', num(r.sessions)]) ?? null,
    pages: pages?.map(r => [r.landing_page_path || '?', num(r.sessions)]) ?? null,
    appareils: appareils?.map(r => [r.session_device_type || 'inconnu', num(r.sessions)]) ?? null,
    stocks: produits?.flatMap(p => p.variants.nodes.filter(v => v.inventoryItem?.tracked && v.inventoryQuantity <= 10 && v.sku !== 'PLAID-CHAUFFANT-GRIS').map(v => ({ produit: p.title.split(' – ')[0], variante: v.title, reste: v.inventoryQuantity }))) ?? null,
    pubs: pubs ?? null
  };
}

const rapport = (q) => `shopifyqlQuery(query:${JSON.stringify(q)}){tableData{rows} parseErrors}`;
const LIGNES = 'lineItems(first:50){nodes{title sku variantTitle currentQuantity}}';
const CMD = `name createdAt cancelledAt displayFinancialStatus displayFulfillmentStatus currentTotalPriceSet{shopMoney{amount}} ${LIGNES}`;

async function principal() {
  const e = process.env;
  if (!e.MOT_DE_PASSE || e.MOT_DE_PASSE.length < 14) throw new Error('MOT_DE_PASSE absent ou trop court (14 caractères minimum)');
  for (const k of ['SHOPIFY_BOUTIQUE', 'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET']) if (!e[k]) throw new Error(k + ' absent');
  if (!/^[a-z0-9-]+\.myshopify\.com$/.test(e.SHOPIFY_BOUTIQUE)) throw new Error('SHOPIFY_BOUTIQUE : format attendu xxx.myshopify.com');
  const manque = [];
  const appel = async (url, opt) => { const r = await fetch(url, { ...opt, signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
  const { access_token: jeton } = await appel(`https://${e.SHOPIFY_BOUTIQUE}/admin/oauth/access_token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: e.SHOPIFY_CLIENT_ID, client_secret: e.SHOPIFY_CLIENT_SECRET }) });
  const lire = async (nom, query, prendre) => {
    try {
      const r = await appel(`https://${e.SHOPIFY_BOUTIQUE}/admin/api/2026-10/graphql.json`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': jeton }, body: JSON.stringify({ query }) });
      if (r.errors) throw new Error(r.errors[0]?.extensions?.code || 'refus');
      const v = prendre(r.data); if (v == null) throw new Error('vide');
      return v;
    } catch (x) { manque.push(nom); console.log(`Non disponible : ${nom} (${/^(HTTP \d+|[A-Z_]+|vide|refus)$/.test(x.message) ? x.message : 'erreur'})`); return undefined; }
  };
  const ql = (nom, q) => lire(nom, `{q:${rapport(q)}}`, d => d.q?.parseErrors?.length ? null : d.q?.tableData?.rows);
  const depuis = jour(Date.now() - 6 * 864e5);
  // Toutes les pages : un total ne doit jamais s'arrêter à la première page.
  const toutes = async (nom, filtre) => {
    let l = [], apres = null;
    do {
      const p = await lire(nom, `{orders(first:50,after:${JSON.stringify(apres)},sortKey:CREATED_AT,reverse:true,query:${JSON.stringify(filtre)}){pageInfo{hasNextPage endCursor} nodes{${CMD}}}}`, d => d.orders);
      if (!p) return undefined;
      l = l.concat(p.nodes); apres = p.pageInfo.hasNextPage ? p.pageInfo.endCursor : null;
    } while (apres && l.length < 2000);
    return l;
  };
  const pubs = async () => {
    if (!e.META_JETON || !e.META_COMPTE) return undefined;
    try {
      const u = new URL(`https://graph.facebook.com/v23.0/act_${e.META_COMPTE.replace(/\D/g, '')}/insights`);
      u.search = new URLSearchParams({ level: 'ad', date_preset: 'last_7d', limit: '200', fields: 'ad_name,spend,impressions,inline_link_clicks,actions,action_values' });
      const r = await appel(u, { headers: { Authorization: 'Bearer ' + e.META_JETON } });
      const v = (l, t) => num(l?.find(a => a.action_type === t)?.value);
      return r.data.map(a => ({ nom: a.ad_name, depense: num(a.spend), vues: num(a.impressions), clics: num(a.inline_link_clicks), paniers: v(a.actions, 'omni_add_to_cart'), achats: v(a.actions, 'omni_purchase'), ca: v(a.action_values, 'omni_purchase') }));
    } catch { manque.push('pubs Meta'); console.log('Non disponible : pubs Meta'); return undefined; }
  };
  const S = 'SINCE -6d UNTIL today';
  const [commandes, aTraiter, paniers, visites, sources, pages, appareils, produits, meta] = await Promise.all([
    toutes('commandes', `created_at:>=${depuis}`),
    toutes('commandes à traiter', 'fulfillment_status:unfulfilled financial_status:paid'),
    lire('paniers abandonnés', `{abandonedCheckouts(first:50,reverse:true,query:"created_at:>=${depuis}"){nodes{createdAt completedAt totalPriceSet{shopMoney{amount}} lineItems(first:10){nodes{title quantity}}}}}`, d => d.abandonedCheckouts?.nodes),
    ql('visites', `FROM sessions SHOW sessions, sessions_with_cart_additions, sessions_that_reached_checkout, sessions_that_completed_checkout TIMESERIES day ${S}`),
    ql('sources', `FROM sessions SHOW sessions GROUP BY referrer_source ${S} ORDER BY sessions DESC`),
    ql('pages', `FROM sessions SHOW sessions GROUP BY landing_page_path ${S} ORDER BY sessions DESC LIMIT 8`),
    ql('appareils', `FROM sessions SHOW sessions GROUP BY session_device_type ${S} ORDER BY sessions DESC`),
    lire('stocks', '{products(first:50,query:"status:active"){nodes{title variants(first:50){nodes{sku title inventoryQuantity inventoryItem{tracked}}}}}}', d => d.products?.nodes),
    pubs()
  ]);
  if (!commandes && !visites) throw new Error('Aucune donnée lue : le site garde le relevé précédent');
  let f = {}; try { f = JSON.parse(e.FOURNISSEURS || '{}'); } catch { console.log('FOURNISSEURS illisible'); }
  const d = resumer({ commandes, aTraiter, paniers, visites, sources, pages, appareils, produits, pubs: meta }, f);
  d.manque = manque;
  d.bouton = e.JETON_BOUTON && e.DEPOT ? { jeton: e.JETON_BOUTON, depot: e.DEPOT } : null;
  writeFileSync('site/data.enc.json', JSON.stringify(await chiffrer(d, e.MOT_DE_PASSE)));
  console.log('Relevé chiffré écrit.');
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) principal().catch(x => { console.error('Échec : ' + x.message); process.exit(1); });
