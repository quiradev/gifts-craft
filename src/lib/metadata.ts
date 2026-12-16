/**
 * Product metadata and store search.
 *
 * There is no server, so a pasted URL is enriched through Microlink's public API inside a
 * hard timeout. Failure is a normal path, not an exception: the manual form is always
 * usable and the wish saves with whatever the user typed.
 */

export type WishMetadata = {
  title: string;
  imageUrl: string | null;
  storeName: string | null;
  priceCents: number | null;
  url: string;
};

export type MetadataResult =
  | { ok: true; data: WishMetadata }
  | { ok: false; reason: 'timeout' | 'rate_limited' | 'blocked' | 'unparsable' | 'network' | 'invalid_url' };

const TRACKING_PARAMS = [
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
  'tag', 'ref', 'ref_', 'linkCode', 'th', 'psc', 'gclid', 'fbclid', 'spm',
];

export function normalizeUrl(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    for (const param of TRACKING_PARAMS) url.searchParams.delete(param);
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

export function storeNameFromUrl(url: string): string | null {
  try {
    const host = new URL(url).host.replace(/^www\./, '');
    const known: Record<string, string> = {
      'amazon.es': 'Amazon.es',
      'amazon.com': 'Amazon',
      'aliexpress.com': 'AliExpress',
      'es.aliexpress.com': 'AliExpress',
      'elcorteingles.es': 'El Corte Inglés',
      'pccomponentes.com': 'PcComponentes',
      'mediamarkt.es': 'MediaMarkt',
      'zara.com': 'Zara',
      'decathlon.es': 'Decathlon',
      'ikea.com': 'IKEA',
    };
    return known[host] ?? host;
  } catch {
    return null;
  }
}

/**
 * The domain of a link — what a pill shows instead of the URL.
 *
 * A pasted link is often 300 characters of tracking and breadcrumbs, and printing it is how a card
 * loses its layout: the string has no spaces, so it cannot wrap, and every host either overflows or
 * cuts mid-token. The domain is the part a person recognises ("esta es de Amazon"), it is short
 * enough for a phone, and the full URL is still one tap away (`LinkPill` opens it).
 *
 * Returns `null` for anything that is not a link, and drops `www.` because nobody reads it.
 */
export function domainOf(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.host.replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

/** Retailers offered as one-click search cards. Adding one is a data change, not a UI change. */
export const STORE_SEARCH: { id: string; name: string; url: (query: string) => string }[] = [
  { id: 'amazon', name: 'Amazon.es', url: (q) => `https://www.amazon.es/s?k=${q}` },
  { id: 'aliexpress', name: 'AliExpress', url: (q) => `https://es.aliexpress.com/w/wholesale-${q}.html` },
  { id: 'elcorteingles', name: 'El Corte Inglés', url: (q) => `https://www.elcorteingles.es/search/?s=${q}` },
  { id: 'pccomponentes', name: 'PcComponentes', url: (q) => `https://www.pccomponentes.com/search/?query=${q}` },
  { id: 'mediamarkt', name: 'MediaMarkt', url: (q) => `https://www.mediamarkt.es/es/search.html?query=${q}` },
  { id: 'google', name: 'Google Shopping', url: (q) => `https://www.google.com/search?tbm=shop&q=${q}` },
];

export function storeSearchLinks(term: string): { id: string; name: string; href: string }[] {
  const query = encodeURIComponent(term.trim());
  if (query.length < 3) return [];
  return STORE_SEARCH.map((store) => ({ id: store.id, name: store.name, href: store.url(query) }));
}

function mapMicrolink(payload: {
  title?: string;
  image?: { url?: string };
  publisher?: string;
  logo?: { url?: string };
  description?: string;
}): Pick<WishMetadata, 'title' | 'imageUrl' | 'storeName'> {
  return {
    title: (payload.title ?? '').trim().slice(0, 200),
    imageUrl: payload.image?.url ?? null,
    storeName: payload.publisher ?? null,
  };
}

export async function fetchMetadata(rawUrl: string, options: { timeoutMs?: number } = {}): Promise<MetadataResult> {
  const { timeoutMs = 8000 } = options;
  const url = normalizeUrl(rawUrl);
  if (!url) return { ok: false, reason: 'invalid_url' };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(
      `https://api.microlink.io/?url=${encodeURIComponent(url)}&meta=true`,
      { signal: controller.signal },
    );
    if (!response.ok) {
      return { ok: false, reason: response.status === 429 ? 'rate_limited' : 'blocked' };
    }
    const body = (await response.json()) as { status?: string; data?: Parameters<typeof mapMicrolink>[0] };
    if (body.status !== 'success' || !body.data) return { ok: false, reason: 'unparsable' };

    const mapped = mapMicrolink(body.data);
    return {
      ok: true,
      data: {
        ...mapped,
        storeName: mapped.storeName ?? storeNameFromUrl(url),
        priceCents: null,
        url,
      },
    };
  } catch (error) {
    const aborted = error instanceof Error && error.name === 'AbortError';
    return { ok: false, reason: aborted ? 'timeout' : 'network' };
  } finally {
    clearTimeout(timer);
  }
}
