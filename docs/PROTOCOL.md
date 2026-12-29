# MARWEB/1 : le format `.marweb`

> **Statut : proposition à valider.** Aucun code n'est encore écrit. La version anglaise viendra après validation.

## 1. Principes

- Un fichier `.marweb` contient **un site**, c'est-à-dire un sitemap.
- Tout ce qu'il contient est couvert par une empreinte, et l'état courant par une signature.
- Il est destiné aux machines. Ce n'est **pas** un chiffrement : c'est un ZIP, que n'importe quel outil peut ouvrir.
- Le code est écrit à neuf sous licence MIT. MAR sert d'exemple de conception, son code n'est pas copié.

## 2. Identifiants

| Nom | Définition |
|---|---|
| `site` | nom d'hôte du sitemap, en minuscules, en punycode |
| `sitemapUrl` | URL normalisée : schéma et hôte en minuscules, port par défaut et fragment retirés |
| `siteId` | `SHA-256("MARWEB/1:site\n" + sitemapUrl)` |
| `publicKey` | clé Ed25519, DER SPKI en hexadécimal |
| `peerId` | `SHA-256("MARWEB/1:peer:" + publicKey)` |

Toutes les empreintes sont des SHA-256 en hexadécimal minuscule. Les dates sont en ISO 8601, UTC.
`JSON[...]` désigne ci-dessous `JSON.stringify` d'un tableau : l'ordre est fixe, il n'y a pas d'ambiguïté.

## 3. Conteneur

ZIP (méthodes `stored` et `deflate`, noms UTF-8, date fixée au 1980-01-01, entrées triées, sans ZIP64).
À contenu égal, les octets sont égaux avec la même version de Node.

```
site.marweb
├── manifest.json
├── checkpoints/<site>.jsonl    une ligne par checkpoint, du plus ancien au plus récent
├── pages/<contentHash>.json    une page nettoyée
└── diffs/<seq>.json            ce qui a changé à chaque cycle
```

`media/` est réservé (§ 10).

## 4. Page

`pages/<contentHash>.json` ne contient que du **contenu**, avec les clés dans cet ordre et sans espaces :

```json
{"title":"…","lang":"fr","blocks":[["h1","…"],["p","…"],["li","…"]]}
```

- `contentHash` = SHA-256 des octets du fichier.
- Texte normalisé : Unicode NFC, espaces réduits, pas de surrogate isolé.
- Types de blocs : `h1` à `h6`, `p`, `li`, `quote`, `code`, `row`.
- L'URL et les dates sont dans le manifeste. Deux URL au contenu identique partagent donc un fichier, et deux pairs obtiennent la même empreinte pour le même texte.

## 5. Manifeste

```json
{
  "format": "MARWEB",
  "formatVersion": 1,
  "exportedAt": "2026-12-29T00:00:00Z",
  "site": "example.org",
  "sitemapUrl": "https://example.org/sitemap.xml",
  "head": "<hash du dernier checkpoint>",
  "merkleRoot": "<racine, § 7>",
  "pages": [
    {"url": "…", "hash": "…", "size": 4213, "lastmod": "…", "etag": "…",
     "httpLastModified": "…", "fetchedAt": "…", "flags": []}
  ],
  "media": [],
  "files": {"checkpoints/example.org.jsonl": "…", "diffs/4.json": "…"},
  "globalHash": "…"
}
```

- `pages` est trié par URL. `lastmod`, `etag` et `httpLastModified` peuvent valoir `null`.
- `flags` signale les soupçons d'injection (voir `CRAWLER.md`). Il n'entre pas dans `contentHash` : le détecteur peut évoluer sans que le contenu « change ».
- `files` donne l'empreinte de chaque entrée, hors manifeste et hors pages (le nom d'une page est son empreinte).
- `globalHash` = SHA-256 de `JSON["MARWEB/1:file", formatVersion, exportedAt, site, sitemapUrl, head, merkleRoot, indexHash, media, files triés]`.
- `indexHash` = SHA-256 de `JSON["MARWEB/1:index", [[url, hash, size, lastmod, etag, httpLastModified, fetchedAt, flags], …]]`.

## 6. Checkpoint

Une ligne JSON par état du site :

