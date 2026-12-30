/* ============================================================================
   에이전트 사무실 v4.0 — 일괄 지시·완료 대기열 (workbench)

   결재 대기함·업무 현황·2F 기술실·4대 본부·결재 라인·오늘의 업무의 항목을
   누르면 조치 패널이 열린다:  완료 처리 / 지시하기 / 추가 업무지시.

   모든 조치는 localStorage 대기열에만 쌓는다(호출 0회). 화면에는
   '완료 대기'·'지시 N' 배지와 취소선으로 즉시 반영된 것처럼 보여 주고,
   [한 번에 반영]을 누를 때 비공개 저장소 tessios/pickle-mac-control 에
   이슈 1건으로 묶어 보낸다. 이슈 본문은 사람이 읽는 목록 + JSON 블록이다.
   ============================================================================ */
const $wb = (s, r = document) => r.querySelector(s);
const $$wb = (s, r = document) => [...r.querySelectorAll(s)];
const escWb = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const QKEY = 'agent_office_queue_v1';
const PAT_KEY = 'agent_office_council_pat_v1';       // 지시창·결재확인과 같은 토큰
const GH_REPO = 'tessios/pickle-mac-control';
const VERSION = 'v4.6';
const MAX_TEXT = 1000;
const MAX_ITEMS = 60;
const SENT_KEEP_MS = 4 * 86400000;

const KIND_LABEL = { done: '완료', note: '지시', task: '추가', snooze: '미루기' };
const TYPE_LABEL = { approval: '결재', board: '게시판', tech: '기술실', division: '본부', pipeline: '결재선', worklog: '업무', collab: '협업' };

/* v4.6 미루기 — kind:'snooze' 를 기존 대기열에 쌓는다(토큰 0). until 은 누른 순간 KST로 확정한다.
   주말 = 다가오는 토요일(토·일이면 다음 주 토요일), 다음 주 = 다음 월요일, 모두 09:00 KST. */
const SNOOZE_TZ = 'Asia/Seoul';
const SNOOZE_KST_MS = 9 * 3600 * 1000;
const SNOOZE_PRESETS = { tomorrow: '내일', weekend: '주말', nextweek: '다음 주' };
const SNOOZE_TYPES = new Set(['approval', 'board', 'tech', 'pipeline', 'collab']);
function snoozeTarget(preset, nowMs = Date.now()) {
  if (!SNOOZE_PRESETS[preset]) return null;
  const t = new Date(nowMs + SNOOZE_KST_MS);
  const dow = t.getUTCDay();
  let add;
  if (preset === 'tomorrow') add = 1;
  else if (preset === 'weekend') { add = (6 - dow + 7) % 7; if (add === 0) add = 7; }
  else { add = (8 - dow) % 7 || 7; if (add === 1) add = 8; }   // 일요일이면 '내일'과 겹치지 않게 그다음 주 월요일
  const ms = Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() + add, 9, 0, 0) - SNOOZE_KST_MS;
  const w = new Date(ms + SNOOZE_KST_MS);
  const p = n => String(n).padStart(2, '0');
  const y = w.getUTCFullYear(), mo = w.getUTCMonth() + 1, da = w.getUTCDate();
  const ymd = `${y}-${p(mo)}-${p(da)}`;
  return { preset, label: SNOOZE_PRESETS[preset], until: `${ymd}T09:00:00+09:00`, date: `${mo}/${da}`, text: `${mo}/${da} 09:00` };
}
function notifyV46(kind) {
  try { window.__officeV46?.onQueue?.(kind); } catch (e) {}
  try { window.__officeBoardRefresh?.(); } catch (e) {}   // v4.8 레거시 업무 현황 도넛·목록도 대기열 완료를 반영
}

/* ---------------------------------------------------------------- 저장 */
function emptyQ() { return { items: [], sent: [], lastSent: null }; }
function loadQ() {
  try {
    const v = JSON.parse(localStorage.getItem(QKEY) || 'null');
    if (!v || !Array.isArray(v.items)) return emptyQ();
    if (!Array.isArray(v.sent)) v.sent = [];
    return v;
  } catch (e) { return emptyQ(); }
}
const Q = loadQ();
function saveQ() { try { localStorage.setItem(QKEY, JSON.stringify(Q)); } catch (e) {} }
const uid = () => 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
function pat() { try { return localStorage.getItem(PAT_KEY) || ''; } catch (e) { return ''; } }

