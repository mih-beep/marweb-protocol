# MARWEB : le partage par invitation

> **Statut : spécification du 1er janvier 2027, codée** (`src/identity.ts`, `src/friends.ts`). Essayée entre deux instances sur une seule machine, pas entre deux machines. Le chiffrement n'a pas été audité.

Deux personnes qui se connaissent déjà relient leurs deux MARWEB. Pas de profil, pas d'annuaire, pas de nom d'utilisateur, pas de mot de passe. Il faut l'accord des deux, et chacun peut partir quand il veut.

C'est **indépendant du partage public** (`P2P.md`) : on peut ne rien partager avec le réseau et échanger avec des pairs de confiance. C'est **désactivé par défaut**.

## 1. L'identifiant

```
marweb-peer:v1:<clé d'identité>.<clé de chiffrement>@<hôte:port>[,<hôte:port>…]#<contrôle>
```

| Morceau | Contenu |
|---|---|
| clé d'identité | clé publique Ed25519, 32 octets en base64url. Elle signe. |
| clé de chiffrement | clé publique X25519, 32 octets en base64url. Elle chiffre. |
| adresses | 1 à 3 adresses où joindre cette machine |
| contrôle | 8 caractères hexadécimaux : un copier-coller abîmé est refusé tout de suite |

**Pourquoi pas un hash court** : sans serveur ni DHT, un hash ne dit ni où envoyer la demande, ni avec quelle clé la chiffrer. Il faudrait un annuaire, et il n'y en a pas.

**Empreinte** : 16 caractères hexadécimaux calculés sur les deux clés. Les deux personnes peuvent la comparer de vive voix pour vérifier que personne n'a remplacé l'identifiant en route.

**Les adresses** : d'abord l'adresse publique saisie dans les réglages, sinon les adresses du réseau local. Hors du même réseau, il faut saisir son adresse publique et rediriger le port 6281. Chaque message porte les adresses du moment : la relation survit à un changement tant qu'un des deux reste joignable, sinon on échange un nouvel identifiant.

Les clés privées sont dans `~/.marweb/keys/identity.key`. Elles ne sortent jamais. Qui les copie devient toi.

## 2. De la demande à la relation

1. A active le partage par invitation, copie son identifiant et l'envoie **hors MARWEB**.
2. B le colle. Sa machine enregistre « invitation envoyée » et contacte A.
3. A voit la demande, avec l'empreinte de B. Il accepte ou refuse.
4. Accepté : la relation est créée des deux côtés.

| État chez moi | Sens | Ce que je réponds |
|---|---|---|
| `invited` | j'ai collé son identifiant | s'il me contacte : `trusted` (il a mon accord) |
| `asked` | il me demande, je n'ai pas décidé | `pending` |
| `refused` | j'ai refusé | `pending` : le refus ne se voit pas |
| `trusted` | accord des deux | `trusted`, avec mes sites cochés pour lui |
| `revoked` | j'ai révoqué, il ne le sait pas encore | `revoked` |
| `ended` | il a mis fin à la relation | `unknown` |

- **Hors ligne** : la demande reste en attente chez B, qui réessaie toutes les 10 minutes. Elle arrive quand A est en ligne en même temps que B.
- **Collage croisé** : si A et B ont chacun collé l'identifiant de l'autre, la relation se crée seule. Utile quand un seul des deux est joignable et qu'on ne sait pas lequel.
- **Bornes** : 50 demandes en attente au plus, oubliées après 30 jours.

## 3. Les messages

Une seule route, sur le port des pairs : `POST /marweb/p2p/v1/private`.

**Demande** : un couple de clés X25519 neuf à chaque message, un secret partagé avec la clé de chiffrement du destinataire, HKDF-SHA256, AES-256-GCM. À l'intérieur : l'identité de l'expéditeur, l'heure, le type, le contenu, et une **signature Ed25519** qui couvre aussi le destinataire et la clé éphémère.

**Réponse** : chiffrée avec une seconde clé tirée du même secret. Seul le détenteur de la clé de chiffrement attendue peut la produire.

**Rejeu** : l'heure doit être à 10 minutes près de la mienne, et strictement plus récente que le dernier message reçu de ce pair.

Un message qui ne se déchiffre pas reçoit 404, comme si la route n'existait pas.

