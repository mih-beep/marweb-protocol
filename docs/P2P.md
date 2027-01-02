# MARWEB : le réseau entre pairs

> **Statut : codé le 31 décembre 2026** (`src/swarm.ts`, `src/peer-server.ts`). Essayé avec plusieurs pairs sur une seule machine. Pas encore entre deux machines, ni à travers Internet.

Les règles (qui lit la source, ce qu'est une URL disponible, Sybil) sont dans `CRAWLER.md`, §§ 6, 7 et 10. Ce document dit ce qui circule.

## 1. Quand le réseau existe

- Le partage est **désactivé par défaut**, site par site. Tant qu'aucun site n'est partagé : aucun port ouvert, aucune requête à un pair.
- Au premier site partagé, un second port s'ouvre (`6281`, `--peer-port`). L'interface et l'API restent sur `127.0.0.1:6279` : elles ne sont pas sur ce port.

## 2. Trouver des pairs

- L'utilisateur saisit l'adresse d'un premier pair dans les réglages. Ni serveur central, ni adresse intégrée, ni DHT.
- **Gossip** : à chaque échange on envoie ses annonces et un échantillon de celles reçues (200 au plus), et on reçoit la même chose. Toutes les 10 minutes et à chaque lecture d'un site partagé, avec les premiers contacts et 3 adresses tirées au hasard.
- **Mon adresse** : celle saisie ; sinon celle que voit un premier contact ; sinon celle par laquelle un pair m'a joint.
- Une adresse apprise par d'autres n'est contactée que si elle est **publique**. Une adresse du réseau local ou de la machine ne l'est que si l'utilisateur l'a saisie, telle quelle : une adresse IP, pas un nom.

## 3. Les messages

HTTP, préfixe `/marweb/p2p/v1`.

| Requête | Réponse |
|---|---|
| `POST /gossip` `{announcements}` | `{announcements, seenAs}` |
| `GET /sites/<siteId>/index` | `{manifest, history}` en base64 |
| `GET /sites/<siteId>/page?url=…` | `{page, proof}` |
| `GET /sites/<siteId>/copy` | le fichier `.marweb` |

Les trois dernières exigent l'en-tête `x-marweb-announcement` : l'annonce signée du demandeur **pour le même site**, en base64url. Sinon 403. Site non partagé : 404.

Une **annonce** porte `publicKey`, `address`, `time`, `sitemapUrl`, `cap`, `head`, `merkleRoot`, `createdAt`, `signature` (clé du site). `head` et `merkleRoot` valent 64 zéros quand on partage sans avoir encore de copie. Elle vaut 48 h.

## 4. La lecture d'un site partagé

1. Chaque pair lit lui-même `robots.txt`, TDMRep et le sitemap.
2. Gossip, puis contrôle de 3 détenteurs au plus, désignés d'abord : index signé, 3 pages au hasard avec leurs preuves, comparaison à la source.
3. **Rang 1 à 3** : lecture de la source. **Rang 4 et plus** : téléchargement des copies contrôlées.
4. D'une copie reçue, seules sont gardées les pages : de ma sélection, au même `lastmod`, autorisées par `robots.txt` et TDMRep, sans motif d'injection, produites par la même version du nettoyeur. Là où deux copies divergent, la source tranche (20 URL au plus). Les validateurs HTTP du pair sont ignorés.
5. Ces pages portent l'étiquette `from-peer`, visible dans la recherche, y compris par l'IA. La copie enregistrée est signée par ma clé : la signature dit que le fichier est intact, pas que j'ai lu la source.
6. **Passage de relais** : sans copie à prendre, un rang supérieur à 3 attend `(rang − 3) × 2 h`, 20 h au plus, puis lit la source. « Lire maintenant » n'attend pas.

## 5. Ce qui borne le port ouvert

Corps de requête limité, 300 requêtes par minute et par adresse, 64 connexions, 3 envois de copie à la fois, délais courts. Chaque fichier reçu passe par la lecture stricte du format. Aucun journal de qui a demandé quoi.

## 6. Limites

- **Moins de 4 pairs sur un site** : tous sont désignés et lisent la source. Le partage ne soulage alors rien ; il sert à la disponibilité et au contrôle.
- **NAT** : derrière une box, il faut une redirection de port et saisir son adresse. Pas de percement automatique.
- **Pas de chiffrement sur le réseau public** : les contenus sont signés et vérifiés, mais qui observe le réseau voit quels sites s'échangent. Les échanges entre pairs invités sont chiffrés (`PEERING.md`).
- **La réciprocité est une règle de ce logiciel.** Un logiciel modifié peut annoncer ce qu'il veut.
- **Ce qui n'est visible que dans la page** (paywall, en-tête ou balise TDM) n'est vu que sur les pages contrôlées à la source : un pair qui ne respecte pas ces refus peut faire passer le reste.
- Une page falsifiée isolée peut passer le contrôle (`CRAWLER.md`, § 10).
- **Pas codés** : la DHT, le chiffrement du réseau public, l'anonymat, le journal des décisions.
- **Part servie** : au plus 10 sites et 600 Mo, sauf en mode généreux. L'adoption (`CRAWLER.md`, § 6.3) est désactivée par défaut.