/* ---------------------------------------------------------------- 데이터 접근 */
function data() { return window.__officeApp?.data || {}; }
function agentName(id) {
  if (!id) return '';
  const a = (data().agents || []).find(x => x.id === id);
  return a?.name || id;
}
function divName(id) {
  const d = (data().divisions || []).find(x => x.id === id);
  return d?.name || ({ tech: '기술', contest: '공모 응모', media: '비디오·만화', revenue: '수입 파이프라인' })[id] || id;
}
function clockOf(v) {
  const t = new Date(v);
  if (isNaN(t)) return '';
  const p = n => String(n).padStart(2, '0');
  return `${String(t.getMonth() + 1)}/${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}`;
}
function ago(iso) {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '';
  const m = Math.floor(Math.max(0, Date.now() - t) / 60000);
  if (m < 1) return '방금';
  if (m < 60) return `${m}분 전`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}시간 전`;
  return `${Math.floor(h / 24)}일 전`;
}

/* ---------------------------------------------------------------- 대기열 조작 */
function enqueue(rec) {
  if (Q.items.length >= MAX_ITEMS) {
    notify(`대기열이 ${MAX_ITEMS}건입니다. 한 번에 반영으로 먼저 보내 주세요.`);
    return null;
  }
  const it = { qid: uid(), at: new Date().toISOString(), ...rec };
  /* 같은 대상의 완료·미루기는 함께 두지 않는다 — 미루기는 최신 1건으로 교체한다 */
  const tt = it.target?.type, tid = it.target?.id;
  if (tt && tid && (it.kind === 'snooze' || it.kind === 'done')) {
    Q.items = Q.items.filter(x => !(x.target?.type === tt && x.target?.id === tid
      && (x.kind === 'snooze' || (it.kind === 'snooze' && x.kind === 'done'))));
  }
  Q.items.push(it);
  saveQ(); renderBar(); renderPanel(); decorateSoon(); notifyV46('queue');
  return it;
}
/* 미루기 — worklog(순번 id)와 본부는 대상에서 제외한다(순번 id는 갱신되면 다른 항목을 가리킨다) */
function snooze(target, preset) {
  if (!target || !SNOOZE_TYPES.has(target.type) || !target.id) { notify('이 항목은 미루기 대기열에 담을 수 없습니다'); return null; }
  const plan = snoozeTarget(preset);
  if (!plan) return null;
  return enqueue({
    kind: 'snooze', target: pickTarget(target), preset: plan.preset, label: plan.label,
    until: plan.until, until_text: plan.text, tz: SNOOZE_TZ,
  });
}
function enqueueTask({ title, summary, payload, division }) {
  return enqueue({
    kind: 'task',
    title: String(title || '추가 업무지시').slice(0, 120),
    text: String(summary || '').slice(0, MAX_TEXT),
    payload: payload || null,
    target: { type: 'free', id: '', title: String(title || ''), division: division || '' },
  });
}
function removeItem(qid) {
  const i = Q.items.findIndex(x => x.qid === qid);
  if (i < 0) return;
  Q.items.splice(i, 1);
  saveQ(); renderBar(); renderPanel(); decorateSoon(); refreshSheetQueue(); notifyV46('queue');
}
function clearAll() {
  if (!Q.items.length) return;
  Q.items = [];
  saveQ(); renderBar(); renderPanel(); decorateSoon(); refreshSheetQueue(); notifyV46('queue');
}
function pendingFor(type, id) {
  let done = false, notes = 0, tasks = 0, snooze = null;
  for (const x of Q.items) {
    if (x.kind === 'task') { if (type === 'free') tasks++; continue; }
    if (x.target?.type !== type || x.target?.id !== id) continue;
    if (x.kind === 'done') done = true;
    if (x.kind === 'note') notes++;
    if (x.kind === 'snooze') snooze = x;
  }
  return { done, notes, tasks, snooze, any: done || notes > 0 || tasks > 0 || !!snooze };
}
function sentFor(type, id) {
  return Q.sent.find(x => x.kind === 'done' && x.target?.type === type && x.target?.id === id
    && (Date.now() - new Date(x.sent?.at || x.at).getTime()) < SENT_KEEP_MS) || null;
}

/* ---------------------------------------------------------------- 대상 해석 */
function targetFromApproval(id) {
  const a = (data().approvals || []).find(x => x.id === id);
  if (!a) return null;
  const who = agentName(a.from);
  return {
    type: 'approval', id: a.id, title: a.title, who: a.from, at: a.requested_at,
    note: a.note || '',
    kick: `결재 대기함 · P${a.priority ?? 3} · ${a.kind || '확인'}`,
    meta: [who, a.requested_at ? `${clockOf(a.requested_at)} 접수` : ''].filter(Boolean).join(' · '),
    placeholder: '예: 서명본 한 번 더 확인하고 공문까지 붙여 주세요.',
  };
}
function targetFromBoard(id) {
  const b = (data().board?.items || []).find(x => x.id === id);
  if (!b) return null;
  const ST = { done: '완료', progress: '진행 중', wait: '확인 대기' };
  const AR = { quality: '품질·개발', content: '블로그·수익화', contest: '공모전', life: '생활·체험단' };
  return {
    type: 'board', id: b.id, title: b.title, who: b.who, at: b.at, note: b.note || '',
    kick: `업무 현황 · ${AR[b.area] || b.area || '기타'} · ${ST[b.status] || '진행 중'}`,
    meta: [agentName(b.who), b.at, b.date].filter(Boolean).join(' · '),
    placeholder: '예: 이 건은 12/16까지 마무리하고 결과만 남겨 주세요.',
  };
}
function targetFromTech(id) {
  const t = data().tech || {};
  const q = (t.quality || []).find(x => x.id === id);
  const d = (t.dev || []).find(x => x.id === id);
  const it = q || d;
  if (!it) return null;
  const ST = { done: '완료', progress: '진행 중', wait: '확인 대기' };
  return {
    type: 'tech', id: it.id, title: it.title, who: it.who, at: it.at, note: it.note || '',
    tech_tab: q ? 'quality' : 'dev', group: it.group || it.kind || '',
    kick: `2F 기술실 · ${q ? '품질 검토' : '개발·자동화'}${it.group ? ' · ' + it.group : ''}${it.kind ? ' · ' + it.kind : ''}`,
    meta: [agentName(it.who), it.at, ST[it.status] || '진행 중'].filter(Boolean).join(' · '),
    placeholder: '예: 교차검증에서 지적한 단위 표기만 다시 확인해 주세요.',
  };
}
function targetFromDivision(id) {
  const dv = (data().divisions || []).find(x => x.id === id);
  const m = dv?.metrics || {};
  return {
    type: 'division', id, title: divName(id), who: '', at: '',
    note: dv?.role || '',
    kick: `4대 본부 지휘실 · ${divName(id)}`,
    meta: `오늘 처리 ${m.handled_today ?? '—'} · 진행 ${m.in_progress ?? '—'} · 대기 ${m.waiting ?? '—'}`,
    log: true,
    placeholder: '예: 다음 마감 2건을 먼저 챙기고 결과를 로그에 남겨 주세요.',
  };
}
function targetFromRail(id, rail) {
  const src = rail === 'deploy' ? data().deploy : data().pipeline;
  const it = (src?.items || []).find(x => x.id === id);
  if (!it) return null;
  const stage = (src?.stages || []).find(s => s.id === it.stage);
  return {
    type: 'pipeline', id: it.id, title: it.title, who: '', at: it.since, note: it.by ? `${it.by} 담당` : '',
    collection: rail === 'deploy' ? 'deploy' : 'pipeline',
    kick: `${rail === 'deploy' ? '기술실 → 운영실 배포' : '3단 결재 라인'} · ${stage?.name || it.stage || ''}`,
    meta: [agentName(stage?.agent), it.since ? clockOf(it.since) : '', it.by].filter(Boolean).join(' · '),
    placeholder: '예: 승인 전에 숫자·단위만 한 번 더 대조해 주세요.',
  };
}
function targetFromWorklog(wid) {
  const w = data().worklog || {};
  const [key, ix] = String(wid).split(':');
  const grp = (w.groups || []).find(x => x.key === key);
  const it = grp?.items?.[Number(ix)];
  if (!it) return null;
  const ST = { done: '완료', progress: '진행', action: '액션' };
  return {
    type: 'worklog', id: wid, title: it.title, who: it.who, at: it.at, note: w.label || '',
    kick: `오늘의 업무 · ${grp.label || '기타'} · ${ST[it.status] || it.status || ''}`,
    meta: [agentName(it.who), it.at, w.date].filter(Boolean).join(' · '),
    placeholder: '예: 이 건 결과를 한 줄로 정리해 주세요.',
  };
}

/* ---------------------------------------------------------------- 조치 패널 */
let wbTarget = null;
let wbMode = null;            // 'note' | null
let wbOpener = null;

function ensureSheet() {
  if ($wb('#wbWrap')) return;
  const wrap = document.createElement('div');
  wrap.className = 'wb-wrap hidden';
  wrap.id = 'wbWrap';
  wrap.innerHTML = `
    <div class="wb-bg" id="wbBg"></div>
    <section class="wb-sheet" id="wbSheet" role="dialog" aria-modal="true" aria-labelledby="wbTitle">
      <header class="wb-head">
        <div class="wb-headtxt">
          <p class="wb-kick" id="wbKick"></p>
          <h3 id="wbTitle">—</h3>
          <p class="wb-meta" id="wbMeta"></p>
        </div>
        <button class="wb-close" id="wbClose" type="button" aria-label="닫기">✕</button>
      </header>
      <div class="wb-body">
        <p class="wb-note hidden" id="wbNote"></p>
        <div class="wb-acts" id="wbActs">
          <button type="button" class="wb-act" data-wbact="done"><b>완료 처리</b><i>다음 일괄 반영 때 완료로 넘깁니다</i></button>
          <button type="button" class="wb-act" data-wbact="note"><b>지시하기</b><i>이 항목에 한 줄 지시·코멘트</i></button>
          <button type="button" class="wb-act" data-wbact="task"><b>추가 업무지시</b><i>새 지시를 4유형으로 더합니다</i></button>
        </div>
        <div class="wb-form hidden" id="wbForm">
          <label class="wb-lab" for="wbText" id="wbTextLab">지시 내용</label>
          <textarea id="wbText" rows="4" maxlength="1000" placeholder=""></textarea>
          <div class="wb-formrow">
            <span class="wb-count" id="wbCount">0 / 1,000자</span>
            <div class="wb-formbtns">
              <button type="button" class="wb-btn" id="wbFormCancel">취소</button>
              <button type="button" class="wb-btn primary" id="wbFormAdd">대기열에 담기</button>
            </div>
          </div>
        </div>
        <div class="wb-sub hidden" id="wbQueueBox"></div>
        <p class="wb-hint" id="wbHint">지금 바로 보내지 않습니다. 모아 두었다가 <b>한 번에 반영</b>을 누를 때 GitHub 이슈 <b>1건</b>으로 나갑니다.</p>
      </div>
    </section>`;
  document.body.appendChild(wrap);

  $wb('#wbBg').addEventListener('click', closeSheet);
  $wb('#wbClose').addEventListener('click', closeSheet);
  $wb('#wbText').addEventListener('input', () => {
    $wb('#wbCount').textContent = `${$wb('#wbText').value.length} / 1,000자`;
  });
  $wb('#wbText').addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); addNote(); }
  });
  $wb('#wbFormCancel').addEventListener('click', () => { wbMode = null; paintSheet(); });
  $wb('#wbFormAdd').addEventListener('click', addNote);
  $wb('#wbActs').addEventListener('click', e => {
    const b = e.target.closest('[data-wbact]');
    if (!b || !wbTarget) return;
    const act = b.dataset.wbact;
    if (act === 'done') markDone();
    else if (act === 'note') { wbMode = 'note'; paintSheet(); setTimeout(() => $wb('#wbText')?.focus(), 40); }
    else if (act === 'task') {
      const div = wbTarget.type === 'division' ? wbTarget.id : '';
      closeSheet();
      setTimeout(() => window.__officeCmd?.('pipeline', div), 140);
    }
  });
  $wb('#wbQueueBox').addEventListener('click', e => {
    const del = e.target.closest('[data-wbdel]');
    if (del) { removeItem(del.dataset.wbdel); return; }
    const log = e.target.closest('[data-wblog]');
    if (log) { closeSheet(); setTimeout(() => window.__officeLogFilter?.(wbTarget?.id || null), 140); }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $wb('#wbWrap') && !$wb('#wbWrap').classList.contains('hidden')) {
      e.stopImmediatePropagation(); closeSheet();
    }
  }, true);
}

function openTarget(t) {
  if (!t) { notify('항목 정보를 찾지 못했습니다'); return; }
  ensureSheet();
  wbTarget = t; wbMode = null; wbOpener = document.activeElement;
  const wrap = $wb('#wbWrap');
  wrap.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => wrap.classList.add('open'));
  $wb('#wbKick').textContent = t.kick || '';
  $wb('#wbTitle').textContent = t.title || '';
  $wb('#wbMeta').textContent = t.meta || '';
  const note = $wb('#wbNote');
  note.classList.toggle('hidden', !t.note);
  note.textContent = t.note ? `메모 · ${t.note}` : '';
  $wb('#wbText').value = '';
  $wb('#wbText').placeholder = t.placeholder || '한 줄로 적어 주세요.';
  $wb('#wbCount').textContent = '0 / 1,000자';
  paintSheet();
  setTimeout(() => $wb('#wbClose').focus({ preventScroll: true }), 60);
}
function paintSheet() {
  const t = wbTarget; if (!t) return;
  const pend = pendingFor(t.type, t.id);
  const sent = sentFor(t.type, t.id);
  $wb('#wbActs').classList.toggle('hidden', wbMode === 'note');
  $$wb('#wbActs .wb-act').forEach(b => {
    const act = b.dataset.wbact;
    b.classList.toggle('on', act === 'done' && pend.done);
    b.disabled = act === 'done' && pend.done;
  });
  $wb('#wbForm').classList.toggle('hidden', wbMode !== 'note');
  $wb('#wbHint').innerHTML = wbMode === 'note'
    ? '지시는 이 브라우저의 대기열에 담깁니다. <b>한 번에 반영</b> 때 이슈 1건으로 묶여 나갑니다.'
    : '지금 바로 보내지 않습니다. 모아 두었다가 <b>한 번에 반영</b>을 누를 때 GitHub 이슈 <b>1건</b>으로 나갑니다.';

  const rows = [];
  if (pend.done) rows.push(`<li class="wb-qrow"><span class="wb-chip done">완료 대기</span><span class="wb-qt">다음 일괄 반영 때 완료로 넘깁니다</span>${cancelBtn(t)}</li>`);
  Q.items.filter(x => x.kind === 'note' && x.target?.type === t.type && x.target?.id === t.id)
    .forEach(x => rows.push(`<li class="wb-qrow"><span class="wb-chip note">지시</span><span class="wb-qt">${escWb(x.text)}</span><button class="wb-del" type="button" data-wbdel="${escWb(x.qid)}" aria-label="대기에서 빼기">✕</button></li>`));
  if (sent) rows.push(`<li class="wb-qrow sent"><span class="wb-chip sent">보냄</span><span class="wb-qt">이미 보낸 묶음 <a href="${escWb(sent.sent.url)}" target="_blank" rel="noopener noreferrer">#${escWb(sent.sent.number)}</a> · 반영은 레몬 차례</span></li>`);
  if (t.log) rows.push(`<li class="wb-qrow"><span class="wb-chip log">로그</span><span class="wb-qt"><button type="button" class="wb-link" data-wblog="1">이 본부 24시간 자율 로그만 보기 →</button></span></li>`);
  const box = $wb('#wbQueueBox');
  box.classList.toggle('hidden', !rows.length);
  box.innerHTML = rows.length ? `<p class="wb-sublab">이 항목에 담긴 것</p><ul class="wb-qlist">${rows.join('')}</ul>` : '';
}
function cancelBtn(t) {
  const it = Q.items.find(x => x.kind === 'done' && x.target?.type === t.type && x.target?.id === t.id);
  return it ? `<button class="wb-del" type="button" data-wbdel="${escWb(it.qid)}" aria-label="완료 대기 취소">✕</button>` : '';
}
function refreshSheetQueue() { if ($wb('#wbWrap') && !$wb('#wbWrap').classList.contains('hidden')) paintSheet(); }

