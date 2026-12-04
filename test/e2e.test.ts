import { authenticator } from 'otplib';
import { describe, expect, it } from 'vitest';
import {
  aad,
  changeMasterPassword,
  createAccount,
  decryptJSON,
  deriveLogin,
  encryptBytes,
  encryptJSON,
  generateKeyPair,
  importPrivateKey,
  newSharedKey,
  seal,
  unlockAccount,
  unseal,
  unwrapSharedKey,
  wrapSharedKey,
  decryptBytes,
  createRecoveryKit,
  exportUserKeyRaw,
  openRecovery,
  protectUserKey,
  recoveryAuthFor,
  type KdfParams,
  type SharedKey,
  type PrivateKey,
} from '../src/core/index.js';

const BASE = process.env.E2E_URL;
const FAST: KdfParams = { alg: 'argon2id', memoryKiB: 19456, iterations: 2, parallelism: 1 };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(method: string, path: string, body?: unknown, token?: string): Promise<{ status: number; json: any }> {
  const res = await rawCall(method, path, body, token);
  if (res.status !== 429) return res;
  await sleep(61_000);
  return rawCall(method, path, body, token);
}

async function rawCall(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as any };
}

interface User {
  userId: string;
  email: string;
  password: string;
  publicKey: string;
  privateKey: PrivateKey;
  token: string;
  orgId: string;
  totpSecret: string;
}

async function registerUser(name: string): Promise<User> {
  const email = `${name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.com`;
  const password = `${name} master password`;
  const acc = await createAccount(password, FAST);
  const userId = crypto.randomUUID();
  const orgId = crypto.randomUUID();
  const orgKey = await newSharedKey();
  const reg = await call('POST', '/api/auth/register', {
    userId,
    email,
    salt: acc.salt,
    kdf: acc.kdf,
    authHash: acc.authHash,
    protectedKey: acc.protectedKey,
    publicKey: acc.publicKey,
    protectedPrivateKey: acc.protectedPrivateKey,
    org: { id: orgId, name: `${name} studio`, orgKey: await wrapSharedKey(orgKey, acc.publicKey, aad.orgKey(orgId, userId)) },
  });
  expect(reg.status).toBe(201);

  const pre = await call('POST', '/api/auth/prelogin', { email });
  const keys = await deriveLogin(password, pre.json.salt, pre.json.kdf);
  const login = await call('POST', '/api/auth/login', { email, authHash: keys.authHash });
  expect(login.status).toBe(200);
  const { privateKey } = await unlockAccount(keys.encKey, login.json.protectedKey, login.json.protectedPrivateKey);
  const token = login.json.token;

  const setup = await call('POST', '/api/2fa/setup', {}, token);
  expect((await call('POST', '/api/2fa/enable', { code: authenticator.generate(setup.json.secret) }, token)).status).toBe(200);

  return { userId, email, password, publicKey: acc.publicKey, privateKey, token, orgId, totpSecret: setup.json.secret };
}

async function orgKeyOf(u: User, orgId: string): Promise<SharedKey> {
  const orgs = await call('GET', '/api/orgs', undefined, u.token);
  const org = orgs.json.find((o: any) => o.id === orgId);
  return unwrapSharedKey(u.privateKey, org.orgKey, aad.orgKey(orgId, u.userId));
}

