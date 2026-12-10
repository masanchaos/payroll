import { test, eq, ok, rejects } from './harness.js';
import {
  createKeyset, openWithPassword, openWithRecovery, rewrapPassword, encryptJSON, decryptJSON, newRecoveryCode,
} from '../src/crypto.js';
import { MemoryBackend, GitHubBackend, ConflictError } from '../src/store/backends.js';
import { Vault, putVerified } from '../src/store/vault.js';

const FAST = 1000; // 測試用少一點迭代，正式是 600,000

test('加密：主密碼、復原碼都能打開；錯的密碼打不開', async () => {
  const ks = await createKeyset('correct horse', FAST);
  const box = await encryptJSON(ks.key, { a: 1, 名字: '王小明' });
  ok(!JSON.stringify(box).includes('王小明'), '密文不應含明文');
  const byPw = await openWithPassword(ks.meta, 'correct horse');
  eq(await decryptJSON(byPw.key, box), { a: 1, 名字: '王小明' });
  const byRc = await openWithRecovery(ks.meta, ks.recoveryCode.toLowerCase());
  eq(await decryptJSON(byRc.key, box), { a: 1, 名字: '王小明' });
  await rejects(openWithPassword(ks.meta, 'wrong pass'), 'WrongSecretError');
});

test('加密：換密碼後舊密碼失效、資料照樣能解', async () => {
  const ks = await createKeyset('old password', FAST);
  const box = await encryptJSON(ks.key, [1, 2, 3]);
  const meta2 = await rewrapPassword(ks.meta, ks.rawDek, 'new password', FAST);
  await rejects(openWithPassword(meta2, 'old password'), 'WrongSecretError');
  const { key } = await openWithPassword(meta2, 'new password');
  eq(await decryptJSON(key, box), [1, 2, 3]);
  const { key: k2 } = await openWithRecovery(meta2, ks.recoveryCode);
  eq(await decryptJSON(k2, box), [1, 2, 3]);
});

test('復原碼格式：5 組 5 碼', () => {
  ok(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){4}$/.test(newRecoveryCode()));
});

test('保險箱：建立、存、讀、重開', async () => {
  const b = new MemoryBackend();
  const { vault, recoveryCode } = await Vault.create(b, 'pw12345678', { iterations: FAST });
  ok(recoveryCode, '要有復原碼');
  await vault.save('employees', { list: [{ name: '王小明' }] });
  await vault.save('months/2027-01', { ym: '2027-01' });
  await vault.save('months/2026-12', { ym: '2026-12' });
  ok(!b.files.get('data/employees.enc.json').text.includes('王小明'), '後端看到的應該是密文');
  const v2 = await Vault.open(b, 'pw12345678');
  eq(await v2.load('employees'), { list: [{ name: '王小明' }] });
  eq(await v2.load('settings'), null);
  eq(await v2.listMonths(), ['2026-12', '2027-01']);
  await rejects(Vault.create(b, 'x', { iterations: FAST }), null);
});

test('保險箱：別處改過再存 → 衝突', async () => {
  const b = new MemoryBackend();
  const { vault } = await Vault.create(b, 'pw12345678', { iterations: FAST });
  await vault.save('settings', { a: 1 });
  const other = await Vault.open(b, 'pw12345678');
  await other.load('settings');
  await other.save('settings', { a: 2 });
  await rejects(vault.save('settings', { a: 3 }), 'ConflictError');
});

test('保險箱：改密碼後用新密碼開', async () => {
  const b = new MemoryBackend();
  const { vault } = await Vault.create(b, 'pw12345678', { iterations: FAST });
  await vault.save('settings', { company: '測試' });
  await vault.changePassword('newpass999', { iterations: FAST });
  await rejects(Vault.open(b, 'pw12345678'), 'WrongSecretError');
  eq(await (await Vault.open(b, 'newpass999')).load('settings'), { company: '測試' });
});

test('寫後回查：後端回 200 卻沒真的寫進去 → 報錯', async () => {
  const b = new MemoryBackend();
  b.put = async () => 'fake-sha';
  await rejects(putVerified(b, 'x.json', 'hello', null, 'msg', { retries: 1, delayMs: 1 }), 'VerifyError');
});

// ── GitHub 後端（假 fetch）──
function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, opts) => {
    calls.push({ url, opts });
    const key = `${opts.method} ${url.replace('https://api.github.com', '')}`;
    const r = routes[key] || { status: 404, body: { message: 'Not Found' } };
    return { status: r.status, ok: r.status >= 200 && r.status < 300, json: async () => r.body };
  };
  fn.calls = calls;
  return fn;
}

const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));

test('GitHub：讀檔解 base64（含中文）、404 回 null', async () => {
  const f = fakeFetch({
    'GET /repos/me/data/contents/meta.json': { status: 200, body: { content: `${b64('{"名":"值"}').slice(0, 4)}\n${b64('{"名":"值"}').slice(4)}`, sha: 'abc' } },
  });
  const g = new GitHubBackend({ owner: 'me', repo: 'data', token: 't', fetchImpl: f });
  eq(await g.get('meta.json'), { text: '{"名":"值"}', sha: 'abc' });
  eq(await g.get('data/none.json'), null);
  eq(f.calls[0].opts.headers.Authorization, 'Bearer t');
  eq(f.calls[0].opts.cache, 'no-store');
});

test('GitHub：寫檔帶 sha；401／409 轉成對應錯誤', async () => {
  const f = fakeFetch({
    'PUT /repos/me/data/contents/data/months/2027-01.enc.json': { status: 200, body: { content: { sha: 'new' } } },
    'PUT /repos/me/data/contents/a.json': { status: 409, body: { message: 'conflict' } },
    'PUT /repos/me/data/contents/b.json': { status: 401, body: { message: 'Bad credentials' } },
  });
  const g = new GitHubBackend({ owner: 'me', repo: 'data', token: 't', fetchImpl: f });
  eq(await g.put('data/months/2027-01.enc.json', '{"x":1}', 'old', 'm'), 'new');
  const body = JSON.parse(f.calls[0].opts.body);
  eq(body.sha, 'old');
  eq(atob(body.content), '{"x":1}');
  await rejects(g.put('a.json', '1', 's', 'm'), 'ConflictError');
  await rejects(g.put('b.json', '1', 's', 'm'), 'AuthError');
});

test('GitHub：檢查 repo 是否私有、可寫', async () => {
  const f = fakeFetch({
    'GET /repos/me/data': { status: 200, body: { private: true, permissions: { push: true }, default_branch: 'main', full_name: 'me/data' } },
  });
  const g = new GitHubBackend({ owner: 'me', repo: 'data', token: 't', fetchImpl: f });
  eq(await g.checkRepo(), { private: true, canPush: true, defaultBranch: 'main', fullName: 'me/data' });
  ok(new ConflictError() instanceof Error);
});