function closeSheet() {
  const wrap = $wb('#wbWrap');
  if (!wrap || wrap.classList.contains('hidden')) return;
  wrap.classList.remove('open');
  document.body.style.overflow = '';
  setTimeout(() => { wrap.classList.add('hidden'); wbTarget = null; wbMode = null; }, 170);
  try { wbOpener?.focus?.({ preventScroll: true }); } catch (e) {}
  wbOpener = null;
}

function markDone() {
  const t = wbTarget;
  if (!t) return;
  if (pendingFor(t.type, t.id).done) { notify('이미 완료 대기 중입니다'); return; }
  enqueue({ kind: 'done', target: pickTarget(t) });
  notify(`완료 대기열에 담았습니다 · 대기 ${Q.items.length}건`);
  paintSheet();
}
function addNote() {
  const t = wbTarget;
  if (!t) return;
  const ta = $wb('#wbText');
  const text = String(ta?.value || '').replace(/\u0000/g, '').replace(/\n{4,}/g, '\n\n\n').trim();
  if (text.length < 2) { notify('지시 내용을 두 글자 이상 적어 주세요'); ta?.focus(); return; }
  enqueue({ kind: 'note', target: pickTarget(t), text: text.slice(0, MAX_TEXT) });
  ta.value = '';
  $wb('#wbCount').textContent = '0 / 1,000자';
  wbMode = null;
  notify(`지시를 대기열에 담았습니다 · 대기 ${Q.items.length}건`);
  paintSheet();
}
// DOM에 붙은 값만 JSON으로 넘긴다(원본 데이터 전체를 복제하지 않는다)
function pickTarget(t) {
  const out = { type: t.type, id: t.id, title: t.title };
  if (t.who) out.who = t.who;
  if (t.at) out.at = t.at;
  if (t.note) out.note = String(t.note).slice(0, 200);
  if (t.tech_tab) out.tech_tab = t.tech_tab;
  if (t.collection) out.collection = t.collection;
  return out;
}

