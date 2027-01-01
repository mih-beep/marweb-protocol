// The local interface. Titles and passages come from the web: they are only ever
// inserted as text, never as HTML, because this page holds the token.
const TEXT = {
  fr: {
    settings: 'Réglages', addLabel: 'Adresse du site (par exemple example.org). Son sitemap est cherché automatiquement.', add: 'Ajouter',
    searchLabel: 'Chercher dans tes copies', search: 'Chercher', latest: 'les plus récentes d’abord',
    allSites: 'Tous les sites', slots: (n, max) => `${n} / ${max} sites`, maxPages: 'Pages au plus par site',
    maxHint: '300 pour une copie légère (environ 4 Mo par site, index de recherche compris), 5 000 par défaut (environ 60 Mo). Vaut à partir de la prochaine lecture.',
    language: 'Langue', automatic: 'Celle du navigateur', origins: 'Applications web autorisées (une adresse par ligne)',
    originsHint: 'Seulement pour une application ouverte dans le navigateur. Elle pourra chercher dans tes copies, jamais les modifier.',
    save: 'Enregistrer', saved: 'Enregistré.', connect: 'Brancher mon IA',
    connectHint: 'Pour une application qui parle MCP, ajoute ce serveur dans sa configuration (le format peut varier).',
    copy: 'Copier', copied: 'Copié.', queued: 'En attente', reading: 'Lecture des règles et du sitemap…',
    progress: (d, s) => `Lecture des pages (${d} / ${s})`, fresh: 'À jour', stale: (h) => `Lu il y a ${h} h`,
    stopped: 'Arrêté', pages: (n) => `${n} page${n > 1 ? 's' : ''}`, stop: 'Arrêter', refresh: 'Actualiser', resume: 'Reprendre',
    remove: 'Ne plus suivre', confirmRemove: (s) => `Ne plus suivre ${s} et effacer sa copie ?`, details: 'Détails',
    back: 'Retour', sitemap: 'Sitemap', size: 'Taille', updated: 'Dernière lecture', changes: 'Changements',
    changed: (c) => `${c.added} ajoutées, ${c.removed} retirées, ${c.modified} modifiées`, skipped: 'Pages ignorées',
    paid: (n) => (n > 1 ? `${n} pages réservées aux abonnés ont été ignorées.` : '1 page réservée aux abonnés a été ignorée.'), unsigned: 'lecture en cours',
    suspicious: 'texte suspect retiré', published: 'publié le', modified: 'modifié le', fetched: 'lu le',
    offline: 'MARWEB ne répond plus. Est-il toujours lancé ?',
    rhythm: 'Rythme de lecture', every: (n) => (n === 1 ? 'chaque jour' : `tous les ${n} jours`),
    slowed: (n) => `Il change peu : ses pages sont revues tous les ${n} jours. Règles et sitemap sont vérifiés chaque jour.`,
    retry: (d) => `Nouvel essai le ${d}.`, askedTitle: 'Demandés mais pas suivis', times: (n) => `${n} fois`, follow: 'Suivre',
    share: 'Partager', unshare: 'Ne plus partager', shareNew: 'Partager ce site avec les pairs (ils verront ton adresse IP)',
    confirmShare: (s) => `Partager ${s} ? Les pairs verront ton adresse IP, sauront que tu as ce site et pourront en télécharger les pages depuis ta machine. MARWEB ouvrira un port sur cette machine.`,
    waiting: 'En attente d’une copie chez les pairs', readNow: 'Lire maintenant', sharing: 'Partage', yes: 'oui', no: 'non',
    shared: 'Partagé', rank: (r) => (r <= 3 ? `rang ${r} : tu lis le site à la source` : `rang ${r} : tu reçois les pages des autres`),
    onPeers: (p) => `${p} % des pages vérifiées chez les pairs (7 jours)`, available: 'Chez les pairs', received: 'Reçues des pairs',
    noPeer: 'Aucun pair connu : ajoute une adresse dans les réglages.', fromPeer: 'reçu d’un pair',
    peers: 'Pairs à contacter (une adresse hôte:port par ligne)', peersHint: 'Il suffit d’un pair : les autres se découvrent par lui. Sur une même machine ou un même réseau, mets l’adresse de l’autre des deux côtés.',
    publicAddress: 'Mon adresse vue par les autres (facultatif)', publicHint: 'À remplir derrière une box ou une redirection de port, sous la forme hôte:port.',
    listening: (p) => `MARWEB écoute les pairs sur le port ${p}.`, local: (l) => `Sur ton réseau : ${l}.`, known: (n) => `Annonces reçues : ${n}.`,
    silent: 'Rien n’écoute : aucun site n’est partagé.',
    sharingTitle: (n) => (n === 0 ? 'Partage désactivé (réglage de départ)' : `Partage activé pour ${n} site${n > 1 ? 's' : ''}`),
    shareOff: 'Désactivé : ta machine lit les sites et les garde pour toi. Rien n’est envoyé à des pairs et aucun port ne leur est ouvert. Les sites lus voient tes demandes, comme avec un navigateur.',
    shareOn: 'Activé, site par site : tu sers ce site aux pairs et tu peux recevoir leur copie de ce même site. Sans partage, pas de réception.',
    shareSeen: 'Ce que les pairs voient alors : ton adresse IP, l’adresse de chaque site partagé, une clé propre à ce site, les moments où tu es joignable et les dates de lecture inscrites dans la copie. Les échanges entre pairs ne sont pas chiffrés.',
    shareCost: 'Ce que ça coûte : de la bande passante quand un pair prend des pages, et un port ouvert sur ta machine tant qu’un site est partagé.',
    shareNever: 'Jamais envoyés aux pairs : tes recherches, ton journal hebdomadaire, tes clés privées, les sites non partagés.',
    files: 'Mes fichiers', filesHint: 'Les copies, les clés et les réglages sont dans ce dossier, sur cette machine.', file: 'Fichier', copyPath: 'Copier le chemin',
    problem: {
      robots: 'Ce site refuse les robots comme MARWEB. Il n’est pas lu.',
      tdm: 'Ce site réserve ses droits sur la fouille de textes. Il n’est pas lu.',
      blocked: 'Ce site bloque l’accès automatique ou demande une connexion.',
      'no-sitemap': 'Aucun sitemap trouvé à cette adresse.', unreachable: 'Le site ne répond pas : ta connexion, ou le site qui refuse les lectures automatiques.',
      'blocked-address': 'Cette adresse n’est pas sur l’Internet public.', 'rate-limited': 'Le site demande de ralentir : lecture arrêtée.',
      shrunk: 'Le sitemap a perdu plus de la moitié de ses pages : l’ancienne copie est gardée.', empty: 'Aucune page à garder.',
      error: 'Erreur inattendue (voir le terminal).',
    },
    reason: {
      robots: 'interdites par robots.txt', tdm: 'droits réservés', auth: 'connexion demandée ou robot bloqué', paywall: 'payantes',
      gone: 'disparues', 'http-error': 'erreur du serveur', redirect: 'redirigées ailleurs', 'not-html': 'pas des pages web',
      'too-large': 'trop grosses', empty: 'sans texte', 'blocked-address': 'adresse non publique', network: 'erreur réseau',
    },
    missing: {
      no_match: 'Rien dans tes copies ne correspond.', site_not_followed: 'Aucun site à chercher. Ajoute-en un.',
      crawl_in_progress: 'Rien pour l’instant : la lecture est en cours.', site_refused: 'Ce site refuse d’être lu : il n’y a pas de copie.',
    },
    errors: {
      bad_address: 'Ce n’est pas une adresse web.', site_limit: 'Tu suis déjà 10 sites. Lequel remplacer ?',
      bad_settings: 'Réglage refusé : vérifie les adresses (application : http://127.0.0.1:8080 ; pair : 127.0.0.1:6281).', bad_argument: 'Écris ce que tu cherches.',
    },
  },
  en: {
    settings: 'Settings', addLabel: 'Address of the site (for example example.org). Its sitemap is looked for automatically.', add: 'Add',
    searchLabel: 'Search your copies', search: 'Search', latest: 'latest first', allSites: 'All sites',
    slots: (n, max) => `${n} / ${max} sites`, maxPages: 'Pages per site at most',
    maxHint: '300 for a light copy (about 4 MB per site, search index included), 5,000 by default (about 60 MB). Applies from the next reading.',
    language: 'Language', automatic: 'The browser’s', origins: 'Allowed web applications (one address per line)',
    originsHint: 'Only for an application opened in the browser. It can search your copies, never change them.',
    save: 'Save', saved: 'Saved.', connect: 'Connect my AI',
    connectHint: 'For an application that speaks MCP, add this server to its configuration (the format may differ).',
    copy: 'Copy', copied: 'Copied.', queued: 'Waiting', reading: 'Reading the rules and the sitemap…',
    progress: (d, s) => `Reading pages (${d} / ${s})`, fresh: 'Up to date', stale: (h) => `Read ${h} h ago`,
    stopped: 'Stopped', pages: (n) => `${n} page${n === 1 ? '' : 's'}`, stop: 'Stop', refresh: 'Refresh', resume: 'Resume',
    remove: 'Unfollow', confirmRemove: (s) => `Unfollow ${s} and erase its copy?`, details: 'Details', back: 'Back',
    sitemap: 'Sitemap', size: 'Size', updated: 'Last reading', changes: 'Changes',
    changed: (c) => `${c.added} added, ${c.removed} removed, ${c.modified} modified`, skipped: 'Skipped pages',
    paid: (n) => (n === 1 ? '1 subscriber-only page was skipped.' : `${n} subscriber-only pages were skipped.`), unsigned: 'still being read',
    suspicious: 'suspicious text removed', published: 'published', modified: 'modified', fetched: 'read',
    offline: 'MARWEB is not answering. Is it still running?',
    rhythm: 'Reading pace', every: (n) => (n === 1 ? 'every day' : `every ${n} days`),
    slowed: (n) => `It changes little: its pages are gone through every ${n} days. Rules and sitemap are checked every day.`,
    retry: (d) => `Next try on ${d}.`, askedTitle: 'Asked for, not followed', times: (n) => (n === 1 ? 'once' : `${n} times`), follow: 'Follow',
    share: 'Share', unshare: 'Stop sharing', shareNew: 'Share this site with peers (they will see your IP address)',
    confirmShare: (s) => `Share ${s}? Peers will see your IP address, know that you hold this site, and be able to download its pages from your machine. MARWEB will open a port on this machine.`,
    waiting: 'Waiting for a copy from the peers', readNow: 'Read now', sharing: 'Sharing', yes: 'yes', no: 'no',
    shared: 'Shared', rank: (r) => (r <= 3 ? `rank ${r}: you read the site at the source` : `rank ${r}: you receive the pages from others`),
    onPeers: (p) => `${p}% of the pages checked with peers (7 days)`, available: 'With peers', received: 'Received from peers',
    noPeer: 'No peer known: add an address in the settings.', fromPeer: 'received from a peer',
    peers: 'Peers to contact (one host:port address per line)', peersHint: 'One peer is enough: the others are found through it. On one machine or one network, give each the address of the other.',
    publicAddress: 'My address as others see it (optional)', publicHint: 'Needed behind a router or a port forward, as host:port.',
    listening: (p) => `MARWEB listens for peers on port ${p}.`, local: (l) => `On your network: ${l}.`, known: (n) => `Announcements received: ${n}.`,
    silent: 'Nothing is listening: no site is shared.',
    sharingTitle: (n) => (n === 0 ? 'Sharing is off (starting setting)' : `Sharing is on for ${n} site${n > 1 ? 's' : ''}`),
    shareOff: 'Off: your machine reads the sites and keeps them for you. Nothing is sent to peers and no port is opened to them. The sites you read see your requests, as with a browser.',
    shareOn: 'On, site by site: you serve this site to peers and can receive their copy of that same site. No sharing, no receiving.',
    shareSeen: 'What peers then see: your IP address, the address of each shared site, a key specific to that site, when you can be reached, and the reading dates written in the copy. Exchanges between peers are not encrypted.',
    shareCost: 'What it costs: bandwidth when a peer takes pages, and a port open on your machine while a site is shared.',
    shareNever: 'Never sent to peers: your searches, your weekly journal, your private keys, the sites you do not share.',
    files: 'My files', filesHint: 'The copies, the keys and the settings are in this folder, on this machine.', file: 'File', copyPath: 'Copy the path',
    problem: {
      robots: 'This site refuses robots such as MARWEB. It is not read.',
      tdm: 'This site reserves text and data mining rights. It is not read.',
      blocked: 'This site blocks automated access or asks for a sign-in.', 'no-sitemap': 'No sitemap found at this address.',
      unreachable: 'The site does not answer: your connection, or the site refusing automated reading.', 'blocked-address': 'This address is not on the public Internet.',
      'rate-limited': 'The site asks to slow down: reading stopped.',
      shrunk: 'The sitemap lost more than half of its pages: the old copy is kept.', empty: 'No page to keep.',
      error: 'Unexpected error (see the terminal).',
    },
    reason: {
      robots: 'forbidden by robots.txt', tdm: 'rights reserved', auth: 'sign-in required or robot blocked', paywall: 'paid',
      gone: 'gone', 'http-error': 'server error', redirect: 'redirected elsewhere', 'not-html': 'not web pages',
      'too-large': 'too large', empty: 'without text', 'blocked-address': 'non-public address', network: 'network error',
    },
    missing: {
      no_match: 'Nothing in your copies matches.', site_not_followed: 'No site to search. Add one.',
      crawl_in_progress: 'Nothing yet: the reading is in progress.', site_refused: 'This site refuses to be read: there is no copy.',
    },
    errors: {
      bad_address: 'This is not a web address.', site_limit: 'You already follow 10 sites. Which one should go?',
      bad_settings: 'Setting refused: check the addresses (application: http://127.0.0.1:8080; peer: 127.0.0.1:6281).', bad_argument: 'Type what you are looking for.',
    },
  },
};

