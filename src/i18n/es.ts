import type { en } from './en';

export const es: Record<keyof typeof en, string> = {
  'app.name': 'GiftsCraft',
  'app.tagline': 'Regalos en grupo y amigo invisible, sin destripar la sorpresa.',

  'action.signIn': 'Entrar con Google',
  'action.signOut': 'Salir',
  'action.create': 'Crear grupo',
  'action.join': 'Unirme con un código',
  'action.cancel': 'Cancelar',
  'action.continue': 'Continuar',

  'login.title': 'GiftsCraft',
  'login.subtitle':
    'Listas, reservas y pagos compartidos para regalos en grupo. Nadie ve su propio regalo.',
  'login.legal': 'Solo guardamos el nombre, el email y la foto que comparte tu cuenta de Google.',
  'login.missingConfig': 'Config de Firebase incompleta. Rellena en .env: {vars}',

  'home.title': 'Tus grupos',
  'home.empty.title': 'Aún no tienes grupos',
  'home.empty.body':
    'Crea uno para el próximo cumpleaños o únete con el código que te ha pasado alguien.',
  'home.newGroup': 'Nuevo grupo',
  'home.joined': 'Te has unido a {name}.',

  'group.members': 'Miembros',
  'group.wishes': 'Deseos',
  'group.settings': 'Ajustes',
  'group.invite': 'Código de invitación',
  'group.inviteHint': 'Comparte este código. Quien lo tenga puede entrar en el grupo.',
  'group.role.owner': 'Creador',
  'group.role.admin': 'Admin',
  'group.role.member': 'Miembro',
  'group.emptyWishes': 'Todavía nadie ha añadido un deseo.',
  'group.emptyMembers': 'Por ahora el grupo solo lo formas tú.',

  'create.title': 'Nuevo grupo',
  'create.nameLabel': 'Nombre del grupo',
  'create.namePlaceholder': 'Navidad en la oficina',
  'create.modeLabel': 'Modo de juego',
  'create.mode.secret_santa': 'Amigo invisible',
  'create.mode.secret_santa.hint': 'Una persona por cabeza, por sorteo. Nadie se regala a sí mismo.',
  'create.mode.all_to_all': 'Todos a todos',
  'create.mode.all_to_all.hint': 'Cualquiera puede regalar o aportar en cualquier regalo.',
  'create.mode.custom': 'Personalizado',
  'create.mode.custom.hint': 'Empieza de cero y ajusta cada regla.',

  'join.title': 'Unirse a un grupo',
  'join.codeLabel': 'Código de invitación',
  'join.codePlaceholder': 'ABC123',

  'state.loading': 'Cargando…',
  'state.offline': 'Estás sin conexión. Los cambios no se sincronizarán hasta que vuelvas.',
  'state.error': 'Algo ha ido mal.',

  'error.invalidCode': 'Ese código no corresponde a ningún grupo.',
  'error.alreadyMember': 'Ya estás en este grupo.',
  'error.nameRequired': 'Ponle un nombre al grupo.',
  'error.generic': 'No hemos podido completarlo. Inténtalo otra vez.',
  'error.authNotEnabled':
    'Este proyecto de Firebase todavía no tiene habilitado el acceso con Google. Actívalo en Authentication → Sign-in method → Google.',
  'error.authDomain':
    'Este dominio no está autorizado para iniciar sesión. Añádelo en Authentication → Settings → Authorized domains.',
  'error.authInvalidKey': 'La API key de Firebase de esta build no es válida para el proyecto.',
  'error.authNotConfigured': 'Firebase no está configurado en esta build.',
  'error.authTimeout': 'Firebase no ha respondido. Revisa la conexión y que Authentication esté configurado.',
  'error.network': 'Sin conexión con Firebase.',
  'error.popupBlocked': 'El navegador ha bloqueado la ventana de acceso. Permite ventanas emergentes.',
};