/* ---------------------------------------------------------------- 대기열 바 */
function ensureBar() {
  if ($wb('#wbBar')) return;
  const bar = document.createElement('div');
  bar.className = 'wb-bar hidden';
  bar.id = 'wbBar';
  bar.innerHTML = `
    <button type="button" class="wb-bar-btn" id="wbOpenPanel" aria-label="대기열 열기">
      <span class="wb-bar-n" id="wbBarN">0</span>
      <span class="wb-bar-txt"><b>대기 중인 변경</b><i id="wbBarSub">완료 0 · 지시 0 · 추가 0</i></span>
    </button>
    <button type="button" class="wb-bar-send" id="wbBarSend">한 번에 반영 <span id="wbBarSendN">(0)</span></button>`;
  document.body.appendChild(bar);
  $wb('#wbOpenPanel').addEventListener('click', openPanel);
  $wb('#wbBarSend').addEventListener('click', () => { openPanel(); });
}
function counts() {
  const c = { done: 0, note: 0, task: 0, snooze: 0 };
  Q.items.forEach(x => { if (c[x.kind] != null) c[x.kind]++; });
  return c;
}
function renderBar() {
  ensureBar();
  const bar = $wb('#wbBar');
  const n = Q.items.length;
  bar.classList.toggle('hidden', n === 0);
  document.body.classList.toggle('wb-hasbar', n > 0);
  if (!n) return;
  const c = counts();
  $wb('#wbBarN').textContent = n;
  $wb('#wbBarSub').textContent = `완료 ${c.done} · 지시 ${c.note} · 추가 ${c.task}` + (c.snooze ? ` · 미루기 ${c.snooze}` : '');
  $wb('#wbBarSendN').textContent = `(${n})`;
}

