# MARWEB — Instructions pour l'implémenteur (Claude)

## Préambule

**Tu es Claude. Tu vas implémenter MARWEB. Tu ne connais pas MARWEB a priori — ce document est ta source de vérité.**

MARWEB est un protocole **séparé** de MAR. Les deux sont du même auteur : **mih-beep**.

- **MAR** : https://github.com/mih-beep/mar-protocol
  Résout : la **mémoire** (le passé d'une conversation, scellé et vérifiable).
- **MARWEB** : ce dépôt.
  Résout : le **web** (le présent du monde, nettoyé, distribué, local).

**MARWEB est une extension conceptuelle de MAR** — même auteur, même philosophie (« ce qu'on croyait devoir être dans le cloud n'en a pas besoin »), même style d'écriture (sans code copié). **Mais c'est un protocole séparé. Ne modifie pas MAR.**

---

## Première étape obligatoire : lire MAR

Avant d'écrire une seule ligne de code :

1. Ouvre https://github.com/mih-beep/mar-protocol
2. Lis `README.md`, `README.fr.md`, `CLAUDE.md` (si existant), `docs/PROTOCOL.md`
3. Regarde la structure : `src/`, `tests/`, `examples/`, `docs/`, `bench/`, `.github/workflows/`
4. Regarde le style TypeScript, les conventions de nommage, les tests, la CI
5. Comprends le format `.mar` : ZIP, `manifest.json`, checkpoints, hashes, Merkle chains, signatures

**MARWEB suit le même style. Le format `.marweb` suit la même philosophie que `.mar`.**

---

## La vision (court)

Une IA locale est un **cerveau dans un bocal** : elle raisonne mais ne sait rien du monde. Elle n'a pas le web, elle ne peut pas lire le journal de ce matin, ni vérifier un chiffre, ni citer une source.

**MARWEB lui donne le web. Sur disque. En données propres. À coût cloud zéro.**

Le mécanisme :

1. Un utilisateur donne une **URL de sitemap** (`lemonde.fr/sitemap.xml`)
2. Le **crawler** fait un BFS sur le sitemap, crawle le site, nettoie et structure les pages
3. Le résultat est stocké localement dans un fichier **`.marweb`** (conteneur binaire : ZIP, CBOR, hashes, checkpoints, Merkle tree)
4. Un **cycle de 24h** (pages revues moins souvent si rien ne bouge, `docs/CRAWLER.md`, § 9) rafraîchit : `lastmod` du sitemap et requêtes HTTP conditionnelles détectent les changements ; Merkle et diffs évitent de rééchanger l'inchangé entre pairs
5. Un **réseau P2P** distribue les fichiers entre pairs
6. Chaque pair héberge **10 URLs max** (10 sitemaps = 10 sites)
7. Le **crawl intelligent** désigne 3 pairs par site pour le crawler ; les autres téléchargent chez eux

**Couverture (plafonds) :** 100 000 pairs × 10 sites = 1 000 000 de sites à une copie, environ 333 000 avec 3 détenteurs par site. Ne promets jamais 1 million avec 3. Disque, index de recherche compris : ~40 Mo par pair en mode minimal, ~600 Mo en mode étendu (17 Mo de copie et 40 Mo d'index mesurés par site de 5 000 pages). Coût : 0 €.

---

## La règle d'usage

**L'utilisateur colle une URL de sitemap. Le reste est automatique.** Chaque réglage a une valeur par défaut ; aucun n'est obligatoire.

---

## Le format `.marweb`

La spécification qui fait foi est **`docs/PROTOCOL.md`** (implémentée). En bref :

- en-tête `MARWEB\0\x01`, puis un ZIP strict par site, structures en **CBOR déterministe** ;
- checkpoints chaînés et signés Ed25519 ; arbre de Merkle **par paniers** pour comparer deux copies ;
- **texte seul** en v0.1 ; `media` existe et reste vide.

Merkle compare des copies entre pairs. Il ne détecte pas un changement sur le site d'origine.

---

## Le crawl intelligent — décisions prises

La référence est **`docs/CRAWLER.md`**. Décisions du 29 décembre 2026 :

- tirage déterministe (site, pair, semaine) : **3 désignés** par site, les autres téléchargent ;
- **Sybils acceptés par design** : on ne compte jamais des pairs, on vérifie la disponibilité et l'intégrité des URL ;
- page au hasard + preuve Merkle + contrôle à la source ;
- **5 000 pages** par site par défaut ; l'utilisateur choisit ses sites ;
- adoption désactivée par défaut, limitée à une liste approuvée ; partage désactivé par défaut ;
- gossip simple, pas de DHT en v0.1 ; limite NAT documentée.

---

## Légalité et robots.txt — NON NÉGOCIABLE

Le protocole **respecte strictement** :

1. **robots.txt** — avant tout crawl, lire `/robots.txt`. Si une URL est interdite, elle n'est pas crawlée. **Pas d'exception.**
2. **Rate limits** — délai entre requêtes, respect des `Crawl-delay`, backoff exponentiel sur 429/503.
3. **Contenu privé / payant** — pas de crawl derrière authentification, pas de crawl de contenu payant.
4. **Données personnelles** — stockage prudent ; le logiciel ne sait pas les détecter de façon fiable (`docs/LEGAL.md`).
5. **Retrait** — interdire l'agent `MARWEB` dans robots.txt efface les pages chez les pairs honnêtes sous 24 h.

Le web public est accessible en lecture, ce qui n'autorise pas tout. Le P2P **redistribue** des copies : voir `docs/LEGAL.md`. On décrit, on ne promet rien.

---

## Le fichier `.marweb` est destiné aux machines

- Conteneur binaire, lu directement par l'IA locale. Ce n'est pas un chiffrement.
- Formulation à respecter dans toute la documentation : « MARWEB refuse de crawler derrière une authentification, derrière les paywalls qu'il sait détecter, et contre robots.txt ou TDMRep. Il cherche à détecter et retirer les tentatives d'injection de prompt. Il ne garantit rien. Ce que l'utilisateur fait avec le protocole est hors protocole. »
- N'écris jamais que le protocole garantit la légalité.

---

## Style et conventions (calqués sur MAR)

- **TypeScript strict**
- **Node.js 22.13+**
- **ESLint + Prettier**
- **Tests : `node:test`** (comme MAR)
- **Aucune dépendance externe si possible** (MAR n'a que `diff` comme dépendance runtime)
- **README bilingue** (FR + EN)
- **Licence MIT**, copyright Arnaud Nanguei (voir `LICENSE`)
- **Ne copie aucun code de MAR** (AGPL + licence commerciale). Écris les briques à neuf (ZIP avec `zlib`, Merkle, Ed25519 avec `node:crypto`)
- **Structure** : `src/`, `tests/`, `examples/`, `docs/`, `bench/`, `.github/workflows/` (calquée sur MAR)
- **CI** : Linux, Windows, macOS
- **Nommage** : camelCase pour les variables/fonctions, PascalCase pour les classes, kebab-case pour les fichiers
- **Commentaires** : en anglais dans le code, bilingues dans la doc

---

## Ce que tu dois construire (v0.1)

### Priorité 1 — Le format `.marweb`

- [x] Écrire `src/format.ts` : lecture/écriture/vérification du conteneur
- [x] Manifest avec `globalHash`, `merkleRoot`, `pages`, `media`
- [x] Checkpoints chaînés (hash précédent + contenu)
- [x] Merkle tree des pages
- [x] Diffs entre cycles
- [x] Signature Ed25519 (`node:crypto`)
- [x] Tests : round-trip, corruption, malleability

### Priorité 2 — Le crawler

- [x] `src/crawler.ts` : BFS sur sitemap (sitemap index → sitemaps → URLs)
- [x] Nettoyage HTML (extraire le texte, retirer pub/nav/script)
- [x] Retrait des injections (texte caché, faux boutons, motifs ancrés ; `docs/CRAWLER.md`, § 5)
- [x] Structuration en blocs de texte (`docs/PROTOCOL.md`, § 4)
- [x] Sélection déterministe jusqu'au plafond de pages
- [x] Respecter robots.txt, rate limits, retries
- [x] Tests : sitemap simple, sitemap index, site protégé, site avec injection

### Priorité 3 — Le crawl intelligent

- [x] `src/decision.ts` : tirage des désignés, délais, adoption
- [x] Disponibilité des URL vérifiées (jamais de comptage de pairs) : `src/verify-copy.ts`
- [x] Anti-manipulation : annonces signées (`src/announce.ts`), contrôle à la source, comparaison des copies
- [x] Documentation dans `docs/CRAWLER.md`
- [x] Tests : déterministe, adversarial, 1 000 abonnés = 3 crawleurs (`docs/CRAWLER.md`, § 13)
- [x] Journal hebdomadaire et adaptation (`src/observations.ts`, `docs/CRAWLER.md`, § 9)
- [ ] Critères enrichis, v0.2 puis v0.3 : `docs/SCORING.md`, un à un et mesurés
- [x] Brancher cette logique sur le réseau (priorité 4), adoption comprise

### Priorité 4 — La couche P2P

- [x] `src/swarm.ts`, `src/peer-server.ts` : découverte, serve/request
- [x] Réciprocité : sans partage activé, aucun téléchargement depuis les pairs
- [x] Découverte par gossip simple, sans DHT en v0.1 ; limite NAT documentée
- [x] Disponibilité des URL (pour le crawl intelligent)
- [x] Gestion : conflits (la source tranche), versions, manquants
- [x] Documentation dans `docs/P2P.md`
- [ ] Tests : jusqu'à 4 pairs réels ; 10 et 100 pairs simulés restent à faire
- [x] Adoption (places libres, liste approuvée), désactivée par défaut
- [x] Partage par invitation, chiffré : `docs/PEERING.md` (pas encore entre deux machines, pas audité)
- [x] Extension du quota, rythme par site, sites sans sitemap, téléchargements, registre des blocages

### Priorité 5 — Le cycle 24h

- [x] Rafraîchissement périodique (dans `src/service.ts`)
- [x] `lastmod` + HTTP conditionnel pour ne crawler que le changé
- [ ] Merkle + diffs entre pairs (avec le P2P)
- [x] Gérer : changements de sitemap, suppressions, ajouts
- [x] Tests : site inchangé (rien), site modifié (1 page), site supprimé (diff)

### Priorité 6 — L'API locale et l'interface web (validées)

Ordre des blocs (`docs/WEB_UI.md`, § 8) : crawler, recherche et API, interface web, cycle 24 h, MCP, P2P et désignation. Cet ordre remplace la numérotation des priorités ci-dessus.

- [x] API REST et MCP : `docs/TOOL.md`
- [x] Interface web dans `app/` : `docs/WEB_UI.md`
- [x] Anonymat des pairs, option retenue (`docs/ANONYMITY.md`) : une clé et une annonce par site. Le réglage de partage est désactivé par défaut

---

## Ce que tu ne fais pas

- ❌ **Ne modifie pas MAR.** MARWEB est un dépôt séparé.
- ❌ **N'implémente pas le réseau à 100 000 utilisateurs** — version future.
- ❌ **Ne sur-ingénieurise pas.** La vision est simple. Le code doit être simple.
- ❌ **Ne fais pas de consensus global coûteux** — le crawl doit être cheap.
- ❌ **Ne dévie pas de la vision** pour des optimisations qui ne sont pas dans ce document.

---

## Les principes de la vision (à garder en tête)

1. **Simple, pas complexe.**
2. **Local, pas cloud.**
3. **Distribué, pas central.**
4. **Lisible par machine, pas par humain** (le `.marweb` est binaire).
5. **Le pair décide de son propre budget** (10 URLs).
6. **Ce que l'utilisateur fait avec le protocole est hors protocole.**
7. **Le web est public, ouvert, lisible.** Ton IA le lit pour toi.
8. **robots.txt, rate limits, pas de contenu privé.**

---

## Questions à te poser avant d'écrire du code

1. Cette décision est-elle justifiée par la vision ? (Vérifie `docs/VISION.md`)
2. Est-elle déterministe ? (Si un pair le fait, un autre peut le vérifier)
3. Est-elle simple ? (Si c'est complexe, c'est probablement faux)
4. Passe-t-elle à l'échelle ? (10 pairs ou 100 000 — est-ce que ça marche encore ?)
5. Est-elle testée ? (Unitaire + intégration + adversariale)
6. Respecte-t-elle robots.txt et la légalité ?

---

## La phrase à graver

> **MARWEB — le web pour les systèmes informatiques et les IA locales. 1 million de sites. 100 000 personnes. 10 URLs chacune. 0 €. L'outil viendra. La vision est déjà là.**

(1 million de sites = plafond à une copie par site ; voir `docs/CRAWLER.md`, § 12.)

---

## En cas de doute

- **Lis MAR** pour le style et les conventions, sans copier son code.
- **Lis `docs/VISION.md`** pour la vision complète.
- **Pose des questions** — ne devine pas.
- **Propose avant de coder** — sur les décisions clés (seuil, P2P, Merkle).
