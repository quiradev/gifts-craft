import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  amazonAsin,
  amazonImageUrl,
  domainOf,
  fetchMetadata,
  isAmazonUrl,
  storeNameFromUrl,
  titleFromUrl,
} from './metadata';

describe('the domain of a link', () => {
  it('reads the host without the www', () => {
    expect(domainOf('https://www.amazon.es/dp/B0ABCDEFGH?ref_=x')).toBe('amazon.es');
    expect(domainOf('http://es.aliexpress.com/item/100.html')).toBe('es.aliexpress.com');
  });

  it('survives a URL that would not fit anywhere', () => {
    const long = `https://www.pccomponentes.com/${'producto-muy-largo/'.repeat(30)}?utm_source=chat`;
    expect(domainOf(long)).toBe('pccomponentes.com');
  });

  it('keeps the port and drops everything else', () => {
    expect(domainOf('https://tienda.local:8443/cosa?a=1#frag')).toBe('tienda.local:8443');
  });

  it('answers null for what is not a link', () => {
    expect(domainOf(null)).toBeNull();
    expect(domainOf('')).toBeNull();
    expect(domainOf('Amazon.es')).toBeNull();
    expect(domainOf('javascript:alert(1)')).toBeNull();
    expect(domainOf('   ')).toBeNull();
  });
});

describe('Amazon links, which the reader refuses', () => {
  it('recognises the regional hosts, .eu included', () => {
    expect(isAmazonUrl('https://www.amazon.es/dp/B08N5WRWNW')).toBe(true);
    expect(isAmazonUrl('https://www.amazon.co.uk/dp/B08N5WRWNW')).toBe(true);
    expect(isAmazonUrl('https://amazon.fr/dp/B08N5WRWNW')).toBe(true);
    expect(isAmazonUrl('https://www.amazon.eu/dp/B08N5WRWNW')).toBe(true);
    expect(isAmazonUrl('https://www.notamazon.es/dp/B08N5WRWNW')).toBe(false);
  });

  it('reads the ASIN from every product URL shape', () => {
    expect(amazonAsin('https://www.amazon.es/dp/B08N5WRWNW?tag=x')).toBe('B08N5WRWNW');
    expect(amazonAsin('https://www.amazon.de/gp/product/b08n5wrwnw/ref=ppx')).toBe('B08N5WRWNW');
    expect(amazonAsin('https://www.amazon.fr/gp/aw/d/B08N5WRWNW')).toBe('B08N5WRWNW');
    expect(amazonAsin('https://www.amazon.it/dp/B08N5WRWNW/ref=sr_1_1')).toBe('B08N5WRWNW');
    expect(amazonAsin('https://www.amazon.es/s?k=cosa')).toBeNull();
  });

  it('builds the cover URL from the ASIN', () => {
    expect(amazonImageUrl('B08N5WRWNW')).toBe(
      'https://m.media-amazon.com/images/P/B08N5WRWNW.01._SCLZZZZZZZ_.jpg',
    );
  });

  it('names the shop from the host', () => {
    expect(storeNameFromUrl('https://www.amazon.es/dp/B08N5WRWNW')).toBe('Amazon.es');
    expect(storeNameFromUrl('https://www.amazon.co.uk/dp/B08N5WRWNW')).toBe('Amazon.co.uk');
    expect(storeNameFromUrl('https://www.amazon.eu/dp/B08N5WRWNW')).toBe('Amazon.eu');
    expect(storeNameFromUrl('https://www.amazon.com/dp/B08N5WRWNW')).toBe('Amazon');
  });

  it('answers an Amazon link without calling the reader', async () => {
    const result = await fetchMetadata('https://www.amazon.es/dp/B08N5WRWNW?tag=abc');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.storeName).toBe('Amazon.es');
    expect(result.data.imageUrl).toContain('/images/P/B08N5WRWNW.');
    expect(result.data.url).toBe('https://www.amazon.es/dp/B08N5WRWNW');
    expect(result.data.partial).toBe(true);
  });
});

describe('the title guessed from the URL', () => {
  it('reads the product slug of the big shops', () => {
    expect(titleFromUrl('https://www.pccomponentes.com/samsung-galaxy-s24')).toBe('Samsung galaxy s24');
    expect(titleFromUrl('https://www.zara.com/es/es/camiseta-basica-p0001.html')).toBe('Camiseta basica');
    expect(titleFromUrl('https://www.decathlon.es/es/p/zapatillas-running/id_1234567')).toBe(
      'Zapatillas running',
    );
    expect(titleFromUrl('https://www.elcorteingles.es/electronica/A12345678-televisor/')).toBe(
      'Televisor',
    );
  });

  it('gives up on paths that are only an ASIN or codes', () => {
    expect(titleFromUrl('https://www.amazon.es/dp/B08N5WRWNW')).toBeNull();
    expect(titleFromUrl('https://www.amazon.es/')).toBeNull();
    expect(titleFromUrl('https://es.aliexpress.com/item/1005006123456789.html')).toBeNull();
  });

  it('still fills a wish when the reader refuses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('blocked')));
    const result = await fetchMetadata('https://www.pccomponentes.com/samsung-galaxy-s24');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.storeName).toBe('PcComponentes');
    expect(result.data.title).toBe('Samsung galaxy s24');
    expect(result.data.partial).toBe(true);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});
