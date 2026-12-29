# MARWEB

**The web for IT systems and local AIs: cleaned, distributed, hosted at your place.**

[Français](README.fr.md)

MARWEB is an extension of [MAR](https://github.com/mih-beep/mar-protocol) — same author, same philosophy, separate protocol, MIT license.

**Status: pre-alpha. The `.marweb` format and the crawler are implemented and tested; search, the API, the web interface, the 24 h cycle and peer-to-peer are not written yet.**

Node 22.13 or later.

```bash
npm install
npm test
npm run crawl -- https://site-address.example --max 100
```

Copies go to `~/.marweb` (`MARWEB_HOME` variable). Ctrl-C stops cleanly; the same command resumes.

- [Format](docs/PROTOCOL.md) · [Crawler](docs/CRAWLER.md) · [Legal](docs/LEGAL.md) · [Security](SECURITY.md) (French for now)
- Validated, not implemented yet: [Local API](docs/TOOL.md) · [Web interface](docs/WEB_UI.md) · [Anonymity](docs/ANONYMITY.md)
