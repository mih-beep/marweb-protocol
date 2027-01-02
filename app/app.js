// The local interface. Titles and passages come from the web: they are only ever
// inserted as text, never as HTML, because this page holds the token.
const TEXT = {
  fr: {
    settings: 'Réglages', addLabel: 'Site à suivre', add: 'Ajouter',
    addPlaceholder: 'URL du site (ex. example.org) — le sitemap est trouvé automatiquement',
    addHint: 'Plusieurs sites : une adresse par ligne (Maj + Entrée pour aller à la ligne).',
    addMany: (n) => `Suivre ${n} sites`, queueHint: (n) => `Ils seront lus un par un. Places libres : ${n}.`,
    navPeers: 'Pairs', navBlocked: 'Blocages',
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
    silent: 'Rien n’écoute : aucun site partagé, échange par invitation et adoption désactivés.',
    sharingTitle: (n) => (n === 0 ? 'Partage désactivé (réglage de départ)' : `Partage activé pour ${n} site${n > 1 ? 's' : ''}`),
    shareOff: 'Désactivé : ta machine lit les sites et les garde pour toi. Rien n’est envoyé à des pairs et aucun port ne leur est ouvert. Les sites lus voient tes demandes, comme avec un navigateur.',
    shareOn: 'Activé, site par site : tu sers ce site aux pairs et tu peux recevoir leur copie de ce même site. Sans partage, pas de réception.',
    shareSeen: 'Ce que les pairs voient alors : ton adresse IP, l’adresse de chaque site partagé, une clé propre à ce site, les moments où tu es joignable et les dates de lecture inscrites dans la copie. Les échanges du partage public ne sont pas chiffrés (ceux avec un pair invité le sont).',
    shareCost: 'Ce que ça coûte : de la bande passante quand un pair prend des pages, et un port ouvert sur ta machine tant qu’un site est partagé.',
    shareNever: 'Jamais envoyés aux pairs : tes recherches, ton journal hebdomadaire, tes clés privées, les sites non partagés.',
    files: 'Mes fichiers', filesHint: 'Les copies, les clés et les réglages sont dans ce dossier, sur cette machine. Ce que tu télécharges avec les boutons arrive, lui, dans le dossier Téléchargements de ton navigateur (souvent ~/Downloads).',
    file: 'Fichier', copyPath: 'Copier le chemin', kept: (n, size) => `${n} gardée${n > 1 ? 's' : ''} · ${size}`,
    discovered: 'Pas de sitemap : les pages sont trouvées en suivant les liens. Gardé pour toi, non échangé avec les pairs.',
    truncated: 'Place pleine : des pages ont été laissées de côté (Réglages, section Place et sites).',
    adopted: 'Adopté : le réseau en gardait trop peu.', notServed: 'Au-delà de la part donnée au réseau : non servi.',
    pace: 'Rythme de ce site', paceAuto: 'Automatique (selon les changements)',
    paceHours: (h) => (h === 168 ? 'Chaque semaine' : `Toutes les ${h} h`),
    paceHint: 'Un rythme court coûte de la batterie, des données et de la place surtout quand le site change. Un site calme qui date ses pages ne coûte presque rien, même toutes les 2 h. Les règles du site et ses délais passent toujours avant.',
    paceUndated: 'Ce site ne date pas toutes ses pages : à chaque lecture, elles sont toutes redemandées.',
    download: 'Télécharger', downloadAll: 'Télécharger .marweb', choosePages: 'Choisir des pages…', closePages: 'Fermer le choix',
    downloadChosen: (n) => `Télécharger ${n} page${n > 1 ? 's' : ''}`, filter: 'Filtrer par titre ou adresse',
    checkShown: (n) => `Tout cocher (${n})`, checkNone: 'Tout décocher', more: (n) => `… ${n} autres : affine le filtre.`,
    asMarweb: 'Copie signée (.marweb)', asJson: 'Lisible : JSON', asMarkdown: 'Lisible : Markdown',
    downloadHint: 'Le fichier .marweb d’une sélection est signé à nouveau avec une clé qui ne sert qu’une fois. JSON et Markdown sont pour la lecture, sans preuve.',
    downloadAndroid: 'Le téléchargement n’est pas disponible dans l’application Android pour l’instant.',
    otherSettings: 'Autres réglages', extension: 'Place et sites', usage: (used, of, n, places, words) => `Utilisé : ${used} sur ${of} · ${n} / ${places} sites · ${words} mots.`,
    extensionHint: 'Au départ : 10 sites et 600 Mo de copies et d’index (garde environ 1 Go libre : le reste sert de marge). Ce sont des maximums : ne pas les remplir ne coûte rien.',
    extraMB: 'Place en plus (Mo)', extraWords: 'Ou en millions de mots (environ 12 Mo le million)', extraSites: 'Sites en plus',
    generous: 'Mode généreux : la place et les sites en plus servent aussi au réseau',
    generousHint: 'Désactivé : l’extension est ton confort personnel ; le réseau reçoit au plus 10 sites et 600 Mo. Activé : plus de bande passante envoyée.',
    adoption: 'Adoption', adopt: 'Adopter des sites en manque chez les pairs',
    adoptHint: 'Désactivé au départ. Activé : MARWEB mesure ce que le réseau garde des sites que tu approuves ici, en lisant quelques pages pour contrôler les copies ; les pairs contactés voient alors ton adresse IP et ces sites. S’il en manque un, il le suit sur une place libre et le partage. Il faut au moins un pair à contacter. Tes propres sites passent toujours avant.',
    approved: 'Sites que tu approuves (une adresse par ligne, 20 au plus)',
    friends: 'Pairs de confiance',
    friendsIntro: 'Deux personnes qui se connaissent échangent les sites qu’elles choisissent, sans annuaire ni serveur. Indépendant du partage public.',
    friendsDoes: 'Ce que ça fait : tu colles l’identifiant de l’autre, il accepte, puis chacun coche les sites. Un site ne circule que si vous l’avez coché tous les deux.',
    friendsCost: 'Ce que ça coûte : un port ouvert sur ta machine tant que c’est activé, et un peu de bande passante. Au moins l’une des deux machines doit pouvoir être jointe (même réseau, adresse publique, ou port 6281 redirigé).',
    friendsSeen: 'Ce que le pair voit : ton adresse IP, tes clés publiques, les sites que tu coches pour lui et les dates de lecture. Les messages sont chiffrés entre vous deux ; ce chiffrement n’a pas été audité.',
    friendsNever: 'Jamais envoyés : tes recherches, tes autres sites, ton journal, tes clés privées.',
    friendsOn: 'Activer l’échange par invitation', myId: 'Mon identifiant', copyId: 'Copier mon identifiant',
    myIdHint: 'Envoie-le par le moyen de ton choix, à quelqu’un de confiance seulement : il contient ton adresse IP.',
    fingerprint: (id) => `Empreinte : ${id.match(/.{4}/g).join(' ')}`, addresses: (a) => `Adresses indiquées : ${a}`,
    addPeer: 'Ajouter un pair', theirId: 'Colle son identifiant', theirLabel: 'Son nom pour toi (reste ici, jamais envoyé)',
    askedBy: 'Demande d’échange', accept: 'Accepter', refuse: 'Refuser', revoke: 'Révoquer', forget: 'Retirer de la liste',
    confirmRevoke: 'Révoquer ce pair ? L’échange s’arrête ; les copies déjà reçues restent des deux côtés.',
    checkNow: 'Vérifier maintenant', noPeers: 'Aucun pair pour l’instant.',
    status: {
      invited: 'En attente de sa réponse. La demande arrivera quand sa machine sera en ligne.', asked: 'Te demande d’échanger.',
      refused: 'Tu as refusé.', trusted: 'Pair de confiance', revoked: 'Révoqué. Sa machine l’apprendra à la prochaine rencontre.', ended: 'Terminé par ce pair.',
    },
    lastSeen: (d) => `Vu le ${d}`, mine: 'Sites que je partage avec ce pair', theirs: 'Ce pair partage', followShare: 'Ajouter et échanger',
    exchanged: 'échangé', tickIt: 'coche-le ci-dessus pour échanger', rename: 'Nom',
    blockedTitle: 'Sites désirés mais bloqués',
    blockedIntro: 'MARWEB ne contourne aucun blocage : il le note. Cette liste reste sur ta machine. Chaque site est revu chaque jour, par ses règles seulement.',
    blockedNone: 'Aucun blocage pour l’instant.', blockedFree: 'Site public et gratuit bloqué', declareFree: 'Ce site est public et gratuit (c’est toi qui le dis)',
    knownFree: 'Contenu libre connu', partialBlock: 'Une partie des pages seulement.', checked: (d) => `Vérifié le ${d}`, drop: 'Retirer de la liste',
    motif: {
      robots_disallow: 'Interdit par robots.txt', tdmrep_optout: 'Droits réservés (TDMRep)', http_401: 'Connexion demandée (401)',
      http_403: 'Accès refusé (403)', paywall: 'Pages payantes', captcha: 'Vérification anti-robot', dns_timeout: 'Pas de réponse (nom ou délai)', other: 'Autre blocage',
    },
    category: { refusal: 'Refus explicite du site', technical: 'Blocage technique, pas forcément voulu', restricted: 'Accès réservé (légitime)' },
    exportBlocked: 'Exporter la liste (sans donnée personnelle)',
    exportHint: 'Rien n’est publié par MARWEB : l’export est un fichier que tu envoies toi-même, si tu le veux. Ne t’en sers pas pour harceler un site.',
    problem: {
      robots: 'Ce site refuse les robots comme MARWEB. Il n’est pas lu.',
      tdm: 'Ce site réserve ses droits sur la fouille de textes. Il n’est pas lu.',
      blocked: 'Ce site bloque l’accès automatique ou demande une connexion.',
      'no-sitemap': 'Aucun sitemap trouvé à cette adresse.', unreachable: 'Le site ne répond pas : ta connexion, ou le site qui refuse les lectures automatiques.',
      'blocked-address': 'Cette adresse n’est pas sur l’Internet public.', 'rate-limited': 'Le site demande de ralentir : lecture arrêtée.',
      shrunk: 'Le sitemap a perdu plus de la moitié de ses pages : l’ancienne copie est gardée.', empty: 'Aucune page à garder.',
      error: 'Erreur inattendue (voir le terminal).', quota: 'Plus de place pour ce site : ajoute de la place dans les réglages ou retire un site.',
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
      bad_address: 'Ce n’est pas une adresse web.', site_limit: (n) => `Tu suis déjà ${n} sites. Lequel remplacer ? Tu peux aussi ajouter des places dans les réglages.`,
      share_limit: 'C’est plus que ce que ta machine donne au réseau (10 sites et 600 Mo, sauf en mode généreux).',
      cannot_share: 'Un site sans sitemap ne s’échange pas.', bad_export: 'Rien à télécharger avec ce choix.',
      bad_identifier: 'Identifiant incomplet ou abîmé : colle-le en entier.', own_identifier: 'C’est ton propre identifiant.',
      unknown_peer: 'Ce pair n’est plus dans la liste.', unknown_site: 'Ce site n’est plus dans la liste.',
      bad_settings: 'Réglage refusé : vérifie les adresses (application : http://127.0.0.1:8080 ; pair : 127.0.0.1:6281).', bad_argument: 'Écris ce que tu cherches.',
    },
  },
  en: {
    settings: 'Settings', addLabel: 'Site to follow', add: 'Add',
    addPlaceholder: 'Site URL (e.g. example.org) — the sitemap is found automatically',
    addHint: 'Several sites: one address per line (Shift + Enter for a new line).',
    addMany: (n) => `Follow ${n} sites`, queueHint: (n) => `They will be read one by one. Free places: ${n}.`,
    navPeers: 'Peers', navBlocked: 'Blocked',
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
    silent: 'Nothing is listening: no site is shared, exchange by invitation and adoption are off.',
    sharingTitle: (n) => (n === 0 ? 'Sharing is off (starting setting)' : `Sharing is on for ${n} site${n > 1 ? 's' : ''}`),
    shareOff: 'Off: your machine reads the sites and keeps them for you. Nothing is sent to peers and no port is opened to them. The sites you read see your requests, as with a browser.',
    shareOn: 'On, site by site: you serve this site to peers and can receive their copy of that same site. No sharing, no receiving.',
    shareSeen: 'What peers then see: your IP address, the address of each shared site, a key specific to that site, when you can be reached, and the reading dates written in the copy. Exchanges of public sharing are not encrypted (those with an invited peer are).',
    shareCost: 'What it costs: bandwidth when a peer takes pages, and a port open on your machine while a site is shared.',
    shareNever: 'Never sent to peers: your searches, your weekly journal, your private keys, the sites you do not share.',
    files: 'My files', filesHint: 'The copies, the keys and the settings are in this folder, on this machine. What you download with the buttons goes to your browser’s download folder instead (often ~/Downloads).',
    file: 'File', copyPath: 'Copy the path', kept: (n, size) => `${n} kept · ${size}`,
    discovered: 'No sitemap: the pages are found by following links. Kept for you, not exchanged with peers.',
    truncated: 'No room left: some pages were left out (Settings, section Space and sites).',
    adopted: 'Adopted: the network kept too little of it.', notServed: 'Beyond what you give the network: not served.',
    pace: 'Pace of this site', paceAuto: 'Automatic (follows the changes)',
    paceHours: (h) => (h === 168 ? 'Every week' : `Every ${h} h`),
    paceHint: 'A short pace costs battery, data and space mostly when the site changes. A quiet site that dates its pages costs almost nothing, even every 2 h. The site’s rules and delays always come first.',
    paceUndated: 'This site does not date all its pages: each reading asks for all of them again.',
    download: 'Download', downloadAll: 'Download .marweb', choosePages: 'Choose pages…', closePages: 'Close the choice',
    downloadChosen: (n) => `Download ${n} page${n === 1 ? '' : 's'}`, filter: 'Filter by title or address',
    checkShown: (n) => `Tick all (${n})`, checkNone: 'Untick all', more: (n) => `… ${n} more: narrow the filter.`,
    asMarweb: 'Signed copy (.marweb)', asJson: 'Readable: JSON', asMarkdown: 'Readable: Markdown',
    downloadHint: 'The .marweb file of a selection is signed again with a key used only once. JSON and Markdown are for reading, without proof.',
    downloadAndroid: 'Downloading is not available in the Android application for now.',
    otherSettings: 'Other settings', extension: 'Space and sites', usage: (used, of, n, places, words) => `Used: ${used} of ${of} · ${n} / ${places} sites · ${words} words.`,
    extensionHint: 'To start with: 10 sites and 600 MB of copies and index (keep about 1 GB free: the rest is margin). These are maximums: not filling them costs nothing.',
    extraMB: 'More space (MB)', extraWords: 'Or in millions of words (about 12 MB per million)', extraSites: 'More sites',
    generous: 'Generous mode: the added space and sites also serve the network',
    generousHint: 'Off: the extension is for your own comfort; the network gets at most 10 sites and 600 MB. On: more bandwidth sent.',
    adoption: 'Adoption', adopt: 'Adopt sites the peers keep too little of',
    adoptHint: 'Off to start with. On: MARWEB measures what the network keeps of the sites you approve here, reading a few pages to check the copies; the peers contacted then see your IP address and those sites. When one is lacking, it follows it on a free place and shares it. At least one peer to contact is needed. Your own sites always come first.',
    approved: 'Sites you approve (one address per line, 20 at most)',
    friends: 'Trusted peers',
    friendsIntro: 'Two people who know each other exchange the sites they choose, with no directory and no server. Separate from public sharing.',
    friendsDoes: 'What it does: you paste the other’s identifier, they accept, then each ticks sites. A site only travels when you both ticked it.',
    friendsCost: 'What it costs: a port open on your machine while it is on, and some bandwidth. At least one of the two machines must be reachable (same network, public address, or port 6281 forwarded).',
    friendsSeen: 'What the peer sees: your IP address, your public keys, the sites you tick for them and the reading dates. Messages are encrypted between you two; this encryption has not been audited.',
    friendsNever: 'Never sent: your searches, your other sites, your journal, your private keys.',
    friendsOn: 'Turn on exchange by invitation', myId: 'My identifier', copyId: 'Copy my identifier',
    myIdHint: 'Send it by whatever means you like, to someone you trust only: it contains your IP address.',
    fingerprint: (id) => `Fingerprint: ${id.match(/.{4}/g).join(' ')}`, addresses: (a) => `Addresses given: ${a}`,
    addPeer: 'Add a peer', theirId: 'Paste their identifier', theirLabel: 'Your name for them (stays here, never sent)',
    askedBy: 'Request to exchange', accept: 'Accept', refuse: 'Refuse', revoke: 'Revoke', forget: 'Remove from the list',
    confirmRevoke: 'Revoke this peer? The exchange stops; copies already received remain on both sides.',
    checkNow: 'Check now', noPeers: 'No peer yet.',
    status: {
      invited: 'Waiting for their answer. The request will arrive when their machine is online.', asked: 'Asks to exchange with you.',
      refused: 'You refused.', trusted: 'Trusted peer', revoked: 'Revoked. Their machine will learn it at the next meeting.', ended: 'Ended by this peer.',
    },
    lastSeen: (d) => `Seen on ${d}`, mine: 'Sites I share with this peer', theirs: 'This peer shares', followShare: 'Add and exchange',
    exchanged: 'exchanged', tickIt: 'tick it above to exchange', rename: 'Name',
    blockedTitle: 'Wanted but blocked sites',
    blockedIntro: 'MARWEB gets round no block: it writes it down. This list stays on your machine. Each site is looked at every day, through its rules only.',
    blockedNone: 'No block so far.', blockedFree: 'Public and free site, blocked', declareFree: 'This site is public and free (your own word)',
    knownFree: 'Known free content', partialBlock: 'Only some of the pages.', checked: (d) => `Checked on ${d}`, drop: 'Remove from the list',
    motif: {
      robots_disallow: 'Forbidden by robots.txt', tdmrep_optout: 'Rights reserved (TDMRep)', http_401: 'Sign-in asked (401)',
      http_403: 'Access denied (403)', paywall: 'Paid pages', captcha: 'Robot check', dns_timeout: 'No answer (name or delay)', other: 'Other block',
    },
    category: { refusal: 'Stated refusal of the site', technical: 'Technical block, not necessarily meant', restricted: 'Reserved access (legitimate)' },
    exportBlocked: 'Export the list (no personal data)',
    exportHint: 'MARWEB publishes nothing: the export is a file you send yourself, if you want to. Do not use it to harass a site.',
    problem: {
      robots: 'This site refuses robots such as MARWEB. It is not read.',
      tdm: 'This site reserves text and data mining rights. It is not read.',
      blocked: 'This site blocks automated access or asks for a sign-in.', 'no-sitemap': 'No sitemap found at this address.',
      unreachable: 'The site does not answer: your connection, or the site refusing automated reading.', 'blocked-address': 'This address is not on the public Internet.',
      'rate-limited': 'The site asks to slow down: reading stopped.',
      shrunk: 'The sitemap lost more than half of its pages: the old copy is kept.', empty: 'No page to keep.',
      error: 'Unexpected error (see the terminal).', quota: 'No room left for this site: add space in the settings or remove a site.',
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
      bad_address: 'This is not a web address.', site_limit: (n) => `You already follow ${n} sites. Which one should go? You can also add places in the settings.`,
      share_limit: 'This is more than your machine gives the network (10 sites and 600 MB, unless in generous mode).',
      cannot_share: 'A site without sitemap is not exchanged.', bad_export: 'Nothing to download with this choice.',
      bad_identifier: 'Incomplete or damaged identifier: paste the whole of it.', own_identifier: 'This is your own identifier.',
      unknown_peer: 'This peer is no longer on the list.', unknown_site: 'This site is no longer on the list.',
      bad_settings: 'Setting refused: check the addresses (application: http://127.0.0.1:8080; peer: 127.0.0.1:6281).', bad_argument: 'Type what you are looking for.',
    },
  },
};

