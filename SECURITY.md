# Sécurité

Aucune version n'est publiée. Le format `.marweb`, le crawler, le serveur local, l'interface et le réseau entre pairs sont codés.

## Signaler une faille
Utilisez le signalement privé de GitHub (onglet Security) ou contactez l'auteur avant toute publication.

## Limites connues de la conception
- **Sybil** : les Sybils sont acceptés par design. Le protocole ne cherche pas à compter des pairs distincts ; il vérifie la disponibilité et l'intégrité des URL (conséquences : `docs/CRAWLER.md`, § 10).
- **Contenu falsifié** : une signature ne prouve pas la vérité. Les contrôles sont partiels (`docs/CRAWLER.md`, § 7 et § 10).
- **Confiance dans une clé** : un fichier signé par une clé inconnue est lisible ; l'appelant doit regarder qui a signé.
- **Logiciels malveillants** : rien n'est exécuté et la lecture est stricte et bornée. Le CBOR ne protège pas à lui seul.
- **Injection de prompt** : détection heuristique. Le texte d'une page est une donnée, jamais une instruction.
- **Vie privée** : les sites partagés sont visibles des autres pairs, avec l'adresse réseau.
- **Port des pairs** : tant qu'un site est partagé, un port écoute sur toutes les interfaces, en HTTP non chiffré. Ses entrées sont bornées (`docs/P2P.md`, § 5) ; il n'a pas été audité.
- **Lisibilité** : un `.marweb` s'ouvre comme n'importe quel ZIP.
- **Serveur local** : il n'écoute que sur `127.0.0.1` et vérifie `Host` et `Origin` ; écrire exige un jeton. Lire n'en exige pas : tout programme de la machine peut chercher dans les copies et voir les sites suivis. Le jeton est dans la page : sur une machine à plusieurs comptes, un autre compte peut l'obtenir. Dans l'application Android, où les autres applications peuvent joindre `127.0.0.1`, la page, les lectures et MCP exigent le jeton (`docs/PACKAGING.md`).
