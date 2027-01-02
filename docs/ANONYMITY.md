# MARWEB : anonymat des pairs

> **Statut : validé le 29 décembre 2026. La clé par site et le partage sont codés.**

## 1. Le problème

Les sites qu'on suit disent qui on est : opinions, santé, religion, métier.

## 2. Qui voit quoi en v0.1

| Observateur | Ce qu'il voit | Quand |
|---|---|---|
| le site d'origine | ton adresse IP, et qu'un robot MARWEB le lit | à chaque crawl, partage ou non |
| ton fournisseur d'accès, ton réseau | les sites que tu contactes | idem |
| un pair avec qui tu échanges | ton adresse IP, les sites que tu annonces, sers ou lui demandes | partage activé |
| n'importe quel pair du réseau | ton adresse et les sites que tu partages, car les annonces sont relayées | partage activé |
| quiconque reçoit un `.marweb` que tu as signé | le site, la date, la clé de signature | à tout moment |
| quelqu'un qui accède à ta machine | la liste des sites, les copies, le journal hebdomadaire (dont les sites demandés), les annonces reçues des pairs | à tout moment |

Les **recherches** ne sortent pas de la machine (`TOOL.md`). Le modèle d'IA ou l'application qui les fait suit ses propres règles.

**MARWEB v0.1 n'offre pas l'anonymat.** Ne pas le promettre.

Pairs invités (`PEERING.md`, § 8) : l'identifiant qu'on envoie contient l'adresse réseau, et le pair voit les sites cochés pour lui.

## 3. Les six options

| Option | Verdict |
|---|---|
| 1. N'annoncer qu'un hash | **Écartée.** La liste des sitemaps est publique : n'importe qui calcule les hash des sites connus et compare. Et celui qui se connecte pour télécharger voit ton adresse. |
| 2. Annoncer ses 10 sites en groupe | **Écartée.** C'est pire : la combinaison identifie bien plus que chaque site seul. |
| 3. Relais en oignon (3 sauts) | Vraie protection face aux pairs si les relais ne s'entendent pas. Complexe, coûteux, demande un grand réseau. Plus tard. |
| 4. Demander par hash | **Écartée** comme protection : le serveur sait quel site c'est, comme en 1. |
| 5. Compter sur la popularité | Un site très demandé en dit moins, mais dit quand même l'intérêt. Ce n'est pas un mécanisme. |
| 6. Pas d'anonymat en v0.1, partage désactivé, limite documentée | **Retenue.** |

## 4. Ce qu'on fait dès la v0.1

1. **Partage désactivé par défaut, site par site** (`CRAWLER.md`, § 6.1). On peut partager un site anodin et pas un autre. Un site non partagé n'est jamais annoncé ni demandé aux pairs.
2. **Une clé de signature par site**, et non une par machine. Deux copies de deux sites portent des clés sans rapport : leurs signatures ne permettent pas de les relier. Le format le permet déjà ; l'utilisateur n'a rien à faire.
3. **Une annonce par site**, signée par la clé de ce site. Jamais une liste. Les places libres sont annoncées sous une autre clé.
4. **Aucun journal des demandes reçues** dans notre code. Un logiciel modifié peut tout enregistrer.
5. Avant d'activer le partage, l'interface dit : « Les pairs verront ton adresse IP et sauront que tu as ce site. »

## 5. Ce que les mesures suggérées ne peuvent pas faire

| Mesure | Pourquoi elle ne suffit pas |
|---|---|
| « Les annonces ne sont pas liées au `peerId` » | le voisin voit l'adresse d'où vient l'annonce, et le téléchargement révèle le détenteur |
| « Le `peerId` n'est révélé que pour une preuve de copie » | n'importe qui peut demander une preuve ; la copie porte sa clé ; la désignation (`CRAWLER.md`, § 6.2) a besoin de la clé de chaque abonné |
| « Pas de journal » | cela n'engage que notre logiciel |

## 6. Limite des clés par site

Un pair qui voit la même adresse IP servir deux sites peut les relier. La clé par site protège contre quelqu'un qui **rassemble des fichiers**, pas contre quelqu'un qui **observe le réseau**. Partage seulement ce que tu acceptes de montrer.

## 7. Plus tard

Relais en oignon, ou passage par un réseau existant comme Tor : à étudier et à essayer avant toute promesse.

## 8. Si c'est validé

- `CRAWLER.md`, § 6 : une annonce par site ; `peerId(p)` devient l'identité de `p` pour ce site.
- `PROTOCOL.md` : rien à changer.

## 9. À décider

| Question | Recommandation |
|---|---|
| Option 6 pour la v0.1 ? | oui |
| Une clé par site ? | oui |
| Renoncer aux annonces « hash seul » ? | oui |
