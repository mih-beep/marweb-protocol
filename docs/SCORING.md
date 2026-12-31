# MARWEB : quels sites d'abord

> **Statut : cahier des charges du 30 décembre 2026. La première étape est codée (§ 4) ; aucun poids unique n'est encore calculé.**

## 1. La valeur

« Valeur » n'est ni un prix ni la vérité : c'est la **pertinence** et la **source**. Un site officiel, académique ou Wikipédia pèse plus qu'un blog écrit pour les moteurs, parce qu'on sait d'où il vient. Une signature Ed25519 prouve l'intégrité, pas la vérité.

Le **poids** d'un site fixe sa priorité. Il est calculé sur chaque machine, à partir de ce qu'elle a observé : mêmes observations, même poids. Ni vote ni consensus.

L'utilisateur choisit ses 10 sites. Le poids ordonne leur lecture et, avec le P2P, les adoptions.

## 2. Critères visés

| Groupe | Critères |
|---|---|
| Base | rareté (`1 / (copies effectives + 1)`), langue, pays, sujet, fraîcheur, qualité de la source, diversité éditoriale, facilité de crawl, demande, rareté culturelle (5 à 10 % du budget) |
| Disponibilité | disponibilité effective, disparité Nord/Sud, changement (`churn`), budget d'octets par cycle et passage au pair suivant, régularité, type de connexion, heure, dernière fois vu, réputation, cycles réussis, charge |

Formule visée : le produit des poids de chaque critère. La rareté et la disponibilité mesurent la même chose : **on ne la compte qu'une fois**.

## 3. La pyramide du stockage

| Étage | Sites | Action |
|---|---|---|
| Sommet | officiels, rares, langues sous-représentées, sujets nouveaux | tout de suite, jusqu'au plafond |
| 2 | Wikipédia, médias, académique, documentation | normale, 3 désignés |
| 3 | blogs pour les moteurs, sujets saturés | s'il reste de la place |
| Bas | spam, fermes de contenu, sites morts | ignorés par défaut |

Quand le budget est atteint, on garde le sommet et l'étage 2.

## 4. Ce qui est codé

| Élément | État |
|---|---|
| Désignation, contrôle des copies, 3 copies | codé, avec transport (`P2P.md`) |
| Pages les plus récentes d'abord, reprise, `robots.txt`, TDMRep | codé |
| Rythme hebdomadaire selon le changement, sites écartés, demande locale (`CRAWLER.md`, § 9) | codé |
| Disponibilité sur 7 jours, sites les moins disponibles d'abord | relevés codés pour les sites partagés ; l'ordre d'adoption attend l'adoption |
| Passage de relais quand les désignés ne servent rien | codé, par délai ; le budget d'octets reste à faire |
| Langue, pays, sujet, qualité, diversité, facilité, rareté culturelle, budget d'octets | v0.2 |
| Régularité, type de connexion, heure, réputation, cycles réussis, charge, poids unique | v0.3 |

## 5. Choix faits en codant

- **La disponibilité se mesure dans le temps, par URL.** Additionner la disponibilité des pairs reviendrait à les compter, et mille faux pairs rendraient un site « abondant ». On mesure la part des relevés des 7 derniers jours où chaque URL a été servie par une copie contrôlée.
- **La disparité Nord/Sud n'est pas mesurée.** Elle se corrige d'elle-même : un site tenu par des pairs rarement connectés est moins disponible, donc prioritaire. Ni pays ni quota.
- **La demande est celle de cette machine.** Rien n'étant transmis, il n'y a pas de signal collectif. Un site demandé et pas suivi est proposé, jamais lu d'office.
- **Jamais plus d'une lecture par jour.** Règles et sitemap sont vérifiés chaque jour même quand les pages le sont moins : un refus, un ajout ou un retrait s'applique toujours en 24 h.
- **Le ralentissement économise surtout les sites sans `lastmod`** : ailleurs, les pages inchangées n'étaient déjà pas redemandées.

## 6. Avant d'ajouter un critère

Mesurer sur 2 à 3 semaines réelles, critère par critère. Les signaux de qualité (`.gov`, ancienneté du domaine, auteur signé) favorisent les institutions établies, ce qui peut aller contre la diversité et l'équilibre Nord/Sud : à mesurer avant de les activer.
