// 加密保險箱：在後端上讀寫加密 JSON，每次寫完都讀回來比對
import {
  createKeyset,
  openWithPassword,
  openWithRecovery,
  rewrapPassword,
  encryptJSON,
  decryptJSON,
  KDF_ITER,
} from '../crypto.js';

export const META_PATH = 'meta.json';
export const dataPath = (name) => `data/${name}.enc.json`;

export class VerifyError extends Error {
  constructor(path) {
    super(`存檔後讀回來的內容不一致（${path}），請重新整理確認`);
    this.name = 'VerifyError';
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 寫入並讀回比對；不一致會重讀幾次（GitHub 偶爾有延遲） */
export async function putVerified(backend, path, text, sha, message, { retries = 3, delayMs = 800 } = {}) {
  const newSha = await backend.put(path, text, sha, message);
  for (let i = 0; i <= retries; i++) {
    const back = await backend.get(path);
    if (back && back.text === text) return back.sha || newSha;
    if (i < retries) await sleep(delayMs);
  }
  throw new VerifyError(path);
}

export class Vault {
  constructor(backend, key, rawDek, meta, metaSha) {
    this.backend = backend;
    this.key = key;
    this.rawDek = rawDek;
    this.meta = meta;
    this.metaSha = metaSha;
    this.shas = new Map();
  }

  static async readMeta(backend) {
    const f = await backend.get(META_PATH);
    return f ? { meta: JSON.parse(f.text), sha: f.sha } : null;
  }

  /** 第一次建立：產生金鑰、寫 meta.json；回傳 { vault, recoveryCode } */
  static async create(backend, password, { iterations = KDF_ITER } = {}) {
    if (await backend.get(META_PATH)) throw new Error('這個 repo 已經有薪資資料了，請改用「連到既有資料」');
    const ks = await createKeyset(password, iterations);
    const text = JSON.stringify(ks.meta, null, 2);
    const sha = await putVerified(backend, META_PATH, text, null, '建立加密金鑰');
    return { vault: new Vault(backend, ks.key, ks.rawDek, ks.meta, sha), recoveryCode: ks.recoveryCode };
  }

  static async open(backend, password) {
    const m = await Vault.readMeta(backend);
    if (!m) throw new Error('這個 repo 還沒有薪資資料');
    const { key, rawDek } = await openWithPassword(m.meta, password);
    return new Vault(backend, key, rawDek, m.meta, m.sha);
  }

  static async openWithRecovery(backend, code) {
    const m = await Vault.readMeta(backend);
    if (!m) throw new Error('這個 repo 還沒有薪資資料');
    const { key, rawDek } = await openWithRecovery(m.meta, code);
    return new Vault(backend, key, rawDek, m.meta, m.sha);
  }

  async changePassword(newPassword, { iterations = KDF_ITER } = {}) {
    const meta = await rewrapPassword(this.meta, this.rawDek, newPassword, iterations);
    const text = JSON.stringify(meta, null, 2);
    this.metaSha = await putVerified(this.backend, META_PATH, text, this.metaSha, '更換主密碼');
    this.meta = meta;
  }

  /** 讀一份資料；不存在回 null */
  async load(name) {
    const f = await this.backend.get(dataPath(name));
    if (!f) {
      this.shas.set(name, null);
      return null;
    }
    this.shas.set(name, f.sha);
    return decryptJSON(this.key, JSON.parse(f.text));
  }

  async save(name, obj, message) {
    const text = JSON.stringify(await encryptJSON(this.key, obj));
    let sha = this.shas.get(name);
    if (sha === undefined) {
      const cur = await this.backend.get(dataPath(name));
      sha = cur ? cur.sha : null;
    }
    const newSha = await putVerified(this.backend, dataPath(name), text, sha, message || `更新 ${name}`);
    this.shas.set(name, newSha);
  }

  /** 已存在的月份 ['2027-01', ...] */
  async listMonths() {
    const names = await this.backend.list('data/months');
    return names
      .map((n) => /^(\d{4}-\d{2})\.enc\.json$/.exec(n))
      .filter(Boolean)
      .map((m) => m[1])
      .sort();
  }
}