const token = document.querySelector('meta[name="marweb-token"]').content;
// Set when other programs of this device can reach the port: they then need the token.
const isPrivate = document.querySelector('meta[name="marweb-private"]').content === '1';
const $ = (selector) => document.querySelector(selector);
// The Android window cannot save a file yet.
const noDownloads = /; wv\)/.test(navigator.userAgent);
const RHYTHMS = [2, 3, 6, 12, 24, 48, 168];
let t = TEXT.fr;
let sites = [];
let asked = [];
let peering = { port: null, address: null, local: [], known: 0 };
let contacts = 0;
let files = { dir: '', sites: {} };
let max = 10;
let shown = '';
let friends = { enabled: false, me: null, peers: [] };
let blocked = [];
let usage = null;
let friendsShown = '';
/** What is ticked off in the list of addresses being added. */
const unticked = new Set();
/** The choice of pages of the site on screen: kept while the rest is redrawn. */
let picker = { id: null, open: false, pages: null, read: null, chosen: new Set(), filter: '', format: 'marweb' };
let moreShown = '';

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
  for (const element of document.querySelectorAll('[data-p]')) element.placeholder = t[element.dataset.p];
  shown = friendsShown = moreShown = '';
}

const why = (error) => {
  const known = t.errors[error.code];
  return typeof known === 'function' ? known(max) : known ?? error.message;
};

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

