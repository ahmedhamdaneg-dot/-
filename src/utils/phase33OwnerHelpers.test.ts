import assert from 'node:assert/strict';
import test from 'node:test';
import { SaaSClientRecord } from '../types/marketing';
import { BoundRenewalCodeRecord, ProvisionedClientAccount } from '../types/phase25';
import { CloudUser } from '../types/store';
import {
  applyClientApprovalTransition,
  applySubscriptionDurationChange,
  buildTenantStatusProjection,
  buildTwoStepCredentialWhatsAppMessages,
  cascadeEmailChangeToBoundCodes,
  computeRemainingDaysFromServer,
  isPlatformBrandPollutedByClient,
  PLATFORM_DEFAULT_BRAND_NAME,
  resolveClientApprovalStatus,
  undoLastSubscriptionChange,
  validateUniqueEmailAcrossClients,
  validateUniqueUsernameInTenant,
} from './phase33OwnerHelpers';

const NOW_MS = Date.parse('2026-06-15T10:00:00.000Z');

function makeClient(overrides: Partial<SaaSClientRecord> = {}): SaaSClientRecord {
  return {
    id: 'cli-test-1',
    requestId: 'req-1',
    requestNumber: 'REQ-1001',
    storeName: 'النور',
    contactName: 'أحمد علي',
    phone: '01012345678',
    whatsapp: '01012345678',
    email: 'noor@example.com',
    governorate: 'القاهرة',
    activity: 'تجارة مواد بناء',
    planId: 'monthly',
    planName: 'شهري',
    licensePlan: 'monthly',
    trialDays: 30,
    maxUsers: 5,
    maxBranches: 2,
    startDate: '2026-06-01',
    endDate: '2026-07-01',
    graceDays: 7,
    status: 'active',
    notes: '',
    createdAt: '2026-06-01T08:00:00.000Z',
    ...overrides,
  };
}

test('detects platform brand pollution by client name', () => {
  const clients = [makeClient({ storeName: 'النور' }), makeClient({ id: 'cli-2', storeName: 'المتحدة' })];
  assert.equal(isPlatformBrandPollutedByClient('النور', clients), true);
  assert.equal(isPlatformBrandPollutedByClient('المتحدة', clients), true);
  assert.equal(isPlatformBrandPollutedByClient('', clients), true);
  assert.equal(isPlatformBrandPollutedByClient(PLATFORM_DEFAULT_BRAND_NAME, clients), false);
  assert.equal(isPlatformBrandPollutedByClient('منصة تجارية أخرى', clients), false);
});

test('legacy clients without approvalStatus remain approved while new pending clients stay blocked', () => {
  const legacyClient = makeClient({ approvalStatus: undefined });
  assert.equal(resolveClientApprovalStatus(legacyClient), 'approved');

  const pendingClient = makeClient({ approvalStatus: 'pending' });
  assert.equal(resolveClientApprovalStatus(pendingClient), 'pending');
  assert.equal(buildTenantStatusProjection(pendingClient).approvalStatus, 'pending');

  const blockedClient = makeClient({ approvalStatus: 'blocked', blockedReason: 'مراجعة إدارية' });
  assert.equal(resolveClientApprovalStatus(blockedClient), 'blocked');
  assert.equal(buildTenantStatusProjection(blockedClient).blockedReason, 'مراجعة إدارية');
});

test('approval transition handles from_approval vs from_creation and block/revoke', () => {
  const pending = makeClient({
    approvalStatus: 'pending',
    startDate: '2026-06-01',
    endDate: '2026-06-15',
    trialDays: 14,
  });

  const fromApproval = applyClientApprovalTransition(pending, 'approved', {
    startMode: 'from_approval',
    actor: 'المالك',
    trustedNowMs: NOW_MS,
  });
  assert.equal(fromApproval.updatedClient.approvalStatus, 'approved');
  assert.equal(fromApproval.updatedClient.startDate, '2026-06-15');
  assert.equal(fromApproval.updatedClient.endDate, '2026-06-29');

  const fromCreation = applyClientApprovalTransition(pending, 'approved', {
    startMode: 'from_creation',
    actor: 'المالك',
    trustedNowMs: NOW_MS,
  });
  assert.equal(fromCreation.updatedClient.startDate, '2026-06-01');
  assert.equal(fromCreation.updatedClient.endDate, '2026-06-15');

  const blocked = applyClientApprovalTransition(fromApproval.updatedClient, 'blocked', {
    reason: 'عدم سداد',
    actor: 'المالك',
    trustedNowMs: NOW_MS,
  });
  assert.equal(blocked.updatedClient.approvalStatus, 'blocked');
  assert.equal(blocked.updatedClient.status, 'suspended');
  assert.equal(blocked.updatedClient.blockedReason, 'عدم سداد');
});

