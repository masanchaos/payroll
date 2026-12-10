// 迷你測試框架：在瀏覽器開 tests/index.html 就會跑
const cases = [];

export function test(name, fn) {
  cases.push({ name, fn });
}

const show = (v) => JSON.stringify(v);

export function eq(actual, expected, msg = '') {
  if (show(actual) !== show(expected)) {
    throw new Error(`${msg ? `${msg}：` : ''}預期 ${show(expected)}，實際 ${show(actual)}`);
  }
}

export function ok(cond, msg = '條件不成立') {
  if (!cond) throw new Error(msg);
}

export async function rejects(promiseOrFn, errName, msg = '') {
  try {
    await (typeof promiseOrFn === 'function' ? promiseOrFn() : promiseOrFn);
  } catch (e) {
    if (errName && e.name !== errName) throw new Error(`${msg}預期 ${errName}，實際 ${e.name}：${e.message}`);
    return e;
  }
  throw new Error(`${msg}應該要丟錯卻沒有`);
}

export async function run(out) {
  let pass = 0;
  const fails = [];
  for (const c of cases) {
    const li = document.createElement('li');
    try {
      await c.fn();
      pass++;
      li.textContent = `✔ ${c.name}`;
      li.className = 'pass';
    } catch (e) {
      fails.push(c.name);
      li.textContent = `✘ ${c.name} — ${e.message}`;
      li.className = 'fail';
      console.error(c.name, e);
    }
    out.append(li);
  }
  const summary = `${fails.length ? 'FAIL' : 'PASS'}：${pass} 通過、${fails.length} 失敗`;
  document.title = summary;
  document.getElementById('summary').textContent = summary;
  return { pass, fails };
}
