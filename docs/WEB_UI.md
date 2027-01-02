# MARWEB : l'interface web locale

> **Statut : validé le 29 décembre 2026, complété le 2 janvier 2027. Codé** (`app/`, `src/app.ts`), essayé dans un navigateur sur de faux sites.

## 1. La règle

**L'utilisateur colle une URL de sitemap. Le reste est automatique.** Tous les réglages ont une valeur par défaut, aucun n'est obligatoire, aucun compte, aucune clé à gérer.

## 2. Le parcours

1. `npm run app` : le serveur démarre et le navigateur s'ouvre.
2. Un seul champ : « Colle l'adresse d'un sitemap (ou d'un site) ».
3. Entrée. Pas de formulaire, pas de confirmation. La ligne du site avance : *sitemap trouvé → règles vérifiées → lecture des pages (412 / 5 000) → prêt*, avec un bouton **Arrêter**.
4. **On peut chercher dès les premières pages.** Les pages sont lues du plus récent au plus ancien, dans l'ordre de la sélection (`CRAWLER.md`, § 3). Un crawl complet de 5 000 pages prend environ 1 h 25.
5. Ensuite, mise à jour sans rien faire : chaque site est vérifié chaque jour, ses pages revues moins souvent quand rien ne change (`CRAWLER.md`, § 9).

Pendant le crawl, les pages vont dans un dossier de travail et dans l'index de recherche. Le `.marweb` signé est écrit à la fin de la passe. Un crawl interrompu reprend où il en était.

### Coller un site au lieu d'un sitemap

On cherche `/sitemap.xml` et les lignes `Sitemap:` de `robots.txt`. Le choix doit être **le même chez tout le monde**, car `siteId` vient de l'URL du sitemap : deux choix différents feraient deux sites qui ne se partagent rien. Règle proposée : `/sitemap.xml` en HTTPS s'il existe, sinon la première ligne `Sitemap:` dans l'ordre alphabétique.

## 3. Quand ça échoue : une phrase claire

| Cas | Message |
|---|---|
| robots.txt interdit | « Ce site refuse les robots comme MARWEB. Il n'est pas lu. » |
| réservation TDMRep | « Ce site réserve ses droits sur la fouille de textes. Il n'est pas lu. » |
| 401, 403, connexion | « Ce site bloque l'accès automatique ou demande une connexion. » |
| pages payantes | « 1 188 pages réservées aux abonnés ont été ignorées. » |
| pas de sitemap | les liens sont suivis, et la fiche le dit |
| places pleines | « Tu suis déjà 10 sites. Lequel remplacer ? » (le nombre suit l'extension) |

Aucun bouton pour passer outre.

**Attendre des refus sur les grands journaux.** Le Monde indique bloquer par défaut tout trafic non humain ([Digiday](https://digiday.com/media/le-monde-blocked-the-bots-now-its-working-out-what-to-do-about-paying-readers-showing-up-as-agents/)) : l'exemple `lemonde.fr` de nos documents serait probablement refusé. À confirmer au premier crawl réel. Pour les démonstrations, choisir un site ouvert aux robots.

## 4. Cinq vues

| Vue | Contenu |
|---|---|
| **Accueil** | champ d'ajout (une ou plusieurs adresses, avec la liste à valider), champ de recherche, sites demandés mais pas suivis, liste des sites (à jour, vieux de X, en cours, refusé ; pages ; taille ; dernière mise à jour ; changements) |
| **Fiche d'un site** | rythme de lecture et réglage, téléchargements (copie entière, pages choisies, JSON, Markdown), changements du dernier cycle, pages ignorées et pourquoi, actualiser, partager, ne plus suivre ; part des pages vérifiées chez les pairs |
| **Pairs** | mon identifiant, ajout d'un pair, demandes, sites cochés par pair, révocation (`PEERING.md`) |
| **Blocages** | sites voulus et bloqués, motif, dernière vérification, export à la main |
| **Réglages** | plafond de pages (300, 5 000, jusqu'à 50 000), place et sites en plus, mode généreux, adoption et liste approuvée, applications autorisées, langue, pairs à contacter, adresse vue par les autres, « brancher mon IA ». Les ports se règlent au lancement (`--port`, `--peer-port`) |

Partager demande une confirmation qui dit ce que les pairs verront. La case « partager » à l'ajout n'apparaît qu'une fois un pair saisi.

Un texte toujours visible, sous la recherche et sur la fiche d'un site, dit ce que fait le partage désactivé et activé, ce que les pairs voient, ce qu'il coûte et ce qui ne leur est jamais envoyé. La fiche donne le chemin du fichier du site, les réglages celui du dossier, avec « Copier le chemin ».

**Brancher mon IA** (facultatif, une fois) affiche l'adresse MCP et la configuration à copier. C'est la seule étape en plus du collage ; chercher dans l'interface n'en demande aucune.

## 5. Technique

- Serveur HTTP de Node ; une page HTML, du JavaScript sans framework, une feuille de style. Aucun CDN, aucune requête externe (`Content-Security-Policy: default-src 'self'`).
- Français et anglais, selon la langue du navigateur ; on en change dans les réglages.
- **Les titres et passages viennent du web : ils sont affichés comme du texte (`textContent`), jamais comme du HTML.** Sinon une page crawlée pourrait exécuter du code dans l'interface qui détient le jeton.
- Sécurité : `TOOL.md`, § 8.
- Progression : la page relit `/marweb/v1/sites` toutes les 2 secondes.

Écritures :

```
POST   /marweb/v1/sites                  {"url": "…", "share": false}
POST   /marweb/v1/sites/<site>/refresh
POST   /marweb/v1/sites/<site>/share
POST   /marweb/v1/sites/<site>/unshare
DELETE /marweb/v1/sites/<site>
PATCH  /marweb/v1/settings
PATCH  /marweb/v1/sites/<site>           {"every": 2}
POST   /marweb/v1/sites/<site>/export    {"format": "marweb", "urls": ["…"]}
POST   /marweb/v1/blocked/export
PATCH  /marweb/v1/blocked/<hôte>         {"declaredFree": true}
DELETE /marweb/v1/blocked/<hôte>
POST   /marweb/v1/trusted                {"identifier": "marweb-peer:v1:…", "label": "…"}
POST   /marweb/v1/trusted/<pair>/accept | refuse | revoke | follow
PATCH  /marweb/v1/trusted/<pair>         {"sites": ["…"]}
DELETE /marweb/v1/trusted/<pair>
POST   /marweb/v1/trusted/sync
```

Un export répond par une adresse de téléchargement à usage unique, valable quelques minutes, qui n'exige pas le jeton.

## 6. Ce qui est stocké

Le navigateur ne garde rien. Le programme écrit dans un dossier de données (`~/.marweb`) : `sites/<hôte>.<8 caractères du siteId>.marweb`, `index.db` (dérivé), `state.json` (sites suivis, réglages), `observations/`, `weights.json`, `refused.json` et `blocked.json` (`CRAWLER.md`, § 9), `announcements.json` (annonces reçues), `peers.json` (pairs invités), `cache/` (exports préparés, effacés après usage et au démarrage), `keys/` (une clé par site, voir `ANONYMITY.md`, et l'identité des invitations), `token`, `staging/`.

## 7. Limites

- Disque : 10 sites pleins prennent environ 600 Mo, index de recherche compris.
- L'application Android ne propose pas encore les téléchargements.
- Le jeton est placé dans la page. Sur une machine à plusieurs comptes, un autre compte peut charger la page et l'obtenir ; les lectures, elles, sont ouvertes à tout programme local. MARWEB est prévu pour une machine à un seul utilisateur.
- Le cycle quotidien ne tourne que si le programme tourne. Au lancement, les sites dont le délai est dépassé sont mis à jour. Un démarrage avec l'ordinateur viendra plus tard, désactivé par défaut.
- **L'installation demande aujourd'hui Node, `git clone` et `npm install` : c'est un parcours de développeur.** Les applications (`PACKAGING.md`) visent le double-clic ; elles n'ont pas encore été construites.

## 8. Ordre de code proposé

1. crawler (avec `published`)
2. recherche et API locale
3. interface web
4. cycle 24 h
5. MCP
6. P2P et désignation des crawleurs

Les blocs 1 à 6 sont codés (`P2P.md`).

## 9. Décisions

| Question | Décision |
|---|---|
| Lancer le crawl à la touche Entrée, sans confirmation ? | oui |
| Trois vues au lieu de six écrans ? | oui |
| Nouvel ordre des blocs ? | oui |