| Champ | Contenu |
|---|---|
| `seq` | entier ; 0 pour le premier |
| `parent` | hash du checkpoint précédent, `null` si et seulement si `seq` = 0 |
| `siteId` | voir § 2 |
| `createdAt` | date déclarée par le producteur |
| `cleanerVersion` | version de l'algorithme de nettoyage |
| `merkleRoot`, `pageCount`, `indexHash` | état des pages |
| `diffHash` | SHA-256 de `diffs/<seq>.json`, `null` si `seq` = 0 |
| `publicKey` | producteur de ce checkpoint |
| `hash` | calculé |
| `signature` | Ed25519 de `"MARWEB/1:sig:" + hash` |

```
hash = SHA-256( JSON["MARWEB/1:checkpoint", siteId, sitemapUrl, seq, parent, createdAt,
                     cleanerVersion, merkleRoot, pageCount, indexHash, diffHash, publicKey] )
```

- La signature couvre donc l'index entier, y compris les `lastmod`.
- Des producteurs différents peuvent se succéder dans la chaîne. Deux pairs peuvent prolonger le même parent : ces branches sont normales, il n'y a pas de tête mondiale.
- On garde les **30 derniers** checkpoints. Le parent du plus ancien conservé n'est plus vérifiable.

## 7. Arbre de Merkle par paniers

```
feuille(url, hash) = SHA-256( JSON["MARWEB/1:leaf", url, hash] )
nœud(g, d)         = SHA-256( JSON["MARWEB/1:node", g, d] )
panier             = les 2 premiers caractères hexadécimaux de SHA-256(url)   → 256 paniers
```

- La racine d'un panier est l'arbre de ses feuilles triées par URL. Un niveau impair promeut le dernier élément, sans le dupliquer. Un panier vide vaut `SHA-256("MARWEB/1:empty")`.
- `merkleRoot` est l'arbre des 256 racines de panier, dans l'ordre `00` à `ff`.

**Pourquoi des paniers.** Avec un arbre sur la liste triée des URL, une seule insertion décalerait les feuilles suivantes et changerait presque tous les sous-arbres. Ici, elle ne touche qu'un panier.

**Entre pairs** : racines égales, rien à faire. Sinon on échange les 256 racines, puis les entrées des seuls paniers différents, puis les seules pages dont on n'a pas l'empreinte.

**Limite** : Merkle compare deux copies. Il ne détecte **pas** un changement sur le site d'origine (voir `CRAWLER.md`, cycle 24 h).

## 8. Diffs

```json
{"seq":4,"from":"<racine précédente>","to":"<racine>",
 "added":[["url","hash"]],"removed":[["url","ancien"]],"modified":[["url","ancien","nouveau"]]}
```

- Il n'y a pas de liste `unchanged` (prévue dans le brief) : elle se déduit de l'index.
- Le texte d'une page supprimée est effacé. Le diff n'en garde que l'URL et l'empreinte.
- On garde les 30 derniers diffs.

## 9. Lecture : tout est vérifié, sinon refus

Le lecteur refuse :

- une `formatVersion` inconnue, une entrée ou un champ inconnu, un nom en double ou dangereux ;
- une page dont l'empreinte diffère de son nom, une page manquante ou non référencée ;
- une racine, un `indexHash`, un `globalHash` ou une entrée de `files` qui ne correspond pas ;
- une `head` qui n'est pas le dernier checkpoint, une chaîne rompue, une signature invalide ;
- un fichier hors limites : 60 000 entrées, 50 Mio pour le manifeste, 5 Mio pour toute autre entrée, 500 Mio décompressés ;
- un `media` non vide.

Plafond absolu : **50 000 pages** par fichier.

## 10. Médias (plus tard)

`media` reste vide en version 1. La version 2 ajoutera `media/<sha256>` et des entrées `{url, hash, size, alt}`. Un lecteur v1 refusera un fichier v2.

## 11. Ce que le format ne garantit pas

- **La vérité** : une signature dit qui a produit l'état, pas que le texte correspond au site.
- **La fraîcheur** : `createdAt` est déclaré par le producteur.
- **La confidentialité** : le fichier est lisible par qui le veut.
- **L'innocuité** : le texte des pages est une **donnée**, jamais une instruction. Une IA qui le lit doit le traiter comme tel.
