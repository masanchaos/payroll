// 加密：資料用隨機的資料金鑰（DEK，AES-256-GCM）加密；
// DEK 再分別用「主密碼」和「復原碼」各包一份（PBKDF2-SHA256 → AES-GCM），存在 meta.json。
// 這樣改密碼只要重包 DEK，不用重加密全部資料；忘記密碼可以用復原碼。

const enc = new TextEncoder();
const dec = new TextDecoder();
export const KDF_ITER = 600000;

export function b64(bytes) {
  bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function unb64(str) {
  const s = atob(str);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function randomBytes(n) {
  return crypto.getRandomValues(new Uint8Array(n));
}

async function deriveKey(secret, salt, iterations = KDF_ITER) {
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function importDek(raw) {
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function wrap(secret, rawDek, iterations) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const kek = await deriveKey(secret, salt, iterations);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, kek, rawDek);
  return { salt: b64(salt), iv: b64(iv), ct: b64(ct), iter: iterations };
}

async function unwrap(secret, w) {
  const kek = await deriveKey(secret, unb64(w.salt), w.iter || KDF_ITER);
  try {
    const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(w.iv) }, kek, unb64(w.ct));
    return new Uint8Array(raw);
  } catch {
    throw new WrongSecretError();
  }
}

export class WrongSecretError extends Error {
  constructor() {
    super('密碼或復原碼不對');
    this.name = 'WrongSecretError';
  }
}

/** 復原碼：25 碼英數（約 125 bit），分 5 組 */
export function newRecoveryCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(25);
  const chars = Array.from(bytes, (b) => alphabet[b % 32]);
  return [0, 5, 10, 15, 20].map((i) => chars.slice(i, i + 5).join('')).join('-');
}

export function normalizeRecovery(code) {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** 建新的金鑰組：回傳 { meta, key, recoveryCode } */
export async function createKeyset(password, iterations = KDF_ITER) {
  const rawDek = randomBytes(32);
  const recoveryCode = newRecoveryCode();
  const meta = {
    v: 1,
    createdAt: new Date().toISOString(),
    pw: await wrap(password, rawDek, iterations),
    rc: await wrap(normalizeRecovery(recoveryCode), rawDek, iterations),
  };
  return { meta, key: await importDek(rawDek), rawDek, recoveryCode };
}

export async function openWithPassword(meta, password) {
  const raw = await unwrap(password, meta.pw);
  return { key: await importDek(raw), rawDek: raw };
}

export async function openWithRecovery(meta, code) {
  const raw = await unwrap(normalizeRecovery(code), meta.rc);
  return { key: await importDek(raw), rawDek: raw };
}

/** 換主密碼：用目前的 DEK 重包一份密碼版，復原碼那份不變 */
export async function rewrapPassword(meta, rawDek, newPassword, iterations = KDF_ITER) {
  return { ...meta, pw: await wrap(newPassword, rawDek, iterations), updatedAt: new Date().toISOString() };
}

export async function encryptJSON(key, obj) {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
  return { v: 1, iv: b64(iv), ct: b64(ct) };
}

export async function decryptJSON(key, box) {
  if (!box || box.v !== 1) throw new Error('檔案格式不對');
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.ct));
  return JSON.parse(dec.decode(pt));
}

export async function encryptText(key, text) {
  return encryptJSON(key, { t: text });
}

export async function decryptText(key, box) {
  return (await decryptJSON(key, box)).t;
}
