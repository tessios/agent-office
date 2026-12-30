/* ============================================================================
   에이전트 사무실 v3 — 2층 건물 (1F 운영실 · 2F 기술실)
   office-status.json 하나를 읽어 두 층의 3D 사무실과 패널을 함께 갱신한다.
============================================================================ */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const STORE_KEY = 'agent_office_ack_v1';
const VIEW_KEY = 'agent_office_view_v1';
const FLOOR_KEY = 'agent_office_floor_v2';

/* v4.5 — 상태 파일은 office-status.json 하나 (v4.4 ?demo=1 전시용 데모 모드는 제거) */
const STATUS_FILE = 'office-status.json';

const FLOORS = {
  '1f': { id: '1f', name: '운영실', short: '1F', tag: '1F 운영실' },
  '2f': { id: '2f', name: '기술실', short: '2F', tag: '2F 기술실' },
};

const STATE = {
  working:  { label: '작업 중',   color: 'var(--work)',    icon: '💻' },
  awaiting: { label: '결재 대기', color: 'var(--await)',   icon: '⁉' },
  idle:     { label: '휴식',      color: 'var(--rest)',    icon: '☕' },
  handoff:  { label: '교대 필요', color: 'var(--handoff)', icon: '🚩' },
  offline:  { label: '오프라인',  color: 'var(--off)',     icon: '💤' },
};
const ORDER = { awaiting: 0, handoff: 1, working: 2, idle: 3, offline: 4 };

const state = {
  data: null, acks: {}, view: 'floor', floor: 'all',
  sheetId: null, office: null, labels: new Map(), ready: {},
};

/* ---------------------------------------------------------------- helpers */
function loadAcks() { try { state.acks = JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {}; } catch (e) { state.acks = {}; } }
function saveAcks() { try { localStorage.setItem(STORE_KEY, JSON.stringify(state.acks)); } catch (e) {} }
function fmtAgo(iso) {
  if (!iso) return '—';
  const t = new Date(iso).getTime();
  if (isNaN(t)) return '—';
  const m = Math.floor(Math.max(0, Date.now() - t) / 60000);
  if (m < 1) return '방금';
  if (m < 60) return m + '분 전';
  const h = Math.floor(m / 60);
  if (h < 24) return h + '시간 전';
  return Math.floor(h / 24) + '일 전';
}
function fmtWait(iso) {
  const t = new Date(iso).getTime();
  if (isNaN(t)) return '—';
  const m = Math.max(0, Math.floor((Date.now() - t) / 60000));
  if (m < 60) return m + '분 대기';
  const h = Math.floor(m / 60), rm = m % 60;
  if (h < 24) return h + '시간 ' + (rm ? rm + '분 ' : '') + '대기';
  return Math.floor(h / 24) + '일 ' + (h % 24) + '시간 대기';
}

/* ---------------------------------------------------------- 마지막 활동 시각
   office-status.json에 실제로 찍힌 타임스탬프만 쓴다.
   last_active(상태 갱신기가 기록) → last_seen·active_at·updated_at 순으로 보고,
   log·activity 항목에 시각이 있으면 그중 가장 최근 값을 쓴다.
   기록이 없으면 '대기'다 — 접속 중인지는 알 수 없으므로 지어내지 않는다. */
function toMs(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : 0;
}
function lastActiveMs(a) {
  let best = 0;
  for (const k of ['last_active', 'last_seen', 'active_at', 'updated_at']) {
    const t = toMs(a?.[k]);
    if (t > best) best = t;
  }
  for (const arr of [a?.activity, a?.log]) {
    if (!Array.isArray(arr)) continue;
    for (const e of arr) {
      if (!e || typeof e !== 'object') continue;
      const t = toMs(e.at ?? e.ts ?? e.time ?? e.updated_at);
      if (t > best) best = t;
    }
  }
  return best;
}
function activityOf(a) {
  const t = lastActiveMs(a);
  if (!t) return { text: '대기', cls: 'none', abs: '', title: '기록된 활동 시각이 없습니다' };
  const m = Math.floor(Math.max(0, Date.now() - t) / 60000);
  const text = m < 1 ? '방금'
    : m < 60 ? `${m}분 전`
    : m < 1440 ? `${Math.floor(m / 60)}시간 전`
    : `${Math.floor(m / 1440)}일 전`;
  const abs = new Date(t).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const cls = m < 1 ? 'now' : m < 60 ? 'recent' : m < 1440 ? 'hours' : 'old';
  return { text, cls, abs, title: `마지막 활동 ${abs} 기록` };
}

/* ---------------------------------------------------------- 교차검증 체크
   기술 토의 결과·회의록의 cross_check를 [교차검증 체크] 블록으로 그린다.
   모양: {numbers, security, logic} / 한글 키 / 문자열 배열 / 문자열 */
const CROSS_GROUPS = [
  ['numbers', '숫자·단위', 'num', ['숫자', '숫자·단위', '단위']],
  ['security', '보안·익명화', 'sec', ['보안', '보안·익명화', '익명화']],
  ['logic', '논리', 'logk', ['논리', '논리 허점']],
];
function crossGroups(cc) {
  if (!cc) return [];
  const asList = v => (Array.isArray(v) ? v : [v])
    .flatMap(x => String(x ?? '').split(/\r?\n+/))
    .map(s => s.replace(/^[-*·•\s]+/, '').trim())
    .filter(Boolean);
  if (Array.isArray(cc)) {
    const items = asList(cc);
    return items.length ? [{ label: '검수', cls: 'num', items }] : [];
  }
  if (typeof cc === 'string') {
    const items = asList(cc);
    return items.length ? [{ label: '검수', cls: 'num', items }] : [];
  }
  const out = [];
  for (const [key, label, cls, alias] of CROSS_GROUPS) {
    let v;
    for (const n of [key, label, ...alias]) { if (cc[n] != null && cc[n] !== '') { v = cc[n]; break; } }
    if (v == null) continue;
    const items = asList(v);
    if (items.length) out.push({ label, cls, items });
  }
  return out;
}
function crossBlockHTML(cc, extra = '') {
  const groups = crossGroups(cc);
  if (!groups.length) return '';
  const rows = groups.map(g => `<div class="cross-row" data-k="${g.cls}">
      <dt>${esc(g.label)}</dt>
      <dd>${g.items.map(i => `<span${/^없음[.。]?$/.test(i) ? ' class="none"' : ''}>${esc(i)}</span>`).join('')}</dd>
    </div>`).join('');
  return `<div class="crossblock${extra}">
    <div class="cross-h"><span class="cross-tag">교차검증 체크</span><span class="cross-sub">숫자·단위 · 보안/익명화 · 논리</span></div>
    <dl>${rows}</dl>
  </div>`;
}
/* v4.6 — HUB shell(hub.js)에 알린다: 상태·협업 데이터 갱신, 결재 확인, 대기열 변경 */
function v46Notify(kind) { try { window.__officeV46?.onData?.(kind); } catch (e) {} }
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const byId = id => (state.data?.agents || []).find(a => a.id === id);
const floorOf = a => (a?.floor === '2f' ? '2f' : '1f');
const agentsOf = f => (state.data?.agents || []).filter(a => floorOf(a) === f);
const agentSvg = (id, st) => (typeof animalSVG === 'function' ? animalSVG(id, st) : '');
const floorTag = a => FLOORS[floorOf(a)]?.short || '1F';

/* ---------------------------------------------------------------- 외부 실행형(v3.8)
   부이·키링은 공개 API가 없는 폐쇄형 앱이라 상태 파일이 앱을 읽지 않는다.
   그래서 state(다른 직원과 같은 5값)와 executionStatus(기록된 실행 상태)를 분리하고,
   마지막 동기화가 오래되면 '정보 오래됨'으로 낮춰 표시한다. */
const EXEC_STATE = {
  requested:  { label: '실행 요청 기록', color: '#C98A3C' },
  confirmed:  { label: '결과 확인됨', color: '#6E9C63' },
  failed:     { label: '실행 실패', color: '#C2453C' },
  unverified: { label: '미확인', color: '#9A968C' },
};
const isExternal = a => !!(a && a.externalAgent);
/* v4.5 — 협업 파트너(뿌요): 맥락 수치가 없으므로 % 대신 '협업'으로 표시한다 */
const isPartner = a => !!(a && a.collabPartner);
const extStaleMin = a => {
  const t = a?.externalAgent?.lastSyncAt ? Date.parse(a.externalAgent.lastSyncAt) : NaN;
  return isFinite(t) ? Math.round((Date.now() - t) / 60000) : null;
};
function extExec(a) {
  const key = a?.externalAgent?.executionStatus || 'unverified';
  const st = EXEC_STATE[key] || EXEC_STATE.unverified;
  const mins = extStaleMin(a);
  const stale = mins == null || mins > (a?.externalAgent?.staleAfterMin ?? 30);
  return { key, ...st, stale };
}
function externalHTML(a) {
  const x = a?.externalAgent; if (!x) return '';
  const st = extExec(a);
  const mins = extStaleMin(a);
  const sync = mins == null ? '기록 없음' : mins < 1 ? '방금' : mins < 60 ? `${mins}분 전` : `${Math.floor(mins / 60)}시간 전`;
  return `<h5>외부 실행 앱 <span class="brain-ref">폐쇄형</span></h5>
    <div class="extbox">
      <div class="extrow"><span>앱</span><b>${esc(x.appName || a.name)}</b><em>${esc(x.package || '')}</em></div>
      <div class="extrow"><span>실행 상태</span><b style="color:${st.color}">${esc(st.label)}${st.stale ? ' · 정보 오래됨' : ''}</b></div>
      <div class="extrow"><span>요청 대기</span><b>${Number(x.pendingCount ?? 0)}건</b></div>
      <div class="extrow"><span>마지막 동기화</span><b>${esc(sync)}</b></div>
      ${x.confirmationRequired ? '<div class="extrow"><span>확인 필요</span><b>결제·해지 전 사용자 승인</b></div>' : ''}
      ${x.lastResult ? `<div class="extrow"><span>확인된 결과</span><b>${esc(x.lastResult)}</b></div>` : ''}
    </div>
    <p class="extnote">앱 상태를 자동으로 읽지 않습니다. 위 값은 office-status.json에 기록된 내용이고, 실행 결과는 앱에서 직접 확인해야 합니다.</p>`;
}

/* ---------------------------------------------------------------- counts */
function renderCounts() {
  const agents = state.data?.agents || [];
  const counts = {};
  agents.forEach(a => counts[a.state] = (counts[a.state] || 0) + 1);
  const parts = ['working', 'awaiting', 'handoff', 'idle', 'offline'].filter(k => counts[k])
    .map(k => `<span class="count" data-s="${k}"><i></i>${STATE[k].label} <b>${counts[k]}</b></span>`);
  const f1 = agentsOf('1f').length, f2 = agentsOf('2f').length;
  const splits = `<span class="count fcount" data-f="1f"><em>1F</em><b>${f1}</b></span><span class="count fcount f2f" data-f="2f"><em>2F</em><b>${f2}</b></span>`;
  $('#counts').innerHTML = (parts.length ? parts.join('') : `<span class="count">직원 없음</span>`) + splits;
  const visible = visibleFloors();
  const active = agents.filter(a => a.state !== 'offline' && visible.includes(floorOf(a))).length;
  $('#badgeCount').textContent = `${active}명 근무`;
  const r1 = $('#r1count'), r2 = $('#r2count');
  if (r1) r1.textContent = `${f1}명`;
  if (r2) r2.textContent = `${f2}명`;
  $('#floorSub').textContent = floorSubText();
}
function visibleFloors() {
  return state.floor === 'all' ? ['1f', '2f'] : [state.floor];
}
function floorSubText() {
  if (state.floor === 'all') {
    const n = (state.data?.agents || []).length;
    return `2층 건물 · 1F+2F ${n}명`;
  }
  const f = FLOORS[state.floor];
  const n = agentsOf(state.floor).length;
  const rooms = state.data?.meta?.floors?.find(x => x.id === state.floor)?.rooms;
  return `${f.tag} · ${n}명${rooms ? ' · ' + rooms : ''}`;
}

/* ---------------------------------------------------------------- labels */
const labelRootEl = () => $('#labels');

function buildLabels() {
  state.labels.clear();
  const root = labelRootEl();
  if (!root) return;
  root.innerHTML = '';
  for (const a of (state.data?.agents || [])) {
    const el = document.createElement('button');
    el.className = 'olabel';
    el.dataset.id = a.id;
    el.dataset.floor = floorOf(a);
    el.dataset.state = a.state;
    el.type = 'button';
    const short = String(a.name || '').replace(/\s*담당$/, '');
    const ctxTxt = isExternal(a) ? '외부' : isPartner(a) ? '협업' : `${a.ctx_pct ?? 0}%`;
    const xdot = isExternal(a) ? `<span class="xdot" data-x="${extExec(a).key}" title="${esc(extExec(a).label)}"></span>` : '';
    el.innerHTML = `<i></i>${xdot}<span class="fmini">${floorTag(a)}</span><span class="nm">${esc(short)}</span><span class="ctx">${ctxTxt}</span><span class="bub">${STATE[a.state]?.icon || ''}</span>`;
    el.addEventListener('click', (e) => { e.stopPropagation(); state.office?.focus?.(a.id); openSheet(a.id); });
    root.appendChild(el);
    state.labels.set(a.id, el);
  }
  updateLabels();
}
function updateLabels() {
  for (const a of state.data?.agents || []) {
    const el = state.labels.get(a.id);
    if (!el) continue;
    if (el.dataset.state !== a.state) {
      el.dataset.state = a.state;
      el.querySelector('.bub').textContent = STATE[a.state]?.icon || '';
      el.classList.toggle('mini', a.state === 'working' || a.state === 'idle' || a.state === 'offline');
      el.classList.toggle('jump', a.state === 'awaiting');
      el.classList.toggle('off', a.state === 'offline');
    }
    const c = el.querySelector('.ctx');
    const txt = isExternal(a) ? '외부' : isPartner(a) ? '협업' : `${a.ctx_pct ?? 0}%`;
    if (c.textContent !== txt) c.textContent = txt;
    const xd = el.querySelector('.xdot');
    if (xd && xd.dataset.x !== extExec(a).key) xd.dataset.x = extExec(a).key;
    el.classList.toggle('sel', state.sheetId === a.id);
    el.classList.toggle('compact', state.floor === 'all' || (window.innerWidth || 1200) <= 720);
  }
}
function positionLabels() {
  if (state.view !== 'floor') return;
  const off = state.office;
  const root = labelRootEl();
  if (!off || !root) return;
  const placed = [];
  const items = [];
  /* 워크스루(안으로 들어가기) 중에는 같은 층·가까운 사람 이름표만 — 눈앞이 이름표로 덮이지 않게 */
  const wi = off.walkActive ? (off.walkInfo || null) : null;
  const walkFloor = wi ? (wi.level === 2 ? '2f' : '1f') : null;
  for (const a of (state.data?.agents || [])) {
    const el = state.labels.get(a.id);
    if (!el) continue;
    if (wi) {
      if (floorOf(a) !== walkFloor) { el.style.display = 'none'; continue; }
    }
    const narrow = (window.innerWidth || 1200) <= 720;
    if (state.floor === 'all' && narrow) { el.style.display = 'none'; continue; }
    // 좁은 화면: 사람이 적은 층은 전부, 많은 층은 움직이는 사람·결재 대기만 이름표를 띄운다
    if (narrow && agentsOf(floorOf(a)).length > 6 && (a.state === 'idle' || a.state === 'offline') && state.sheetId !== a.id) { el.style.display = 'none'; continue; }
    if (state.floor !== 'all' && floorOf(a) !== state.floor) { el.style.display = 'none'; continue; }
    const p = off.project(a.id);
    if (!p || !p.visible) { el.style.display = 'none'; continue; }
    if (wi && p.dist > 11) { el.style.display = 'none'; continue; }
    el.style.display = '';
    const W = el.offsetWidth || 70, H = el.offsetHeight || 20;
    const x = Math.min(Math.max(p.x, W / 2 + 6), (root.clientWidth || 400) - W / 2 - 6);
    items.push({ el, id: a.id, x, y: p.y - 8, w: W, h: H });
  }
  items.sort((a, b) => a.y - b.y);
  for (const it of items) {
    let y = it.y;
    for (let guard = 0; guard < 6; guard++) {
      const hit = placed.find(q => Math.abs(q.x - it.x) < (q.w + it.w) / 2 - 4 && Math.abs(q.y - y) < (q.h + it.h) / 2);
      if (!hit) break;
      y = hit.y - it.h - 2;
    }
    placed.push({ x: it.x, y, w: it.w, h: it.h });
    it.el.style.transform = `translate(-50%,-100%) translate(${it.x.toFixed(1)}px,${y.toFixed(1)}px)`;
  }
}

