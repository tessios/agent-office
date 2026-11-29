/* ============================================================================
   에이전트 사무실 — 데이터 · 패널 · 상세 시트
   office-status.json 하나를 읽어 3D 사무실과 패널을 함께 갱신한다.
============================================================================ */


const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const STORE_KEY = 'agent_office_ack_v1';
const VIEW_KEY = 'agent_office_view_v1';

const STATE = {
  working:  { label: '작업 중',   color: 'var(--work)',    icon: '💻' },
  awaiting: { label: '결재 대기', color: 'var(--await)',   icon: '⁉' },
  idle:     { label: '휴식',      color: 'var(--rest)',    icon: '☕' },
  handoff:  { label: '교대 필요', color: 'var(--handoff)', icon: '🚩' },
  offline:  { label: '오프라인',  color: 'var(--off)',     icon: '💤' },
};
const ORDER = { awaiting: 0, handoff: 1, working: 2, idle: 3, offline: 4 };

const state = { data: null, acks: {}, view: 'floor', sheetId: null, office: null, labels: new Map() };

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
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const byId = id => (state.data?.agents || []).find(a => a.id === id);
const agentSvg = (id, st) => (typeof animalSVG === 'function' ? animalSVG(id, st) : '');

/* ---------------------------------------------------------------- counts */
function renderCounts() {
  const agents = state.data?.agents || [];
  const counts = {};
  agents.forEach(a => counts[a.state] = (counts[a.state] || 0) + 1);
  const parts = ['working', 'awaiting', 'handoff', 'idle', 'offline'].filter(k => counts[k])
    .map(k => `<span class="count" data-s="${k}"><i></i>${STATE[k].label} <b>${counts[k]}</b></span>`);
  $('#counts').innerHTML = parts.join('') || `<span class="count">직원 없음</span>`;
  const active = agents.filter(a => a.state !== 'offline').length;
  $('#badgeCount').textContent = `${active}명 근무`;
  $('#floorSub').textContent = `${state.data?.meta?.floor || 'TESSIOS 1F'} · 업무 존 · 라운지 · 결재 데스크`;
}

/* ---------------------------------------------------------------- labels */
function buildLabels() {
  const root = $('#labels');
  root.innerHTML = '';
  state.labels.clear();
  for (const a of state.data?.agents || []) {
    const el = document.createElement('button');
    el.className = 'olabel';
    el.dataset.id = a.id;
    el.dataset.state = a.state;
    el.type = 'button';
    const short = String(a.name || '').replace(/\s*담당$/, '');
    el.innerHTML = `<i></i><span class="nm">${esc(short)}</span><span class="ctx">${a.ctx_pct ?? 0}%</span><span class="bub">${STATE[a.state]?.icon || ''}</span>`;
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
  }
}
function positionLabels() {
  if (!state.office || state.view !== 'floor') return;
  const placed = [];
  const items = [];
  for (const [id, el] of state.labels) {
    const p = state.office.project(id);
    if (!p || !p.visible) { el.style.display = 'none'; continue; }
    el.style.display = '';
    const W = el.offsetWidth || 70, H = el.offsetHeight || 20;
    const x = Math.min(Math.max(p.x, W / 2 + 6), (el.parentElement.clientWidth || 400) - W / 2 - 6);
    items.push({ el, id, x, y: p.y - 8, w: W, h: H });
  }
  // 겹치는 이름표는 최대 두 번만 살짝 위로 (그 이상 밀면 화면 밖으로 나간다)
  items.sort((a, b) => a.y - b.y);
  for (const it of items) {
    let y = it.y;
    for (let guard = 0; guard < 3; guard++) {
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
    return `<li class="ap" data-p="${a.priority ?? 3}">
      <div class="ap-top"><span class="prio">P${a.priority ?? 3}</span><span class="ap-kind">${esc(a.kind || '확인')}</span></div>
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
    state.acks[b.dataset.ack] = new Date().toISOString();
    saveAcks(); renderApprovals(); toast('확인 표시를 저장했습니다 · ID를 복사해 레몬에게 전달하세요');
  }));
  $$('#apList [data-copy]').forEach(b => b.addEventListener('click', () => copy(b.dataset.copy)));

  const acked = Object.keys(state.acks).filter(id => (state.data?.approvals || []).some(a => a.id === id));
  $('#ackHead').classList.toggle('hidden', acked.length === 0);
  $('#ackCount').textContent = acked.length;
  renderAcks();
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

/* ---------------------------------------------------------------- pipeline */
function renderPipeline() {
  const p = state.data?.pipeline;
  const stages = p?.stages || [];
  const items = p?.items || [];
  if (!stages.length) { $('#plRail').innerHTML = `<div class="empty">결재 라인 정보가 없습니다.</div>`; return; }
  const arrow = `<div class="pl-arrow" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M5 12h14M14 7l5 5-5 5"/></svg></div>`;
  $('#plRail').innerHTML = stages.map((s, i) => {
    const mine = items.filter(it => it.stage === s.id);
    const agent = byId(s.agent);
    return `<div class="stage">
      <div class="stage-name">${esc(s.name)} <em>${esc(agent?.name || '')}</em><b>${mine.length}</b></div>
      <ul>${mine.length ? mine.map(it => `<li class="${it.status}"><i></i>${esc(it.title)}</li>`).join('') : `<li><span class="none">비어 있음</span></li>`}</ul>
    </div>` + (i < stages.length - 1 ? arrow : '');
  }).join('');
  $('#plSummary').textContent = stages.map(s => `${s.name} ${items.filter(it => it.stage === s.id).length}`).join(' → ');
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
    return `<li class="${a.state === 'handoff' ? '' : 'warn'}"><div><div class="h-name">${esc(a.name)}</div><div class="h-desc">${desc}</div></div></li>`;
  });
  $('#hoCount').textContent = rows.length;
  $('#hoList').innerHTML = rows.length ? rows.join('') : `<li style="border-left-color:var(--rest)"><div class="h-name">모두 안정</div><div class="h-desc">교대가 필요한 세션이 없습니다.</div></li>`;
}
function renderRules() {
  const rules = state.data?.rules || [];
  $('#ruCount').textContent = rules.length;
  $('#ruList').innerHTML = rules.map(r => `<li class="rule"><span class="hits">${r.hits ?? 0}</span><b>${esc(r.title)}</b><p>${esc(r.body)}</p></li>`).join('')
    || `<li class="empty">규칙이 없습니다.</li>`;
}

