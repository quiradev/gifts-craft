import { useI18n } from '../i18n';
import { SignInNotice } from '../components/SignInNotice';
import { SignInOptions } from '../components/SignInOptions';
import { BrandMark } from '../components/BrandMark';

export function Login() {
  const { t } = useI18n();

  return (
    <section className="mx-auto flex w-full max-w-md flex-col items-center gap-6 py-10 text-center">
      <BrandMark
        variant="gift"
        size={96}
        className="size-24 drop-shadow-[0_8px_20px_rgba(45,56,84,0.14)]"
      />
      <div className="space-y-2">
        <h1 className="font-display text-3xl font-bold">{t('login.title')}</h1>
        <p className="text-balance text-muted">{t('login.subtitle')}</p>
      </div>

      <SignInNotice />
      <SignInOptions />

      <p className="text-xs text-muted">{t('login.legal')}</p>
    </section>
  );
}