/* ---------------------------------------------------------------- approvals */
function renderApprovals() {
  const list = [...(state.data?.approvals || [])]
    .filter(a => !state.acks[a.id])
    .sort((a, b) => (a.priority ?? 3) - (b.priority ?? 3) || new Date(a.requested_at) - new Date(b.requested_at));
  $('#apCount').textContent = list.length;
  $('#apList').innerHTML = list.length ? list.map(a => {
    const from = byId(a.from);
    const longWait = (Date.now() - new Date(a.requested_at)) > 12 * 3600 * 1000;
    const fl = from ? floorTag(from) : (a.floor === '2f' ? '2F' : '1F');
    return `<li class="ap" data-p="${a.priority ?? 3}" data-apid="${esc(a.id)}">
      <div class="ap-top"><span class="prio">P${a.priority ?? 3}</span><span class="ap-floor ${fl === '2F' ? 'tech' : ''}">${fl}</span><span class="ap-kind">${esc(a.kind || '확인')}</span></div>
      <p class="ap-title">${esc(a.title)}</p>
      <div class="ap-meta"><span class="dot"></span>${esc(from?.name || '—')}<span>·</span><span>${fmtAgo(a.requested_at)} 접수</span></div>
      ${a.note ? `<p class="ap-note">${esc(a.note)}</p>` : ''}
      <div class="ap-wait">
        <span class="wait ${longWait ? 'long' : ''}">${fmtWait(a.requested_at)}</span>
        <span class="ap-actions">
          <button class="mini" data-copy="${esc(a.id)}" title="안건 ID 복사">${esc(a.id)}</button>
          <button class="mini rev" data-rev="${esc(a.id)}" title="한 줄 수정 지시를 남깁니다">수정 요청</button>
          <button class="mini primary" data-ack="${esc(a.id)}">확인</button>
        </span>
      </div>
      <div class="rev-box" data-revbox="${esc(a.id)}">
        <input data-revin="${esc(a.id)}" maxlength="120" placeholder="한 줄로 고칠 점을 적어 주세요" aria-label="수정 요청 내용">
        <button class="mini primary" data-revsend="${esc(a.id)}">보내기</button>
      </div>
      <p class="rev-ok hidden" data-revok="${esc(a.id)}"></p>
    </li>`;
  }).join('') : `<li class="empty">대기 중인 결재가 없습니다.<br>레몬이 새 안건을 올리면 여기에 표시됩니다.</li>`;

  $$('#apList [data-ack]').forEach(b => b.addEventListener('click', () => ackApproval(b.dataset.ack)));
  $$('#apList [data-copy]').forEach(b => b.addEventListener('click', () => copy(b.dataset.copy)));

  const acked = Object.keys(state.acks).filter(id => (state.data?.approvals || []).some(a => a.id === id));
  $('#ackHead').classList.toggle('hidden', acked.length === 0);
  $('#ackCount').textContent = acked.length;
  renderAcks();
  if (typeof renderHub === 'function') renderHub();
}
function renderAcks() {
  const acked = Object.entries(state.acks)
    .map(([id, ts]) => ({ id, ts, item: (state.data?.approvals || []).find(a => a.id === id) }))
    .filter(x => x.item);
  $('#ackList').innerHTML = acked.map(x => {
    const gh = ackIssues[x.id];
    return `<li><span>✓</span><s>${esc(x.item.title)}</s>${gh ? `<a href="${esc(gh.url)}" target="_blank" rel="noopener noreferrer" title="GitHub 기록">GH #${gh.number}</a>` : ''}<button data-unack="${esc(x.id)}">되돌리기</button></li>`;
  }).join('');
  $$('#ackList [data-unack]').forEach(b => b.addEventListener('click', () => {
    delete state.acks[b.dataset.unack]; saveAcks(); renderApprovals(); renderBoard(); toast('확인을 되돌렸습니다');
  }));
}

/* ---------------------------------------------------------------- pipelines */
const arrow = `<div class="pl-arrow" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M5 12h14M14 7l5 5-5 5"/></svg></div>`;

function railHTML(p, kind = 'pipeline') {
  const stages = p?.stages || [];
  const items = p?.items || [];
  if (!stages.length) return `<div class="empty">라인 정보가 없습니다.</div>`;
  return stages.map((s, i) => {
    const mine = items.filter(it => it.stage === s.id);
    const agent = byId(s.agent);
    return `<div class="stage">
      <div class="stage-name">${esc(s.name)} <em>${esc(agent?.name || '')}</em><b>${mine.length}</b></div>
      <ul>${mine.length ? mine.map(it => `<li class="${it.status}"${it.id ? ` data-plid="${esc(it.id)}" data-rail="${esc(kind)}"` : ''}><i></i><span class="pl-t">${esc(it.title)}</span>${it.rollback_ready ? `<em class="rb" title="직전 버전으로 되돌릴 준비됨">↩ ${esc(it.prev_version || '')}</em>` : ''}</li>`).join('') : `<li><span class="none">비어 있음</span></li>`}</ul>
    </div>` + (i < stages.length - 1 ? arrow : '');
  }).join('');
}
function renderPipeline() {
  const p = state.data?.pipeline;
  $('#plRail').innerHTML = railHTML(p, 'pipeline');
  const stages = p?.stages || [], items = p?.items || [];
  $('#plSummary').textContent = stages.length ? stages.map(s => `${s.name} ${items.filter(it => it.stage === s.id).length}`).join(' → ') : '';

  const d = state.data?.deploy;
  $('#dpRail').innerHTML = railHTML(d, 'deploy');
  const ds = d?.stages || [], di = d?.items || [];
  $('#dpSummary').textContent = ds.length ? ds.map(s => `${s.name} ${di.filter(it => it.stage === s.id).length}`).join(' → ') : '';
}

/* ---------------------------------------------------------------- handoff · rules */
function renderHandoff() {
  const agents = state.data?.agents || [];
  const rows = agents.filter(a => {
    const hot = (a.compactions >= 2 && a.ctx_pct >= 50);
    return a.state === 'handoff' || hot || a.ctx_pct >= 85;
  }).map(a => {
    const desc = a.state === 'handoff' ? '새 세션으로 교대 권장'
      : a.ctx_pct >= 85 ? `맥락 ${a.ctx_pct}% — 곧 한계`
      : `맥락 ${a.ctx_pct}% · 압축 ${a.compactions}회`;
    return `<li class="${a.state === 'handoff' ? '' : 'warn'}"><div><div class="h-name">${esc(a.name)} <span class="fchip ${floorOf(a) === '2f' ? 'tech' : ''}">${floorTag(a)}</span></div><div class="h-desc">${desc}</div></div></li>`;
  });
  $('#hoCount').textContent = rows.length;
  $('#hoList').innerHTML = rows.length ? rows.join('') : `<li style="border-left-color:var(--rest)"><div class="h-name">모두 안정</div><div class="h-desc">교대가 필요한 세션이 없습니다.</div></li>`;
}
function renderRules() {
  const rules = state.data?.rules || [];
  $('#ruCount').textContent = rules.length;
  $('#ruList').innerHTML = rules.map(r => `<li class="rule"><span class="hits">${r.hits ?? 0}</span><b>${r.scope ? `<i class="scope">${esc(r.scope)}</i>` : ''}${esc(r.title)}</b><p>${esc(r.body)}</p></li>`).join('')
    || `<li class="empty">규칙이 없습니다.</li>`;
}

/* ---------------------------------------------------------------- worklog */
function renderWorklog() {
  const w = state.data?.worklog || {};
  const groups = Array.isArray(w.groups) ? w.groups : [];
  const today = new Date().toLocaleDateString('sv-SE');
  const date = typeof w.date === 'string' ? w.date : '';
  const stale = !!(date && date !== today);
  const total = groups.reduce((s, g) => s + ((g && Array.isArray(g.items)) ? g.items.length : 0), 0);
  const cnt = $('#wlCount'); if (cnt) cnt.textContent = total;
  const sub = $('#wlSub');
  if (sub) sub.textContent = date
    ? `${stale ? '지난 기록' : (w.label || '오늘 기록')} · ${date.slice(5).replace('-', '/')} · 업무 종류별`
    : '업무 종류별로 묶은 기록';
  const list = $('#wlList');
  if (!list) return;
  if (!total) { list.innerHTML = `<div class="empty">${stale ? '이 날짜 기록이 없습니다.' : '오늘 기록이 없습니다.'}</div>`; return; }
  const LBL = { done: '완료', progress: '진행', action: '액션' };
  list.innerHTML = groups.map(g => {
    const items = (g && Array.isArray(g.items)) ? g.items.filter(Boolean) : [];
    if (!items.length) return '';
    const done = items.filter(i => i.status === 'done').length;
    return `<div class="wl-grp">
      <div class="wl-gh"><b>${esc(g.label || '기타')}</b><span>${items.length}건 · 완료 ${done}</span></div>
      <ul>${items.map((i, ix) => `<li class="wl-i ${esc(i.status || '')}" data-wid="${esc(g.key || 'etc')}:${ix}" title="${esc(i.title || '')} · ${esc(LBL[i.status] || i.status || '')}">
        <span class="wl-dot"></span><span class="wl-t">${esc(i.title || '')}</span><span class="wl-at">${esc(i.at || '')}</span>
      </li>`).join('')}</ul>
    </div>`;
  }).join('');
}

/* ---------------------------------------------------------------- staff list */
function staffRow(a) {
  const act = activityOf(a);
  return `<button class="srow" role="listitem" data-state="${a.state}" data-id="${a.id}" data-floor="${floorOf(a)}">
    <span class="ava" aria-hidden="true"><svg viewBox="4 6 92 96">${agentSvg(a.id, a.state)}</svg></span>
    <span style="min-width:0">
      <h4><i></i>${esc(a.name)}<span class="fchip ${floorOf(a) === '2f' ? 'tech' : ''}">${floorTag(a)}</span>${lvChip(a)}${isExternal(a) ? '<span class="pill ext" style="font-weight:600">외부 실행</span>' : ''}${isPartner(a) ? '<span class="pill" style="font-weight:600">협업 파트너</span>' : ''}<span class="pill" style="font-weight:600">${esc(a.room || '')}</span></h4>
      <p>${esc(a.task || '')}</p>
      <span class="smeta"><span>${STATE[a.state]?.label || a.state}</span><span>·</span><span>경험치 ${progressOf(a).xp}/${progressOf(a).next}</span><span>·</span><span>${isExternal(a) ? '외부 앱' : isPartner(a) ? '협업 파트너' : `${a.ctx_pct ?? 0}%`}</span><span>·</span><span>압축 ${a.compactions ?? 0}</span><span>·</span><span>${esc(a.model || '')}</span>${a.brain ? `<span>·</span><span>기억 ${a.brain.active_count ?? 0}</span>` : ''}</span>
    </span>
    <span class="sright"><b>${isExternal(a) ? '외부' : isPartner(a) ? '협업' : `${a.ctx_pct ?? 0}%`}</b><span class="sact" data-a="${act.cls}" title="${esc(act.title)}">${esc(act.text)}</span></span>
  </button>`;
}
function renderStaffList() {
  const groups = state.floor === 'all' ? ['2f', '1f'] : [state.floor];
  const html = groups.map(f => {
    const agents = agentsOf(f).sort((a, b) => (ORDER[a.state] ?? 9) - (ORDER[b.state] ?? 9));
    if (!agents.length) return '';
    const head = state.floor === 'all'
      ? `<div class="list-floor ${f === '2f' ? 'tech' : ''}"><b>${FLOORS[f].short}</b> ${FLOORS[f].name}<span>${agents.length}명</span></div>`
      : '';
    return head + agents.map(staffRow).join('');
  }).join('');
  const note = `<div class="list-note">마지막 활동은 <b>last_active</b>에 기록된 시각을 지금과 견준 값입니다 · 접속 중 표시가 아니며, 기록이 없으면 <b>대기</b>입니다.</div>`;
  $('#staffList').innerHTML = (html ? note + html : '') || `<div class="empty">직원 정보가 없습니다.</div>`;
  $$('#staffList .srow').forEach(el => el.addEventListener('click', () => {
    openSheet(el.dataset.id);
    if (state.view === 'list') return;
    state.office?.select(el.dataset.id);
  }));
}

/* ---------------------------------------------------------------- 배포 신호 */
function hasDeploying() {
  const d = state.data?.deploy;
  return !!(d && (d.items || []).some(it => it.stage === 'ship' && it.status === 'moving'));
}

/* ---------------------------------------------------------------- meta */
function renderMeta() {
  const meta = state.data?.meta || {};
  const upd = meta.updated_at ? new Date(meta.updated_at) : null;
  $('#updatedAgo').textContent = upd ? `${fmtAgo(meta.updated_at)} 갱신` : '갱신 정보 없음';
  $('#footUpdated').textContent = upd ? `최근 갱신 ${upd.toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })}` : '—';
  const mins = upd ? (Date.now() - upd.getTime()) / 60000 : 0;
  const staleAfter = meta.stale_after_min ?? 45;
  const banner = $('#staleBanner');
  if (upd && mins > staleAfter) {
    const h = Math.floor(mins / 60);
    banner.classList.remove('hidden');
    banner.innerHTML = `<b>${h >= 1 ? h + '시간' : Math.round(mins) + '분'} 전 데이터</b><span>레몬이 아직 상태를 갱신하지 않았습니다. 표시된 상태가 실제와 다를 수 있어요.</span>`;
  } else banner.classList.add('hidden');
}

/* ---------------------------------------------------------------- 빠른 허브 */
function renderHub() {
  // v3.9 — 지휘실 헤더 한 줄 요약(옛 5카드 숫자는 본부·엔진 카드가 대신한다)
  const agents = state.data?.agents || [];
  const sub = $('#hqSub');
  if (!sub) return;
  const working = agents.filter(a => a.state === 'working').length;
  const divs = Array.isArray(state.data?.divisions) ? state.data.divisions : [];
  const handled = divs.reduce((n, d) => n + (Number(d?.metrics?.handled_today) || 0), 0);
  const waiting = divs.reduce((n, d) => n + (Number(d?.metrics?.waiting) || 0), 0);
  const log = Array.isArray(state.data?.autonomous_log) ? state.data.autonomous_log : [];
  sub.textContent = divs.length
    ? `${agents.length}명 중 ${working}명 작업 중 · 오늘 처리 ${handled}건 · 대기 ${waiting}건 · 자율 로그 ${log.length}건`
    : `${agents.length}명 중 ${working}명 작업 중 · 본부 데이터는 다음 갱신에 들어옵니다`;
}

/* ============================================================================
   v3.9 지휘실 — 4대 본부 · 5대 엔진 · 24시간 자율 로그
   office-status.json에 없으면 '데이터 미등록'으로 둔다(0으로 단정하지 않는다).
============================================================================ */
const DIV_ORDER = ['tech', 'contest', 'media', 'revenue'];
const DIV_FALLBACK = {
  tech: '기술', contest: '공모 응모', media: '비디오·만화', revenue: '수입 파이프라인',
};
const DIV_ICON = {
  tech: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 7l-4 5 4 5M15 7l4 5-4 5"/></svg>',
  contest: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 5H5v2a3 3 0 0 0 3 3M16 5h3v2a3 3 0 0 1-3 3"/><path d="M12 13v4M9 20h6"/></svg>',
  media: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="6" width="12" height="12" rx="2"/><path d="M15.5 10.5l5-2.5v8l-5-2.5z"/></svg>',
  revenue: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 18V9M9.3 18V5M14.7 18v-6M20 18v-9"/></svg>',
};
const ENG_STATUS = { active: '가동', standby: '대기', unknown: '미기록' };
const ALOG_LIMIT = 6;
const alog = { open: false, engine: null, div: null };

