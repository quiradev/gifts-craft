import { useEffect } from 'react';
import { Icon } from './Icon';

/**
 * Full-screen image viewer. Opens on top of everything, closes on Escape,
 * on clicking the backdrop, or on the close button. No animation — the
 * sheet already animates, and this is a deliberate, instant overlay.
 */
export function ImageLightbox({
  open,
  onClose,
  src,
  alt = '',
}: {
  open: boolean;
  onClose: () => void;
  src: string;
  alt?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/90"
      role="dialog"
      aria-modal="true"
      aria-label="Imagen ampliada"
      onClick={onClose}
    >
      <button
        type="button"
        className="absolute top-4 right-4 touch-target grid size-10 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"
        aria-label="Cerrar"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
      >
        <Icon name="close" size={24} />
      </button>
      <img
        src={src}
        alt={alt}
        className="max-h-[90vh] max-w-[90vw] object-contain"
        onClick={(e) => e.stopPropagation()}
      />
    </div>
  );
}