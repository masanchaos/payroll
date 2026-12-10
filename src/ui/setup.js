// 第一次設定、解鎖、忘記密碼
import { h, put, field, toast, errText, actionBtn } from './dom.js';
import {
  getConn,
  forgetConn,
  startDemo,
  probeGitHub,
  connectGitHub,
  unlock,
  unlockWithRecovery,
} from '../session.js';

const MIN_PW = 8;

function pwPair() {
  const a = h('input', { type: 'password', autocomplete: 'new-password', placeholder: `至少 ${MIN_PW} 個字` });
  const b = h('input', { type: 'password', autocomplete: 'new-password', placeholder: '再輸入一次' });
  return {
    els: [field('設定主密碼', a), field('確認主密碼', b)],
    get() {
      if (a.value.length < MIN_PW) throw new Error(`主密碼至少要 ${MIN_PW} 個字`);
      if (a.value !== b.value) throw new Error('兩次輸入的主密碼不一樣');
      return a.value;
    },
  };
}

/** 顯示復原碼，勾選確認後才繼續 */
function recoveryScreen(root, code, onDone) {
  const ok = h('input', { type: 'checkbox' });
  const go = h('button', { type: 'button', class: 'primary', disabled: true, onClick: onDone }, '繼續');
  ok.addEventListener('change', () => (go.disabled = !ok.checked));
  put(root, 
    h('div', { class: 'card narrow recovery' },
      h('h2', {}, '請把復原碼抄下來或印出來'),
      h('p', {}, '忘記主密碼時，只能用這組復原碼找回資料。它只會顯示這一次，請收在安全的地方（不要存在這台電腦上）。'),
      h('div', { class: 'code' }, code),
      h('div', { class: 'row' },
        h('button', { type: 'button', onClick: () => navigator.clipboard.writeText(code).then(() => toast('已複製')) }, '複製'),
        h('button', { type: 'button', onClick: () => window.print() }, '列印'),
      ),
      h('label', { class: 'check' }, ok, '我已經抄下或印出來了'),
      go,
    ),
  );
}

export function renderSetup(root, onUnlocked) {
  const conn = getConn();
  if (conn) return renderUnlock(root, conn, onUnlocked);

  const owner = h('input', { type: 'text', placeholder: '例如 masanchaos', autocomplete: 'off' });
  const repo = h('input', { type: 'text', value: 'payroll-data', autocomplete: 'off' });
  const token = h('input', { type: 'password', placeholder: 'github_pat_…', autocomplete: 'off' });
  const step2 = h('div');

  const check = actionBtn('檢查連線', async () => {
    const args = { owner: owner.value.trim(), repo: repo.value.trim(), token: token.value.trim() };
    if (!args.owner || !args.repo || !args.token) throw new Error('三個欄位都要填');
    const { hasData, info } = await probeGitHub(args);
    if (!hasData) {
      const pw = pwPair();
      put(step2, 
        h('p', { class: 'ok' }, `✔ 已連上 ${info.fullName}（私有），裡面還沒有薪資資料，設定主密碼就能開始。`),
        ...pw.els,
        actionBtn('建立', async () => {
          const { vault, recoveryCode } = await connectGitHub({ ...args, password: pw.get() });
          recoveryScreen(root, recoveryCode, () => onUnlocked(vault));
        }, { class: 'primary' }),
      );
    } else {
      const pw = h('input', { type: 'password', autocomplete: 'current-password' });
      put(step2, 
        h('p', { class: 'ok' }, `✔ 已連上 ${info.fullName}，裡面已經有薪資資料。`),
        field('主密碼', pw),
        actionBtn('連線並解鎖', async () => {
          const { vault } = await connectGitHub({ ...args, password: pw.value });
          onUnlocked(vault);
        }, { class: 'primary' }),
      );
    }
  }, { class: 'primary' });

  const demoPw = h('input', { type: 'password', placeholder: `至少 ${MIN_PW} 個字` });
  put(root, 
    h('div', { class: 'setup' },
      h('h1', {}, '出勤薪資'),
      h('p', { class: 'muted' }, '資料會先用你的主密碼加密，才存到你自己的 GitHub 私有 repo；這個網頁和 GitHub 都看不到內容。'),
      h('div', { class: 'card' },
        h('h2', {}, '連到 GitHub 私有 repo'),
        h('p', { class: 'muted' }, '要先準備：一個私有 repo，和一把只授權這個 repo、Contents 可讀寫的 fine-grained token（步驟見 README）。'),
        field('GitHub 帳號', owner),
        field('私有 repo 名稱', repo),
        field('Token', token, 'token 會用主密碼加密後存在這台電腦的瀏覽器裡'),
        check,
        step2,
      ),
      h('div', { class: 'card' },
        h('h2', {}, '先用試用模式'),
        h('p', { class: 'muted' }, '資料只存在這個瀏覽器（一樣加密），不會上傳。之後要正式使用請改連 GitHub，試用資料不會搬過去。'),
        field('主密碼', demoPw),
        actionBtn('開始試用', async () => {
          if (demoPw.value.length < MIN_PW) throw new Error(`主密碼至少要 ${MIN_PW} 個字`);
          const { vault, recoveryCode } = await startDemo(demoPw.value);
          if (recoveryCode) recoveryScreen(root, recoveryCode, () => onUnlocked(vault));
          else onUnlocked(vault);
        }),
      ),
    ),
  );
}

