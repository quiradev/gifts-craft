import type { Wish } from './wishes';

/**
 * Deudas de un regalo comprado en común: lo que cada comprador debe a quien puso el dinero.
 *
 * `paidByUid` es el acreedor (quien pagó en la tienda) y cada fila de comprador con importe es una
 * deuda si no es él: cuando esa persona confirma que ha pagado, su fila deja de estar pendiente.
 * Un regalo comprado antes de que `paidByUid` existiera se lee con `boughtByUid`, pero solo si ese
 * uid es uno de los compradores: un admin que solo marcó la compra no compró nada.
 *
 * Las filas sin importe no se enumeran: una deuda sin número no se puede cobrar ni enseñar.
 */
export type DebtLine = {
  wishId: string;
  title: string;
  creditorUid: string;
  debtorUid: string;
  amountCents: number;
  paid: boolean;
};

export function debtsFromWishes(wishes: Wish[]): DebtLine[] {
  const lines: DebtLine[] = [];
  for (const wish of wishes) {
    const state = wish.state;
    if (!state || state.status !== 'bought') continue;
    const buyerUids = state.buyers.map((buyer) => buyer.uid);
    const declared = state.paidByUid ?? state.boughtByUid ?? null;
    const creditorUid = declared && buyerUids.includes(declared) ? declared : null;
    if (!creditorUid) continue;
    for (const buyer of state.buyers) {
      if (buyer.uid === creditorUid) continue;
      if (buyer.amountCents === null || buyer.amountCents <= 0) continue;
      lines.push({
        wishId: wish.id,
        title: wish.title,
        creditorUid,
        debtorUid: buyer.uid,
        amountCents: buyer.amountCents,
        paid: buyer.paid,
      });
    }
  }
  return lines;
}

/** Lo que el que mira debe y lo que le deben, regalo por regalo. */
export function viewerDebts(lines: DebtLine[], viewerUid: string): {
  owes: DebtLine[];
  owed: DebtLine[];
} {
  return {
    owes: lines.filter((line) => line.debtorUid === viewerUid),
    owed: lines.filter((line) => line.creditorUid === viewerUid),
  };
}