const token = document.querySelector('meta[name="marweb-token"]').content;
// Set when other programs of this device can reach the port: they then need the token.
const isPrivate = document.querySelector('meta[name="marweb-private"]').content === '1';
const $ = (selector) => document.querySelector(selector);
let t = TEXT.fr;
let sites = [];
let asked = [];
let peering = { port: null, address: null, local: [], known: 0 };
let contacts = 0;
let files = { dir: '', sites: {} };
let max = 10;
let shown = '';

/** Builds an element. Strings become text nodes. */
function h(tag, props = {}, ...children) {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return element;
}

async function api(method, path, body) {
  const write = method !== 'GET';
  const response = await fetch(`/marweb/v1/${path}`, {
    method,
    headers: write ? { 'x-marweb-token': token, 'content-type': 'application/json' } : { 'x-marweb-token': token },
    body: write && method !== 'DELETE' ? JSON.stringify(body ?? {}) : undefined,
  });
  if (response.status === 204) return null;
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error?.message), { code: data.error?.code });
  return data;
}

function translate(language) {
  const code = language || (navigator.language.startsWith('fr') ? 'fr' : 'en');
  t = TEXT[code];
  document.documentElement.lang = code;
  for (const element of document.querySelectorAll('[data-t]')) element.textContent = t[element.dataset.t];
  shown = '';
}

