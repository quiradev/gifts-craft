export const en = {
  'app.name': 'GiftsCraft',
  'app.tagline': 'Group gifts and Secret Santa, without spoiling the surprise.',

  'action.signIn': 'Sign in with Google',
  'action.signOut': 'Sign out',
  'action.create': 'Create group',
  'action.join': 'Join with a code',
  'action.cancel': 'Cancel',
  'action.continue': 'Continue',

  'login.title': 'GiftsCraft',
  'login.subtitle':
    'Lists, reservations and split payments for group gifts. Nobody sees their own present.',
  'login.legal': 'We only store the name, email and photo your Google account shares.',
  'login.missingConfig': 'Firebase config incomplete. Fill these in .env: {vars}',

  'home.title': 'Your groups',
  'home.empty.title': 'No groups yet',
  'home.empty.body': 'Create one for the next birthday, or join with the code a friend sent you.',
  'home.newGroup': 'New group',
  'home.joined': 'You joined {name}.',

  'group.members': 'Members',
  'group.wishes': 'Wishes',
  'group.settings': 'Settings',
  'group.invite': 'Invite code',
  'group.inviteHint': 'Share this code. Anyone with it can join this group.',
  'group.role.owner': 'Owner',
  'group.role.admin': 'Admin',
  'group.role.member': 'Member',
  'group.emptyWishes': 'Nobody has added a wish yet.',
  'group.emptyMembers': 'This group is just you for now.',

  'create.title': 'New group',
  'create.nameLabel': 'Group name',
  'create.namePlaceholder': 'Christmas at the office',
  'create.modeLabel': 'Game mode',
  'create.mode.secret_santa': 'Secret Santa',
  'create.mode.secret_santa.hint': 'One person each, assigned by draw. No self-gifting.',
  'create.mode.all_to_all': 'Everyone to everyone',
  'create.mode.all_to_all.hint': 'Anyone can gift or chip in on any gift.',
  'create.mode.custom': 'Custom',
  'create.mode.custom.hint': 'Start from scratch and tune every rule.',

  'join.title': 'Join a group',
  'join.codeLabel': 'Invite code',
  'join.codePlaceholder': 'ABC123',

  'state.loading': 'Loading…',
  'state.offline': 'You are offline. Changes will not sync until the connection is back.',
  'state.error': 'Something went wrong.',

  'error.invalidCode': 'That code does not match any group.',
  'error.alreadyMember': 'You are already in this group.',
  'error.nameRequired': 'Give the group a name.',
  'error.generic': 'We could not complete that. Try again.',
  'error.authNotEnabled':
    'This Firebase project does not have Google sign-in enabled yet. Turn it on in Authentication → Sign-in method → Google.',
  'error.authDomain':
    'This domain is not authorised for sign-in. Add it in Authentication → Settings → Authorized domains.',
  'error.authInvalidKey': 'The Firebase API key in this build is not valid for the project.',
  'error.authNotConfigured': 'Firebase is not configured in this build.',
  'error.authTimeout': 'Firebase did not answer. Check your connection and that Authentication is set up.',
  'error.network': 'No connection to Firebase.',
  'error.popupBlocked': 'The browser blocked the sign-in window. Allow pop-ups for this site.',
} as const;
