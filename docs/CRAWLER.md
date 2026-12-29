# MARWEB : crawler et crawl intelligent

> **Statut : proposition à valider.** Les valeurs chiffrées sont des réglages par défaut, à ajuster à l'usage.

## 1. Vocabulaire

| Terme | Sens |
|---|---|
| **abonné** | pair qui a ce site parmi ses 10 |
| **place libre** | emplacement non choisi par l'utilisateur |
| **désigné** | abonné chargé de crawler la source cette semaine |
| **copie vérifiée** | copie que **j'ai** contrôlée moi-même (§ 7) |

## 2. Modes

| Mode | Sites | Pages par site | Disque (estimation) |
|---|---|---|---|
| minimal | 10 | 300 | ~10 Mo |
| étendu (défaut) | 10 | 5 000 | ~150 Mo |

L'estimation suppose environ 3 Ko compressés par page (un texte français de 6 000 caractères fait ~2,7 Ko en deflate). Le pair règle son plafond, au maximum 50 000.

## 3. Lire le sitemap

1. `http(s)` uniquement. Les adresses privées, locales et réservées sont refusées **à la connexion**, redirections comprises.
2. Parcours en largeur des index : profondeur 3, 200 fichiers, 50 Mio et 50 000 URL par fichier, gzip borné. Au-delà de 200 fichiers, les plus récents d'abord.
3. Seules les URL du même hôte que le sitemap sont gardées (`www.` ignoré).
4. **Sélection déterministe** : tri par `lastmod` décroissant (absent en dernier), puis par URL. On prend les N premières, N étant le plafond.

Conséquences : une copie minimale est le début d'une copie étendue, et sur un site d'actualité la fenêtre glisse.

Le « BFS au maximum pour les sites populaires » devient : **le plafond, pour tous les sites**. La popularité n'est pas mesurable de façon fiable.

## 4. Politesse et légalité

- **robots.txt** (RFC 9309), agent `MARWEB`, relu toutes les 24 h. Erreur 5xx ou injoignable : on ne crawle rien. 401 ou 403 : rien non plus (plus strict que la RFC). 404 : autorisé.
- **Réservation de fouille de textes** (TDMRep) : en-tête `tdm-reservation: 1`, `/.well-known/tdmrep.json` ou balise `meta` : la page n'est pas prise.
- **Débit** : 1 requête par seconde et par hôte, davantage d'écart si `Crawl-delay` le demande. `Retry-After` et recul exponentiel sur 429 et 503. 3 essais, 20 s de délai, 5 Mio par page, HTML seulement.
- **Accès** : ni cookie ni authentification. 401, 402, 403 : ignoré. Page déclarée payante (`isAccessibleForFree: false`) : ignorée.
- L'agent utilisateur donne l'adresse du dépôt.

**Retrait** : un site interdit `MARWEB` dans son robots.txt. Chaque pair, **abonnés qui n'ont pas crawlé compris**, relit ce fichier et efface les pages concernées sous 24 h. Un logiciel modifié peut l'ignorer.

## 5. Nettoyage et injection

Analyseur HTML maison (zéro dépendance) :

- retirés : `script`, `style`, `noscript`, `template`, `iframe`, `svg`, `nav`, `header`, `footer`, `aside`, `form`, `button` ;
- retirés et signalés : texte caché (`hidden`, `aria-hidden`, `display:none`, `visibility:hidden`, `font-size:0`) ;
- retirés : blocs de publicité, bandeaux et lettres d'information (classes et identifiants usuels) ;
- priorité à `<main>` et `<article>` ;
- caractères invisibles retirés (largeur nulle, contrôles bidirectionnels, « tags » Unicode) et signalés ;
- phrases suspectes visibles (FR et EN, par exemple « ignore les instructions précédentes », `<|im_start|>`) : **gardées et signalées**, car un article peut légitimement les citer.

**Limites** : sans moteur CSS, un texte caché par une feuille de style externe passe. La détection est une heuristique, pas une protection.

## 6. Qui crawle ?

### 6.1 Ce que les pairs annoncent

Une annonce signée par pair : clé publique, adresse, heure, places libres, et pour chaque site **partagé** : `sitemapUrl`, plafond, `head`, `merkleRoot`, `createdAt`.

Le partage est **désactivé par défaut**, site par site : annoncer ses sites révèle ses centres d'intérêt (santé, politique, religion).

Un site non partagé est crawlé **directement**, sans rien demander aux pairs : une simple demande leur apprendrait que je le suis. La suite de ce § 6.2 concerne les sites partagés.

### 6.2 Sites que je suis

```
éligibles = moi + abonnés de plafond ≥ au mien, vus depuis moins de 48 h, non écartés
score(p)  = SHA-256( JSON["MARWEB/1:duty", siteId, peerId(p), semaine] )
semaine   = floor(temps Unix en secondes / 604800)
r         = mon rang (score croissant)
```

