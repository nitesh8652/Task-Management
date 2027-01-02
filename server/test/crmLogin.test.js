// Needs no database.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import bcrypt from 'bcryptjs';
import { createAuthService } from '../src/business/authService.js';
import { mergePeople } from '../src/business/choresService.js';
import { conflict } from '../src/business/errors.js';
import { createPortfolioService } from '../src/business/portfolioService.js';

const member = { name: 'Diya Shah', email: 'diya@ours.com', password: 'crm-pw' };
function setup(accounts = [{ id: 1, email: 'boss@x.in', active: true }], findByEmail = async (email) => (email === member.email ? member : undefined)) {
  const rows = accounts.map((a) => ({ tokenVersion: 0, role: 'employee', passwordHash: bcrypt.hashSync('own-password', 4), ...a }));
  const created = [];
  const auth = createAuthService({
    secret: 'x'.repeat(40), crmMembers: { findByEmail }, log: { error() {} },
    users: {
      anyExists: async () => rows.length > 0,
      findCredentials: async ({ id, login }) => rows.find((r) => (id ? r.id === id : r.email === login)),
    },
    userService: {
      async insert(input) {
        if (rows.some((r) => r.email === input.email)) throw conflict('taken');
        created.push(input);
        rows.push({ id: rows.length + 1, tokenVersion: 0, active: true, ...input, passwordHash: bcrypt.hashSync(input.password, 4) });
      },
    },
  });
  return { auth, created };
}
const refused = { status: 401 };

test('a CRM email and password log in; the first time creates one employee', async () => {
  const { auth, created } = setup();
  const login = { login: ' Diya@Ours.com ', password: 'crm-pw' };
  const [a, b] = await Promise.all([auth.login(login), auth.login(login)]);
  assert.equal(a.user.id, b.user.id);
  assert.equal(a.user.passwordHash, undefined);
  assert.equal(created.length, 1);
  assert.deepEqual([created[0].name, created[0].role], ['Diya Shah', 'employee']);
  assert.notEqual(created[0].password, 'crm-pw', 'the CRM password is not copied');
  await assert.rejects(auth.login({ ...login, password: 'CRM-PW' }), refused);
  await assert.rejects(auth.changePassword(a.user.id, { currentPassword: 'crm-pw', newPassword: 'another-one' }), /in the CRM/);
});

test('both passwords open an existing account, but not a deactivated one', async () => {
  const { auth, created } = setup([{ id: 1, email: member.email, active: true }]);
  for (const password of ['own-password', 'crm-pw']) assert.equal((await auth.login({ login: member.email, password })).user.id, 1);
  assert.equal(created.length, 0);
  const off = setup([{ id: 1, email: member.email, active: false }]);
  await assert.rejects(off.auth.login({ login: member.email, password: 'crm-pw' }), refused);
});

test('no CRM login without a password there, before setup, or when the CRM fails', async () => {
  await assert.rejects(setup(undefined, async () => ({ ...member, password: '' })).auth.login({ login: member.email, password: '' }), refused);
  await assert.rejects(setup([]).auth.login({ login: member.email, password: 'crm-pw' }), refused);
  const { auth } = setup(undefined, async () => { throw new Error('down'); });
  await assert.rejects(auth.login({ login: member.email, password: 'crm-pw' }), refused);
  assert.equal((await auth.login({ login: 'boss@x.in', password: 'own-password' })).user.id, 1);
});

test('people see only the companies they handle, found by email and never by name', async () => {
  const service = createPortfolioService({
    crm: {
      isConfigured: true,
      borrowers: async () => [{ id: 1, name: 'Alpha', owner: 'Diya  shah' }, { id: 2, name: 'Beta', owner: 'Tanu K' }, { id: 3, name: 'Gamma', owner: null }],
      lenders: async () => [{ id: 1, name: 'Bank', owner: 'Tanu K' }],
      team: async () => [{ name: 'Diya Shah', email: 'Diya@ours.com ' }, { name: 'Tanu K', email: 'tanu@ours.com' }, { name: '', email: 'blank@ours.com' }],
    },
    crmService: { followups: async () => ({ items: [
      { id: 'active-1', kind: 'active', borrowerId: 1, lenderId: 1, company: 'Alpha', lender: 'Bank', owner: 'Tanu K' },
      { id: 'call-1', kind: 'call', company: 'Alpha' },
    ] }) },
  });
  const see = async (actor) => {
    const { member: name, borrowers, lenders } = await service.overview({ role: 'employee', ...actor });
    return { name, borrowers: borrowers.map((b) => b.name), lenders: lenders.map((l) => l.name) };
  };
  assert.deepEqual(await see({ email: 'diya@ours.com' }), { name: 'Diya Shah', borrowers: ['Alpha'], lenders: [] });
  const nobody = { name: null, borrowers: [], lenders: [] };
  assert.deepEqual(await see({ name: 'Diya Shah', email: 'other@x.in' }), nobody);
  assert.deepEqual(await see({ name: 'Diya Shah', email: null }), nobody);
  assert.deepEqual(await see({ email: 'blank@ours.com' }), nobody);
  assert.equal((await see({ role: 'admin', email: null })).borrowers.length, 3);
  const { borrowers: [alpha] } = await service.overview({ role: 'employee', email: 'diya@ours.com' });
  assert.deepEqual(alpha.deals.map((d) => [d.with, d.updatedBy]), [['Bank', 'Tanu K']]);
  const { lenders: [bank] } = await service.overview({ role: 'employee', email: 'tanu@ours.com' });
  assert.equal(bank.deals[0].with, 'Alpha');
});

test('an older account with a similar name does not take the CRM work of the real one', () => {
  const people = mergePeople([{ name: 'Diya Shah', email: 'diya@ours.com' }], [
    { id: 1, name: 'Diya', email: 'diya@old.in' }, { id: 2, name: 'Diya Shah', email: 'diya@ours.com' },
  ]);
  assert.equal(people.find((p) => p.inCrm).user.id, 2);
  assert.equal(people.length, 2);
});
