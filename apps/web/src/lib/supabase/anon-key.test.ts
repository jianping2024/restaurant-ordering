import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { buildSupabaseAnonKeyScript, getSupabaseAnonKey } from './anon-key.ts';

const NAME = 'NEXT_PUBLIC_SUPABASE_ANON_KEY';
const original = process.env[NAME];

afterEach(() => {
  if (original === undefined) delete process.env[NAME];
  else process.env[NAME] = original;
  Reflect.deleteProperty(globalThis, 'window');
});

describe('anon-key', () => {
  it('server reads the environment on every call', () => {
    process.env[NAME] = 'store-a';
    assert.equal(getSupabaseAnonKey(), 'store-a');
    process.env[NAME] = 'store-b';
    assert.equal(getSupabaseAnonKey(), 'store-b');
  });

  it('browser gets the key the page carries, not its own environment', () => {
    process.env[NAME] = 'store-key';
    const script = buildSupabaseAnonKeyScript();
    process.env[NAME] = 'baked-key';
    const window: Record<string, string> = {};
    new Function('window', script)(window);
    Object.assign(globalThis, { window });
    assert.equal(getSupabaseAnonKey(), 'store-key');
  });

  it('cannot break out of the script tag', () => {
    process.env[NAME] = '</script><b>';
    assert.equal(buildSupabaseAnonKeyScript().includes('<'), false);
  });

  it('fails loudly when missing', () => {
    delete process.env[NAME];
    assert.throws(() => getSupabaseAnonKey(), /is not set/);
  });
});