/* ---------------------------------------------------------------- 대기열 패널 */
let panelOpen = false;
function ensurePanel() {
  if ($wb('#wbPanelWrap')) return;
  const wrap = document.createElement('div');
  wrap.className = 'wb-wrap hidden';
  wrap.id = 'wbPanelWrap';
  wrap.innerHTML = `
    <div class="wb-bg" id="wbPBg"></div>
    <section class="wb-sheet wb-panel" role="dialog" aria-modal="true" aria-labelledby="wbPTitle">
      <header class="wb-head">
        <div class="wb-headtxt">
          <p class="wb-kick">모아 둔 변경 · 실시간 전송 없음</p>
          <h3 id="wbPTitle">일괄 반영 대기열</h3>
          <p class="wb-meta" id="wbPMeta"></p>
        </div>
        <button class="wb-close" id="wbPClose" type="button" aria-label="닫기">✕</button>
      </header>
      <div class="wb-body">
        <ul class="wb-plist" id="wbPList"></ul>
        <div class="wb-pat hidden" id="wbPatBox">
          <p class="wb-patlab">GitHub 토큰 <em id="wbPatState">설정 안 됨</em></p>
          <div class="wb-patrow">
            <input id="wbPatInput" type="password" autocomplete="off" spellcheck="false" placeholder="github_pat_...">
            <button type="button" class="wb-btn" id="wbPatSave">저장</button>
          </div>
          <p class="wb-patnote">비공개 저장소 <code>pickle-mac-control</code> Issues Read/Write 전용 토큰입니다. 이 브라우저에만 저장합니다.</p>
        </div>
        <p class="wb-msg hidden" id="wbMsg" role="alert"></p>
        <div class="wb-last hidden" id="wbLast"></div>
        <p class="wb-hint">보내면 대기열이 비고, 항목에는 <b>보냄</b> 표시만 남습니다. 실제 반영은 레몬이 다음 상태 갱신 때 합니다.</p>
      </div>
      <footer class="wb-foot">
        <button type="button" class="wb-btn" id="wbPAdd">＋ 추가 업무지시</button>
        <button type="button" class="wb-btn" id="wbPClear">대기열 비우기</button>
        <button type="button" class="wb-btn primary" id="wbPSend">한 번에 반영 보내기</button>
      </footer>
    </section>`;
  document.body.appendChild(wrap);
  $wb('#wbPBg').addEventListener('click', closePanel);
  $wb('#wbPClose').addEventListener('click', closePanel);
  $wb('#wbPClear').addEventListener('click', () => {
    if (!Q.items.length) return;
    if (!window.confirm(`대기 중인 ${Q.items.length}건을 모두 지웁니다. 되돌릴 수 없습니다.`)) return;
    clearAll(); notify('대기열을 비웠습니다');
  });
  $wb('#wbPAdd').addEventListener('click', () => { closePanel(); setTimeout(() => window.__officeCmd?.('pipeline', ''), 150); });
  $wb('#wbPSend').addEventListener('click', sendBatch);
  $wb('#wbPatSave').addEventListener('click', () => {
    const v = ($wb('#wbPatInput')?.value || '').trim();
    if (!/^github_pat_[A-Za-z0-9_]{20,}$/.test(v)) { wbMsg('세분화 토큰(github_pat_…)만 사용합니다.', 'err'); return; }
    try { localStorage.setItem(PAT_KEY, v); } catch (e) {}
    $wb('#wbPatInput').value = '';
    paintPat(); wbMsg('토큰을 저장했습니다.', 'ok');
  });
  $wb('#wbPList').addEventListener('click', e => {
    const del = e.target.closest('[data-wbdel]');
    if (del) removeItem(del.dataset.wbdel);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && panelOpen) { e.stopImmediatePropagation(); closePanel(); }
  }, true);
}
function openPanel() {
  ensurePanel();
  panelOpen = true;
  const wrap = $wb('#wbPanelWrap');
  wrap.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => wrap.classList.add('open'));
  renderPanel();
  paintPat();
  setTimeout(() => $wb('#wbPClose').focus({ preventScroll: true }), 60);
}
function closePanel() {
  const wrap = $wb('#wbPanelWrap');
  if (!wrap) return;
  panelOpen = false;
  wrap.classList.remove('open');
  document.body.style.overflow = '';
  setTimeout(() => wrap.classList.add('hidden'), 170);
}
function paintPat() {
  const on = !!pat();
  const st = $wb('#wbPatState');
  if (st) { st.textContent = on ? '설정됨' : '설정 안 됨'; st.dataset.on = on ? '1' : '0'; }
  $wb('#wbPatBox')?.classList.toggle('hidden', on || !Q.items.length);
}
function wbMsg(text, kind) {
  const el = $wb('#wbMsg');
  if (!el) return;
  el.textContent = text;
  el.className = 'wb-msg ' + (kind || 'ok');
  el.classList.remove('hidden');
}
function renderPanel() {
  if (!panelOpen) return;
  const c = counts();
  $wb('#wbPMeta').textContent = Q.items.length
    ? `${Q.items.length}건 · 완료 ${c.done} · 지시 ${c.note} · 추가 ${c.task}` + (c.snooze ? ` · 미루기 ${c.snooze}` : '') + ' — 보내면 이슈 1건'
    : '담긴 것이 없습니다';
  $wb('#wbPList').innerHTML = Q.items.length ? Q.items.map(x => {
    const t = x.target || {};
    const head = x.kind === 'task' ? x.title : `${TYPE_LABEL[t.type] || '항목'} · ${t.title || ''}`;
    const idline = [t.id, agentName(t.who), t.at].filter(Boolean).join(' · ');
    return `<li class="wb-item">
      <span class="wb-chip ${escWb(x.kind)}">${KIND_LABEL[x.kind] || x.kind}</span>
      <span class="wb-itxt">
        <b>${escWb(head)}</b>
        ${idline ? `<i>${escWb(idline)}</i>` : ''}
        ${x.kind === 'note' ? `<p>${escWb(x.text)}</p>` : ''}
        ${x.kind === 'task' && x.text ? `<p>${escWb(x.text)}</p>` : ''}
        ${x.kind === 'snooze' ? `<p>${escWb(x.label || '미루기')}까지 보류 · ${escWb(x.until_text || x.until || '')} KST</p>` : ''}
        <em>${escWb(ago(x.at))} 담음</em>
      </span>
      <button class="wb-del" type="button" data-wbdel="${escWb(x.qid)}" aria-label="빼기">✕</button>
    </li>`;
  }).join('') : `<li class="wb-empty">아직 담긴 것이 없습니다.<br>항목을 눌러 <b>완료 처리</b>·<b>지시하기</b>를 고르면 여기에 쌓입니다.</li>`;

  $wb('#wbPSend').disabled = !Q.items.length;
  const last = Q.lastSent;
  const box = $wb('#wbLast');
  if (box) {
    box.classList.toggle('hidden', !last);
    if (last) box.innerHTML = `<p class="wb-lastlab">마지막 묶음</p>
      <p class="wb-lastrow"><a href="${escWb(last.url)}" target="_blank" rel="noopener noreferrer">#${escWb(last.number)}</a>
      <span>완료 ${last.counts?.done ?? 0} · 지시 ${last.counts?.note ?? 0} · 추가 ${last.counts?.task ?? 0}</span>
      <span>${escWb(clockOf(last.at))}</span></p>`;
  }
}

