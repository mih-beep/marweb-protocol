# MARWEB : les applications et le site

> **Statut : écrit le 31 décembre 2026. Aucun paquet n'a encore été construit.** La logique commune est testée avec Node ; les fenêtres d'ordinateur et d'Android n'ont été essayées qu'avec des imitations d'Electron et du greffon Android. Le premier lancement du workflow « Apps » est le premier vrai essai.

## 1. Trois objets séparés

| Objet | Où | Pour qui |
|---|---|---|
| Le protocole et son moteur | `src/`, `app/`, `docs/` | développeurs : `npm run crawl`, `npm run app` |
| Les applications | `app-desktop/`, `app-android/` | tout le monde : on installe, on ouvre |
| Le site vitrine | `site/` | expliquer et renvoyer vers les téléchargements |

Les applications ne réécrivent rien : elles embarquent le moteur compilé (`dist/`) et la même interface (`app/`), et le démarrent par la même fonction que `npm run app` (`src/host.ts`). Le moteur n'a aucune dépendance hors de Node ; `scripts/bundle-engine.mjs` le copie dans chaque application.

Le site ne parle jamais à une application. Il n'a ni serveur, ni compte, ni mesure d'audience, et ne charge rien d'ailleurs.

## 2. Ordinateur (`app-desktop/`)

- **Electron 45** (qui embarque Node 24). Tauri n'embarque pas Node : il aurait fallu joindre un Node à part.
- Le moteur tourne dans un processus séparé de la fenêtre. La fenêtre ne charge que `127.0.0.1` ; les liens vers le web s'ouvrent dans le navigateur habituel.
- Port `6279`, comme `npm run app` ; s'il est pris, un port libre. L'écran « Brancher mon IA » donne toujours la bonne adresse.
- Données dans le dossier de l'application, **distinct** de `~/.marweb` :
  - Linux : `~/.config/MARWEB/data`
  - Windows : `%APPDATA%\MARWEB\data`
  - macOS : `~/Library/Application Support/MARWEB/data`
- Fermer la fenêtre arrête la lecture ; elle reprend au lancement suivant.

## 3. Android (`app-android/`)

- **Capacitor 9** et le greffon **`@capawesome/capacitor-nodejs`**, qui embarque Node 24.5. C'est le choix de MAR ; le code est écrit pour MARWEB, rien n'est copié de MAR.
- Une page de démarrage lance le moteur, puis affiche l'interface servie sur `127.0.0.1`.
- **Mode privé.** Sur un téléphone, toute application peut joindre `127.0.0.1`. La page, l'API et MCP exigent donc le jeton. Seule l'application le reçoit au démarrage. Pour brancher une autre application d'IA, on copie la configuration de « Brancher mon IA », qui contient le jeton : ne la donner qu'à une application de confiance.
- Les copies et les clés sont dans le dossier privé de l'application, exclu de la sauvegarde en nuage d'Android. Désinstaller les efface.
- Android 8 au minimum.

## 4. Construire

Sur GitHub : onglet **Actions**, workflow **Apps**, « Run workflow ». Les fichiers sont joints à l'exécution. Pousser une étiquette `app-v0.1.0` crée en plus une pré-version dans **Releases**.

Sur sa machine (ordinateur seulement, avec accès à npm) :

```sh
npm install && npm run build
cd app-desktop && npm install && npm start        # essayer
npm run dist                                      # fabriquer un paquet dans release/
```

## 5. Des paquets non signés, pour essayer

| Système | Fichier | Ce qu'il faut savoir |
|---|---|---|
| Linux, ChromeOS | `.deb` ou `.AppImage` (x64 et arm64) | sur ChromeOS, installer le `.deb` dans l'environnement Linux ; `chmod +x` pour l'AppImage |
| Windows | `.exe` | SmartScreen avertit : « Informations complémentaires », puis « Exécuter quand même » |
| macOS | `.dmg` | Gatekeeper refuse au premier lancement ; l'autoriser dans Réglages, « Confidentialité et sécurité » |
| Android | `.apk` de débogage | autoriser l'installation de sources inconnues. **Chaque build a une clé différente** : il faut désinstaller avant d'installer le suivant, ce qui efface les copies |

Une vraie publication demandera des clés de signature (et un compte Apple pour macOS et iOS).

## 6. Limites connues

- **Android en arrière-plan** : la lecture avance quand l'application est ouverte. Android peut la suspendre ou la fermer ; elle reprend au lancement suivant. Pas encore de service d'avant-plan.
- **Partage sur téléphone** : un réseau mobile ne laisse en général pas les autres se connecter à toi. Le partage y sera surtout utile en Wi-Fi.
- Pas d'icône propre, pas de mise à jour automatique.
- L'application est nettement plus lourde que le moteur : elle embarque Electron, ou un Node par architecture.

## 7. iOS, plus tard

Le format est décrit dans `PROTOCOL.md` et le réseau dans `P2P.md` : n'importe qui peut écrire un client compatible. Le greffon Node utilisé sur Android annonce aussi iOS ; ce serait peut-être un empaquetage plutôt qu'un portage, mais rien n'est essayé. Dans les deux cas il faut un Mac, un compte développeur Apple et la revue de l'App Store.