/* ---------------------------------------------------------------- staff list */
function renderStaffList() {
  const agents = [...(state.data?.agents || [])].sort((a, b) => (ORDER[a.state] ?? 9) - (ORDER[b.state] ?? 9));
  $('#staffList').innerHTML = agents.map(a => `
    <button class="srow" role="listitem" data-state="${a.state}" data-id="${a.id}">
      <span class="ava" aria-hidden="true"><svg viewBox="4 6 92 96">${agentSvg(a.id, a.state)}</svg></span>
      <span style="min-width:0">
        <h4><i></i>${esc(a.name)}<span class="pill" style="font-weight:600">${esc(a.room || '')}</span></h4>
        <p>${esc(a.task || '')}</p>
        <span class="smeta"><span>${STATE[a.state]?.label || a.state}</span><span>·</span><span>${a.ctx_pct ?? 0}%</span><span>·</span><span>압축 ${a.compactions ?? 0}</span><span>·</span><span>${esc(a.model || '')}</span></span>
      </span>
      <span class="sright"><b>${a.ctx_pct ?? 0}%</b>${fmtAgo(a.last_active)}</span>
    </button>`).join('') || `<div class="empty">직원 정보가 없습니다.</div>`;
  $$('#staffList .srow').forEach(el => el.addEventListener('click', () => {
    openSheet(el.dataset.id);
    if (state.view === 'list') return;
    state.office?.select(el.dataset.id);
  }));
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

/* ---------------------------------------------------------------- render all */
function renderAll() {
  renderCounts(); buildLabels(); renderApprovals(); renderPipeline(); renderHandoff(); renderRules(); renderStaffList(); renderMeta();
  applyView(state.view);
  if (state.office) state.office.setData(state.data.agents || []);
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
  if (!isList) requestAnimationFrame(() => { state.office?.resize(); positionLabels(); });
}
$$('.seg button[data-view]').forEach(b => b.addEventListener('click', () => {
  applyView(b.dataset.view);
  try { localStorage.setItem(VIEW_KEY, b.dataset.view); } catch (e) {}
}));

/* ---------------------------------------------------------------- sheet */
function openSheet(id) {
  const a = byId(id); if (!a) return;
  state.sheetId = id;
  updateLabels();
  $('#sheetAva').innerHTML = `<svg viewBox="4 6 92 96">${agentSvg(a.id, a.state)}</svg>`;
  $('#sheetName').textContent = a.name;
  $('#sheetRoom').textContent = a.room || '';
  $('#sheetRole').textContent = a.role || '';
  const st = STATE[a.state] || { label: a.state, color: 'var(--off)' };
  const aps = (state.data?.approvals || []).filter(x => x.from === a.id && !state.acks[x.id]);
  $('#sheetBody').innerHTML = `
    <div class="sheet-state"><span class="stdot" style="background:${st.color}"></span>${st.label}
      <span style="margin-left:auto;font-weight:500;color:var(--ink-3);font-size:11px">${fmtAgo(a.last_active)} 활동</span></div>
    <div class="sheet-grid">
      <div class="cell wide"><div class="k">지금 하는 일</div><div class="v" style="font-weight:600">${esc(a.task || '—')}</div></div>
      <div class="cell"><div class="k">맥락 사용</div><div class="v">${a.ctx_pct ?? 0}%</div>
        <div class="bar" style="margin-top:6px;height:4px;background:#EEE9DF;border-radius:2px;overflow:hidden"><i style="display:block;height:100%;width:${Math.min(100, a.ctx_pct || 0)}%;background:#B9B3A5"></i></div></div>
      <div class="cell"><div class="k">압축</div><div class="v">${a.compactions ?? 0}회</div></div>
      <div class="cell"><div class="k">모델</div><div class="v">${esc(a.model || '—')}</div></div>
      <div class="cell"><div class="k">계정</div><div class="v">${esc(a.account_alias || '—')}</div></div>
    </div>
    ${(a.log && a.log.length) ? `<h5>최근 기록</h5><ul class="logs">${a.log.map(l => `<li><i></i><span>${esc(l)}</span></li>`).join('')}</ul>` : ''}
    ${aps.length ? `<h5>이 직원의 결재 대기 ${aps.length}건</h5><div class="sheet-aps">${aps.map(x => `<button data-ack="${esc(x.id)}"><span style="margin:0;color:var(--ink);font-size:11.5px">${esc(x.title)}</span><span>확인</span></button>`).join('')}</div>` : ''}
  `;
  $$('#sheetBody [data-ack]').forEach(b => b.addEventListener('click', () => {
    state.acks[b.dataset.ack] = new Date().toISOString(); saveAcks(); renderApprovals(); openSheet(id); toast('확인 표시를 저장했습니다');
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
      wrap: $('#stageWrap'),
      onSelect: (id) => openSheet(id),
      onApproveDesk: () => {
        document.querySelector('.col-left')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        $('#apList')?.animate([{ background: '#FBF2E2' }, { background: 'transparent' }], { duration: 900 });
        toast('결재 대기함 — 왼쪽 패널에서 확인할 수 있습니다');
      },
    });
    state.office = office;
    office.setFrameHandler(positionLabels);
    if (state.data) renderAll(); else office.setData([]);
    requestAnimationFrame(() => {
      office.resize();
      $('#stageLoad').classList.add('done');
      setTimeout(() => $('#stageLoad').remove(), 600);
      positionLabels();
    });
    setTimeout(() => $('#hint').classList.add('fade'), 7000);
  } catch (err) {
    console.error('[office3d]', err);
    showFallback('브라우저가 WebGL을 지원하지 않거나 3D 화면을 만들지 못했습니다. 아래 리스트로 상태를 확인하세요.');
  }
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
$('#officeCanvas').addEventListener('dblclick', () => state.office?.resetView());
new ResizeObserver(() => positionLabels()).observe($('#stageWrap'));

/* ---------------------------------------------------------------- load */
async function loadData(manual) {
  if (manual) $('#refresh').classList.add('spin');
  try {
    const res = await fetch('office-status.json?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (!data || !Array.isArray(data.agents)) throw new Error('형식 오류');
    state.data = data;
    renderAll();
  } catch (err) {
    if (!state.data) {
      $('#apList').innerHTML = `<li class="empty">office-status.json 을 읽지 못했습니다.<br><span style="font-size:11px">${esc(err.message)}</span></li>`;
      $('#staleBanner').classList.remove('hidden');
      $('#staleBanner').innerHTML = `<b>데이터를 불러오지 못했습니다</b><span>${esc(err.message)} · 잠시 후 새로고침해 주세요.</span>`;
    } else toast('새 데이터를 받지 못해 이전 상태를 보여줍니다');
  } finally {
    setTimeout(() => $('#refresh').classList.remove('spin'), 700);
  }
}

/* ---------------------------------------------------------------- boot */
loadAcks();
try {
  const v = localStorage.getItem(VIEW_KEY);
  if (v === 'list' || v === 'floor') state.view = v;
} catch (e) {}
tickClock();
loadData();
boot3D();
setInterval(tickClock, 20000);
setInterval(() => { if (document.visibilityState === 'visible') loadData(false); }, 60000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') loadData(false); });
window.__officeApp = state;
