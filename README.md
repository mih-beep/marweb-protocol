# MARWEB

**The web for IT systems and local AIs: cleaned, distributed, hosted at your place.**

[Français](README.fr.md)

MARWEB is an extension of [MAR](https://github.com/mih-beep/mar-protocol): same author, same philosophy (what we thought had to be in the cloud does not), separate protocol. MAR keeps the past of a conversation; MARWEB is meant to bring the present of the world.

A local model reasons well but knows nothing of what happened after its training. MARWEB puts websites on your disk for it to read.

```
sitemap URL → crawl → clean → signed .marweb file → local search → your AI → peers
```

## Status

**Pre-alpha.**

| Part | State |
|---|---|
| `.marweb` format (read, write, verify) | implemented, tested |
| Crawler (sitemap → signed copy) | implemented, tested against a fake site only |
| Local search, REST API, MCP ([TOOL.md](docs/TOOL.md)) | implemented; MCP tried with the official Python SDK, not yet with an AI application |
| Web interface ([WEB_UI.md](docs/WEB_UI.md)) | implemented, tried against a fake site |
| Automatic refresh | implemented; runs while the program runs |
| Weekly adaptation: reading pace, sites set aside, sites asked for ([SCORING.md](docs/SCORING.md)) | implemented, tested over simulated weeks |
| Sharing between peers: designation, copy checks, availability ([P2P.md](docs/P2P.md)) | implemented; tried with several peers on one machine, not yet between two machines |
| Adoption on free places, off by default | implemented; tried on one machine |
| Invited peers, encrypted ([PEERING.md](docs/PEERING.md), in French) | implemented; tried on one machine, not audited |
| Sites without sitemap, quota extension, pace per site, downloads, register of blocked sites | implemented |

## The gesture

You paste a sitemap URL. That is all.

Node 22.13 or later:

```bash
npm install
npm run app
```

The browser opens on a single field. Paste the address and press Enter: the site is read, it can be searched from the first pages on, and while the program runs the copy is kept up to date: the site is checked every day, and its pages are gone through less often when nothing changes. Up to 5,000 pages per site, newest first. Copies go to `~/.marweb` (`MARWEB_HOME` variable).

**Connect an AI**: add the MCP server `http://127.0.0.1:6279/mcp` to the application that runs your model. It gets three read-only tools: `marweb_search`, `marweb_read`, `marweb_sites`. Scripts can use the REST API ([TOOL.md](docs/TOOL.md)).

Without the interface: `npm run crawl -- https://site-address.example/sitemap.xml --max 100`.

## What MARWEB refuses

| Refusal | What it looks for | Effect |
|---|---|---|
| Authentication | 401, 403, login page | not stored |
| Paid content | 402, `isAccessibleForFree: false`, known paywall markers | not stored |
| `robots.txt` | read before any page | forbidden URLs are never requested |
| Text and data mining reservation (TDMRep) | any reservation signal | not stored |
| Prompt injection | known patterns | it tries to detect and remove them |
| Active content | scripts | never executed; only text is kept |

There is no option to override a refusal. MARWEB guarantees nothing beyond this. What a user does with the protocol is outside the protocol.

So MARWEB only reads the open web: sites that accept robots and publish a sitemap. Many large publishers refuse automated access. No list of working sites is claimed before real crawls have been done.

Search looks only at your copies. If the answer is not there, it says so: no silent fallback, no online call.

## The network

- Each peer keeps **10 sites** and 600 MB to start with. The extension (more MB, words or sites) is personal storage; the network only gets it in generous mode.
- Disk, for 10 sites, search index included: about 40 MB at 300 pages per site, about 600 MB at 5,000 (per site: a 17 MB copy and a 40 MB index, measured on test pages of 6,000 characters).
- Coverage ceiling: 100,000 peers × 10 sites = 1,000,000 slots, so about 333,000 distinct sites with 3 copies of each.
- The least available sites come first.
- A daily check that only rewrites what changed.
- Sharing, invitations and adoption are **off by default**. Peers see your IP address when you share: [ANONYMITY.md](docs/ANONYMITY.md).

**Reciprocity.** To access the URLs of other peers, you must enable sharing. Without sharing, you crawl your own 10 URLs and read them — alone. With sharing, you get the network's web, and you contribute yours. Reciprocity is the contract.

Without generous mode, each peer still serves 10 sites at most.

**Try sharing on one machine**, with two terminals:

```bash
npm run app
MARWEB_HOME=~/.marweb-b npm run app -- --port 6280 --peer-port 6282
```

In the settings of each, type the address of the other (`127.0.0.1:6282` in the first, `127.0.0.1:6281` in the second), add the same site on both and click "Share".

## The file

A `.marweb` is a binary container made for machines: deterministic CBOR inside a strict ZIP subset, magic bytes `MARWEB\x00\x01`. It is neither encrypted nor obfuscated; the format is [documented](docs/PROTOCOL.md). Its Ed25519 signature shows which key produced it and that it has not changed since. It does not show that the content is true.

## The stack

```
Layer 4   The local AI    Ollama, llama.cpp, vLLM
Layer 3   Knowledge       MARWEB: websites on disk
Layer 2   Memory          MAR: the past, sealed
Layer 1   The engine      the model, which reasons
```

No subscription and no per-request bill. Neither the protocol nor its author earns money from it.

## Applications and website

`app-desktop/` (Electron) and `app-android/` (Capacitor with an embedded Node.js) wrap the same engine and interface. They have **not been built or tried on a device yet**: see [Packaging](docs/PACKAGING.md). `site/` is the public website, static, with no server.

## More

[Format](docs/PROTOCOL.md) · [Crawler](docs/CRAWLER.md) · [Local API](docs/TOOL.md) · [Interface](docs/WEB_UI.md) · [Packaging](docs/PACKAGING.md) · [Anonymity](docs/ANONYMITY.md) · [Legal](docs/LEGAL.md) · [Security](SECURITY.md) (mostly French for now). This is not legal advice.

## License

MIT

