# MARWEB : cadre légal

Ce document décrit. Il ne constitue pas un avis juridique.

## Position

> MARWEB refuse de crawler derrière une authentification, derrière les paywalls qu'il sait détecter, et contre robots.txt ou TDMRep. Il cherche à détecter et retirer les tentatives d'injection de prompt. Il ne garantit rien. Ce que l'utilisateur fait avec le protocole est hors protocole.

Ces refus sont spécifiés dans `CRAWLER.md` et codés dans le crawler. Ils n'ont été essayés que sur très peu de vrais sites.

## Limites des refus
- Un paywall qui envoie le texte complet et le masque par une feuille de style peut ne pas être détecté.
- La détection d'injection est une heuristique.
- Des conditions d'utilisation écrites en texte, hors `robots.txt` et TDMRep, ne sont pas lues.
- Une page reçue d'un pair n'est pas toujours contrôlée à la source (`P2P.md`, § 6).
- Un logiciel modifié peut ignorer les refus.
- Les pages peuvent contenir des données personnelles, que le logiciel ne sait pas détecter de façon fiable.

## Faits à connaître
- Le partage P2P redistribue des copies. Pour des contenus protégés, le faire sans autorisation peut constituer une contrefaçon.
- L'exception européenne de fouille de textes et de données (directive 2019/790, article 4) vise la reproduction et l'extraction, et l'ayant droit peut s'y opposer. Elle n'autorise pas, à elle seule, le partage.
- En France, l'article L335-2-1 du Code de la propriété intellectuelle punit l'édition d'un logiciel manifestement destiné à la mise à disposition non autorisée d'œuvres protégées. Une phrase dans une documentation ne remplace pas les refus ni les réglages par défaut. Avant toute diffusion large, faire relire ce point par un juriste.

## Réglages par défaut
- Partage désactivé, site par site.
- Adoption désactivée, et limitée à une liste approuvée.
- Échange par invitation désactivé.
- Un blocage est noté, jamais contourné. La liste reste sur la machine ; son export est un geste de l'utilisateur.
- Retrait : un site interdit l'agent `MARWEB` dans son robots.txt.
