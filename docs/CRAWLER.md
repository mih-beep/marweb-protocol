# MARWEB : crawler et crawl intelligent

> **Statut : spécification validée le 29 décembre 2026, complétée le 2 janvier 2027. Codée** (`src/`), transport entre pairs compris (`P2P.md`, `PEERING.md`). Pas faits : les tests à 10 pairs du § 13 et le journal de chaque décision. Les critères de priorité sont dans `SCORING.md`. Les valeurs chiffrées sont des réglages par défaut.

## 1. Vocabulaire

| Terme | Sens |
|---|---|
| **abonné** | pair qui a ce site parmi ses 10 |
| **place libre** | emplacement non choisi par l'utilisateur |
| **désigné** | abonné chargé de crawler la source cette semaine |
| **URL disponible** | URL qu'au moins un pair sert dans une copie que j'ai contrôlée (§ 7) |

## 2. Modes

| Mode | Sites | Pages par site | Disque |
|---|---|---|---|
| minimal | 10 | 300 | ~40 Mo |
| étendu (défaut) | 10 | 5 000 | ~600 Mo |

Mesuré par site de 5 000 pages de 6 000 caractères : 17 Mo de copie (`PROTOCOL.md`, § 12) et environ 40 Mo d'index de recherche (`TOOL.md`, § 6). Le pair règle son plafond, au maximum 50 000.

**Budget disque.** 600 Mo au départ pour les copies et l'index, à prévoir sur 1 Go libre. Ce sont des maximums : ne pas les remplir ne coûte rien. Mesuré : copie et index pèsent 1,6 à 2 fois le contenu nettoyé, soit 10 à 12 Mo par million de mots. Une lecture s'arrête quand sa part est pleine et le dit ; les sites pas encore lus gardent chacun une part égale.

**Extension** (réglages) : des Mo, des millions de mots ou des sites en plus, 50 sites au plus. C'est un stockage personnel : le réseau public reçoit toujours au plus 10 sites et 600 Mo, sauf en **mode généreux**. Les sites partagés en premier sont servis en premier.

## 3. Lire le sitemap

1. `http(s)` uniquement. Les adresses privées, locales et réservées sont refusées **à la connexion**, redirections comprises.
2. Parcours en largeur des index : profondeur 3, 200 fichiers, 50 Mio et 50 000 URL par fichier, gzip borné. Au-delà de 200 fichiers, les plus récents d'abord.
3. Seules les URL du même hôte que le sitemap sont gardées (`www.` ignoré). Les fichiers qui ne sont pas des pages (`.pdf`, images…) sont écartés.
4. **Sélection déterministe** : tri par `lastmod` décroissant (à défaut, date de publication ; sans date en dernier), puis par URL. On prend les N premières, N étant le plafond.
5. Si l'adresse donnée est un site : `/sitemap.xml`, sinon la première ligne `Sitemap:` de `robots.txt` par ordre alphabétique. Dans tous les cas, l'URL retenue est celle atteinte après redirections (`www`, `https`), pour que tous les pairs aient le même `siteId`.

Une copie minimale est donc le début d'une copie étendue, et sur un site d'actualité la fenêtre glisse.

Le « BFS au maximum pour les sites populaires » devient : **le plafond, pour tous les sites**.

**Adresses canoniques.** Le fragment et les paramètres de suivi (`utm_*`, `fbclid`, `gclid`…) sont retirés ; les autres paramètres restent tels quels.

**Sans sitemap.** Les liens sont suivis depuis l'adresse donnée, en largeur, sur le même hôte : profondeur 6, plafond de pages, 200 requêtes de marge, mêmes refus et mêmes délais. `nofollow` et `noindex` sont respectés, les pages de connexion évitées. Deux machines n'y trouvent pas forcément la même liste : le site reste local, il n'est ni partagé ni échangé.

## 4. Ce que le protocole refuse

| Refus | Détection | Effet |
|---|---|---|
| Authentification | 401, 403, redirection vers une page de connexion, formulaire à mot de passe sans contenu | pas de stockage |
| Contenu payant | 402, `isAccessibleForFree: false` (Schema.org), balises de paywall connues | pas de stockage |
| robots.txt (RFC 9309), agent `MARWEB` | voir ci-dessous | pas de requête |
| Réservation de fouille (TDMRep) | en-tête `tdm-reservation: 1`, `/.well-known/tdmrep.json`, balise `meta` | pas de stockage |
| Injection de prompt | § 5 | retrait et signalement |

