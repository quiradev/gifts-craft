import { describe, expect, it } from 'vitest';
import {
  ALIAS_MAX,
  ALIAS_PRESETS,
  automaticAlias,
  automaticAliasNumber,
  buyerAliasFor,
  cleanAlias,
  cleanMessage,
  commentAliasFor,
  coordinationAvailable,
  secretAliasFor,
} from './coordination';
import { DEFAULT_PRESETS, normalizeSettings } from './settings';
import { relativeStamp } from './relativeTime';

describe('coordinación', () => {
  it('solo existe fuera de amigo invisible y con el ajuste encendido', () => {
    expect(coordinationAvailable({ ...DEFAULT_PRESETS.all_to_all })).toBe(true);
    expect(coordinationAvailable({ ...DEFAULT_PRESETS.all_to_all, enableCoordination: false })).toBe(false);
    expect(coordinationAvailable({ ...DEFAULT_PRESETS.secret_santa, enableCoordination: true })).toBe(false);
    expect(coordinationAvailable(null)).toBe(false);
  });

  it('amigo invisible nunca guarda coordinación ni alias personalizados', () => {
    const settings = normalizeSettings({
      ...DEFAULT_PRESETS.secret_santa,
      enableCoordination: true,
      allowSecretAliases: true,
    });
    expect(settings.enableCoordination).toBe(false);
    expect(settings.allowSecretAliases).toBe(false);
  });

  it('sin coordinación el alias personalizado se apaga', () => {
    const settings = normalizeSettings({
      ...DEFAULT_PRESETS.all_to_all,
      enableCoordination: false,
      allowSecretAliases: true,
    });
    expect(settings.enableCoordination).toBe(false);
    expect(settings.allowSecretAliases).toBe(false);
  });

  it('alias automático numerado desde 1 y reconocible', () => {
    expect(automaticAlias(0)).toBe('Comprador #1');
    expect(automaticAlias(4)).toBe('Comprador #5');
    expect(automaticAliasNumber('Comprador #3')).toBe(3);
    expect(automaticAliasNumber('Oliver')).toBeNull();
    expect(automaticAliasNumber('Comprador #0')).toBeNull();
  });

  it('alias de sala: personalizado si está permitido y hay; automático si no', () => {
    expect(secretAliasFor({ customAlias: 'Duende', allowCustom: true, memberIndex: 2 })).toBe('Duende');
    expect(secretAliasFor({ customAlias: '  Duende  ', allowCustom: true, memberIndex: 2 })).toBe('Duende');
    expect(secretAliasFor({ customAlias: 'Duende', allowCustom: false, memberIndex: 2 })).toBe('Comprador #3');
    expect(secretAliasFor({ customAlias: '', allowCustom: true, memberIndex: 0 })).toBe('Comprador #1');
    expect(secretAliasFor({ customAlias: null, allowCustom: true, memberIndex: 1 })).toBe('Comprador #2');
  });

  it('alias de comprador en un regalo: siempre por posición en el regalo, nunca personalizado', () => {
    const buyers = [{ uid: 'a' }, { uid: 'b' }, { uid: 'c' }];
    expect(buyerAliasFor(buyers, 'a')).toBe('Comprador #1');
    expect(buyerAliasFor(buyers, 'c')).toBe('Comprador #3');
    expect(buyerAliasFor(buyers, 'z')).toBeNull();
  });

  it('alias de comentario: el comprador usa su número y quien quiere entrar, su nombre', () => {
    const buyers = [{ uid: 'a' }];
    expect(commentAliasFor({ buyers, uid: 'a', fallbackName: 'Ana' })).toBe('Comprador #1');
    expect(commentAliasFor({ buyers, uid: 'b', fallbackName: '  Luis  ' })).toBe('Luis');
    expect(commentAliasFor({ buyers, uid: 'b', fallbackName: 'x'.repeat(40) }).length).toBe(ALIAS_MAX);
    expect(commentAliasFor({ buyers, uid: 'b', fallbackName: '   ' })).toBe('Participante');
  });

  it('limpia alias y mensajes', () => {
    expect(cleanAlias('  Santa  ')).toBe('Santa');
    expect(cleanAlias('x'.repeat(50)).length).toBe(ALIAS_MAX);
    expect(cleanAlias('x'.repeat(50)).length).toBeLessThanOrEqual(20);
    expect(cleanMessage('  hola  ')).toBe('hola');
    expect(cleanMessage('y'.repeat(1000)).length).toBe(500);
    expect(ALIAS_PRESETS).toContain('Oliver');
  });

  it('hora relativa por tramos', () => {
    const now = 1_800_000_000_000;
    expect(relativeStamp(now - 10_000, now)).toEqual({ unit: 'now', value: 0 });
    expect(relativeStamp(now - 5 * 60_000, now)).toEqual({ unit: 'minutes', value: 5 });
    expect(relativeStamp(now - 2 * 3_600_000, now)).toEqual({ unit: 'hours', value: 2 });
    expect(relativeStamp(now - 30 * 3_600_000, now)).toEqual({ unit: 'yesterday', value: 1 });
    expect(relativeStamp(now - 3 * 86_400_000, now)).toEqual({ unit: 'days', value: 3 });
    expect(relativeStamp(now - 20 * 86_400_000, now)?.unit).toBe('date');
    expect(relativeStamp(null, now)).toBeNull();
  });
});
