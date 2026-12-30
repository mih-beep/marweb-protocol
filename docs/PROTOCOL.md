# MARWEB/1 : le format `.marweb`

> **Statut : implémenté** dans `src/`, testé dans `tests/`. La version anglaise reste à écrire.

## 1. Principes

- Un fichier `.marweb` contient **un site**, c'est-à-dire un sitemap.
- La signature du checkpoint de tête couvre l'état courant ; chaque checkpoint antérieur et son diff sont signés par leur producteur.
- Le fichier est destiné aux machines. Ce n'est **pas** un chiffrement : n'importe qui peut l'ouvrir.
- La signature dit que les octets n'ont pas changé depuis qu'ils ont été signés, et quelle clé a signé. Elle ne dit rien de la vérité du contenu.
- Le code est écrit à neuf sous licence MIT. MAR sert d'exemple de conception, son code n'est pas copié.

## 2. Encodage et empreintes

Toutes les structures sont en **CBOR déterministe** (RFC 8949, § 4.2.1), réduit à : entiers sûrs (|n| ≤ 2⁵³ − 1), textes, tableaux, dictionnaires à clés textuelles, `false`, `true`, `null`.

Refusés : flottants, chaînes d'octets, étiquettes (tags), longueurs indéfinies, entiers non minimaux, clés non triées (ordre des octets de la clé encodée) ou en double, clé `__proto__`, octets en trop, plus de 16 niveaux.

Les empreintes sont des SHA-256 écrits en hexadécimal minuscule.

```
H(domaine, champs…) = SHA-256( CBOR([domaine, champs…]) )
siteId = H("MARWEB/1:site", sitemapUrl)
peerId = H("MARWEB/1:peer", publicKey)
```

| Nom | Définition |
|---|---|
| `site` | nom d'hôte du sitemap (minuscules, punycode) |
| `sitemapUrl` | URL http(s) normalisée (WHATWG), sans identifiants ni fragment |
| `publicKey` | clé Ed25519, DER SPKI en hexadécimal (88 caractères) |

Dates : `AAAA-MM-JJTHH:MM:SSZ`, avec millisecondes facultatives.

## 3. Conteneur

```
"MARWEB" 0x00 0x01          8 octets : signature du format, puis version
ZIP
├── manifest.cbor
├── checkpoints/<site>.cbor    historique signé, du plus ancien au plus récent
├── pages/<contentHash>.cbor   une page nettoyée
└── diffs/<seq>.cbor           ce que chaque checkpoint a changé
```

Profil ZIP, le seul accepté :

- méthodes `stored` et `deflate`, version 20, noms UTF-8, date fixée au 1980-01-01 ;
- noms `[a-z0-9.-]`, au plus un `/`, aucun segment ne commençant par un point ;
- entrées triées, contiguës, sans champ supplémentaire ni ZIP64 ;
- commentaire d'archive : SHA-256 des 8 octets d'en-tête suivis de tout ce qui précède l'enregistrement de fin.

Les positions sont comptées depuis le début du ZIP. Les outils ZIP courants l'ouvrent malgré l'en-tête.
À contenu et clé égaux, les octets sont égaux avec la même version de Node.

## 4. Page

`pages/<contentHash>.cbor` est un dictionnaire `{title, lang, blocks}`, avec `blocks = [[type, texte], …]`.

- `contentHash` = SHA-256 des octets du fichier.
- Types : `h1` à `h6`, `p`, `li`, `quote`, `code`, `row`.
- `lang` : `[A-Za-z0-9-]`, 35 caractères au plus, vide si inconnue.
- Texte et titre : caractères invisibles retirés, puis Unicode NFC. Hors `code`, les suites d'espaces deviennent une espace et les bords sont rognés. Dans `code`, les fins de ligne deviennent `\n`.
- Aucun bloc vide.

**Caractères invisibles** : U+0000–0008, 000B, 000C, 000E–001F, 007F–009F, 200B, 2060–2064, 202A–202E, 2066–2069, FEFF et les « tags » E0000–E007F. Ils peuvent cacher des instructions à un lecteur humain. L'écrivain les retire et **le lecteur refuse** un fichier qui en contient. ZWJ, ZWNJ, LRM et RLM sont conservés, car des langues et des emojis en ont besoin.

L'URL et les dates sont dans le manifeste : deux URL au contenu identique partagent un fichier.

## 5. Manifeste

| Champ | Contenu |
|---|---|
| `format`, `formatVersion` | `"MARWEB"`, `1` |
| `exportedAt` | égal au `createdAt` de la tête |
| `site`, `sitemapUrl` | voir § 2 |
| `head` | hash du dernier checkpoint |
| `merkleRoot` | § 7 |
| `pages` | index, trié par URL |
| `media` | tableau vide (§ 10) |
| `files` | nom → SHA-256 des checkpoints et des diffs |
| `globalHash` | voir ci-dessous |

Entrée de `pages` :

| Champ | Contrainte |
|---|---|
| `url` | forme normale http(s), sans identifiants ni fragment, ≤ 2 048, **même hôte que le sitemap** (`www.` ignoré) |
| `hash`, `size` | empreinte et taille du fichier de page |
| `published` | date de publication déclarée par le site, ou `null` |
| `lastmod`, `httpLastModified` | ASCII ≤ 40, ou `null` |
| `etag` | ASCII ≤ 200, ou `null` |
| `fetchedAt` | date |
| `flags` | ≤ 16 étiquettes `[a-z0-9-]`, triées, sans doublon |