/* ---------------------------------------------------------------- 이슈 만들기 */
function suggestion(x) {
  const t = x.target || {};
  if (x.kind === 'task') return 'payload 그대로 접수(파이프라인·보고서·태블릿 유형)';
  if (x.kind === 'note') return '지시 내용을 autonomous_log 한 줄로 남기고, 필요하면 approvals에 새 안건으로 올린다';
  if (x.kind === 'snooze') return `지정 시각(${x.until_text || x.until || ''} KST, until=${x.until || ''})까지 보류로 기록하고 그때 다시 목록에 올린다. 보내기 전에는 상태 파일을 바꾸지 않는다`;
  switch (t.type) {
    case 'collab': return 'collab-feed.json 의 해당 항목은 레몬이 다음 갱신 때 다시 확인한다';
    case 'approval': return 'approvals에서 이 id를 빼고, 같은 제목의 board·tech 항목이 있으면 status="done"';
    case 'board': return `board.items[${t.id}].status="done"`;
    case 'tech': return `tech.${t.tech_tab || 'quality'}[${t.id}].status="done"`;
    case 'division': return `divisions.${t.id} — 본부 마감 보고를 autonomous_log에 1줄`;
    case 'pipeline': return `${t.collection || 'pipeline'}.items[${t.id}] 삭제 또는 status="done"`;
    case 'worklog': return 'worklog 해당 항목 status="done"';
    default: return '해당 항목 완료 처리';
  }
}
function issueTitle(c) {
  return `[일괄지시] 완료 ${c.done}건 · 지시 ${c.note}건 · 추가 ${c.task}건` + (c.snooze ? ` · 미루기 ${c.snooze}건` : '');
}
function issueBody(c, snap) {
  const at = new Date().toISOString();
  const items = Array.isArray(snap) ? snap : Q.items;
  const byKind = k => items.filter(x => x.kind === k);
  const L = [];
  L.push(`# ${issueTitle(c)}`);
  L.push('');
  L.push('에이전트 사무실 화면에서 모아 둔 변경입니다. **한 번에 접수**를 눌러 이슈 1건으로 묶었습니다.');
  L.push('');
  L.push(`- 보낸 시각: ${at}`);
  L.push(`- 대기열: agent-office ${VERSION} · 브라우저 localStorage (기기별)`);
  L.push(`- 화면: https://tessios.github.io/agent-office/`);
  L.push('');

  const line = (x, i) => {
    const t = x.target || {};
    const tail = [t.id, agentName(t.who) || t.who, t.at].filter(Boolean).join(' · ');
    if (x.kind === 'task') return `${i + 1}. **${x.title}**${x.text ? `\n   → ${x.text}` : ''}`;
    if (x.kind === 'note') return `${i + 1}. ${TYPE_LABEL[t.type] || '항목'} · ${t.title || ''}${tail ? `  \n   (${tail})` : ''}\n   → ${x.text}`;
    if (x.kind === 'snooze') return `${i + 1}. ${TYPE_LABEL[t.type] || '항목'} · ${t.title || ''}${tail ? `  \n   (${tail})` : ''}\n   → ${x.label || '미루기'}까지 보류 · ${x.until_text || ''} (` + (x.until || '') + `, ${x.tz || SNOOZE_TZ})`;
    return `${i + 1}. ${TYPE_LABEL[t.type] || '항목'} · ${t.title || ''}${tail ? `  \n   (${tail})` : ''}`;
  };

  const done = byKind('done'), notes = byKind('note'), tasks = byKind('task'), snoozes = byKind('snooze');
  if (done.length) { L.push(`## 완료 처리 (${done.length})`, ''); done.forEach((x, i) => L.push(line(x, i))); L.push(''); }
  if (notes.length) { L.push(`## 지시 (${notes.length})`, ''); notes.forEach((x, i) => L.push(line(x, i))); L.push(''); }
  if (tasks.length) { L.push(`## 추가 업무지시 (${tasks.length})`, ''); tasks.forEach((x, i) => L.push(line(x, i))); L.push(''); }
  if (snoozes.length) { L.push(`## 미루기 (${snoozes.length})`, ''); snoozes.forEach((x, i) => L.push(line(x, i))); L.push(''); }

  L.push('## 반영 방법');
  L.push('');
  L.push('- 아래 JSON의 `items`를 순서대로 처리합니다. `suggestion`은 화면이 적어 둔 힌트입니다.');
  L.push('- 완료 → `office-status.json`에서 해당 항목을 완료로 넘깁니다(approvals는 빼고 board·tech 상태를 done으로).');
  L.push('- 지시 → 실행한 뒤 `autonomous_log` 한 줄로 남기고, 답이 필요한 지시는 approvals에 새 안건으로 올립니다.');
  L.push('- 추가 → `payload`를 기존 지시 4유형(파이프라인·보고서·태블릿·기술 토의)대로 접수합니다.');
  L.push('- 미루기 → `until`(KST) 시각까지 해당 항목을 보류하고, 그때 다시 목록·알림으로 올립니다. 그 전에는 상태 파일을 바꾸지 않습니다.');
  L.push('- 처리한 뒤 이 이슈에 결과를 한 줄씩 남기고 닫습니다.');
  L.push('');
  L.push('```json');
  L.push(JSON.stringify({
    kind: 'office-batch',
    client: 'agent-office',
    version: VERSION,
    sent_at: at,
    counts: c,
    source: { device_queue: 'localStorage:agent_office_queue_v1', page: 'https://tessios.github.io/agent-office/' },
    items: items.map(x => ({
      qid: x.qid,
      kind: x.kind,
      at: x.at,
      target: x.target || null,
      text: x.text || null,
      title: x.kind === 'task' ? x.title : undefined,
      payload: x.payload || undefined,
      preset: x.kind === 'snooze' ? x.preset : undefined,
      label: x.kind === 'snooze' ? x.label : undefined,
      until: x.kind === 'snooze' ? x.until : undefined,
      until_text: x.kind === 'snooze' ? x.until_text : undefined,
      tz: x.kind === 'snooze' ? (x.tz || SNOOZE_TZ) : undefined,
      suggestion: suggestion(x),
    })),
  }, null, 2));
  L.push('```');
  L.push('');
  return L.join('\n');
}