const date = (iso) => (iso ? new Date(iso).toLocaleDateString(document.documentElement.lang, { dateStyle: 'medium' }) : '—');
function size(bytes) {
  const big = bytes >= 2 ** 20;
  const number = (bytes / (big ? 2 ** 20 : 1024)).toLocaleString(document.documentElement.lang, { maximumFractionDigits: big ? 1 : 0 });
  return `${number} ${document.documentElement.lang === 'fr' ? (big ? 'Mo' : 'Ko') : big ? 'MB' : 'KB'}`;
}
const busy = (site) => site.status === 'crawling' || site.status === 'queued';
const percent = (share) => Math.floor(share * 100);

function statusLine(site) {
  if (site.status === 'queued') return t.queued;
  if (site.status === 'crawling') return site.selected ? t.progress(site.done, site.selected) : t.reading;
  if (site.status === 'stopped') return t.stopped;
  if (site.status === 'waiting') return t.waiting;
  if (site.status === 'ready') {
    const hours = Math.floor((Date.now() - Date.parse(site.lastSuccessAt)) / 3_600_000);
    return `${hours < 24 ? t.fresh : t.stale(hours)} · ${t.pages(site.pages)}`;
  }
  return t.problem[site.problem] ?? t.problem.error;
}

function copyButton(text, label = t.copyPath) {
  return h('button', {
    type: 'button',
    className: 'quiet',
    onclick: async (event) => {
      await navigator.clipboard.writeText(text);
      event.target.textContent = t.copied;
    },
  }, label);
}

