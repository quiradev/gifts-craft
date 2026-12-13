/**
 * Quién hereda el puesto cuando alguien se va.
 *
 * El grupo no puede quedarse sin nadie al mando: quien gobierna es el creador mientras está dentro
 * y, si no está, los admins nombrados. Así que un sucesor hace falta exactamente cuando el que se va
 * es de los que gobiernan y no queda ningún otro admin detrás — ni más ni menos. El creador cuenta
 * como uno de ellos aunque no aparezca en `adminUids`: al irse, el puesto se queda vacío.
 *
 * Si no hay a quién nombrar —solo estaba él— devuelve `null`, y entonces el grupo no se puede
 * abandonar: un grupo vacío no es un estado que este modelo sepa limpiar (el creador solo tiene la
 * puerta de borrar el grupo).
 *
 * Puro a propósito: los tipos son los mínimos que se usan, así el módulo no depende de Firestore y
 * la decisión se puede probar sin base de datos.
 */

type MemberLike = { uid: string; joinedAt?: { toMillis(): number } | null };
type GroupLike = { ownerUid: string; adminUids?: string[] };

export function successorAfterLeaving(
  members: MemberLike[],
  group: GroupLike,
  leavingUid: string,
): string | null {
  const adminUids = group.adminUids ?? [];
  const isOwner = group.ownerUid === leavingUid;
  const isAdmin = adminUids.includes(leavingUid);
  // Un miembro normal que se va no deja puesto: no lo tenía.
  if (!isOwner && !isAdmin) return null;
  // Si queda algún otro admin, no hay nada que heredar.
  if (adminUids.some((uid) => uid !== leavingUid)) return null;

  return oldestOtherMember(members, leavingUid, group.ownerUid);
}

/**
 * El miembro más antiguo que ni se va ni es el creador: el creador no hereda nada porque, mientras
 * esté dentro, ya manda (y si es el que se va, no puede nombrarse a sí mismo).
 */
export function oldestOtherMember(
  members: MemberLike[],
  leavingUid: string,
  ownerUid: string,
): string | null {
  const candidate = members
    .filter((member) => member.uid !== leavingUid && member.uid !== ownerUid)
    .sort((a, b) => (a.joinedAt?.toMillis() ?? 0) - (b.joinedAt?.toMillis() ?? 0))[0];
  return candidate?.uid ?? null;
}

/**
 * El grupo se queda sin nadie al mando si el que se va es el creador, no queda ningún admin y no hay
 * nadie más dentro. Es el único caso en el que salir no se puede ofrecer: quedaría un grupo vacío y
 * sin administrador, imposible de limpiar después.
 */
export function wouldLeaveGroupUngoverned(
  group: GroupLike,
  leavingUid: string,
  memberRecords: number,
): boolean {
  const adminsLeft = (group.adminUids ?? []).filter((uid) => uid !== leavingUid);
  const ownerIsLeaving = group.ownerUid === leavingUid;
  return ownerIsLeaving && adminsLeft.length === 0 && memberRecords <= 1;
}