| Type | Envoyé quand | Réponse |
|---|---|---|
| `invite` | relation `invited` | `{state}` |
| `sync` | relation `trusted` | `{state, sites, addresses}` |
| `revoke` | relation `revoked` | `{state}` |
| `index`, `page`, `copy` | site coché des deux côtés | comme dans `P2P.md` § 3, chiffré |

## 4. Stockage local

`~/.marweb/peers.json` :

| Champ | Contenu |
|---|---|
| `peerId` | l'empreinte des deux clés |
| `signKey`, `boxKey` | les deux clés publiques du pair |
| `label` | un repère que j'écris pour moi. Il n'est jamais envoyé |
| `status`, `since` | l'état ci-dessus, et depuis quand |
| `acceptedAt` | date de l'accord, vide tant qu'il n'y en a pas |
| `lastSeen` | dernier message authentifié reçu |
| `addresses` | où le joindre |
| `mine` | les sites que je partage avec lui |
| `theirs` | les sites qu'il partage avec moi |
| `heard`, `sent` | heures du dernier message pris et envoyé, contre le rejeu |

Les annonces du réseau public, qui étaient dans `peers.json`, passent dans `announcements.json`. La reprise est automatique.

## 5. Quels sites

- Chacun coche, **pour chaque pair**, les sites qu'il partage.
- **Réciproque** : un site ne s'échange que si les deux l'ont coché.
- Un site que l'autre a coché et que je ne suis pas m'est **proposé**. Rien n'est ajouté sans mon clic.
- Cocher un site pour un pair n'annonce **rien** au réseau public.
- Un site qui refuse d'être lu n'est pas servi. Un site sans sitemap ne s'échange pas : deux machines n'y trouvent pas forcément la même liste de pages.

## 6. Preuve de copie

La confiance ouvre la porte, elle ne remplace pas le contrôle. Avant de prendre une page, le pair est vérifié **comme n'importe quel pair** (`CRAWLER.md`, § 7) : index signé, trois pages tirées au hasard avec leurs preuves de Merkle, comparaison à la source.

Une page n'est gardée que si :

- le pair l'a **lue lui-même** à la source (elle ne porte pas `from-peer`), ce qui empêche deux machines de se renvoyer la même page sans que personne ne relise le site ;
- il l'a lue il y a moins de 7 jours, plus récemment que la mienne, et pas à une date en avance sur mon horloge de plus de 10 minutes ;
- elle est dans ma sélection, au même `lastmod`, et permise par `robots.txt` et TDMRep, que je lis moi-même ;
- aucun motif d'injection n'y est trouvé.

Elle porte alors `from-peer`. Il n'y a **pas de tirage de rang** entre pairs de confiance : à deux ou trois, le tirage ferait lire la source à tout le monde.

## 7. Révocation

« Révoquer » coupe tout de suite : je ne sers plus rien à ce pair et je ne lui demande plus rien. Il en est informé dès que les deux machines peuvent se joindre, sinon à son prochain contact ; l'avis est gardé 30 jours au plus.

**Ce qu'il a déjà copié reste chez lui.** On ne reprend pas une copie.

## 8. Qui voit quoi

| Qui | Voit |
|---|---|
| Un pair de confiance | mon adresse IP, les sites que je coche pour lui, leurs pages, la clé de site qui signe mes copies (il peut la relier à moi si je partage aussi ce site en public), les dates de lecture |
| Qui observe le réseau | les deux adresses IP, les moments et les volumes d'échange |
| Quelqu'un qui a seulement mon identifiant | mon adresse, et il peut m'envoyer une demande |
| Personne | mes recherches, mon journal, mes clés privées, les sites non cochés |

## 9. Limites

- **Il faut qu'un des deux soit joignable.** Les pages vont dans le sens « je demande, tu réponds » : la machine qu'on ne peut pas joindre reçoit, mais ne sert pas.
- Pas de percement de NAT.
- Les deux machines doivent tourner en même temps, horloges à 10 minutes près.
- Le chiffrement est fait avec les primitives de Node, sans bibliothèque ni audit. Qui vole la clé de chiffrement d'une machine et a enregistré le trafic peut relire les messages passés.
- L'accord et la réciprocité sont des règles de ce logiciel. Un logiciel modifié peut faire autre chose des pages qu'il a reçues.
- La signature prouve l'intégrité, pas la vérité.