const path = (file) => h('span', {}, h('code', { className: 'path' }, file), copyButton(file));

/** What sharing does, costs and shows, in plain words and always in sight. */
function sharingHelp() {
  const count = sites.filter((s) => s.shared).length;
  return [
    h('h2', {}, t.sharingTitle(count)),
    ...[t.shareOff, t.shareOn, t.shareSeen, t.shareCost, t.shareNever].map((text) => h('p', {}, text)),
  ];
}

const act = (method, path) => async () => {
  await api(method, path);
  await poll();
};

/** Sharing is always a choice made knowing what it tells others. */
function shareButton(site) {
  const run = act('POST', `sites/${site.id}/${site.shared ? 'unshare' : 'share'}`);
  return h('button', {
    type: 'button',
    className: 'quiet',
    onclick: () => (site.shared || confirm(t.confirmShare(site.host)) ? run() : undefined),
  }, site.shared ? t.unshare : t.share);
}

function sharingLine(site) {
  if (!site.shared) return null;
  if (peering.known === 0 && contacts === 0) return `${t.shared} · ${t.noPeer}`;
  return [t.shared, site.rank ? t.rank(site.rank) : null, site.available === null ? null : t.onPeers(percent(site.available))]
    .filter(Boolean)
    .join(' · ');
}

