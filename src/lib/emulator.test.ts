import { describe, expect, it } from 'vitest';
import {
  DEMO_PROJECT_ID,
  readDemoAccounts,
  rememberDemoAccount,
  resolveEmulatorConfig,
} from './emulator';

const desktop = {
  hostname: 'localhost',
  host: 'localhost:5173',
  origin: 'http://localhost:5173',
  protocol: 'http:',
};

const phoneOnLan = {
  hostname: '192.168.1.40',
  host: '192.168.1.40:5173',
  origin: 'http://192.168.1.40:5173',
  protocol: 'http:',
};

const tunnel = {
  hostname: 'demo.trycloudflare.com',
  host: 'demo.trycloudflare.com',
  origin: 'https://demo.trycloudflare.com',
  protocol: 'https:',
};

describe('resolveEmulatorConfig', () => {
  it('is off unless the build flag is exactly 1', () => {
    expect(resolveEmulatorConfig({}, desktop).enabled).toBe(false);
    expect(resolveEmulatorConfig({ VITE_USE_EMULATORS: 'true' }, desktop).enabled).toBe(false);
    const off = resolveEmulatorConfig({}, desktop);
    expect(off.authUrl).toBeNull();
    expect(off.firestore).toBeNull();
    expect(off.projectId).toBe(DEMO_PROJECT_ID);
  });

  it('points at the local ports and turns localhost into 127.0.0.1 on desktop', () => {
    const config = resolveEmulatorConfig({ VITE_USE_EMULATORS: '1' }, desktop);
    expect(config.enabled).toBe(true);
    expect(config.projectId).toBe('demo-giftscraft');
    expect(config.authUrl).toBe('http://127.0.0.1:9099');
    expect(config.firestore).toEqual({
      host: '127.0.0.1',
      port: 8080,
      ssl: false,
      sameOrigin: false,
    });
  });

  it('uses the hostname the page was served from, so a phone on the Wi-Fi reaches the PC', () => {
    const config = resolveEmulatorConfig({ VITE_USE_EMULATORS: '1' }, phoneOnLan);
    expect(config.authUrl).toBe('http://192.168.1.40:9099');
    expect(config.firestore?.host).toBe('192.168.1.40');
    expect(config.firestore?.ssl).toBe(false);
  });

  it('lets VITE_EMULATOR_HOST override the page hostname', () => {
    const config = resolveEmulatorConfig(
      { VITE_USE_EMULATORS: '1', VITE_EMULATOR_HOST: 'ultron.local' },
      desktop,
    );
    expect(config.authUrl).toBe('http://ultron.local:9099');
    expect(config.firestore?.host).toBe('ultron.local');
  });

  it('auto origin keeps one origin with https, for a tunnel or reverse proxy', () => {
    const config = resolveEmulatorConfig(
      { VITE_USE_EMULATORS: '1', VITE_EMULATOR_ORIGIN: 'auto' },
      tunnel,
    );
    expect(config.sameOrigin).toBe(true);
    expect(config.authUrl).toBe('https://demo.trycloudflare.com');
    expect(config.firestore).toEqual({
      host: 'demo.trycloudflare.com',
      port: 443,
      ssl: true,
      sameOrigin: true,
    });
  });

  it('honours a custom demo project id', () => {
    const config = resolveEmulatorConfig(
      { VITE_USE_EMULATORS: '1', VITE_EMULATOR_PROJECT_ID: 'demo-otro' },
      desktop,
    );
    expect(config.projectId).toBe('demo-otro');
  });
});

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe('demo accounts on this device', () => {
  it('starts empty and survives a reload', () => {
    const storage = memoryStorage();
    expect(readDemoAccounts(storage)).toEqual([]);
    rememberDemoAccount(storage, { email: 'ana@demo.test', password: 'secreto1', displayName: 'Ana' });
    expect(readDemoAccounts(storage)).toEqual([
      { email: 'ana@demo.test', password: 'secreto1', displayName: 'Ana' },
    ]);
  });

  it('keeps one entry per email, case-insensitively, with the newest details', () => {
    const storage = memoryStorage();
    rememberDemoAccount(storage, { email: 'ana@demo.test', password: 'old', displayName: 'Ana' });
    rememberDemoAccount(storage, { email: 'ANA@demo.test ', password: 'new', displayName: 'Ana Dos' });
    expect(readDemoAccounts(storage)).toEqual([
      { email: 'ANA@demo.test', password: 'new', displayName: 'Ana Dos' },
    ]);
  });

  it('ignores corrupt storage instead of breaking the login screen', () => {
    const storage = memoryStorage();
    storage.setItem('giftscraft.emulatorAccounts.v1', '{not json');
    expect(readDemoAccounts(storage)).toEqual([]);
    storage.setItem('giftscraft.emulatorAccounts.v1', JSON.stringify([{ email: 1 }, null]));
    expect(readDemoAccounts(storage)).toEqual([]);
    expect(readDemoAccounts(null)).toEqual([]);
  });
});
