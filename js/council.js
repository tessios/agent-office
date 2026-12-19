/* ============================================================================
   기술 토의 소집 (v3.4)
   - 사용자가 브라우저에서 주제·보고서를 넣고 소집하면
     1) 비공개 저장소 B(pickle-mac-control)에 '[기술토의]' 이슈를 열고
     2) 워크플로가 이슈 댓글로 남기는 진행 상황을 폴링해 보여 주며
     3) 완료되면 이슈의 결과 요약을 띄우고 사무실 회의록을 새로 고친다.
   - GitHub 토큰은 B의 Issues 권한만 가진다(이 브라우저 localStorage에만).
     이 권한으로는 맥에서 명령을 실행할 수 없다. 토큰은 저장소·서버로 보내지 않는다.
   ========================================================================== */

const REPO_B = 'tessios/pickle-mac-control';
const API = 'https://api.github.com';
const PAT_KEY = 'agent_office_council_pat_v1';
const RUN_KEY = 'agent_office_council_run_v1';
/* v4.4 — ?demo=1 전시용 데모: 토큰을 읽지 않고 소집을 안내만 한다 */
const DEMO = new URLSearchParams(location.search).get('demo') === '1';
const MAX_TOPIC = 80;
const MAX_BODY = 8000;
const XP_PER_COUNCIL = 40;
const AI_LABEL = { claude: '클로드', gemini: '제미나이', gpt: 'GPT' };
const TITLE_PREFIX = '[기술토의]';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nowIso = () => new Date().toISOString();

const S = { open: false, token: '', run: null, timer: null, poll: null, polling: false, opener: null };

