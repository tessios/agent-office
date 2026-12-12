/* ============================================================================
   ?scene=25 — 2.5D 하이브리드 사무실 (1F 10자리 · 19명)
   ----------------------------------------------------------------------------
   배경: 일러스트 1장 + 깊이장(깊이 PNG) — 전체 화면 쿼드, 시차(DIBR 2패스)·밤 색보정
   캐릭터: v3.9의 3D 동물 메쉬(chars3d.js) 19마리. 배치는 실측 아핀(잔차 3.8px)으로
           이미지 픽셀에 직접 잡고, 앙각 41.0°만큼 뒤로 눕혀 정투영으로 그린다
           (그림의 시점과 같은 각도라 머리 위가 살짝 보인다).
   가림: 캐릭터 프래그먼트마다 깊이장을 읽어, 발밑 깊이보다 가까운 배경 픽셀이면 discard.
        캐릭터끼리는 발밑 화면 y 순서(먼 것부터) + clearDepth로 정확히 정렬.
   이동: 월드 격자 A* (책상 통과 금지). 걷기/앉기/대기/퇴근은 office-status.json 상태로만.
   기본 화면(?query 없음)은 v3.9 그대로 — 이 파일은 ?scene=25 일 때만 import 된다.
============================================================================ */
import * as THREE from 'three';
import { makeAnimal, canonAgent } from './chars3d.js';

const ASSET_DIR = 'assets/scene/office_v25';
const CHAR_H_PX = 152;          // 목표 화면 키(px, 1672 폭 기준, 사자 기준)
const KPAR = 0.022;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
const hash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); };

function loadImage(src) {
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error('image load failed: ' + src));
    i.src = src;
  });
}

/* ---------------------------------------------------------------- 배경 셰이더 */
const VS_QUAD = `out vec2 vUv;
void main(){ vUv = position.xy*0.5+0.5; gl_Position = vec4(position.xy,0.0,1.0); }`;

const FS_BG = `precision highp float;
in vec2 vUv; out vec4 outColor;
uniform sampler2D uColor, uDepth;
uniform vec2 uCam, uScale, uPan;
uniform float kPar, uNight;
void main(){
  vec2 base = (vec2(vUv.x, 1.0 - vUv.y) - 0.5) * uScale + 0.5 + uPan;
  vec2 dir = uCam * kPar;
  float d  = texture(uDepth, clamp(base,0.002,0.998)).r;
  vec2 uv  = base + dir * (1.0 - d) * 2.0;
  float d2 = texture(uDepth, clamp(uv,0.001,0.999)).r;
  uv = base + dir * (1.0 - d2) * 2.0;
  vec3 c = texture(uColor, clamp(uv,0.001,0.999)).rgb;
  vec3 night = c*vec3(0.42,0.47,0.68) + vec3(0.03,0.04,0.10);
  night += vec3(0.10,0.07,0.03) * smoothstep(0.6,0.2,d);
  c = mix(c, night, uNight);
  outColor = vec4(c,1.0);
}`;

const OC_INJECT = `
  #include <dithering_fragment>
  if (uOcc > 0.5) {
    vec2 suv = (vec2(gl_FragCoord.x/uRes.x, 1.0 - gl_FragCoord.y/uRes.y) - 0.5) * uFit.xy + 0.5 + uFit.zw;
    suv += uPar * (1.0 - uFoot) * 2.0;
    float bg = texture2D(uDepthTex, clamp(suv, 0.002, 0.998)).r;
    if (bg + 0.006 < uFoot) discard;
  }`;

const OC_DECL = `uniform sampler2D uDepthTex; uniform vec2 uRes; uniform vec4 uFit; uniform vec2 uPar;
uniform float uOcc; uniform float uFoot;
`;

