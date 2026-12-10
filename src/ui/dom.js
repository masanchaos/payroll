// 迷你 DOM 工具：h('div', {class:'x', onClick}, ...children)

const PROPS = new Set(['value', 'checked', 'disabled', 'selected', 'readOnly', 'open', 'min', 'max', 'step']);

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (PROPS.has(k)) el[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c == null || c === false || c === true) continue;
    if (Array.isArray(c)) append(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

/** 清空再放入（略過 null／false，不會印出 "null"） */
export function put(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

/** 欄位：標籤＋輸入＋說明 */
export function field(label, input, hint) {
  return h('label', { class: 'field' }, h('span', { class: 'lbl' }, label), input, hint ? h('small', { class: 'hint' }, hint) : null);
}

export function selectEl(options, value, onChange, props = {}) {
  return h(
    'select',
    { ...props, onChange: (e) => onChange(e.target.value) },
    options.map(([v, label]) => h('option', { value: v, selected: String(v) === String(value) }, label)),
  );
}

export function numInput(value, onChange, props = {}) {
  return h('input', {
    type: 'number',
    inputmode: 'decimal',
    value: value ?? '',
    ...props,
    onChange: (e) => onChange(e.target.value === '' ? '' : Number(e.target.value)),
  });
}

export function textInput(value, onChange, props = {}) {
  return h('input', { type: 'text', value: value ?? '', ...props, onChange: (e) => onChange(e.target.value) });
}

let toastTimer = null;
export function toast(msg, kind = 'ok') {
  let el = document.getElementById('toast');
  if (!el) {
    el = h('div', { id: 'toast' });
    document.body.append(el);
  }
  el.textContent = msg;
  el.className = `show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = ''), kind === 'err' ? 8000 : 3000);
}

export function errText(e) {
  return (e && e.message) || String(e);
}

/** 按鈕：執行中自動 disable，錯誤跳 toast */
export function actionBtn(label, fn, props = {}) {
  const btn = h('button', {
    type: 'button',
    ...props,
    onClick: async () => {
      btn.disabled = true;
      try {
        await fn();
      } catch (e) {
        console.error(e);
        toast(errText(e), 'err');
      } finally {
        btn.disabled = false;
      }
    },
  }, label);
  return btn;
}

export function downloadText(filename, text, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 用指定的 class 列印（CSS 決定哪些區塊印出來） */
export function printWith(cls) {
  document.body.classList.add(cls);
  const done = () => {
    document.body.classList.remove(cls);
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}
