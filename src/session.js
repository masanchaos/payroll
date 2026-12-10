// 連線設定與解鎖。localStorage 只存：模式、repo 名稱、meta.json 副本、用資料金鑰加密過的 token。
import { GitHubBackend, LocalBackend } from './store/backends.js';
import { Vault } from './store/vault.js';
import { encryptText, decryptText, openWithPassword, openWithRecovery } from './crypto.js';

const CONN_KEY = 'payroll.conn';

export function getConn() {
  try {
    return JSON.parse(localStorage.getItem(CONN_KEY));
  } catch {
    return null;
  }
}

function setConn(c) {
  localStorage.setItem(CONN_KEY, JSON.stringify(c));
}

export function forgetConn() {
  localStorage.removeItem(CONN_KEY);
}

/** 試用模式：有資料就用密碼打開，沒有就建立 */
export async function startDemo(password) {
  const backend = new LocalBackend();
  const m = await Vault.readMeta(backend);
  if (m) {
    const vault = await Vault.open(backend, password);
    setConn({ mode: 'demo' });
    return { vault, recoveryCode: null };
  }
  const { vault, recoveryCode } = await Vault.create(backend, password);
  setConn({ mode: 'demo' });
  return { vault, recoveryCode };
}

export function clearDemoData() {
  new LocalBackend().clearAll();
}

/** 第一步：檢查 repo（必須是私有、token 可寫），回傳是不是已經有資料 */
export async function probeGitHub({ owner, repo, token }) {
  const backend = new GitHubBackend({ owner, repo, token });
  const info = await backend.checkRepo();
  if (!info.private) {
    throw new Error(`${info.fullName} 是公開 repo。薪資資料不能放公開 repo，請到 GitHub 把它改成 Private`);
  }
  if (!info.canPush) throw new Error('這把 token 對這個 repo 沒有寫入權限（Contents 要選 Read and write）');
  const m = await Vault.readMeta(backend);
  return { backend, info, hasData: !!m };
}

/** 第二步：建立新資料，或用密碼／復原碼打開既有資料 */
export async function connectGitHub({ owner, repo, token, password, recovery }) {
  const { backend, hasData } = await probeGitHub({ owner, repo, token });
  let vault;
  let recoveryCode = null;
  if (!hasData) {
    ({ vault, recoveryCode } = await Vault.create(backend, password));
  } else if (recovery) {
    vault = await Vault.openWithRecovery(backend, recovery);
    await vault.changePassword(password);
  } else {
    vault = await Vault.open(backend, password);
  }
  setConn({ mode: 'github', owner, repo, meta: vault.meta, tokenBox: await encryptText(vault.key, token) });
  return { vault, recoveryCode };
}

async function githubVault(c, key, open) {
  const token = await decryptText(key, c.tokenBox);
  const backend = new GitHubBackend({ owner: c.owner, repo: c.repo, token });
  const vault = await open(backend);
  if (JSON.stringify(vault.meta) !== JSON.stringify(c.meta)) setConn({ ...c, meta: vault.meta });
  return vault;
}

export async function unlock(password) {
  const c = getConn();
  if (!c) throw new Error('還沒設定連線');
  if (c.mode === 'demo') return Vault.open(new LocalBackend(), password);
  const { key } = await openWithPassword(c.meta, password);
  return githubVault(c, key, (b) => Vault.open(b, password));
}

/** 忘記密碼：用復原碼打開，並設定新密碼 */
export async function unlockWithRecovery(code, newPassword) {
  const c = getConn();
  if (!c) throw new Error('還沒設定連線');
  let vault;
  if (c.mode === 'demo') {
    vault = await Vault.openWithRecovery(new LocalBackend(), code);
  } else {
    const { key } = await openWithRecovery(c.meta, code);
    vault = await githubVault(c, key, (b) => Vault.openWithRecovery(b, code));
  }
  await vault.changePassword(newPassword);
  afterPasswordChange(vault);
  return vault;
}

export function afterPasswordChange(vault) {
  const c = getConn();
  if (c && c.mode === 'github') setConn({ ...c, meta: vault.meta });
}

export async function updateToken(vault, token) {
  const c = getConn();
  if (!c || c.mode !== 'github') return;
  const backend = new GitHubBackend({ owner: c.owner, repo: c.repo, token });
  const info = await backend.checkRepo();
  if (!info.canPush) throw new Error('新的 token 對這個 repo 沒有寫入權限');
  vault.backend = backend;
  setConn({ ...c, tokenBox: await encryptText(vault.key, token) });
}
