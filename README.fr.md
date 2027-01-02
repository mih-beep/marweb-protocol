# MARWEB

**Le web pour les systèmes informatiques et les IA locales : nettoyé, distribué, hébergé chez toi.**

[English](README.md)

MARWEB est une extension de [MAR](https://github.com/mih-beep/mar-protocol) : même auteur, même philosophie (ce qu'on croyait devoir être dans le cloud n'en a pas besoin), protocole séparé. MAR garde le passé d'une conversation ; MARWEB doit apporter le présent du monde.

Une IA locale raisonne bien mais ne sait rien de ce qui s'est passé après son entraînement. MARWEB lui met des sites web sur ton disque.

```
URL de sitemap → crawl → nettoyage → fichier .marweb signé → recherche locale → ton IA → pairs
```

## État

**Pré-alpha.**

| Élément | État |
|---|---|
| Format `.marweb` (lire, écrire, vérifier) | codé, testé |
| Crawler (sitemap → copie signée) | codé, testé sur un faux site seulement |
| Recherche locale, API REST, MCP ([TOOL.md](docs/TOOL.md)) | codés ; MCP essayé avec le SDK officiel Python, pas encore avec une application d'IA |
| Interface web ([WEB_UI.md](docs/WEB_UI.md)) | codée, essayée sur un faux site |
| Mise à jour automatique | codée ; elle tourne tant que le programme tourne |
| Adaptation hebdomadaire : rythme de lecture, sites écartés, sites demandés ([SCORING.md](docs/SCORING.md)) | codée, testée sur des semaines simulées |
| Partage entre pairs : désignation, contrôle des copies, disponibilité ([P2P.md](docs/P2P.md)) | codé ; essayé à plusieurs pairs sur une machine, pas encore entre deux machines |
| Adoption sur les places libres, désactivée par défaut | codée ; essayée sur une machine |
| Pairs invités, chiffrés ([PEERING.md](docs/PEERING.md)) | codé ; essayé sur une machine, non audité |
| Sites sans sitemap, extension du quota, rythme par site, téléchargements, registre des blocages | codés |

## Le geste

Tu colles une URL de sitemap. C'est tout.

Node 22.13 ou plus :

```bash
npm install
npm run app
```

Le navigateur s'ouvre sur un seul champ. Tu colles l'adresse, tu appuies sur Entrée : le site est lu, on peut y chercher dès les premières pages, et tant que le programme tourne la copie reste à jour : le site est vérifié chaque jour, et ses pages sont revues moins souvent quand rien ne change. Jusqu'à 5 000 pages par site, les plus récentes d'abord. Les copies vont dans `~/.marweb` (variable `MARWEB_HOME`).

**Brancher une IA** : ajoute le serveur MCP `http://127.0.0.1:6279/mcp` à l'application qui fait tourner ton modèle. Elle reçoit trois outils de lecture : `marweb_search`, `marweb_read`, `marweb_sites`. Les scripts peuvent utiliser l'API REST ([TOOL.md](docs/TOOL.md)).

Sans interface : `npm run crawl -- https://adresse-du-site.example/sitemap.xml --max 100`.

## Ce que MARWEB refuse

| Refus | Ce qu'il cherche | Effet |
|---|---|---|
| Authentification | 401, 403, page de connexion | non stocké |
| Contenu payant | 402, `isAccessibleForFree: false`, marques de paywall connues | non stocké |
| `robots.txt` | lu avant toute page | les URL interdites ne sont jamais demandées |
| Réservation de fouille de textes (TDMRep) | tout signal de réservation | non stocké |
| Injection de prompt | motifs connus | il cherche à les détecter et à les retirer |
| Contenu actif | scripts | jamais exécutés ; seul le texte est gardé |

Aucune option ne permet de passer outre un refus. MARWEB ne garantit rien au-delà. Ce que l'utilisateur fait avec le protocole est hors protocole.

MARWEB ne lit donc que le web ouvert : les sites qui acceptent les robots et publient un sitemap. Beaucoup de grands éditeurs refusent l'accès automatique. Aucune liste de sites qui marchent n'est annoncée avant de vrais crawls.

La recherche ne lit que tes copies. Si la réponse n'y est pas, elle le dit : pas de repli silencieux, pas d'appel en ligne.

## Le réseau

- Chaque pair garde **10 sites** et 600 Mo au départ. L'extension (des Mo, des mots ou des sites en plus) est un stockage personnel ; le réseau n'en profite qu'en mode généreux.
- Disque, pour 10 sites, index de recherche compris : environ 40 Mo à 300 pages par site, environ 600 Mo à 5 000 (par site : 17 Mo de copie et 40 Mo d'index, mesurés sur des pages de test de 6 000 caractères).
- Plafond de couverture : 100 000 pairs × 10 sites = 1 000 000 d'emplacements, soit environ 333 000 sites distincts avec 3 copies de chacun.
- Les sites les moins disponibles passent en premier.
- Une vérification quotidienne qui ne réécrit que ce qui a changé.
- Le partage, les invitations et l'adoption sont **désactivés par défaut**. Quand tu partages, les pairs voient ton adresse IP : [ANONYMITY.md](docs/ANONYMITY.md).

**Réciprocité.** Pour accéder aux URLs des autres pairs, il faut activer le partage. Sans partage, tu crawles tes 10 URLs et tu les lis — seul. Avec partage, tu obtiens le web du réseau, et tu apportes le tien. La réciprocité est le contrat.

Sans mode généreux, chaque pair sert toujours 10 sites au maximum.

**Essayer le partage sur une machine**, avec deux terminaux :

```bash
npm run app
MARWEB_HOME=~/.marweb-b npm run app -- --port 6280 --peer-port 6282
```

Dans les réglages de chaque application, saisis l'adresse de l'autre (`127.0.0.1:6282` dans la première, `127.0.0.1:6281` dans la seconde), ajoute le même site des deux côtés et clique sur « Partager ».

## Le fichier

Un `.marweb` est un conteneur binaire fait pour les machines : du CBOR déterministe dans un sous-ensemble strict de ZIP, magic bytes `MARWEB\x00\x01`. Il n'est ni chiffré ni obfusqué ; le format est [documenté](docs/PROTOCOL.md). Sa signature Ed25519 montre quelle clé l'a produit et qu'il n'a pas changé depuis. Elle ne montre pas que le contenu est vrai.

## La pile

```
Couche 4   L'IA locale        Ollama, llama.cpp, vLLM
Couche 3   La connaissance    MARWEB : des sites sur disque
Couche 2   La mémoire         MAR : le passé, scellé
Couche 1   Le moteur          le modèle, qui raisonne
```

Pas d'abonnement, pas de facture à la requête. Ni le protocole ni son auteur n'en tirent d'argent.

## Applications et site

`app-desktop/` (Electron) et `app-android/` (Capacitor avec un Node.js embarqué) emballent le même moteur et la même interface. Ils n'ont **pas encore été construits ni essayés sur un appareil** : voir [les paquets](docs/PACKAGING.md). `site/` est le site public, statique, sans serveur.

## Aller plus loin

[Format](docs/PROTOCOL.md) · [Crawler](docs/CRAWLER.md) · [API locale](docs/TOOL.md) · [Interface](docs/WEB_UI.md) · [Paquets](docs/PACKAGING.md) · [Anonymat](docs/ANONYMITY.md) · [Cadre légal](docs/LEGAL.md) · [Sécurité](SECURITY.md). Ceci n'est pas un avis juridique.

## Licence

MIT