const act = (method, path, body) => async () => {
  try {
    await api(method, path, body);
  } catch (error) {
    alert(why(error));
  }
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
    site.status === 'refused' || site.discovered ? null : shareButton(site),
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

/** What is particular about a site, in a sentence each. */
const notes = (site) =>
  [
    site.discovered ? t.discovered : null,
    site.truncated ? t.truncated : null,
    site.adopted ? t.adopted : null,
    site.shared && !site.served && site.pages > 0 ? t.notServed : null,
  ].filter(Boolean).map((text) => h('p', { className: 'hint' }, text));

function card(site) {
  return h('li', { className: `card ${site.status}` },
    h('div', { className: 'title' }, h('strong', {}, site.host), h('a', { href: `#site/${site.id}` }, t.details)),
    h('p', {}, statusLine(site)),
    site.status === 'crawling' && site.selected ? h('progress', { max: site.selected, value: site.done }) : null,
    site.status === 'crawling' && site.kept ? h('p', { className: 'hint' }, t.kept(site.kept, size(site.liveBytes ?? 0))) : null,
    ...notes(site),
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
    ...notes(site),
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
  ].filter(Boolean);
}

/** Asks for a file and lets the browser save it. */
async function download(path, body) {
  try {
    const file = await api('POST', path, body);
    const link = h('a', { href: file.download });
    document.body.append(link);
    link.click();
    link.remove();
  } catch (error) {
    alert(why(error));
  }
}

function paceChoice(site) {
  const select = h('select', {
    id: 'pace',
    onchange: (event) => void act('PATCH', `sites/${site.id}`, { every: Number(event.target.value) || null })(),
  }, h('option', { value: '' }, t.paceAuto), ...RHYTHMS.map((hours) => h('option', { value: String(hours) }, t.paceHours(hours))));
  select.value = site.every ? String(site.every) : '';
  return [
    h('label', { htmlFor: 'pace' }, t.pace),
    select,
    h('p', { className: 'hint' }, t.paceHint),
    site.pages > 0 && !site.dated ? h('p', { className: 'hint' }, t.paceUndated) : null,
  ];
}

function pagePicker(site) {
  const list = h('ul', { className: 'pages' });
  const go = h('button', {
    type: 'button',
    onclick: () => download(`sites/${site.id}/export`, { format: picker.format, urls: [...picker.chosen] }),
  });
  const all = h('button', { type: 'button', className: 'quiet' });
  const matching = () => {
    const wanted = picker.filter.toLowerCase();
    return picker.pages.filter((p) => !wanted || `${p.title} ${p.url}`.toLowerCase().includes(wanted));
  };
  const count = () => {
    go.textContent = t.downloadChosen(picker.chosen.size);
    go.disabled = picker.chosen.size === 0;
  };
  // Only this list is redrawn while choosing, so that typing and scrolling are not lost.
  const fill = () => {
    const found = matching();
    all.textContent = t.checkShown(found.length);
    list.replaceChildren(
      ...found.slice(0, 200).map((page) => h('li', {},
        h('label', { className: 'check' },
          h('input', {
            type: 'checkbox',
            checked: picker.chosen.has(page.url),
            onchange: (event) => {
              if (event.target.checked) picker.chosen.add(page.url);
              else picker.chosen.delete(page.url);
              count();
            },
          }),
          ' ', page.title || page.url),
        h('span', { className: 'hint' }, page.url))),
      ...(found.length > 200 ? [h('li', { className: 'hint' }, t.more(found.length - 200))] : []),
    );
    count();
  };
  all.onclick = () => {
    for (const page of matching()) picker.chosen.add(page.url);
    fill();
  };
  const format = h('select', { onchange: (event) => (picker.format = event.target.value) },
    h('option', { value: 'marweb' }, t.asMarweb), h('option', { value: 'json' }, t.asJson), h('option', { value: 'markdown' }, t.asMarkdown));
  format.value = picker.format;
  fill();
  return [
    h('input', {
      type: 'search',
      className: 'wide',
      placeholder: t.filter,
      value: picker.filter,
      oninput: (event) => {
        picker.filter = event.target.value;
        fill();
      },
    }),
    h('div', { className: 'actions' }, all,
      h('button', { type: 'button', className: 'quiet', onclick: () => (picker.chosen.clear(), fill()) }, t.checkNone)),
    list,
    h('div', { className: 'row' }, format, go),
    h('p', { className: 'hint' }, t.downloadHint),
  ];
}

function downloads(site) {
  if (site.pages === 0) return [];
  if (noDownloads) return [h('h2', {}, t.download), h('p', { className: 'hint' }, t.downloadAndroid)];
  return [
    h('h2', {}, t.download),
    h('div', { className: 'actions' },
      h('button', { type: 'button', onclick: () => download(`sites/${site.id}/export`, { format: 'marweb' }) }, t.downloadAll),
      h('button', {
        type: 'button',
        className: 'quiet',
        onclick: () => {
          picker.open = !picker.open;
          void drawMore(site);
        },
      }, picker.open ? t.closePages : t.choosePages)),
    ...(picker.open && picker.pages ? pagePicker(site) : []),
  ];
}

/** Below the figures of a site: redrawn only when it has to be, so a choice in progress stays. */
async function drawMore(site) {
  if (picker.id !== site.id) picker = { id: site.id, open: false, pages: null, read: null, chosen: new Set(), filter: '', format: 'marweb' };
  if (picker.open && (!picker.pages || picker.read !== site.lastSuccessAt)) {
    picker.read = site.lastSuccessAt;
    ({ pages: picker.pages } = await api('GET', `sites/${site.id}/pages`));
  }
  const key = JSON.stringify([site.id, site.every, site.dated, site.status === 'refused', site.pages, site.lastSuccessAt, picker.open, document.documentElement.lang]);
  if (key === moreShown) return;
  moreShown = key;
  $('#site-more').replaceChildren(...[...(site.status === 'refused' ? [] : paceChoice(site)), ...downloads(site)].filter(Boolean));
}

// --- peers added by invitation -------------------------------------------------------------------------------------

function peerCard(peer) {
  const name = peer.label || t.fingerprint(peer.peerId);
  const doing = (what) => act('POST', `trusted/${peer.peerId}/${what}`);
  const button = (label, onclick, quiet = true) => h('button', { type: 'button', className: quiet ? 'quiet' : '', onclick }, label);
  const mySites = sites.filter((s) => s.sitemapUrl && !s.discovered && s.status !== 'refused');
  const tick = (site, on) => {
    const next = on ? [...peer.mine, site.id] : peer.mine.filter((id) => id !== site.id);
    return act('PATCH', `trusted/${peer.peerId}`, { sites: next })();
  };
  return h('li', { className: 'card' },
    h('div', { className: 'title' }, h('strong', {}, name)),
    h('p', {}, t.status[peer.status]),
    peer.label ? h('p', { className: 'hint' }, t.fingerprint(peer.peerId)) : null,
    peer.lastSeen ? h('p', { className: 'hint' }, t.lastSeen(date(peer.lastSeen))) : null,
    peer.status === 'trusted' && mySites.length ? h('fieldset', {},
      h('legend', {}, t.mine),
      ...mySites.map((site) => h('label', { className: 'check' },
        h('input', { type: 'checkbox', checked: peer.mine.includes(site.id), onchange: (event) => void tick(site, event.target.checked) }),
        ' ', site.host))) : null,
    peer.status === 'trusted' && peer.theirs.length ? h('div', {},
      h('h3', {}, t.theirs),
      h('ul', { className: 'plain' }, ...peer.theirs.map((site) => h('li', {},
        h('span', { title: site.url }, site.host),
        site.id === null
          ? button(t.followShare, act('POST', `trusted/${peer.peerId}/follow`, { url: site.url }))
          : h('span', { className: 'hint' }, peer.mine.includes(site.id) ? t.exchanged : t.tickIt))))) : null,
    h('div', { className: 'actions' },
      peer.status === 'asked' ? button(t.accept, doing('accept'), false) : null,
      peer.status === 'asked' ? button(t.refuse, doing('refuse')) : null,
      peer.status === 'refused' ? button(t.accept, doing('accept')) : null,
      peer.status === 'trusted' || peer.status === 'invited'
        ? button(t.revoke, () => (confirm(t.confirmRevoke) ? doing('revoke')() : undefined))
        : null,
      peer.status === 'ended' || peer.status === 'refused' ? button(t.forget, act('DELETE', `trusted/${peer.peerId}`)) : null,
      h('input', {
        type: 'text',
        className: 'name',
        placeholder: t.rename,
        value: peer.label,
        maxLength: 60,
        onchange: (event) => void act('PATCH', `trusted/${peer.peerId}`, { label: event.target.value })(),
      })),
  );
}

function drawFriends() {
  const key = JSON.stringify([friends, sites.map((s) => [s.id, s.host, s.discovered, s.status === 'refused']), document.documentElement.lang]);
  if (key === friendsShown) return;
  friendsShown = key;
  $('#invite-on').checked = friends.enabled;
  // Someone waiting for an answer must be seen without scrolling.
  const waiting = friends.peers.some((p) => p.status === 'asked');
  $('#with-invitations').insertBefore($('#peer-list'), waiting ? $('#me') : $('#check-peers'));
  $('#with-invitations').hidden = !friends.enabled;
  const me = friends.me;
  $('#me').replaceChildren(...(me ? [
    h('h2', {}, t.myId),
    h('code', { className: 'path identifier' }, me.identifier),
    copyButton(me.identifier, t.copyId),
    h('p', { className: 'hint' }, t.myIdHint),
    h('p', { className: 'hint' }, `${t.fingerprint(me.peerId)} · ${t.addresses(me.addresses.join(', '))}`),
  ] : []));
  // Those who wait for an answer come first.
  const order = [...friends.peers].sort((a, b) => Number(b.status === 'asked') - Number(a.status === 'asked'));
  $('#peer-list').replaceChildren(...(order.length ? order.map(peerCard) : [h('li', { className: 'hint' }, t.noPeers)]));
}

// --- blocked sites -------------------------------------------------------------------------------------------------

function blockedCard(entry) {
  const free = (entry.declaredFree || entry.knownFree) && entry.category !== 'restricted';
  const path = `blocked/${encodeURIComponent(entry.site)}`;
  return h('li', { className: `card${free ? ' failed' : ''}` },
    h('div', { className: 'title' }, h('strong', {}, entry.site)),
    free ? h('p', {}, h('strong', {}, t.blockedFree)) : null,
    h('p', {}, `${t.motif[entry.motif] ?? entry.motif} — ${t.category[entry.category]}`),
    entry.partial ? h('p', { className: 'hint' }, t.partialBlock) : null,
    h('p', { className: 'hint' }, [entry.detail, t.checked(date(entry.checkedAt)), entry.knownFree ? t.knownFree : null].filter(Boolean).join(' · ')),
    entry.knownFree ? null : h('label', { className: 'check' },
      h('input', { type: 'checkbox', checked: entry.declaredFree, onchange: (event) => void act('PATCH', path, { declaredFree: event.target.checked })() }),
      ' ', t.declareFree),
    h('div', { className: 'actions' }, h('button', { type: 'button', className: 'quiet', onclick: act('DELETE', path) }, t.drop)),
  );
}

// --- several addresses at once -------------------------------------------------------------------------------------

const typed = () => [...new Set($('#address').value.split('\n').map((line) => line.trim()).filter(Boolean))];
const chosenAddresses = () => typed().filter((line) => !unticked.has(line));

function drawQueue() {
  const lines = typed();
  const many = lines.length > 1;
  $('#address').rows = Math.min(Math.max($('#address').value.split('\n').length, 1), 8);
  $('#queue').hidden = !many;
  const label = () => ($('#add-button').textContent = many ? t.addMany(chosenAddresses().length) : t.add);
  label();
  if (!many) return $('#queue').replaceChildren();
  $('#queue').replaceChildren(
    h('p', { className: 'hint' }, t.queueHint(Math.max(0, max - sites.filter((s) => s.status !== 'refused').length))),
    h('ul', { className: 'plain' }, ...lines.map((line) => h('li', {},
      h('label', { className: 'check' },
        h('input', {
          type: 'checkbox',
          checked: !unticked.has(line),
          onchange: (event) => {
            if (event.target.checked) unticked.delete(line);
            else unticked.add(line);
            label();
          },
        }),
        ' ', line)))),
  );
}

/** A site someone, often the AI, looked for here: following it stays the user's choice. */
function suggestion({ site, times }) {
  return h('li', {},
    h('span', {}, `${site} · ${t.times(times)}`),
    h('button', { type: 'button', className: 'quiet', onclick: () => add(site) }, t.follow),
  );
}

const VIEWS = { '#settings': 'settings', '#peers': 'friends', '#blocked': 'blocked' };
const viewOf = () => (location.hash.startsWith('#site/') ? 'site' : VIEWS[location.hash] ?? 'home');

/** Redraws only when something changed, so that a click is never lost. */
function draw() {
  const view = viewOf();
  for (const section of document.querySelectorAll('main > section')) section.hidden = section.id !== view;
  const pending = friends.peers.filter((p) => p.status === 'asked').length;
  $('#pending').textContent = pending || '';
  $('#pending').hidden = pending === 0;
  if (view === 'friends') drawFriends();
  if (view === 'site') {
    const site = sites.find((s) => s.id === location.hash.slice(6));
    if (site) void drawMore(site).catch(() => {});
  }
  if (view === 'settings' && usage) {
    $('#usage').textContent = t.usage(size(usage.used), size(usage.bytes), usage.followed, usage.sites, usage.words.toLocaleString(document.documentElement.lang));
  }
  const signature = JSON.stringify([location.hash, sites, asked, peering, contacts, files, blocked, document.documentElement.lang, new Date().getHours()]);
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
  $('#blocked-list').replaceChildren(...(blocked.length ? blocked.map(blockedCard) : [h('li', { className: 'hint' }, t.blockedNone)]));
  $('#export-blocked').hidden = blocked.length === 0 || noDownloads;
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
    if (site) {
      $('#site-info').replaceChildren(...sheet(site));
      // The explanation stays below what can be done with the site.
      $('#site-sharing').hidden = site.status === 'refused' || Boolean(site.discovered);
      $('#site-sharing').replaceChildren(...sharingHelp());
    } else location.hash = '';
  }
}