function actions(site) {
  return h('div', { className: 'actions' },
    busy(site) || site.status === 'waiting'
      ? h('button', { type: 'button', onclick: act('POST', `sites/${site.id}/stop`) }, t.stop)
      : h('button', { type: 'button', onclick: act('POST', `sites/${site.id}/refresh`) }, site.status === 'stopped' ? t.resume : t.refresh),
    site.status === 'waiting' ? h('button', { type: 'button', onclick: act('POST', `sites/${site.id}/refresh`) }, t.readNow) : null,
    site.status === 'refused' ? null : shareButton(site),
    h('button', {
      type: 'button',
      className: 'quiet',
      onclick: async () => {
        if (!confirm(t.confirmRemove(site.host))) return;
        await act('DELETE', `sites/${site.id}`)();
        location.hash = '';
      },
    }, t.remove),
  );
}

function card(site) {
  return h('li', { className: `card ${site.status}` },
    h('div', { className: 'title' }, h('strong', {}, site.host), h('a', { href: `#site/${site.id}` }, t.details)),
    h('p', {}, statusLine(site)),
    site.status === 'crawling' && site.selected ? h('progress', { max: site.selected, value: site.done }) : null,
    site.skipped.paywall ? h('p', { className: 'hint' }, t.paid(site.skipped.paywall)) : null,
    site.status === 'ready' && site.everyDays > 1 ? h('p', { className: 'hint' }, t.slowed(site.everyDays)) : null,
    !busy(site) && site.retryAt ? h('p', { className: 'hint' }, t.retry(date(site.retryAt))) : null,
    site.shared ? h('p', { className: 'hint' }, sharingLine(site)) : null,
    actions(site),
  );
}

