/* ============================================================================
   에이전트 사무실 v3 — 2층 건물 (1F 운영실 · 2F 기술실)
   office-status.json 하나를 읽어 두 층의 3D 사무실과 패널을 함께 갱신한다.
============================================================================ */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const STORE_KEY = 'agent_office_ack_v1';
const VIEW_KEY = 'agent_office_view_v1';
const FLOOR_KEY = 'agent_office_floor_v2';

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
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const byId = id => (state.data?.agents || []).find(a => a.id === id);
const floorOf = a => (a?.floor === '2f' ? '2f' : '1f');
const agentsOf = f => (state.data?.agents || []).filter(a => floorOf(a) === f);
const agentSvg = (id, st) => (typeof animalSVG === 'function' ? animalSVG(id, st) : '');
const floorTag = a => FLOORS[floorOf(a)]?.short || '1F';

/* ---------------------------------------------------------------- counts */
function renderCounts() {
  const agents = state.data?.agents || [];
  const counts = {};
  agents.forEach(a => counts[a.state] = (counts[a.state] || 0) + 1);
  const parts = ['working', 'awaiting', 'handoff', 'idle', 'offline'].filter(k => counts[k])
    .map(k => `<span class="count" data-s="${k}"><i></i>${STATE[k].label} <b>${counts[k]}</b></span>`);
  const f1 = agentsOf('1f').length, f2 = agentsOf('2f').length;
  const splits = `<span class="count fcount" data-f="1f"><em>1F</em><b>${f1}</b></span><span class="count fcount tech" data-f="2f"><em>2F</em><b>${f2}</b></span>`;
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
    el.innerHTML = `<i></i><span class="fmini">${floorTag(a)}</span><span class="nm">${esc(short)}</span><span class="ctx">${a.ctx_pct ?? 0}%</span><span class="bub">${STATE[a.state]?.icon || ''}</span>`;
    el.addEventListener('click', (e) => { e.stopPropagation(); openSheet(a.id); state.office?.select(a.id); });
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
    const txt = `${a.ctx_pct ?? 0}%`;
    if (c.textContent !== txt) c.textContent = txt;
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
  for (const a of (state.data?.agents || [])) {
    const el = state.labels.get(a.id);
    if (!el) continue;
    const narrow = (window.innerWidth || 1200) <= 720;
    if (state.floor === 'all' && narrow) { el.style.display = 'none'; continue; }
    // 좁은 화면: 사람이 적은 층은 전부, 많은 층은 움직이는 사람·결재 대기만 이름표를 띄운다
    if (narrow && agentsOf(floorOf(a)).length > 6 && (a.state === 'idle' || a.state === 'offline') && state.sheetId !== a.id) { el.style.display = 'none'; continue; }
    if (state.floor !== 'all' && floorOf(a) !== state.floor) { el.style.display = 'none'; continue; }
    const p = off.project(a.id);
    if (!p || !p.visible) { el.style.display = 'none'; continue; }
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
    return `<li class="ap" data-p="${a.priority ?? 3}">
      <div class="ap-top"><span class="prio">P${a.priority ?? 3}</span><span class="ap-floor ${fl === '2F' ? 'tech' : ''}">${fl}</span><span class="ap-kind">${esc(a.kind || '확인')}</span></div>
      <p class="ap-title">${esc(a.title)}</p>
      <div class="ap-meta"><span class="dot"></span>${esc(from?.name || '—')}<span>·</span><span>${fmtAgo(a.requested_at)} 접수</span></div>
      ${a.note ? `<p class="ap-note">${esc(a.note)}</p>` : ''}
      <div class="ap-wait">
        <span class="wait ${longWait ? 'long' : ''}">${fmtWait(a.requested_at)}</span>
        <span class="ap-actions">
          <button class="mini" data-copy="${esc(a.id)}" title="안건 ID 복사">${esc(a.id)}</button>
          <button class="mini primary" data-ack="${esc(a.id)}">확인</button>
        </span>
      </div>
    </li>`;
  }).join('') : `<li class="empty">대기 중인 결재가 없습니다.<br>레몬이 새 안건을 올리면 여기에 표시됩니다.</li>`;

  $$('#apList [data-ack]').forEach(b => b.addEventListener('click', () => {
    const ap = (state.data?.approvals || []).find(x => x.id === b.dataset.ack);
    state.acks[b.dataset.ack] = new Date().toISOString();
    saveAcks();
    const r = ap?.from ? awardXp(ap.from, XP_PER_ACK, 'ap:' + b.dataset.ack) : null;
    renderApprovals();
    if (r && r.after.lv > r.before.lv) toast(`${r.name} Lv.${r.after.lv} 달성 · 결재 처리 +${XP_PER_ACK} XP`);
    else if (r) toast(`${r.name} +${XP_PER_ACK} XP · Lv.${r.after.lv}`);
    else toast('확인 표시를 저장했습니다 · ID를 복사해 레몬에게 전달하세요');
  }));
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
  $('#ackList').innerHTML = acked.map(x => `<li><span>✓</span><s>${esc(x.item.title)}</s><button data-unack="${esc(x.id)}">되돌리기</button></li>`).join('');
  $$('#ackList [data-unack]').forEach(b => b.addEventListener('click', () => {
    delete state.acks[b.dataset.unack]; saveAcks(); renderApprovals(); toast('확인을 되돌렸습니다');
  }));
}

