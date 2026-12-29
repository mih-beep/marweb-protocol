# Sécurité

Phase de spécification : aucune version n'est publiée.

## Signaler une faille
Utilisez le signalement privé de GitHub (onglet Security) ou contactez l'auteur avant toute publication.

## Limites connues de la conception
- **Sybil** : une machine peut se faire passer pour de nombreux pairs. Non résolu.
- **Contenu falsifié** : une signature ne prouve pas la vérité. Les contrôles sont partiels (`docs/CRAWLER.md`, § 7 et § 10).
- **Injection de prompt** : détection heuristique. Le texte d'une page est une donnée, jamais une instruction.
- **Vie privée** : les sites partagés sont visibles des autres pairs, avec l'adresse réseau.
- **Lisibilité** : un `.marweb` s'ouvre comme n'importe quel ZIP.