function sheet(site) {
  const row = (label, value) => [h('dt', {}, label), h('dd', {}, value)];
  const skipped = Object.entries(site.skipped);
  return [
    h('a', { href: '#' }, `← ${t.back}`),
    h('h1', {}, site.host),
    h('p', {}, statusLine(site)),
    h('dl', {},
      ...row(t.sitemap, site.sitemapUrl ?? site.input),
      ...row(t.size, size(site.bytes)),
      ...row(t.updated, date(site.lastRunAt)),
      ...(site.status === 'ready' ? row(t.rhythm, t.every(site.everyDays)) : []),
      ...(files.sites[site.id] ? row(t.file, path(files.sites[site.id])) : []),
      ...row(t.sharing, site.shared ? t.yes : t.no),
      ...(site.shared && site.available !== null ? row(t.available, t.onPeers(percent(site.available))) : []),
      ...(site.shared && site.obtained ? row(t.received, t.pages(site.obtained)) : []),
      ...(site.changes ? row(t.changes, t.changed(site.changes)) : []),
    ),
    skipped.length ? h('h2', {}, t.skipped) : null,
    h('ul', {}, ...skipped.map(([reason, n]) => h('li', {}, `${n} — ${t.reason[reason] ?? reason}`))),
    actions(site),
    site.status === 'refused' ? null : h('div', { className: 'explain' }, ...sharingHelp()),
  ].filter(Boolean);
}

/** A site someone, often the AI, looked for here: following it stays the user's choice. */
function suggestion({ site, times }) {
  return h('li', {},
    h('span', {}, `${site} · ${t.times(times)}`),
    h('button', { type: 'button', className: 'quiet', onclick: () => add(site) }, t.follow),
  );
}

/** Redraws only when something changed, so that a click is never lost. */
function draw() {
  const view = location.hash.startsWith('#site/') ? 'site' : location.hash === '#settings' ? 'settings' : 'home';
  for (const section of document.querySelectorAll('main > section')) section.hidden = section.id !== view;
  const signature = JSON.stringify([location.hash, sites, asked, peering, contacts, files, document.documentElement.lang, new Date().getHours()]);
  if (signature === shown) return;
  shown = signature;
  // Offered once a peer is configured: before that there is nobody to share with.
  $('#share-row').hidden = contacts === 0;
  $('#peering').textContent = peering.port === null
    ? t.silent
    : [t.listening(peering.port), peering.local.length ? t.local(peering.local.join(', ')) : '', t.known(peering.known)]
        .filter(Boolean)
        .join(' ');
  $('#sharing').replaceChildren(...sharingHelp());
  $('#folder').replaceChildren(path(files.dir));
  $('#slots').textContent = t.slots(sites.filter((s) => s.status !== 'refused').length, max);
  $('#sites').replaceChildren(...sites.map(card));
  $('#asked').hidden = asked.length === 0;
  $('#asked').replaceChildren(h('h2', {}, t.askedTitle), h('ul', {}, ...asked.map(suggestion)));
  const chosen = $('#scope').value;
  $('#scope').replaceChildren(
    h('option', { value: '' }, t.allSites),
    ...sites.map((s) => h('option', { value: s.host }, s.host)),
  );
  $('#scope').value = sites.some((s) => s.host === chosen) ? chosen : '';
  if (view === 'site') {
    const site = sites.find((s) => s.id === location.hash.slice(6));
    if (site) $('#site').replaceChildren(...sheet(site));
    else location.hash = '';
  }
}