function safeUrl(u) {
  try {
    const x = new URL(String(u ?? ''));
    return (x.protocol === 'https:' || x.protocol === 'http:') ? x.href : '';
  } catch (e) { return ''; }
}
function v39data() {
  const d = state.data || {};
  const arr = v => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : []);
  return {
    divisions: arr(d.divisions),
    engines: arr(d.engines),
    log: arr(d.autonomous_log).filter(x => x.title && x.occurred_at),
    artifacts: arr(d.artifacts).filter(x => x.url),
  };
}
function dayKey(v) {
  const t = new Date(v);
  if (isNaN(t)) return '';
  const p = n => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
}
function dayLabel(key) {
  const today = dayKey(new Date());
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (key === today) return ['오늘', ''];
  if (key === dayKey(y)) return ['어제', ''];
  const d = new Date(key + 'T00:00:00');
  return [`${d.getMonth() + 1}/${d.getDate()}`, DOW[d.getDay()] ? `(${DOW[d.getDay()]})` : ''];
}
function clockOf(v) {
  const t = new Date(v);
  if (isNaN(t)) return '';
  return t.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
}
function dday(iso) {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '';
  const d = Math.ceil((t - Date.now()) / 86400000);
  if (d < 0) return '지남';
  if (d === 0) return 'D-DAY';
  return `D-${d}`;
}

/* ---------------------------------------------------------------- 4대 본부 */
function renderDivisions() {
  const grid = $('#hqGrid');
  if (!grid) return;
  const { divisions, engines, artifacts, log } = v39data();
  if (!divisions.length) {
    grid.innerHTML = `<div class="hq-empty">4대 본부 데이터가 아직 등록되지 않았습니다.<br>레몬이 다음 상태 갱신 때 본부·엔진·자율 로그를 채웁니다.</div>`;
    return;
  }
  const art = new Map(artifacts.map(a => [a.id, a]));
  const byId = new Map(divisions.map(d => [d.id, d]));
  const lastLog = id => log.filter(x => x.division_id === id)
    .sort((a, b) => new Date(b.occurred_at) - new Date(a.occurred_at))[0];
  const activeEng = id => engines
    .filter(e => e.status === 'active' && (e.division_ids || []).includes(id))
    .map(e => e.name || e.id);
  const order = DIV_ORDER.filter(id => byId.has(id))
    .concat(divisions.map(d => d.id).filter(id => !DIV_ORDER.includes(id)));
  grid.innerHTML = order.map(id => {
    const dv = byId.get(id);
    const m = dv.metrics || {};
    const n = k => (m[k] == null ? '—' : Number(m[k]) || 0);
    const dl = dv.next_deadline && dv.next_deadline.title ? dv.next_deadline : null;
    const a = (dv.latest_artifact_ids || []).map(x => art.get(x)).find(Boolean);
    const href = a ? safeUrl(a.url) : '';
    const dd = dl && dl.due_at ? dday(dl.due_at) : '';
    return `<article class="hqc" data-div="${esc(id)}" data-divcard="${esc(id)}">
      <div class="hqc-top">
        <span class="hqi" aria-hidden="true">${DIV_ICON[id] || DIV_ICON.tech}</span>
        <h3>${esc(dv.name || DIV_FALLBACK[id] || id)}</h3>
        <span class="hq-num">오늘 ${n('handled_today')}</span>
      </div>
      <p class="hqr">${esc(dv.role || '')}</p>
      <div class="hqm" title="24h 자율 로그의 오늘 완료 건 기준">
        <span><b>${n('handled_today')}</b>처리</span>
        <span class="hl"><b>${n('in_progress')}</b>진행</span>
        <span class="hw"><b>${n('waiting')}</b>대기</span>
      </div>
      <p class="hqe"><em>가동</em>${activeEng(id).length ? esc(activeEng(id).join(' · ')) : `<span class="dim">${engines.length ? '없음' : '미기록'}</span>`}</p>
      <p class="hqd">${dl ? `<em>다음 마감</em><b>${esc(dl.title)}</b>${dd ? `<i class="dd ${dd === 'D-DAY' || dd === 'D-1' || dd === 'D-2' ? '' : 'soon'}">${esc(dd)}</i>` : ''}` : '<em>다음 마감</em><b>등록된 마감 없음</b>'}</p>
      ${a && href ? `<a class="hqa" href="${esc(href)}" target="_blank" rel="noopener noreferrer"><span>${esc(a.title)}</span><i aria-hidden="true">↗</i></a>`
        : (lastLog(id) ? `<p class="hqa" style="color:var(--ink-3)" title="공개 링크가 없는 최근 작업"><span><b class="hqk">최근</b> ${esc(lastLog(id).title)}</span></p>`
        : `<p class="hqa" style="color:var(--ink-3)"><span>공개 링크 없음</span></p>`)}
      <button class="hqb" type="button" data-cmd="${esc(id)}">이 본부에 지시</button>
    </article>`;
  }).join('');
}

/* ---------------------------------------------------------------- 5대 엔진 */
function renderEngines() {
  const strip = $('#engineStrip');
  if (!strip) return;
  const { engines, divisions } = v39data();
  const sub = $('#engSub');
  if (!engines.length) {
    strip.innerHTML = '';
    if (sub) sub.textContent = '엔진 기록이 없습니다 — 미기록';
    return;
  }
  const dName = new Map(divisions.map(d => [d.id, d.name || DIV_FALLBACK[d.id] || d.id]));
  if (sub) sub.textContent = '마지막 활동 기록 기준 · 실행 중 표시가 아닙니다 · 눌러서 로그만 보기';
  strip.innerHTML = engines.map(e => {
    const st = ['active', 'standby'].includes(e.status) ? e.status : 'unknown';
    const divs = (e.division_ids || []).map(id => dName.get(id)).filter(Boolean).slice(0, 2);
    const on = alog.engine === e.id;
    return `<button class="eng" type="button" data-eng="${esc(e.id)}" aria-pressed="${on ? 'true' : 'false'}" title="${esc(e.last_activity_summary || '')}">
      <span class="eng-top"><i class="eng-dot ${st}"></i><b>${esc(e.name || e.id)}</b><em>${esc(ENG_STATUS[st])}</em></span>
      <span class="eng-role">${esc(e.role || '')}</span>
      <span class="eng-meta">${divs.length ? esc(divs.join(' · ')) : '담당 본부 미지정'}${e.last_activity_at ? `<i></i><span class="eng-time">${esc(clockOf(e.last_activity_at))}</span>` : ''}</span>
    </button>`;
  }).join('');
}

/* ---------------------------------------------------------------- 24h 자율 로그 */
function alogItems() {
  const { log } = v39data();
  return log
    .filter(x => (!alog.div || x.division_id === alog.div) && (!alog.engine || x.engine_id === alog.engine))
    .map(x => ({ ...x, _t: new Date(x.occurred_at).getTime() }))
    .filter(x => Number.isFinite(x._t))
    .sort((a, b) => b._t - a._t);
}
function renderAutonomousLog() {
  const list = $('#alogList');
  if (!list) return;
  const { divisions, engines, artifacts, log } = v39data();
  const dName = new Map(divisions.map(d => [d.id, d.name || DIV_FALLBACK[d.id] || d.id]));
  const eName = new Map(engines.map(e => [e.id, e.name || e.id]));
  const aName = new Map((state.data?.agents || []).map(a => [a.id, a.name || a.id]));
  const art = new Map(artifacts.map(a => [a.id, a]));

  // 필터 칩 (본부)
  const bar = $('#alogFilter');
  if (bar) {
    const chips = [`<button type="button" data-adiv="" aria-pressed="${!alog.div ? 'true' : 'false'}">전체</button>`]
      .concat(DIV_ORDER.filter(id => divisions.some(d => d.id === id)).map(id =>
        `<button type="button" data-adiv="${esc(id)}" aria-pressed="${alog.div === id ? 'true' : 'false'}">${esc(dName.get(id))}</button>`));
    bar.innerHTML = chips.join('');
  }

  const items = alogItems();
  const cnt = $('#alogCount');
  if (cnt) cnt.textContent = `${items.length}건`;
  const sub = $('#alogSub');
  if (sub) {
    const parts = [];
    if (alog.div) parts.push(dName.get(alog.div) || alog.div);
    if (alog.engine) parts.push(`${eName.get(alog.engine) || alog.engine} 엔진`);
    sub.textContent = parts.length ? `${parts.join(' · ')}만 보는 중 · 다시 누르면 해제` : '24시간 자율 로그 · 오늘과 어제 · 산출물은 바로 열립니다';
  }

  if (!items.length) {
    list.innerHTML = `<li class="alog-empty">${(alog.div || alog.engine)
      ? '이 조건의 기록이 없습니다. 필터를 풀어 보세요.'
      : '아직 기록이 없습니다. 레몬이 작업을 마칠 때마다 여기에 한 줄씩 쌓습니다.'}</li>`;
  } else {
    const shown = alog.open ? items : items.slice(0, ALOG_LIMIT);
    let html = '', lastDay = '';
    for (const it of shown) {
      const k = dayKey(it.occurred_at);
      if (k !== lastDay) {
        const [a, b] = dayLabel(k);
        html += `<li class="alog-day"><b>${esc(a)}</b><span>${esc(b)}</span><i style="flex:1;height:1px;background:var(--line)"></i></li>`;
        lastDay = k;
      }
      const dv = it.division_id || '';
      const links = (it.artifact_ids || []).map(id => art.get(id)).filter(Boolean).slice(0, 3);
      html += `<li class="alog-item">
        <span class="alog-time">${esc(clockOf(it.occurred_at))}</span>
        <span class="alog-rail" aria-hidden="true"><i></i></span>
        <div class="alog-body">
          <div class="alog-h"><b>${esc(it.title)}</b>
            ${dv && dName.get(dv) ? `<span class="atag ${esc(dv)}">${esc(dName.get(dv))}</span>` : ''}
            ${it.engine_id && eName.get(it.engine_id) ? `<span class="atag">${esc(eName.get(it.engine_id))}</span>` : ''}
            ${it.agent_id && aName.get(it.agent_id) ? `<span class="atag who">${esc(aName.get(it.agent_id))}</span>` : ''}
          </div>
          ${it.summary ? `<p class="alog-s">${esc(it.summary)}</p>` : ''}
          ${links.length ? `<div class="alog-ext">${links.map(a => {
            const h = safeUrl(a.url);
            return h ? `<a href="${esc(h)}" target="_blank" rel="noopener noreferrer">${esc(a.title)} ↗</a>` : '';
          }).join('')}</div>` : ''}
        </div>
      </li>`;
    }
    list.innerHTML = html;
  }

  const more = $('#alogMore');
  if (more) {
    const extra = items.length - ALOG_LIMIT;
    more.classList.toggle('hidden', extra <= 0);
    more.setAttribute('aria-expanded', alog.open ? 'true' : 'false');
    more.textContent = alog.open ? '접기' : `${extra}건 더 보기`;
  }
  const foot = $('#alogFoot');
  if (foot) {
    const note = state.data?.divisions_note || '레몬이 office-status.json의 autonomous_log에 남깁니다';
    foot.innerHTML = `${esc(note)} · 공개용 일반화 데이터`;
  }
  renderEngines();
}