async function poll() {
  try {
    ({ sites, max } = await api('GET', 'sites'));
    ({ asked } = await api('GET', 'asked'));
    peering = await api('GET', 'peers');
    files = await api('GET', 'files');
    friends = await api('GET', 'trusted');
    if (viewOf() === 'blocked') ({ blocked } = await api('GET', 'blocked'));
    if (viewOf() === 'settings') usage = await api('GET', 'usage');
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
    await poll();
    return true;
  } catch (error) {
    $('#add-error').textContent = why(error);
    return false;
  }
}

$('#add').addEventListener('submit', async (event) => {
  event.preventDefault();
  const share = $('#share-new').checked && contacts > 0;
  const several = typed().length > 1;
  const wanted = several ? chosenAddresses() : typed();
  if (wanted.length === 0) return;
  // What could not be added stays in the field, to be corrected or tried later.
  const left = [];
  let reason = '';
  for (const url of wanted) {
    if (!(await add(url, share))) {
      left.push(url);
      reason = `${several ? `${url} : ` : ''}${$('#add-error').textContent}`;
    }
  }
  $('#address').value = left.join('\n');
  unticked.clear();
  if (left.length === 0) $('#share-new').checked = false;
  drawQueue();
  $('#add-error').textContent = reason;
});

$('#address').addEventListener('input', drawQueue);
$('#address').addEventListener('keydown', (event) => {
  // Enter adds, as in a one-line field; Shift + Enter, or a pasted list, makes several lines.
  if (event.key !== 'Enter' || event.shiftKey || typed().length > 1) return;
  event.preventDefault();
  $('#add').requestSubmit();
});

