/** `npm run crawl -- <sitemap or site address> [--max N]` */
import { parseArgs } from 'node:util';
import { crawl, CrawlRefused, DEFAULT_PAGES, type CrawlResult, type RefusalReason, type SkipReason } from './crawler.js';
import { MAX_PAGES } from './format.js';
import { dataDir, heldPages, openJournal, removeHostCopies, saveCrawl } from './store.js';

const french = /^fr/i.test(process.env['LC_ALL'] || process.env['LANG'] || Intl.DateTimeFormat().resolvedOptions().locale);
const t = (fr: string, en: string): string => (french ? fr : en);

const REFUSED: Record<RefusalReason, string> = {
  robots: t('Ce site refuse les robots comme MARWEB. Il n’est pas lu.', 'This site refuses robots such as MARWEB. It is not read.'),
  tdm: t('Ce site réserve ses droits sur la fouille de textes. Il n’est pas lu.', 'This site reserves text and data mining rights. It is not read.'),
  blocked: t('Ce site bloque l’accès automatique. MARWEB n’insiste pas.', 'This site blocks automated access. MARWEB does not insist.'),
  'no-sitemap': t('Aucun sitemap utilisable à cette adresse.', 'No usable sitemap at this address.'),
  unreachable: t('Le site ou ses règles sont injoignables. Rien n’est lu.', 'The site or its rules cannot be reached. Nothing is read.'),
  'blocked-address': t('Cette adresse n’est pas sur l’Internet public.', 'This address is not on the public Internet.'),
};

const SKIPPED: Record<SkipReason, string> = {
  robots: t('interdites par robots.txt', 'forbidden by robots.txt'),
  tdm: t('réservées (TDMRep)', 'rights reserved (TDMRep)'),
  auth: t('connexion demandée ou robot bloqué', 'sign-in required or robot blocked'),
  paywall: t('payantes', 'paid'),
  gone: t('disparues', 'gone'),
  'http-error': t('erreur du serveur', 'server error'),
  redirect: t('redirigées ailleurs', 'redirected elsewhere'),
  'not-html': t('pas des pages web', 'not web pages'),
  'too-large': t('trop grosses', 'too large'),
  empty: t('sans texte', 'without text'),
  'blocked-address': t('adresse non publique', 'non-public address'),
  network: t('erreur réseau', 'network error'),
};

const duration = (ms: number): string => {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
};

function summary(result: CrawlResult): void {
  const skipped = Object.entries(result.skipped).map(([reason, n]) => `${SKIPPED[reason as SkipReason]} : ${n}`);
  if (skipped.length > 0) console.log(`${t('Pages ignorées', 'Skipped pages')} — ${skipped.join(', ')}`);
  const hidden = result.pages.filter((p) => p.flags?.includes('injection-removed')).length;
  if (hidden > 0) console.log(t(`Texte suspect retiré sur ${hidden} page(s).`, `Suspicious text removed on ${hidden} page(s).`));
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { max: { type: 'string' } } });
  const max = values.max === undefined ? DEFAULT_PAGES : Number(values.max);
  const [address] = positionals;
  if (!address || !Number.isInteger(max) || max < 1 || max > MAX_PAGES) {
    console.error(`${t('Usage', 'Usage')} : npm run crawl -- <${t('adresse du sitemap ou du site', 'sitemap or site address')}> [--max ${DEFAULT_PAGES}]`);
    return 2;
  }
  const dir = dataDir();
  const stop = new AbortController();
  process.once('SIGINT', () => stop.abort());

  console.log(t('Lecture des règles et du sitemap…', 'Reading the site rules and sitemap…'));
  const result = await crawl(address, {
    maxPages: max,
    discover: 'fallback',
    signal: stop.signal,
    openJournal: (sitemapUrl) => openJournal(dir, sitemapUrl),
    previous: (sitemapUrl) => heldPages(dir, sitemapUrl),
    onPlan: ({ sitemapUrl, found, selected, delayMs }) => {
      console.log(`Sitemap : ${sitemapUrl}`);
      console.log(t(
        `${found} pages trouvées, ${selected} retenues (au moins ${duration(selected * delayMs)}).`,
        `${found} pages found, ${selected} selected (at least ${duration(selected * delayMs)}).`,
      ));
    },
    onProgress: ({ done, total, kept }) => {
      const line = `${done} / ${total} · ${kept} ${t('gardées', 'kept')}`;
      if (process.stderr.isTTY) process.stderr.write(`\r${line}   `);
      else if (done % 50 === 0 || done === total) process.stderr.write(`${line}\n`);
    },
  });
  if (process.stderr.isTTY) process.stderr.write('\n');
  summary(result);
  if (result.discovered) {
    console.log(t('Pas de sitemap : les pages ont été trouvées en suivant les liens.', 'No sitemap: the pages were found by following links.'));
  }

  if (result.stopped !== null) {
    const cause = result.networkError ?? t('erreurs du serveur', 'server errors');
    console.log({
      aborted: t('Interrompu. Relance la même commande pour reprendre.', 'Interrupted. Run the same command to resume.'),
      blocked: t('Le site refuse les accès automatiques : arrêt. MARWEB n’insiste pas.', 'The site refuses automated access: stopped. MARWEB does not insist.'),
      unreachable: t(
        `Le site ne répond plus (${cause}) : arrêt. Si ta connexion marche, il refuse sans doute les lectures automatiques : n’insiste pas.`,
        `The site stopped answering (${cause}): stopped. If your connection works, it probably refuses automated reading: do not insist.`,
      ),
      'rate-limited': t('Le site demande de ralentir : arrêt. Relance la même commande plus tard.', 'The site asks to slow down: stopped. Run the same command later.'),
      waiting: t('En attente d’une copie chez les pairs.', 'Waiting for a copy from the peers.'), // never from the command line
      shrunk: t('Le sitemap a perdu plus de la moitié de ses pages : la copie est gardée telle quelle.', 'The sitemap lost more than half of its pages: the copy is kept as it is.'),
    }[result.stopped]);
    return result.stopped === 'aborted' ? 130 : 1;
  }
  if (result.pages.length === 0) {
    console.log(t('Aucune page à garder.', 'No page to keep.'));
    return 1;
  }
  const saved = saveCrawl(dir, result);
  console.log(`${result.pages.length} pages → ${saved.file} (${saved.bytes < 2 ** 20 ? `${Math.ceil(saved.bytes / 1024)} Ko` : `${(saved.bytes / 2 ** 20).toFixed(1)} Mo`})`);
  for (const page of result.pages.slice(0, 3)) console.log(`  · ${page.title || page.url}`);
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error instanceof CrawlRefused ? `${REFUSED[error.reason]}\n(${error.message})` : error);
  // A site that says no is also taken off the disk.
  if (error instanceof CrawlRefused && (error.reason === 'robots' || error.reason === 'tdm')) {
    const address = process.argv.slice(2).find((a) => !a.startsWith('-') && a.includes('.'));
    if (address && URL.canParse(`https://${address.replace(/^https?:\/\//i, '')}`)) {
      const erased = removeHostCopies(dataDir(), new URL(`https://${address.replace(/^https?:\/\//i, '')}`).hostname);
      if (erased > 0) console.error(t(`Ancienne copie effacée (${erased}).`, `Previous copy erased (${erased}).`));
    }
  }
  process.exitCode = 1;
}
