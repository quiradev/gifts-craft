/**
 * Quién hereda el puesto de admin cuando alguien se va.
 *
 * Un admin puede irse, pero el grupo no debe quedarse sin nadie con ese rol: si el que se va era
 * el último admin nombrado, el puesto pasa al miembro más antiguo que no sea el creador (el
 * creador no hereda nada porque ya manda: es `ownerUid`). Si no hay a quién nombrar — solo queda
 * el creador — no se nombra a nadie.
 *
 * Puro a propósito: los tipos son los mínimos que se usan, así el módulo no depende de Firestore
 * y la decisión se puede probar sin base de datos.
 */

type MemberLike = { uid: string; joinedAt?: { toMillis(): number } | null };
type GroupLike = { ownerUid: string; adminUids?: string[] };

export function successorAfterLeaving(
  members: MemberLike[],
  group: GroupLike,
  leavingUid: string,
): string | null {
  const adminUids = group.adminUids ?? [];
  // Un miembro normal que se va no deja puesto: no lo tenía.
  if (!adminUids.includes(leavingUid)) return null;
  // Si queda algún otro admin nombrado, no hay nada que heredar.
  if (adminUids.some((uid) => uid !== leavingUid)) return null;

  const candidate = members
    .filter((member) => member.uid !== leavingUid && member.uid !== group.ownerUid)
    .sort((a, b) => (a.joinedAt?.toMillis() ?? 0) - (b.joinedAt?.toMillis() ?? 0))[0];

  return candidate?.uid ?? null;
}