function wireHQ() {
  $('#hqGrid')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-cmd]');
    if (btn) { openCmd(btn.dataset.cmd === 'tech' ? 'council' : 'pipeline', btn.dataset.cmd); return; }
    const card = e.target.closest('[data-divcard]');
    if (card) {
      const id = card.dataset.divcard;
      // v4.0 — 카드를 누르면 조치 패널이 열린다(완료·지시·로그 보기).
      if (window.__officeWorkbench?.openDivision) { window.__officeWorkbench.openDivision(id); return; }
      alog.div = alog.div === id ? null : id; alog.engine = null;
      renderAutonomousLog();
      $('#alog')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
  $('#engineStrip')?.addEventListener('click', e => {
    const b = e.target.closest('[data-eng]');
    if (!b) return;
    alog.engine = alog.engine === b.dataset.eng ? null : b.dataset.eng; alog.div = null;
    renderAutonomousLog();
    $('#alog')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('#alogFilter')?.addEventListener('click', e => {
    const b = e.target.closest('[data-adiv]');
    if (!b) return;
    const id = b.dataset.adiv;
    alog.div = id && alog.div !== id ? id : null; alog.engine = null;
    renderAutonomousLog();
  });
  $('#alogMore')?.addEventListener('click', () => { alog.open = !alog.open; renderAutonomousLog(); });
  $('#tabLog')?.addEventListener('click', () => {
    alog.open = true; renderAutonomousLog();
    $('#alog')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

/* ============================================================================
   지시창 (v3.9) — 유형 4종 → 비공개 저장소 Issue
   · 토큰은 Issues Read/Write 하나만. 워크플로를 실행할 권한이 없다.
   · 이슈 생성 = 접수. 실행 여부와 결과는 레몬이 남긴다.
============================================================================ */
const CMD_TYPES = {
  council: { label: '기술 토의', prefix: '' },
  report: { label: '녹음→보고서', prefix: '[보고서]' },
  device: { label: '태블릿 실행', prefix: '[태블릿]' },
  pipeline: { label: '공모·수입', prefix: '[파이프라인]' },
};
const cmd = { type: 'council', open: false, busy: false, opener: null };

function paintCmdToken() {
  const stateEl = $('#cmdPatState');
  const on = !!councilPat();
  if (stateEl) { stateEl.textContent = on ? '설정됨' : '설정 안 됨'; stateEl.dataset.on = on ? '1' : '0'; }
  const el = $('#cmdToken');
  if (el) el.innerHTML = on
    ? 'GitHub 기록 켜짐 — <b>한 번에 반영</b>을 누르면 대기열 전체가 비공개 저장소에 이슈 1건으로 나갑니다.'
    : 'GitHub 기록 꺼짐 — <b>한 번에 반영</b>하려면 위 <b>GitHub 토큰</b>을 한 번 넣어 주세요. 대기열은 이 브라우저에 쌓입니다.';
}
async function postIssue(title, body) {
  const token = councilPat();
  if (!token) throw new Error('no-token');
  const res = await fetch(`https://api.github.com/repos/${GH_REPO}/issues`, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ title: String(title).slice(0, 120), body }),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}
function setCmdType(t) {
  if (!CMD_TYPES[t]) t = 'council';
  cmd.type = t;
  $$('#cmdTabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.type === t ? 'true' : 'false'));
  $$('#cmdForm .cmd-pane').forEach(p => p.classList.toggle('hidden', p.dataset.pane !== t));
  const msg = $('#cmdMsg'); msg.classList.add('hidden'); msg.textContent = '';
  $('#cmdSubmit').textContent = t === 'council' ? '토의 창 열기' : '대기열에 담기';
}
function openCmd(type = 'council', div = '') {
  const wrap = $('#cmdWrap');
  if (!wrap) return;
  cmd.opener = document.activeElement;
  wrap.classList.remove('hidden');
  cmd.open = true;
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => wrap.classList.add('open'));
  if (div && $('#cmdPipeDiv')) $('#cmdPipeDiv').value = DIV_ORDER.includes(div) ? div : 'contest';
  setCmdType(type);
  paintCmdToken();
  setTimeout(() => ($('#cmdTabs button[aria-selected="true"]') || $('#cmdClose'))?.focus?.({ preventScroll: true }), 60);
}
function closeCmd() {
  const wrap = $('#cmdWrap');
  if (!wrap) return;
  wrap.classList.remove('open');
  cmd.open = false;
  document.body.style.overflow = '';
  setTimeout(() => { wrap.classList.add('hidden'); }, 170);
  try { cmd.opener?.focus?.({ preventScroll: true }); } catch (e) {}
  cmd.opener = null;
}
function cmdError(msg) {
  const el = $('#cmdMsg');
  el.textContent = msg; el.className = 'cmd-msg err';
}
function cmdOk(html) {
  const el = $('#cmdMsg');
  el.innerHTML = html; el.className = 'cmd-msg ok';
}
function readCmd() {
  if (cmd.type === 'report') {
    return {
      type: 'report',
      source: ($('#cmdReportSrc')?.value || '').trim(),
      report_kind: $('#cmdReportKind')?.value || '',
      format: $('#cmdReportFormat')?.value || '',
      target: ($('#cmdReportTarget')?.value || '').trim(),
      due: $('#cmdReportDue')?.value || '',
    };
  }
  if (cmd.type === 'device') {
    return {
      type: 'device',
      app: $('#cmdDevApp')?.value || 'vooy',
      task: ($('#cmdDevTask')?.value || '').trim(),
      when: ($('#cmdDevWhen')?.value || '').trim(),
      confirm: !!$('#cmdDevCheck')?.checked,
    };
  }
  return {
    type: 'pipeline',
    division: $('#cmdPipeDiv')?.value || 'contest',
    goal: ($('#cmdPipeGoal')?.value || '').trim(),
    ref: ($('#cmdPipeRef')?.value || '').trim(),
    due: $('#cmdPipeDue')?.value || '',
    output: ($('#cmdPipeOut')?.value || '').trim(),
  };
}
function cmdTitle(f) {
  if (f.type === 'report') return `[보고서] ${(f.target || f.report_kind || '녹음 전사')} 초안`;
  if (f.type === 'device') return `[태블릿] ${f.app === 'keyring' ? '키링' : '부이'} — ${f.task.slice(0, 50)}`;
  return `[파이프라인] ${DIV_FALLBACK[f.division] || f.division} — ${f.goal.slice(0, 50)}`;
}
function validateCmd(f) {
  if (f.type === 'report') {
    if (f.source.length < 10) return '전사문을 붙여넣거나 녹음 링크를 넣어 주세요(10자 이상).';
    if (f.source.length > 6000) return '전사문은 6,000자까지입니다. 긴 녹음은 드라이브 링크로 주세요.';
  }
  if (f.type === 'device' && f.task.length < 4) return '시키실 일을 4자 이상 적어 주세요.';
  if (f.type === 'pipeline' && f.goal.length < 4) return '실행 목표를 4자 이상 적어 주세요.';
  return '';
}
async function submitCmd(immediate = false) {
  if (cmd.busy) return;
  if (cmd.type === 'council') { closeCmd(); window.__officeCouncil?.open?.(); return; }
  const f = readCmd();
  const bad = validateCmd(f);
  if (bad) { cmdError(bad); return; }
  const at = new Date().toISOString();
  const payload = { ...f, client: 'agent-office', version: 'v4.0', requested_at: at };
  // v4.0 — 기본은 대기열에 담기(토큰·API 호출 없음). '바로 보내기'만 즉시 접수한다.
  if (!immediate && window.__officeQueue?.enqueueTask) {
    const summary = f.type === 'report' ? [f.report_kind, f.format, f.target].filter(Boolean).join(' · ')
      : f.type === 'device' ? f.task
      : f.goal;
    window.__officeQueue.enqueueTask({
      title: cmdTitle(f), summary,
      payload, division: f.type === 'pipeline' ? f.division : '',
    });
    cmdOk('대기열에 담았습니다 — 위 <b>한 번에 반영</b>을 누르면 다른 변경과 함께 이슈 <b>1건</b>으로 나갑니다. 급하면 아래 <b>바로 보내기</b>.');
    toast('추가 업무지시를 대기열에 담았습니다');
    return;
  }
  if (!councilPat()) {
    cmdError('GitHub 토큰이 필요합니다. 아래 GitHub 토큰을 펼쳐 저장해 주세요.');
    $('#cmdPat')?.setAttribute('open', '');
    return;
  }
  cmd.busy = true;
  const btn = $('#cmdSubmit');
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = '접수 중…';
  const lines = [
    '에이전트 사무실 v4.0 지시 접수입니다. 아래 JSON은 화면이 만든 값입니다.',
    '',
    `- 유형: ${CMD_TYPES[f.type].label}`,
    `- 접수: ${at}`,
  ];
  if (f.type === 'report') lines.push(`- 보고서: ${f.report_kind} / ${f.format}`, `- 대상: ${f.target || '-'}`, `- 희망: ${f.due || '-'}`);
  if (f.type === 'device') lines.push(`- 앱: ${f.app === 'keyring' ? '키링' : '부이'}`, `- 언제: ${f.when || '-'}`, `- 결과 확인: ${f.confirm ? '필요' : '생략'}`);
  if (f.type === 'pipeline') lines.push(`- 본부: ${f.division}`, `- 목표: ${f.goal}`, `- 마감: ${f.due || '-'}`, `- 산출물: ${f.output || '-'}`);
  const body = lines.join('\n') + '\n\n```json\n' + JSON.stringify(payload, null, 2) + '\n```\n';
  try {
    const d = await postIssue(cmdTitle(f), body);
    cmdOk(`접수했습니다 · GitHub <a href="${esc(d.html_url)}" target="_blank" rel="noopener noreferrer">#${d.number}</a> — 실행과 결과는 레몬이 이어서 남깁니다.`);
    toast(`지시 접수 · GitHub #${d.number}`);
  } catch (e) {
    cmdError(e.message === 'no-token' ? 'GitHub 토큰이 필요합니다.' : `접수하지 못했습니다 (${e.message}). 토큰 권한을 확인해 주세요.`);
  } finally {
    cmd.busy = false; btn.disabled = false; btn.textContent = label;
  }
}
function wireCmd() {
  if (!$('#cmdWrap')) return;
  $('#cmdOpen')?.addEventListener('click', () => openCmd('council'));
  $('#cmdClose')?.addEventListener('click', closeCmd);
  $('#cmdCancel')?.addEventListener('click', closeCmd);
  $('#cmdBg')?.addEventListener('click', closeCmd);
  $('#cmdTabs')?.addEventListener('click', e => {
    const b = e.target.closest('button[data-type]');
    if (b) setCmdType(b.dataset.type);
  });
  $('#cmdCouncilGo')?.addEventListener('click', () => { closeCmd(); setTimeout(() => window.__officeCouncil?.open?.(), 120); });
  $('#cmdForm')?.addEventListener('submit', e => { e.preventDefault(); submitCmd(); });
  $('#cmdSendNow')?.addEventListener('click', () => submitCmd(true));
  $('#cmdPatSave')?.addEventListener('click', () => {
    const v = ($('#cmdPatInput')?.value || '').trim();
    if (!/^github_pat_[A-Za-z0-9_]{20,}$/.test(v)) { cmdError('세분화 토큰(github_pat_…)만 사용합니다.'); return; }
    try { localStorage.setItem(PAT_KEY, v); } catch (e) {}
    if ($('#cmdPatInput')) $('#cmdPatInput').value = '';
    paintCmdToken(); renderAckSync();
    if ($('#cmdMsg')?.classList.contains('err')) { const el = $('#cmdMsg'); el.classList.add('hidden'); el.textContent = ''; }
    toast('GitHub 토큰을 저장했습니다');
  });
  $('#cmdPatClear')?.addEventListener('click', () => {
    try { localStorage.removeItem(PAT_KEY); } catch (e) {}
    paintCmdToken(); renderAckSync(); toast('토큰을 지웠습니다');
  });
  document.addEventListener('keydown', e => {
    if (!cmd.open) return;
    if (e.key === 'Escape') { e.stopImmediatePropagation(); closeCmd(); }
  }, true);
}

/* ---------------------------------------------------------------- 결재 수정 요청 */
function revSend(id, btn) {
  const ap = (state.data?.approvals || []).find(x => x.id === id);
  if (!ap) return;
  const box = $(`.rev-box[data-revbox="${id}"]`);
  const input = box?.querySelector('input');
  const text = (input?.value || '').trim().replace(/\s+/g, ' ');
  if (text.length < 2) { toast('고칠 점을 한 줄로 적어 주세요'); input?.focus(); return; }
  if (!councilPat()) {
    const ok = $(`.rev-ok[data-revok="${id}"]`);
    if (ok) { ok.classList.remove('hidden'); ok.innerHTML = 'GitHub 기록이 꺼져 있습니다 — <button type="button" class="mini" data-openpat="1">토큰 넣기</button>'; }
    return;
  }
  btn.disabled = true; btn.textContent = '보내는 중';
  const at = new Date().toISOString();
  const title = `[수정요청] ${String(ap.title || ap.id)}`.slice(0, 110);
  const body = '결재 안건 수정 요청입니다. 에이전트 사무실 화면의 **수정 요청** 버튼이 만들었습니다.\n\n'
    + `- 안건: ${ap.id}\n- 제목: ${ap.title}\n- 요청: ${text}\n- 요청 시각: ${at}\n\n`
    + '```json\n' + JSON.stringify({ kind: 'approval-revision', id: ap.id, title: ap.title, request: text, requested_at: at, client: 'agent-office', version: 'v3.9' }, null, 2) + '\n```\n';
  postIssue(title, body).then(d => {
    box?.classList.remove('open');
    const ok = $(`.rev-ok[data-revok="${id}"]`);
    if (ok) { ok.classList.remove('hidden'); ok.innerHTML = `수정 요청 기록됨 · GitHub <a href="${esc(d.html_url)}" target="_blank" rel="noopener noreferrer">#${d.number}</a>`; }
    toast(`수정 요청 · GitHub #${d.number}`);
  }).catch(err => {
    btn.disabled = false; btn.textContent = '보내기';
    const ok = $(`.rev-ok[data-revok="${id}"]`);
    if (ok) { ok.classList.remove('hidden'); ok.textContent = `보내지 못했습니다 (${err.message})`; }
  });
}
function wireApprovalRev() {
  const list = $('#apList');
  if (!list) return;
  list.addEventListener('click', e => {
    const rev = e.target.closest('[data-rev]');
    if (rev) {
      const box = $(`.rev-box[data-revbox="${rev.dataset.rev}"]`);
      if (!box) return;
      const open = box.classList.toggle('open');
      if (open) box.querySelector('input')?.focus();
      return;
    }
    const send = e.target.closest('[data-revsend]');
    if (send) { revSend(send.dataset.revsend, send); return; }
    const op = e.target.closest('[data-openpat]');
    if (op) openCmd('council');
  });
  list.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const inp = e.target.closest('[data-revin]');
    if (!inp) return;
    e.preventDefault();
    const id = inp.dataset.revin;
    const b = $(`.rev-box[data-revbox="${id}"] [data-revsend]`);
    if (b) revSend(id, b);
  });
}

/* ============================================================================
   업무 현황 도넛 대시보드 (v3.7)
   office-status.json의 board(항목·상태·분야)를 읽어 두 도넛과 목록을 그린다.
   조각이나 범례를 누르면 상태×분야로 목록이 걸러지고, 확인 대기 항목은
   결재함과 같은 안건이므로 [확인]을 누르면 도넛에서도 줄어든다.
============================================================================ */
const BOARD_STATUS = {
  done:     { label: '완료',      color: '#3E7D4E' },
  progress: { label: '진행 중',   color: '#2F62C4' },
  wait:     { label: '확인 대기', color: '#B9761A' },
};
const BOARD_AREA = {
  quality: { label: '품질·개발',     color: '#5E7A97' },
  content: { label: '블로그·수익화', color: '#8CA368' },
  contest: { label: '공모전',        color: '#C08552' },
  life:    { label: '생활·체험단',   color: '#A98BA8' },
};
const AREA_ORDER = ['quality', 'content', 'contest', 'life'];
const boardFilter = { status: null, area: null };

function boardItems() {
  const b = state.data?.board || {};
  const out = [];
  for (const it of (b.items || [])) {
    if (!it || !it.title) continue;
    // 확인한 안건은 사라지지 않고 '완료'로 넘어간다 — 합계와 도넛이 흔들리지 않게
    const acked = !!(it.ap && state.acks[it.ap]);
    const qp = (it.id && window.__officeQueue?.pendingFor) ? (window.__officeQueue.pendingFor('board', it.id) || {}) : {};
    const qSent = (it.id && window.__officeQueue?.sentFor) ? window.__officeQueue.sentFor('board', it.id) : null;
    const qDone = !!(qp.done || (!qp.snooze && qSent));
    out.push({
      ...it,
      acked,
      queuedDone: qDone,
      status: (acked || qDone) ? 'done' : (BOARD_STATUS[it.status] ? it.status : 'progress'),
      area: BOARD_AREA[it.area] ? it.area : 'quality',
    });
  }
  return out;
}

function donutPaint(svg, segs, key) {
  const total = segs.reduce((s, x) => s + x.value, 0);
  const R = 46, C = 2 * Math.PI * R, drawn = segs.filter(s => s.value > 0);
  const GAP = drawn.length > 1 ? 3 : 0;
  const usable = C - GAP * drawn.length;
  let off = 0;
  const parts = segs.map(s => {
    if (!s.value) return '';
    const len = Math.max(0.8, usable * (s.value / total));
    const on = boardFilter[key] === s.id ? 'true' : 'false';
    const seg = `<circle class="dseg" role="button" tabindex="0" aria-pressed="${on}" aria-label="${esc(s.label)} ${s.value}건, 필터" data-k="${key}" data-v="${s.id}" cx="60" cy="60" r="${R}" fill="none" stroke="${s.color}" stroke-width="13" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 60 60)"><title>${esc(s.label)} ${s.value}건</title></circle>`;
    off += len + GAP;
    return seg;
  }).join('');
  svg.setAttribute('aria-label', segs.map(s => `${s.label} ${s.value}건`).join(', ') + ` · 합계 ${total}건`);
  svg.innerHTML = `<circle cx="60" cy="60" r="${R}" fill="none" stroke="#EFEAE0" stroke-width="13"></circle>${parts}`;
  return total;
}

function paintDonut(key, segs) {
  const svg = $(`#donut${key === 'status' ? 'Status' : 'Area'}`);
  const mid = $(`#donut${key === 'status' ? 'Status' : 'Area'}Total`);
  const legend = $(`#legend${key === 'status' ? 'Status' : 'Area'}`);
  if (!svg || !legend) return;
  const total = donutPaint(svg, segs, key);
  if (mid) mid.textContent = total;
  const active = boardFilter[key];
  legend.innerHTML = segs.map(s => `<button class="lg" type="button" data-k="${key}" data-v="${s.id}" aria-pressed="${active === s.id ? 'true' : 'false'}"><i style="background:${s.color}"></i><span>${esc(s.label)}</span><b>${s.value}</b></button>`).join('');
  $$(`#donut${key === 'status' ? 'Status' : 'Area'} .dseg`).forEach(el => {
    el.classList.toggle('on', active === el.dataset.v);
    el.classList.toggle('dim', !!active && active !== el.dataset.v);
  });
}

function boardSort(a, b) {
  // 확인 대기만 위에 고정하고, 나머지는 오늘 늦은 시각 순으로 보여 준다
  const aw = a.status === 'wait' ? 0 : 1, bw = b.status === 'wait' ? 0 : 1;
  if (aw !== bw) return aw - bw;
  return String(b.at || '').localeCompare(String(a.at || ''));
}

function renderBoard() {
  const box = $('#board');
  if (!box || !$('#boardList')) return;
  const b = state.data?.board || {};
  const items = boardItems();
  const cnt = { done: 0, progress: 0, wait: 0 };
  const acnt = { quality: 0, content: 0, contest: 0, life: 0 };
  items.forEach(it => { cnt[it.status]++; acnt[it.area]++; });

  paintDonut('status', Object.keys(BOARD_STATUS).map(id => ({ id, label: BOARD_STATUS[id].label, color: BOARD_STATUS[id].color, value: cnt[id] })));
  paintDonut('area', AREA_ORDER.map(id => ({ id, label: BOARD_AREA[id].label, color: BOARD_AREA[id].color, value: acnt[id] })));

  const date = String(b.date || '').slice(5).replace('-', '/');
  const dt = $('#boardDate');
  if (dt) dt.textContent = date || '오늘';
  const sub = $('#boardSub');
  if (sub) sub.textContent = b.note || `완료 ${cnt.done} · 진행 중 ${cnt.progress} · 확인 대기 ${cnt.wait} — 조각을 누르면 목록이 걸러집니다`;

  const fstat = boardFilter.status, farea = boardFilter.area;
  const list = items.filter(it => (!fstat || it.status === fstat) && (!farea || it.area === farea)).sort(boardSort);
  // 두 축은 AND로 함께 걸린다 — 화면에도 그대로 적는다
  const filterText = [
    fstat ? `상태 ${BOARD_STATUS[fstat].label}` : '',
    farea ? `분야 ${BOARD_AREA[farea].label}` : '',
  ].filter(Boolean).join(' × ');
  const title = $('#boardListTitle');
  if (title) title.textContent = filterText || '전체 안건';
  const lc = $('#boardListCount');
  if (lc) lc.textContent = `${list.length}건`;
  const chip = $('#boardFilter');
  if (chip) {
    chip.classList.toggle('hidden', !filterText);
    chip.textContent = filterText ? `필터 · ${filterText}` : '';
  }
  const reset = $('#boardReset');
  if (reset) reset.disabled = !fstat && !farea;

  const hint = (fstat || farea) && cnt.wait > 0
    ? `<li class="bi bi-hint"><span class="bi-main"><button type="button" id="boardGoWait">확인 대기 ${cnt.wait}건은 필터와 관계없이 결재 대기함에 있습니다</button></span></li>`
    : '';
  $('#boardList').innerHTML = list.length ? list.map(it => {
    const who = byId(it.who);
    const ap = (!it.acked && it.ap) ? (state.data?.approvals || []).find(a => a.id === it.ap) : null;
    return `<li class="bi" data-status="${it.status}"${it.id ? ` data-bid="${esc(it.id)}"` : ''}>
      <span class="bi-dot" aria-hidden="true"></span>
      <span class="bi-main">
        <p class="bi-t">${esc(it.title)}</p>
        <span class="bi-meta"><span class="bi-area" data-a="${it.area}">${esc(BOARD_AREA[it.area].label)}</span>${who ? `<span>${esc(who.name)}</span>` : ''}${it.at ? `<span>·</span><span>${esc(it.at)}</span>` : ''}${it.acked ? '<span>·</span><span class="bi-done">확인함</span>' : ''}${it.note ? `<span>·</span><span>${esc(it.note)}</span>` : ''}</span>
      </span>
      ${ap ? `<button class="mini primary" type="button" data-ack="${esc(ap.id)}">확인</button>` : ''}
    </li>`;
  }).join('') + hint : `<li class="board-empty">${items.length ? '이 조건에 맞는 안건이 없습니다.' : '업무 현황이 아직 없습니다.<br>레몬이 board를 갱신하면 여기에 쌓입니다.'}</li>`;

  $$('#boardList [data-ack]').forEach(btn => {
    btn.addEventListener('click', () => ackApproval(btn.dataset.ack));
  });
  $('#boardGoWait')?.addEventListener('click', () => {
    $('#apList')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    $('#apList')?.animate([{ background: '#FBF2E2' }, { background: 'transparent' }], { duration: 900 });
  });
}

function wireBoard() {
  const toggle = (k, v) => {
    boardFilter[k] = boardFilter[k] === v ? null : v;
    renderBoard();
  };
  document.addEventListener('click', e => {
    const seg = e.target.closest('.dseg');
    if (seg && seg.closest('#donutStatus, #donutArea')) { toggle(seg.dataset.k, seg.dataset.v); return; }
    const lg = e.target.closest('.lg[data-k]');
    if (lg && lg.closest('#legendStatus, #legendArea')) { toggle(lg.dataset.k, lg.dataset.v); }
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const seg = e.target.closest?.('.dseg');
    if (!seg) return;
    e.preventDefault();
    toggle(seg.dataset.k, seg.dataset.v);
  });
  $('#boardReset')?.addEventListener('click', () => {
    boardFilter.status = null; boardFilter.area = null; renderBoard();
  });
}

/* ============================================================================
   2F 기술실 — 품질 검토 · 개발 현황판 (v3.7)
============================================================================ */
const TECH_ST_LABEL = { done: '완료', progress: '진행 중', wait: '확인 대기' };
const TECH_GROUP_ORDER = ['코드 리뷰', '기술문서', '표준·시방', '교차검증', '기타'];
let techTab = 'quality';

function techItemHTML(it) {
  const st = TECH_ST_LABEL[it.status] ? it.status : 'progress';
  const who = byId(it.who);
  const pct = it.pct == null ? null : Math.max(0, Math.min(100, Number(it.pct) || 0));
  return `<li class="ti${it.detail ? ' has-detail' : ''}" data-status="${st}"${it.id ? ` data-tid="${esc(it.id)}"` : ''}>
    <span class="ti-st" aria-hidden="true"></span>
    <span class="ti-main">
      <p class="ti-t">${esc(it.title)}</p>
      <span class="ti-meta">${who ? esc(who.name) : ''}${it.at ? `${who ? ' · ' : ''}${esc(it.at)}` : ''}<span>·</span><span>${esc(TECH_ST_LABEL[st])}</span></span>
      ${pct != null ? `<div class="pbar"><i style="width:${pct}%"></i></div>` : ''}
      ${it.note ? `<p class="ti-note">${esc(it.note)}</p>` : ''}
      ${(Array.isArray(it.tags) && it.tags.length) ? `<span class="ti-tags">${it.tags.map(t => `<i>${esc(t)}</i>`).join('')}</span>` : ''}
      ${it.detail ? `<button class="ti-open" type="button" data-tdet="${esc(it.id)}">자세히 보기 <span aria-hidden="true">→</span></button>` : ''}
    </span>
    ${pct != null ? `<span class="ti-pct">${pct}%</span>` : ''}
  </li>`;
}

function techQualityHTML(items) {
  if (!items.length) return `<div class="tech-empty">품질 검토 항목이 없습니다.</div>`;
  const groups = new Map();
  for (const it of items) {
    const g = TECH_GROUP_ORDER.includes(it.group) ? it.group : '기타';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(it);
  }
  const order = [...TECH_GROUP_ORDER, ...[...groups.keys()].filter(k => !TECH_GROUP_ORDER.includes(k))];
  return order.filter(g => groups.has(g)).map(g => {
    const list = groups.get(g);
    const done = list.filter(x => x.status === 'done').length;
    return `<div class="tgroup">
      <div class="tg-head"><b>${esc(g)}</b><span>${list.length}건 · 완료 ${done}</span></div>
      <ul class="tlist">${list.map(techItemHTML).join('')}</ul>
    </div>`;
  }).join('');
}

function techDevHTML(items) {
  if (!items.length) return `<div class="tech-empty">개발 항목이 없습니다.</div>`;
  const kinds = ['해커톤', '웹앱', '자동화'];
  const groups = new Map();
  for (const it of items) {
    const g = kinds.includes(it.kind) ? it.kind : '기타';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(it);
  }
  return [...kinds, '기타'].filter(g => groups.has(g)).map(g => {
    const list = groups.get(g);
    return `<div class="tgroup">
      <div class="tg-head"><b>${esc(g)}</b><span>${list.length}건</span></div>
      <ul class="tlist">${list.map(techItemHTML).join('')}</ul>
    </div>`;
  }).join('');
}

function techLogHTML(items) {
  if (!items.length) return `<div class="tech-empty">검토·배포 기록이 없습니다.</div>`;
  return `<ul class="tech-log">${items.map(e => {
    const k = e.kind === '배포' ? 'dep' : (e.kind === '검토' || e.kind === '교차검증') ? 'rev' : '';
    const who = byId(e.who);
    const tail = [who?.name || (e.who && !who ? e.who : ''), e.note || ''].filter(Boolean).join(' · ');
    return `<li class="tlog"><time>${esc(e.at || '')}</time><span class="k ${k}">${esc(e.kind || '기록')}</span><span><b>${esc(e.title || '')}</b>${tail ? `<em>${esc(tail)}</em>` : ''}</span></li>`;
  }).join('')}</ul>`;
}

function renderTech() {
  const main = $('#techMain');
  if (!main) return;
  const t = state.data?.tech || {};
  const q = Array.isArray(t.quality) ? t.quality : [];
  const v = Array.isArray(t.dev) ? t.dev : [];
  const log = Array.isArray(t.log) ? t.log : [];
  const checks = Array.isArray(t.checks) ? t.checks : [];
  const tq = $('#tqCount'), td = $('#tdCount');
  if (tq) tq.textContent = q.length;
  if (td) td.textContent = v.length;
  const sub = $('#techSub');
  if (sub) sub.textContent = t.label || '표준·코드 리뷰, 교차검증 결과, 배포 기록을 한 판에';
  main.innerHTML = techTab === 'dev' ? techDevHTML(v) : techTab === 'log' ? techLogHTML(log) : techQualityHTML(q);
  const cl = $('#techChecks');
  if (cl) cl.innerHTML = (checks.length ? checks.map(c => {
    const warn = c.ok === false;
    return `<li class="${warn ? 'warn' : ''}"><i aria-hidden="true">${warn ? '!' : '✓'}</i><span>${esc(c.label)}</span><b>${esc(c.value)}</b></li>`;
  }).join('') : '<li><i>·</i><span>점검 항목 없음</span><b>—</b></li>')
    + (t.checked_at ? `<li class="qwhen"><span>마지막 점검 ${esc(t.checked_at)}</span></li>` : '');
  const tech = $('#tech');
  if (tech) tech.dataset.floor = state.floor === '2f' ? 'on' : '';
}

function selectTechTab(id) {
  techTab = id;
  $$('.tech-tabs button[data-tech]').forEach(x => {
    const on = x.dataset.tech === techTab;
    x.classList.toggle('on', on);
    x.setAttribute('aria-selected', on ? 'true' : 'false');
    x.tabIndex = on ? 0 : -1;
  });
  renderTech();
}
function wireTech() {
  const tabs = $$('.tech-tabs button[data-tech]');
  tabs.forEach((b, i) => {
    b.id = `techtab-${b.dataset.tech}`;
    b.setAttribute('aria-controls', 'techMain');
    b.tabIndex = i === 0 ? 0 : -1;
    b.addEventListener('click', () => selectTechTab(b.dataset.tech));
    b.addEventListener('keydown', e => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      next.focus();
      selectTechTab(next.dataset.tech);
    });
  });
  const main = $('#techMain');
  if (main) { main.setAttribute('role', 'tabpanel'); }
}

function agentTechHTML(a) {
  if (floorOf(a) !== '2f') return '';
  const t = state.data?.tech || {};
  const items = [
    ...(t.quality || []).map(x => ({ ...x, _g: '품질' })),
    ...(t.dev || []).map(x => ({ ...x, _g: '개발' })),
  ].filter(x => x.who === a.id);
  if (!items.length) return '';
  return `<h5>기술실 업무 <span class="brain-ref">${items.length}건</span></h5><ul class="tlist">${items.map(techItemHTML).join('')}</ul>`;
}

/* ============================================================================
   확인 버튼 → GitHub [결재확인] 기록 (기술 토의와 같은 PAT 재사용)
   - 토큰은 이 브라우저(localStorage)에만 있고, Issues Read/Write 하나만 쓴다.
   - 이미 기록한 안건은 다시 만들지 않는다(중복 이슈 방지).
============================================================================ */
const GH_REPO = 'tessios/pickle-mac-control';
const PAT_KEY = 'agent_office_council_pat_v1';
const ACK_ISSUE_KEY = 'agent_office_ack_issue_v1';
const ackIssues = (() => {
  try { return JSON.parse(localStorage.getItem(ACK_ISSUE_KEY) || '{}') || {}; } catch (e) { return {}; }
})();
function saveAckIssues() { try { localStorage.setItem(ACK_ISSUE_KEY, JSON.stringify(ackIssues)); } catch (e) {} }
function councilPat() { try { return localStorage.getItem(PAT_KEY) || ''; } catch (e) { return ''; } }

function renderAckSync() {
  const el = $('#ackSync');
  if (!el) return;
  const on = !!councilPat();
  el.classList.toggle('on', on);
  el.innerHTML = `<i aria-hidden="true"></i>${on
    ? 'GitHub 기록 켜짐 — 확인하면 비공개 저장소에 [결재확인]을 남깁니다'
    : 'GitHub 기록 꺼짐 — 확인은 이 브라우저에만 저장됩니다 · <button type="button" id="ackSyncSet">토큰 넣기</button>'}`;
  $('#ackSyncSet')?.addEventListener('click', () => {
    const c = window.__officeCouncil;
    if (c?.open) { c.open(); setTimeout(() => c.openPat?.(true), 140); }
  });
}

async function syncAckIssue(ap) {
  if (!ap || ackIssues[ap.id]) return;
  const token = councilPat();
  if (!token) return;
  const at = new Date().toISOString();
  const payload = {
    kind: 'approval-ack', id: ap.id, title: ap.title, from: ap.from || null,
    priority: ap.priority ?? null, requested_at: ap.requested_at || null, acked_at: at, client: 'agent-office',
  };
  const body = '결재 확인 기록입니다. 에이전트 사무실 화면의 **확인** 버튼이 만들었습니다.\n\n'
    + `- 안건: ${ap.id}\n- 제목: ${ap.title}\n- 올린 직원: ${ap.from || '-'}\n- 접수: ${ap.requested_at || '-'}\n- 확인 시각: ${at}\n\n`
    + '```json\n' + JSON.stringify(payload, null, 2) + '\n```\n';
  try {
    const res = await fetch(`https://api.github.com/repos/${GH_REPO}/issues`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: `[결재확인] ${String(ap.title || ap.id).slice(0, 90)}`, body }),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const d = await res.json();
    ackIssues[ap.id] = { number: d.number, url: d.html_url, at };
    saveAckIssues();
    renderAcks();
    toast(`확인 · GitHub에 [결재확인] #${d.number} 기록`);
  } catch (e) {
    toast('확인은 저장됨 · GitHub 기록은 실패(토큰 권한 확인)');
  }
}

