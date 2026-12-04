import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createMenuMediaStorage,
  menuMediaStorageProvider,
  readMenuMediaR2Config,
} from './menu-media-storage';

const R2_ENV = {
  MENU_MEDIA_STORAGE: 'r2',
  R2_ENDPOINT: 'https://acc.r2.cloudflarestorage.com',
  R2_ACCESS_KEY_ID: 'k',
  R2_SECRET_ACCESS_KEY: 's',
  R2_BUCKET: 'mesa-menu-media',
  R2_PUBLIC_BASE_URL: 'https://media.farvoo.com/',
};

const fakeAdmin = {} as SupabaseClient;

describe('menuMediaStorageProvider', () => {
  it('defaults to supabase (store machines / local never set it)', () => {
    assert.equal(menuMediaStorageProvider({}), 'supabase');
    assert.equal(menuMediaStorageProvider({ MENU_MEDIA_STORAGE: ' Supabase ' }), 'supabase');
  });

  it('selects r2 and rejects typos loudly', () => {
    assert.equal(menuMediaStorageProvider({ MENU_MEDIA_STORAGE: 'R2' }), 'r2');
    assert.throws(() => menuMediaStorageProvider({ MENU_MEDIA_STORAGE: 's3' }), /menu_media_storage_invalid/);
  });
});

describe('readMenuMediaR2Config', () => {
  it('names every missing variable', () => {
    assert.throws(
      () => readMenuMediaR2Config({ R2_ENDPOINT: 'x' }),
      /menu_media_r2_env_missing:R2_ACCESS_KEY_ID,R2_SECRET_ACCESS_KEY,R2_BUCKET,R2_PUBLIC_BASE_URL/,
    );
  });

  it('trims the public base', () => {
    assert.equal(readMenuMediaR2Config(R2_ENV).publicBase, 'https://media.farvoo.com');
  });
});

describe('createMenuMediaStorage', () => {
  it('R2 adapter writes and reads CDN refs, still reads legacy Supabase refs', () => {
    const storage = createMenuMediaStorage({ admin: fakeAdmin, env: R2_ENV });
    assert.equal(storage.provider, 'r2');
    assert.equal(storage.publicRef('r/i/a.jpg'), 'https://media.farvoo.com/r/i/a.jpg');
    assert.equal(storage.keyFromPublicRef('https://media.farvoo.com/r/i/a.jpg'), 'r/i/a.jpg');
    assert.equal(storage.keyFromPublicRef('/storage/v1/object/public/menu-images/r/a.jpg'), 'r/a.jpg');
  });

  it('Supabase adapter formats refs with the injected shape', () => {
    const storage = createMenuMediaStorage({
      admin: fakeAdmin,
      env: {},
      supabasePublicRef: { sameOrigin: true, publishedOrigin: '' },
    });
    assert.equal(storage.provider, 'supabase');
    assert.equal(storage.publicRef('r/a.jpg'), '/storage/v1/object/public/menu-images/r/a.jpg');
    assert.equal(storage.keyFromPublicRef('https://media.farvoo.com/r/a.jpg'), null);
  });

  it('Supabase adapter refuses publicRef without a ref shape', () => {
    const storage = createMenuMediaStorage({ admin: fakeAdmin, env: {} });
    assert.throws(() => storage.publicRef('r/a.jpg'), /menu_media_public_ref_unconfigured/);
  });
});
