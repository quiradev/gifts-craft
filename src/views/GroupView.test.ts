import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./GroupView.tsx', import.meta.url), 'utf8');

describe('GroupView hook ordering', () => {
  it('declares all React hooks before loading and missing-group early returns', () => {
    const firstEarlyReturn = source.indexOf('if (!loaded) return');
    const hookCalls = [...source.matchAll(/\buse(?:State|Effect|Ref|Memo|Callback)\s*(?:<[^>\n]+>)?\s*\(/g)];

    expect(firstEarlyReturn).toBeGreaterThanOrEqual(0);
    expect(hookCalls.every(({ index }) => index < firstEarlyReturn)).toBe(true);
  });
});