/* ---------------------------------------------------------------- 토큰 */
function loadPat() {
  if (DEMO) { S.token = ''; return; }
  try {
    const hashMatch = location.hash.match(/[#&]token=([^&]+)/);
    if (hashMatch) {
      const t = decodeURIComponent(hashMatch[1]).trim();
      if (t.startsWith('github_pat_') || t.startsWith('ghp_')) {
        savePat(t);
        try { history.replaceState(null, '', location.pathname + location.search); } catch (_) {}
      }
    }
    S.token = localStorage.getItem(PAT_KEY) || '';
  } catch (e) { S.token = ''; }
}
function savePat(v) {
  S.token = v;
  try { v ? localStorage.setItem(PAT_KEY, v) : localStorage.removeItem(PAT_KEY); } catch (e) {}
}
function masked(t) { return t.length <= 12 ? t.slice(0, 4) + '…' : t.slice(0, 11) + '…' + t.slice(-4); }

/* ---------------------------------------------------------------- 실행 상태 저장 */
function loadRun() {
  try { S.run = JSON.parse(localStorage.getItem(RUN_KEY) || 'null'); } catch (e) { S.run = null; }
  if (!S.run || !S.run.request_id) S.run = null;
  if (S.run) {
    const age = Date.now() - new Date(S.run.startedAt || 0).getTime();
    if (age > 60 * 60 * 1000 && !['done', 'error'].includes(S.run.phase)) S.run = null;
  }
}
function saveRun() {
  try { S.run ? localStorage.setItem(RUN_KEY, JSON.stringify(S.run)) : localStorage.removeItem(RUN_KEY); } catch (e) {}
}

/* ---------------------------------------------------------------- GitHub */
async function gh(path, opt = {}) {
  const { method = 'GET', body, token = S.token, accept = 'application/vnd.github+json' } = opt;
  const headers = { Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  } catch (e) {
    const err = new Error('네트워크에 연결하지 못했습니다. 연결을 확인해 주세요.');
    err.kind = 'network';
    throw err;
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = { message: text }; }
  if (!res.ok) {
    const err = new Error(ghMessage(res.status, data));
    err.status = res.status; err.data = data;
    throw err;
  }
  return { status: res.status, data };
}

function ghMessage(status, data) {
  const m = String(data?.message || '');
  if (status === 401) return '토큰이 만료됐거나 올바르지 않습니다. GitHub 토큰을 다시 넣어 주세요.';
  if (status === 403) {
    if (/rate limit/i.test(m)) return 'GitHub 호출 한도에 걸렸습니다. 잠시 뒤 다시 시도해 주세요.';
    return '토큰에 이 저장소의 Issues 권한이 없습니다. 토큰 안내의 4단계를 확인해 주세요.';
  }
  if (status === 404) return '저장소를 찾을 수 없습니다. 토큰의 저장소 선택에 pickle-mac-control이 들어 있는지 확인해 주세요.';
  if (status === 410) return 'Issues가 꺼져 있는 저장소입니다. 저장소 설정에서 Issues를 켜 주세요.';
  if (status === 422) return 'GitHub이 입력을 거부했습니다. 주제·본문 길이를 확인해 주세요.';
  if (status >= 500) return 'GitHub 서버가 응답하지 않습니다. 잠시 뒤 다시 시도해 주세요.';
  return m ? `GitHub 오류 (${status}): ${m}` : `GitHub 오류 (${status})`;
}

/* ---------------------------------------------------------------- 화면 */
function paintPat() {
  const state = $('#cxPatState');
  if (!state) return;
  state.textContent = S.token ? '설정됨 · ' + masked(S.token) : '설정 안 됨';
  state.dataset.on = S.token ? '1' : '0';
  const input = $('#cxPat');
  if (input) input.value = '';
  const save = $('#cxPatSave');
  if (save) save.textContent = S.token ? '교체' : '저장';
}
function openPat(force) {
  const d = $('#cxPatBox');
  if (!d) return;
  d.open = true;
  if (force) d.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function setFormError(msg) {
  const el = $('#cxError');
  if (!el) return;
  el.textContent = msg || '';
  el.classList.toggle('hidden', !msg);
}

function openCouncil() {
  if (DEMO) { window.__officeToast?.('데모 화면입니다 — 기술 토의 소집은 샘플에서 지원하지 않습니다'); return; }
  const wrap = $('#cxWrap');
  if (!wrap) return;
  S.opener = document.activeElement;
  wrap.classList.remove('hidden');
  S.open = true;
  document.body.style.overflow = 'hidden';
  paintPat();
  paintRun();
  setTimeout(() => {
    const busy = S.run && !['done', 'error'].includes(S.run.phase);
    (busy ? $('#cxClose') : $('#cxTopic'))?.focus({ preventScroll: true });
  }, 60);
  if (S.run && !['done', 'error'].includes(S.run.phase)) resumeRun();
}

function closeCouncil() {
  const wrap = $('#cxWrap');
  if (!wrap) return;
  wrap.classList.add('hidden');
  S.open = false;
  document.body.style.overflow = '';
  clearInterval(S.timer); S.timer = null;
  clearTimeout(S.poll); S.poll = null;
  S.polling = false;
  try { S.opener?.focus?.({ preventScroll: true }); } catch (e) {}
  S.opener = null;
}

/* ---------------------------------------------------------------- 폼 → 소집 */
function readForm() {
  return {
    topic: ($('#cxTopic')?.value || '').trim().replace(/\s+/g, ' '),
    body: ($('#cxBody')?.value || '').trim(),
    participants: $$('#cxParticipants input[type=checkbox]').filter(x => x.checked).map(x => x.value),
    mode: $('#cxMode input[type=radio]:checked')?.value || 'sequential',
    cross: $('#cxCross') ? !!$('#cxCross').checked : true,
  };
}
function validate(f) {
  if (f.topic.length < 2) return '주제를 2자 이상 적어 주세요.';
  if (f.topic.length > MAX_TOPIC) return `주제는 ${MAX_TOPIC}자까지입니다.`;
  if (f.body.length < 20) return '검토할 보고서·기술 내용을 20자 이상 붙여넣어 주세요.';
  if (f.body.length > MAX_BODY) return `본문은 ${MAX_BODY.toLocaleString()}자까지입니다. (${f.body.length.toLocaleString()}자)`;
  if (!f.participants.length) return '참여할 AI를 하나 이상 골라 주세요.';
  return '';
}
function newRequestId() {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `tc-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}-${Math.random().toString(36).slice(2, 6)}`;
}
function needPat() {
  if (S.token) return true;
  openPat(true);
  setFormError('GitHub 토큰이 필요합니다. 아래 “GitHub 토큰”을 펼쳐 1분 안내대로 넣어 주세요.');
  return false;
}

async function startCouncil() {
  if (DEMO) { setFormError('데모 화면입니다 — 기술 토의 소집은 전시용 데모에서 동작하지 않습니다.'); return; }
  if (S.polling) return;
  if (S.run && !['done', 'error'].includes(S.run.phase)) return;   // 이미 진행 중이면 무시
  setFormError('');
  const f = readForm();
  const bad = validate(f);
  if (bad) { setFormError(bad); return; }
  if (!needPat()) return;

  const btn = $('#cxRun');
  btn.disabled = true;          // 접수 중 중복 클릭을 막는다
  btn.textContent = '접수 중…';
  const id = newRequestId();
  S.run = {
    request_id: id, topic: f.topic, participants: f.participants, mode: f.mode, cross: f.cross,
    phase: 'sending', startedAt: nowIso(), message: '비공개 저장소에 안건을 올리는 중', issue: null, issueUrl: null,
  };
  saveRun();
  paintRun();

  try {
    const payload = { request_id: id, topic: f.topic, body: f.body, participants: f.participants, mode: f.mode, cross_check: f.cross, created_at: nowIso(), client: 'agent-office' };
    const body = '기술 토의 소집 요청입니다. 아래 JSON은 에이전트 사무실 화면이 만든 값입니다.\n\n'
      + `- 교차검증 순찰: ${f.cross ? '포함' : '생략'} (cross_check=${f.cross})\n\n`
      + '```json\n' + JSON.stringify(payload, null, 2) + '\n```\n';
    const { data } = await gh(`/repos/${REPO_B}/issues`, {
      method: 'POST',
      body: { title: `${TITLE_PREFIX} ${f.topic}`, body },
    });
    S.run.issue = data.number;
    S.run.issueUrl = data.html_url;
    S.run.phase = 'queued';
    S.run.message = '러너가 이슈를 확인하고 시작하기를 기다립니다';
    saveRun();
    paintRun();
    try { $('#cxStatus')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) {}
    schedulePoll(4000);
  } catch (e) {
    failRun(e);
  }
  paintRun();
}

function schedulePoll(delay) {
  clearTimeout(S.poll);
  S.poll = setTimeout(pollOnce, delay);
}

async function pollOnce() {
  if (!S.run || ['done', 'error'].includes(S.run.phase) || !S.run.issue) return;
  if (!S.token) { failRun(Object.assign(new Error('토큰이 없습니다. GitHub 토큰을 다시 넣어 주세요.'), { status: 401 })); return; }
  S.polling = true;
  let changed = false;
  try {
    const { data: issue } = await gh(`/repos/${REPO_B}/issues/${S.run.issue}`);
    const { data: comments } = await gh(`/repos/${REPO_B}/issues/${S.run.issue}/comments?per_page=100`);
    const list = Array.isArray(comments) ? comments : [];
    let lastProgress = null, result = null;
    for (const c of list) {
      const t = String(c.body || '');
      const mRes = t.match(/<!--council-result\s*(\{[\s\S]*?\})\s*-->/);
      if (mRes) { try { result = JSON.parse(mRes[1]); } catch (e) {} }
      const m = t.match(/<!--council\s*(\{[\s\S]*?\})\s*-->/);
      if (m) { try { lastProgress = JSON.parse(m[1]); } catch (e) {} }
    }
    if (lastProgress) {
      const ph = lastProgress.phase;
      const map = { running: 'running', claude: 'running', gemini: 'running', gpt: 'running', cross: 'cross', cross_check: 'cross', synth: 'apply', publish: 'apply' };
      const next = map[ph] || S.run.phase;
      if (next !== S.run.phase) { S.run.phase = next; changed = true; }
      if (lastProgress.message && lastProgress.message !== S.run.message) { S.run.message = lastProgress.message; changed = true; }
      if (lastProgress.ai) { S.run.current = lastProgress.ai; }
    }
    if (result) {
      S.run.result = result;
      if (result.ok === false || result.status === 'failed') {
        S.run.phase = 'error';
        S.run.error = result.error || '기술 토의를 마치지 못했습니다.';
      } else {
        S.run.phase = 'done';
        S.run.applied = !!result.applied;
        S.run.message = result.applied ? '회의록에 반영했습니다' : '회의록을 정리했습니다(사무실 반영은 아래 안내 참고)';
      }
      S.run.finishedAt = nowIso();
      changed = true;
      saveRun();
      paintRun();
      if (result.ok !== false) {
        try { window.__officeReload?.(false); } catch (e) {}
      }
      S.polling = false;
      return;
    }
    if (issue?.state === 'closed') {
      throw Object.assign(new Error('이슈가 결과 없이 닫혔습니다. 실행 로그를 확인해 주세요.'), { status: 0 });
    }
    if (changed) { saveRun(); paintRun(); }
  } catch (e) {
    if (e.status === 401 || e.status === 403 || e.status === 404) { failRun(e); S.polling = false; return; }
    S.run.message = e.message || '상태를 확인하지 못했습니다';
    paintRun();
  } finally {
    S.polling = false;
  }
  if (!S.run || ['done', 'error'].includes(S.run.phase)) return;
  const elapsed = Date.now() - new Date(S.run.startedAt).getTime();
  if (elapsed > 40 * 60 * 1000) {
    S.run.phase = 'error';
    S.run.error = '40분이 지났습니다. 러너가 밀려 있을 수 있습니다 — 이슈에서 상태를 확인해 주세요.';
    saveRun(); paintRun();
    return;
  }
  schedulePoll(elapsed < 180000 ? 10000 : 20000);
}

function resumeRun() {
  if (!S.run || ['done', 'error'].includes(S.run.phase)) return;
  if (!S.token) { paintRun(); return; }
  schedulePoll(1200);
}
function failRun(e) {
  if (!S.run) return;
  if (S.run.phase !== 'error') S.run.failAt = S.run.phase;
  S.run.phase = 'error';
  S.run.error = e?.message || '알 수 없는 오류가 발생했습니다.';
  S.run.finishedAt = nowIso();
  saveRun();
  paintRun();
}

/* ---------------------------------------------------------------- 그리기 */
const STEPS = [
  { key: 'sending', label: '안건 접수', note: '비공개 저장소에 이슈로 올립니다' },
  { key: 'queued', label: '러너 대기', note: '맥 러너가 시작하기를 기다립니다' },
  { key: 'running', label: 'AI 토의', note: '참여 AI가 차례로 검토합니다' },
  { key: 'cross', label: '교차검증 순찰', note: '숫자·단위 · 보안/익명화 · 논리만 골라 짚는 검수 턴' },
  { key: 'apply', label: '회의록 정리', note: '종합하고 사무실에 반영합니다' },
];
const ORDER = ['sending', 'queued', 'running', 'cross', 'apply', 'done'];
function stepState(key) {
  const cur = S.run?.phase || '';
  const k = ORDER.indexOf(key);
  if (cur === 'done') return 'done';
  if (cur === 'error') {
    const at = Math.max(0, ORDER.indexOf(S.run?.failAt || ''));
    if (k < at) return 'done';
    return k === at ? 'fail' : 'wait';
  }
  const i = ORDER.indexOf(cur);
  if (i < 0 || k < 0) return 'wait';
  if (k < i) return 'done';
  if (k === i) return 'doing';
  return 'wait';
}
function elapsedText() {
  if (!S.run?.startedAt) return '';
  const end = S.run.finishedAt ? new Date(S.run.finishedAt).getTime() : Date.now();
  const s = Math.max(0, Math.round((end - new Date(S.run.startedAt).getTime()) / 1000));
  const m = Math.floor(s / 60);
  return m ? `${m}분 ${s % 60}초` : `${s}초`;
}

function paintRun() {
  const box = $('#cxStatus');
  if (!box) return;
  box.classList.toggle('hidden', !S.run);
  if (!S.run) { clearInterval(S.timer); S.timer = null; return; }
  const running = !['done', 'error'].includes(S.run.phase);
  $('#cxPhase').textContent = { error: '실패', done: '완료' }[S.run.phase] || '진행 중';
  $('#cxPhase').dataset.phase = S.run.phase;
  $('#cxElapsed').textContent = elapsedText();
  $('#cxStatusMsg').textContent = S.run.error || S.run.message || '';
  const log = $('#cxLogLink');
  if (log) {
    if (S.run.issueUrl) log.href = S.run.issueUrl;
    log.classList.toggle('hidden', !S.run.issueUrl);
    log.textContent = '이슈·실행 기록 보기';
  }
  $('#cxSteps').innerHTML = STEPS
    .filter(st => !(st.key === 'cross' && S.run.cross === false))
    .map(st => {
      const s = stepState(st.key);
      return `<li data-s="${s}"><i></i><div><b>${esc(st.label)}</b><span>${esc(st.note)}</span></div></li>`;
    }).join('');
  $$('#cxForm input, #cxForm textarea').forEach(el => { el.disabled = running; });
  $('#cxRun').disabled = running;
  $('#cxRun').textContent = running ? '진행 중…' : '토의 소집';
  $('#cxNew').classList.toggle('hidden', running);
  if (running && !S.timer) S.timer = setInterval(() => {
    const el = $('#cxElapsed');
    if (el) el.textContent = elapsedText();
  }, 1000);
  if (!running) { clearInterval(S.timer); S.timer = null; }
  paintResult();
}

function crossGroups(cc) {
  if (!cc) return [];
  const asList = v => (Array.isArray(v) ? v : [v])
    .flatMap(x => String(x ?? '').split(/\r?\n+/))
    .map(s => s.replace(/^[-*·•\s]+/, '').trim())
    .filter(Boolean);
  if (Array.isArray(cc) || typeof cc === 'string') {
    const items = asList(cc);
    return items.length ? [{ label: '검수', cls: 'num', items }] : [];
  }
  const defs = [
    ['numbers', '숫자·단위', 'num', ['숫자', '단위']],
    ['security', '보안·익명화', 'sec', ['보안', '익명화', '보안·익명화']],
    ['logic', '논리', 'logk', ['논리', '논리 허점']],
  ];
  const out = [];
  for (const [key, label, cls, alias] of defs) {
    let v;
    for (const n of [key, label, ...alias]) { if (cc[n] != null && cc[n] !== '') { v = cc[n]; break; } }
    if (v == null) continue;
    const items = asList(v);
    if (items.length) out.push({ label, cls, items });
  }
  return out;
}
function crossBlockHTML(cc) {
  const groups = crossGroups(cc);
  if (!groups.length) return '';
  const rows = groups.map(g => `<div class="cross-row" data-k="${g.cls}">
      <dt>${esc(g.label)}</dt>
      <dd>${g.items.map(i => `<span${/^없음[.。]?$/.test(i) ? ' class="none"' : ''}>${esc(i)}</span>`).join('')}</dd>
    </div>`).join('');
  return `<div class="crossblock result">
    <div class="cross-h"><span class="cross-tag">교차검증 체크</span><span class="cross-sub">지적만 남깁니다 · 자동 수정 없음</span></div>
    <dl>${rows}</dl>
  </div>`;
}

function paintResult() {
  const box = $('#cxResult');
  if (!box) return;
  const r = S.run?.result;
  if (!r || S.run.phase !== 'done') { box.classList.add('hidden'); box.innerHTML = ''; return; }
  const sum = r.summary || {};
  const people = (r.participants || []).map(p => (typeof p === 'string' ? { id: p, ok: true } : p));
  const ok = people.filter(p => p.ok !== false).map(p => AI_LABEL[p.id] || p.label || p.id);
  const failed = people.filter(p => p.ok === false).map(p => `${AI_LABEL[p.id] || p.id}${p.error ? `(${String(p.error).slice(0, 20)})` : ''}`);
  const applied = r.applied
    ? ` · 경험치 +${XP_PER_COUNCIL} (${ok.join(', ')})`
    : '';
  const cc = r.cross_check || sum.cross_check || null;
  const crossHTML = crossBlockHTML(cc);
  box.classList.remove('hidden');
  box.innerHTML = `
    <div class="cx-rhead"><span class="cx-badge">${r.applied ? '회의록에 반영됨' : '회의록 정리됨'}</span><span class="cx-when">${esc(r.status === 'partial' ? '일부 참여' : '완료')}</span></div>
    <h4 class="cx-ragenda">${esc(sum.agenda || r.topic || '')}</h4>
    ${sum.decision ? `<p class="cx-rdec"><b>결정</b><span>${esc(sum.decision)}</span></p>` : ''}
    ${sum.next ? `<p class="cx-rnext"><b>다음</b><span>${esc(sum.next)}</span></p>` : ''}
    ${sum.dissent ? `<p class="cx-rnext"><b>이견</b><span>${esc(sum.dissent)}</span></p>` : ''}
    ${crossHTML || (S.run.cross === false ? '' : `<p class="cx-rnote">교차검증 체크는 이번 결과에 담기지 않았습니다 — 러너가 v3.4이거나 검수 턴이 실패했을 수 있습니다.</p>`)}
    <p class="cx-rpeople">참여 ${esc(ok.join(' · ') || '—')}${failed.length ? ` · 미참여 ${esc(failed.join(' · '))}` : ''}${esc(applied)}</p>
    ${r.applied
      ? `<p class="cx-rnote">사무실 회의록과 경험치에 자동 반영했습니다.</p>`
      : `<p class="cx-rnote">사무실 반영은 맥의 agent-office 전용 토큰(<code>~/.config/council/a_token</code>)이 설정되면 다음 소집부터 자동으로 됩니다. 회의록은 이슈에 보관했습니다.</p>`}
    ${r.minutes?.drive_url ? `<p class="cx-rnote">상세 회의록은 <a href="${esc(r.minutes.drive_url)}" target="_blank" rel="noopener">Google Drive</a>에 비공개로 보관했습니다.</p>` : ''}
  `;
}

/* ---------------------------------------------------------------- 이벤트 */
function wire() {
  $('#cxOpen')?.addEventListener('click', openCouncil);
  $('#cxOpenMeet')?.addEventListener('click', openCouncil);
  $('#cxClose')?.addEventListener('click', closeCouncil);
  $('#cxBg')?.addEventListener('click', closeCouncil);
  $('#cxCancel')?.addEventListener('click', closeCouncil);
  $('#cxForm')?.addEventListener('submit', e => { e.preventDefault(); startCouncil(); });
  $('#cxPatSave')?.addEventListener('click', () => {
    const v = ($('#cxPat')?.value || '').trim();
    if (!/^github_pat_[A-Za-z0-9_]{20,}$/.test(v)) {
      setFormError('세분화 토큰(github_pat_…)만 사용합니다. 안내 1~5단계로 만든 값을 붙여넣어 주세요.');
      return;
    }
    savePat(v);
    paintPat();
    setFormError('');
  });
  $('#cxPatClear')?.addEventListener('click', () => { savePat(''); paintPat(); });
  $('#cxNew')?.addEventListener('click', () => {
    S.run = null; saveRun(); paintRun(); setFormError('');
    $('#cxForm')?.reset(); syncCount(); syncCross();
    $('#cxTopic')?.focus();
  });
  $('#cxBody')?.addEventListener('input', syncCount);
  $('#cxCross')?.addEventListener('change', syncCross);
  document.addEventListener('keydown', e => {
    if (!S.open) return;
    if (e.key === 'Escape') { e.stopImmediatePropagation(); closeCouncil(); }
    if (e.key === 'Tab') trapTab(e);
  }, true);
}

function syncCount() {
  const n = ($('#cxBody')?.value || '').length;
  const el = $('#cxCount');
  if (el) el.textContent = `${n.toLocaleString()} / ${MAX_BODY.toLocaleString()}자`;
  el?.classList.toggle('over', n > MAX_BODY);
}
function syncCross() {
  const on = $('#cxCross') ? !!$('#cxCross').checked : true;
  const el = $('#cxCrossState');
  if (el) {
    el.textContent = on ? '포함' : '생략';
    el.dataset.on = on ? '1' : '0';
  }
  const box = $('#cxCross')?.closest('.cx-cross');
  if (box) box.classList.toggle('off', !on);
}
function trapTab(e) {
  const sheet = $('#cxSheet');
  if (!sheet) return;
  const f = $$('a[href],button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])', sheet)
    .filter(el => el.offsetParent !== null);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

/* ---------------------------------------------------------------- boot */
function boot() {
  if (!$('#cxWrap')) return;
  loadPat();
  loadRun();
  wire();
  paintPat();
  paintRun();
  syncCount();
  syncCross();
  if (S.run && !['done', 'error'].includes(S.run.phase) && S.token) setTimeout(resumeRun, 1500);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

window.__officeCouncil = { open: openCouncil, state: S, resume: resumeRun, openPat };