async function postIssue(title, body) {
  const token = pat();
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

let sending = false;
async function sendBatch() {
  if (sending) return;
  if (!Q.items.length) { wbMsg('대기열이 비어 있습니다.', 'err'); return; }
  if (!pat()) {
    paintPat();
    $wb('#wbPatBox')?.classList.remove('hidden');
    wbMsg('GitHub 토큰이 필요합니다. 아래 칸에 한 번만 넣어 주세요.', 'err');
    $wb('#wbPatInput')?.focus();
    return;
  }
  const c = counts();
  const title = issueTitle(c);
  const snap = Q.items.slice();          // 보내는 동안 새로 담긴 항목은 남긴다 — 보낸 qid만 뺀다
  const body = issueBody(c, snap);
  const btn = $wb('#wbPSend');
  sending = true; btn.disabled = true; btn.textContent = '보내는 중…';
  try {
    const d = await postIssue(title, body);
    const at = new Date().toISOString();
    const sent = { number: d.number, url: d.html_url, at };
    const sentIds = new Set(snap.map(x => x.qid));
    Q.sent = Q.sent.concat(snap.map(x => ({ ...x, sent })))
      .filter(x => (Date.now() - new Date(x.sent?.at || x.at).getTime()) < SENT_KEEP_MS);
    Q.lastSent = { number: d.number, url: d.html_url, at, counts: c };
    Q.items = Q.items.filter(x => !sentIds.has(x.qid));
    saveQ();
    renderBar(); renderPanel(); decorateSoon(); notifyV46('queue');
    wbMsg(`보냈습니다 · GitHub #${d.number} — 레몬이 다음 상태 갱신 때 반영합니다.`, 'ok');
    notify(`일괄 반영 보냄 · GitHub #${d.number}`);
    paintPat();
  } catch (e) {
    wbMsg(e.message === 'no-token'
      ? 'GitHub 토큰이 필요합니다.'
      : `보내지 못했습니다 (${e.message}). 토큰 권한(Issues Read/Write)을 확인해 주세요.`, 'err');
  } finally {
    sending = false;
    if (btn && document.body.contains(btn)) { btn.disabled = !Q.items.length; btn.textContent = '한 번에 반영 보내기'; }
  }
}

/* ---------------------------------------------------------------- 배지·취소선 */
function badge(kind, text, title) {
  const s = document.createElement('span');
  s.className = `wb-badge ${kind}`;
  s.textContent = text;
  if (title) s.title = title;
  return s;
}
function applyEl(el, type, id) {
  const pend = pendingFor(type, id);
  const sent = sentFor(type, id);
  el.querySelectorAll('.wb-badge').forEach(n => n.remove());
  el.classList.toggle('wb-done', pend.done);
  el.classList.toggle('wb-hasnote', pend.notes > 0);
  el.classList.toggle('wb-sent', !pend.done && !!sent);
  el.dataset.wbT = type;
  el.dataset.wbId = id;
  const mount = type === 'approval' ? el.querySelector('.ap-top')
    : type === 'board' ? el.querySelector('.bi-meta')
    : type === 'tech' ? el.querySelector('.ti-meta')
    : type === 'division' ? el.querySelector('.hqc-top')
    : null;
  el.classList.toggle('wb-snoozed', !!pend.snooze);
  const frag = [];
  if (pend.snooze) frag.push(badge('snooze', `미루기 · ${pend.snooze.label || ''}`, `${pend.snooze.until_text || ''} 까지 보류 · 한 번에 반영 전`));
  if (pend.done) frag.push(badge('done', '완료 대기', '한 번에 반영하면 완료로 넘어갑니다'));
  else if (sent) frag.push(badge('sent', `보냄 #${sent.sent.number}`, `${clockOf(sent.sent.at)} 보낸 묶음 · 반영 대기`));
  if (pend.notes) frag.push(badge('note', `지시 ${pend.notes}`, '이 항목에 담긴 지시'));
  if (mount && frag.length) frag.forEach(n => mount.appendChild(n));
  else if (frag.length) {
    // 결재선·업무 로그처럼 좁은 줄에는 작은 글자 배지로 붙인다
    const host = type === 'pipeline' ? (el.querySelector('.pl-t') || el) : (el.querySelector('.wl-t') || el);
    frag.forEach(n => { n.classList.add('mini'); host.after(n); });
  }
  if (pend.any || sent) {
    el.title = [el.title, pend.done ? '완료 대기' : '', pend.notes ? `지시 ${pend.notes}건 대기` : '',
      sent && !pend.done ? `보냄 #${sent.sent.number}` : ''].filter(Boolean).join(' · ');
  }
}
function decorateAll() {
  $$wb('.ap[data-apid]').forEach(el => applyEl(el, 'approval', el.dataset.apid));
  $$wb('.bi[data-bid]').forEach(el => applyEl(el, 'board', el.dataset.bid));
  $$wb('.ti[data-tid]').forEach(el => applyEl(el, 'tech', el.dataset.tid));
  $$wb('.hqc[data-divcard]').forEach(el => applyEl(el, 'division', el.dataset.divcard));
  $$wb('.pl-rail li[data-plid]').forEach(el => applyEl(el, 'pipeline', el.dataset.plid));
  $$wb('.wl-i[data-wid]').forEach(el => applyEl(el, 'worklog', el.dataset.wid));
}
let moWb = null, pendingDeco = false, decorating = false;
const DECO_TARGETS = ['#apList', '#boardList', '#techMain', '#hqGrid', '#wlList', '#plRail', '#dpRail'];
function observeAll() {
  if (!moWb) return;
  DECO_TARGETS.forEach(sel => { const n = document.querySelector(sel); if (n) moWb.observe(n, { childList: true, subtree: true }); });
}
function decorateSoon() {
  if (pendingDeco) return;
  pendingDeco = true;
  requestAnimationFrame(() => {
    pendingDeco = false;
    if (decorating) return;
    decorating = true;
    try { moWb?.disconnect(); decorateAll(); } finally { observeAll(); decorating = false; }
  });
}

/* ---------------------------------------------------------------- 클릭 연결 */
function resolve(el) {
  if (el.matches('.ap[data-apid]')) return targetFromApproval(el.dataset.apid);
  if (el.matches('.bi[data-bid]')) return targetFromBoard(el.dataset.bid);
  if (el.matches('.ti[data-tid]')) return targetFromTech(el.dataset.tid);
  if (el.matches('.hqc[data-divcard]')) return targetFromDivision(el.dataset.divcard);
  if (el.matches('.pl-rail li[data-plid]')) return targetFromRail(el.dataset.plid, el.dataset.rail);
  if (el.matches('.wl-i[data-wid]')) return targetFromWorklog(el.dataset.wid);
  return null;
}
const SEL = '.ap[data-apid], .bi[data-bid], .ti[data-tid], .hqc[data-divcard], .pl-rail li[data-plid], .wl-i[data-wid]';
function wireClicks() {
  document.addEventListener('click', e => {
    // 원래 있던 버튼(확인·수정 요청·복사·자세히 보기 등)은 그대로 둔다
    if (e.target.closest('button, a, input, textarea, select, label, summary, [data-tdet], [data-ack], [data-rev], [data-revsend]')) return;
    const el = e.target.closest(SEL);
    if (!el) return;
    const t = resolve(el);
    if (!t) return;
    e.preventDefault();
    openTarget(t);
  }, false);
}

/* ---------------------------------------------------------------- 작은 알림 */
function notify(msg) {
  if (typeof window.__officeToast === 'function') { window.__officeToast(msg); return; }
  let el = document.getElementById('wbToast');
  if (!el) { el = document.createElement('div'); el.id = 'wbToast'; el.className = 'wb-toast'; document.body.appendChild(el); }
  el.textContent = msg; el.classList.add('show');
  clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 2600);
}