function renderUnlock(root, conn, onUnlocked) {
  const pw = h('input', { type: 'password', autocomplete: 'current-password', autofocus: true });
  const msg = h('p', { class: 'err' });
  const doUnlock = async () => {
    msg.textContent = '';
    try {
      onUnlocked(await unlock(pw.value));
    } catch (e) {
      msg.textContent = e.name === 'WrongSecretError' ? '主密碼不對' : errText(e);
    }
  };
  pw.addEventListener('keydown', (e) => e.key === 'Enter' && doUnlock());
  const where = conn.mode === 'demo' ? '試用模式（資料在這個瀏覽器）' : `GitHub：${conn.owner}/${conn.repo}`;
  put(root, 
    h('div', { class: 'setup' },
      h('div', { class: 'card narrow' },
        h('h1', {}, '🔒 出勤薪資'),
        h('p', { class: 'muted' }, where),
        field('主密碼', pw),
        actionBtn('解鎖', doUnlock, { class: 'primary' }),
        msg,
        h('details', {},
          h('summary', {}, '忘記主密碼'),
          renderRecovery(onUnlocked),
        ),
        h('details', {},
          h('summary', {}, '中斷這台電腦的連線'),
          h('p', { class: 'muted' }, conn.mode === 'demo'
            ? '只會忘記連線設定，試用資料還留在瀏覽器裡。'
            : 'GitHub 上的資料不會刪除；之後可以用 token＋主密碼重新連線。'),
          h('button', {
            type: 'button',
            class: 'danger',
            onClick: () => {
              if (confirm('確定要中斷連線嗎？')) {
                forgetConn();
                location.reload();
              }
            },
          }, '中斷連線'),
        ),
      ),
    ),
  );
  setTimeout(() => pw.focus(), 0);
}

function renderRecovery(onUnlocked) {
  const code = h('input', { type: 'text', placeholder: 'XXXXX-XXXXX-XXXXX-XXXXX-XXXXX', autocomplete: 'off' });
  const pw = pwPair();
  return h('div', {},
    field('復原碼', code),
    ...pw.els,
    actionBtn('用復原碼解鎖並設定新密碼', async () => {
      const newPw = pw.get();
      try {
        onUnlocked(await unlockWithRecovery(code.value, newPw));
        toast('主密碼已更新');
      } catch (e) {
        if (e.name === 'WrongSecretError') throw new Error('復原碼不對');
        throw e;
      }
    }),
  );
}
