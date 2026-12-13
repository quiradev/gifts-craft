/** Money is integer cents everywhere. Floats never enter the data layer. */

export function parsePriceToCents(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  const cleaned = String(raw)
    .replace(/[^\d.,-]/g, '')
    .replace(/\.(?=\d{3}\b)/g, '')
    .replace(',', '.');
  if (cleaned === '' || cleaned === '-') return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? Math.round(value * 100) : null;
}

export function formatMoney(cents: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
  }).format(cents / 100);
}

/**
 * Equal split that never loses a cent: the remainder is handed out one cent at a time
 * to the first participants. sum(splitEvenly(total, n)) === total, always.
 */
export function splitEvenly(totalCents: number, people: number): number[] {
  if (people <= 0) return [];
  const base = Math.floor(totalCents / people);
  const remainder = totalCents - base * people;
  return Array.from({ length: people }, (_, i) => base + (i < remainder ? 1 : 0));
}

/** What an edit should do with the price: nothing, or write this value (null = no price). */
export type PriceEdit = { write: false } | { write: true; cents: number | null };

/**
 * The price field of the edit form, as one rule.
 *
 * The price is editable at any time (owner's decision, 2026-12-13 — it used to be fixed at
 * creation, and the form said so, which was wrong). What an *empty* field means depends on
 * whether the viewer could see the value in the first place:
 *
 *  - they could (the field arrived prefilled): empty means "no price", so clearing it removes it;
 *  - they could not (the recipient of a list never reads its buyer space, price included): the
 *    field starts empty because there is nothing to show, so empty has to mean "leave it alone" —
 *    otherwise editing the title would silently wipe a price nobody could see.
 */
export function priceEdit(input: { typed: string; visible: boolean }): PriceEdit {
  if (input.typed.trim() === '') {
    return input.visible ? { write: true, cents: null } : { write: false };
  }
  return { write: true, cents: parsePriceToCents(input.typed) };
}
