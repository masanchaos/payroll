// 儲存後端：GitHub 私有 repo（正式）、瀏覽器 localStorage（試用模式）、記憶體（測試）
// 介面：get(path) → {text, sha} | null；put(path, text, sha, message) → 新 sha；list(dir) → 檔名陣列

const enc = new TextEncoder();
const dec = new TextDecoder();

export class ConflictError extends Error {
  constructor(msg = '檔案在別處被改過了，請重新整理後再存') {
    super(msg);
    this.name = 'ConflictError';
  }
}

export class AuthError extends Error {
  constructor(msg = 'GitHub token 無效或沒有權限') {
    super(msg);
    this.name = 'AuthError';
  }
}

function utf8ToB64(text) {
  const bytes = enc.encode(text);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function b64ToUtf8(b64) {
  const s = atob(b64.replace(/\s/g, ''));
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return dec.decode(bytes);
}

export class GitHubBackend {
  constructor({ owner, repo, token, fetchImpl }) {
    this.owner = owner;
    this.repo = repo;
    this.token = token;
    this.fetch = fetchImpl || ((...a) => fetch(...a));
    this.kind = 'github';
  }

  base() {
    return `https://api.github.com/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}`;
  }

  contentsUrl(path) {
    return `${this.base()}/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
  }

  async req(method, url, body) {
    const res = await this.fetch(url, {
      method,
      cache: 'no-store',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${this.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    return { status: res.status, ok: res.ok, data };
  }

  fail(r, what) {
    const msg = (r.data && r.data.message) || '';
    if (r.status === 401) throw new AuthError('GitHub token 無效或已過期');
    if (r.status === 403 && /rate limit/i.test(msg)) throw new Error('GitHub 請求次數用完了，請稍後再試');
    if (r.status === 403) throw new AuthError('GitHub token 沒有這個 repo 的寫入權限');
    if (r.status === 409 || r.status === 422) throw new ConflictError();
    throw new Error(`GitHub ${what}失敗（${r.status}${msg ? `：${msg}` : ''}）`);
  }

  async checkRepo() {
    const r = await this.req('GET', this.base());
    if (r.status === 404) throw new Error('找不到這個 repo（名稱打錯，或 token 沒授權這個 repo）');
    if (!r.ok) this.fail(r, '讀取 repo ');
    return {
      private: !!r.data.private,
      canPush: !!(r.data.permissions && r.data.permissions.push),
      defaultBranch: r.data.default_branch,
      fullName: r.data.full_name,
    };
  }

  async get(path) {
    const r = await this.req('GET', this.contentsUrl(path));
    if (r.status === 404) return null;
    if (!r.ok) this.fail(r, '讀檔');
    if (Array.isArray(r.data)) throw new Error(`${path} 是資料夾`);
    return { text: b64ToUtf8(r.data.content || ''), sha: r.data.sha };
  }

  async put(path, text, sha, message) {
    const body = { message: message || `更新 ${path}`, content: utf8ToB64(text) };
    if (sha) body.sha = sha;
    const r = await this.req('PUT', this.contentsUrl(path), body);
    if (!r.ok) this.fail(r, '存檔');
    return r.data.content.sha;
  }

  async list(dir) {
    const r = await this.req('GET', this.contentsUrl(dir));
    if (r.status === 404) return [];
    if (!r.ok) this.fail(r, '讀資料夾');
    return Array.isArray(r.data) ? r.data.filter((f) => f.type === 'file').map((f) => f.name) : [];
  }
}

/** 記憶體後端（測試用）；LocalBackend 以它為基礎 */
export class MemoryBackend {
  constructor() {
    this.files = new Map();
    this.seq = 0;
    this.kind = 'memory';
  }

  async get(path) {
    const f = this.files.get(path);
    return f ? { text: f.text, sha: f.sha } : null;
  }

  async put(path, text, sha) {
    const cur = this.files.get(path);
    if ((cur ? cur.sha : null) !== (sha || null)) throw new ConflictError();
    const newSha = `m${++this.seq}`;
    this.files.set(path, { text, sha: newSha });
    return newSha;
  }

  async list(dir) {
    const prefix = dir.endsWith('/') ? dir : `${dir}/`;
    return [...this.files.keys()]
      .filter((k) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/'))
      .map((k) => k.slice(prefix.length));
  }
}

/** 試用模式：資料（照樣加密）只存在這個瀏覽器的 localStorage */
export class LocalBackend extends MemoryBackend {
  constructor(storage = globalThis.localStorage, prefix = 'payroll.demo:') {
    super();
    this.storage = storage;
    this.prefix = prefix;
    this.kind = 'local';
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(prefix)) {
        try {
          this.files.set(k.slice(prefix.length), JSON.parse(storage.getItem(k)));
        } catch {
          /* 壞掉的就略過 */
        }
      }
    }
    this.seq = this.files.size + Date.now();
  }

  async put(path, text, sha, message) {
    const newSha = await super.put(path, text, sha, message);
    this.storage.setItem(this.prefix + path, JSON.stringify(this.files.get(path)));
    return newSha;
  }

  clearAll() {
    for (const k of [...this.files.keys()]) this.storage.removeItem(this.prefix + k);
    this.files.clear();
  }
}