$('#invite').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('#invite-error').textContent = '';
  try {
    await api('POST', 'trusted', { identifier: $('#their-id').value.trim(), label: $('#their-label').value });
    $('#their-id').value = $('#their-label').value = '';
    await poll();
  } catch (error) {
    $('#invite-error').textContent = why(error);
  }
});

$('#invite-on').addEventListener('change', async (event) => {
  await act('PATCH', 'settings', { invitations: event.target.checked })();
});

$('#check-peers').addEventListener('click', () => void act('POST', 'trusted/sync')());
$('#export-blocked').addEventListener('click', () => void download('blocked/export'));

$('#search').addEventListener('submit', async (event) => {
  event.preventDefault();
  const params = new URLSearchParams({ q: $('#q').value.trim(), site: $('#scope').value, limit: '10' });
  if ($('#latest').checked) params.set('sort', 'date');
  try {
    const reply = await api('GET', `search?${params}`);
    $('#results').replaceChildren(...(reply.found ? reply.sources.map(result) : [h('p', {}, t.missing[reply.reason])]));
  } catch (error) {
    $('#results').replaceChildren(h('p', { className: 'error' }, why(error)));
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
  $('#extra-mb').value = settings.extraMB;
  $('#extra-words').value = settings.extraWords;
  $('#extra-sites').value = settings.extraSites;
  $('#generous').checked = settings.generous;
  $('#adopt').checked = settings.adopt;
  $('#approved').value = settings.approved.join('\n');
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
      extraMB: Number($('#extra-mb').value),
      extraWords: Number($('#extra-words').value),
      extraSites: Number($('#extra-sites').value),
      generous: $('#generous').checked,
      adopt: $('#adopt').checked,
      approved: $('#approved').value.split('\n').map((line) => line.trim()).filter(Boolean),
    });
    await loadSettings();
    await poll();
    $('#saved').textContent = t.saved;
  } catch (error) {
    $('#saved').textContent = why(error);
  }
});

for (const button of document.querySelectorAll('[data-add]')) {
  button.addEventListener('click', () => ($('#extra-mb').value = String(Number($('#extra-mb').value) + Number(button.dataset.add))));
}

$('#copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText($('#config').textContent);
  $('#copy').textContent = t.copied;
});

window.addEventListener('hashchange', () => {
  $('#saved').textContent = '';
  shown = friendsShown = moreShown = '';
  $('#site-more').replaceChildren();
  draw();
  void poll();
});

await loadSettings();
await poll();
setInterval(poll, 2000);
