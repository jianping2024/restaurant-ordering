import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

// `server-only` only resolves inside Next.
const loader = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown };
const load = loader._load;
loader._load = (request, ...rest) =>
  request === 'server-only' ? {} : load.call(Module, request, ...rest);
const { loadPlatformLicenseConfig, persistPlatformLicenseConfig, storeCustomerKey } =
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('./license-platform-config') as typeof import('./license-platform-config');

const TRIO = { platformUrl: 'https://ops.example.com', checkinCredential: 'cred', leaseSecret: 'lease' };

describe('customer key in platform.json', () => {
  const previous = process.env.MESA_LICENSE_CONFIG_PATH;
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mesa-license-'));
    file = path.join(dir, 'platform.json');
    process.env.MESA_LICENSE_CONFIG_PATH = file;
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    if (previous === undefined) delete process.env.MESA_LICENSE_CONFIG_PATH;
    else process.env.MESA_LICENSE_CONFIG_PATH = previous;
  });

  it('an old file works without a key; a check-in adds it and keeps the licence values', () => {
    fs.writeFileSync(file, JSON.stringify(TRIO));
    assert.deepEqual(loadPlatformLicenseConfig(), TRIO);
    storeCustomerKey('key-1');
    assert.deepEqual(loadPlatformLicenseConfig(), { ...TRIO, customerKey: 'key-1' });
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.deepEqual(fs.readdirSync(dir), ['platform.json']);
  });

  it('an unclaimed store does not get a file from a key', () => {
    storeCustomerKey('key-1');
    assert.equal(fs.existsSync(file), false);
  });

  it('a claim without a key stays valid', () => {
    persistPlatformLicenseConfig(TRIO);
    assert.deepEqual(loadPlatformLicenseConfig(), TRIO);
  });
});