/* ---------------------------------------------------------------- pipelines */
const arrow = `<div class="pl-arrow" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M5 12h14M14 7l5 5-5 5"/></svg></div>`;

function railHTML(p) {
  const stages = p?.stages || [];
  const items = p?.items || [];
  if (!stages.length) return `<div class="empty">라인 정보가 없습니다.</div>`;
  return stages.map((s, i) => {
    const mine = items.filter(it => it.stage === s.id);
    const agent = byId(s.agent);
    return `<div class="stage">
      <div class="stage-name">${esc(s.name)} <em>${esc(agent?.name || '')}</em><b>${mine.length}</b></div>
      <ul>${mine.length ? mine.map(it => `<li class="${it.status}"><i></i><span class="pl-t">${esc(it.title)}</span>${it.rollback_ready ? `<em class="rb" title="직전 버전으로 되돌릴 준비됨">↩ ${esc(it.prev_version || '')}</em>` : ''}</li>`).join('') : `<li><span class="none">비어 있음</span></li>`}</ul>
    </div>` + (i < stages.length - 1 ? arrow : '');
  }).join('');
}
function renderPipeline() {
  const p = state.data?.pipeline;
  $('#plRail').innerHTML = railHTML(p);
  const stages = p?.stages || [], items = p?.items || [];
  $('#plSummary').textContent = stages.length ? stages.map(s => `${s.name} ${items.filter(it => it.stage === s.id).length}`).join(' → ') : '';

  const d = state.data?.deploy;
  $('#dpRail').innerHTML = railHTML(d);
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
      <ul>${items.map(i => `<li class="wl-i ${esc(i.status || '')}" title="${esc(i.title || '')} · ${esc(LBL[i.status] || i.status || '')}">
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
      <h4><i></i>${esc(a.name)}<span class="fchip ${floorOf(a) === '2f' ? 'tech' : ''}">${floorTag(a)}</span>${lvChip(a)}<span class="pill" style="font-weight:600">${esc(a.room || '')}</span></h4>
      <p>${esc(a.task || '')}</p>
      <span class="smeta"><span>${STATE[a.state]?.label || a.state}</span><span>·</span><span>경험치 ${progressOf(a).xp}/${progressOf(a).next}</span><span>·</span><span>${a.ctx_pct ?? 0}%</span><span>·</span><span>압축 ${a.compactions ?? 0}</span><span>·</span><span>${esc(a.model || '')}</span>${a.brain ? `<span>·</span><span>기억 ${a.brain.active_count ?? 0}</span>` : ''}</span>
    </span>
    <span class="sright"><b>${a.ctx_pct ?? 0}%</b><span class="sact" data-a="${act.cls}" title="${esc(act.title)}">${esc(act.text)}</span></span>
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
  const agents = state.data?.agents || [];
  const approvals = (state.data?.approvals || []).filter(a => !state.acks[a.id]);
  const meta = state.data?.meta?.hub || {};
  const working = agents.filter(a => a.state === 'working').length;
  const f2 = agentsOf('2f').length;
  // 결재 대기함은 업무 대시보드의 '액션 필요' 목록을 1:1로 미러링하므로,
  // 두 값을 더하면 같은 안건이 두 번 세어진다. 중복을 피하려고 큰 쪽 하나만 쓴다.
  $('#hubTaskCount').textContent = `${Math.max(approvals.length, meta.tasks_open || 0)}건`;
  $('#hubNoteCount').textContent = meta.notes_indexed ? `${meta.notes_indexed}건` : '—';
  $('#hubAiCount').textContent = `${approvals.length}건`;
  $('#hubAiDesc').textContent = `레몬과 ${agents.length}명(2F ${f2}명) 중 ${working}명 작업 중 · 결재 대기 ${approvals.length}건.`;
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
  if (focus.running) btn.innerHTML = 'Pause <span aria-hidden="true">❚❚</span>';
  else if (focus.left === 0) btn.innerHTML = 'Again <span aria-hidden="true">↻</span>';
  else if (focus.left < FOCUS_TOTAL) btn.innerHTML = 'Resume <span aria-hidden="true">▸</span>';
  else btn.innerHTML = 'Start Focus <span aria-hidden="true">▸</span>';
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
  $('#aiBtn').addEventListener('click', goApprovals);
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
   renderMeetings]
    .forEach(fn => { try { fn(); } catch (e) { console.error('[render]', fn.name, e); } });
  applyFloor(state.floor, false);
  applyView(state.view);
  if (state.office) state.office.setData(state.data?.agents || []);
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
  state.floor = f;
  $$('.fseg button[data-floor]').forEach(b => {
    const on = b.dataset.floor === f;
    b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  state.office?.setFloor(f);
  if (state.data) { renderCounts(); renderFloorSummary(); updateFloorBadges(); renderStaffList(); if (state.view === 'floor') requestAnimationFrame(positionLabels); }
  if (save) {
    try { localStorage.setItem(FLOOR_KEY, f); } catch (e) {}
    try { history.replaceState(null, '', f === 'all' ? '#all' : '#' + f); } catch (e) {}
  }
}
$$('.fseg button[data-floor]').forEach(b => b.addEventListener('click', () => {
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
      <div class="cell"><div class="k">맥락 사용</div><div class="v">${a.ctx_pct ?? 0}%</div>
        <div class="bar" style="margin-top:6px;height:4px;background:#EEE9DF;border-radius:2px;overflow:hidden"><i style="display:block;height:100%;width:${Math.min(100, a.ctx_pct || 0)}%;background:#B9B3A5"></i></div></div>
      <div class="cell"><div class="k">압축</div><div class="v">${a.compactions ?? 0}회</div></div>
      <div class="cell"><div class="k">모델</div><div class="v">${esc(a.model || '—')}</div></div>
      <div class="cell"><div class="k">계정</div><div class="v">${esc(a.account_alias || '—')}</div></div>
    </div>
    ${xpBlockHTML(a)}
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
  $$('#sheetBody [data-ack]').forEach(b => b.addEventListener('click', () => {
    const ap = (state.data?.approvals || []).find(x => x.id === b.dataset.ack);
    state.acks[b.dataset.ack] = new Date().toISOString(); saveAcks();
    const r = ap?.from ? awardXp(ap.from, XP_PER_ACK, 'ap:' + b.dataset.ack) : null;
    renderApprovals(); openSheet(id);
    if (r && r.after.lv > r.before.lv) toast(`${r.name} Lv.${r.after.lv} 달성 · 결재 처리 +${XP_PER_ACK} XP`);
    else toast('확인 표시를 저장했습니다');
  }));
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
    const mod = await Promise.race([
      import('./office3d.js'),
      new Promise((_, rej) => setTimeout(() => rej(new Error('3D 로딩 시간 초과')), 20000)),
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
      onSelect: (aid) => openSheet(aid),
      onMeeting: () => openMeetings(),
      onApproveDesk: () => {
        document.querySelector('.col-left')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        $('#apList')?.animate([{ background: '#FBF2E2' }, { background: 'transparent' }], { duration: 900 });
        toast('결재 대기함 — 왼쪽 패널에서 확인할 수 있습니다');
      },
    });
    state.office = office;
    if (state.weather) office.setWeather(state.weather);
    office.setFrameHandler(() => positionLabels());
    office.setData(state.data?.agents || []);
    office.setFloor(state.floor, true);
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
$('#zoomIn').addEventListener('click', () => state.office?.zoomBy(1.18));
$('#zoomOut').addEventListener('click', () => state.office?.zoomBy(0.85));
$('#resetView').addEventListener('click', () => state.office?.resetView());
$('#officeCanvas')?.addEventListener('dblclick', () => state.office?.resetView());
new ResizeObserver(() => { resizeVisible(); positionLabels(); }).observe($('#stageWrap'));

/* ---------------------------------------------------------------- load */
let loading = false;
async function loadData(manual) {
  if (loading) return;
  loading = true;
  const btn = $('#refresh');
  if (manual) { btn.classList.add('spin'); btn.disabled = true; }
  try {
    // CDN·브라우저 캐시를 모두 무시하고 항상 최산 파일을 받는다
    const res = await fetch('office-status.json?t=' + Date.now(), { cache: 'no-store', headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (!data || !Array.isArray(data.agents)) throw new Error('형식 오류');
    state.data = data;
    reconcileXp(data);
    state.lastFetch = Date.now();
    renderAll();
    if (manual) {
      const t = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
      const n = (data.agents || []).length;
      toast(`${t} 기준 ${n}명 상태를 새로 반영했습니다`);
      $('#updatedAgo').textContent = '방금 갱신';
    }
  } catch (err) {
    if (!state.data) {
      $('#apList').innerHTML = `<li class="empty">office-status.json 을 읽지 못했습니다.<br><span style="font-size:11px">${esc(err.message)}</span></li>`;
      $('#staleBanner').classList.remove('hidden');
      $('#staleBanner').innerHTML = `<b>데이터를 불러오지 못했습니다</b><span>${esc(err.message)} · 잠시 후 새로고침해 주세요.</span>`;
    } else toast(manual ? '갱신에 실패했습니다 · 이전 상태를 보여줍니다' : '새 데이터를 받지 못해 이전 상태를 보여줍니다');
  } finally {
    loading = false;
    if (manual) setTimeout(() => { btn.classList.remove('spin'); btn.disabled = false; }, 400);
  }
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
wireMeetings();
wireWeather();
tickClock();
loadData();
boot3D();
bootWeather();
setInterval(tickClock, 20000);
setInterval(() => { if (document.visibilityState === 'visible') loadData(false); }, 60000);
setInterval(() => { if (document.visibilityState === 'visible') bootWeather(true); }, 20 * 60 * 1000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') loadData(false); });
window.__officeApp = state;
window.__officeReload = loadData;   // 기술 토의 결과 반영 뒤 화면을 새로 고친다
window.__officeFocus = focus;
window.__officeWeather = () => state.weather;
window.__officeMeetings = openMeetings;
window.__officeSetWeather = w => { state.weather = w; paintWeather(w); state.office?.setWeather(w); };