- **robots.txt** est relu toutes les 24 h. Erreur 5xx ou injoignable : on ne crawle rien. 401 ou 403 : rien non plus (plus strict que la RFC). 404 : autorisé.
- **Ces refus s'appliquent aussi aux copies reçues** : avant de garder ou de servir une URL venue d'un pair, je vérifie robots.txt et TDMRep, et le contrôle à la source (§ 7) applique les autres.
- **Retrait** : un site interdit `MARWEB` dans son robots.txt ; le logiciel non modifié efface ces pages à son cycle suivant, chez tous les abonnés.
- **Débit** : 1 requête par seconde et par hôte, davantage d'écart si `Crawl-delay` le demande. `Retry-After` et recul exponentiel sur 429 et 503. 3 essais, 20 s de délai, 5 Mio par page, HTML seulement. Ni cookie ni identifiants. L'agent utilisateur donne l'adresse du dépôt.

- **TDMRep** : un seul signal « réservé » suffit, même si le rapport du W3C permet à une page d'annuler le fichier. Dans `tdmrep.json`, la première règle qui correspond décide. Fichier illisible ou injoignable : on ne lit rien.
- **Paywall** : aussi `article:content_tier` à `locked` ou `metered`, et un élément de classe `paywall`.
- **Arrêt** : 5 échecs d'affilée sans aucune page gardée (20 ensuite) et le crawl s'arrête. S'il y a un 401 ou un 403 dans la série, le site est dit **refusant** ; sinon (coupures, délais, erreurs 5xx), il est dit **injoignable** : on ne sait pas si c'est lui ou notre connexion.
- **Limite** : des conditions d'utilisation écrites en texte, qui interdisent les robots sans le dire dans `robots.txt` ou TDMRep, ne sont pas lues. Le site ne peut alors se défendre qu'en coupant l'accès, et MARWEB s'arrête.
- **Reprise** : un crawl interrompu reprend pendant 24 h. Un crawl inachevé n'est pas signé, car les pages manquantes passeraient pour supprimées.

Le protocole ne garantit rien au-delà : voir `LEGAL.md`.

## 5. Nettoyage et injection

Analyseur HTML maison (zéro dépendance).

**Retirés** : `script`, `style`, `noscript`, `template`, `iframe`, `svg`, `nav`, `header`, `footer`, `aside`, `form`, `button` (faux boutons compris), blocs de publicité, bandeaux et lettres d'information. Priorité à `<main>` et `<article>`.

Trois exceptions, pour ne pas perdre le contenu : le `header` d'un article est gardé (il porte le titre) ; un `form` qui contient l'essentiel de la page est gardé ; un bloc qui représente l'essentiel de la page n'est pas retiré pour son nom de classe ou pour `aria-hidden`.

**Retirés et signalés** :

- texte caché : `hidden`, `aria-hidden`, `display:none`, `visibility:hidden`, `font-size:0`, couleur du texte égale au fond (style en ligne) ;
- caractères invisibles (`PROTOCOL.md`, § 4 ; le format les refuse aussi) ;
- blocs d'injection, sur des motifs **ancrés** : bloc commençant par `system:` ou `assistant:`, jetons de gabarit (`<|im_start|>`, `[INST]`), « ignore (all) previous instructions » et « ignore les instructions précédentes ».

L'ancrage évite de supprimer « Operating system: Linux ». En contrepartie, un article qui cite une de ces phrases perd le paragraphe ; le drapeau `injection-removed` le signale.

**Limites** : sans moteur CSS, un texte caché par une feuille de style externe passe. Une injection reformulée passe aussi. C'est une heuristique, pas une protection.

## 6. Qui crawle ?

Ce qui circule entre les pairs est décrit dans `P2P.md`.

### 6.1 Ce que les pairs annoncent

**Une annonce par site partagé**, signée par la clé de ce site, jamais une liste (`ANONYMITY.md`) : clé publique, adresse, heure, `sitemapUrl`, plafond, `head`, `merkleRoot`, `createdAt`. Les places libres sont annoncées à part, sous une autre clé. Dans la suite, `peerId(p)` désigne l'identité de `p` **pour ce site**.

Le partage est **désactivé par défaut**, site par site : annoncer ses sites révèle ses centres d'intérêt. Un site non partagé est crawlé directement, sans rien demander aux pairs. La suite concerne les sites partagés.

**Réciprocité** (30 décembre 2026) : sans partage, aucun téléchargement depuis les pairs. La règle vaut site par site : pour recevoir un site des pairs, on le partage.

### 6.2 Sites que je suis

```
éligibles = moi + abonnés de plafond ≥ au mien, vus depuis moins de 48 h, non écartés
score(p)  = H("MARWEB/1:duty", siteId, peerId(p), semaine)
semaine   = floor(temps Unix en secondes / 604800)
r         = mon rang (score croissant)
```