/* ---------------------------------------------------------------- 공개 API */
window.__officeQueue = {
  items: () => Q.items,
  counts,
  enqueueTask,
  enqueue,
  snooze,
  removeItem,
  pendingFor,
  sentFor,
  planFor: snoozeTarget,
  PRESETS: SNOOZE_PRESETS,
  openPanel,
  send: sendBatch,
  issuePreview: () => ({ title: issueTitle(counts()), body: issueBody(counts()) }),
};
window.__officeWorkbench = {
  openTarget,
  openDivision: id => openTarget(targetFromDivision(id)),
  open: openTarget,
};

/* ---------------------------------------------------------------- 시작 */
function boot() {
  ensureBar();
  ensurePanel();
  renderBar();
  wireClicks();
  moWb = new MutationObserver(() => decorateSoon());
  observeAll();
  decorateSoon();
  // 다른 탭에서 대기열을 고치면 여기에도 그대로 보여 준다
  window.addEventListener('storage', e => {
    if (e.key !== QKEY) return;
    const v = loadQ();
    Q.items = v.items; Q.sent = v.sent; Q.lastSent = v.lastSent;
    renderBar(); renderPanel(); decorateSoon(); refreshSheetQueue(); notifyV46('queue');
  });
  // 앱이 데이터를 다시 그릴 때마다 배지를 다시 계산한다
  setInterval(() => { if (document.visibilityState === 'visible') renderBar(); }, 60000);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