function ackApproval(id) {
  const ap = (state.data?.approvals || []).find(x => x.id === id);
  if (!ap) return;
  if (state.acks[id]) return;                       // 이미 확인한 안건은 중복 처리하지 않는다
  state.acks[id] = new Date().toISOString();
  saveAcks();
  const r = ap.from ? awardXp(ap.from, XP_PER_ACK, 'ap:' + id) : null;
  renderApprovals();
  renderBoard();
  if (state.sheetId) openSheet(state.sheetId);
  v46Notify('ack');
  if (r && r.after.lv > r.before.lv) toast(`${r.name} Lv.${r.after.lv} 달성 · 결재 처리 +${XP_PER_ACK} XP`);
  else if (r) toast(`${r.name} +${XP_PER_ACK} XP · 확인을 저장했습니다`);
  else toast('확인 표시를 저장했습니다');
  syncAckIssue(ap);
}

const FOCUS_TOTAL = 25 * 60;
const focus = { left: FOCUS_TOTAL, running: false, timer: null };
const clock2 = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
function paintFocus() {
  const card = $('#focusCard');
  if (!card) return;
  $('#focusTime').textContent = clock2(focus.left);
  card.classList.toggle('run', focus.running);
  card.classList.toggle('done', focus.left === 0 && !focus.running);
  const btn = $('#focusBtn');
  if (focus.running) btn.innerHTML = '멈춤 <span aria-hidden="true">❚❚</span>';
  else if (focus.left === 0) btn.innerHTML = '다시 <span aria-hidden="true">↻</span>';
  else if (focus.left < FOCUS_TOTAL) btn.innerHTML = '계속 <span aria-hidden="true">▸</span>';
  else btn.innerHTML = '시작 <span aria-hidden="true">▸</span>';
  $('#focusReset').hidden = focus.left === FOCUS_TOTAL && !focus.running;
  $('#focusHint').textContent = focus.left === 0 ? '끝났습니다. 잠깐 쉬어 가세요.'
    : focus.running ? '집중 중 · 한 번에 한 가지.'
    : focus.left < FOCUS_TOTAL ? '잠시 멈췄습니다.' : 'one step at a time.';
}
function stopFocus() { focus.running = false; clearInterval(focus.timer); focus.timer = null; paintFocus(); }
function startFocus() {
  if (focus.left === 0) focus.left = FOCUS_TOTAL;
  focus.running = true;
  clearInterval(focus.timer);
  focus.timer = setInterval(() => {
    focus.left = Math.max(0, focus.left - 1);
    if (focus.left === 0) { stopFocus(); toast('집중 25분 완료 · 잠깐 쉬어 가세요'); }
    else paintFocus();
  }, 1000);
  paintFocus();
}
function wireHub() {
  $('#focusBtn').addEventListener('click', () => (focus.running ? stopFocus() : startFocus()));
  $('#focusReset').addEventListener('click', () => { stopFocus(); focus.left = FOCUS_TOTAL; paintFocus(); toast('타이머를 25:00으로 되돌렸습니다'); });
  const goApprovals = () => {
    document.querySelector('.col-left')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    $('#apList')?.animate([{ background: '#FBF2E2' }, { background: 'transparent' }], { duration: 900 });
    toast('레몬 — 결재 대기함에서 확인할 수 있습니다');
  };
  $('#aiBtn')?.addEventListener('click', goApprovals);
  $('#tabLemon').addEventListener('click', goApprovals);
  $$('.tabbar [data-nav]').forEach(el => el.addEventListener('click', () => {
    $$('.tabbar [data-nav]').forEach(x => x.classList.remove('on'));
    el.classList.add('on');
  }));
  paintFocus();
}