describe.skipIf(!BASE)('e2e: команда, проекты, доступы', () => {
  it('полный сценарий студии', async () => {
    const owner = await registerUser('owner');
    const orgKey = await orgKeyOf(owner, owner.orgId);

    const fresh = await createAccount('no-2fa user pw', FAST);
    const noTfaId = crypto.randomUUID();
    const noTfaOrg = crypto.randomUUID();
    const noTfaEmail = `no2fa-${Date.now()}@example.com`;
    await call('POST', '/api/auth/register', {
      userId: noTfaId,
      email: noTfaEmail,
      salt: fresh.salt,
      kdf: fresh.kdf,
      authHash: fresh.authHash,
      protectedKey: fresh.protectedKey,
      publicKey: fresh.publicKey,
      protectedPrivateKey: fresh.protectedPrivateKey,
      org: { id: noTfaOrg, name: 'x', orgKey: await wrapSharedKey(await newSharedKey(), fresh.publicKey, aad.orgKey(noTfaOrg, noTfaId)) },
    });
    const noTfaLogin = await call('POST', '/api/auth/login', { email: noTfaEmail, authHash: fresh.authHash });
    const noTfaToken = noTfaLogin.json.token;
    expect((await call('GET', `/api/orgs/${noTfaOrg}/tree`, undefined, noTfaToken)).status).toBe(200);
    expect((await call('PATCH', `/api/orgs/${noTfaOrg}`, { require2fa: true }, noTfaToken)).status).toBe(200);
    expect((await call('GET', `/api/orgs/${noTfaOrg}/tree`, undefined, noTfaToken)).json.error).toBe('twofa_required');

    const clientId = crypto.randomUUID();
    await call(
      'POST',
      `/api/orgs/${owner.orgId}/clients`,
      { id: clientId, data: await encryptJSON(orgKey.key, { name: 'ООО Ромашка' }, aad.client(clientId)) },
      owner.token,
    );

    const projectId = crypto.randomUUID();
    const projectKey = await newSharedKey();
    const created = await call(
      'POST',
      `/api/orgs/${owner.orgId}/projects`,
      {
        id: projectId,
        clientId,
        data: await encryptJSON(orgKey.key, { name: 'Сайт' }, aad.project(projectId)),
        keys: [{ userId: owner.userId, wrappedKey: await wrapSharedKey(projectKey, owner.publicKey, aad.projectKey(projectId, owner.userId)) }],
      },
      owner.token,
    );
    expect(created.status).toBe(201);

    const looseId = crypto.randomUUID();
    const looseKey = await newSharedKey();
    expect(
      (
        await call(
          'POST',
          `/api/orgs/${owner.orgId}/projects`,
          {
            id: looseId,
            clientId: null,
            data: await encryptJSON(orgKey.key, { name: 'Без группы' }, aad.project(looseId)),
            keys: [{ userId: owner.userId, wrappedKey: await wrapSharedKey(looseKey, owner.publicKey, aad.projectKey(looseId, owner.userId)) }],
          },
          owner.token,
        )
      ).status,
    ).toBe(201);
    const tempGroup = crypto.randomUUID();
    await call(
      'POST',
      `/api/orgs/${owner.orgId}/clients`,
      { id: tempGroup, data: await encryptJSON(orgKey.key, { name: 'Временная' }, aad.client(tempGroup)) },
      owner.token,
    );
    const data2 = await encryptJSON(orgKey.key, { name: 'Без группы' }, aad.project(looseId));
    expect((await call('PUT', `/api/projects/${looseId}`, { data: data2, clientId: tempGroup }, owner.token)).status).toBe(200);
    expect((await call('DELETE', `/api/clients/${tempGroup}`, undefined, owner.token)).status).toBe(200);
    const afterDelete = await call('GET', `/api/orgs/${owner.orgId}/tree`, undefined, owner.token);
    expect(afterDelete.json.projects.find((p: any) => p.id === looseId).clientId).toBeNull();
    expect(afterDelete.json.projects).toHaveLength(2);

    const itemId = crypto.randomUUID();
    await call(
      'POST',
      `/api/projects/${projectId}/items`,
      {
        id: itemId,
        meta: await encryptJSON(projectKey.key, { type: 'hosting', name: 'Хостинг', fields: { username: 'admin' } }, aad.itemMeta(itemId)),
        secret: await encryptJSON(projectKey.key, { fields: { password: 'hunter2' }, notes: '' }, aad.itemSecret(itemId)),
      },
      owner.token,
    );

    const roles = await call('GET', `/api/orgs/${owner.orgId}/roles`, undefined, owner.token);
    const memberRole = roles.json.find((r: any) => r.preset === 'member');
    expect(memberRole).toBeTruthy();
    expect(roles.json.find((r: any) => r.preset === 'manager').perms).toContain('access.manage');

    const member = await registerUser('member');
    const found = await call('POST', `/api/orgs/${owner.orgId}/lookup`, { email: member.email }, owner.token);
    expect(found.json).toMatchObject({ registered: true, userId: member.userId, publicKey: member.publicKey });
    expect(
      (
        await call(
          'POST',
          `/api/orgs/${owner.orgId}/members`,
          {
            userId: member.userId,
            roleId: memberRole.id,
            orgKey: await wrapSharedKey(orgKey, member.publicKey, aad.orgKey(owner.orgId, member.userId)),
          },
          owner.token,
        )
      ).status,
    ).toBe(200);
    const memberOrgKey = await orgKeyOf(member, owner.orgId);
    const memberOrgs = await call('GET', '/api/orgs', undefined, member.token);
    expect(memberOrgs.json.find((o: any) => o.id === owner.orgId)).toMatchObject({ status: 'active', role: 'member', perms: [] });

    const openTree = await call('GET', `/api/orgs/${owner.orgId}/tree`, undefined, member.token);
    expect(openTree.json.projects).toHaveLength(2);
    expect(openTree.json.projects.every((p: any) => p.perms.join() === 'view')).toBe(true);
    expect(openTree.json.clients).toHaveLength(1);
    expect((await call('GET', `/api/projects/${projectId}/items`, undefined, member.token)).json.error).toBe('no_project_access');
    expect(
      (await call('PUT', `/api/orgs/${owner.orgId}/restricted`, { targetKind: 'client', targetId: clientId, restricted: true }, member.token)).status,
    ).toBe(403);
    expect(
      (await call('PUT', `/api/orgs/${owner.orgId}/restricted`, { targetKind: 'client', targetId: clientId, restricted: true }, owner.token)).status,
    ).toBe(200);
    const closedTree = await call('GET', `/api/orgs/${owner.orgId}/tree`, undefined, member.token);
    expect(closedTree.json.projects.map((p: any) => p.id)).toEqual([looseId]);
    expect(closedTree.json.clients).toHaveLength(0);
    expect((await call('POST', `/api/orgs/${owner.orgId}/lookup`, { email: owner.email }, member.token)).status).toBe(403);

    const lateEmail = `late-${Date.now()}@example.com`;
    expect((await call('POST', `/api/orgs/${owner.orgId}/lookup`, { email: lateEmail }, owner.token)).json.registered).toBe(false);
    expect((await call('POST', `/api/orgs/${owner.orgId}/invites`, { email: lateEmail, roleId: memberRole.id }, owner.token)).status).toBe(410);
    const late = await createAccount('late user pw', FAST);
    const lateId = crypto.randomUUID();
    const lateOrg = crypto.randomUUID();
    await call('POST', '/api/auth/register', {
      userId: lateId,
      email: lateEmail,
      salt: late.salt,
      kdf: late.kdf,
      authHash: late.authHash,
      protectedKey: late.protectedKey,
      publicKey: late.publicKey,
      protectedPrivateKey: late.protectedPrivateKey,
      org: { id: lateOrg, name: 'late', orgKey: await wrapSharedKey(await newSharedKey(), late.publicKey, aad.orgKey(lateOrg, lateId)) },
    });
    const lateFound = await call('POST', `/api/orgs/${owner.orgId}/lookup`, { email: lateEmail }, owner.token);
    expect(lateFound.json.registered).toBe(true);
    expect(
      (
        await call(
          'POST',
          `/api/orgs/${owner.orgId}/members`,
          { userId: lateId, roleId: memberRole.id, orgKey: await wrapSharedKey(orgKey, late.publicKey, aad.orgKey(owner.orgId, lateId)) },
          owner.token,
        )
      ).status,
    ).toBe(200);

    const setGrant = (body: object) => call('PUT', `/api/orgs/${owner.orgId}/grants`, body, owner.token);
    expect(
      (await setGrant({ targetKind: 'client', targetId: clientId, subjectKind: 'role', subjectId: memberRole.id, perms: ['view'] })).status,
    ).toBe(200);
    const tree = await call('GET', `/api/orgs/${owner.orgId}/tree`, undefined, member.token);
    const shared = tree.json.projects.find((p: any) => p.id === projectId);
    expect(tree.json.projects).toHaveLength(2);
    expect(shared.perms).toEqual(['view']);
    expect(shared.myKey).toBeNull();
    expect(await decryptJSON(memberOrgKey.key, tree.json.clients[0].data, aad.client(clientId))).toEqual({ name: 'ООО Ромашка' });

    const keyTasks = await call('GET', `/api/orgs/${owner.orgId}/key-tasks`, undefined, owner.token);
    const forMember = keyTasks.json.projectKeys.filter((k: any) => k.projectId === projectId);
    expect(forMember.map((k: any) => k.userId).sort()).toEqual([lateId, member.userId].sort());
    const wrapFor = async (userId: string, publicKey: string) => ({
      userId,
      wrappedKey: await wrapSharedKey(projectKey, publicKey, aad.projectKey(projectId, userId)),
    });
    const outsider = await registerUser('outsider');
    expect((await call('POST', `/api/projects/${projectId}/keys`, { grants: [await wrapFor(outsider.userId, outsider.publicKey)] }, owner.token)).status).toBe(400);
    expect(
      (await call('POST', `/api/projects/${projectId}/keys`, { grants: await Promise.all(forMember.map((k: any) => wrapFor(k.userId, k.publicKey))) }, owner.token))
        .status,
    ).toBe(200);

    const tree2 = await call('GET', `/api/orgs/${owner.orgId}/tree`, undefined, member.token);
    const memberProjectKey = await unwrapSharedKey(
      member.privateKey,
      tree2.json.projects.find((p: any) => p.id === projectId).myKey,
      aad.projectKey(projectId, member.userId),
    );
    const secret = await call('GET', `/api/items/${itemId}/secret`, undefined, member.token);
    expect(await decryptJSON(memberProjectKey.key, secret.json.secret, aad.itemSecret(itemId))).toEqual({
      fields: { password: 'hunter2' },
      notes: '',
    });

    const newItem = async () => {
      const id = crypto.randomUUID();
      return call(
        'POST',
        `/api/projects/${projectId}/items`,
        {
          id,
          meta: await encryptJSON(memberProjectKey.key, { type: 'login', name: 'x', fields: {} }, aad.itemMeta(id)),
          secret: await encryptJSON(memberProjectKey.key, { fields: {}, notes: '' }, aad.itemSecret(id)),
        },
        member.token,
      );
    };
    expect((await newItem()).json.error).toBe('forbidden');
    expect((await call('DELETE', `/api/items/${itemId}`, {}, member.token)).json.error).toBe('forbidden');
    expect(
      (
        await setGrant({
          targetKind: 'project',
          targetId: projectId,
          subjectKind: 'user',
          subjectId: member.userId,
          perms: ['view', 'create'],
          expiresAt: new Date(Date.now() - 1000).toISOString(),
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await setGrant({
          targetKind: 'project',
          targetId: projectId,
          subjectKind: 'user',
          subjectId: member.userId,
          perms: ['view', 'create'],
          expiresAt: new Date(Date.now() + 2500).toISOString(),
        })
      ).status,
    ).toBe(200);
    expect((await newItem()).status).toBe(201);
    await sleep(3000);
    expect((await newItem()).json.error).toBe('forbidden');
    expect((await call('GET', `/api/items/${itemId}/secret`, undefined, member.token)).status).toBe(200);

    const grants = await call('GET', `/api/orgs/${owner.orgId}/grants?targetKind=project&targetId=${projectId}`, undefined, owner.token);
    expect(grants.json.find((g: any) => g.subjectId === memberRole.id).inherited).toBe(true);
    expect((await call('GET', `/api/orgs/${owner.orgId}/grants?targetKind=project&targetId=${projectId}`, undefined, member.token)).status).toBe(200);
    expect(
      (
        await call(
          'PUT',
          `/api/orgs/${owner.orgId}/grants`,
          { targetKind: 'project', targetId: projectId, subjectKind: 'user', subjectId: member.userId, perms: ['view', 'manage'] },
          member.token,
        )
      ).status,
    ).toBe(403);
    expect((await call('GET', `/api/orgs/${owner.orgId}/grants?targetKind=org&targetId=${owner.orgId}`, undefined, member.token)).status).toBe(403);

    expect((await call('GET', `/api/orgs/${owner.orgId}/log`, undefined, member.token)).status).toBe(403);
    const auditor = await call('POST', `/api/orgs/${owner.orgId}/roles`, { name: 'Аудитор', perms: ['log.view'] }, owner.token);
    expect(auditor.status).toBe(201);
    expect((await call('PATCH', `/api/orgs/${owner.orgId}/members/${member.userId}`, { roleId: auditor.json.id }, owner.token)).status).toBe(200);
    expect((await call('GET', `/api/orgs/${owner.orgId}/log`, undefined, member.token)).status).toBe(200);
    expect((await call('GET', `/api/items/${itemId}/secret`, undefined, member.token)).json.error).toBe('no_project_access');
    expect((await call('DELETE', `/api/orgs/${owner.orgId}/roles/${auditor.json.id}`, undefined, owner.token)).json.error).toBe('role_in_use');
    expect((await call('PATCH', `/api/orgs/${owner.orgId}/members/${member.userId}`, { roleId: memberRole.id }, owner.token)).status).toBe(200);
    expect((await call('DELETE', `/api/orgs/${owner.orgId}/roles/${auditor.json.id}`, undefined, owner.token)).status).toBe(200);
    expect((await call('GET', `/api/orgs/${owner.orgId}/log`, undefined, member.token)).status).toBe(403);

    const pruned = await call('GET', `/api/orgs/${owner.orgId}/tree`, undefined, member.token);
    expect(pruned.json.projects.find((p: any) => p.id === projectId).myKey).toBeNull();
    const again = await call('GET', `/api/orgs/${owner.orgId}/key-tasks`, undefined, owner.token);
    const back = again.json.projectKeys.find((k: any) => k.projectId === projectId && k.userId === member.userId);
    expect((await call('POST', `/api/projects/${projectId}/keys`, { grants: [await wrapFor(back.userId, back.publicKey)] }, owner.token)).status).toBe(200);
    expect((await call('GET', `/api/items/${itemId}/secret`, undefined, member.token)).status).toBe(200);

    const log = await call('GET', `/api/orgs/${owner.orgId}/log?itemId=${itemId}`, undefined, owner.token);
    expect(log.json.filter((e: any) => e.action === 'item.reveal' && e.userId === member.userId).length).toBeGreaterThanOrEqual(3);

    const requestId = crypto.randomUUID();
    const pair = await generateKeyPair();
    const reqCreated = await call(
      'POST',
      `/api/projects/${projectId}/requests`,
      {
        id: requestId,
        message: 'Пришлите доступ к хостингу',
        templates: ['hosting', 'domain'],
        publicKey: pair.publicKey,
        protectedPrivateKey: await encryptBytes(projectKey.key, pair.privateKeyPkcs8, aad.requestKey(requestId)),
        expiresInHours: 24,
      },
      owner.token,
    );
    expect(reqCreated.status).toBe(201);
    const requestToken = reqCreated.json.token;

    const opened = await call('POST', `/api/requests/${requestId}/open`, { token: requestToken });
    expect(opened.json.orgName).toBe('owner studio');
    const submission = { items: [{ type: 'hosting', name: 'Хостинг клиента', fields: { username: 'client', password: 'from-client' } }] };
    const sealedSubmission = await seal(opened.json.publicKey, new TextEncoder().encode(JSON.stringify(submission)), aad.requestSubmission(requestId));
    expect((await call('POST', `/api/requests/${requestId}/submit`, { token: requestToken, submission: sealedSubmission })).status).toBe(200);
    expect((await call('POST', `/api/requests/${requestId}/open`, { token: requestToken })).status).toBe(404);

    const list = await call('GET', `/api/projects/${projectId}/requests`, undefined, owner.token);
    const r = list.json.find((x: any) => x.id === requestId);
    expect(r.status).toBe('submitted');
    const reqPriv = await importPrivateKey(await decryptBytes(projectKey.key, r.protectedPrivateKey, aad.requestKey(requestId)));
    const decoded = JSON.parse(new TextDecoder().decode(await unseal(reqPriv, r.submission, aad.requestSubmission(requestId))));
    expect(decoded).toEqual(submission);
    expect((await call('POST', `/api/requests/${requestId}/close`, { status: 'imported' }, owner.token)).status).toBe(200);

    const removed = await call('POST', `/api/orgs/${owner.orgId}/members/${member.userId}/remove`, {}, owner.token);
    expect(removed.status).toBe(200);
    const viewed = removed.json.items.find((i: any) => i.id === itemId);
    expect(viewed.lastViewedAt).toBeTruthy();
    expect(viewed.rotated).toBe(false);
    expect((await call('GET', `/api/orgs/${owner.orgId}/tree`, undefined, member.token)).status).toBe(404);

    expect((await call('POST', `/api/items/${itemId}/rotation-ok`, {}, member.token)).status).toBe(404);
    expect((await call('POST', `/api/items/${itemId}/rotation-ok`, {}, owner.token)).status).toBe(200);
    const checked = (await call('GET', `/api/orgs/${owner.orgId}/offboarding/${member.userId}`, undefined, owner.token)).json.items.find(
      (i: any) => i.id === itemId,
    );
    expect(checked).toMatchObject({ rotated: false, checked: true });
    expect((await call('GET', `/api/projects/${projectId}/items`, undefined, owner.token)).json.find((i: any) => i.id === itemId).rotateAfter).toBeNull();
    const checkLog = await call('GET', `/api/orgs/${owner.orgId}/log?actions=item.checked`, undefined, owner.token);
    expect(checkLog.json[0]).toMatchObject({ action: 'item.checked', itemId });

    await call(
      'PUT',
      `/api/items/${itemId}`,
      {
        meta: await encryptJSON(projectKey.key, { type: 'hosting', name: 'Хостинг', fields: {} }, aad.itemMeta(itemId)),
        secret: await encryptJSON(projectKey.key, { fields: { password: 'new-one' }, notes: '' }, aad.itemSecret(itemId)),
        rotated: true,
      },
      owner.token,
    );
    const report = await call('GET', `/api/orgs/${owner.orgId}/offboarding/${member.userId}`, undefined, owner.token);
    expect(report.json.items.find((i: any) => i.id === itemId).rotated).toBe(true);

    expect((await call('POST', `/api/orgs/${owner.orgId}/members/${owner.userId}/remove`, {}, owner.token)).json.error).toBe('last_owner');
  }, 90_000);

  it('смена мастер-пароля', async () => {
    const pw = 'change-me password';
    const acc = await createAccount(pw, FAST);
    const userId = crypto.randomUUID();
    const orgId = crypto.randomUUID();
    const email = `pwchange-${Date.now()}@example.com`;
    await call('POST', '/api/auth/register', {
      userId,
      email,
      salt: acc.salt,
      kdf: acc.kdf,
      authHash: acc.authHash,
      protectedKey: acc.protectedKey,
      publicKey: acc.publicKey,
      protectedPrivateKey: acc.protectedPrivateKey,
      org: { id: orgId, name: 'x', orgKey: await wrapSharedKey(await newSharedKey(), acc.publicKey, aad.orgKey(orgId, userId)) },
    });
    const login = await call('POST', '/api/auth/login', { email, authHash: acc.authHash });
    const token = login.json.token;

    const ch = await changeMasterPassword({ password: pw, salt: acc.salt, kdf: acc.kdf, protectedKey: acc.protectedKey }, 'brand new password', FAST);
    expect((await call('POST', '/api/auth/password', { ...ch, authHash: ch.newAuthHash }, token)).status).toBe(401);
    expect((await call('POST', '/api/auth/password', ch, token)).status).toBe(200);

    expect((await call('POST', '/api/auth/login', { email, authHash: acc.authHash })).status).toBe(401);
    const pre = await call('POST', '/api/auth/prelogin', { email });
    expect(pre.json.salt).toBe(ch.salt);
    const keys = await deriveLogin('brand new password', pre.json.salt, pre.json.kdf);
    const relog = await call('POST', '/api/auth/login', { email, authHash: keys.authHash });
    expect(relog.status).toBe(200);
    const { privateKey } = await unlockAccount(keys.encKey, relog.json.protectedKey, relog.json.protectedPrivateKey);
    const orgs = await call('GET', '/api/orgs', undefined, relog.json.token);
    await unwrapSharedKey(privateKey, orgs.json[0].orgKey, aad.orgKey(orgId, userId));
  });

  it('розблокування на пристрої та політика 2FA', async () => {
    const u = await registerUser('unlock');
    const ahead = (ms: number) => authenticator.clone({ epoch: Date.now() + ms }).generate(u.totpSecret);
    const loginCall = async (body: object) => {
      const r = await call('POST', '/api/auth/login', body);
      if (r.status !== 429) return r;
      await sleep(61_000);
      return call('POST', '/api/auth/login', body);
    };
    const unlock = (id: string, body: object) => call('POST', `/api/unlock-devices/${id}/unlock`, body);

    expect((await call('POST', '/api/unlock-devices', { method: 'pin', pin: '12' }, u.token)).status).toBe(400);
    const pin = await call('POST', '/api/unlock-devices', { method: 'pin', pin: '2468' }, u.token);
    expect(pin.status).toBe(200);
    expect((await unlock(pin.json.id, { pin: '1111' })).json.error).toBe('invalid_pin');
    expect((await unlock(pin.json.id, { pin: '2222' })).json.error).toBe('invalid_pin');
    const ok = await unlock(pin.json.id, { pin: '2468' });
    expect(ok.status).toBe(200);
    expect(ok.json.secret).toBe(pin.json.secret);
    expect(ok.json.userId).toBe(u.userId);
    expect((await call('GET', '/api/me', undefined, ok.json.token)).status).toBe(200);
    for (const bad of ['0000', '0001']) expect((await unlock(pin.json.id, { pin: bad })).json.error).toBe('invalid_pin');
    expect((await unlock(pin.json.id, { pin: '0002' })).json.error).toBe('unlock_revoked');
    expect((await unlock(pin.json.id, { pin: '2468' })).json.error).toBe('unlock_revoked');

    const totp = await call('POST', '/api/unlock-devices', { method: 'totp' }, u.token);
    expect((await unlock(totp.json.id, { code: '000000' })).json.error).toBe('invalid_totp');
    const viaCode = await unlock(totp.json.id, { code: ahead(30_000) });
    expect(viaCode.status).toBe(200);
    expect(viaCode.json.secret).toBe(totp.json.secret);

    const none = await call('POST', '/api/unlock-devices', { method: 'none' }, u.token);
    expect((await unlock(none.json.id, { secret: 'A'.repeat(43) + '=' })).json.error).toBe('unlock_revoked');
    const none2 = await call('POST', '/api/unlock-devices', { method: 'none' }, u.token);
    expect((await unlock(none2.json.id, { secret: none2.json.secret })).status).toBe(200);
    expect((await call('DELETE', `/api/unlock-devices/${none2.json.id}`, undefined, u.token)).status).toBe(200);
    expect((await unlock(none2.json.id, { secret: none2.json.secret })).json.error).toBe('unlock_revoked');

    const pre = await call('POST', '/api/auth/prelogin', { email: u.email });
    const keys = await deriveLogin(u.password, pre.json.salt, pre.json.kdf);
    expect((await loginCall({ email: u.email, authHash: keys.authHash })).json.error).toBe('totp_required');
    await sleep(30_000 - (Date.now() % 30_000) + 200);
    expect((await loginCall({ email: u.email, authHash: keys.authHash, totp: ahead(30_000) })).status).toBe(200);
    expect((await call('PUT', '/api/me/totp-policy', { policy: 'new_ip' }, u.token)).status).toBe(200);
    expect((await call('GET', '/api/me', undefined, u.token)).json.totpPolicy).toBe('new_ip');
    expect((await loginCall({ email: u.email, authHash: keys.authHash })).status).toBe(200);
    expect((await call('PUT', '/api/me/totp-policy', { policy: 'always' }, u.token)).status).toBe(200);
    expect((await loginCall({ email: u.email, authHash: keys.authHash })).json.error).toBe('totp_required');
  }, 180_000);

  it('кошик та пакетний імпорт', async () => {
    const u = await registerUser('trash');
    const orgKey = await orgKeyOf(u, u.orgId);
    const projectId = crypto.randomUUID();
    const projectKey = await newSharedKey();
    await call(
      'POST',
      '/api/orgs/' + u.orgId + '/projects',
      {
        id: projectId,
        clientId: null,
        data: await encryptJSON(orgKey.key, { name: 'Імпорт' }, aad.project(projectId)),
        keys: [{ userId: u.userId, wrappedKey: await wrapSharedKey(projectKey, u.publicKey, aad.projectKey(projectId, u.userId)) }],
      },
      u.token,
    );
    const items = await Promise.all(
      [1, 2, 3].map(async (n) => {
        const id = crypto.randomUUID();
        return {
          id,
          meta: await encryptJSON(projectKey.key, { type: 'login', name: 'Imported ' + n, fields: {} }, aad.itemMeta(id)),
          secret: await encryptJSON(projectKey.key, { fields: { password: 'p' + n }, notes: '' }, aad.itemSecret(id)),
        };
      }),
    );
    const bulk = await call('POST', '/api/projects/' + projectId + '/items/bulk', { items, source: 'bitwarden' }, u.token);
    expect(bulk.json).toMatchObject({ ok: true, count: 3 });
    expect((await call('GET', '/api/projects/' + projectId + '/items', undefined, u.token)).json).toHaveLength(3);

    const [a, b] = items;
    expect((await call('DELETE', '/api/items/' + a!.id, {}, u.token)).status).toBe(200);
    expect((await call('GET', '/api/projects/' + projectId + '/items', undefined, u.token)).json).toHaveLength(2);
    expect((await call('GET', '/api/items/' + a!.id + '/secret', undefined, u.token)).status).toBe(404);
    let trash = await call('GET', '/api/orgs/' + u.orgId + '/trash', undefined, u.token);
    expect(trash.json.retentionDays).toBe(30);
    expect(trash.json.items.map((i: any) => i.id)).toEqual([a!.id]);
    expect((await call('POST', '/api/items/' + a!.id + '/restore', {}, u.token)).status).toBe(200);
    expect((await call('GET', '/api/projects/' + projectId + '/items', undefined, u.token)).json).toHaveLength(3);
    expect((await call('POST', '/api/items/' + a!.id + '/restore', {}, u.token)).status).toBe(404);

    await call('DELETE', '/api/items/' + b!.id, {}, u.token);
    expect((await call('DELETE', '/api/items/' + b!.id + '/purge', {}, u.token)).status).toBe(200);
    trash = await call('GET', '/api/orgs/' + u.orgId + '/trash', undefined, u.token);
    expect(trash.json.items).toHaveLength(0);

    expect((await call('DELETE', '/api/projects/' + projectId, {}, u.token)).status).toBe(200);
    expect((await call('GET', '/api/orgs/' + u.orgId + '/tree', undefined, u.token)).json.projects).toHaveLength(0);
    expect((await call('GET', '/api/projects/' + projectId + '/items', undefined, u.token)).status).toBe(404);
    trash = await call('GET', '/api/orgs/' + u.orgId + '/trash', undefined, u.token);
    expect(trash.json.folders).toHaveLength(1);
    expect(trash.json.folders[0].itemCount).toBe(2);
    expect((await call('POST', '/api/projects/' + projectId + '/restore', {}, u.token)).status).toBe(200);
    expect((await call('GET', '/api/projects/' + projectId + '/items', undefined, u.token)).json).toHaveLength(2);
    await call('DELETE', '/api/projects/' + projectId, {}, u.token);
    expect((await call('DELETE', '/api/projects/' + projectId + '/purge', {}, u.token)).status).toBe(200);
    expect((await call('GET', '/api/orgs/' + u.orgId + '/trash', undefined, u.token)).json.folders).toHaveLength(0);
  }, 180_000);

  it('сеанси, ключ відновлення, резервні коди, обране та експорт', async () => {
    const pw = 'recovery master password';
    const acc = await createAccount(pw, FAST);
    const userId = crypto.randomUUID();
    const orgId = crypto.randomUUID();
    const email = `recover-${Date.now()}@example.com`;
    await call('POST', '/api/auth/register', {
      userId,
      email,
      salt: acc.salt,
      kdf: acc.kdf,
      authHash: acc.authHash,
      protectedKey: acc.protectedKey,
      publicKey: acc.publicKey,
      protectedPrivateKey: acc.protectedPrivateKey,
      org: { id: orgId, name: 'x', orgKey: await wrapSharedKey(await newSharedKey(), acc.publicKey, aad.orgKey(orgId, userId)) },
    });
    const first = (await call('POST', '/api/auth/login', { email, authHash: acc.authHash })).json.token;
    const second = (await call('POST', '/api/auth/login', { email, authHash: acc.authHash })).json.token;
    let sessions = await call('GET', '/api/sessions', undefined, first);
    expect(sessions.json).toHaveLength(2);
    expect(sessions.json.filter((s: any) => s.current)).toHaveLength(1);
    const other = sessions.json.find((s: any) => !s.current);
    expect((await call('DELETE', '/api/sessions/' + other.id, undefined, first)).status).toBe(200);
    expect((await call('GET', '/api/me', undefined, second)).status).toBe(401);
    const third = (await call('POST', '/api/auth/login', { email, authHash: acc.authHash })).json.token;
    expect((await call('POST', '/api/sessions/revoke-others', {}, first)).json.count).toBe(1);
    expect((await call('GET', '/api/me', undefined, third)).status).toBe(401);
    const fourth = (await call('POST', '/api/auth/login', { email, authHash: acc.authHash })).json.token;
    expect((await call('POST', '/api/auth/logout', {}, fourth)).status).toBe(200);
    expect((await call('GET', '/api/me', undefined, fourth)).status).toBe(401);
    expect((await call('GET', '/api/me', undefined, first)).status).toBe(200);

    const keys = await deriveLogin(pw, acc.salt, acc.kdf);
    const raw = await exportUserKeyRaw(keys.encKey, acc.protectedKey);
    const kit = await createRecoveryKit(raw);
    expect((await call('PUT', '/api/me/recovery', { authHash: 'AAAA', recoveryAuth: kit.recoveryAuth, recoveryKey: kit.recoveryKey }, first)).status).toBe(401);
    expect((await call('PUT', '/api/me/recovery', { authHash: keys.authHash, recoveryAuth: kit.recoveryAuth, recoveryKey: kit.recoveryKey }, first)).status).toBe(200);
    expect((await call('GET', '/api/me', undefined, first)).json.recoveryCreatedAt).toBeTruthy();

    const wrong = await createRecoveryKit(raw);
    expect((await call('POST', '/api/auth/recover/start', { email, recoveryAuth: await recoveryAuthFor(wrong.code) })).status).toBe(401);
    const start = await call('POST', '/api/auth/recover/start', { email, recoveryAuth: await recoveryAuthFor(kit.code.toLowerCase()) });
    expect(start.status).toBe(200);
    const recovered = await openRecovery(kit.code, start.json.recoveryKey);
    expect([...recovered]).toEqual([...raw]);
    const next = await protectUserKey('fresh master password', recovered, FAST);
    const nextKit = await createRecoveryKit(recovered);
    const done = await call('POST', '/api/auth/recover/complete', {
      email,
      recoveryAuth: await recoveryAuthFor(kit.code),
      ...next,
      newRecoveryAuth: nextKit.recoveryAuth,
      newRecoveryKey: nextKit.recoveryKey,
    });
    expect(done.status).toBe(200);
    expect((await call('GET', '/api/me', undefined, first)).status).toBe(401);
    expect((await call('POST', '/api/auth/recover/start', { email, recoveryAuth: await recoveryAuthFor(kit.code) })).status).toBe(401);
    expect((await call('POST', '/api/auth/login', { email, authHash: acc.authHash })).status).toBe(401);
    const fresh = await deriveLogin('fresh master password', next.salt, next.kdf);
    const relog = await call('POST', '/api/auth/login', { email, authHash: fresh.authHash });
    expect(relog.status).toBe(200);
    const { privateKey } = await unlockAccount(fresh.encKey, relog.json.protectedKey, relog.json.protectedPrivateKey);
    const token = relog.json.token;
    const orgs = await call('GET', '/api/orgs', undefined, token);
    const orgKey = await unwrapSharedKey(privateKey, orgs.json[0].orgKey, aad.orgKey(orgId, userId));

    const setup = await call('POST', '/api/2fa/setup', {}, token);
    const enabled = await call('POST', '/api/2fa/enable', { code: authenticator.generate(setup.json.secret) }, token);
    expect(enabled.json.backupCodes).toHaveLength(10);
    const code = enabled.json.backupCodes[0] as string;
    expect((await call('POST', '/api/auth/login', { email, authHash: fresh.authHash, totp: 'zzzzz-zzzzz' })).json.error).toBe('invalid_totp');
    expect((await call('POST', '/api/auth/login', { email, authHash: fresh.authHash, totp: code.toUpperCase() })).status).toBe(200);
    expect((await call('POST', '/api/auth/login', { email, authHash: fresh.authHash, totp: code })).json.error).toBe('invalid_totp');
    expect((await call('GET', '/api/me', undefined, token)).json.backupCodesLeft).toBe(9);
    const regen = await call('POST', '/api/2fa/backup-codes', { authHash: fresh.authHash }, token);
    expect(regen.json.codes).toHaveLength(10);
    expect((await call('GET', '/api/me', undefined, token)).json.backupCodesLeft).toBe(10);

    const projectId = crypto.randomUUID();
    const projectKey = await newSharedKey();
    await call(
      'POST',
      '/api/orgs/' + orgId + '/projects',
      {
        id: projectId,
        clientId: null,
        data: await encryptJSON(orgKey.key, { name: 'Export' }, aad.project(projectId)),
        keys: [{ userId, wrappedKey: await wrapSharedKey(projectKey, acc.publicKey, aad.projectKey(projectId, userId)) }],
      },
      token,
    );
    const itemId = crypto.randomUUID();
    await call(
      'POST',
      '/api/projects/' + projectId + '/items',
      {
        id: itemId,
        meta: await encryptJSON(projectKey.key, { type: 'login', name: 'Mail', fields: {}, tags: ['work'] }, aad.itemMeta(itemId)),
        secret: await encryptJSON(projectKey.key, { fields: { password: 'password' }, notes: '' }, aad.itemSecret(itemId)),
      },
      token,
    );
    expect((await call('PUT', '/api/items/' + itemId + '/favorite', { on: true }, token)).status).toBe(200);
    expect((await call('GET', '/api/orgs/' + orgId + '/favorites', undefined, token)).json).toEqual([itemId]);
    const dump = await call('POST', '/api/orgs/' + orgId + '/vault-dump', { purpose: 'export' }, token);
    expect(dump.json.items).toHaveLength(1);
    const secret = await decryptJSON<{ fields: Record<string, string> }>(projectKey.key, dump.json.items[0].secret, aad.itemSecret(itemId));
    expect(secret.fields.password).toBe('password');
    const log = await call('GET', '/api/orgs/' + orgId + '/log?actions=org.export', undefined, token);
    expect(log.json[0]).toMatchObject({ action: 'org.export', details: { count: 1 } });
    await call('DELETE', '/api/items/' + itemId, {}, token);
    expect((await call('GET', '/api/orgs/' + orgId + '/favorites', undefined, token)).json).toEqual([]);

    const range = await fetch(BASE + '/api/breach/5BAA6', { headers: { authorization: 'Bearer ' + token } });
    if (range.status === 200) expect(await range.text()).toContain('1E4C9B93F3F0682250B6CF8331B7EE68FD8');
    else expect(range.status).toBe(502);
  }, 300_000);

  it('підтвердження змін', async () => {
    const owner = await registerUser('approver');
    const orgKey = await orgKeyOf(owner, owner.orgId);
    const projectId = crypto.randomUUID();
    const projectKey = await newSharedKey();
    await call(
      'POST',
      '/api/orgs/' + owner.orgId + '/projects',
      {
        id: projectId,
        clientId: null,
        data: await encryptJSON(orgKey.key, { name: 'Approvals' }, aad.project(projectId)),
        keys: [{ userId: owner.userId, wrappedKey: await wrapSharedKey(projectKey, owner.publicKey, aad.projectKey(projectId, owner.userId)) }],
      },
      owner.token,
    );
    const itemBody = async (id: string, password: string) => ({
      meta: await encryptJSON(projectKey.key, { type: 'login', name: 'Mail', fields: {} }, aad.itemMeta(id)),
      secret: await encryptJSON(projectKey.key, { fields: { password }, notes: '' }, aad.itemSecret(id)),
    });
    const passwordOf = async (id: string, token: string) =>
      (await decryptJSON<{ fields: Record<string, string> }>(projectKey.key, (await call('GET', '/api/items/' + id + '/secret', undefined, token)).json.secret, aad.itemSecret(id)))
        .fields.password;
    const itemId = crypto.randomUUID();
    expect((await call('POST', '/api/projects/' + projectId + '/items', { id: itemId, ...(await itemBody(itemId, 'v1')) }, owner.token)).status).toBe(201);

    const roles = await call('GET', '/api/orgs/' + owner.orgId + '/roles', undefined, owner.token);
    const memberRole = roles.json.find((r: any) => r.preset === 'member');
    const member = await registerUser('editor');
    await call(
      'POST',
      '/api/orgs/' + owner.orgId + '/members',
      { userId: member.userId, roleId: memberRole.id, orgKey: await wrapSharedKey(orgKey, member.publicKey, aad.orgKey(owner.orgId, member.userId)) },
      owner.token,
    );
    expect(
      (
        await call(
          'PUT',
          '/api/orgs/' + owner.orgId + '/grants',
          { targetKind: 'project', targetId: projectId, subjectKind: 'user', subjectId: member.userId, perms: ['view', 'create', 'edit', 'delete'] },
          owner.token,
        )
      ).status,
    ).toBe(200);
    await call(
      'POST',
      '/api/projects/' + projectId + '/keys',
      { grants: [{ userId: member.userId, wrappedKey: await wrapSharedKey(projectKey, member.publicKey, aad.projectKey(projectId, member.userId)) }] },
      owner.token,
    );
    expect((await call('PATCH', '/api/orgs/' + owner.orgId, { requireApproval: true }, member.token)).status).toBe(403);
    expect((await call('PATCH', '/api/orgs/' + owner.orgId, { requireApproval: true }, owner.token)).status).toBe(200);

    const upd = await call('PUT', '/api/items/' + itemId, { ...(await itemBody(itemId, 'v2')), rotated: true }, member.token);
    expect(upd.json).toMatchObject({ ok: true, pending: true });
    expect(await passwordOf(itemId, owner.token)).toBe('v1');
    expect((await call('PUT', '/api/items/' + itemId, { ...(await itemBody(itemId, 'v3')), rotated: true }, member.token)).json.error).toBe('change_pending');
    const ownerOrgs = await call('GET', '/api/orgs', undefined, owner.token);
    expect(ownerOrgs.json.find((o: any) => o.id === owner.orgId)).toMatchObject({ requireApproval: true, pendingApprovals: 1 });
    expect((await call('GET', '/api/orgs', undefined, member.token)).json.find((o: any) => o.id === owner.orgId).pendingApprovals).toBe(0);
    const memberItems = await call('GET', '/api/projects/' + projectId + '/items', undefined, member.token);
    expect(memberItems.json[0].pending).toMatchObject({ kind: 'item.update', mine: true, by: member.email });

    let changes = await call('GET', '/api/orgs/' + owner.orgId + '/changes', undefined, owner.token);
    expect(changes.json.canApprove).toBe(true);
    const change = changes.json.changes[0];
    expect(change).toMatchObject({ kind: 'item.update', status: 'pending', author: member.email, itemId });
    const proposed = await decryptJSON<{ fields: Record<string, string> }>(projectKey.key, change.payload.secret, aad.itemSecret(itemId));
    expect(proposed.fields.password).toBe('v2');
    expect((await call('GET', '/api/orgs/' + owner.orgId + '/changes', undefined, member.token)).json).toMatchObject({ canApprove: false });
    expect((await call('POST', '/api/changes/' + change.id + '/approve', {}, member.token)).status).toBe(403);
    expect((await call('POST', '/api/changes/' + change.id + '/approve', {}, owner.token)).status).toBe(200);
    expect((await call('POST', '/api/changes/' + change.id + '/approve', {}, owner.token)).json.error).toBe('change_decided');
    expect(await passwordOf(itemId, owner.token)).toBe('v2');
    const log = await call('GET', '/api/orgs/' + owner.orgId + '/log?actions=item.update', undefined, owner.token);
    expect(log.json[0]).toMatchObject({ userId: member.userId, details: { approvedBy: owner.userId } });

    expect((await call('DELETE', '/api/items/' + itemId, {}, member.token)).json.pending).toBe(true);
    changes = await call('GET', '/api/orgs/' + owner.orgId + '/changes', undefined, owner.token);
    const del = changes.json.changes.find((c: any) => c.status === 'pending');
    expect(del.kind).toBe('item.delete');
    expect((await call('POST', '/api/changes/' + del.id + '/reject', { comment: 'Потрібен' }, owner.token)).status).toBe(200);
    expect((await call('GET', '/api/projects/' + projectId + '/items', undefined, owner.token)).json).toHaveLength(1);
    const history = await call('GET', '/api/orgs/' + owner.orgId + '/changes', undefined, member.token);
    expect(history.json.changes.find((c: any) => c.id === del.id)).toMatchObject({ status: 'rejected', comment: 'Потрібен', decidedBy: owner.email });

    const newId = crypto.randomUUID();
    const created = await call('POST', '/api/projects/' + projectId + '/items', { id: newId, ...(await itemBody(newId, 'n1')) }, member.token);
    expect(created.status).toBe(202);
    expect((await call('GET', '/api/projects/' + projectId + '/items', undefined, owner.token)).json).toHaveLength(1);
    changes = await call('GET', '/api/orgs/' + owner.orgId + '/changes', undefined, owner.token);
    await call('POST', '/api/changes/' + changes.json.changes.find((c: any) => c.status === 'pending').id + '/approve', {}, owner.token);
    expect((await call('GET', '/api/projects/' + projectId + '/items', undefined, owner.token)).json).toHaveLength(2);

    const again = await call('PUT', '/api/items/' + newId, { ...(await itemBody(newId, 'n2')), rotated: true }, member.token);
    expect((await call('DELETE', '/api/changes/' + again.json.changeId, undefined, owner.token)).status).toBe(403);
    expect((await call('DELETE', '/api/changes/' + again.json.changeId, undefined, member.token)).status).toBe(200);
    expect(await passwordOf(newId, owner.token)).toBe('n1');

    const direct = await call('PUT', '/api/items/' + newId, { ...(await itemBody(newId, 'o1')), rotated: true }, owner.token);
    expect(direct.json.pending).toBeUndefined();
    expect(await passwordOf(newId, owner.token)).toBe('o1');

    await call('PATCH', '/api/orgs/' + owner.orgId, { requireApproval: false }, owner.token);
    expect((await call('PUT', '/api/items/' + newId, { ...(await itemBody(newId, 'm1')), rotated: true }, member.token)).json.pending).toBeUndefined();
    expect(await passwordOf(newId, owner.token)).toBe('m1');
  }, 300_000);
});