async function poll() {
  try {
    ({ sites, max } = await api('GET', 'sites'));
    ({ asked } = await api('GET', 'asked'));
    peering = await api('GET', 'peers');
    files = await api('GET', 'files');
    draw();
    $('#add-error').dataset.offline && ($('#add-error').textContent = '');
  } catch {
    $('#add-error').textContent = t.offline;
    $('#add-error').dataset.offline = '1';
  }
}

function result(source) {
  const link = /^https?:\/\//.test(source.url)
    ? h('a', { href: source.url, target: '_blank', rel: 'noopener noreferrer' }, source.title || source.url)
    : h('span', {}, source.title || source.url);
  const notes = [
    source.site,
    `${t[source.dateKind]} ${date(source.date)}`,
    source.signedBy === null ? t.unsigned : null,
    source.flags.includes('injection-removed') ? t.suspicious : null,
    source.flags.includes('from-peer') ? t.fromPeer : null,
  ].filter(Boolean);
  return h('article', {}, h('h3', {}, link), h('p', { className: 'hint' }, notes.join(' · ')), h('p', { className: 'passage' }, source.passage));
}

async function add(url, share = false) {
  delete $('#add-error').dataset.offline;
  $('#add-error').textContent = '';
  try {
    await api('POST', 'sites', { url, share });
    $('#address').value = '';
    $('#share-new').checked = false;
    await poll();
  } catch (error) {
    $('#add-error').textContent = t.errors[error.code] ?? error.message;
  }
}

$('#add').addEventListener('submit', (event) => {
  event.preventDefault();
  void add($('#address').value, $('#share-new').checked && contacts > 0);
});

$('#search').addEventListener('submit', async (event) => {
  event.preventDefault();
  const params = new URLSearchParams({ q: $('#q').value.trim(), site: $('#scope').value, limit: '10' });
  if ($('#latest').checked) params.set('sort', 'date');
  try {
    const reply = await api('GET', `search?${params}`);
    $('#results').replaceChildren(...(reply.found ? reply.sources.map(result) : [h('p', {}, t.missing[reply.reason])]));
  } catch (error) {
    $('#results').replaceChildren(h('p', { className: 'error' }, t.errors[error.code] ?? error.message));
  }
});

async function loadSettings() {
  const settings = await api('GET', 'settings');
  translate(settings.language);
  $('#max').value = settings.maxPages;
  $('#language').value = settings.language;
  $('#origins').value = settings.origins.join('\n');
  contacts = settings.peers.length;
  $('#peers').value = settings.peers.join('\n');
  $('#public').value = settings.publicAddress;
  const mcp = { url: `${location.origin}/mcp` };
  if (isPrivate) mcp.headers = { Authorization: `Bearer ${token}` };
  $('#config').textContent = JSON.stringify({ mcpServers: { marweb: mcp } }, null, 2);
}

$('#prefs').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await api('PATCH', 'settings', {
      maxPages: Number($('#max').value),
      language: $('#language').value,
      origins: $('#origins').value.split('\n').map((line) => line.trim().replace(/\/$/, '')).filter(Boolean),
      peers: $('#peers').value.split('\n').map((line) => line.trim()).filter(Boolean),
      publicAddress: $('#public').value.trim(),
    });
    await loadSettings();
    draw();
    $('#saved').textContent = t.saved;
  } catch (error) {
    $('#saved').textContent = t.errors[error.code] ?? error.message;
  }
});

$('#copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText($('#config').textContent);
  $('#copy').textContent = t.copied;
});

window.addEventListener('hashchange', () => {
  $('#saved').textContent = '';
  draw();
});

await loadSettings();
await poll();
setInterval(poll, 2000);
