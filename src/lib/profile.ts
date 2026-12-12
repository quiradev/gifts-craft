/**
 * Profile editing, as pure functions: the panel keeps no logic of its own, so the rules
 * about what a person may call themselves can be tested without a browser or Firebase.
 */

export const MAX_DISPLAY_NAME = 60;
export const MAX_PHOTO_URL = 500;

export type ProfileDraft = { displayName: string; photoURL: string };
export type ProfileIssue = { code: string; detail?: Record<string, number> };

/** Collapse runs of whitespace: "  Ana   María " and "Ana María" are the same person. */
export function normaliseDisplayName(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim();
}

export function normalisePhotoUrl(raw: string | null | undefined): string {
  return (raw ?? '').trim();
}

/** Empty is allowed (the avatar falls back to the initial); anything else must be a real link. */
export function isUsablePhotoUrl(value: string): boolean {
  if (value === '') return true;
  if (value.length > MAX_PHOTO_URL) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

export function validateProfile(draft: ProfileDraft): {
  ok: boolean;
  issues: ProfileIssue[];
  value: ProfileDraft;
} {
  const value: ProfileDraft = {
    displayName: normaliseDisplayName(draft.displayName),
    photoURL: normalisePhotoUrl(draft.photoURL),
  };
  const issues: ProfileIssue[] = [];

  if (value.displayName === '') {
    issues.push({ code: 'name_required' });
  } else if (value.displayName.length > MAX_DISPLAY_NAME) {
    issues.push({ code: 'name_too_long', detail: { max: MAX_DISPLAY_NAME } });
  }
  if (!isUsablePhotoUrl(value.photoURL)) {
    issues.push({ code: 'photo_invalid' });
  }

  return { ok: issues.length === 0, issues, value };
}

/** Two letters at most: first and last word, so "Ana María Ruiz" reads "AR". */
export function initials(name: string, fallback = '?'): string {
  const parts = normaliseDisplayName(name).split(' ').filter(Boolean);
  if (parts.length === 0) return fallback;
  const first = parts[0]?.charAt(0) ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.charAt(0) ?? '') : '';
  return `${first}${last}`.toUpperCase() || fallback;
}

export function sameProfile(a: ProfileDraft, b: ProfileDraft): boolean {
  return (
    normaliseDisplayName(a.displayName) === normaliseDisplayName(b.displayName) &&
    normalisePhotoUrl(a.photoURL) === normalisePhotoUrl(b.photoURL)
  );
}

/**
 * Exactly the fields the rules let a person write on their own `users/{uid}`, plus the flag
 * that stops the Google mirror from overwriting them on the next sign-in.
 */
export function profilePayload(draft: ProfileDraft): {
  displayName: string;
  photoURL: string;
  profileCustomised: true;
} {
  return { displayName: draft.displayName, photoURL: draft.photoURL, profileCustomised: true };
}

/** The denormalised copy that lives inside every group the person belongs to. */
export function memberProfilePatch(draft: ProfileDraft): { displayName: string; photoURL: string } {
  return { displayName: draft.displayName, photoURL: draft.photoURL };
}
