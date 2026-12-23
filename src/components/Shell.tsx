import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '../i18n';
import { useAuth } from '../auth/AuthProvider';
import { useOnline, useRoute } from '../app/router';
import { saveLocalePreference, saveProfile, subscribeUserProfile } from '../data/users';
import type { UserProfile } from '../data/users';
import type { ProfileDraft } from '../lib/profile';
import { LanguagePicker, ProfileButton, ProfilePanel } from './ProfilePanel';
import { BrandMark } from './BrandMark';

/**
 * App chrome. The account is a single entry point — the person's face — because everything
 * account-shaped (name, avatar, language, sign out) lives in that panel: the header is not
 * the place for a language switch nobody looks at.
 */
export function Shell({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { user, signOut } = useAuth();
  const online = useOnline();
  const route = useRoute();
  /** Inside a group (wishes, draw, expenses, members) the bow rides the header; the separated
   *  block mark stays for the dashboard, the loading state and the way out. */
  const inGroup = route.name === 'group';
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) {
      setProfile(null);
      return;
    }
    return subscribeUserProfile(user.uid, setProfile, () => setProfile(null));
  }, [user]);

  // Until the profile document arrives (or on a first sign-in) the session is the best we have.
  const name = profile?.displayName || user?.displayName?.trim() || user?.email?.split('@')[0] || '';
  const photoURL = profile?.photoURL || user?.photoURL || '';

  const save = async (draft: ProfileDraft) => {
    setSaving(true);
    try {
      return await saveProfile(draft);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col bg-neutral">
      <header className="sticky top-0 z-20 border-b border-border bg-surface/95 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-[1120px] items-center justify-between gap-3 px-4 sm:px-6">
          <a href="#/" className="flex items-center gap-2 font-display text-lg font-bold">
            <BrandMark variant={inGroup ? 'gift' : 'mark'} size={32} className="size-8" />
            {t('app.name')}
          </a>
          <div className="flex items-center gap-2">
            {/* Signed out there is no profile to edit, so the language stays reachable here. */}
            {user ? (
              <ProfileButton name={name} photoURL={photoURL} onClick={() => setPanelOpen(true)} />
            ) : (
              <LanguagePicker />
            )}
          </div>
        </div>
      </header>

      {!online ? (
        <p
          role="status"
          className="border-b border-warning/30 bg-primary-soft px-4 py-2 text-center text-sm text-warning"
        >
          {t('state.offline')}
        </p>
      ) : null}

      {/* The group's tab bar sits at the bottom of a phone (≈59 px tall plus the safe area, and its
          top corners climb a further 14 px into the edges), so the content leaves it room; from
          `sm` up the bar is sticky inside the page and the padding goes back to normal. */}
      <main className="mx-auto w-full max-w-[1120px] flex-1 px-4 pt-6 pb-28 sm:px-6 sm:py-10">{children}</main>

      {user ? (
        <ProfilePanel
          open={panelOpen}
          onClose={() => setPanelOpen(false)}
          name={name}
          photoURL={photoURL}
          saving={saving}
          onSave={save}
          onSignOut={() => {
            setPanelOpen(false);
            void signOut();
          }}
          onLocaleChange={(locale) => void saveLocalePreference(locale)}
        />
      ) : null}
    </div>
  );
}
