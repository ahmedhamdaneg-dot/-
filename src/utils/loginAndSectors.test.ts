import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_BUSINESS_SECTORS,
  DEFAULT_FEATURE_HIGHLIGHTS,
  deriveGreetingFirstName,
  formatCountdownMMSS,
  getBusinessActivityPreset,
  getLockoutRemainingSeconds,
  isUsernameUniqueInTenant,
  migrateLegacyStoreSubtitle,
  normalizeBusinessSectors,
  normalizeUsername,
  orderSectorsForActivity,
  recordLoginFailure,
  resolveEmailFromUsername,
  sanitizeKnownDeviceProfile,
  UNIFORM_LOGIN_ERROR,
  UNIVERSAL_STORE_SUBTITLE,
  validateUsernameFormat,
} from './loginAndSectors';

test('default business sectors contain exactly 12 universal retail sectors', () => {
  assert.equal(DEFAULT_BUSINESS_SECTORS.length, 12);
  const labels = DEFAULT_BUSINESS_SECTORS.map((s) => s.label);
  assert.ok(labels.includes('مواد البناء والسباكة والكهرباء'));
  assert.ok(labels.includes('الصيدليات والمستلزمات الطبية'));
  assert.ok(labels.includes('الملابس والأحذية'));
  assert.ok(labels.includes('مستحضرات التجميل والعطور'));
  assert.equal(DEFAULT_FEATURE_HIGHLIGHTS.length, 3);
});

test('legacy construction subtitle migrates to universal subtitle', () => {
  assert.equal(
    migrateLegacyStoreSubtitle('لمستلزمات البناء والتشييد والعدد الصناعية'),
    UNIVERSAL_STORE_SUBTITLE
  );
  assert.equal(migrateLegacyStoreSubtitle(''), UNIVERSAL_STORE_SUBTITLE);
  assert.equal(
    migrateLegacyStoreSubtitle('صيدلية النور الحديثة'),
    'صيدلية النور الحديثة'
  );
});

test('activity presets reorder relevant sectors first without mutating source', () => {
  const ordered = orderSectorsForActivity(DEFAULT_BUSINESS_SECTORS, 'pharmacy');
  assert.equal(ordered[0].id, 'pharmacy');
  assert.equal(DEFAULT_BUSINESS_SECTORS[0].id, 'building');
  const preset = getBusinessActivityPreset('clothing');
  assert.ok(preset.recommendedFields.includes('المقاسات'));
});

test('normalizeBusinessSectors sanitizes invalid entries and ensures unique ids', () => {
  const normalized = normalizeBusinessSectors([
    { id: 'dup', label: 'قطاع أول', icon: 'cart' },
    { id: 'dup', label: 'قطاع ثاني', icon: 'invalid_icon' },
    { id: 'empty', label: '   ', icon: 'store' },
  ]);
  assert.equal(normalized.length, 2);
  assert.notEqual(normalized[0].id, normalized[1].id);
  assert.equal(normalized[1].icon, 'store');
});

test('lockout triggers after 5 failed attempts and counts down until expiry', () => {
  const t0 = 1_700_000_000_000;
  let state = { failedAttempts: 0, lockedUntilMs: null as number | null };
  for (let i = 1; i <= 4; i += 1) {
    state = recordLoginFailure(state, t0 + i * 1000, 5, 5);
    assert.equal(state.failedAttempts, i);
    assert.equal(getLockoutRemainingSeconds(state, t0 + i * 1000), 0);
  }
  state = recordLoginFailure(state, t0 + 5000, 5, 5);
  assert.equal(state.failedAttempts, 5);
  assert.equal(getLockoutRemainingSeconds(state, t0 + 5000), 300);
  assert.equal(formatCountdownMMSS(300), '05:00');
  assert.equal(formatCountdownMMSS(65), '01:05');
  assert.equal(getLockoutRemainingSeconds(state, t0 + 5000 + 301_000), 0);

  // Subsequent failure after lockout expires resets counter to 1
  const afterExpiry = recordLoginFailure(state, t0 + 5000 + 301_000, 5, 5);
  assert.equal(afterExpiry.failedAttempts, 1);
  assert.equal(afterExpiry.lockedUntilMs, null);
});

test('known device profile NEVER persists password field', () => {
  const clean = sanitizeKnownDeviceProfile({
    username: 'Ahmed.Ali',
    displayName: 'أحمد علي',
    email: 'Ahmed@Example.com',
    deviceId: 'dev-1',
    password: 'SuperSecretPassword123!',
  });
  assert.ok(clean);
  assert.equal(clean?.username, 'ahmed.ali');
  assert.equal(clean?.email, 'ahmed@example.com');
  assert.equal('password' in (clean as unknown as Record<string, unknown>), false);
  assert.equal(deriveGreetingFirstName(clean?.displayName, clean?.username), 'أحمد');
});

test('username normalization, validation, uniqueness, and email resolution', () => {
  assert.equal(normalizeUsername('  Ahmed.K  '), 'ahmed.k');
  assert.equal(validateUsernameFormat('ab').ok, false);
  assert.equal(validateUsernameFormat('ahmed ali').ok, true); // whitespace removed
  assert.equal(validateUsernameFormat('أحمد').ok, false);
  assert.equal(validateUsernameFormat('ahmed_1').ok, true);

  const users = [
    { uid: 'u1', email: 'ahmed@store.com', username: 'ahmed' },
    { uid: 'u2', email: 'sara@store.com', username: 'sara.m' },
  ];
  const invites = [
    { inviteId: 'i1', email: 'omar@store.com', username: 'omar' },
  ];

  assert.equal(isUsernameUniqueInTenant('ahmed', users, invites), false);
  assert.equal(isUsernameUniqueInTenant('ahmed', users, invites, 'u1'), true);
  assert.equal(isUsernameUniqueInTenant('omar', users, invites), false);
  assert.equal(isUsernameUniqueInTenant('newuser', users, invites), true);

  const known = sanitizeKnownDeviceProfile({
    username: 'mona',
    displayName: 'منى',
    email: 'mona@store.com',
    deviceId: 'd1',
  });
  assert.equal(resolveEmailFromUsername('mona', known, users, invites), 'mona@store.com');
  assert.equal(resolveEmailFromUsername('sara.m', known, users, invites), 'sara@store.com');
  assert.equal(resolveEmailFromUsername('omar', known, users, invites), 'omar@store.com');
  assert.equal(resolveEmailFromUsername('direct@mail.com', known, users, invites), 'direct@mail.com');
  assert.equal(resolveEmailFromUsername('unknown', known, users, invites), null);
  assert.equal(UNIFORM_LOGIN_ERROR, 'بيانات الدخول غير صحيحة');
});