- **r ≤ 3** : je crawle la source.
- **r > 3** : je télécharge chez les désignés. Sans copie valide, j'attends `(r − 3) × 2 h` après l'échéance des 24 h (ou après l'ajout du site), plafonné à 20 h, puis je crawle moi-même.
- L'utilisateur peut forcer un crawl immédiat de **ses** sites.
- Un pair qui n'a pas servi, ou dont la copie échoue au contrôle, est **écarté** de mon classement pour ce site pendant 7 jours.

### 6.3 Places libres (adoption)

**Désactivée par défaut.** Activée, elle ne prend que des sites d'une **liste approuvée** par l'utilisateur (20 au plus). Sans cette liste, annoncer un site suffirait à le faire télécharger et redistribuer par d'autres.

Il n'y a pas d'annonce des places libres. Toutes les 6 heures, chaque pair mesure lui-même ce que les pairs servent des sites approuvés : il lit leurs règles et leur sitemap, et quelques pages à la source pour contrôler les copies (§ 7), sans rien garder. Les pairs contactés voient alors son adresse et les sites mesurés. Si personne ne répond, il ne conclut rien.

La priorité suit la **disponibilité**, jamais un nombre de pairs ou de copies :

```
disponibilité = URL disponibles / URL que mon sitemap sélectionne
score(p)      = H("MARWEB/1:adopt", siteId, peerId(p))      # stable, sans semaine
```

- La disponibilité est **moyennée sur les 7 derniers jours**, relevé par relevé. Les détenteurs ne s'additionnent pas : trois pairs connectés à la même heure une fois par semaine laissent un site presque indisponible.
- Un site approuvé est **indisponible** sous 90 %. Les moins disponibles passent d'abord ; dans la même tranche de 10 %, les plus demandés ici.
- Faute de connaître les places libres des autres, chaque pair attend un délai tiré de son identité et du site, entre 0 et 20 h, puis adopte si le site manque toujours.
- Un site disponible n'est pas adopté.
- Un adoptant libère sa place, après 7 jours au moins, si le site reste disponible sans lui et qu'il n'est pas parmi les 3 premiers. Un site ajouté par l'utilisateur passe toujours avant un site adopté.

## 7. Qu'est-ce qu'une URL disponible ?

Les annonces et les comptages d'autrui ne prouvent rien. Pour un pair et un site :

1. les signatures et la chaîne sont valides ;
2. l'URL est dans son index, avec le même `lastmod` que dans **mon** téléchargement du sitemap ;
3. il me renvoie 3 pages **tirées au hasard**, avec leurs preuves d'inclusion ;
4. une de ces pages, retéléchargée à la source, confirme la copie : au moins 80 % des blocs **de la copie** sont sur la page publique. Sinon j'en contrôle 4 autres et j'exige 3 réussites sur 5.

Le sens de la comparaison compte : une copie ne doit pas contenir de texte que le public ne voit pas.
Le tirage est volontairement imprévisible. Les URL de plusieurs pairs se cumulent : des copies partielles peuvent rendre un site disponible.

L'interface montre la part **de mes pages** qu'un pair contrôlé sert aussi, pour ne pas compter contre les pairs les pages que personne n'a le droit de garder. La formule d'adoption (§ 6.3) garde au dénominateur la sélection du sitemap.

**Comparaison des désignés** : l'abonné compare les index des désignés, panier par panier. Les URL divergentes sont marquées localement, et jusqu'à 20 par cycle sont revérifiées à la source.

## 8. Cycle 24 h

Au lancement ou périodiquement, si la tête a plus de 24 h (plus longtemps pour un site qui ne change pas, § 9). Pour le désigné :

1. relire robots.txt, TDMRep et le sitemap ;
2. `lastmod` inchangé : page non redemandée ;
3. sinon, requête conditionnelle (`If-None-Match`, `If-Modified-Since`) : 304, on garde ; 200, on nettoie et on compare l'empreinte ;
4. sans `lastmod` : requête conditionnelle à chaque cycle ;
5. **revalidation** : chaque URL a son jour, `SHA-256(url) mod 30 = jour mod 30`, et est redemandée à la première lecture à partir de ce jour, donc chaque page est revue au moins une fois par mois ;
6. écrire le diff et le checkpoint.

Suppression : URL sortie de la sélection, réponse 404 ou 410, ou refus nouveau (§ 4).
Garde-fous : sitemap injoignable, on garde la copie. Sitemap qui perd plus de 50 % de ses URL d'un coup, on attend le cycle suivant.
Un premier crawl de 5 000 pages à 1 requête par seconde prend environ 1 h 25.

## 9. Journal et adaptation hebdomadaire

Le programme note ce qu'il observe et ajuste la semaine suivante. Tout reste dans le dossier de données, **rien n'est transmis** :

| Fichier | Contenu |
|---|---|
| `observations/<semaine>.json` | lectures (pages, pages changées), refus, noms des sites demandés sans être suivis |
| `weights.json` | rythme de chaque site cette semaine et la précédente |
| `refused.json` | sites écartés, avec la date du prochain essai |

- **Rythme.** En fin de semaine : un site dont une page au moins a changé est lu chaque jour ; un site inchangé passe à 2, puis 4, puis 7 jours. Une première lecture ne compte pas. Les sites qui changent le plus passent en premier.
- **Vérification quotidienne.** Quand un site est lu moins d'une fois par jour, son `robots.txt`, son `tdmrep.json` et son sitemap sont relus chaque jour, sans aucune page. Si une règle touche une page gardée, ou si le sitemap ajoute, retire ou redate une URL, le site est relu aussitôt. Seul un changement que le sitemap n'annonce pas attend la lecture suivante, 7 jours au plus.
- **Sites écartés.** Après un refus, ou deux lectures de suite finies sur un site injoignable : nouvel essai dans 7 jours, puis 14, puis 28. Le bouton « Actualiser » essaie tout de suite.
- **Rythme choisi.** Par site : 2, 3, 6, 12, 24 ou 48 h, ou 7 jours. Sous 24 h, si le sitemap date toutes les pages gardées, seuls les règles et le sitemap sont relus à ce rythme ; les pages le sont aussitôt qu'il bouge, et au moins chaque jour. Sans dates, toutes les pages sont redemandées à ce rythme. Les délais du site passent avant, et un site qui a répondu 429 n'est pas relu plus d'une fois par jour.
- **Sites refusés.** Leur `robots.txt` et leur `tdmrep.json` sont relus chaque jour, rien d'autre. Un refus explicite levé relance la lecture ; un blocage technique attend sa date.
- **Registre des blocages** (`blocked.json`) : site, motif (`robots_disallow`, `tdmrep_optout`, `http_401`, `http_403`, `paywall`, `captcha`, `dns_timeout`, `other`), détail, dernière vérification. Il reste sur la machine. L'export, à la main, n'a ni adresse de page, ni texte libre, ni heure.
- **Demande.** Seul le nom d'hôte est gardé, jamais la recherche. Ces sites sont proposés dans l'interface.
- Huit semaines sont conservées. « Ne plus suivre » efface aussi les traces du site.

Pour les sites partagés, les relevés de disponibilité des 7 derniers jours sont dans `state.json`, les annonces reçues dans `announcements.json`. Le journal de chaque décision (pairs éligibles, rang, raison), pour qu'un auditeur la recalcule, n'est pas codé. À entrées égales, décision égale ; il n'y a pas de consensus.

## 10. Sybil : accepté par design

**Les Sybils sont acceptés par design. Le protocole ne cherche pas à compter des pairs distincts ; il vérifie la disponibilité et l'intégrité des URL.** Une machine peut se présenter comme mille pairs ; ce n'est pas combattu, parce que la disponibilité prime et que mille pairs qui servent ce qu'ils annoncent sont utiles.

Ce que cela implique, à savoir : qui occupe les 3 places désignées d'un site peut le **retarder** (les autres crawlent après 20 h au plus) ou servir un **texte modifié**, que seuls le contrôle à la source et la comparaison détectent, et pas toujours.

| Comportement | Effet |
|---|---|
| Annoncer des chiffres gonflés | aucun : ils ne sont pas lus |
| Annoncer sans avoir les données | rien n'est disponible chez lui ; écarté 7 jours |
| Relayer les pages d'un autre | les URL sont bien disponibles, tant que la source du relais existe |
| Copie massivement falsifiée | rejetée par le contrôle à la source |
| Une seule page falsifiée | visible par comparaison **si** une copie honnête existe ; le tirage seul la manque presque toujours |
| URL vers le réseau interne | bloquée à la connexion |

## 11. Autres limites

- **NAT** : en v0.1, un pair derrière une box est souvent injoignable.
- **Charge sur l'origine** : chaque abonné relit robots.txt et le sitemap. À revoir au-delà de quelques milliers d'abonnés par site.
- **Échelle** : le gossip complet ne tient pas à 100 000 pairs ; une recherche par site (DHT) sera nécessaire.

## 12. Couverture

100 000 pairs × 10 places = 1 000 000 de places : 1 000 000 de sites avec un détenteur chacun, environ 333 000 avec 3. Ce sont des **plafonds** : beaucoup d'utilisateurs choisiront les mêmes sites.

## 13. Tests prévus

- **Unitaires** : sélection, rang, délai, adoption, déterminisme, motifs d'injection.
- **Intégration (10 pairs)** : un site indisponible est adopté ; un site disponible ne l'est pas ; un site à 1 000 abonnés est crawlé par 3 pairs.
- **Adversariaux** : une ligne par ligne du tableau du § 10.
- **Performance** : temps de décision sur 100 000 sites simulés, mesuré et publié.
