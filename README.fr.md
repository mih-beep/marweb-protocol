# MARWEB

**Le web pour les systèmes informatiques et les IA locales : nettoyé, distribué, hébergé chez vous.**

[English](README.md)

MARWEB est une extension de [MAR](https://github.com/mih-beep/mar-protocol) : même auteur, même philosophie, protocole séparé, licence MIT.

**Statut : pré-alpha. Le format `.marweb` et le crawler sont codés et testés ; la recherche, l'API, l'interface web, le cycle 24 h et le pair à pair ne sont pas écrits.**

Node 22.13 ou plus.

```bash
npm install
npm test
npm run crawl -- https://adresse-du-site.example --max 100
```

Les copies vont dans `~/.marweb` (variable `MARWEB_HOME`). Ctrl-C arrête proprement ; la même commande reprend.

- [Format](docs/PROTOCOL.md) · [Crawler](docs/CRAWLER.md) · [Cadre légal](docs/LEGAL.md) · [Sécurité](SECURITY.md)
- Validés, pas encore codés : [API locale](docs/TOOL.md) · [Interface web](docs/WEB_UI.md) · [Anonymat](docs/ANONYMITY.md)
