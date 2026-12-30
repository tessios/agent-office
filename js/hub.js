/* ============================================================================
   에이전트 사무실 v4.6 — HUB shell (화이트 모노톤, uidex.kr 스타일)

   · 기존 v4.5 화면(3D 사무실 · 지휘실 · 협업실 · 결재 대기함 …)은 그대로 두고
     같은 페이지 위에 HUB 레이어를 얹는다. 기존 DOM id는 바꾸지 않는다.
   · HUB는 읽기 + 기존 공개 함수 호출만 한다 —
       데이터: window.__officeApp.data / window.__officeCollab.state.data
       대기열: window.__officeQueue.snooze() / removeItem()  (localStorage 직접 쓰기 없음)
       조치 패널: window.__officeWorkbench.openTarget()
       결재 확인: window.__officeAck() · 직원 상세: window.__officeOpenAgent()
   · 3D는 HUB 첫 진입에서는 부팅하지 않는다(three.js·GLB 요청 0). '3D 사무실'로
     처음 들어갈 때 window.__officeBoot3D()를 한 번만 부른다.
   · AI 병렬 트리는 공개 데이터에 기록된 단계만 그린다(지어낸 단계 없음):
       승인 라인  stages 순서 · 담당 stage.agent · 현재 단계만 강조
       협업실     from → to 두 노드 · 상태 배지는 연결선(요청 건)
       업무 보드  담당(who) 한 노드
     제목 유사도는 '같은 건 카드 중복 제거'에만 쓴다 — 트리 연결에 쓰지 않는다.
   · 금지: 하단 AI 사용량 바 · 서버가 필요한 실시간 스트리밍 · 실명/사내명/토큰/내부 경로.
============================================================================ */
(() => {
  'use strict';
  if (window.__officeV46?.ready) return;

  const $h = (s, r = document) => r.querySelector(s);
  const $$h = (s, r = document) => [...r.querySelectorAll(s)];
  const escH = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const p2 = n => String(n).padStart(2, '0');
  const KST = 9 * 3600 * 1000;

  function toastH(msg) {
    try { if (typeof window.__officeToast === 'function') { window.__officeToast(msg); return; } } catch (e) {}
    let el = $h('#v46Toast');
    if (!el) { el = document.createElement('div'); el.id = 'v46Toast'; el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = msg; el.classList.add('show');
    clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 2600);
  }

  /* ---------------------------------------------------------------- 상태 */
  const H = { view: 'hub', section: 'tasks', filter: 'all', waitOpen: false, apprOpen: false, sheetOpen: false, cbDraft: '', taskIndex: new Map() };
  const MEMO_KEY = 'agent_office_v46_memo_v1';

  /* ---------------------------------------------------------------- 팀 필터
     명시적 매핑표 — 한 명이 여러 팀에 속할 수 있어 팀별 합계가 전체와 다를 수 있다. */
  const TEAMS = [
    { id: 'all',    label: '전체',       agents: null },
    { id: 'ops',    label: '운영·콘텐츠', agents: ['lemon', 'family', 'blog', 'reviews', 'hemory', 'cloba', 'vooy', 'keyring', 'novel', 'webtoon', 'gpt', 'ppuyo'] },
    { id: 'tech',   label: '기술실',     agents: ['claude', 'gemini', 'runner', 'apps', 'pipelines', 'qa', 'icaps', 'release'] },
    { id: 'collab', label: '협업실',     agents: ['lemon', 'ppuyo'] },
    { id: 'rev',    label: '수익미션',   agents: ['lemon', 'blog', 'reviews', 'webtoon', 'novel', 'gpt', 'gemini', 'runner', 'pipelines', 'ppuyo'] },
  ];
  const PPUYO_LINE = ['영상', '카드뉴스', '태블릿 발행'];
  const TECH_WHO = new Set(['claude', 'gemini', 'runner', 'apps', 'pipelines', 'qa', 'icaps', 'release']);
  const OPS_WHO = new Set(['family', 'blog', 'reviews', 'hemory', 'cloba', 'vooy', 'keyring', 'novel', 'webtoon', 'gpt']);
  const TECH_TITLE = /(레몬 봇|뷰어|펌웨어|대시보드|미니앱|앱\b|API\s?5|자동화|교차검증|기술|용접|ASME|WPS|PQR|인스펙터|ICAPS)/i;
  const REV_RE = /(Gumroad|OGQ|Adobe Stock|어도비|MotionElements|체험단|리뷰|클라우드리뷰|Outlier|스마트스토어|판매|수익|공모|응모|제출|크몽|미리캔버스|정산|포인트)/i;
  const AREA_LABEL = { quality: '품질·개발', content: '블로그·수익화', contest: '공모전', life: '생활·체험단' };
  const ST_LABEL = { done: '완료', progress: '진행 중', wait: '대기', moving: '이동 중' };
  const CB_LABEL = { done: '완료', progress: '진행 중', wait: '대기' };
  const STATE_LABEL = { working: '작업 중', awaiting: '결재 대기', idle: '휴식', handoff: '교대 필요', offline: '오프라인' };
  const ST_ICON = { done: '✓', progress: '●', wait: '…', queue: '○', prev: '–' };

  /* ---------------------------------------------------------------- 데이터 접근 */
  function data() { return window.__officeApp?.data || {}; }
  function collabData() { return window.__officeCollab?.state?.data || null; }
  function acks() { return window.__officeApp?.acks || {}; }
  function agentOf(id) { return (data().agents || []).find(a => a && a.id === id) || null; }
  function agentName(id) {
    if (!id) return '';
    const a = agentOf(id);
    if (a?.name) return a.name;
    return ({ lemon: '레몬', ppuyo: '뿌요', claude: '클로드', gemini: '제미나이' })[id] || id;
  }
  const asvg = (id, st) => (typeof window.animalSVG === 'function' ? window.animalSVG(id, st) : '');

  /* ---------------------------------------------------------------- 시간 */
  function kstParts(v) {
    const ms = typeof v === 'number' ? v : new Date(v).getTime();
    if (!isFinite(ms)) return null;
    const t = new Date(ms + KST);
    return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate(), h: t.getUTCHours(), mi: t.getUTCMinutes(), ms };
  }
  function fmtDT(v) { const k = kstParts(v); return k ? `${k.mo}/${k.d} ${p2(k.h)}:${p2(k.mi)}` : '—'; }
  function agoText(v) {
    const ms = typeof v === 'number' ? v : new Date(v).getTime();
    if (!isFinite(ms)) return '—';
    const m = Math.floor(Math.max(0, Date.now() - ms) / 60000);
    if (m < 1) return '방금';
    if (m < 60) return `${m}분 전`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}시간 전`;
    return `${Math.floor(h / 24)}일 전`;
  }
  function sinceText(v) {
    const ms = new Date(v).getTime();
    if (!isFinite(ms)) return '';
    const m = Math.floor(Math.max(0, Date.now() - ms) / 60000);
    if (m < 60) return `${m}분째`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}시간째`;
    return `${Math.floor(h / 24)}일째`;
  }
  function waitText(iso) {
    const ms = new Date(iso).getTime();
    if (!isFinite(ms)) return '';
    const m = Math.floor(Math.max(0, Date.now() - ms) / 60000);
    if (m < 60) return `${m}분 대기`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}시간 대기`;
    return `${Math.floor(h / 24)}일 대기`;
  }
  function boardMs(t) {
    const d = t?.date, at = t?.at;
    if (d && /^\d{2}:\d{2}$/.test(at || '')) { const ms = new Date(`${d}T${at}:00+09:00`).getTime(); if (isFinite(ms)) return ms; }
    if (d) { const ms = new Date(`${d}T00:00:00+09:00`).getTime(); if (isFinite(ms)) return ms; }
    return 0;
  }
  function timeMs(t) {
    if (t.type === 'board') return boardMs(t.raw);
    if (t.type === 'pipeline') return new Date(t.raw?.since || 0).getTime() || 0;
    return new Date(t.raw?.at || 0).getTime() || 0;
  }
  function timeLabel(t) {
    if (t.type === 'pipeline') {
      const ms = new Date(t.raw?.since || 0).getTime();
      return ms ? `이 단계 ${sinceText(ms)} · ${fmtDT(ms)}부터` : '';
    }
    if (t.type === 'collab') {
      return t.at ? `최근 기록 ${agoText(t.at)} · ${fmtDT(t.at)}` : '';
    }
    const ms = boardMs(t.raw);
    if (ms) return `${agoText(ms)} · ${fmtDT(ms)}`;
    return t.at || (t.date || '');
  }
  function clockNowKST() {
    const k = kstParts(Date.now());
    return k ? `${p2(k.h)}:${p2(k.mi)}` : '--:--';
  }

  /* ---------------------------------------------------------------- 중복 제거용 유사도 (트리 연결에는 쓰지 않음) */
  function bigrams(s) {
    const t = String(s || '').replace(/\s+/g, '');
    const out = new Set();
    for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
    return out;
  }
  function sim(a, b) {
    const A = bigrams(a), B = bigrams(b);
    if (!A.size || !B.size) return 0;
    let n = 0;
    for (const x of A) if (B.has(x)) n++;
    return n / Math.min(A.size, B.size);
  }

  /* ---------------------------------------------------------------- 작업 풀 만들기 */
  function teamsOfBoard(b) {
    const t = new Set();
    const who = b.who || '';
    if (TECH_WHO.has(who)) t.add('tech');
    if (OPS_WHO.has(who)) t.add('ops');
    if (who === 'lemon') {
      if (b.area === 'contest') t.add('rev');
      else if (b.area === 'content') { t.add('ops'); t.add('rev'); }
      else if (b.area === 'quality') t.add(TECH_TITLE.test(b.title || '') ? 'tech' : 'ops');
      else t.add('ops');
    }
    if (b.area === 'contest' || REV_RE.test(b.title || '')) t.add('rev');
    if (!t.size) t.add('ops');
    return [...t];
  }
  function collabTask(i) {
    const st = ['done', 'progress', 'wait'].includes(i.status) ? i.status : 'progress';
    return { key: 'collab:' + i.id, type: 'collab', id: i.id, title: i.title, note: i.summary || '', status: st, teams: ['collab'], who: i.to || i.from, at: i.at, date: '', raw: i };
  }
  function pipelineTask(it, stages) {
    const cur = Math.max(0, stages.findIndex(s => s.id === it.stage));
    const nodes = [];
    stages.forEach((s, i) => {
      const a = agentOf(s.agent);
      const state = i < cur ? 'prev' : i === cur ? 'wait' : 'queue';
      const stateLabel = i < cur ? '이전 단계' : i === cur ? (it.status === 'moving' ? '현재 · 대기' : '현재') : '예정';
      nodes.push({ k: 'node', name: a?.name || agentName(s.agent) || s.agent || '—', role: s.name || s.id, by: s.agent, state, stateLabel, icon: ST_ICON[state], pink: s.agent === 'ppuyo' });
      if (i < stages.length - 1) nodes.push({ k: 'arr' });
    });
    return { key: 'pipe:' + it.id, type: 'pipeline', id: it.id, title: it.title, note: it.by ? `${it.by} 담당` : '', status: 'wait', teams: ['rev'], who: stages[cur]?.agent || 'lemon', at: it.since, date: '', raw: it, stageNodes: nodes };
  }
  function boardTask(b) {
    const st = ['done', 'progress', 'wait'].includes(b.status) ? b.status : 'wait';
    return { key: 'board:' + b.id, type: 'board', id: b.id, title: b.title, note: b.note || '', status: st, teams: teamsOfBoard(b), who: b.who, at: b.at, date: b.date, raw: b };
  }
  function computePool() {
    const collab = (collabData()?.items || []).filter(i => i && i.title).map(collabTask);
    const p = data().pipeline || {};
    const stages = Array.isArray(p.stages) ? p.stages : [];
    const pipe = (p.items || []).filter(i => i && i.title).map(it => pipelineTask(it, stages));    const boardItems = (data().board?.items || []).filter(i => i && i.title);
    const pTitles = pipe.map(t => t.title);
    const open = [], done = [];
    for (const b of boardItems) {
      const t = boardTask(b);
      if (t.status === 'wait') {
        if (pTitles.some(pt => sim(t.title, pt) >= 0.42)) continue;   // 승인 라인에 같은 건이 있으면 카드 하나만
        open.push(t);
      } else if (t.status === 'progress') open.push(t);
      else done.push(t);
    }
    const progTitles = open.filter(t => t.status === 'progress').map(t => t.title);
    const doneF = done.filter(t => !progTitles.some(pt => sim(t.title, pt) >= 0.6));
    return { collab, pipe, open, done: doneF };
  }
  const byTimeDesc = (a, b) => timeMs(b) - timeMs(a);
  function groups(f) {
    const pool = computePool();
    const inTeam = t => f === 'all' || t.teams.includes(f);
    const doneish = t => t.status === 'done' || qDone(t);
    const live = t => !doneish(t) && !qSnooze(t);
    const collab = pool.collab.filter(inTeam);
    const collabActive = collab.filter(t => t.status === 'progress' && live(t)).sort(byTimeDesc);
    const collabWait = collab.filter(t => t.status === 'wait' && live(t)).sort(byTimeDesc);
    const collabDone = collab.filter(t => t.status === 'done' && (f === 'all' || f === 'collab')).sort(byTimeDesc);
    const pipeAll = pool.pipe.filter(inTeam);
    const pipeOpen = pipeAll.filter(live);
    const prog = pool.open.filter(t => t.status === 'progress' && inTeam(t) && live(t)).sort(byTimeDesc);
    const wait = pool.open.filter(t => t.status === 'wait' && inTeam(t) && live(t)).sort(byTimeDesc);
    const movedDone = [...pipeAll, ...pool.open, ...collab].filter(t => t.status !== 'done' && doneish(t));
    const snoozed = [...pipeAll, ...pool.open, ...collab].filter(t => t.status !== 'done' && !doneish(t) && qSnooze(t)).sort(byTimeDesc);
    const done = [...pool.done.filter(inTeam), ...collabDone, ...movedDone]
      .filter((t, i, arr) => arr.findIndex(x => x.key === t.key) === i)
      .sort(byTimeDesc);
    return { active: [...collabActive, ...pipeOpen, ...prog], wait: [...collabWait, ...wait], snoozed, done };
  }

  /* ---------------------------------------------------------------- AI 병렬 트리 */
  function roleOfAgent(id) {
    if (id === 'lemon') return '지휘';
    if (TECH_WHO.has(id)) return '실행 · 검토';
    return '제작';
  }
  function treeFor(t) {
    if (t.type === 'pipeline') return t.stageNodes || [];
    if (t.type === 'collab') {
      const i = t.raw || {};
      const from = i.from === 'ppuyo' ? 'ppuyo' : 'lemon';
      const to = i.to === 'ppuyo' ? 'ppuyo' : 'lemon';
      const st = t.status;
      // 상태 배지는 받는 사람이 아니라 연결선(요청 건)에 붙인다. wait = 보낸 쪽은 전달 완료, 받는 쪽이 대기.
      const fromState = st === 'wait' ? 'done' : st;
      const toState = st;
      const fromLabel = st === 'wait' ? '전달 완료' : (ST_LABEL[st] || '');
      const toLabel = st === 'wait' ? (to === 'ppuyo' ? '회신 대기' : '확인 대기') : (ST_LABEL[st] || '');
      const arrow = from === 'lemon' ? '요청' : '회신';
      return [
        { k: 'node', name: agentName(from), role: from === 'ppuyo' ? '제작' : '지휘', by: from, state: fromState, stateLabel: fromLabel, icon: ST_ICON[fromState], pink: from === 'ppuyo' },
        { k: 'conn', state: st, label: `${arrow} · ${CB_LABEL[st] || ''}` },
        { k: 'node', name: agentName(to), role: to === 'ppuyo' ? '제작' : (st === 'wait' ? '검수' : '지휘'), by: to, state: toState, stateLabel: toLabel, icon: ST_ICON[toState], pink: to === 'ppuyo' },
      ];
    }
    // 업무 보드 — 담당(who) 한 노드 (검수 노드를 자동으로 붙이지 않는다)
    const a = agentOf(t.who);
    const st = t.status;
    return [{ k: 'node', name: a?.name || t.who || '—', role: roleOfAgent(t.who), by: t.who, state: st, stateLabel: ST_LABEL[st] || '', icon: ST_ICON[st], pink: t.who === 'ppuyo' }];
  }
  function treeHTML(t) {
    const nodes = treeFor(t);
    if (!nodes.length) return '';
    return `<ol class="v46-tree" aria-label="AI 병렬 트리 — 공개 데이터에 기록된 진행 단계">${nodes.map(n => {
      if (n.k === 'arr') return '<li class="v46-arr" aria-hidden="true">→</li>';
      if (n.k === 'conn') return `<li class="v46-conn is-${escH(n.state)}"><span class="a" aria-hidden="true">→</span><span class="v46-conn-b">${escH(n.label)}</span></li>`;
      return `<li class="v46-node is-${escH(n.state)}${n.pink ? ' is-pink' : ''}"><span class="v46-nico" aria-hidden="true">${escH(n.icon || '')}</span><span class="v46-nbody"><b>${escH(n.name)}</b><em>${escH(n.role || '')}</em></span>${n.stateLabel ? `<span class="v46-nstate">${escH(n.stateLabel)}</span>` : ''}</li>`;
    }).join('')}</ol>`;
  }

  /* ---------------------------------------------------------------- 대기열 상태 (workbench 공개 API) */
  function pendOf(t) { try { return window.__officeQueue?.pendingFor ? (window.__officeQueue.pendingFor(t.type, t.id) || {}) : {}; } catch (e) { return {}; } }
  function sentOf(t) { try { return window.__officeQueue?.sentFor ? window.__officeQueue.sentFor(t.type, t.id) : null; } catch (e) { return null; } }
  /* v4.8 — 대기열(kind:'done'·'snooze')과 '보냄' 완료를 HUB 분류에 즉시 반영한다.
     완료 처리한 카드는 '지금 하는 일'/'확인·대기'에서 빠져 '오늘 완료'로 내려가고,
     미루기한 카드는 '미루기·보류'로 빠진다. (서버 데이터는 07:30 반영 전까지 그대로) */
  function qDone(t) { const p = pendOf(t); return !!(p.done || (!p.snooze && sentOf(t))); }
  function qSnooze(t) { const p = pendOf(t); return p.snooze || null; }

  /* ---------------------------------------------------------------- 작업 카드 */
  function taskCardHTML(t) {
    const q = window.__officeQueue;
    const pend = pendOf(t), sent = sentOf(t);
    const snooze = pend.snooze || null;
    const tag = t.type === 'collab' ? '협업' : t.type === 'pipeline' ? '승인 라인' : (AREA_LABEL[t.raw?.area] || '업무');
    const badges = [];
    if (snooze) badges.push(`<span class="v46-bdg is-snooze">미루기 대기 · ${escH(snooze.label || '')} ${escH(snooze.until_text || '')}</span>`);
    if (pend.done) badges.push('<span class="v46-bdg is-done">완료 대기</span>');
    else if (sent) badges.push(`<span class="v46-bdg is-sent">보냄 #${escH(sent.sent?.number ?? '')}</span>`);
    if (pend.notes) badges.push(`<span class="v46-bdg is-note">지시 ${pend.notes}</span>`);
    if (!badges.length) badges.push(`<span class="v46-bdg">${escH(ST_LABEL[t.status] || t.status || '')}</span>`);
    const isDone = t.status === 'done' || qDone(t);
    const plans = isDone ? '' : ['tomorrow', 'weekend', 'nextweek'].map(p => {
      const pl = q?.planFor ? q.planFor(p) : null;
      if (!pl) return '';
      const on = !!(snooze && snooze.preset === p);
      return `<button type="button" class="v46-snz${on ? ' on' : ''}" data-v46snooze="${p}" data-v46key="${escH(t.key)}" aria-pressed="${on ? 'true' : 'false'}" title="${pl.label} ${pl.text} (KST)까지 보류">${pl.label}<em>${pl.date}</em></button>`;
    }).join('');
    return `<article class="v46-card v46-task${snooze ? ' is-snoozed' : ''}" data-v46task="${escH(t.key)}">
      <div class="v46-task-top"><span class="v46-bdot ${escH(t.status)}" aria-hidden="true"></span><h3 class="v46-task-title">${escH(t.title)}</h3><span class="v46-tag">${escH(tag)}</span></div>
      ${t.note ? `<p class="v46-task-note">${escH(t.note)}</p>` : ''}
      ${treeHTML(t)}
      <div class="v46-task-meta"><span class="when">${escH(timeLabel(t))}</span><span class="v46-bdgs">${badges.join('')}</span></div>
      <div class="v46-task-acts">
        <button type="button" class="v46-btn" data-v46open="${escH(t.key)}" title="완료 처리 · 한 줄 지시 · 추가 업무지시 패널 열기">${isDone ? '지시 · 메모' : t.type === 'pipeline' ? '승인 확인' : '지시 · 완료'}</button>
        ${isDone ? '' : `<span class="v46-snz-lab">미루기</span>${plans}`}
        ${snooze ? `<button type="button" class="v46-link" data-v46unsnooze="${escH(snooze.qid)}">미루기 취소</button>` : ''}
      </div>
    </article>`;
  }
  function indexTasks(list) { for (const t of list) H.taskIndex.set(t.key, t); }

  /* ---------------------------------------------------------------- 섹션: 태스크 */
  function tasksHTML() {
    const f = H.filter;
    const g = groups(f);
    H.taskIndex.clear();
    indexTasks([...g.active, ...g.wait, ...g.snoozed, ...g.done]);
    if (!g.active.length && !g.wait.length && !g.snoozed.length && !g.done.length) {
      return `<div class="v46-empty">이 팀 필터에 해당하는 작업이 없습니다.<br>다른 팀 필터 칩을 눌러 보세요.</div>`;
    }
    const waitShow = H.waitOpen ? g.wait : g.wait.slice(0, 6);
    const apN = pendingApprovals().length;
    return `
    <div class="v46-stats" role="group" aria-label="오늘 요약">
      <div class="v46-stat is-run"><span class="k">지금 하는 일</span><div class="v">${g.active.length}<small>건</small></div></div>
      <div class="v46-stat is-wait"><span class="k">확인 · 대기</span><div class="v">${g.wait.length}<small>건</small></div></div>
      <div class="v46-stat is-ok"><span class="k">오늘 완료</span><div class="v">${g.done.length}<small>건</small></div></div>
      <button type="button" class="v46-stat note" data-v46nav="approvals"><span class="k">결재 대기</span><div class="v">${apN}<small>건</small></div></button>
    </div>
    <section class="v46-sec" aria-labelledby="v46SecActive">
      <div class="v46-sec-head"><h2 id="v46SecActive">지금 하는 일 <span class="cnt">${g.active.length}</span></h2><p>협업 진행 · 승인 라인 · 업무 보드 진행 건</p></div>
      ${g.active.length ? `<div class="v46-grid">${g.active.map(taskCardHTML).join('')}</div>` : '<div class="v46-empty">진행 중인 작업이 없습니다.</div>'}
    </section>
    <section class="v46-sec" aria-labelledby="v46SecWait">
      <div class="v46-sec-head"><h2 id="v46SecWait">확인 · 대기 <span class="cnt">${g.wait.length}</span></h2><p>답변·확인을 기다리는 건 · 최근 기록 순</p></div>
      ${g.wait.length ? `<div class="v46-grid">${waitShow.map(taskCardHTML).join('')}</div>` : '<div class="v46-empty">기다리는 작업이 없습니다.</div>'}
      ${g.wait.length > 6 ? `<div class="v46-more"><button type="button" data-v46more="wait">${H.waitOpen ? '접기' : `더 보기 (${g.wait.length - 6})`}</button></div>` : ''}
    </section>
    ${g.snoozed.length ? `<section class="v46-sec" aria-labelledby="v46SecSnooze">
      <div class="v46-sec-head"><h2 id="v46SecSnooze">미루기 · 보류 <span class="cnt">${g.snoozed.length}</span></h2><p>한 번에 반영하면 레몬이 지정 시각까지 보류합니다 · 지금은 오늘 목록에서 빼 둡니다</p></div>
      <div class="v46-grid">${g.snoozed.map(taskCardHTML).join('')}</div>
    </section>` : ''}
    <section class="v46-sec" aria-labelledby="v46SecDone">
      <div class="v46-sec-head"><h2 id="v46SecDone">오늘 완료 <span class="cnt">${g.done.length}</span></h2><p>같은 건의 진행 카드가 있으면 완료 카드는 접었습니다</p></div>
      ${g.done.length ? `<details class="v46-acked"><summary>오늘 완료 ${g.done.length}건 펼쳐 보기</summary><div class="v46-grid" style="margin-top:10px">${g.done.map(taskCardHTML).join('')}</div></details>` : '<div class="v46-empty">오늘 완료 기록이 아직 없습니다.</div>'}
    </section>
    <p class="v46-note">AI 병렬 트리는 공개 데이터에 기록된 단계만 그립니다 — 승인 라인은 단계별 담당(클로드 → 제미나이 → 레몬), 협업은 보낸이 → 받는이(상태 배지는 연결선), 업무는 담당 한 명. 기록에 없는 검수 단계는 지어내지 않습니다.</p>`;
  }

  /* ---------------------------------------------------------------- 섹션: 협업실 */
  function collabHTML() {
    const pool = computePool().collab;
    const active = pool.filter(t => t.status !== 'done' && !qDone(t) && !qSnooze(t)).sort(byTimeDesc);
    const snoozed = pool.filter(t => t.status !== 'done' && !qDone(t) && qSnooze(t)).sort(byTimeDesc);
    const done = pool.filter(t => t.status === 'done' || qDone(t)).sort(byTimeDesc);
    H.taskIndex.clear();
    indexTasks([...active, ...snoozed, ...done]);
    const puyo = agentOf('ppuyo');
    const pst = STATE_LABEL[puyo?.state] || '—';
    const qN = (() => { try { return window.__officeCollab?.queueN?.() || 0; } catch (e) { return 0; } })();
    return `
    <div class="v46-puyo">
      <div class="v46-puyo-ava"><svg viewBox="4 6 92 96" role="img" aria-label="뿌요 — 파스텔 핑크 햄스터">${asvg('ppuyo', puyo?.state || 'working')}</svg></div>
      <div class="v46-puyo-main">
        <div class="v46-puyo-name"><b>뿌요</b><span class="no">#20</span><span class="rm">협업실 · 협업 파트너</span></div>
        <p class="v46-puyo-role">${escH(puyo?.role || '영상·이미지 제작 · 협업 파트너')} — 레몬과 협업 한 줄 기록을 주고받는 전담 파트너. 3D 1F 협업 데스크와 파스텔 핑크 말풍선·핑은 3D 사무실에서 그대로 유지됩니다.</p>
        <div class="v46-puyo-line"><span class="lab">전담 라인</span>${PPUYO_LINE.map(x => `<span class="v46-linechip">${escH(x)}</span>`).join('')}</div>
      </div>
      <div class="v46-puyo-side"><b>${escH(pst)}</b><span>마지막 활동 ${escH(agoText(puyo?.last_active))}</span><span>협업 기록 ${pool.length}건 · 진행·대기 ${active.length}건</span><button type="button" class="v46-btn ghost sm" data-v463d="1f" style="margin-top:6px">3D에서 뿌요 자리 보기 →</button></div>
    </div>
    <section class="v46-sec" aria-labelledby="v46CbActive">
      <div class="v46-sec-head"><h2 id="v46CbActive">진행 · 대기 <span class="cnt">${active.length}</span></h2><p>레몬 ↔ 뿌요 · 받는 쪽이 할 차례인 건은 '대기'로 표시</p></div>
      ${active.length ? `<div class="v46-grid">${active.map(taskCardHTML).join('')}</div>` : '<div class="v46-empty">진행 중인 협업이 없습니다.</div>'}
      ${snoozed.length ? `<div class="v46-grid" style="margin-top:10px">${snoozed.map(taskCardHTML).join('')}</div>` : ''}
    </section>
    <section class="v46-sec" aria-labelledby="v46CbDone">
      <div class="v46-sec-head"><h2 id="v46CbDone">완료 <span class="cnt">${done.length}</span></h2><p>요청 하나가 완료된 기록 · 검수 통과를 뜻하지는 않습니다</p></div>
      ${done.length ? `<div class="v46-grid">${done.map(taskCardHTML).join('')}</div>` : '<div class="v46-empty">완료된 협업 기록이 없습니다.</div>'}
    </section>
    <section class="v46-card" aria-labelledby="v46CbFormTitle" style="margin-top:4px">
      <div class="v46-dock-head"><h2 id="v46CbFormTitle">협업 요청 한 줄</h2><span class="v46-dock-sub" style="margin:0">이 브라우저 대기열 → 한 번에 보내기</span></div>
      <form class="v46-cbform" id="v46CbForm" novalidate>
        <input id="v46CbInput" type="text" maxlength="160" autocomplete="off" placeholder="예: 파일럿 #11 컷 초안 검수 부탁" aria-label="뿌요에게 보낼 협업 요청 한 줄" value="${escH(H.cbDraft || '')}">
        <button type="button" class="v46-btn" data-v46cbadd="1">대기열에 담기</button>
        <button type="button" class="v46-btn ghost" data-v46cbsend="1">한 번에 보내기 (${qN})</button>
      </form>
      <p class="v46-cbfoot">요청은 대기열에 모았다가 <b>한 번에 보내기</b>로 비공개 저장소에 제목 <code>[협업요청]</code> 이슈 1건으로 나갑니다. <b>실명·가족 정보·사내명·토큰·IP·문서 본문은 적지 마세요.</b></p>
    </section>`;
  }

  /* ---------------------------------------------------------------- 섹션: 팀(20명) */
  function teamCardHTML(a) {
    const isP = a.id === 'ppuyo';
    const st = STATE_LABEL[a.state] || a.state || '';
    const roleTxt = isP ? '영상·이미지 제작 · 협업 파트너' : (a.role || '');
    return `<button type="button" class="v46-team-card${isP ? ' is-puyo' : ''}" data-v46agent="${escH(a.id)}" aria-label="${escH(a.name)} 상세 보기">
      <span class="v46-team-ava"><svg viewBox="4 6 92 96" aria-hidden="true">${asvg(a.id, a.state)}</svg></span>
      <span class="v46-team-body">
        <span class="v46-team-name">${escH(a.name)}${isP ? '<span class="no">#20</span>' : ''}<span class="fl">${escH(a.floor === '2f' ? '2F' : '1F')}</span></span>
        <span class="v46-team-role">${escH(roleTxt)}</span>
        ${isP ? `<span class="v46-team-line">${PPUYO_LINE.map(x => `<span>${escH(x)}</span>`).join('')}</span>` : ''}
        <span class="v46-team-meta"><i class="v46-sdot ${escH(a.state || '')}"></i>${escH(st)} · 마지막 활동 ${escH(agoText(a.last_active))}</span>
      </span>
    </button>`;
  }
  function teamHTML() {
    const agents = (data().agents || []).filter(a => a && a.id);
    const team = TEAMS.find(t => t.id === H.filter) || TEAMS[0];
    const list = H.filter === 'all' ? agents : agents.filter(a => team.agents.includes(a.id));
    return `
    <div class="v46-sec-head"><h2>팀 <span class="cnt">${list.length}명</span></h2><p>${H.filter === 'all' ? `전체 ${agents.length}명` : `필터 · ${escH(team.label)}`} · 카드를 누르면 상세 시트가 열립니다</p></div>
    <div class="v46-team-grid">${list.map(teamCardHTML).join('')}</div>
    <p class="v46-note">팀 필터는 명시적 매핑입니다 — 한 명이 여러 팀에 속할 수 있어(예: 러너는 기술실·수익미션) 팀별 합계가 전체 인원과 다를 수 있습니다. <b>뿌요(#20)</b>는 협업실 전담 라인 <b>영상 · 카드뉴스 · 태블릿 발행</b> 멤버입니다.</p>`;
  }

  /* ---------------------------------------------------------------- 결재 */
  function pendingApprovals() {
    const ack = acks();
    return [...(data().approvals || [])].filter(a => a && a.id && !ack[a.id])
      .sort((a, b) => (a.priority ?? 3) - (b.priority ?? 3) || (new Date(a.requested_at || 0) - new Date(b.requested_at || 0)));
  }
  function ackedApprovals() {
    const ack = acks();
    return Object.keys(ack).map(id => (data().approvals || []).find(a => a.id === id)).filter(Boolean);
  }
  function apItemHTML(a) {
    const from = agentOf(a.from);
    const p = a.priority ?? 3;
    return `<li class="v46-ap-item">
      <div class="v46-ap-main">
        <div class="v46-ap-top"><span class="v46-prio p${p}">P${p}</span><span>${escH(a.kind || '확인')}</span><span aria-hidden="true">·</span><span>${escH(from?.name || '—')}</span>${a.note ? `<span aria-hidden="true">·</span><span>${escH(a.note)}</span>` : ''}</div>
        <p class="v46-ap-t">${escH(a.title)}</p>
      </div>
      <div class="v46-ap-act"><span class="v46-ap-wait">${escH(waitText(a.requested_at))}</span><button type="button" class="v46-btn sm" data-v46ack="${escH(a.id)}" aria-label="${escH(a.title)} 확인">확인</button></div>
    </li>`;
  }
  function approvalsHTML() {
    const list = pendingApprovals();
    const acked = ackedApprovals();
    const min = 8;
    const show = H.apprOpen ? list : list.slice(0, min);
    return `
    <div class="v46-sec-head"><h2>결재함 <span class="cnt">${list.length}건 대기</span></h2><p>대표 확인이 필요한 안건 · P1 → 오래 기다린 순 · 확인은 이 브라우저에 저장(토큰 있으면 [결재확인] 기록)</p></div>
    <div class="v46-card">${show.length ? `<ul class="v46-aplist">${show.map(apItemHTML).join('')}</ul>` : '<div class="v46-empty">대기 중인 결재가 없습니다.</div>'}</div>
    ${list.length > min ? `<div class="v46-more"><button type="button" data-v46more="appr">${H.apprOpen ? '접기' : `더 보기 (${list.length - min})`}</button></div>` : ''}
    ${acked.length ? `<details class="v46-acked"><summary>확인한 안건 ${acked.length}건</summary><ul>${acked.map(a => `<li><span aria-hidden="true">✓</span><s>${escH(a.title)}</s></li>`).join('')}</ul></details>` : ''}`;
  }

  /* ---------------------------------------------------------------- 섹션: 내 맥 */
  function macHTML() {
    const runner = agentOf('runner');
    const meta = data().meta || {};
    const logs = (data().autonomous_log || []).filter(x => x && (x.agent_id === 'runner' || x.agent_id === 'release' || /러너|레몬 봇|배포|맥/.test(x.title || '')))
      .sort((a, b) => new Date(b.occurred_at || 0) - new Date(a.occurred_at || 0)).slice(0, 6);
    const upd = meta.updated_at ? new Date(meta.updated_at).getTime() : 0;
    const stale = upd && (Date.now() - upd) > (meta.stale_after_min ?? 45) * 60000;
    return `
    <div class="v46-sec-head"><h2>내 맥 <span class="cnt">공개 상태 기록만</span></h2><p>맥 러너가 남긴 office-status.json 기록만 보여줍니다 · 실시간 터미널·명령 실행은 이 화면에 없습니다</p></div>
    <div class="v46-mac-grid">
      <div class="v46-mac-card">
        <h3><i class="v46-sdot ${escH(runner?.state || '')}"></i>${escH(runner?.name || '러너 담당')} <span class="v46-tag">2F · 자동화실</span></h3>
        <dl class="v46-kv">
          <dt>역할</dt><dd>${escH(runner?.role || '—')}</dd>
          <dt>상태</dt><dd>${escH(STATE_LABEL[runner?.state] || '—')} (마지막 기록 기준)</dd>
          <dt>지금 하는 일</dt><dd>${escH(runner?.task || '—')}</dd>
          <dt>마지막 활동</dt><dd>${escH(fmtDT(runner?.last_active))} · ${escH(agoText(runner?.last_active))}</dd>
        </dl>
        <p class="v46-note">상태 파일의 일반 상태·갱신 시각만 보여줍니다. 사용률·로그인 상태·터미널 출력은 표시하지 않습니다.</p>
      </div>
      <div class="v46-mac-card">
        <h3>최근 맥 · 배포 기록 <span class="v46-tag">자율 로그</span></h3>
        <ul class="v46-loglist">${logs.length ? logs.map(x => `<li><time>${escH(fmtDT(x.occurred_at))}</time><div><b>${escH(x.title || '')}</b><span>${escH(String(x.summary || '').slice(0, 140))}</span></div></li>`).join('') : '<li><span>기록이 없습니다.</span></li>'}</ul>
        <p class="v46-note">상태 파일 갱신: ${escH(fmtDT(meta.updated_at))} (${escH(agoText(meta.updated_at))})${stale ? ' · <b>마지막 기록 기준</b> — 오래된 데이터' : ''}</p>
      </div>
    </div>`;
  }

  /* ---------------------------------------------------------------- 헤더 · 칩 · 내비 · 독 */
  function chipHTML(t, n) {
    const on = H.filter === t.id;
    return `<button type="button" class="v46-chip${on ? ' on' : ''}" data-v46chip="${t.id}" aria-pressed="${on ? 'true' : 'false'}">${escH(t.label)}${n != null ? `<span class="n">${n}</span>` : ''}</button>`;
  }
  function renderChips() {
    const counts = {};
    for (const t of TEAMS) { const g = groups(t.id); counts[t.id] = g.active.length + g.wait.length; }
    const html = TEAMS.map(t => chipHTML(t, counts[t.id])).join('');
    const a = $h('#v46Chips'), b = $h('#v46Bar3dChips');
    if (a) a.innerHTML = html;
    if (b) b.innerHTML = html;
    return counts;
  }
  function renderHead() {
    const d = data();
    const agents = d.agents || [];
    const meta = d.meta || {};
    const working = agents.filter(a => a.state === 'working').length;
    const g = groups('all');
    const apN = pendingApprovals().length;
    const upd = meta.updated_at ? new Date(meta.updated_at).getTime() : 0;
    const stale = upd && (Date.now() - upd) > (meta.stale_after_min ?? 45) * 60000;
    const sub = $h('#v46Sub');
    if (sub) sub.textContent = agents.length
      ? `${agents.length}명 중 ${working}명 작업 중 · 지금 하는 일 ${g.active.length} · 대기 ${g.wait.length} · 결재 ${apN} · ${agoText(meta.updated_at)} 갱신${stale ? ' · 마지막 기록 기준(오래됨)' : ''}`
      : '상태 파일을 불러오는 중…';
    const upEl = $h('#v46Updated');
    if (upEl) upEl.textContent = meta.updated_at ? `${agoText(meta.updated_at)} 갱신` : '불러오는 중';
    const mobUpd = $h('#v46MobUpd');
    if (mobUpd) mobUpd.textContent = meta.updated_at ? `${agoText(meta.updated_at)} 갱신${stale ? ' · 오래됨' : ''}` : '';
    const ck = $h('#v46Clock');
    if (ck) ck.textContent = clockNowKST();
    $$h('[data-v46view]').forEach(b => {
      const on = b.dataset.v46view === H.view;
      b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const db = $h('#v46DockBadge');
    if (db) { db.hidden = !apN; db.textContent = apN > 99 ? '99+' : String(apN); }
    return { g, apN, agents };
  }
  function renderNav() {
    const gAll = groups('all');
    const collabAct = (collabData()?.items || []).filter(i => i && (i.status === 'progress' || i.status === 'wait')).length;
    const apN = pendingApprovals().length;
    const agN = (data().agents || []).length;
    const badges = { tasks: gAll.active.length + gAll.wait.length, collab: collabAct, team: agN, approvals: apN };
    $$h('.v46-nav button[data-v46nav]').forEach(b => {
      const s = b.dataset.v46nav;
      const on = H.view === 'hub' && H.section === s;
      b.classList.toggle('on', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      const nb = b.querySelector('.v46-nbadge');
      if (nb && s in badges) { const n = badges[s]; nb.textContent = n > 99 ? '99+' : String(n); nb.hidden = n === 0; }
    });
  }
  function renderDock() {
    const list = pendingApprovals();
    const top = list.slice(0, 4);
    const dockN = $h('#v46DockApN');
    if (dockN) { dockN.textContent = list.length; dockN.classList.toggle('zero', list.length === 0); }
    const dl = $h('#v46DockApList');
    if (dl) dl.innerHTML = top.length ? top.map(apItemHTML).join('') : '<li class="v46-empty" style="padding:14px 4px">대기 중인 결재가 없습니다.</li>';
    const sl = $h('#v46SheetApList');
    if (sl) sl.innerHTML = list.length ? list.slice(0, 6).map(apItemHTML).join('') : '<li class="v46-empty" style="padding:14px 4px">대기 중인 결재가 없습니다.</li>';
    const sn = $h('#v46SheetApN');
    if (sn) { sn.textContent = list.length; sn.classList.toggle('zero', list.length === 0); }
  }
  function renderContent() {
    const el = $h('#v46Content');
    if (!el) return;
    if (H.section === 'tasks') el.innerHTML = tasksHTML();
    else if (H.section === 'collab') el.innerHTML = collabHTML();
    else if (H.section === 'team') el.innerHTML = teamHTML();
    else if (H.section === 'approvals') el.innerHTML = approvalsHTML();
    else if (H.section === 'mac') el.innerHTML = macHTML();
    else el.innerHTML = '';
  }
  function renderAll() {
    try {
      renderHead(); renderNav(); renderChips(); renderContent(); renderDock();
      if (H.view === '3d') apply3dFilter(false);
    } catch (e) { console.error('[v46] render', e); }
  }
  let rafPending = false;
  function scheduleRender() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => { rafPending = false; renderAll(); });
  }

  /* ---------------------------------------------------------------- 보기 전환 (HUB ↔ 3D) */
  function applyViewClass() {
    document.body.classList.toggle('v46-hub', H.view === 'hub');
    document.body.classList.toggle('v46-3d', H.view === '3d');
    const root = $h('#v46');
    if (root) root.classList.toggle('hidden', H.view !== 'hub');
  }
  function setUrl() {
    try {
      const u = new URL(location.href);
      if (H.view === '3d') u.searchParams.set('view', '3d'); else u.searchParams.delete('view');
      history.replaceState(null, '', u.pathname + (u.search || '') + (u.hash || ''));
    } catch (e) {}
  }
  function ensure3D() {
    if (H.boot3d) return H.boot3d;
    if (typeof window.__officeBoot3D !== 'function') return Promise.resolve();
    H.boot3d = Promise.resolve().then(() => window.__officeBoot3D()).catch(e => { console.error('[v46] 3D boot', e); H.boot3d = null; });
    return H.boot3d;
  }
  async function go3d(floor) {
    H.view = '3d';
    applyViewClass(); setUrl();
    closeDockSheet();
    if (floor && typeof window.__officeApplyFloor === 'function') window.__officeApplyFloor(floor, false);
    await ensure3D();
    try { window.__officeApp?.office?.setPaused?.(false); window.__officeApp?.office?.resize?.(); } catch (e) {}
    apply3dFilter(false);
    renderAll();
  }
  function goHub(updateUrl = true) {
    H.view = 'hub';
    applyViewClass();
    if (updateUrl) setUrl();
    try { window.__officeApp?.office?.setPaused?.(true); } catch (e) {}
    renderAll();
  }
  function apply3dFilter(moveCamera) {
    const team = TEAMS.find(t => t.id === H.filter);
    const set = H.filter === 'all' ? null : new Set(team?.agents || []);
    $$h('#labels .olabel').forEach(el => el.classList.toggle('v46-dim', !!(set && !set.has(el.dataset.id))));
    if (moveCamera) {
      const map = { all: 'all', tech: '2f', ops: '1f', collab: '1f', rev: 'all' };
      const fl = map[H.filter] || 'all';
      try { if (window.__officeApp?.floor !== fl && typeof window.__officeApplyFloor === 'function') window.__officeApplyFloor(fl, false); } catch (e) {}
    }
  }
  function setFilter(f) {
    if (!TEAMS.some(t => t.id === f)) return;
    H.filter = f;
    // 결재함·내 맥에서 칩을 누르면 태스크로, 협업실에서 다른 칩을 누르면 태스크로 돌아온다(탭과 칩이 어긋나지 않게)
    if ((H.section === 'collab' && f !== 'collab') || !['tasks', 'team', 'collab'].includes(H.section)) H.section = 'tasks';
    renderAll();
    if (H.view === '3d') {
      apply3dFilter(true);
      const t = TEAMS.find(t => t.id === f);
      toastH(f === 'all' ? '팀 필터 전체 — 3D 표시를 모두 되돌렸습니다' : `${t.label} 필터 — 해당 팀을 3D에서 강조합니다`);
    }
  }
  function showSection(s) {
    if (s === '3d') { go3d(); return; }
    if (!['tasks', 'collab', 'team', 'approvals', 'mac'].includes(s)) return;
    if (H.view !== 'hub') { H.view = 'hub'; applyViewClass(); setUrl(); try { window.__officeApp?.office?.setPaused?.(true); } catch (e) {} }
    H.section = s;
    if (s === 'collab') H.filter = 'collab';   // 협업실 탭 = 협업실 팀 필터(칩과 탭이 어긋나지 않게)
    closeDockSheet();
    renderAll();
    try { window.scrollTo({ top: 0, behavior: 'auto' }); } catch (e) {}
  }

  /* ---------------------------------------------------------------- 조치 패널 대상 */
  function targetOf(t) {
    if (!t) return null;
    if (t.type === 'board') {
      const b = t.raw || {};
      return { type: 'board', id: b.id, title: b.title, who: b.who, at: b.at, note: b.note || '', kick: `업무 현황 · ${AREA_LABEL[b.area] || '기타'} · ${ST_LABEL[b.status] || '진행 중'}`, meta: [agentName(b.who), b.date, b.at].filter(Boolean).join(' · '), placeholder: '예: 이 건은 내일까지 마무리하고 결과만 남겨 주세요.' };
    }
    if (t.type === 'pipeline') {
      const it = t.raw || {};
      const p = data().pipeline || {};
      const stage = (p.stages || []).find(s => s.id === it.stage);
      return { type: 'pipeline', id: it.id, title: it.title, who: '', at: it.since, note: it.by ? `${it.by} 담당` : '', collection: 'pipeline', kick: `3단 결재 라인 · ${stage?.name || it.stage || ''}`, meta: [agentName(stage?.agent), it.since ? fmtDT(it.since) : ''].filter(Boolean).join(' · '), placeholder: '예: 승인 전에 숫자·단위만 한 번 더 대조해 주세요.' };
    }
    if (t.type === 'collab') {
      const i = t.raw || {};
      return { type: 'collab', id: i.id, title: i.title, who: i.from, at: i.at, note: i.summary || '', kick: `협업실 · 레몬 ↔ 뿌요 · ${CB_LABEL[i.status] || ''}`, meta: [`${agentName(i.from)} → ${agentName(i.to)}`, fmtDT(i.at)].filter(Boolean).join(' · '), placeholder: '예: 이 협업 건은 내일 아침에 다시 확인해 주세요.' };
    }
    return null;
  }

  /* ---------------------------------------------------------------- 메모 */
  function loadMemo() { try { return localStorage.getItem(MEMO_KEY) || ''; } catch (e) { return ''; } }
  function saveMemo(v) {
    try { localStorage.setItem(MEMO_KEY, v); } catch (e) {}
    const t = kstParts(Date.now());
    $$h('#v46MemoState').forEach(el => { el.textContent = `저장됨 ${p2(t.h)}:${p2(t.mi)} · 이 기기에만`; });
  }
  function onMemoInput(src) {
    const v = String(src.value || '').slice(0, 4000);
    saveMemo(v);
    ['#v46Memo', '#v46SheetMemo'].forEach(sel => { const el = $h(sel); if (el && el !== src) el.value = v; });
  }

  /* ---------------------------------------------------------------- 모바일 시트 (메모·결재) */
  function openDockSheet() {
    const bg = $h('#v46SheetBg'), sh = $h('#v46Sheet');
    if (!bg || !sh) return;
    renderDock();
    H.sheetOpen = true;
    bg.classList.remove('hidden'); sh.hidden = false;
    requestAnimationFrame(() => { bg.classList.add('open'); sh.classList.add('open'); });
    document.body.style.overflow = 'hidden';
  }
  function closeDockSheet() {
    const bg = $h('#v46SheetBg'), sh = $h('#v46Sheet');
    if (!bg || !sh || !H.sheetOpen) return;
    H.sheetOpen = false;
    bg.classList.remove('open'); sh.classList.remove('open');
    document.body.style.overflow = '';
    setTimeout(() => { bg.classList.add('hidden'); sh.hidden = true; }, 240);
  }

  /* ---------------------------------------------------------------- 협업 요청 */
  function cbAdd() {
    const inp = $h('#v46CbInput');
    const text = String(inp?.value || '').replace(/\s+/g, ' ').trim();
    if (text.length < 2) { toastH('요청 내용을 두 글자 이상 적어 주세요.'); inp?.focus(); return; }
    if (text.length > 160) { toastH('한 줄 요청은 160자까지입니다.'); return; }
    const c = window.__officeCollab;
    if (!c?.add) { toastH('협업실 기능을 아직 불러오지 못했습니다.'); return; }
    const before = c.queueN ? c.queueN() : 0;
    const hidden = $h('#cbInput');
    if (hidden) hidden.value = text;
    try { c.add(); } catch (e) {}
    const after = c.queueN ? c.queueN() : 0;
    if (after > before) { H.cbDraft = ''; toastH(`협업 요청을 대기열에 담았습니다 · 대기 ${after}건`); }
    else { toastH('담지 못했습니다 — 남길 수 없는 값(토큰·IP 등)이 있는지 확인해 주세요.'); }
    renderContent();
  }
  async function cbSend() {
    const c = window.__officeCollab;
    if (!c?.send) { toastH('협업실 기능을 아직 불러오지 못했습니다.'); return; }
    if (!c.queueN || !c.queueN()) { toastH('대기 중인 협업 요청이 없습니다.'); return; }
    await c.send();
    const msg = ($h('#cbMsg')?.textContent || '').trim();
    toastH(msg || '협업 요청을 보냈습니다');
    renderContent();
  }

  /* ---------------------------------------------------------------- DOM 만들기 */
  const NAV = [
    ['tasks', '태스크', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8 10.2l2.3 2.2 4.9-4.6M8 16.2h8"/></svg>'],
    ['collab', '협업실', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 5.5h11v7h-6l-3 2.5v-2.5h-2z"/><path d="M9.5 15.8h5.2l2.8 2.2v-2.2h3v-6.3h-3"/></svg>'],
    ['team', '팀', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8.5" r="3"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="16.6" cy="9.6" r="2.2"/><path d="M15.6 14.4c2.5.2 4.2 1.8 4.7 4.6"/></svg>'],
    ['3d', '3D 사무실', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5l8 4.5v8l-8 4.5-8-4.5V8z"/><path d="M4 8l8 4.5L20 8M12 12.5V20.5"/></svg>'],
    ['approvals', '결재함', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 13l2.5-7h11L20 13v5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18z"/><path d="M4 13h4.6l1.2 2.3h4.4L15.4 13H20"/></svg>'],
    ['mac', '내 맥', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="10.5" rx="2"/><path d="M2.5 18.5h19"/></svg>'],
  ];
  const LOGO_SVG = '<svg width="26" height="26" viewBox="0 0 40 40" aria-hidden="true"><ellipse cx="20" cy="24" rx="12" ry="10.5" fill="#A8C97A"/><ellipse cx="13" cy="10.5" rx="3.2" ry="7" fill="#A8C97A"/><ellipse cx="27" cy="10.5" rx="3.2" ry="7" fill="#A8C97A"/><circle cx="16" cy="23" r="1.8" fill="#241F1A"/><circle cx="24" cy="23" r="1.8" fill="#241F1A"/><path d="M18.5 27.5q1.5 1.4 3 0" stroke="#241F1A" stroke-width="1.4" fill="none" stroke-linecap="round"/></svg>';
  const REFRESH_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>';

  function buildShell() {
    const nav = NAV.map(([id, label, svg]) => `<button type="button" data-v46nav="${id}" aria-label="${id === 'team' ? '팀 (20명)' : label}">${svg}<span>${label}</span><i class="v46-nbadge" hidden></i></button>`).join('');
    const root = document.createElement('div');
    root.id = 'v46';
    root.className = 'v46';
    root.innerHTML = `
      <aside class="v46-rail" aria-label="에이전트 사무실 HUB 주 메뉴">
        <a class="v46-logo" href="#hub" data-v46nav="tasks" aria-label="HUB 태스크로">${LOGO_SVG}</a>
        <nav class="v46-nav" aria-label="주 메뉴">${nav}</nav>
        <div class="v46-rail-foot"></div>
      </aside>
      <div class="v46-body">
        <div class="v46-top">
          <div class="v46-head">
            <div class="v46-head-l">
              <h1 class="v46-title"><span class="v46-hubtag">HUB</span> 에이전트 사무실 <span class="v46-ver">v4.6</span><span class="v46-mobupd" id="v46MobUpd"></span></h1>
              <p class="v46-sub" id="v46Sub">상태 파일을 불러오는 중…</p>
            </div>
            <div class="v46-head-r">
              <div class="v46-vtoggle" role="tablist" aria-label="보기 전환">
                <button type="button" role="tab" data-v46view="hub" aria-selected="true" class="on">HUB</button>
                <button type="button" role="tab" data-v46view="3d" aria-selected="false">3D</button>
              </div>
              <button type="button" class="v46-ibtn v46-dockbtn" id="v46DockOpen" aria-label="메모·결재 열기">메모·결재 <span class="v46-nbadge" id="v46DockBadge" hidden>0</span></button>
              <button type="button" class="v46-ibtn" id="v46Refresh" aria-label="상태 새로고침" title="상태 새로고침">${REFRESH_SVG}</button>
              <div class="v46-clock"><b id="v46Clock">--:--</b><span id="v46Updated">불러오는 중</span></div>
            </div>
          </div>
          <div class="v46-chips" id="v46Chips" role="group" aria-label="팀 필터"></div>
        </div>
        <main class="v46-content" id="v46Content" tabindex="-1"></main>
      </div>
      <aside class="v46-dock" id="v46Dock" aria-label="메모 / 결재">
        <section class="v46-dockcard" aria-labelledby="v46DockApT">
          <div class="v46-dock-head"><h2 id="v46DockApT">결재 · 확인 필요</h2><span class="n" id="v46DockApN">0</span></div>
          <p class="v46-dock-sub">대표 확인이 필요한 안건 · 오래 기다린 순</p>
          <ul class="v46-aplist" id="v46DockApList"></ul>
          <button type="button" class="v46-dock-more" data-v46nav="approvals">결재함 전체 보기 →</button>
        </section>
        <section class="v46-dockcard" aria-labelledby="v46MemoT">
          <div class="v46-dock-head"><h2 id="v46MemoT">메모</h2><span class="v46-dock-sub" style="margin:0">이 기기에만</span></div>
          <textarea class="v46-memo" id="v46Memo" maxlength="4000" placeholder="짧은 메모를 적어 두세요. 이 브라우저에만 저장되고 밖으로 보내지 않습니다." aria-label="개인 메모 (이 기기에만 저장)"></textarea>
          <p class="v46-memo-foot"><span id="v46MemoState">자동 저장 · 이 기기에만</span><span>서버 전송 없음</span></p>
        </section>
        <p class="v46-dock-foot">공개용 일반화 데이터 · HUB v4.6 — 화면 표시 전용.<br>버튼은 기존 대기열(토큰 0)에만 쌓습니다.</p>
      </aside>`;
    document.body.appendChild(root);

    const bar = document.createElement('div');
    bar.id = 'v46Bar3d';
    bar.className = 'v46-bar3d';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', '3D 사무실 — HUB로 돌아가기와 팀 필터');
    bar.innerHTML = `<button type="button" class="v46-hubback" data-v46view="hub">← HUB</button><div class="v46-chips" id="v46Bar3dChips" role="group" aria-label="팀 필터"></div>`;
    document.body.appendChild(bar);

    const bg = document.createElement('div');
    bg.id = 'v46SheetBg'; bg.className = 'v46-sheet-bg hidden';
    document.body.appendChild(bg);
    const sh = document.createElement('section');
    sh.id = 'v46Sheet'; sh.className = 'v46-sheet'; sh.hidden = true;
    sh.setAttribute('role', 'dialog'); sh.setAttribute('aria-modal', 'true'); sh.setAttribute('aria-labelledby', 'v46SheetT');
    sh.innerHTML = `<div class="v46-sheet-grab" aria-hidden="true"></div>
      <div class="v46-sheet-head"><h2 id="v46SheetT">메모 · 결재</h2><button type="button" class="v46-sheet-close" id="v46SheetClose" aria-label="닫기">✕</button></div>
      <section class="v46-dockcard" aria-labelledby="v46SheetApT">
        <div class="v46-dock-head"><h2 id="v46SheetApT">결재 · 확인 필요</h2><span class="n" id="v46SheetApN">0</span></div>
        <p class="v46-dock-sub">대표 확인이 필요한 안건 · 오래 기다린 순</p>
        <ul class="v46-aplist" id="v46SheetApList"></ul>
      </section>
      <section class="v46-dockcard" aria-labelledby="v46SheetMemoT">
        <div class="v46-dock-head"><h2 id="v46SheetMemoT">메모</h2><span class="v46-dock-sub" style="margin:0">이 기기에만</span></div>
        <textarea class="v46-memo" id="v46SheetMemo" maxlength="4000" placeholder="짧은 메모를 적어 두세요. 이 브라우저에만 저장되고 밖으로 보내지 않습니다." aria-label="개인 메모 (이 기기에만 저장)"></textarea>
        <p class="v46-memo-foot"><span id="v46MemoState">자동 저장 · 이 기기에만</span><span>서버 전송 없음</span></p>
      </section>`;
    document.body.appendChild(sh);

    const memo = loadMemo();
    const m1 = $h('#v46Memo'), m2 = $h('#v46SheetMemo');
    if (m1) m1.value = memo;
    if (m2) m2.value = memo;
  }

  /* ---------------------------------------------------------------- 이벤트 */
  function wire() {
    document.addEventListener('click', e => {
      const t = e.target;
      if (!t || !t.closest) return;
      const nav = t.closest('[data-v46nav]');
      if (nav) { e.preventDefault(); showSection(nav.dataset.v46nav); return; }
      const vw = t.closest('[data-v46view]');
      if (vw) { e.preventDefault(); if (vw.dataset.v46view === '3d') go3d(); else goHub(); return; }
      const chip = t.closest('[data-v46chip]');
      if (chip) { e.preventDefault(); setFilter(chip.dataset.v46chip); return; }
      const sn = t.closest('[data-v46snooze]');
      if (sn) {
        e.preventDefault();
        const task = H.taskIndex.get(sn.dataset.v46key);
        const target = targetOf(task);
        if (!target) { toastH('항목 정보를 찾지 못했습니다'); return; }
        const it = window.__officeQueue?.snooze?.(target, sn.dataset.v46snooze);
        if (it) toastH(`미루기 대기에 담았습니다 — ${it.label} ${it.until_text}까지 · 아래 [한 번에 반영] 전에는 아무것도 바뀌지 않습니다`);
        else toastH('미루기 대기에 담지 못했습니다');
        return;
      }
      const un = t.closest('[data-v46unsnooze]');
      if (un) { e.preventDefault(); window.__officeQueue?.removeItem?.(un.dataset.v46unsnooze); toastH('미루기를 취소했습니다'); return; }
      const op = t.closest('[data-v46open]');
      if (op) {
        e.preventDefault();
        const task = H.taskIndex.get(op.dataset.v46open);
        const target = targetOf(task);
        if (!target) { toastH('항목 정보를 찾지 못했습니다'); return; }
        if (typeof window.__officeWorkbench?.openTarget === 'function') window.__officeWorkbench.openTarget(target);
        else toastH('조치 패널을 아직 불러오지 못했습니다');
        return;
      }
      const ack = t.closest('[data-v46ack]');
      if (ack) { e.preventDefault(); if (typeof window.__officeAck === 'function') window.__officeAck(ack.dataset.v46ack); return; }
      const ag = t.closest('[data-v46agent]');
      if (ag) { e.preventDefault(); if (typeof window.__officeOpenAgent === 'function') window.__officeOpenAgent(ag.dataset.v46agent); return; }
      const more = t.closest('[data-v46more]');
      if (more) {
        e.preventDefault();
        if (more.dataset.v46more === 'wait') H.waitOpen = !H.waitOpen;
        if (more.dataset.v46more === 'appr') H.apprOpen = !H.apprOpen;
        renderContent(); return;
      }
      const d3 = t.closest('[data-v463d]');
      if (d3) { e.preventDefault(); go3d(d3.dataset.v463d || '1f'); return; }
      if (t.closest('#v46DockOpen')) { e.preventDefault(); openDockSheet(); return; }
      if (t.closest('#v46SheetBg') || t.closest('#v46SheetClose')) { e.preventDefault(); closeDockSheet(); return; }
      if (t.closest('#v46Refresh')) { e.preventDefault(); try { window.__officeReload?.(true); window.__officeCollab?.reload?.(false); } catch (err) {} return; }
      if (t.closest('[data-v46cbadd]')) { e.preventDefault(); cbAdd(); return; }
      const sb = t.closest('[data-v46cbsend]');
      if (sb) { e.preventDefault(); cbSend(); return; }
    }, false);

    document.addEventListener('submit', e => {
      if (e.target && e.target.id === 'v46CbForm') { e.preventDefault(); cbAdd(); }
    });

    document.addEventListener('input', e => {
      const t = e.target;
      if (!t) return;
      if (t.id === 'v46Memo' || t.id === 'v46SheetMemo') onMemoInput(t);
      else if (t.id === 'v46CbInput') H.cbDraft = t.value;
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && H.sheetOpen) { e.stopPropagation(); closeDockSheet(); }
    }, true);

    window.addEventListener('hashchange', () => {
      const hash = (location.hash || '').replace('#', '');
      if (['1f', '2f', 'all'].includes(hash) && H.view !== '3d') go3d(hash);
    });
  }

  /* ---------------------------------------------------------------- 시작 */
  function init() {
    buildShell();
    wire();
    document.documentElement.classList.remove('v46-pre');
    const q = new URLSearchParams(location.search);
    const hash = (location.hash || '').replace('#', '');
    const start3d = q.get('view') === '3d' || ['1f', '2f', 'all'].includes(hash);
    H.view = start3d ? '3d' : 'hub';
    window.__officeV46 = Object.assign(window.__officeV46 || {}, {
      defer3D: true, ready: true, state: H,
      onData: () => scheduleRender(),
      onQueue: () => scheduleRender(),
      showSection, go3d, goHub, setFilter,
      render: renderAll,
    });
    applyViewClass();
    renderAll();
    if (start3d) go3d(); else setUrl();
    setInterval(() => { const c = $h('#v46Clock'); if (c) c.textContent = clockNowKST(); }, 15000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