/* ---------------------------------------------------------------- 레벨 · 경험치 */
const XP_KEY = 'agent_office_xp_v1';
const XP_PER_ACK = 40;   /* update_status.py의 XP_CLOSE와 같은 값 — 서버 반영 때 숫자가 튀지 않게 */
const xpAwards = (() => {
  try { return JSON.parse(localStorage.getItem(XP_KEY) || '{}') || {}; } catch (e) { return {}; }
})();
/* 서버(update_status.py)의 next_need와 같은 식을 쓴다 */
const nextNeed = lv => Math.round(60 + 28 * Math.pow(Math.max(1, lv) - 1, 1.35));
function bonusXp(id) {
  return Object.values(xpAwards).reduce((s, x) => s + (x && x.agent === id ? (x.xp || 0) : 0), 0);
}
function progressOf(a) {
  let lv = Math.max(1, Number(a.level) || 1);
  let xp = Math.max(0, Number(a.xp) || 0) + bonusXp(a.id);
  let next = Number(a.xp_next) || nextNeed(lv);
  let guard = 0;
  while (xp >= next && guard++ < 40) { xp -= next; lv += 1; next = nextNeed(lv); }
  return { lv, xp, next, pct: Math.max(2, Math.min(100, Math.round((xp / Math.max(1, next)) * 100))) };
}
function lvChip(a, extra = '') {
  const p = progressOf(a);
  return `<span class="lvchip${extra}" title="경험치 ${p.xp} / ${p.next}" aria-label="레벨 ${p.lv}, 경험치 ${p.xp} / ${p.next}">Lv.<b>${p.lv}</b></span>`;
}
function saveXp() { try { localStorage.setItem(XP_KEY, JSON.stringify(xpAwards)); } catch (e) {} }
/* 서버가 결재를 내려 경험치를 이미 준 안건은 로컬 보너스를 지운다(이중 지급 방지) */
function reconcileXp(data) {
  const ids = new Set((data?.approvals || []).map(x => x.id));
  let changed = false;
  for (const k of Object.keys(xpAwards)) {
    const apId = k.startsWith('ap:') ? k.slice(3) : k;
    if (!ids.has(apId)) { delete xpAwards[k]; changed = true; }
  }
  if (changed) saveXp();
}
function awardXp(agentId, amount, key) {
  const a = byId(agentId);
  if (!a) return null;
  if (xpAwards[key]) return null;             // 같은 안건으로 두 번 오르지 않게
  const before = progressOf(a);
  xpAwards[key] = { agent: agentId, xp: amount, at: new Date().toISOString() };
  saveXp();
  const after = progressOf(a);
  try {
    renderStaffList();
    // 시트 전체를 다시 그리면 스크롤·포커스가 날아가므로 경험치 블록만 바꾼다
    if (state.sheetId === agentId) {
      const blk = document.querySelector('#sheet .xpblock');
      if (blk) blk.outerHTML = xpBlockHTML(a);
    }
  } catch (e) {}
  return { before, after, name: a.name };
}
function xpBlockHTML(a) {
  const p = progressOf(a);
  const title = levelTitle(p.lv);
  return `<div class="xpblock">
    <div class="xptop"><b>Lv.${p.lv} · ${title}</b><span>${p.xp} / ${p.next} XP</span></div>
    <div class="xpbar"><i style="width:${p.pct}%"></i></div>
    <div class="xpnote">결재를 처리하거나 일을 마치면 경험치가 오릅니다 · 다음 레벨까지 ${Math.max(0, p.next - p.xp)} XP</div>
  </div>`;
}
const LEVEL_TITLES = ['수습', '주니어', '에이전트', '시니어', '리드', '수석', '총괄'];
function levelTitle(lv) {
  if (lv >= 16) return '총괄';
  if (lv >= 13) return '수석';
  if (lv >= 10) return '리드';
  if (lv >= 7) return '시니어';
  if (lv >= 4) return '에이전트';
  return '주니어';
}

/* ---------------------------------------------------------------- 회의록 · 결정 로그 */
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
function meetDateText(d) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ''));
  if (!m) return d || '—';
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return `${Number(m[2])}.${Number(m[3])} (${DOW[dt.getDay()] || ''})`;
}
function meetingList() {
  return [...(state.data?.meetings || [])]
    .filter(m => m && (m.agenda || m.title))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}
function renderMeetings() {
  const ms = meetingList();
  const cnt = $('#hubMeetingCount');
  if (cnt) cnt.textContent = ms.length ? `${ms.length}건` : '0건';
  const list = $('#meetList');
  if (!list) return;
  const sub = $('#meetSub');
  if (sub) sub.textContent = ms.length
    ? `최근 ${ms.length}건 · 마지막 ${meetDateText(ms[0].date)}`
    : '아직 남긴 회의록이 없습니다';
  const today = new Date().toLocaleDateString('sv-SE');
  const sig = JSON.stringify(ms) + today;
  if (sig === renderMeetings._sig) return;   // 60초 폴링마다 통째로 다시 그리지 않는다
  renderMeetings._sig = sig;
  const keepTop = list.scrollTop;
  list.innerHTML = ms.length ? ms.map(m => {
    const people = (Array.isArray(m.participants) ? m.participants : []).map(id => {
      const a = byId(id);
      const nm = a?.name || id;
      return `<span class="m-person"><span class="m-ava" aria-hidden="true">${a ? `<svg viewBox="4 6 92 96">${agentSvg(a.id, 'idle')}</svg>` : ''}</span>${esc(nm)}</span>`;
    }).join('')
      + (Array.isArray(m.external) ? m.external.map(id => `<span class="m-person ext"><span class="m-ava" aria-hidden="true"></span>${esc(id === 'gpt' ? 'GPT' : id)}</span>`).join('') : '');
    return `<article class="meet-item${String(m.date || '').slice(0, 10) === today ? ' now' : ''}">
      <div class="m-top"><span class="m-date">${esc(meetDateText(m.date))}</span>${m.place ? `<span class="m-place">${esc(m.place)}</span>` : ''}${m.source === 'tech-council' ? '<span class="m-src">기술 토의</span>' : ''}</div>
      <h4>${esc(m.agenda || m.title || '')}</h4>
      ${people ? `<div class="m-people">${people}</div>` : ''}
      ${m.decision ? `<p class="m-dec"><b>결정</b>${esc(m.decision)}</p>` : ''}
      ${m.next ? `<p class="m-next"><b>다음</b>${esc(m.next)}</p>` : ''}
      ${crossBlockHTML(m.cross_check, ' compact')}
    </article>`;
  }).join('') : `<div class="empty" style="padding:26px 12px;text-align:center;font-size:11.5px;color:var(--ink-3)">
      회의록이 아직 없습니다.<br>레몬이 office-status.json의 meetings에 남기면 여기에 쌓입니다.</div>`;
  list.scrollTop = keepTop;
}
let meetOpen = false, meetOpener = null;
function openMeetings() {
  renderMeetings();
  const wrap = $('#meetWrap');
  if (!wrap) return;
  meetOpener = document.activeElement;
  wrap.classList.remove('hidden');
  meetOpen = true;
  if (window.innerWidth > 720) document.body.style.overflow = 'hidden';
  setTimeout(() => $('#meetClose')?.focus({ preventScroll: true }), 40);
}
function closeMeetings() {
  const wrap = $('#meetWrap');
  if (!wrap) return;
  wrap.classList.add('hidden');
  meetOpen = false;
  document.body.style.overflow = '';
  try { meetOpener?.focus?.({ preventScroll: true }); } catch (e) {}
  meetOpener = null;
}
function wireMeetings() {
  $('#meetingBtn')?.addEventListener('click', openMeetings);
  $('#meetingCard')?.addEventListener('click', e => { if (e.target.closest('button')) return; openMeetings(); });
  $('#meetClose')?.addEventListener('click', closeMeetings);
  $('#meetBg')?.addEventListener('click', closeMeetings);
  // Esc는 가장 위에 열린 것 하나만 닫는다(모달 → 시트 → 날씨 팝업 순)
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && meetOpen) { e.stopImmediatePropagation(); closeMeetings(); }
  }, true);
}

/* ---------------------------------------------------------------- 창밖 날씨 */
let wmod = null;
const WIND16 = ['북', '북북동', '북동', '동북동', '동', '동남동', '남동', '남남동', '남', '남남서', '남서', '서남서', '서', '서북서', '북서', '북북서'];
function windText(deg) {
  if (deg == null) return '—';
  return WIND16[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16] + '풍';
}
async function bootWeather(force) {
  try {
    if (!wmod) wmod = await import('./weather.js');
  } catch (e) { console.warn('[weather] 모듈 없음', e); return; }
  const w = await wmod.loadWeather({ force: !!force });
  state.weather = w;
  paintWeather(w);
  state.office?.setWeather(w);
  // 첫 로드가 네트워크 때문에 비었으면 8초 뒤 한 번만 다시 시도한다(무한 재시도 방지)
  if (!bootWeather._retried && w.source !== 'live' && w.source !== 'cache') {
    bootWeather._retried = true;
    setTimeout(() => bootWeather(true), 8000);
  }
}
function paintWeather(w) {
  if (!w || !wmod) return;
  const chip = $('#weatherChip');
  if (chip) {
    const t = w.temp == null ? '' : ` ${Math.round(w.temp)}°`;
    const ico = $('#weatherIco');
    if (ico) ico.innerHTML = wmod.weatherSVG(w.key);
    $('#weatherTx').textContent = `${w.label || '흐림'}${t}`;
    chip.dataset.stale = (w.source === 'live' || w.source === 'cache') ? '0' : '1';
    chip.title = w.source === 'live' ? '창밖 실시간 날씨 — 눌러서 자세히'
      : w.source === 'cache' ? '최근 확인한 날씨 — 눌러서 자세히'
      : '날씨를 불러오지 못해 기본 하늘로 표시 중';
  }
  const pop = $('#weatherPop');
  if (pop) {
    const live = w.source === 'live';
    const rows = [
      ['기온', w.temp == null ? '—' : `${w.temp.toFixed(1)}°C`],
      ['체감', w.feels == null ? '—' : `${w.feels.toFixed(1)}°C`],
      ['습도', w.humidity == null ? '—' : `${Math.round(w.humidity)}%`],
      ['바람', w.wind == null ? '—' : `${w.wind.toFixed(1)} m/s ${windText(w.windDir)}`],
      ['구름', w.cloud == null ? '—' : `${Math.round(w.cloud)}%`],
    ];
    if (w.tmax != null && w.tmin != null) rows.push(['오늘', `${Math.round(w.tmin)}° / ${Math.round(w.tmax)}°`]);
    const note = live ? 'Open-Meteo 실시간 · 사무실 인근 좌표 기준'
      : w.source === 'cache' ? '최근 확인값 · 15분 캐시'
      : w.source === 'cached' ? `${w.staleMin != null ? w.staleMin + '분 전 값' : '최근 값'} · 연결이 느려 캐시를 씁니다`
      : '기본 하늘로 표시 중 · 연결되면 자동으로 바뀝니다';
    pop.innerHTML = `<h5><span class="wico">${wmod.weatherSVG(w.key)}</span>창밖 날씨 · ${esc(w.day ? '낮' : '밤')}</h5>`
      + rows.map(([k, v]) => `<div class="wrow"><span>${k}</span><b>${esc(v)}</b></div>`).join('')
      + `<div class="wnote">${esc(note)}</div>`;
  }
  if (state.office) state.office.setWeather(w);
}
function wireWeather() {
  const chip = $('#weatherChip'), pop = $('#weatherPop');
  if (!chip || !pop) return;
  const close = () => { pop.classList.add('hidden'); chip.setAttribute('aria-expanded', 'false'); };
  chip.addEventListener('click', e => {
    e.stopPropagation();
    // 실시간 값을 못 받은 상태에서 누르면 한 번 더 시도한다
    const w = state.weather;
    if (w && (w.source === 'fallback' || w.source === 'cached')) bootWeather(true);
    const hidden = pop.classList.contains('hidden');
    pop.classList.toggle('hidden', !hidden);
    chip.setAttribute('aria-expanded', hidden ? 'true' : 'false');
  });
  document.addEventListener('click', e => {
    if (!pop.classList.contains('hidden') && !e.target.closest('#weatherPop') && !e.target.closest('#weatherChip')) close();
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (meetOpen || state.sheetId) return;      // 모달·시트가 위에 있으면 그쪽이 먼저 닫힌다
    if (pop.classList.contains('hidden')) return;
    close();
    chip.focus({ preventScroll: true });
  });
}

/* ---------------------------------------------------------------- 건물 요약 (모바일 전체 보기) */
function renderFloorSummary() {
  const box = $('#floorSummary');
  if (!box) return;
  box.innerHTML = ['2f', '1f'].map(f => {
    const list = agentsOf(f);
    const c = {};
    list.forEach(a => c[a.state] = (c[a.state] || 0) + 1);
    const rows = ['working', 'awaiting', 'handoff', 'idle', 'offline'].filter(k => c[k])
      .map(k => `<span data-s="${k}"><em></em>${STATE[k].label} <b>${c[k]}</b></span>`).join('');
    return `<button class="fsum ${f === '2f' ? 'tech' : ''}" data-floor="${f}">
      <div class="fs-top"><b>${FLOORS[f].short}</b><span>${FLOORS[f].name}</span><i>${list.length}명</i></div>
      <div class="fs-rows">${rows || '<span>직원 없음</span>'}</div>
      <div class="fs-go">들어가기 →</div>
    </button>`;
  }).join('');
  box.querySelectorAll('[data-floor]').forEach(b => b.addEventListener('click', () => applyFloor(b.dataset.floor)));
}

function updateFloorBadges() {
  const agents = state.data?.agents || [];
  $$('.fseg button[data-floor]').forEach(b => {
    const f = b.dataset.floor;
    const n = f === 'all' ? agents.filter(a => a.state === 'awaiting').length
      : agentsOf(f).filter(a => a.state === 'awaiting').length;
    b.dataset.badge = n ? String(n) : '';
    b.title = n ? `${FLOORS[f]?.tag || '전체'} · 결재 대기 ${n}건` : '';
  });
}

/* ---------------------------------------------------------------- render all */
function renderAll() {
  [renderCounts, buildLabels, renderApprovals, renderWorklog, renderHub, renderPipeline,
   renderHandoff, renderRules, renderStaffList, renderMeta, renderFloorSummary, updateFloorBadges,
   renderMeetings, renderBoard, renderTech, renderAckSync,
   renderDivisions, renderEngines, renderAutonomousLog]
    .forEach(fn => { try { fn(); } catch (e) { console.error('[render]', fn.name, e); } });
  applyFloor(state.floor, false);
  applyView(state.view);
  if (state.office) {
    state.office.setPending?.(pendingByAgent());
    state.office.setData(state.data?.agents || []);
  }
}

/* 결재함에 남은 안건을 담당별로 센다 — 3D에서 손 들기·대기 배지로 보인다 */
function pendingByAgent() {
  const out = {};
  for (const a of (state.data?.approvals || [])) {
    if (!a || state.acks[a.id]) continue;
    const id = a.from;
    if (!id) continue;
    out[id] = (out[id] || 0) + 1;
  }
  return out;
}