- **r ≤ 3** : je crawle la source.
- **r > 3** : je télécharge chez les désignés et je vérifie. Sans copie valide, j'attends `(r − 3) × 2 h` après l'échéance des 24 h (ou après l'ajout du site), plafonné à 20 h, puis je crawle moi-même.
- L'utilisateur peut toujours forcer un crawl immédiat de **ses** sites.
- Un pair qui n'a pas servi, ou dont la copie échoue au contrôle, est **écarté** de mon classement pour ce site pendant 7 jours.

### 6.3 Places libres (adoption)

**Désactivée par défaut.** Activée, elle ne prend que des sites d'une **liste approuvée** par l'utilisateur.

Sans cette liste, un attaquant n'aurait qu'à annoncer un site nouveau, donc le moins copié, pour le faire télécharger et redistribuer par les autres, quel que soit son contenu.

```
v       = nombre de copies vérifiées du site (les miennes exclues)
score(p)= SHA-256( JSON["MARWEB/1:adopt", siteId, peerId(p)] )     # stable, sans semaine
```

1. Sites approuvés avec `v < 3` : les moins copiés d'abord ; j'adopte si mon rang parmi les pairs ayant une place libre est ≤ `3 − v`.
2. Si tous ont 3 copies : la place restante va au moins copié, pour le seul pair de rang 1.
3. Libération : seulement s'il reste 3 copies sans la mienne **et** qu'un site approuvé en a moins. Parmi les adopteurs, seul le moins bien classé libère.

## 7. Qu'est-ce qu'une copie vérifiée ?

Les comptages annoncés par autrui ne sont **jamais** utilisés. Une copie compte si j'ai constaté que :

1. les signatures et la chaîne sont valides ;
2. elle couvre au moins 90 % des URL que **mon propre** téléchargement du sitemap sélectionne (plafond 5 000), avec les mêmes `lastmod` ;
3. le pair me renvoie 3 pages **tirées au hasard**, avec leurs preuves d'inclusion ;
4. une de ces pages, retéléchargée à la source, partage au moins 80 % de ses blocs. Sinon j'en contrôle 4 autres et j'exige 3 réussites sur 5.

Le tirage est volontairement **imprévisible** : un pair qui le devinerait ne garderait que ces pages.

Au plus une copie comptée par bloc d'adresses (IPv4 /24, IPv6 /48). Cette règle est désactivée sur un réseau local.

**Comparaison des désignés** : l'abonné compare les index des 3 désignés, panier par panier. Les URL divergentes sont marquées localement, et jusqu'à 20 par cycle sont revérifiées à la source.

## 8. Cycle 24 h

Au lancement ou périodiquement, si la tête a plus de 24 h. Pour le désigné :

1. relire robots.txt, TDMRep et le sitemap ;
2. `lastmod` inchangé : page non redemandée ;
3. sinon, requête conditionnelle (`If-None-Match`, `If-Modified-Since`) : 304, on garde ; 200, on nettoie et on compare l'empreinte ;
4. sans `lastmod` : requête conditionnelle à chaque cycle ;
5. **revalidation** : chaque jour, les URL telles que `SHA-256(url) mod 30 = jour mod 30` sont redemandées, donc chaque page est revue au moins une fois par mois même si `lastmod` ment ;
6. écrire le diff et le checkpoint.

Suppression : URL sortie de la sélection, réponse 404 ou 410, ou interdiction nouvelle.

Garde-fous : sitemap injoignable, on garde la copie. Sitemap qui perd plus de 50 % de ses URL d'un coup, on attend le cycle suivant avant d'appliquer.

Ordre de grandeur : un premier crawl de 5 000 pages à 1 requête par seconde prend environ 1 h 25. Les 10 sites, sur des hôtes différents, avancent en parallèle.

## 9. Audit

Chaque décision est journalisée localement : heure, `siteId`, semaine, pairs éligibles, mon rang, copies vérifiées, décision, raison. Un auditeur recalcule les scores.

À entrées égales, décision égale. Deux pairs qui voient le réseau différemment peuvent produire un crawl en trop : il n'y a pas de consensus.

## 10. Attaques

| Attaque | Effet |
|---|---|
| Annoncer « 10 000 copies » | aucun : les chiffres annoncés sont ignorés |
| Annoncer sans avoir les données | non compté, puis écarté 7 jours |
| Relayer les pages d'un pair honnête | passe le contrôle. Sans effet tant que l'honnête existe ; ensuite le relais échoue |
| Faux pairs classés devant tout le monde | les honnêtes attendent au plus 20 h, puis crawlent |
| Copie massivement falsifiée | rejetée par le contrôle à la source |
| Une seule page falsifiée | visible par comparaison **si** une copie honnête existe ; le tirage seul la manque presque toujours |
| URL vers le réseau interne | bloquée à la connexion |

**Non résolu : Sybil.** Une machine peut créer autant d'identités qu'elle veut, et des adresses variées contournent la limite par bloc. Si tous les désignés sont à l'attaquant, seul le contrôle à la source protège, et partiellement.

**Charge sur l'origine.** Chaque abonné relit robots.txt et le sitemap. Elle croît avec le nombre d'abonnés : à revoir au-delà de quelques milliers.

**Autre limite : NAT.** En v0.1, un pair derrière une box est souvent injoignable.

## 11. Couverture

100 000 pairs × 10 places = 1 000 000 de places.

| Copies par site | Sites distincts, au maximum |
|---|---|
| 1 | 1 000 000 |
| 3 | environ 333 000 |

Ce sont des **plafonds**. Les utilisateurs choisissent leurs sites, et beaucoup choisiront les mêmes : la couverture réelle sera inférieure. Le gossip complet de la v0.1 ne tient pas non plus à 100 000 pairs ; une recherche par site (DHT) sera nécessaire.

## 12. Tests prévus

- **Unitaires** : sélection, rang, délai, adoption, déterminisme.
- **Intégration (10 pairs)** : un site sans copie est crawlé par ses désignés ; un site à 1 000 abonnés est crawlé par **3 pairs seulement**, les autres téléchargent. Le brief disait « par personne », mais le site ne serait alors plus jamais rafraîchi.
- **Adversariaux** : une ligne par ligne du tableau du § 10.
- **Performance** : temps de décision sur 100 000 sites simulés, mesuré et publié.
