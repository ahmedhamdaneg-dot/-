import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyUserUiPreferencesToDocument,
  buildScopedStorageKey,
  buildUserScopedStorageKey,
  clearLegacyUnscopedSessionKeys,
  LEGACY_UNSCOPED_SESSION_KEYS,
  normalizeUserUiPreferences,
  readScopedItem,
  removeScopedItem,
  StorageLike,
  writeScopedItem,
} from './scopedStorage';

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();

  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }

  get length(): number {
    return this.map.size;
  }
}

describe('Phase 46: strict tenant & user scoped storage isolation', () => {
  it('generates distinct keys for Client A and Client B and per user uid', () => {
    const a1 = buildScopedStorageKey('almakhzan_ui_dark', 'cli_a', 'uid_a1');
    const a2 = buildScopedStorageKey('almakhzan_ui_dark', 'cli_a', 'uid_a2');
    const b1 = buildScopedStorageKey('almakhzan_ui_dark', 'cli_b', 'uid_b1');

    assert.notEqual(a1, a2);
    assert.notEqual(a1, b1);
    assert.notEqual(a2, b1);
    assert.match(a1, /__t_cli_a__u_uid_a1$/);
    assert.match(b1, /__t_cli_b__u_uid_b1$/);
  });

  it('sanitizes unsafe characters in tenantId/uid segments', () => {
    const key = buildScopedStorageKey('almakhzan_ui_prefs', 'cli a/../../x', 'u:1?2');
    assert.equal(key, 'almakhzan_ui_prefs__t_cli_a_______x__u_u_1_2');
  });

  it('isolates Client A and Client B preferences on the same browser storage', () => {
    const storage = new MemoryStorage();
    assert.equal(writeScopedItem('almakhzan_ui_dark', '1', 'cli_a', 'uid_a', { storage }), true);
    assert.equal(
      writeScopedItem(
        'almakhzan_ui_prefs',
        JSON.stringify({ language: 'en', fontFamily: 'Tajawal', appScale: 1.1 }),
        'cli_a',
        'uid_a',
        { storage }
      ),
      true
    );

    assert.equal(readScopedItem('almakhzan_ui_dark', 'cli_a', 'uid_a', storage), '1');
    assert.equal(readScopedItem('almakhzan_ui_dark', 'cli_b', 'uid_b', storage), null);
    assert.equal(readScopedItem('almakhzan_ui_prefs', 'cli_b', 'uid_b', storage), null);

    // Deleting Client A preference does not affect Client B
    writeScopedItem('almakhzan_ui_dark', '0', 'cli_b', 'uid_b', { storage });
    removeScopedItem('almakhzan_ui_dark', 'cli_a', 'uid_a', storage);
    assert.equal(readScopedItem('almakhzan_ui_dark', 'cli_a', 'uid_a', storage), null);
    assert.equal(readScopedItem('almakhzan_ui_dark', 'cli_b', 'uid_b', storage), '0');
  });

  it('returns null / no-ops safely when tenantId is missing', () => {
    const storage = new MemoryStorage();
    assert.equal(writeScopedItem('almakhzan_ui_dark', '1', null, 'uid_a', { storage }), false);
    assert.equal(readScopedItem('almakhzan_ui_dark', '', 'uid_a', storage), null);
    assert.equal(storage.length, 0);
  });

  it('blocks ALL writes in Preview / View-As (impersonation) mode', () => {
    const storage = new MemoryStorage();
    const writtenDark = writeScopedItem('almakhzan_ui_dark', '1', 'cli_a', 'owner_uid', {
      isPreview: true,
      storage,
    });
    const writtenPrefs = writeScopedItem(
      'almakhzan_ui_prefs',
      JSON.stringify({ language: 'en', fontFamily: 'Amiri', appScale: 1.2 }),
      'cli_b',
      'owner_uid',
      { isPreview: true, storage }
    );
    assert.equal(writtenDark, false);
    assert.equal(writtenPrefs, false);
    assert.equal(storage.length, 0);
    assert.equal(readScopedItem('almakhzan_ui_dark', 'cli_a', 'owner_uid', storage), null);
    assert.equal(readScopedItem('almakhzan_ui_prefs', 'cli_b', 'owner_uid', storage), null);
  });

  it('clears legacy unscoped session keys without touching scoped client keys', () => {
    const storage = new MemoryStorage();
    for (const legacyKey of LEGACY_UNSCOPED_SESSION_KEYS) {
      storage.setItem(legacyKey, 'stale-value');
    }
    writeScopedItem('almakhzan_ui_dark', '1', 'cli_a', 'uid_a', { storage });
    writeScopedItem('almakhzan_ui_dark', '0', 'cli_b', 'uid_b', { storage });

    clearLegacyUnscopedSessionKeys(storage);

    for (const legacyKey of LEGACY_UNSCOPED_SESSION_KEYS) {
      assert.equal(storage.getItem(legacyKey), null);
    }
    assert.equal(readScopedItem('almakhzan_ui_dark', 'cli_a', 'uid_a', storage), '1');
    assert.equal(readScopedItem('almakhzan_ui_dark', 'cli_b', 'uid_b', storage), '0');
  });

  it('scopes user-level owner dashboard keys (LOCAL_PREFS_KEY & COL_PREFS_STORAGE_KEY) by uid', () => {
    const prefsA = buildUserScopedStorageKey('almakhzan_owner_dashboard_prefs_v1', 'owner_1');
    const prefsB = buildUserScopedStorageKey('almakhzan_owner_dashboard_prefs_v1', 'owner_2');
    assert.notEqual(prefsA, prefsB);
    assert.match(prefsA, /__u_owner_1$/);

    const colsA = buildUserScopedStorageKey('almakhzan_owner_unified_clients_cols_v1', 'owner_1');
    const colsB = buildUserScopedStorageKey('almakhzan_owner_unified_clients_cols_v1', 'owner_2');
    assert.notEqual(colsA, colsB);
    assert.match(colsB, /__u_owner_2$/);
  });

  it('normalizes user UI preferences safely and falls back to defaults when missing/invalid', () => {
    const defaults = normalizeUserUiPreferences(null);
    assert.equal(defaults.language, 'ar');
    assert.equal(defaults.fontFamily, 'Cairo');
    assert.equal(defaults.appScale, 1);

    const custom = normalizeUserUiPreferences({
      darkMode: true,
      language: 'en',
      fontFamily: 'Tajawal',
      appScale: 1.2,
    });
    assert.equal(custom.darkMode, true);
    assert.equal(custom.language, 'en');
    assert.equal(custom.fontFamily, 'Tajawal');
    assert.equal(custom.appScale, 1.2);

    const sanitized = normalizeUserUiPreferences({
      language: 'fr' as unknown as 'ar',
      fontFamily: 'Comic Sans' as unknown as 'Cairo',
      appScale: 99 as unknown as 1,
    });
    assert.equal(sanitized.language, 'ar');
    assert.equal(sanitized.fontFamily, 'Cairo');
    assert.equal(sanitized.appScale, 1.5);

    // Safe no-op in Node (no document)
    assert.doesNotThrow(() => applyUserUiPreferencesToDocument(custom));
  });
});