/* ---------------------------------------------------------------- view */
function applyView(v) {
  state.view = v;
  const isList = v === 'list';
  $('#stageWrap').classList.toggle('hidden', isList);
  $('#staffList').classList.toggle('hidden', !isList);
  $$('.seg button[data-view]').forEach(b => {
    const on = b.dataset.view === v;
    b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  state.office?.setPaused(isList);
  if (!isList) requestAnimationFrame(() => { resizeVisible(); positionLabels(); });
}
$$('.seg button[data-view]').forEach(b => b.addEventListener('click', () => {
  applyView(b.dataset.view);
  try { localStorage.setItem(VIEW_KEY, b.dataset.view); } catch (e) {}
}));

/* ---------------------------------------------------------------- floor switch */
function resizeVisible() {
  state.office?.resize();
}
function applyFloor(f, save = true) {
  const changed = state.floor !== f;
  state.floor = f;
  $$('.fseg button[data-floor]').forEach(b => {
    const on = b.dataset.floor === f;
    b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  /* 같은 층을 다시 적용할 때는 카메라를 건드리지 않는다
     (60초마다 상태를 다시 그릴 때 구역 줌·투어 시점이 풀리지 않게) */
  if (changed || save) state.office?.setFloor(f);
  if (state.data) { renderCounts(); renderFloorSummary(); updateFloorBadges(); renderStaffList(); renderTech(); if (state.view === 'floor') requestAnimationFrame(positionLabels); }
  if (save) {
    try { localStorage.setItem(FLOOR_KEY, f); } catch (e) {}
    try { history.replaceState(null, '', (location.search || '') + (f === 'all' ? '#all' : '#' + f)); } catch (e) {}
  }
}
$$('.fseg button[data-floor]').forEach(b => b.addEventListener('click', () => {
  state.office?.stopTour?.();
  setZoneChip(null);
  applyFloor(b.dataset.floor);
  toast(b.dataset.floor === 'all' ? '건물 전체 — 1F·2F를 함께 봅니다' : `${FLOORS[b.dataset.floor].tag}으로 카메라를 옮깁니다`);
}));

/* ---------------------------------------------------------------- sheet */
function openSheet(id) {
  const a = byId(id); if (!a) return;
  // 다른 층 사람을 고르면 그 층 카메라로 먼저 옮겨 준다
  if (state.floor !== 'all' && floorOf(a) !== state.floor) applyFloor(floorOf(a), false);
  state.sheetId = id;
  updateLabels();
  $('#sheetAva').innerHTML = `<svg viewBox="4 6 92 96">${agentSvg(a.id, a.state)}</svg>`;
  $('#sheetName').innerHTML = `${esc(a.name)} <span class="fchip ${floorOf(a) === '2f' ? 'tech' : ''}">${floorTag(a)}</span>`;
  $('#sheetRoom').textContent = a.room || '';
  $('#sheetRole').textContent = a.role || '';
  const st = STATE[a.state] || { label: a.state, color: 'var(--off)' };
  const act = activityOf(a);
  const aps = (state.data?.approvals || []).filter(x => x.from === a.id && !state.acks[x.id]);
  $('#sheetBody').innerHTML = `
    <div class="sheet-state"><span class="stdot" style="background:${st.color}"></span>${st.label}
      <span class="actchip" data-a="${act.cls}" title="${esc(act.title)}">마지막 활동 <b>${esc(act.text)}</b></span></div>
    <p class="actline">${act.abs ? `${esc(act.abs)} 기록 기준 · 접속 중 표시가 아닙니다` : '기록된 활동 시각이 없어 <b>대기</b>로 표시합니다'}</p>
    <div class="sheet-grid">
      <div class="cell wide"><div class="k">지금 하는 일</div><div class="v" style="font-weight:600">${esc(a.task || '—')}</div></div>
      <div class="cell"><div class="k">맥락 사용</div><div class="v">${isPartner(a) ? '—' : `${a.ctx_pct ?? 0}%`}</div>
        <div class="bar" style="margin-top:6px;height:4px;background:#EEE9DF;border-radius:2px;overflow:hidden"><i style="display:block;height:100%;width:${isPartner(a) ? 0 : Math.min(100, a.ctx_pct || 0)}%;background:#B9B3A5"></i></div>${isPartner(a) ? '<div class="k" style="margin-top:4px">외부 협업 에이전트 · 맥락 수치 없음</div>' : ''}</div>
      <div class="cell"><div class="k">압축</div><div class="v">${a.compactions ?? 0}회</div></div>
      <div class="cell"><div class="k">모델</div><div class="v">${esc(a.model || '—')}</div></div>
      <div class="cell"><div class="k">계정</div><div class="v">${esc(a.account_alias || '—')}</div></div>
    </div>
    ${xpBlockHTML(a)}
    ${externalHTML(a)}
    ${agentTechHTML(a)}
    ${(a.log && a.log.length) ? `<h5>최근 기록</h5><ul class="logs">${a.log.map(l => `<li><i></i><span>${esc(l)}</span></li>`).join('')}</ul>` : ''}
    ${a.brain ? `<h5>프로젝트 두뇌${a.brain.ref ? ` <span class="brain-ref">${esc(a.brain.ref)}</span>` : ''}</h5>
      <div class="brain">
        <div class="brain-nums">
          <span><b>${a.brain.active_count ?? 0}</b>누적 기억</span>
          <span><b>${a.brain.learned_7d ?? 0}</b>최근 7일 학습</span>
          <span>${a.brain.has_conflict ? '판단 대기 1건' : '충돌 없음'}</span>
        </div>
        ${(a.brain.recent && a.brain.recent.length) ? `<ul class="brain-rules">${a.brain.recent.map(r => `<li><i class="bt bt-${esc(r.type || 'etc')}">${esc((r.type || 'etc').toUpperCase())}</i><span>${esc(r.label || '')}</span></li>`).join('')}</ul>` : ''}
        <div class="brain-note">규칙 원문은 공개 파일에 두지 않습니다 · 상세는 Drive 비공개 폴더${a.brain.updated ? ` · ${esc(a.brain.updated)} 갱신` : ''}</div>
      </div>` : ''}
    ${aps.length ? `<h5>이 직원의 결재 대기 ${aps.length}건</h5><div class="sheet-aps">${aps.map(x => `<button data-ack="${esc(x.id)}"><span style="margin:0;color:var(--ink);font-size:11.5px">${esc(x.title)}</span><span>확인</span></button>`).join('')}</div>` : ''}
  `;
  $$('#sheetBody [data-ack]').forEach(b => b.addEventListener('click', () => ackApproval(b.dataset.ack)));
  $('#sheetBg').classList.remove('hidden'); $('#sheet').hidden = false;
  requestAnimationFrame(() => { $('#sheetBg').classList.add('open'); $('#sheet').classList.add('open'); });
  if (window.innerWidth > 720) { document.body.style.overflow = 'hidden'; $('#sheetClose').focus({ preventScroll: true }); }
}
function closeSheet() {
  $('#sheetBg').classList.remove('open'); $('#sheet').classList.remove('open');
  document.body.style.overflow = '';
  setTimeout(() => { $('#sheetBg').classList.add('hidden'); $('#sheet').hidden = true; }, 190);
  state.sheetId = null;
  updateLabels();
  state.office?.clearSelect();
}
$('#sheetBg').addEventListener('click', closeSheet);
$('#sheetClose').addEventListener('click', closeSheet);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && state.sheetId) closeSheet(); });

/* ---------------------------------------------------------------- util */
let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast(text + ' 복사됨'); }
  catch (e) {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast(text + ' 복사됨'); } catch (_) { toast('복사할 수 없습니다: ' + text); }
    ta.remove();
  }
}
function tickClock() {
  const now = new Date();
  $('#clockNow').textContent = now.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
}
$('#refresh').addEventListener('click', () => loadData(true));
$('#ackToggle').addEventListener('click', () => {
  const list = $('#ackList'), open = !list.classList.contains('hidden');
  list.classList.toggle('hidden', open);
  $('#ackToggle').setAttribute('aria-expanded', open ? 'false' : 'true');
  $('#ackArrow').textContent = open ? '펼치기' : '접기';
});

/* ---------------------------------------------------------------- 3D 시작 */
async function boot3D() {
  let initOffice;
  try {
    // ?scene=25 — 2.5D 하이브리드(1F 10자리 · 19명). 쿼리가 없으면 v3.9 그대로.
    const scene25 = new URLSearchParams(location.search).get('scene') === '25';
    const mod = await Promise.race([
      import(scene25 ? './scene25.js' : './office3d.js'),
      new Promise((_, rej) => setTimeout(() => rej(new Error('3D 로딩 시간 초과')), scene25 ? 30000 : 20000)),
    ]);
    initOffice = mod.initOffice;
  } catch (e) {
    showFallback('3D 라이브러리를 불러오지 못했습니다(네트워크 차단·시간 초과). 아래 리스트로 상태를 확인하세요.');
    return;
  }
  try {
    const office = await initOffice({
      canvas: $('#officeCanvas'),
      wrap: $('#buildingStage'),
      onSelect: (aid) => { state.office?.focus?.(aid); openSheet(aid); },
      onMeeting: () => openMeetings(),
      onApproveDesk: () => {
        document.querySelector('.col-left')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        $('#apList')?.animate([{ background: '#FBF2E2' }, { background: 'transparent' }], { duration: 900 });
        toast('결재 대기함 — 왼쪽 패널에서 확인할 수 있습니다');
      },
      onCollab: () => {
        document.getElementById('collab')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        toast('🤝 협업실 — 레몬↔뿌요 협업 기록');
      },
    });
    state.office = office;
    // ?debug — 콘솔에서 카메라·에이전트를 직접 확인할 때만 연다(화면 동작은 같다)
    if (new URLSearchParams(location.search).has('debug')) window.__office = office;
    if (state.weather) office.setWeather(state.weather);
    office.setFrameHandler(() => positionLabels());
    office.setPending?.(pendingByAgent());
    office.setData(state.data?.agents || []);
    applyCollabTo3D();
    office.setFloor(state.floor, true);
    office.onTour?.(renderTourUI);
    office.onZone?.(key => setZoneChip(key));
    office.onWalk?.(renderWalkUI);
    renderTourUI({ active: false, i: 0, count: 4, label: '' });
    office.setDeployActive(hasDeploying());
    if (state.view === 'list') office.setPaused(true);
  } catch (e) {
    console.error('[office3d]', e);
    showFallback('브라우저가 WebGL을 지원하지 않거나 3D 화면을 만들지 못했습니다. 아래 리스트로 상태를 확인하세요.');
    return;
  }
  $('#stageLoad').classList.add('done');
  setTimeout(() => $('#stageLoad')?.remove(), 600);
  if (state.data) renderAll();
  applyFloor(state.floor, false);
  setTimeout(() => $('#hint')?.classList.add('fade'), 7000);
}

function showFallback(msg) {
  $('#stageLoad').classList.add('done');
  $('#fallback').classList.remove('hidden');
  $('#fallbackMsg').textContent = msg;
  applyView('list');
}

$('#fallbackList').addEventListener('click', () => applyView('list'));
$('#zoomIn').addEventListener('click', () => { state.office?.stopTour?.(); state.office?.zoomBy(1.18); });
$('#zoomOut').addEventListener('click', () => { state.office?.stopTour?.(); state.office?.zoomBy(0.85); });
$('#resetView').addEventListener('click', () => { state.office?.stopTour?.(); setZoneChip(null); state.office?.resetView(); });
$('#officeCanvas')?.addEventListener('dblclick', () => { state.office?.stopTour?.(); setZoneChip(null); state.office?.resetView(); });

/* ---------------------------------------------------------------- 구역 줌인 · 오피스 투어 */
const ZONE_LABEL = { ops: '1F 운영실', tech: '2F 기술실', studio: '창작 스튜디오', all: '전체 뷰' };
function setZoneChip(key) {
  $$('#zoneBar [data-zone]').forEach(b => b.classList.toggle('on', b.dataset.zone === key));
}
$('#zoneBar')?.addEventListener('click', e => {
  const b = e.target.closest('[data-zone]');
  if (!b) return;
  state.office?.stopTour?.();
  state.office?.setZone?.(b.dataset.zone);
  setZoneChip(b.dataset.zone);
  toast(`${ZONE_LABEL[b.dataset.zone] || '해당'} 구역으로 줌인합니다`);
});

function renderTourUI(st) {
  const on = !!st?.active;
  const btn = $('#tourBtn'), tx = $('#tourTx'), ico = $('#tourIco'), now = $('#tourNow'), stop = $('#tourStop');
  if (!btn) return;
  btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  btn.classList.toggle('on', on);
  ico.textContent = on ? (st.paused ? '▶' : '❚❚') : '▶';
  tx.textContent = on ? (st.paused ? '재생' : '일시정지') : '오피스 투어';
  if (now) { now.hidden = !on; if (on) now.textContent = `${st.label || ''} · ${st.i + 1}/${st.count}`; }
  if (stop) stop.hidden = !on;
  btn.setAttribute('aria-label', on ? `오피스 투어 ${st.paused ? '재생' : '일시정지'} — 지금 ${st.label}` : '오피스 투어 시작');
}
$('#tourBtn')?.addEventListener('click', () => {
  const off = state.office;
  if (!off) { toast('3D 사무실을 아직 불러오는 중입니다'); return; }
  if (!off.tourActive) { setZoneChip(null); off.startTour?.(); toast('오피스 투어 — 1F 운영실부터 순서대로 둘러봅니다'); }
  else off.tourPause?.();
});
$('#tourStop')?.addEventListener('click', () => { state.office?.stopTour?.(); setZoneChip(null); });

/* ---------------------------------------------------------------- 워크스루 (v4.2 안으로 들어가기) */
function renderWalkUI(st) {
  const on = !!st?.active;
  const bar = $('#walkBar'), zbar = $('#zoneBar'), btn = $('#walkBtn');
  if (bar) bar.hidden = !on;
  if (zbar) zbar.hidden = on;
  const stage = $('#stageWrap');
  if (stage) stage.classList.toggle('walking', on);
  if (btn) { btn.classList.toggle('on', on); btn.setAttribute('aria-pressed', on ? 'true' : 'false'); }
  if (!on) { setZoneChip(st?.zone || null); return; }
  const ico = $('#walkPauseIco'), tx = $('#walkPauseTx'), now = $('#walkNow'), pause = $('#walkPause');
  if (ico) ico.textContent = st.free ? '🧭' : (st.paused ? '▶' : '❚❚');
  if (tx) tx.textContent = st.free ? '자유 둘러보기' : (st.paused ? '재생' : '일시정지');
  if (now) now.textContent = `📍 ${st.label} · ${st.i + 1}/${st.count}`;
  if (pause) pause.setAttribute('aria-label', st.free ? '투어 다시 시작' : (st.paused ? '투어 재생' : '투어 일시정지'));
  const hint = $('#hint');
  if (hint) hint.textContent = '끌어서 둘러보기 · 휠/핀치 앞뒤 · WASD 이동 · 🏠 미니어처 뷰로';
}
$('#walkBtn')?.addEventListener('click', () => {
  const off = state.office;
  if (!off) { toast('3D 사무실을 아직 불러오는 중입니다'); return; }
  if (!off.walkActive) { setZoneChip(null); off.enterWalk?.(); toast('건물 안으로 들어갑니다 — 눈높이 워크스루'); }
  else off.exitWalk?.();
});
$('#walkPause')?.addEventListener('click', () => state.office?.walkPause?.());
$('#walkNext')?.addEventListener('click', () => state.office?.walkNext?.());
$('#walkPrev')?.addEventListener('click', () => state.office?.walkPrev?.());
$('#walkExit')?.addEventListener('click', () => state.office?.exitWalk?.());
new ResizeObserver(() => { resizeVisible(); positionLabels(); }).observe($('#stageWrap'));

