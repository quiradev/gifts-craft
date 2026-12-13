/**
 * Photos a person picks for a wish — from the gallery or the camera — turned into something
 * Firestore will take.
 *
 * There is no Cloud Storage in this project (the bucket is not provisioned, and enabling it means
 * a billing plan), so the picture is stored as a data URL inside a document of its own under the
 * wish (`media/photo`). That caps it at 1 MiB per document, which is why this file exists at all:
 * a phone photo is 2–8 MB, and what travels is a *re-encoded* JPEG whose longest edge is 1280 px.
 * Re-encoding also strips EXIF (the GPS coordinates of somebody's house), which a plain upload
 * would have kept.
 *
 * The size maths is pure (`fitWithin`) and unit-tested; the canvas half cannot run in node, so it
 * stays thin and does nothing clever.
 */

/** Longest edge of what is stored, in pixels. Enough for a full-screen view, ~100 KB as JPEG. */
export const IMAGE_MAX_EDGE = 1280;
/** Hard cap kept in step with `firestore.rules` (`media.dataUrl.size() <= 600000`). */
export const IMAGE_MAX_CHARS = 600_000;
/** Below this the picture stops being a picture; refuse instead of storing a blur. */
export const IMAGE_MIN_EDGE = 480;
/** Raw input ceiling, before any decoding: heavier than this is not a photo, it is a mistake. */
export const IMAGE_MAX_INPUT_BYTES = 25 * 1024 * 1024;

export type ImageErrorCode = 'not_image' | 'too_large' | 'unreadable';

export class ImageError extends Error {
  code: ImageErrorCode;
  constructor(code: ImageErrorCode) {
    super(code);
    this.name = 'ImageError';
    this.code = code;
  }
}

/** Scale `width × height` down so its longest edge is at most `maxEdge`; never scales up. */
export function fitWithin(
  width: number,
  height: number,
  maxEdge: number,
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (!Number.isFinite(longest) || longest <= 0) return { width: 1, height: 1 };
  if (longest <= maxEdge) return { width: Math.round(width), height: Math.round(height) };
  const scale = maxEdge / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** What the rules accept: a base64 data URL of a JPEG, PNG or WebP. Mirrored in firestore.rules. */
export function isStorableImage(value: string): boolean {
  return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value) && value.length <= IMAGE_MAX_CHARS;
}

export function isImageFile(file: File): boolean {
  // Some Android pickers send an empty type for a `.jpg`; the extension is then the only clue.
  return file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i.test(file.name);
}

type Decoded = {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
};

async function decode(file: File): Promise<Decoded> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        release: () => bitmap.close?.(),
      };
    } catch {
      /* Safari < 15 and a few HEIC readers: fall through to the <img> path */
    }
  }
  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new ImageError('unreadable'));
      image.src = url;
    });
  } finally {
    // Revoked on the next tick: the element keeps the decoded frame, not the URL.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
  return {
    source: image,
    width: image.naturalWidth,
    height: image.naturalHeight,
    release: () => undefined,
  };
}

function encode(source: CanvasImageSource, width: number, height: number, quality: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new ImageError('unreadable');
  // JPEG has no alpha: without this a transparent PNG lands on black.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.drawImage(source, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Reads a file into a data URL the rules will accept, shrinking and re-compressing until it fits.
 * Throws `ImageError` with a code the form turns into one of three sentences.
 */
export async function prepareImage(file: File): Promise<string> {
  if (!isImageFile(file)) throw new ImageError('not_image');
  if (file.size > IMAGE_MAX_INPUT_BYTES) throw new ImageError('too_large');

  const decoded = await decode(file);
  if (!decoded.width || !decoded.height) throw new ImageError('unreadable');

  try {
    let edge = IMAGE_MAX_EDGE;
    let quality = 0.74;
    for (;;) {
      const size = fitWithin(decoded.width, decoded.height, edge);
      const dataUrl = encode(decoded.source, size.width, size.height, quality);
      if (dataUrl.length <= IMAGE_MAX_CHARS) return dataUrl;
      // Two dials at once: past 480 px the quality is what gives, not the shape of the picture.
      if (edge <= IMAGE_MIN_EDGE && quality <= 0.4) throw new ImageError('too_large');
      if (edge > IMAGE_MIN_EDGE) edge = Math.max(IMAGE_MIN_EDGE, Math.round(edge * 0.75));
      else quality = Math.max(0.35, quality - 0.12);
    }
  } finally {
    decoded.release();
  }
}