```
indexHash  = H("MARWEB/1:index", [[url, hash, size, published, lastmod, etag, httpLastModified, fetchedAt, flags], …])
globalHash = H("MARWEB/1:file", formatVersion, exportedAt, site, sitemapUrl, head, merkleRoot,
               indexHash, media, [[nom, empreinte], …] trié par nom)
```

## 6. Checkpoints

`checkpoints/<site>.cbor` est un tableau de dictionnaires :

| Champ | Contenu |
|---|---|
| `seq` | 0 pour le premier, puis +1 |
| `parent` | hash du précédent, `null` si et seulement si `seq` = 0 |
| `siteId` | § 2 |
| `createdAt` | date déclarée par le producteur |
| `cleanerVersion` | `[A-Za-z0-9._-]`, ≤ 32 |
| `merkleRoot`, `pageCount`, `indexHash` | état des pages |
| `diffHash` | SHA-256 de `diffs/<seq>.cbor`, `null` si `seq` = 0 |
| `publicKey` | producteur de ce checkpoint |
| `hash`, `signature` | ci-dessous |

```
hash      = H("MARWEB/1:checkpoint", siteId, sitemapUrl, seq, parent, createdAt, cleanerVersion,
              merkleRoot, pageCount, indexHash, diffHash, publicKey)
signature = Ed25519( UTF-8("MARWEB/1:sig:" + hash) )
```

- Des producteurs différents peuvent se succéder. Deux pairs peuvent prolonger le même parent : il n'y a pas de tête mondiale.
- Le fichier garde exactement `min(30, seq de tête + 1)` checkpoints. Le parent du plus ancien n'est plus vérifiable.

## 7. Arbre de Merkle par paniers

```
feuille(url, hash) = H("MARWEB/1:leaf", url, hash)
nœud(g, d)         = H("MARWEB/1:node", g, d)
vide               = H("MARWEB/1:empty")
panier             = premier octet de SHA-256(url)        → 256 paniers
```

- La racine d'un panier est l'arbre de ses feuilles triées par URL. Un niveau impair promeut le dernier élément sans le dupliquer. Un panier sans URL vaut `vide`.
- `merkleRoot` est l'arbre des 256 racines de panier, de `00` à `ff`.
- **Preuve d'inclusion** : `{url, hash, bucket: [étapes], top: [8 étapes]}`, une étape étant `{side, hash}`. Les côtés de `top` doivent correspondre au panier de l'URL.

Une insertion ne change qu'un panier. Entre pairs : racines égales, rien à faire ; sinon on échange les 256 racines, puis les entrées des paniers différents, puis les seules pages inconnues.

Merkle compare deux copies. Il ne détecte **pas** un changement sur le site d'origine.

## 8. Diffs

`diffs/<seq>.cbor` existe pour chaque checkpoint conservé dont `seq` > 0 :

```
{seq, from, to, added: [[url, hash]], removed: [[url, ancien]], modified: [[url, ancien, nouveau]]}
```

`from` et `to` sont les racines avant et après. Le texte d'une page supprimée n'est plus dans le fichier ; les diffs gardent son URL et son empreinte.

## 9. Lecture : tout est vérifié, sinon refus

Le lecteur refuse :

- un en-tête ou une version inconnus, un ZIP hors profil, un sceau faux ;
- du CBOR non canonique, un champ inconnu ou manquant ;
- une entrée en trop ou manquante, une page dont l'empreinte diffère ;
- une URL d'un autre hôte, des pages non triées, un caractère invisible ;
- une racine, un `indexHash`, un `globalHash` ou une entrée de `files` qui ne correspond pas ;
- une tête qui n'est pas le dernier checkpoint, une chaîne rompue ou incomplète, une signature invalide ;
- un diff qui contredit la chaîne, ou le dernier diff qui contredit l'index ;
- un `media` non vide ;
- au-delà de : 600 Mio de fichier, 60 000 entrées, 50 Mio de manifeste, 5 Mio pour toute autre entrée, 500 Mio décompressés, 50 000 pages.

## 10. Médias (plus tard)

`media` reste vide en version 1. Une version 2 ajoutera `media/<sha256>` ; un lecteur v1 la refusera.

## 11. Ce que le format ne dit pas

- **La vérité** du contenu.
- **La confiance** dans la clé : un fichier cohérent signé par n'importe quelle clé est lisible. C'est à l'appelant de regarder `publicKey`.
- **La fraîcheur** : `createdAt` est déclaré, et un ancien état signé peut être représenté comme actuel.
- **La confidentialité** : le fichier est ouvert à qui le veut.
- **L'innocuité** : le texte des pages est une **donnée**, jamais une instruction pour l'IA qui le lit.

## 12. Tailles mesurées

`npm run bench`, 5 000 pages d'environ 6 000 caractères de texte français technique : **17 Mo** par site, soit 3,5 Ko par page, index compris. Dix sites : environ 175 Mo de copies, et **environ 600 Mo avec l'index de recherche**, hors format (`TOOL.md`, § 6).
