/**
 * Invite links.
 *
 * A link is a hash route — `https://host/gifts-craft/#/join/CODE` — rather than a query
 * string, for three reasons: GitHub Pages and Firebase Hosting both serve a single static
 * `index.html`, so a hash needs no server rewrite; it survives a reload and the OAuth
 * round-trip untouched; and it never reaches the server, so the code stays out of logs.
 *
 * The `?invite=CODE` form the product spec mentions is still accepted at boot and
 * canonicalised to the hash route, so old shares keep working.
 */

const PENDING_KEY = 'giftscraft.pendingInvite';

/** Same alphabet as the generator: no 0/O, no 1/I/L. */
export function normalizeInviteCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Only a shape check. Whether the code exists is the database's answer, not the client's —
 * but an obviously malformed code should not cost a Firestore read.
 */
export function isPlausibleInviteCode(code: string): boolean {
  const normalized = normalizeInviteCode(code);
  return normalized.length >= 4 && normalized.length <= 12;
}

export function inviteLink(
  code: string,
  location: Pick<Location, 'origin' | 'pathname'>,
): string {
  return `${location.origin}${location.pathname}#/join/${normalizeInviteCode(code)}`;
}

/**
 * The invitation is remembered while the visitor signs in, so the OAuth popup, the Safari
 * redirect fallback or a reload all land back on the same invitation. It is cleared as soon
 * as the person joins or declines.
 *
 * Written the moment the link is opened — *before* sign-in — because that is the only
 * moment the app still has the code: the OAuth redirect normally returns to the same URL
 * (hash included), but when the provider drops the fragment the stored code is all that is
 * left to come back to. `sessionStorage`, not `localStorage`: it survives the round-trip in
 * the tab that is signing in and is gone once the tab closes, so an invitation opened a week
 * ago cannot ambush a later session.
 */
export function rememberPendingInvite(code: string): void {
  try {
    window.sessionStorage.setItem(PENDING_KEY, normalizeInviteCode(code));
  } catch {
    /* private mode: the hash in the URL is still the invitation */
  }
}

export function readPendingInvite(): string | null {
  try {
    const code = normalizeInviteCode(window.sessionStorage.getItem(PENDING_KEY) ?? '');
    return isPlausibleInviteCode(code) ? code : null;
  } catch {
    return null;
  }
}

export function clearPendingInvite(): void {
  try {
    window.sessionStorage.removeItem(PENDING_KEY);
  } catch {
    /* ignore */
  }
}

/** Reads the legacy `?invite=CODE` (or `?code=CODE`) share form. */
export function legacyInviteCode(search: string): string | null {
  const params = new URLSearchParams(search);
  const code = normalizeInviteCode(params.get('invite') ?? params.get('code') ?? '');
  return isPlausibleInviteCode(code) ? code : null;
}
