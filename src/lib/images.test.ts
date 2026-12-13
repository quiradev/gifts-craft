import { describe, expect, it } from 'vitest';
import { IMAGE_MAX_CHARS, IMAGE_MAX_EDGE, fitWithin, isImageFile, isStorableImage } from './images';

/**
 * The half of the photo pipeline that can run without a browser. `prepareImage` needs a canvas and
 * a decoder, so it is not covered here — what is covered is the arithmetic that decides how big
 * the picture may be, and the shape check that has to agree with `firestore.rules`.
 */
describe('fitWithin', () => {
  it('leaves a small picture alone', () => {
    expect(fitWithin(800, 600, IMAGE_MAX_EDGE)).toEqual({ width: 800, height: 600 });
  });

  it('scales by the longest edge, keeping the aspect ratio', () => {
    expect(fitWithin(4000, 3000, 1280)).toEqual({ width: 1280, height: 960 });
    expect(fitWithin(3000, 4000, 1280)).toEqual({ width: 960, height: 1280 });
  });

  it('never scales up and never returns a zero side', () => {
    expect(fitWithin(1280, 1280, 1280)).toEqual({ width: 1280, height: 1280 });
    expect(fitWithin(0, 0, 1280)).toEqual({ width: 1, height: 1 });
    expect(fitWithin(3, 4000, 1280)).toEqual({ width: 1, height: 1280 });
  });
});

describe('isStorableImage', () => {
  const payload = 'Z2lmdHNjcmFmdA==';

  it('accepts the three formats the rules accept', () => {
    expect(isStorableImage(`data:image/jpeg;base64,${payload}`)).toBe(true);
    expect(isStorableImage(`data:image/png;base64,${payload}`)).toBe(true);
    expect(isStorableImage(`data:image/webp;base64,${payload}`)).toBe(true);
  });

  it('refuses anything that is not an image data URL', () => {
    expect(isStorableImage('https://example.com/photo.jpg')).toBe(false);
    expect(isStorableImage('data:text/html;base64,PHNjcmlwdD4=')).toBe(false);
    expect(isStorableImage('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
  });

  it('refuses a payload over the ceiling the rules enforce', () => {
    const huge = `data:image/jpeg;base64,${'A'.repeat(IMAGE_MAX_CHARS)}`;
    expect(isStorableImage(huge)).toBe(false);
  });
});

describe('isImageFile', () => {
  it('trusts the type when the picker sends one', () => {
    expect(isImageFile(new File(['x'], 'photo.jpg', { type: 'image/jpeg' }))).toBe(true);
    expect(isImageFile(new File(['x'], 'notes.txt', { type: 'text/plain' }))).toBe(false);
  });

  it('falls back to the extension when the type is empty, as some Android pickers do', () => {
    expect(isImageFile(new File(['x'], 'IMG_0042.JPG', { type: '' }))).toBe(true);
    expect(isImageFile(new File(['x'], 'contrato.pdf', { type: '' }))).toBe(false);
  });
});