export async function initOffice({ canvas, wrap, onSelect }) {
  const sceneJson = await (await fetch(`${ASSET_DIR}/scene.json?t=` + Date.now(), { cache: 'no-store' })).json();
  const M = sceneJson.calib.M, B = sceneJson.calib.b, KT = sceneJson.calib.k_vert;
  const ELEV = sceneJson.calib.elev_deg * Math.PI / 180;
  const RAMP = sceneJson.ramp;
  let W = sceneJson.size.w, H = sceneJson.size.h;

  const proj = (x, z, h = 0) => [M[0][0] * x + M[0][1] * z + B[0], M[1][0] * x + M[1][1] * z + B[1] - h * KT];
  const depthAtV = (v) => clamp(RAMP.a * v + RAMP.b, 0.01, 0.995);

  /* ---------- 렌더러 · 카메라 ---------- */
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.autoClear = false;
  const dprCap = () => (Math.min(window.innerWidth, wrap.clientWidth) < 700 ? 1.6 : 2);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap()));

  const camPx = new THREE.OrthographicCamera(0, W, H, 0, 1, 4000);
  camPx.position.set(0, 0, 1000);
  camPx.lookAt(0, 0, 0);

  const bgScene = new THREE.Scene();
  const bgCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
  bgCam.position.set(0, 0, 5);
  const chScene = new THREE.Scene();
  // 그림에 그려진 조명과 같은 방향 — 해는 왼쪽 위, 그림자는 오른쪽 아래로 진다
  chScene.add(new THREE.HemisphereLight('#FFF7E6', '#A79680', 0.62));
  chScene.add(new THREE.AmbientLight('#FFF3DF', 0.18));
  const sun = new THREE.DirectionalLight('#FFF1CE', 2.05);
  sun.position.set(-0.55, 0.62, 0.56);
  chScene.add(sun);
  const fill = new THREE.DirectionalLight('#EAF1FF', 0.30);
  fill.position.set(0.7, 0.35, 0.6);
  chScene.add(fill);

  // CONTENT_W: 19명이 실제로 서 있는 가로 범위(이미지 폭 대비). 이 폭이 다 보이도록 기본 배율을 잡는다.
  const CONTENT_W = 0.70;
  const F = { sx: 1, sy: 1, vw: 1, vh: 1, panX: 0, maxPan: 0, zoom: 1, userZoom: 1 };
  const state = {
    t: 0, night: 0, nightTarget: 0, paused: false, parallax: true,
    cam: new THREE.Vector2(0, 0), camTarget: new THREE.Vector2(0, 0),
    autoCam: true, selected: null, floor: 'all', fps: 0, ready: false, weather: null,
  };

  /* ---------- 자산 ---------- */
  const [colorImg, depthImg] = await Promise.all([
    loadImage(`${ASSET_DIR}/color.jpg`),
    loadImage(`${ASSET_DIR}/depth.png`),
  ]);
  W = colorImg.width; H = colorImg.height;

  const colorTex = new THREE.Texture(colorImg);
  colorTex.colorSpace = THREE.SRGBColorSpace;
  colorTex.flipY = false;
  colorTex.minFilter = THREE.LinearFilter;
  colorTex.magFilter = THREE.LinearFilter;
  colorTex.generateMipmaps = false;
  colorTex.needsUpdate = true;

  const depthTex = new THREE.Texture(depthImg);
  depthTex.colorSpace = THREE.NoColorSpace;
  depthTex.flipY = false;
  depthTex.minFilter = THREE.LinearFilter;
  depthTex.magFilter = THREE.LinearFilter;
  depthTex.generateMipmaps = false;
  depthTex.needsUpdate = true;

  // 깊이 픽셀을 JS에서도 읽는다 (클릭·라벨 가림 판정용)
  const dCanvas = document.createElement('canvas');
  dCanvas.width = W; dCanvas.height = H;
  const dCtx = dCanvas.getContext('2d', { willReadFrequently: true });
  dCtx.drawImage(depthImg, 0, 0);
  const dData = dCtx.getImageData(0, 0, W, H).data;
  const depthAtPx = (u, v) => {
    const x = clamp(Math.round(u), 0, W - 1), y = clamp(Math.round(v), 0, H - 1);
    return dData[(y * W + x) * 4] / 255;
  };

  const bgUniforms = {
    uColor: { value: colorTex }, uDepth: { value: depthTex },
    uCam: { value: new THREE.Vector2() }, uScale: { value: new THREE.Vector2(1, 1) },
    uPan: { value: new THREE.Vector2() }, kPar: { value: KPAR }, uNight: { value: 0 },
  };
  const bgQuad = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({ vertexShader: VS_QUAD, fragmentShader: FS_BG, uniforms: bgUniforms, depthTest: false, depthWrite: false, glslVersion: THREE.GLSL3 }),
  );
  bgQuad.frustumCulled = false;
  bgScene.add(bgQuad);

  /* ---------- 가림 주입 ---------- */
  const ocU = {
    uDepthTex: { value: depthTex },
    uRes: { value: new THREE.Vector2(1, 1) },
    uFit: { value: new THREE.Vector4(1, 1, 0, 0) },
    uPar: { value: new THREE.Vector2() },
    uOcc: { value: 1 },
  };
  function patchOcclusion(mat, footU) {
    mat.userData.foot = footU;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uDepthTex = ocU.uDepthTex;
      sh.uniforms.uRes = ocU.uRes;
      sh.uniforms.uFit = ocU.uFit;
      sh.uniforms.uPar = ocU.uPar;
      sh.uniforms.uOcc = ocU.uOcc;
      sh.uniforms.uFoot = footU;
      sh.fragmentShader = OC_DECL + sh.fragmentShader.replace('#include <dithering_fragment>', OC_INJECT);
    };
    mat.needsUpdate = true;
    return mat;
  }

  /* ---------- 좌석 ---------- */
  const seats = sceneJson.seats.map((s, i) => Object.assign({ index: i, taken: null }, s));
  const deskSeats = seats.filter((s) => s.kind === 'desk');
  const meetSeats = seats.filter((s) => s.kind === 'meeting');
  const sofaSeats = seats.filter((s) => s.kind === 'sofa');

  /* ---------- 이동 격자 ---------- */
  const nav = sceneJson.nav;
  const walkBits = (() => {
    const bin = atob(nav.walk_b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const w = new Uint8Array(nav.cols * nav.rows);
    for (let i = 0; i < w.length; i++) w[i] = (bytes[i >> 3] >> (7 - (i & 7))) & 1;
    return w;
  })();
  const cellOf = (x, z) => [clamp(Math.floor((x - nav.x0) / nav.cell), 0, nav.cols - 1),
                            clamp(Math.floor((z - nav.z0) / nav.cell), 0, nav.rows - 1)];
  const isFree = (c, r) => c >= 0 && r >= 0 && c < nav.cols && r < nav.rows && !!walkBits[r * nav.cols + c];
  function nearestFree(x, z) {
    const [c0, r0] = cellOf(x, z);
    if (isFree(c0, r0)) return [c0, r0];
    for (let rad = 1; rad < 22; rad++) {
      for (let dr = -rad; dr <= rad; dr++) for (let dc = -rad; dc <= rad; dc++) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) !== rad) continue;
        if (isFree(c0 + dc, r0 + dr)) return [c0 + dc, r0 + dr];
      }
    }
    return null;
  }
  function astar(sx, sz, tx, tz) {
    const s = nearestFree(sx, sz), g = nearestFree(tx, tz);
    if (!s || !g) return null;
    const cols = nav.cols, rows = nav.rows;
    const idx = (c, r) => r * cols + c;
    const open = [idx(s[0], s[1])];
    const gS = new Float32Array(cols * rows).fill(Infinity);
    const fS = new Float32Array(cols * rows).fill(Infinity);
    const came = new Int32Array(cols * rows).fill(-1);
    const closed = new Uint8Array(cols * rows);
    gS[open[0]] = 0;
    const h = (c, r) => Math.max(Math.abs(c - g[0]), Math.abs(r - g[1]));
    fS[open[0]] = h(s[0], s[1]);
    let guard = 0;
    while (open.length && guard++ < 12000) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (fS[open[i]] < fS[open[bi]]) bi = i;
      const cur = open.splice(bi, 1)[0];
      const cc = cur % cols, cr = (cur - cc) / cols;
      if (cc === g[0] && cr === g[1]) {
        const path = [];
        let n = cur;
        while (n !== -1) { const x = n % cols, z = (n - x) / cols; path.push([nav.x0 + (x + 0.5) * nav.cell, nav.z0 + (z + 0.5) * nav.cell]); n = came[n]; }
        return path.reverse();
      }
      closed[cur] = 1;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const nc = cc + dc, nr = cr + dr;
        if (!isFree(nc, nr)) continue;
        if (dr && dc && (!isFree(cc + dc, cr) || !isFree(cc, cr + dr))) continue;
        const ni = idx(nc, nr);
        if (closed[ni]) continue;
        const ng = gS[cur] + (dr && dc ? 1.4142 : 1);
        if (ng < gS[ni] - 1e-6) {
          came[ni] = cur; gS[ni] = ng; fS[ni] = ng + h(nc, nr) * 1.4;
          if (!open.includes(ni)) open.push(ni);
        }
      }
    }
    return null;
  }

  /* ---------- 캐릭터 ---------- */
  const SCALE = CHAR_H_PX / (1.45 * Math.cos(ELEV));   // 1.45 = 표준 종(사자·고양이)의 머리끝 높이
  const agents = new Map();
  const roots = [];

  function createAgent(id) {
    const ch = makeAnimal(id);
    // 발밑·머리끝을 모델에서 직접 잰다 (종마다 키가 다르므로)
    const box = new THREE.Box3();
    for (const c of ch.root.children) if (c !== ch.blob) box.expandByObject(c);
    const footY = box.min.y, topY = box.max.y;
    ch.root.rotation.order = 'YXZ';
    ch.root.rotation.x = -ELEV;
    ch.root.scale.setScalar(SCALE);
    const footU = { value: 0.5 };
    const mats = [];
    ch.root.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      o.castShadow = false; o.receiveShadow = false;
      const list = Array.isArray(o.material) ? o.material : [o.material];
      const cloned = list.map((m) => patchOcclusion(m.clone(), footU));
      o.material = Array.isArray(o.material) ? cloned : cloned[0];
      mats.push(...cloned);
    });
    // 발밑 그림자 — 모델의 접지면에 눕힌 원판 (41° 시점이라 화면에서 1:0.66 타원)
    ch.blob.material = ch.blob.material.clone();
    ch.blob.scale.set(1.15, 1.15, 1);
    ch.blob.renderOrder = 0;
    // 선택 링
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.40, 0.54, 26),
      new THREE.MeshBasicMaterial({ color: '#2F62C4', transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    ring.visible = false;
    ch.root.add(ring);

    const a = {
      id, ch, ring, mats, footU, footY,
      hPx: (topY - footY) * SCALE * Math.cos(ELEV),
      liftPx: (topY - footY) * SCALE * Math.cos(ELEV) + 14,
      x: 0, z: 0, yaw: 0, path: null, wp: 0, approach: null,
      state: 'idle', mode: 'desk', seat: null, home: null, rec: null,
      t: Math.random() * 10, phase: Math.random() * 6.28, walkPhase: 0, alpha: 1,
      pose: { legL: 0, legR: 0, armL: 0, armR: 0, y: 0, tilt: 0, roll: 0, sit: 0 },
      lastPlanned: '',
    };
    ch.root.userData.agent = a;
    agents.set(id, a);
    roots.push(ch.root);
    chScene.add(ch.root);
    return a;
  }

  const LOUNGE = [[-3.15, 4.3], [-2.75, 3.4], [-3.05, 5.5], [-2.6, 6.6], [-2.3, 2.7], [-3.3, 2.9]];
  function assignHomes(list) {
    const oneF = list.filter((r) => (r.floor || '1f') === '1f');
    const twoF = list.filter((r) => r.floor === '2f');
    oneF.forEach((rec, i) => { const a = agents.get(rec.id); if (a) a.home = deskSeats[i % deskSeats.length]; });
    // 2F 9명: 회의 테이블 6 + 소파 3 (한 층에 다 앉을 자리를 만든다)
    twoF.forEach((rec, i) => {
      const a = agents.get(rec.id);
      if (!a) return;
      a.home = i < meetSeats.length ? meetSeats[i] : sofaSeats[(i - meetSeats.length) % sofaSeats.length];
    });
  }

  /* ---------- 상태 → 목표 ---------- */
  function releaseSeat(a) {
    // 책상 자리는 그 직원의 예약으로 남긴다(일이 끝나도 자기 자리로 돌아온다)
    if (a.seat && a.seat.taken === a.id && a.seat !== a.deskSeat) a.seat.taken = null;
    a.seat = null;
  }
  function takeSeat(seat, a, pool) {
    if (!seat.taken || seat.taken === a.id) { seat.taken = a.id; return seat; }
    const free = pool.find((s) => !s.taken);
    if (free) { free.taken = a.id; return free; }
    return null;
  }
  function goTo(a, tx, tz) {
    const p = astar(a.x, a.z, tx, tz);
    a.path = p && p.length ? p : [[tx, tz]];
    a.wp = 0;
  }
  function ensureDesk(a) {
    if (a.deskSeat) return a.deskSeat;
    const free = deskSeats.find((s) => !s.taken || s.taken === a.id);
    if (!free) return null;
    free.taken = a.id;
    a.deskSeat = free;
    return free;
  }
  const MEET_C = [-4.76, -0.58];
  function plan(a, rec) {
    const st = rec.state || 'idle';
    a.state = st;
    let seat = null, target = null, key = '';
    if (st === 'working') {
      a.mode = 'desk';
      const desk = ensureDesk(a) || meetSeats.find((s) => !s.taken);
      if (desk) {
        seat = desk;
        key = `work|${desk.key}`;
        target = [desk.pos[0], desk.pos[1] + 0.95];
      }
    } else if (st === 'awaiting' || st === 'handoff') {
      a.mode = 'stand';
      const desk = a.deskSeat;
      if (desk) {
        key = `${st}|${desk.key}`;
        target = [desk.pos[0] + 0.55, desk.pos[1] + 1.5];     // 제 책상 옆에 서서 손을 든다
      } else {
        key = `${st}|meet`;
        target = [MEET_C[0] + 2.1, MEET_C[1] + 1.8];
      }
    } else if (st === 'offline') {
      a.mode = 'door';
      key = 'offline';
      target = [-6.7, 0.1];
    } else {
      a.mode = 'rest';
      const sofa = sofaSeats.find((s) => !s.taken || s.taken === a.id);
      if (sofa) {
        seat = sofa;
        key = `rest|${sofa.key}`;
        target = [sofa.pos[0], sofa.pos[1] + 0.9];
      } else {
        const spot = LOUNGE[hash(a.id) % LOUNGE.length];
        key = `lounge|${spot[0]},${spot[1]}`;
        target = [spot[0], spot[1]];
      }
    }
    if (key === a.lastPlanned) return;
    a.lastPlanned = key;
    releaseSeat(a);
    if (seat) {
      seat.taken = a.id;
      a.seat = seat;
      a.approach = { x: seat.pos[0], z: seat.pos[1] };
      goTo(a, seat.pos[0], seat.pos[1] + 0.9);
      return;
    }
    a.approach = null;
    if (target) goTo(a, target[0], target[1]);
  }

  /* ---------- 데이터 ---------- */
  let synced = false;
  function setData(list) {
    let idx = agents.size;
    for (const rec of list) {
      let a = agents.get(rec.id);
      if (!a) {
        a = createAgent(rec.id);
        // 첫 프레임부터 제자리에 서 있게 한다 (부팅 때 19명이 한꺼번에 몰려 걷지 않도록)
        const hint = deskSeats[idx % deskSeats.length];
        a.x = hint.pos[0];
        a.z = hint.pos[1];
        a.yaw = 0;
        idx++;
      }
      a.rec = rec;
    }
    if (!synced) { assignHomes(list); synced = true; }
    for (const rec of list) {
      const a = agents.get(rec.id);
      if (a) plan(a, rec);
    }
    if (onFrame) onFrame();
  }

  /* ---------- 이동·자세 ---------- */
  function shiftFor(depth) {
    if (!state.parallax) return { x: 0, y: 0 };
    return {
      x: state.cam.x * KPAR * (1 - depth) * 2 * W,
      y: -state.cam.y * KPAR * (1 - depth) * 2 * H,
    };
  }

  function update(dt) {
    for (const a of agents.values()) {
      a.t += dt;
      const ch = a.ch;
      let moving = false;
      if (a.path && a.wp < a.path.length) {
        const [tx, tz] = a.path[a.wp];
        const dx = tx - a.x, dz = tz - a.z;
        const d = Math.hypot(dx, dz);
        const spd = a.state === 'offline' ? 1.8 : 1.3;
        const step = spd * dt;
        if (d <= Math.max(step, 0.08)) {
          a.x = tx; a.z = tz; a.wp++;
          if (a.wp >= a.path.length) a.path = null;
        } else {
          a.x += (dx / d) * step; a.z += (dz / d) * step;
          const want = Math.atan2(dx, dz);
          const diff = ((want - a.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
          a.yaw += diff * Math.min(1, dt * 9);
          moving = true;
          a.walkPhase += step * 7.4;
        }
      }
      // 좌석 마지막 접근 (책상·소파 안쪽은 격자로 못 들어가므로 직선)
      if (!a.path && a.approach && a.seat) {
        const sx = a.approach.x - a.x, sz = a.approach.z - a.z;
        const sd = Math.hypot(sx, sz);
        if (sd > 0.05) {
          const st = Math.min(sd, 1.15 * dt);
          a.x += (sx / sd) * st; a.z += (sz / sd) * st;
          moving = true; a.walkPhase += st * 7.4;
        } else { a.x = a.approach.x; a.z = a.approach.z; a.approach = null; }
      }

      const atSeat = !a.path && !a.approach && !!a.seat;
      const atStand = !a.path && !a.approach && !a.seat;
      const p = a.pose;
      let tLegL = 0, tLegR = 0, tArmL = 0, tArmR = 0, tY = 0, tSit = 0, tTilt = 0, tRoll = 0;

      if (moving) {
        tLegL = Math.sin(a.walkPhase) * 0.62; tLegR = -tLegL;
        tArmL = -Math.sin(a.walkPhase) * 0.4; tArmR = -tArmL;
        tY = Math.abs(Math.sin(a.walkPhase)) * 0.035;
        tTilt = Math.sin(a.walkPhase * 0.5) * 0.03;
      } else if (atSeat && a.state === 'working') {
        tSit = 1;
        tLegL = -1.45; tLegR = -1.45;
        tArmL = -1.15 + Math.sin(a.t * 13) * 0.13;
        tArmR = -1.15 + Math.cos(a.t * 11) * 0.13;
        tY = Math.sin(a.t * 2.4) * 0.008;
        tTilt = -0.06;
      } else if (atSeat) {
        tSit = 1;
        tLegL = -1.45; tLegR = -1.45;
        const sip = (a.t % 7) > 5.2;
        tArmL = sip ? -1.5 : -0.5;
        tArmR = -0.3;
        tY = Math.sin(a.t * 1.6) * 0.01;
        tTilt = 0.04;
      } else if (atStand && (a.state === 'awaiting' || a.state === 'handoff')) {
        const w = a.t + a.phase;
        const cyc = w % 5.2;
        const k = cyc < 2.2 ? Math.sin((cyc / 2.2) * Math.PI) : 0;
        if (a.state === 'awaiting') {
          tArmR = -0.14 - 2.28 * k + Math.sin(w * 2.4) * 0.04 * k;
          tArmL = -0.12 + Math.sin(w * 1.3) * 0.03;
          tRoll = Math.sin(w * 1.05) * 0.018 + (k ? Math.sin(cyc * 3.1) * 0.075 : 0);
          tTilt = -0.02 + Math.sin(w * 0.83) * 0.025;
        } else {
          tArmR = -1.5 + Math.sin(w * 2.1) * 0.09;
          tArmL = -0.42;
          tRoll = Math.sin(w * 0.9) * 0.045;
          tTilt = 0.055;
        }
      }
      p.legL = damp(p.legL, tLegL, 12, dt);
      p.legR = damp(p.legR, tLegR, 12, dt);
      p.armL = damp(p.armL, tArmL, 12, dt);
      p.armR = damp(p.armR, tArmR, 12, dt);
      p.y = damp(p.y, tY, 12, dt);
      p.tilt = damp(p.tilt, tTilt, 8, dt);
      p.roll = damp(p.roll, tRoll, 7, dt);
      p.sit = damp(p.sit, tSit, 10, dt);
      ch.legL.rotation.x = p.legL;
      ch.legR.rotation.x = p.legR;
      ch.armL.rotation.x = p.armL;
      ch.armR.rotation.x = p.armR;
      ch.rig.rotation.x = p.tilt;
      ch.rig.rotation.z = p.roll;

      if (!moving) {
        let want = a.yaw;
        if (a.seat) want = a.seat.kind === 'desk' ? 0 : a.seat.yaw;
        else if (a.state === 'awaiting' || a.state === 'handoff') want = 0;
        else if (a.state === 'offline') want = -Math.PI / 2;
        const diff = ((want - a.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        a.yaw += diff * Math.min(1, dt * 4.5);
      }
      a.alpha = (a.state === 'offline' && a.x < -6.4) ? damp(a.alpha, 0, 3.2, dt) : damp(a.alpha, 1, 6, dt);

      const blink = Math.sin(a.t * 0.7 + a.phase) > 0.985 ? 0.12 : 1;
      if (ch.eyes) ch.eyes.scale.y = damp(ch.eyes.scale.y, blink, 22, dt);

      const flagOn = a.state === 'awaiting' || a.state === 'handoff';
      const cycA = (a.t + a.phase) % 5.2;
      const gesturing = a.state === 'awaiting' ? cycA < 2.2 : a.state === 'handoff';
      ch.flag.visible = flagOn && gesturing && a.alpha > 0.3;
      if (flagOn) {
        ch.flag.rotation.x = -ch.armR.rotation.x * 0.92;
        ch.flag.rotation.z = Math.sin(a.t * 2.1) * 0.06;
        ch.flag.children[1].material.color.set(a.state === 'handoff' ? '#C2453C' : '#E0A62E');
      }
      const restSit = atSeat && (a.seat.kind === 'sofa' || a.seat.kind === 'meeting') && a.state === 'idle';
      ch.mug.visible = !!restSit;
      if (restSit) { ch.mug.position.set(-0.3, 0.62 + p.y, 0.16); ch.mug.rotation.x = -0.2; }

      // 월드 → 이미지 픽셀
      const [u, v] = proj(a.x, a.z, 0);
      const sink = p.sit * 0.16;   // 앉은 자세: 살짝만 내린다(발은 접지, 다리는 책상 뒤로 숨는다)
      const vBody = v + sink * KT;
      const depth = depthAtV(v);
      const sh = shiftFor(depth);
      ch.root.position.set(u + sh.x,
        H - vBody + sh.y + p.y * SCALE * Math.cos(ELEV) * 0.5 - a.footY * SCALE * Math.cos(ELEV), 0);
      ch.root.rotation.y = a.yaw;
      ch.root.scale.setScalar(SCALE * clamp(a.alpha, 0, 1));
      ch.root.visible = a.alpha > 0.05;
      ch.root.userData.want = ch.root.visible;
      ch.root.userData.u = u;
      ch.root.userData.v = v;
      ch.root.userData.depth = depth;
      a.footU.value = depth;
      if (state.selected === a.id) {
        a.ring.visible = true;
        a.ring.material.opacity = 0.55 + Math.sin(performance.now() / 300) * 0.2;
      } else a.ring.visible = false;
    }
  }

  /* ---------- 그리기 ---------- */
  function layout() {
    const cw = canvas.width, chh = canvas.height;
    if (!cw || !chh || !canvas.clientWidth || !canvas.clientHeight) return;
    const imgA = W / H, canA = cw / chh;
    F.sx = Math.min(1, canA / imgA);
    F.sy = Math.min(1, imgA / canA);
    // 기본 배율: 직원이 서 있는 폭이 한 화면에 들어오게. 세로 여백은 일러스트의 크림색과 같다.
    const fitZ = clamp(F.sx / CONTENT_W, 0.60, 1) * F.sx / F.sx;
    F.zoom = clamp(fitZ * F.userZoom, 0.45, 3.2);
    F.vw = F.sx / F.zoom;
    F.vh = F.sy / F.zoom;
    F.maxPan = Math.max(0, (1 - F.vw) / 2);
    F.panX = clamp(state.cam.x * F.maxPan, -F.maxPan, F.maxPan);
    const cx = W * (0.5 + F.panX), cy = H * 0.5;
    camPx.left = cx - W * F.vw / 2;
    camPx.right = cx + W * F.vw / 2;
    camPx.top = H - (cy - H * F.vh / 2);
    camPx.bottom = H - (cy + H * F.vh / 2);
    camPx.updateProjectionMatrix();

    ocU.uRes.value.set(cw, chh);
    ocU.uFit.value.set(F.vw, F.vh, F.panX, 0);
    ocU.uPar.value.set(state.cam.x * KPAR * F.vw, -state.cam.y * KPAR * F.vh);
    bgUniforms.uScale.value.set(F.vw, F.vh);
    bgUniforms.uPan.value.set(F.panX, 0);
    bgUniforms.uCam.value.set(state.cam.x, state.cam.y);
    bgUniforms.uNight.value = state.night;
  }

  const sorted = [];
  function render() { renderTo(null); }
  function renderTo(target) {
    layout();
    renderer.setRenderTarget(target || null);
    renderer.setClearColor(0xece7dc, 1);
    renderer.clear();
    renderer.render(bgScene, bgCam);
    sorted.length = 0;
    for (const r of roots) if (r.visible) sorted.push(r);
    sorted.sort((p, q) => (q.userData.depth || 0) - (p.userData.depth || 0));  // 먼 것부터
    for (const r of roots) r.visible = false;
    for (const r of sorted) {
      r.visible = true;
      renderer.clearDepth();
      renderer.render(chScene, camPx);
      r.visible = false;
    }
    for (const r of roots) r.visible = r.userData.want !== false;
    if (target) renderer.setRenderTarget(null);
  }
  let snapRT = null;

  /* ---------- 라벨·클릭 ---------- */
  function toCss(u, v) {
    return {
      x: ((u / W - 0.5 - F.panX) / F.vw + 0.5) * canvas.clientWidth,
      y: ((v / H - 0.5) / F.vh + 0.5) * canvas.clientHeight,
    };
  }
  function toImage(cssX, cssY) {
    return [(cssX / canvas.clientWidth - 0.5) * F.vw + 0.5 + F.panX,
            (cssY / canvas.clientHeight - 0.5) * F.vh + 0.5];
  }
  function occludedAt(a) {
    const u = a.ch.root.userData.u, v = a.ch.root.userData.v;
    if (u == null) return false;
    const mid = depthAtPx(u, v - a.hPx * 0.92);   // 머리끝 — 책상에 가려 앉은 것은 '가려진 것'이 아니다
    return mid + 0.006 < a.ch.root.userData.depth;
  }
  function project(id) {
    const a = agents.get(id);
    if (!a) return null;
    const depth = a.ch.root.userData.depth ?? 0.5;
    const sh = shiftFor(depth);
    const u = (a.ch.root.userData.u ?? 0) + sh.x;
    const vFeet = (a.ch.root.userData.v ?? 0) + sh.y;
    const c = toCss(u, vFeet - a.liftPx);
    const onScreen = c.x > 2 && c.x < canvas.clientWidth - 2 && c.y > -10 && c.y < canvas.clientHeight + 24;
    return { x: c.x, y: c.y, visible: onScreen && a.alpha > 0.15 && !occludedAt(a) };
  }
  function pick(cssX, cssY) {
    const [u, v] = toImage(cssX, cssY);
    const px = u * W, py = v * H;
    const bg = depthAtPx(px, py);
    const list = [...agents.values()].filter((a) => a.ch.root.visible);
    list.sort((p, q) => (q.ch.root.userData.v || 0) - (p.ch.root.userData.v || 0));
    for (const a of list) {
      const au = a.ch.root.userData.u, av = a.ch.root.userData.v;
      if (au == null) continue;
      const hw = 0.72 * SCALE * Math.cos(ELEV);
      if (px < au - hw || px > au + hw) continue;
      if (py > av + 4 || py < av - a.hPx) continue;
      if (bg + 0.006 < a.ch.root.userData.depth) continue;   // 가려진 픽셀은 클릭되지 않는다
      return a;
    }
    return null;
  }

  let downAt = null, moved = 0;
  canvas.addEventListener('pointerdown', (e) => { downAt = { x: e.clientX, y: e.clientY, cx: state.camTarget.x, cy: state.camTarget.y }; moved = 0; });
  window.addEventListener('pointermove', (e) => {
    if (!downAt) {                                  // 호버: 캐릭터 위에서는 포인터 커서
      const r = canvas.getBoundingClientRect();
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      canvas.style.cursor = inside && pick(e.clientX - r.left, e.clientY - r.top) ? 'pointer' : '';
      return;
    }
    const dx = e.clientX - downAt.x, dy = e.clientY - downAt.y;
    moved = Math.max(moved, Math.hypot(dx, dy));
    if (moved > 8) {
      state.autoCam = false;
      state.camTarget.x = clamp(downAt.cx - (dx / Math.max(1, canvas.clientWidth)) * 2.4, -1, 1);
      state.camTarget.y = clamp(downAt.cy - (dy / Math.max(1, canvas.clientHeight)) * 2.4, -0.7, 0.7);
    }
  });
  window.addEventListener('pointerup', (e) => {
    if (!downAt) return;
    const wasDrag = moved > 8;
    downAt = null;
    if (wasDrag) return;
    const r = canvas.getBoundingClientRect();
    const a = pick(e.clientX - r.left, e.clientY - r.top);
    if (a && onSelect) onSelect(a.id);
  });

  /* ---------- 루프 ---------- */
  let onFrame = null;
  let last = performance.now(), frames = 0, fpsT = 0, running = true;
  function tick(now) {
    requestAnimationFrame(tick);
    if (!running || state.paused) { last = now; return; }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    state.t += dt;
    frames++; fpsT += dt;
    if (fpsT > 0.5) { state.fps = Math.round(frames / fpsT); frames = 0; fpsT = 0; }
    if (state.autoCam) {
      state.camTarget.x = Math.sin(state.t * 0.19) * 0.35;
      state.camTarget.y = Math.sin(state.t * 0.12 + 1.1) * 0.18;
    }
    state.cam.x += (state.camTarget.x - state.cam.x) * Math.min(1, dt * 2.0);
    state.cam.y += (state.camTarget.y - state.cam.y) * Math.min(1, dt * 2.0);
    state.night += (state.nightTarget - state.night) * Math.min(1, dt * 3.5);
    update(dt);
    render();
    if (onFrame) onFrame();
    const st = {};
    for (const a of agents.values()) st[a.state] = (st[a.state] || 0) + 1;
    window.__scene = {
      ready: state.ready, fps: state.fps, agents: agents.size, seats: seats.length,
      walking: [...agents.values()].filter((a) => !!a.path).length,
      size: [W, H], zoom: +F.zoom.toFixed(2), vw: +F.vw.toFixed(3), vh: +F.vh.toFixed(3), states: st,
      lost: [...agents.values()].filter((a) => !a.ch.root.visible).map((a) => a.id),
      cam: [+state.cam.x.toFixed(2), +state.cam.y.toFixed(2)],
    };
  }

  document.addEventListener('visibilitychange', () => {
    running = document.visibilityState === 'visible';
    if (running) last = performance.now();
  });
  const ro = new ResizeObserver(() => resize());
  ro.observe(wrap);
  function resize() {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap()));
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    layout();
  }
  resize();
  state.ready = true;
  requestAnimationFrame(tick);

  /* ---------- app.js가 쓰는 API (v3.9와 같은 이름) ---------- */
  return {
    isReady: true,
    get floor() { return state.floor; },
    setData,
    project,
    select(id) { state.selected = id; },
    clearSelect() { state.selected = null; },
    focus(id) {
      const a = agents.get(id);
      if (!a) return;
      state.autoCam = false;
      const [u, v] = proj(a.x, a.z, 0);
      state.camTarget.set(clamp((u / W - 0.5) * 1.6, -1, 1), clamp(-(v / H - 0.5) * 1.4, -0.7, 0.7));
    },
    resetView() { F.userZoom = 1; state.autoCam = true; state.camTarget.set(0, 0); },
    zoomBy(f) { F.userZoom = clamp(F.userZoom * f, 0.7, 4); layout(); },
    get zoom() { return F.zoom; },
    resize() { resize(); render(); },
    setPaused(v) { state.paused = !!v; if (!v) last = performance.now(); },
    setDeployActive() {},
    setFloor(f, initial) { state.floor = f || 'all'; if (initial) layout(); },
    setFrameHandler(fn) { onFrame = fn; },
    setWeather(w) { state.weather = w; },
    getWeather() { return state.weather; },
    setNight(v) { state.nightTarget = v ? 1 : 0; },
    // QA·공유용: 한 프레임 그린 직후 readPixels로 읽어 PNG data URL로 돌려준다
    snapshot() {
      const w = canvas.width, h = canvas.height;
      if (!snapRT || snapRT.width !== w || snapRT.height !== h) {
        if (snapRT) snapRT.dispose();
        snapRT = new THREE.WebGLRenderTarget(w, h);
      }
      renderTo(snapRT);
      const buf = new Uint8Array(w * h * 4);
      renderer.readRenderTargetPixels(snapRT, 0, 0, w, h, buf);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(w, h);
      for (let y = 0; y < h; y++) img.data.set(buf.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
      ctx.putImageData(img, 0, 0);
      return c.toDataURL('image/png');
    },
    setOcclusion(v) { ocU.uOcc.value = v ? 1 : 0; layout(); render(); return !!v; },
    debug: () => [...agents.values()].map((a) => ({
      id: a.id, state: a.state, mode: a.mode, pos: [+a.x.toFixed(2), +a.z.toFixed(2)],
      seat: a.seat ? a.seat.key : null, path: a.path ? a.path.length : 0,
      wp: a.wp, app: a.approach ? [+a.approach.x.toFixed(2), +a.approach.z.toFixed(2)] : null,
      home: a.home ? a.home.key : null, plan: a.lastPlanned,
      end: a.path && a.path.length ? a.path[a.path.length - 1].map((v) => +v.toFixed(2)) : null,
    })),
    renderer, scene: chScene, camera: camPx,
  };
}