/* ---------------------------------------------------------------- load */
let loading = false;
async function loadData(manual) {
  if (loading) return;
  loading = true;
  const btn = $('#refresh');
  if (manual) { btn.classList.add('spin'); btn.disabled = true; }
  try {
    // CDN·브라우저 캐시를 모두 무시하고 항상 최신 파일을 받는다
    const res = await fetch(STATUS_FILE + '?t=' + Date.now(), { cache: 'no-store', headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (!data || !Array.isArray(data.agents)) throw new Error('형식 오류');
    state.data = data;
    reconcileXp(data);
    state.lastFetch = Date.now();
    renderAll();
    v46Notify('status');
    if (manual) {
      const t = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
      const n = (data.agents || []).length;
      toast(`${t} 기준 ${n}명 상태를 새로 반영했습니다`);
      $('#updatedAgo').textContent = '방금 갱신';
    }
  } catch (err) {
    if (!state.data) {
      $('#apList').innerHTML = `<li class="empty">${esc(STATUS_FILE)} 을 읽지 못했습니다.<br><span style="font-size:11px">${esc(err.message)}</span></li>`;
      $('#staleBanner').classList.remove('hidden');
      $('#staleBanner').innerHTML = `<b>데이터를 불러오지 못했습니다</b><span>${esc(err.message)} · 잠시 후 새로고침해 주세요.</span>`;
    } else toast(manual ? '갱신에 실패했습니다 · 이전 상태를 보여줍니다' : '새 데이터를 받지 못해 이전 상태를 보여줍니다');
  } finally {
    loading = false;
    if (manual) setTimeout(() => { btn.classList.remove('spin'); btn.disabled = false; }, 400);
  }
}


/* ============================================================================
   2F 기술실 — 항목 상세 보기 (detail 펼침 패널)
   office-status.json 의 tech 항목에 detail 이 있으면 '자세히 보기'로 연다.
============================================================================ */
function techDetailItems() {
  const t = state.data?.tech || {};
  return [...(t.quality || []), ...(t.dev || [])];
}

function closeTechDetail() {
  const el = $('#tdSheet'), bg = $('#tdBg');
  if (el) el.remove();
  if (bg) bg.remove();
  document.body.classList.remove('td-lock');
  state.tdReturn?.focus?.();
  state.tdReturn = null;
}

function openTechDetail(id) {
  const it = techDetailItems().find(x => x.id === id) || null;
  if (!it || !it.detail) return;
  const d = it.detail;
  const who = byId(it.who);
  closeTechDetail();
  state.tdReturn = document.activeElement;

  const secHTML = (Array.isArray(d.sections) ? d.sections : []).map(sec => {
    const items = (sec.items || []).map(x => `<li>${esc(x)}</li>`).join('');
    const tb_ = sec.table;
    const tbl = (tb_ && Array.isArray(tb_.rows) && tb_.rows.length) ? `
      <div class="td-tblwrap"><table class="td-tbl">
        <thead><tr>${(tb_.cols || []).map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead>
        <tbody>${tb_.rows.map(r => `<tr>${(r || []).map((c, i) => `<td${i === 0 ? ' class="k"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>
      </table></div>` : '';
    return `<section class="td-sec">
      <h4>${esc(sec.h)}</h4>
      ${items ? `<ul>${items}</ul>` : ''}
      ${tbl}
      ${sec.note ? `<p class="td-note">${esc(sec.note)}</p>` : ''}
    </section>`;
  }).join('');

  const shots = (Array.isArray(d.slides) ? d.slides : []).map(s => `
    <figure class="td-shot">
      <a href="${esc(s.src)}" target="_blank" rel="noopener"><img src="${esc(s.src)}" alt="${esc(s.cap || '')}" loading="lazy"></a>
      <figcaption>${esc(s.cap || '')}</figcaption>
    </figure>`).join('');

  const bg = document.createElement('div');
  bg.className = 'td-bg';
  bg.id = 'tdBg';
  bg.addEventListener('click', closeTechDetail);

  const el = document.createElement('section');
  el.className = 'td-sheet';
  el.id = 'tdSheet';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'tdTitle');
  el.innerHTML = `
    <div class="td-head">
      <div class="td-headtxt">
        <p class="td-kick">2F 기술실 · 품질 검토${it.group ? ' · ' + esc(it.group) : ''}</p>
        <h3 id="tdTitle">${esc(it.title)}</h3>
        <p class="td-meta">${who ? esc(who.name) : ''}${it.at ? ` · ${esc(it.at)}` : ''} · ${esc(TECH_ST_LABEL[it.status] || '기록')}</p>
      </div>
      <button class="td-close" id="tdClose" type="button" aria-label="닫기">✕</button>
    </div>
    <div class="td-body">
      ${d.lead ? `<p class="td-lead">${esc(d.lead)}</p>` : ''}
      ${secHTML}
      ${shots ? `<section class="td-sec"><h4>장표 미리보기</h4><div class="td-shots">${shots}</div>
        <p class="td-note">이미지를 누르면 원본 크기로 열립니다.</p></section>` : ''}
    </div>`;
  document.body.appendChild(bg);
  document.body.appendChild(el);
  document.body.classList.add('td-lock');
  $('#tdClose').addEventListener('click', closeTechDetail);
  $('#tdClose').focus();
}

function wireTechDetail() {
  document.addEventListener('click', e => {
    const btn = e.target.closest?.('[data-tdet]');
    if (btn) { e.preventDefault(); openTechDetail(btn.dataset.tdet); }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('#tdSheet')) closeTechDetail();
  });
}

/* ============================================================================
   v4.5 🤝 협업실 (레몬↔뿌요) — collab-feed.json · [협업요청] 이슈
   · collab-feed.json 은 제목·발신/수신·상태·시각·한 줄 요약만 담는 공개 파일이다.
     문서 본문·개인정보·비밀·토큰·IP 는 넣지 않는다.
   · [협업 요청 보내기] 는 localStorage 대기열에 모아 두었다가 [한 번에 보내기]로
     비공개 저장소 tessios/pickle-mac-control 에 제목 [협업요청] 이슈 1건을 만든다.
     (기술 토의·결재확인·지시하기와 같은 세분화 토큰을 재사용한다)
============================================================================ */
const COLLAB_FILE = 'collab-feed.json';
const COLLAB_QKEY = 'agent_office_collab_queue_v1';
const CB_STATUS = {
  done:     { label: '완료',      color: '#3E7D4E', icon: '✓' },
  progress: { label: '진행 중',   color: '#2F62C4', icon: '●' },
  wait:     { label: '답변 대기', color: '#B9761A', icon: '…' },
};
const cb = { data: null, queue: [], sending: false };

function cbLoadQueue() {
  try {
    const v = JSON.parse(localStorage.getItem(COLLAB_QKEY) || '[]');
    cb.queue = Array.isArray(v) ? v.filter(x => x && typeof x.text === 'string') : [];
  } catch (e) { cb.queue = []; }
}
function cbSaveQueue() { try { localStorage.setItem(COLLAB_QKEY, JSON.stringify(cb.queue)); } catch (e) {} }
function cbPartnerName(id) {
  const p = (cb.data?.partners || []).find(x => x && x.id === id);
  if (p && p.name) return p.name;
  const a = byId(id);
  if (a && a.name) return a.name;
  return id === 'lemon' ? '레몬' : id === 'ppuyo' ? '뿌요' : (id || '—');
}
function cbTimeText(iso) {
  const t = new Date(iso);
  if (isNaN(t)) return '';
  const p = n => String(n).padStart(2, '0');
  return `${t.getMonth() + 1}/${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}`;
}
function cbActiveItems() {
  return (cb.data?.items || []).filter(i => i && (i.status === 'progress' || i.status === 'wait'));
}
function cbMsg(text, kind) {
  const el = $('#cbMsg'); if (!el) return;
  el.className = 'cb-msg ' + (kind || 'ok');
  el.innerHTML = text;
  el.classList.remove('hidden');
}
function renderCollabQueue() {
  const n = cb.queue.length;
  const num = $('#cbQueueN'); if (num) num.textContent = `(${n})`;
  const q = $('#cbQueue'); if (!q) return;
  if (!n) { q.classList.add('hidden'); q.innerHTML = ''; return; }
  q.classList.remove('hidden');
  q.innerHTML = `<b>대기 ${n}건</b> — ${cb.queue.map(x => esc(x.text)).join(' / ')} <button type="button" id="cbClear">비우기</button>`;
  $('#cbClear')?.addEventListener('click', () => { cb.queue = []; cbSaveQueue(); renderCollabQueue(); cbMsg('대기열을 비웠습니다.'); });
}
function renderCollab() {
  const box = $('#cbFeed'); if (!box) return;
  const items = [...(cb.data?.items || [])].filter(i => i && i.title)
    .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
  const act = cbActiveItems();
  const cnt = $('#cbCount'); if (cnt) cnt.textContent = items.length;
  const live = $('#cbLive');
  if (live) {
    live.classList.toggle('on', act.length > 0);
    live.textContent = act.length ? `● 협업 중 ${act.length}건` : '○ 대기 중';
  }
  const sub = $('#cbSub');
  if (sub) sub.textContent = items.length
    ? `레몬 ↔ 뿌요 · 최근 ${items.length}건 · 진행·대기 ${act.length}건${cb.data?.updated_at ? ' · ' + cbTimeText(cb.data.updated_at) + ' 갱신' : ''}`
    : '레몬과 뿌요가 주고받는 협업 한 줄 기록';
  box.innerHTML = items.length ? items.map(i => {
    const st = CB_STATUS[i.status] || CB_STATUS.progress;
    return `<li class="cb-item" data-status="${esc(i.status || 'progress')}">
      <div class="cb-top"><span class="cb-st" style="color:${st.color}">${st.icon} ${st.label}</span><span class="cb-dir">${esc(cbPartnerName(i.from))} → ${esc(cbPartnerName(i.to))}</span><span class="cb-time">${esc(cbTimeText(i.at))}</span></div>
      <b class="cb-t">${esc(i.title)}</b>
      ${i.summary ? `<p class="cb-s">${esc(i.summary)}</p>` : ''}
    </li>`;
  }).join('') : `<li class="cb-empty">collab-feed.json 을 읽지 못했거나 아직 협업 기록이 없습니다.</li>`;
  renderCollabQueue();
}
async function loadCollab(manual = false) {
  try {
    const res = await fetch(COLLAB_FILE + '?t=' + Date.now(), { cache: 'no-store', headers: { 'Cache-Control': 'no-cache' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const d = await res.json();
    if (!d || !Array.isArray(d.items)) throw new Error('형식 오류');
    cb.data = d;
    renderCollab();
    applyCollabTo3D();
    v46Notify('collab');
    if (manual) toast(`🤝 협업실 — 최근 ${d.items.length}건을 새로 불러왔습니다`);
  } catch (e) {
    if (!cb.data) renderCollab();
  }
}
function applyCollabTo3D() {
  const act = cbActiveItems();
  state.office?.setCollab?.({ active: act.length > 0, count: act.length, title: act[0]?.title || '' });
}
/* 공개 이슈에 남기면 안 되는 값(토큰·API 키·IP·계좌처럼 보이는 숫자)은 보내기 전에 막는다 */
const CB_RISKY = [
  [/github_pat_[A-Za-z0-9_]{20,}|gh[pous]_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_\-]{20,}|sk-[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9\-]{10,}/, '토큰·API 키'],
  [/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/, 'IP 주소'],
  [/\b\d{2,6}-\d{2,6}-\d{2,6}\b/, '계좌·번호처럼 보이는 숫자'],
];
function cbRisky(text) {
  for (const [re, label] of CB_RISKY) if (re.test(text)) return label;
  return '';
}
function addCollabRequest() {
  const inp = $('#cbInput'); if (!inp) return;
  const text = String(inp.value || '').replace(/\s+/g, ' ').trim();
  if (text.length < 2) { cbMsg('요청 내용을 두 글자 이상 적어 주세요.', 'err'); inp.focus(); return; }
  if (text.length > 160) { cbMsg('한 줄 요청은 160자까지입니다.', 'err'); return; }
  const risky = cbRisky(text);
  if (risky) { cbMsg(`${risky}은(는) 남길 수 없습니다. 빼고 다시 적어 주세요.`, 'err'); inp.focus(); return; }
  cb.queue.push({ qid: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), text, at: new Date().toISOString() });
  cbSaveQueue(); renderCollabQueue();
  inp.value = '';
  cbMsg(`대기열에 담았습니다 — <b>한 번에 보내기</b>를 누르면 ${cb.queue.length}건이 이슈 1건으로 나갑니다.`);
  toast('협업 요청을 대기열에 담았습니다');
  inp.focus();
}
async function sendCollabQueue() {
  if (cb.sending) return;
  if (!cb.queue.length) { cbMsg('대기 중인 협업 요청이 없습니다.', 'err'); return; }
  if (!councilPat()) { cbMsg('GitHub 토큰이 필요합니다 — <b>지시하기</b> 창의 GitHub 토큰을 한 번 넣어 주세요.', 'err'); return; }
  const btn = $('#cbSendAll'); const old = btn ? btn.innerHTML : '';
  cb.sending = true;
  if (btn) { btn.disabled = true; btn.textContent = '보내는 중…'; }
  const at = new Date().toISOString();
  const title = `[협업요청] 뿌요 — ${cb.queue[0].text}`.slice(0, 110);
  const lines = [
    '# [협업요청] 레몬 → 뿌요',
    '',
    '에이전트 사무실 v4.6 **🤝 협업실** 화면의 [협업 요청 보내기] 가 만든 요청입니다.',
    '',
    `- 보낸 시각: ${at}`,
    '- 화면: https://tessios.github.io/agent-office/',
    `- 요청 ${cb.queue.length}건`,
    '',
    ...cb.queue.map((x, i) => `${i + 1}. ${x.text}`),
    '',
    '## 반영 방법',
    '- 레몬이 이 요청을 확인해 뿌요에게 정식 요청으로 전달하거나 바로 처리합니다.',
    '- 회신·완료는 collab-feed.json 한 줄로 남깁니다(제목·발신/수신·상태·시각·한 줄 요약만).',
    '',
    '```json',
    JSON.stringify({ kind: 'collab-request', client: 'agent-office', version: 'v4.6', sent_at: at, to: 'ppuyo', requests: cb.queue.map(x => ({ qid: x.qid, text: x.text, at: x.at })) }, null, 2),
    '```',
    '',
  ].join('\n');
  try {
    const d = await postIssue(title, lines);
    cb.queue = []; cbSaveQueue(); renderCollabQueue();
    cbMsg(`보냈습니다 · GitHub <a href="${esc(d.html_url)}" target="_blank" rel="noopener noreferrer">#${d.number}</a> — 레몬이 뿌요에게 이어 전달합니다.`);
    toast(`협업 요청 보냄 · GitHub #${d.number}`);
  } catch (e) {
    cbMsg(e.message === 'no-token' ? 'GitHub 토큰이 필요합니다.' : `보내지 못했습니다 (${e.message}). 토큰 권한(Issues Read/Write)을 확인해 주세요.`, 'err');
  } finally {
    cb.sending = false;
    if (btn) { btn.disabled = false; btn.innerHTML = old || '한 번에 보내기'; }
  }
}
function wireCollab() {
  if (!$('#collab')) return;
  $('#cbAdd')?.addEventListener('click', addCollabRequest);
  $('#cbSendAll')?.addEventListener('click', sendCollabQueue);
  $('#cbRefresh')?.addEventListener('click', () => loadCollab(true));
  $('#cbForm')?.addEventListener('submit', e => { e.preventDefault(); addCollabRequest(); });
  $('#collabBtn')?.addEventListener('click', () => {
    document.getElementById('collab')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => $('#cbInput')?.focus({ preventScroll: true }), 420);
  });
  cbLoadQueue();
  renderCollabQueue();
}

/* ---------------------------------------------------------------- boot */

loadAcks();
try {
  const v = localStorage.getItem(VIEW_KEY);
  if (v === 'list' || v === 'floor') state.view = v;
  const f = (location.hash || '').replace('#', '') || localStorage.getItem(FLOOR_KEY);
  if (f === '1f' || f === '2f' || f === 'all') state.floor = f;
} catch (e) {}
wireHub();
wireHQ();
wireCmd();
wireApprovalRev();
wireMeetings();
wireWeather();
wireBoard();
wireTech();
wireTechDetail();
wireCollab();
tickClock();
loadData();
loadCollab();
/* v4.6 — HUB가 기본 화면이면 3D는 3D 사무실로 처음 들어갈 때 한 번만 부팅한다(hub.js가 호출) */
if (!window.__officeV46?.defer3D) boot3D();
bootWeather();
setInterval(tickClock, 20000);
setInterval(() => { if (document.visibilityState === 'visible') loadData(false); }, 60000);
setInterval(() => { if (document.visibilityState === 'visible') loadCollab(false); }, 5 * 60 * 1000);
setInterval(() => { if (document.visibilityState === 'visible') bootWeather(true); }, 20 * 60 * 1000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') loadData(false); });
window.__officeApp = state;
window.__officeBoardRefresh = renderBoard;   // v4.8 대기열(완료 대기)이 바뀌면 업무 현황 도넛·목록도 다시 센다
window.__officeReload = loadData;   // 기술 토의 결과 반영 뒤 화면을 새로 고친다
window.__officeCmd = openCmd;       // v4.0 대기열 — 추가 업무지시 창(4유형)
window.__officeToast = toast;
window.__officeRender = renderAll;
window.__officeLogFilter = (div) => {
  alog.div = div || null; alog.engine = null;
  renderAutonomousLog();
  document.getElementById('alog')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  toast(div ? `${DIV_FALLBACK[div] || div} 로그만 보는 중` : '전체 로그');
};
window.__officeFocus = focus;
window.__officeWeather = () => state.weather;
window.__officeMeetings = openMeetings;
window.__officeSetWeather = w => { state.weather = w; paintWeather(w); state.office?.setWeather(w); };
window.__officeCollab = { reload: () => loadCollab(true), state: cb, active: cbActiveItems, add: addCollabRequest, send: sendCollabQueue, queueN: () => cb.queue.length };
/* v4.6 HUB shell 공개 훅 */
window.__officeBoot3D = boot3D;
window.__officeOpenAgent = openSheet;
window.__officeAck = ackApproval;
window.__officeApplyFloor = applyFloor;
window.__officeV46Notify = v46Notify;