test('duration extend, reduce to past date, and undo restore exact prior state', () => {
  const cli = makeClient({ startDate: '2026-06-01', endDate: '2026-07-01', licensePlan: 'monthly', graceDays: 7 });

  assert.equal(computeRemainingDaysFromServer('2026-07-01', 'monthly', NOW_MS), 16);
  assert.equal(computeRemainingDaysFromServer('2099-12-31', 'lifetime', NOW_MS), null);

  const extended = applySubscriptionDurationChange(cli, {
    mode: 'extend_days',
    daysDelta: 30,
    reason: 'تجديد شهري',
    actor: 'المالك',
    trustedNowMs: NOW_MS,
  });
  assert.equal(extended.ok, true);
  assert.equal(extended.updatedClient?.endDate, '2026-07-31');
  assert.equal(extended.historyEntry?.previousEndDate, '2026-07-01');

  const undone = undoLastSubscriptionChange(
    extended.updatedClient!,
    extended.historyEntry!.id,
    'المالك',
    NOW_MS + 1000
  );
  assert.equal(undone.ok, true);
  assert.equal(undone.updatedClient?.endDate, '2026-07-01');
  assert.equal(undone.updatedClient?.licensePlan, 'monthly');

  const reducedPast = applySubscriptionDurationChange(cli, {
    mode: 'set_end_date',
    targetEndDate: '2026-06-01',
    reason: 'إنهاء مبكر',
    actor: 'المالك',
    trustedNowMs: NOW_MS,
  });
  assert.equal(reducedPast.ok, true);
  assert.equal(reducedPast.locksSubscriptionNow, true);
  assert.equal(reducedPast.updatedClient?.endDate, '2026-06-01');
});

test('validates username uniqueness within tenant and email uniqueness across clients', () => {
  const accounts: ProvisionedClientAccount[] = [
    {
      id: 'acc-1',
      tenantId: 'cli-test-1',
      fullName: 'مدير النور',
      username: 'manager1',
      email: 'noor@example.com',
      role: 'admin',
      tempPasswordSalt: 'salt-1',
      tempPasswordHash: 'hash-1',
      tempPasswordIterations: 100000,
      mustChangePassword: false,
      active: true,
      sessionVersion: 1,
      createdAt: '2026-06-01T00:00:00.000Z',
      createdBy: 'owner',
    },
    {
      id: 'acc-2',
      tenantId: 'cli-2',
      fullName: 'مدير المتحدة',
      username: 'manager1',
      email: 'united@example.com',
      role: 'admin',
      tempPasswordSalt: 'salt-2',
      tempPasswordHash: 'hash-2',
      tempPasswordIterations: 100000,
      mustChangePassword: false,
      active: true,
      sessionVersion: 1,
      createdAt: '2026-06-01T00:00:00.000Z',
      createdBy: 'owner',
    },
  ];
  const cloudUsers: CloudUser[] = [
    {
      uid: 'u-emp-1',
      tenantId: 'cli-test-1',
      fullName: 'موظف كاشير',
      username: 'cashier1',
      email: 'cashier1@example.com',
      role: 'cashier',
      active: true,
      createdAt: '2026-06-01T00:00:00.000Z',
    } as CloudUser,
  ];
  const clients = [
    makeClient({ id: 'cli-test-1', email: 'noor@example.com' }),
    makeClient({ id: 'cli-2', storeName: 'المتحدة', email: 'united@example.com' }),
  ];

  // Duplicate inside same tenant is rejected
  assert.equal(
    validateUniqueUsernameInTenant({
      username: 'cashier1',
      tenantId: 'cli-test-1',
      currentId: 'acc-1',
      provisionedAccounts: accounts,
      cloudUsers,
    }).ok,
    false
  );
  // Same username in another tenant is allowed
  assert.equal(
    validateUniqueUsernameInTenant({
      username: 'manager1',
      tenantId: 'cli-3',
      currentId: 'acc-new',
      provisionedAccounts: accounts,
      cloudUsers,
    }).ok,
    true
  );

  // Email belonging to another client is rejected
  assert.equal(
    validateUniqueEmailAcrossClients({
      email: 'united@example.com',
      currentClientId: 'cli-test-1',
      currentAccountId: 'acc-1',
      allClients: clients,
      provisionedAccounts: accounts,
      cloudUsers,
    }).ok,
    false
  );
  assert.equal(
    validateUniqueEmailAcrossClients({
      email: 'new-noor@example.com',
      currentClientId: 'cli-test-1',
      currentAccountId: 'acc-1',
      allClients: clients,
      provisionedAccounts: accounts,
      cloudUsers,
    }).ok,
    true
  );
});

test('cascades email change only to unused bound renewal codes of same tenant', () => {
  const codes = [
    { id: 'c1', tenantId: 'cli-1', status: 'generated', boundEmail: 'old@example.com' },
    { id: 'c2', tenantId: 'cli-1', status: 'used', boundEmail: 'old@example.com' },
    { id: 'c3', tenantId: 'cli-2', status: 'generated', boundEmail: 'old@example.com' },
  ] as BoundRenewalCodeRecord[];

  const res = cascadeEmailChangeToBoundCodes(codes, 'cli-1', 'old@example.com', 'new@example.com');
  assert.equal(res.changedCount, 1);
  assert.equal(res.updatedCodes[0].boundEmail, 'new@example.com');
  assert.equal(res.updatedCodes[1].boundEmail, 'old@example.com');
  assert.equal(res.updatedCodes[2].boundEmail, 'old@example.com');
});

test('generates two separate WhatsApp messages for temp password reset', () => {
  const msgs = buildTwoStepCredentialWhatsAppMessages({
    storeName: 'النور',
    shopUrl: 'https://example.com/?shop=cli-1',
    username: 'noor_admin',
    email: 'noor@example.com',
    tempPassword: 'Tmp!9284-Ab',
    phone: '01012345678',
  });
  assert.ok(msgs.messageOne.includes('noor_admin'));
  assert.ok(!msgs.messageOne.includes('Tmp!9284-Ab'));
  assert.ok(msgs.messageTwo.includes('Tmp!9284-Ab'));
  assert.ok(msgs.hrefOne.startsWith('https://wa.me/'));
  assert.ok(msgs.hrefTwo.startsWith('https://wa.me/'));
});
