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
| Search and local API | designed ([TOOL.md](docs/TOOL.md)) |
| Web interface | designed ([WEB_UI.md](docs/WEB_UI.md)) |
| Daily refresh, MCP, peer-to-peer | specified, not implemented |

## The gesture

You paste a sitemap URL. That is all.

Today it is one command (Node 22.13 or later):

```bash
npm install
npm run crawl -- https://site-address.example/sitemap.xml --max 100
```

A site address works too. Without `--max`, up to 5,000 pages, newest first. The copy goes to `~/.marweb` (`MARWEB_HOME` variable). Ctrl-C stops cleanly; the same command resumes. The single field in a browser comes with the web interface.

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

When search exists, it will look only at your copies. If the answer is not there, it will say so: no silent fallback, no online call.

## The planned network

- Each peer keeps **10 sites** at most.
- Disk, for 10 sites: about 10 MB at 300 pages per site, about 175 MB at 5,000 (17 MB per site, measured on test pages of 6,000 characters).
- Coverage ceiling: 100,000 peers × 10 sites = 1,000,000 slots, so about 333,000 distinct sites with 3 copies of each.
- Sites with few copies come first.
- A daily refresh that only rewrites what changed.
- Sharing and adoption are **off by default**. Peers see your IP address when you share: [ANONYMITY.md](docs/ANONYMITY.md).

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

## More

[Format](docs/PROTOCOL.md) · [Crawler](docs/CRAWLER.md) · [Legal](docs/LEGAL.md) · [Security](SECURITY.md) (mostly French for now). This is not legal advice.

## License

MIT
