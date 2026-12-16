import { useI18n } from '../i18n';
import type { Member } from '../data/groups';

/**
 * «Lo que no quiero que me regalen», en el tablero.
 *
 * La lista negra vive en la ficha de cada miembro y solo la escribe su dueño, pero leerla es del
 * grupo entero — es exactamente para lo que está. Hasta ahora había que entrar ficha por ficha para
 * verla; esto la pone al lado de las listas de deseos, que es donde se decide qué comprar.
 *
 * Presentacional a propósito (sin Firestore, sin sesión): así se puede montar en un banco de
 * pruebas y juzgar a 390 px, que es donde se decide si esto cabe o estorba.
 */
export function AvoidBoard({
  groupId,
  members,
  viewerUid,
}: {
  groupId: string;
  members: Member[];
  viewerUid: string;
}) {
  const { t } = useI18n();

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <p className="text-sm text-muted sm:col-span-2">{t('wishes.avoid.hint')}</p>
      {members.map((member) => {
        const terms = member.avoid ?? [];
        const isMine = member.uid === viewerUid;
        return (
          <section key={member.uid} className="rounded-2xl border border-border bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <a
                href={`#/g/${groupId}/m/${member.uid}`}
                className="flex min-w-0 items-center gap-2 text-sm font-semibold hover:text-secondary"
              >
                {member.photoURL ? (
                  <img src={member.photoURL} alt="" width={24} height={24} className="size-6 shrink-0 rounded-full" />
                ) : null}
                <span className="truncate">
                  {member.displayName}
                  {isMine ? ` (${t('members.you')})` : ''}
                </span>
              </a>
              {isMine ? (
                <a
                  href={`#/g/${groupId}/m/${member.uid}`}
                  className="shrink-0 text-xs font-semibold text-secondary hover:underline"
                >
                  {t('wishes.avoid.editMine')}
                </a>
              ) : null}
            </div>

            {terms.length === 0 ? (
              <p className="mt-2 text-sm text-muted">{t('wishes.avoid.empty')}</p>
            ) : (
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {terms.map((term) => (
                  <li
                    key={term}
                    className="rounded-full border border-border bg-neutral px-3 py-1 text-sm text-secondary"
                  >
                    {term}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
