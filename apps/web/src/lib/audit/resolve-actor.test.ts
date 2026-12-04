import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  loadStaffAuditActor,
  resolveStaffOperatorDisplayName,
  usernameFromEmail,
} from '@/lib/audit/resolve-actor';

describe('resolveStaffOperatorDisplayName', () => {
  it('prefers display_name over login_name', () => {
    assert.equal(
      resolveStaffOperatorDisplayName({
        login_name: 'qiantai1',
        display_name: '前台',
      }),
      '前台',
    );
  });

  it('uses login_name when display_name empty', () => {
    assert.equal(
      resolveStaffOperatorDisplayName({
        login_name: 'qiantai1',
        display_name: '  ',
      }),
      'qiantai1',
    );
  });

  it('uses display_name when login_name empty', () => {
    assert.equal(
      resolveStaffOperatorDisplayName({
        login_name: '  ',
        display_name: 'Kitchen UAT',
      }),
      'Kitchen UAT',
    );
  });

  it('does not fall back to a role-like blank — empty string', () => {
    assert.equal(
      resolveStaffOperatorDisplayName({
        login_name: null,
        display_name: null,
      }),
      '',
    );
  });
});

describe('loadStaffAuditActor', () => {
  it('uses fallbackEmail without calling auth.admin.getUserById when no staff row exists', async () => {
    let getUserByIdCalls = 0;
    const admin = {
      from() {
        return {
          select() {
            return this;
          },
          eq() {
            return this;
          },
          async maybeSingle() {
            return { data: null, error: null };
          },
        };
      },
      auth: {
        admin: {
          async getUserById() {
            getUserByIdCalls += 1;
            return { data: { user: { email: 'never@example.com' } } };
          },
        },
      },
    } as unknown as SupabaseClient;

    const actor = await loadStaffAuditActor(admin, {
      restaurantId: 'rest-1',
      userId: 'user-1',
      role: 'owner',
      fallbackEmail: 'luckytea@gmail.com',
    });

    assert.equal(getUserByIdCalls, 0);
    assert.deepEqual(actor, { kind: 'owner', userId: 'user-1', displayName: 'luckytea' });
    assert.equal(usernameFromEmail('luckytea@gmail.com'), 'luckytea');
  });
});
