import { describe, expect, it } from 'vitest';
import { domainOf } from './metadata';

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
