/* ============================================================================
   에이전트 사무실 · 3D (Three.js)
   ----------------------------------------------------------------------------
   · 방: 나무 바닥 · 벽 2면(돌하우스 컷어웨이) · 창 3개 · 출입문(좌측 벽)
     가구: 책상 8개(듀얼 모니터·의자), 라운지(소파·커피테이블·러그·스탠드),
           탕비실(카운터·커피머신·냉장고·카페 테이블), 결재 데스크, 소품들
   · 캐릭터: 로우폴리 동물 8종 + 꼬마 서브에이전트(미니언즈풍)
   · 상태: working(앉아 타이핑) · awaiting(제자리에서 손 들고 갸우뚱+⁉) · idle(소파/카페 커피)
           handoff(깃발 내밀기) · offline(문으로 퇴근) — 점프 동작 없음
   · 이동: 격자 A*(책상 통과 금지) → 걷기, 상태는 JSON 하나로만 바뀐다
   · 성능: 정적 소품은 재질별로 병합(드로우콜 3), 그림자는 한 번만 굽고
           캐릭터는 블롭 그림자, 픽셀비 상한, 탭 숨김 시 정지
   참고: d-onworks/claude-3d-frog-office(MIT)의 방 구성·상태별 동작·서브에이전트
         추종/퇴근 흐름을 참고해 Three.js 3D로 새로 구현했습니다.
============================================================================ */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/* ---------------------------------------------------------------- 기본 값 */
const ROOM_OPS = { x0: -9.5, x1: 9.5, z0: -6.5, z1: 6.5, h: 3.6 };
const DOOR_OPS = { z: 5.0, w: 2.2, h: 2.9 };
const DESKS_OPS = [
  { x: -0.2, z: -3.2 }, { x: 2.1, z: -3.2 }, { x: 4.4, z: -3.2 }, { x: 6.7, z: -3.2 },
  { x: -0.2, z: 0.7 }, { x: 2.1, z: 0.7 }, { x: 4.4, z: 0.7 }, { x: 6.7, z: 0.7 },
  /* v3.8 외부 실행형 2자리 — 가족·생활 쪽(z=0.7) 줄 왼쪽 끝.
     뒤쪽 카페 테이블(z=-3.9)과 결재 데스크(z=2.45) 사이, 책장(x<-8.9)과 겹치지 않는다. */
  { x: -2.4, z: 0.7 }, { x: -4.6, z: 0.7 },
  /* v4.5 #20 뿌요 — 1F 왼쪽 앞 협업실 데스크. 입구 러너(x<-5.9)와 화분(-1.45,5.7) 사이 빈자리,
     워크스루 길목(z≈3.05)을 비켜선 자리다. */
  { x: -3.6, z: 4.6 },
];
const DESK_OF_OPS = { claude: 0, gemini: 1, family: 2, cloba: 3, lemon: 4, blog: 5, reviews: 6, hemory: 7, vooy: 8, keyring: 9, ppuyo: 10 };
/* 2F 기술실 — 3×2 책상 + 왼쪽 창작 스튜디오 2자리(원고실·컷실) */
const DESKS_TECH = [
  { x: 1.5, z: -3.2 }, { x: 3.9, z: -3.2 }, { x: 6.3, z: -3.2 },
  { x: 1.5, z: 0.7 }, { x: 3.9, z: 0.7 }, { x: 6.3, z: 0.7 },
  { x: -1.9, z: 0.7 }, { x: -4.1, z: 0.7 },
  /* v3.6 카피 데스크 — 같은 줄 왼쪽 끝. 뒤쪽 검수 게이트 의자와 겹치지 않게
     대기 자세만 책상 앞(standDz)에 서게 한다 */
  { x: -6.25, z: 0.7, standDz: 0.86 },
];
const DESK_OF_TECH = { runner: 0, apps: 1, pipelines: 2, qa: 3, icaps: 4, release: 5, novel: 6, webtoon: 7, gpt: 8 };
const SEAT_DZ = 0.86, STAND_DZ = 1.5;
const CH_SCALE = 1.34;

/* ------------------------------------------------------------------ GLB
   v4.3 — 19명 전부 Blender로 만든 모델(assets/models/*.glb)로 그린다.
   · 각 55~95KB·비압축 GLB(합 1.4MB 안팩) — DRACOLoader·wasm 없이 GLTFLoader만으로 읽는다(CSP connect-src 'self').
   · 받는 동안·실패하면 그 자리의 절차적 캐릭터가 그대로 남는다(폴백). 화면은 GLB를 기다리지 않는다.
   · 모델 원점은 발밑(y=0), 키 1.55, 정면 +Z — 절차적 캐릭터와 같은 좌표계다.
   · 몸이 한 메쉬라 다리 관절은 없다: 걷기·앉기는 몸통 흔들림으로만 표현하고,
     결재 대기 때는 어깨에서 올라오는 손(paw)을 따로 붙인다. */
const GLB_MEMBERS = {
  lemon: { url: 'assets/models/lemon.glb', scale: 1.0 },
  claude: { url: 'assets/models/claude.glb', scale: 1.0 },
  gemini: { url: 'assets/models/gemini.glb', scale: 1.0 },
  family: { url: 'assets/models/family.glb', scale: 1.0 },
  blog: { url: 'assets/models/blog.glb', scale: 1.0 },
  reviews: { url: 'assets/models/reviews.glb', scale: 1.0 },
  hemory: { url: 'assets/models/hemory.glb', scale: 1.0 },
  cloba: { url: 'assets/models/cloba.glb', scale: 1.0 },
  runner: { url: 'assets/models/runner.glb', scale: 1.0 },
  apps: { url: 'assets/models/apps.glb', scale: 1.0 },
  pipelines: { url: 'assets/models/pipelines.glb', scale: 1.0 },
  qa: { url: 'assets/models/qa.glb', scale: 1.0 },
  icaps: { url: 'assets/models/icaps.glb', scale: 1.0 },
  release: { url: 'assets/models/release.glb', scale: 1.0 },
  novel: { url: 'assets/models/novel.glb', scale: 1.0 },
  webtoon: { url: 'assets/models/webtoon.glb', scale: 1.0 },
  gpt: { url: 'assets/models/gpt.glb', scale: 1.0 },
  vooy: { url: 'assets/models/vooy.glb', scale: 1.0 },
  keyring: { url: 'assets/models/keyring.glb', scale: 1.0 },
  /* v4.5 #20 뿌요 — 절차적 파스텔 모델로 먼저 입주. Blender로 assets/models/ppuyo.glb를 올린 뒤
     아래 active: true 로 바꾸면 그때부터 GLB로 교체된다(파일이 없을 때 404 콘솔 오류가 나지 않게 기본 꺼 둠). */
  ppuyo: { url: 'assets/models/ppuyo.glb', scale: 1.0, active: false },
};
const glbCache = new Map();
function loadGLB(url) {
  if (!glbCache.has(url)) {
    glbCache.set(url, new Promise((res, rej) => {
      new GLTFLoader().load(url, gltf => {
        gltf.scene.traverse(o => {
          if (!o.isMesh) return;
          o.castShadow = false; o.receiveShadow = false;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (!m) continue;
            if ('metalness' in m) m.metalness = 0;
            if ('roughness' in m) m.roughness = 0.82;
          }
        });
        res(gltf.scene);
      }, undefined, rej);
    }));
  }
  return glbCache.get(url);
}

const C_OPS = {
  floorA: '#C9A170', floorB: '#BE9665', floorEdge: '#8F6C46', floorSeam: '#9C784C',
  wall: '#F2E6CE', wall2: '#EADCC0', trim: '#DFCFAF', base: '#D5C3A3',
  wood: '#C09466', woodLt: '#D8B98E', woodDk: '#9A7347',
  white: '#F8F4EA', paper: '#FBF7EE', metal: '#BEB7A8', metalDk: '#8C8578',
  dark: '#43403A', black: '#2C2A26',
  fabric: '#CFC4AE', fabric2: '#BFB29A', sage: '#A9BBA0', sageDk: '#829A79',
  green: '#8CAE72', green2: '#A6C489', greenDk: '#6C8C58',
  terracotta: '#C98B63', rug: '#DCC9A9', rug2: '#CDB794',
  screen: '#EDF3FB', screenDk: '#DCE7F5', glow: '#FFE7B8',
  chair: '#8E9195', chairDk: '#6F7276',
};

/* 2F 기술실 팔레트 — 같은 건물의 결을 유지하고 바닥만 조금 차갑게 */
const C_TECH = Object.assign({}, C_OPS, {
  /* 2F는 폴리싱 콘크리트 톤 — 1F 나무 바닥과 색으로 갈려 두 층이 한눈에 나뉜다 */
  floorA: '#D7D5CC', floorB: '#CDCCC2', floorEdge: '#9E9C92', floorSeam: '#B7B5AB',
  rug: '#D8D2C4', rug2: '#C9C2B2',
  sage: '#9FB0A6', sageDk: '#7C8D84',
  green: '#8AA582', green2: '#A2BC98', greenDk: '#6A8564',
});

const FUR = {
  /* 레몬 — 초록 토끼 (마스코트, 유지) */
  lemon:    { fur: '#A8C97A', dark: '#8CAF5E', belly: '#F1F6E0', inner: '#E9ADB1', extra: '#F5E6B4' },
  /* 클로드 — 사자: 황금빛 몸 + 진한 갈색 갈기 */
  claude:   { fur: '#D9A441', dark: '#A87B25', belly: '#F7E7C2', inner: '#E8C97F', extra: '#6B3E16', mane: '#6E2E10' },
  /* 제미나이 — 얼룩말: 흰 바탕 + 검은 줄무늬 */
  gemini:   { fur: '#F7F4EB', dark: '#2C3034', belly: '#FFFFFF', inner: '#3D4348', extra: '#2C3034', muzzle: '#3A4046' },
  /* 가족 비서 — 고양이 (유지) */
  family:{ fur: '#F3E8D2', dark: '#DCC9A8', belly: '#FFF9EC', inner: '#E7AFA7', extra: '#5A4034' },
  /* 블로그 — 기린: 노란 갈색 + 갈색 점무늬 */
  blog:     { fur: '#EBBE6A', dark: '#A9702F', belly: '#F8E4BF', inner: '#C08A44', extra: '#8A5A28' },
  /* 체험단 — 호랑이: 주황 바탕 + 검은 줄무늬 */
  reviews:  { fur: '#EE7418', dark: '#C05E1C', belly: '#FFF4E4', inner: '#F3C7A0', extra: '#1B1B1B', muzzle: '#FFF4E4' },
  /* Hemory — 코뿔소: 차가운 짙은 회색 + 코 위 큰 뿔 */
  hemory:   { fur: '#8E949B', dark: '#6B7178', belly: '#DDDFE1', inner: '#A9AFB4', extra: '#565C63' },
  /* 클로바 — 코끼리: 밝은 청회색 + 큰 귀·긴 코 */
  cloba:    { fur: '#9CB0C6', dark: '#7E93AA', belly: '#DCE4EE', inner: '#E7A7AE', extra: '#4E575F' },
  /* ---- 2F 기술실 ---- */
  /* 파이프라인 — 여우: 주황 몸 + 뾰족 귀·흰 꼬리끝 */
  pipelines:{ fur: '#D9873F', dark: '#A75F22', belly: '#FBEFDD', inner: '#F0C8A0', extra: '#412816' },
  /* QA — 부엉이: 갈색 깃 + 접시 같은 얼굴·큰 눈·노란 부리 */
  qa:       { fur: '#B9A385', dark: '#7B6A52', belly: '#F6EEDF', inner: '#D8C6A8', extra: '#D39A2B' },
  /* 검사 플랫폼 — 비버: 진한 갈색 + 앞니·납작 꼬리 */
  icaps:    { fur: '#A5744C', dark: '#6E462A', belly: '#EFDCC4', inner: '#C79E78', extra: '#2B2118' },
  /* 앱 — 판다: 흰 몸 + 검은 귀·눈두덩·팔다리 */
  apps:     { fur: '#F2EFE6', dark: '#2E2C29', belly: '#FFFFFF', inner: '#3A3733', extra: '#26251F' },
  /* 러너 — 수달: 부드러운 밤색 + 긴 수염 */
  runner:   { fur: '#8C7552', dark: '#5C4A30', belly: '#E9DDC6', inner: '#BC9F77', extra: '#2E251A' },
  /* 배포 — 너구리: 회색 + 눈가 검은 마스크·링 꼬리 */
  release:  { fur: '#9AA0A6', dark: '#3B4045', belly: '#E9E6DE', inner: '#C6C2B8', extra: '#282C31' },
  /* 소설 — 거북이: 이끼빛 등딱지 + 크림색 배 */
  novel:    { fur: '#9DB48E', dark: '#5E7355', belly: '#F1EBD8', inner: '#C8D6B4', extra: '#3D4A34' },
  /* 웹툰 — 문어: 자줏빛 몸 + 밝은 빨판 */
  webtoon:  { fur: '#A98AB8', dark: '#7A5F8C', belly: '#EADFF0', inner: '#D6C3E0', extra: '#3C2F47' },
  /* v3.6 카피 데스크 — 사슴: 밝은 뿔·긴 귀·크림 주둥이로 멀리서도 구분 */
  gpt:      { fur: '#C79A6B', dark: '#8C6440', belly: '#F7EBD6', inner: '#EAC9A3', extra: '#5A422E' },
  /* v3.8 외부 실행형 — 부이(다람쥐): 밤색 털 + 배로 감기는 부푼 꼬리 */
  vooy:     { fur: '#C4854F', dark: '#8B5528', belly: '#F7EAD6', inner: '#E3A98A', extra: '#4A2E1B', accent: '#A9673A' },
  /* v3.8 외부 실행형 — 키링(앵무새): 초록 몸 + 앰버 부리 + 붉은 볏 */
  keyring:  { fur: '#5FA98C', dark: '#3D7A63', belly: '#EAF4E7', inner: '#C7DFC6', extra: '#E8A33C', accent: '#D9584E' },
  /* v4.5 협업실 — 뿌요(햄스터): 파스텔 핑크 + 크림 배 + 볼주머니 */
  ppuyo:    { fur: '#F6B8C8', dark: '#E08FA6', belly: '#FFF3F3', inner: '#F9D6DE', extra: '#C97B92', accent: '#F3C56B' },
};

/* ---------------------------------------------------------------- 유틸 */
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
/* 상태 파일의 id가 바뀌어도(예: family) 같은 동물·책상을 쓴다 */
const AGENT_ALIAS = { assistant: 'family' };
const canonAgent = id => AGENT_ALIAS[id] || id;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
const rnd = (a, b) => a + Math.random() * (b - a);

function paint(geo, color) {
  const c = new THREE.Color(color);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

class Builder {
  constructor() { this.list = []; }
  _add(geo, color, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
    paint(geo, color);
    const m = new THREE.Matrix4().compose(
      V3(pos[0], pos[1], pos[2]),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])),
      v3s(scale));
    geo.applyMatrix4(m);
    this.list.push(geo);
    return this;
  }
  box(w, h, d, color, pos, rot, scale) { return this._add(new THREE.BoxGeometry(w, h, d), color, pos, rot, scale); }
  cyl(rt, rb, h, color, pos, rot, seg = 12) { return this._add(new THREE.CylinderGeometry(rt, rb, h, seg), color, pos, rot); }
  sph(r, color, pos, rot, scale, seg = 12) { return this._add(new THREE.SphereGeometry(r, seg, Math.max(6, seg - 2)), color, pos, rot, scale); }
  cone(r, h, color, pos, rot, seg = 10) { return this._add(new THREE.ConeGeometry(r, h, seg), color, pos, rot); }
  cap(r, len, color, pos, rot, scale) { return this._add(new THREE.CapsuleGeometry(r, len, 4, 8), color, pos, rot, scale); }
  torus(r, tube, color, pos, rot) { return this._add(new THREE.TorusGeometry(r, tube, 6, 16), color, pos, rot); }
  build(material, { cast = true, receive = true } = {}) {
    if (!this.list.length) return null;
    const geo = mergeGeometries(this.list, false);
    this.list.forEach(g => g.dispose());
    this.list = [];
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = cast; mesh.receiveShadow = receive;
    return mesh;
  }
}
const v3s = s => V3(s[0], s[1], s[2]);

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/* ---------------------------------------------------------------- 이동 격자 */
const GRID = { x0: -9.3, z0: -6.3, size: 0.35, nx: 0, nz: 0 };
GRID.nx = Math.floor((9.3 - GRID.x0) / GRID.size);
GRID.nz = Math.floor((6.3 - GRID.z0) / GRID.size);

class Nav {
  constructor(room = ROOM_OPS, door = DOOR_OPS) {
    this.room = room;
    this.door = door;
    this.blocked = new Uint8Array(GRID.nx * GRID.nz);
    this.stamp = 0;
    this.obstacles = [];
  }
  addRect(x0, z0, x1, z1, pad = 0.26) { this.obstacles.push([Math.min(x0, x1) - pad, Math.min(z0, z1) - pad, Math.max(x0, x1) + pad, Math.max(z0, z1) + pad]); }
  addCircle(x, z, r, pad = 0.26) { this.obstacles.push([x - r - pad, z - r - pad, x + r + pad, z + r + pad]); }
  bake() {
    for (let iz = 0; iz < GRID.nz; iz++) {
      for (let ix = 0; ix < GRID.nx; ix++) {
        const x = GRID.x0 + (ix + 0.5) * GRID.size;
        const z = GRID.z0 + (iz + 0.5) * GRID.size;
        let b = 0;
        const RM = this.room;
        if (x < RM.x0 + 0.55 || x > RM.x1 - 0.55 || z < RM.z0 + 0.55 || z > RM.z1 - 0.55) b = 1;
        for (const [a, c, d, e] of this.obstacles) {
          if (x > a && x < d && z > c && z < e) { b = 1; break; }
        }
        this.blocked[iz * GRID.nx + ix] = b;
      }
    }
    // 문 앞은 열어 둔다
    for (let iz = 0; iz < GRID.nz; iz++) {
      for (let ix = 0; ix < 3; ix++) {
        const z = GRID.z0 + (iz + 0.5) * GRID.size;
        if (Math.abs(z - this.door.z) < 1.2) this.blocked[iz * GRID.nx + ix] = 0;
      }
    }
  }
  idx(ix, iz) { return iz * GRID.nx + ix; }
  cellOf(x, z) {
    return [clamp(Math.floor((x - GRID.x0) / GRID.size), 0, GRID.nx - 1),
            clamp(Math.floor((z - GRID.z0) / GRID.size), 0, GRID.nz - 1)];
  }
  free(ix, iz) { return ix >= 0 && iz >= 0 && ix < GRID.nx && iz < GRID.nz && !this.blocked[this.idx(ix, iz)]; }
  freeAt(x, z) { const [ix, iz] = this.cellOf(x, z); return this.free(ix, iz); }
  nearestFree(x, z) {
    let [ix, iz] = this.cellOf(x, z);
    if (this.free(ix, iz)) return [ix, iz];
    for (let r = 1; r < 8; r++) {
      for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        if (this.free(ix + dx, iz + dz)) return [ix + dx, iz + dz];
      }
    }
    return [ix, iz];
  }
  find(from, to) {
    const [sx, sz] = this.nearestFree(from[0], from[1]);
    const [gx, gz] = this.nearestFree(to[0], to[1]);
    const N = GRID.nx * GRID.nz;
    const open = [this.idx(sx, sz)];
    const seen = new Float32Array(N).fill(Infinity);
    const came = new Int32Array(N).fill(-1);
    seen[this.idx(sx, sz)] = 0;
    const h = (ix, iz) => {
      const dx = Math.abs(ix - gx), dz = Math.abs(iz - gz);
      return Math.max(dx, dz) + 0.32 * Math.min(dx, dz);
    };
    const gScore = new Float32Array(N).fill(Infinity);
    gScore[this.idx(sx, sz)] = 0;
    const fScore = new Float32Array(N).fill(Infinity);
    fScore[this.idx(sx, sz)] = h(sx, sz);
    let guard = 0;
    while (open.length && guard++ < 9000) {
      let best = 0;
      for (let i = 1; i < open.length; i++) if (fScore[open[i]] < fScore[open[best]]) best = i;
      const cur = open.splice(best, 1)[0];
      const cx = cur % GRID.nx, cz = (cur - cx) / GRID.nx;
      if (cx === gx && cz === gz) {
        const path = [];
        let n = cur;
        while (n !== -1) { const ix = n % GRID.nx, iz = (n - ix) / GRID.nx; path.push([GRID.x0 + (ix + 0.5) * GRID.size, GRID.z0 + (iz + 0.5) * GRID.size]); n = came[n]; }
        path.reverse();
        return this.smooth(path);
      }
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        if (!dx && !dz) continue;
        const nx = cx + dx, nz = cz + dz;
        if (!this.free(nx, nz)) continue;
        if (dx && dz && (!this.free(cx + dx, cz) || !this.free(cx, cz + dz))) continue;
        const step = dx && dz ? 1.414 : 1;
        const ng = gScore[cur] + step;
        const ni = this.idx(nx, nz);
        if (ng < gScore[ni] - 1e-6) {
          came[ni] = cur; gScore[ni] = ng; fScore[ni] = ng + h(nx, nz);
          if (!open.includes(ni)) open.push(ni);
        }
      }
    }
    return [[to[0], to[1]]];
  }
  lineClear(a, b) {
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const d = Math.hypot(dx, dz);
    const n = Math.ceil(d / (GRID.size * 0.6));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (!this.freeAt(a[0] + dx * t, a[1] + dz * t)) return false;
    }
    return true;
  }
  smooth(path) {
    if (path.length < 3) return path;
    const out = [path[0]];
    let i = 0;
    while (i < path.length - 1) {
      let j = path.length - 1;
      while (j > i + 1 && !this.lineClear(path[i], path[j])) j--;
      out.push(path[j]); i = j;
    }
    return out;
  }
}

/* ================================================================ 건물 */
/* 1F 운영실(0) 위에 2F 기술실(LEVEL2)이 실제로 올라간 단일 3D 건물.
   외벽·층간 슬래브·옥상은 반투명 유리/아크릴 컷어웨이로 처리해
   밖에서도 두 층의 동물 14명과 책상·장비가 그대로 비쳐 보인다. */
const LEVEL2 = 3.95;                  // 2F 바닥 높이 (1F 천장 3.62 + 슬래브 0.33)
const BLD = { x0: -9.85, x1: 9.85, z0: -6.85, z1: 6.85, top: 7.66 };

export async function initOffice({ canvas, wrap, onSelect, onApproveDesk, onMeeting, onCollab, onReady }) {
  /* ---------- 렌더러 ---------- */
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const isSmall = () => Math.min(window.innerWidth, wrap.clientWidth) < 700;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSmall() ? 1.35 : 1.55));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#EADFC9');
  scene.fog = new THREE.Fog('#EADFC9', 62, 118);

  /* ---------- 카메라 · 조작 ----------
     기본 = 직교 투영 미니어처(OrbitControls)
     워크스루(v4.2) = 원근 투영 · 사람 눈높이 — 필요할 때만 두 대를 바꿔 끼운다. */
  const VIEW_DIR = V3(0.9, 0.8, 1.0).normalize();
  const WALK_FOV = 62;
  const walkCam = new THREE.PerspectiveCamera(WALK_FOV, 1, 0.05, 260);
  const orthoCam = new THREE.OrthographicCamera(-12, 12, 9, -9, 0.1, 220);
  let camera = orthoCam;               // 지금 렌더에 쓰는 카메라 (미니어처 ↔ 워크스루)
  /* 층 코드가 잡고 있는 '카메라' 자리 — 모드가 바뀌면 같이 따라간다(레이블·빌보드용) */
  const camView = {
    get matrixWorld() { return camera.matrixWorld; },
    get matrixWorldInverse() { return camera.matrixWorldInverse; },
    get projectionMatrix() { return camera.projectionMatrix; },
    get quaternion() { return camera.quaternion; },
    get position() { return camera.position; },
    project: v => camera.project(v),
  };
  const controls = new OrbitControls(orthoCam, canvas);
  let walk = null;                     // 워크스루 상태(아래에서 채운다) — 초기화 전 호출 가드용
  controls.target.set(0.2, 3.5, -0.2);
  camera.position.copy(controls.target).addScaledVector(VIEW_DIR, 56);
  camera.lookAt(controls.target);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.rotateSpeed = 0.5;
  controls.zoomSpeed = 0.85;
  controls.minZoom = 0.55;
  controls.maxZoom = 5.2;
  controls.minPolarAngle = 0.62;
  controls.maxPolarAngle = 1.34;
  controls.minAzimuthAngle = 0.2;
  controls.maxAzimuthAngle = 1.45;
  controls.screenSpacePanning = false;
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE };
  /* 사용자가 직접 화면을 만지면 투어는 조용히 멈춘다 */
  controls.addEventListener('start', () => { if (tour) stopTour(); });

  const BASE_ZOOM = isSmall() ? 1.0 : 1.0;
  let baseHalfH = 10, baseHalfW = 12;
  function fitCamera() {
    const w = Math.max(1, wrap.clientWidth), h = Math.max(1, wrap.clientHeight);
    const aspect = w / h;
    camera.updateMatrixWorld();
    const inv = new THREE.Matrix4().copy(camera.matrixWorld).invert();
    const v = new THREE.Vector3();
    let mx = 0, my = 0;
    for (const x of [-12.9, 11.9])
      for (const y of [-0.7, 8.35])
        for (const z of [-7.9, 7.9]) {
          v.set(x, y, z).applyMatrix4(inv);
          mx = Math.max(mx, Math.abs(v.x));
          my = Math.max(my, Math.abs(v.y));
        }
    baseHalfH = Math.max(my, mx / aspect) * 1.14;
    baseHalfW = baseHalfH * aspect;
    camera.left = -baseHalfW; camera.right = baseHalfW;
    camera.top = baseHalfH; camera.bottom = -baseHalfH;
    camera.updateProjectionMatrix();
  }
  fitCamera();

  /* ---------- 조명 ---------- */
  const hemi = new THREE.HemisphereLight('#FFF7E6', '#9C8A72', 0.58);
  const amb = new THREE.AmbientLight('#FFF3DF', 0.15);
  scene.add(hemi, amb);

  const sun = new THREE.DirectionalLight('#FFF1CE', 2.3);
  sun.position.set(-13, 20, 14);
  sun.castShadow = true;
  sun.shadow.mapSize.set(isSmall() ? 1024 : 2048, isSmall() ? 1024 : 2048);
  sun.shadow.camera.left = -18; sun.shadow.camera.right = 18;
  sun.shadow.camera.top = 16; sun.shadow.camera.bottom = -16;
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 70;
  sun.shadow.bias = -0.0012; sun.shadow.normalBias = 0.035;
  sun.target.position.set(0, 3.2, -0.5);
  scene.add(sun, sun.target);

  const sunFill = new THREE.DirectionalLight('#E9F0FF', 0.34);
  sunFill.position.set(14, 10, 12);
  scene.add(sunFill);

  /* ---------- 두 층 ---------- */
  const ctxCommon = { scene, camera, cam: camView, canvas, wrap, isSmall };
  const floors = {
    '2f': createFloor(FLOOR_CFG['2f'], LEVEL2, ctxCommon),
    '1f': createFloor(FLOOR_CFG['1f'], 0, ctxCommon),
  };

  /* ---------- 건물 껍데기 (반투명 유리 · 아크릴) ---------- */
  const archMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const glassM = new THREE.MeshStandardMaterial({
    color: '#D8EEF3', metalness: 0.08, roughness: 0.22,
    transparent: true, opacity: 0.13, side: THREE.FrontSide, depthWrite: false,
  });
  const glassSoftM = glassM.clone(); glassSoftM.opacity = 0.26; glassSoftM.color.set('#D6EBF0'); glassSoftM.side = THREE.DoubleSide;
  const railGlassM = glassM.clone(); railGlassM.opacity = 0.28; railGlassM.color.set('#CFE6EC'); railGlassM.side = THREE.DoubleSide;
  const roofGlassM = glassM.clone(); roofGlassM.opacity = 0.06;

  const AB = new Builder();       // 구조재(그림자 O)
  const AG = new Builder();       // 발광 표시(그림자 X)
  const ring = 1.0;               // 층간 슬래브 테두리 두께

  /* 대지 · 1F 바닥 슬래브 */
  AB.box(27, 0.3, 21, '#E3D9C3', [0, -0.55, 0]);
  AB.box(22.4, 0.26, 16.4, '#EDE4D1', [0, -0.29, 0]);
  AB.box(20.4, 0.42, 14.4, '#D7CEBA', [0, -0.19, 0]);
  AB.box(20.1, 0.06, 14.1, '#E9E0CC', [0, 0.03, 0]);

  /* 2F 층간 슬래브 — 유리 바닥 + 가장자리 밴드 */
  const slabY = 3.62 + 0.165;
  AB.box(20.4, 0.33, ring, '#DCD3BF', [0, slabY, BLD.z1 - ring / 2]);
  AB.box(20.4, 0.33, ring, '#DCD3BF', [0, slabY, BLD.z0 + ring / 2]);
  AB.box(ring, 0.33, 13.0, '#DCD3BF', [BLD.x0 + ring / 2, slabY, 0]);
  AB.box(ring, 0.33, 13.0, '#DCD3BF', [BLD.x1 - ring / 2, slabY, 0]);
  // 슬래브 밴드의 얇은 라인 (건물 층 구분을 또렷하게)
  for (const [w, d, x, z] of [[20.5, 0.1, 0, BLD.z1 - 0.02], [20.5, 0.1, 0, BLD.z0 + 0.02], [0.1, 14.2, BLD.x0 + 0.02, 0], [0.1, 14.2, BLD.x1 - 0.02, 0]])
    AG.box(w, 0.05, d, '#FFF8E6', [x, slabY + 0.17, z]);
  // 슬래브가 바깥으로 살짝 내미는 층선 — 위아래 층을 눈으로 나눈다
  for (const [w, d, x, z] of [[20.7, 0.16, 0, BLD.z1 + 0.03], [20.7, 0.16, 0, BLD.z0 - 0.03], [0.16, 14.5, BLD.x0 - 0.03, 0], [0.16, 14.5, BLD.x1 + 0.03, 0]]) {
    AB.box(w, 0.42, d, '#EFE7D4', [x, slabY + 0.02, z]);
    AB.box(w, 0.07, d, '#B9AE97', [x, slabY - 0.21, z]);
  }

  const slabGlass = new THREE.Mesh(new THREE.BoxGeometry(18.4, 0.05, 11.0), glassSoftM);
  slabGlass.position.set(0.1, slabY, 0);
  slabGlass.renderOrder = 3;
  scene.add(slabGlass);
  // 유리 바닥 격자 (구조선)
  const slabGrid = new THREE.Group();
  for (let i = 0; i <= 5; i++) {
    const g = new THREE.Mesh(new THREE.BoxGeometry(18.4, 0.03, 0.05),
      new THREE.MeshBasicMaterial({ color: '#B9C9C6', transparent: true, opacity: 0.5 }));
    g.position.set(0.1, slabY + 0.04, -5.5 + i * 2.2);
    slabGrid.add(g);
  }
  for (let i = 0; i <= 8; i++) {
    const g = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 11.0),
      new THREE.MeshBasicMaterial({ color: '#B9C9C6', transparent: true, opacity: 0.5 }));
    g.position.set(-9.1 + i * 2.3, slabY + 0.04, 0);
    slabGrid.add(g);
  }
  scene.add(slabGrid);

  /* 기둥 · 외곽 프레임 — 아래층 구조(AB)와 위층 껍데기(AB2)를 나눠 1F 보기에서 위층만 걷어낸다 */
  const AB2 = new Builder();
  const mull = '#C4BBA8';
  for (const [x, z] of [[BLD.x0, BLD.z0], [BLD.x1, BLD.z0], [BLD.x0, BLD.z1], [BLD.x1, BLD.z1]]) {
    AB.box(0.4, LEVEL2, 0.4, '#C9C0AD', [x, LEVEL2 / 2 - 0.1, z]);
    AB2.box(0.4, BLD.top - LEVEL2 + 0.2, 0.4, '#C9C0AD', [x, (BLD.top + LEVEL2) / 2 + 0.02, z]);
  }
  // 커튼월 세로 멀리언 — 층마다 따로
  const addMull = (box, y0, y1) => {
    const h = y1 - y0, yc = (y0 + y1) / 2;
    for (let x = -6.6; x <= 6.7; x += 3.3) {
      box.box(0.13, h, 0.13, mull, [x, yc, BLD.z1]);
      box.box(0.13, h, 0.13, mull, [x, yc, BLD.z0]);
    }
    for (let z = -3.4; z <= 3.5; z += 3.4) {
      box.box(0.13, h, 0.13, mull, [BLD.x1, yc, z]);
      box.box(0.13, h, 0.13, mull, [BLD.x0, yc, z]);
    }
  };
  addMull(AB, 0.3, LEVEL2 - 0.05);
  addMull(AB2, LEVEL2 + 0.32, BLD.top - 0.12);
  // 가로 띠 (1F 바닥·층간)
  for (const y of [0.32, LEVEL2 - 0.02, LEVEL2 + 0.34]) {
    AB.box(20.3, 0.1, 0.12, mull, [0, y, BLD.z1]);
    AB.box(20.3, 0.1, 0.12, mull, [0, y, BLD.z0]);
    AB.box(0.12, 0.1, 13.9, mull, [BLD.x1, y, 0]);
    AB.box(0.12, 0.1, 13.9, mull, [BLD.x0, y, 0]);
  }
  // 옥상 테두리
  AB2.box(20.7, 0.22, 0.35, '#CFC6B2', [0, BLD.top, BLD.z1]);
  AB2.box(20.7, 0.22, 0.35, '#CFC6B2', [0, BLD.top, BLD.z0]);
  AB2.box(0.35, 0.22, 14.3, '#CFC6B2', [BLD.x1, BLD.top, 0]);
  AB2.box(0.35, 0.22, 14.3, '#CFC6B2', [BLD.x0, BLD.top, 0]);

  /* 유리벽 4면 — 안이 그대로 비치는 얇은 유리 (층별로 나눠 위층은 걷어낼 수 있게) */
  const upperShell = new THREE.Group();
  scene.add(upperShell);
  const wallSides = [
    { w: 20.3, pos: [0, 0, BLD.z1], rot: [0, 0, 0] },
    { w: 20.3, pos: [0, 0, BLD.z0], rot: [0, Math.PI, 0] },
    { w: 14.2, pos: [BLD.x1, 0, 0], rot: [0, Math.PI / 2, 0] },     // 법선 +x (바깥)
    { w: 14.2, pos: [BLD.x0, 0, 0], rot: [0, -Math.PI / 2, 0] },    // 법선 -x (바깥)
  ];
  const hLow = LEVEL2 - 0.06, hHigh = BLD.top - LEVEL2;
  for (const w of wallSides) {
    const lo = new THREE.Mesh(new THREE.PlaneGeometry(w.w, hLow), glassM);
    lo.position.set(w.pos[0], hLow / 2, w.pos[2]); lo.rotation.set(...w.rot);
    lo.renderOrder = 5;
    scene.add(lo);
    const hi = new THREE.Mesh(new THREE.PlaneGeometry(w.w, hHigh), glassM);
    hi.position.set(w.pos[0], LEVEL2 + hHigh / 2, w.pos[2]); hi.rotation.set(...w.rot);
    hi.renderOrder = 5;
    upperShell.add(hi);
  }
  /* 옥상 유리 + 격자 */
  const roof = new THREE.Mesh(new THREE.PlaneGeometry(20.3, 14.2), roofGlassM);
  roof.rotation.x = -Math.PI / 2;
  roof.position.set(0, BLD.top + 0.12, 0);
  roof.renderOrder = 6;
  upperShell.add(roof);
  const roofGrid = new THREE.Group();
  for (let i = 0; i <= 5; i++) {
    const g = new THREE.Mesh(new THREE.BoxGeometry(20.3, 0.06, 0.07),
      new THREE.MeshBasicMaterial({ color: '#C9BFAA', transparent: true, opacity: 0.6 }));
    g.position.set(0, BLD.top + 0.12, -6.9 + i * 2.76);
    roofGrid.add(g);
  }
  for (let i = 0; i <= 6; i++) {
    const g = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.06, 14.2),
      new THREE.MeshBasicMaterial({ color: '#C9BFAA', transparent: true, opacity: 0.6 }));
    g.position.set(-9.9 + i * 3.3, BLD.top + 0.12, 0);
    roofGrid.add(g);
  }
  upperShell.add(roofGrid);
  const upperStruct = AB2.build(archMat, { cast: true, receive: true });
  if (upperStruct) upperShell.add(upperStruct);

  /* 바깥 계단 — 1F에서 2F로 실제로 올라가는 유리 난간 계단 */
  const rise = LEVEL2 / 14, run = 0.32;
  const stairX = 10.85;
  for (let i = 0; i < 14; i++) {
    const hgt = (i + 1) * rise;
    AB.box(1.6, hgt, run + 0.02, i % 2 ? '#D9CEB7' : '#D2C6AE',
      [stairX, hgt / 2 - 0.06, 5.75 - i * run - run / 2]);
    AG.box(1.5, 0.015, 0.04, '#F4EEDF', [stairX, hgt + 0.005, 5.75 - i * run - run]);
  }
  // 2F 랜딩
  AB.box(1.98, 0.26, 2.4, '#D8CDB6', [stairX, LEVEL2 - 0.17, 0.55]);
  AB.box(2.1, 0.1, 0.16, '#B9AF9B', [stairX, LEVEL2 + 0.36, -0.6]);
  // 계단 난간 (바깥쪽 유리 + 손잡이)
  const railPts = [];
  for (let i = 0; i < 14; i++) railPts.push([5.75 - i * run, (i + 1) * rise]);
  for (let i = 0; i < railPts.length; i++) {
    const [z, y] = railPts[i];
    AB.box(0.06, 0.9, 0.06, '#B3AA97', [stairX + 0.78, y + 0.45, z]);
    AB.box(0.05, 0.05, run + 0.08, '#B3AA97', [stairX + 0.78, y + 0.9, z - run / 2]);
  }
  const stairLen = Math.hypot(14 * run, LEVEL2);
  const stairGlass = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.86, stairLen), railGlassM);
  stairGlass.rotation.x = -Math.atan2(LEVEL2, 14 * run);
  stairGlass.position.set(stairX + 0.79, LEVEL2 / 2 + 0.42, 5.75 - 7 * run);
  stairGlass.renderOrder = 4;
  scene.add(stairGlass);
  // 랜딩 난간
  AB.box(0.08, 0.95, 2.4, '#B3AA97', [stairX + 0.95, LEVEL2 + 0.47, 0.55]);
  AB.box(1.9, 0.95, 0.08, '#B3AA97', [stairX, LEVEL2 + 0.47, -0.62]);
  const landGlass = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 0.8), railGlassM);
  landGlass.position.set(stairX + 0.94, LEVEL2 + 0.48, 0.55);
  landGlass.rotation.y = -Math.PI / 2;
  scene.add(landGlass);

  /* 배포 슈트 — 2F에서 1F로 내려가는 반투명 관 (층을 실제로 관통) */
  const chuteX = 8.62, chuteZ = 2.15;
  const chuteGlass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.36, 7.2, 20, 1, true),
    new THREE.MeshPhysicalMaterial({ color: '#DDEBEE', roughness: 0.15, metalness: 0.05, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false }));
  chuteGlass.position.set(chuteX, 3.72, chuteZ);
  chuteGlass.renderOrder = 3;
  scene.add(chuteGlass);
  for (let y = 0.35; y <= 7.2; y += 1.15) {
    AB.cyl(0.4, 0.4, 0.07, '#9BA3A6', [chuteX, y, chuteZ], [0, 0, 0], 18);
  }
  AB.cyl(0.46, 0.36, 0.22, '#9BA3A6', [chuteX, 0.28, chuteZ], [0, 0, 0], 18);
  AB.box(1.2, 0.9, 1.2, '#C6CDD0', [chuteX, 0.46, chuteZ]);
  const chuteTex = canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = '#F6F1E4'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#3E4A54'; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6);
    g.fillStyle = '#3E4A54'; g.textAlign = 'center';
    g.font = 'bold 40px sans-serif'; g.fillText('DEPLOY', w / 2, 54);
    g.font = 'bold 26px sans-serif'; g.fillText('2F → 1F', w / 2, 96);
  });
  const chuteSign = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.4), new THREE.MeshBasicMaterial({ map: chuteTex, side: THREE.DoubleSide }));
  chuteSign.position.set(chuteX, 7.0, chuteZ + 0.42);
  scene.add(chuteSign);

  /* 현관 캐노피 */
  // 현관 캐노피 (1F 출입문 위)
  AB.box(0.2, 0.12, 3.1, '#CFC6B2', [BLD.x0 - 0.7, 3.02, 5.0]);
  const canopy = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 3.0), glassSoftM);
  canopy.rotation.x = -Math.PI / 2;
  canopy.position.set(BLD.x0 - 0.72, 3.0, 5.0);
  scene.add(canopy);
  AB.box(0.12, 3.0, 0.12, '#C4BBA8', [BLD.x0 - 1.4, 1.5, 6.4]);
  AB.box(0.12, 3.0, 0.12, '#C4BBA8', [BLD.x0 - 1.4, 1.5, 3.6]);

  /* 바깥 풍경 — 뒤쪽 도시 스카이라인 + 앞뜰 나무 (하늘은 날씨·낮밤에 따라 다시 그린다) */
  // 화면을 가득 채우는 하늘 그라디언트(경계 없음) + 지평선 스카이라인 판
  const bgCanvas = document.createElement('canvas');
  bgCanvas.width = 128; bgCanvas.height = 256;
  const bgCtx = bgCanvas.getContext('2d');
  const bgTex = new THREE.CanvasTexture(bgCanvas);
  bgTex.colorSpace = THREE.SRGBColorSpace;
  scene.background = bgTex;

  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 512; skyCanvas.height = 256;
  const skyCtx = skyCanvas.getContext('2d');
  const skyTex = new THREE.CanvasTexture(skyCanvas);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  skyTex.wrapS = skyTex.wrapT = THREE.ClampToEdgeWrapping;
  const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, transparent: true, depthWrite: false });
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(52, 17), skyMat);
  sky.position.set(0, 5.0, -17);
  sky.renderOrder = -2;
  scene.add(sky);

  /* 하늘 팔레트 — 흐림/비/눈/밤마다 같은 스카이라인을 다른 공기로 칠한다 */
  const SKY_PAL = {
    clear:   { top: '#A6C4DE', mid: '#D9E7E2', low: '#F9E9C6', bot: '#F1D5A6', sil: '#C9B79E', lawn: '#B9C99C', fog: '#EBDCC2', void: '#EFE4CD' },
    partly:  { top: '#B4C8DB', mid: '#DFE6DD', low: '#F6E6C8', bot: '#EBD3AE', sil: '#C6B49C', lawn: '#B7C79B', fog: '#E7DAC2', void: '#ECE0C9' },
    cloudy:  { top: '#BCC2C6', mid: '#D7D8D3', low: '#E8E2D4', bot: '#DBD0BC', sil: '#BBB0A0', lawn: '#AFBD96', fog: '#E2D8C5', void: '#E5DCC9' },
    fog:     { top: '#D1D1CB', mid: '#DEDCD4', low: '#EBE6DB', bot: '#E3DBCD', sil: '#C3BAA9', lawn: '#B5BFA0', fog: '#E5DDCF', void: '#E8E1D3' },
    drizzle: { top: '#A7B2BA', mid: '#C6CAC7', low: '#DCD6C9', bot: '#D0C5B1', sil: '#ADA596', lawn: '#A3AE8C', fog: '#D7CEBD', void: '#DCD3C2' },
    rain:    { top: '#98A5AE', mid: '#BCC2C1', low: '#D3CEC2', bot: '#C6BBA9', sil: '#A49C8E', lawn: '#9CA787', fog: '#CFC6B6', void: '#D4CBBA' },
    showers: { top: '#9DA9B2', mid: '#C0C5C3', low: '#D6D0C4', bot: '#C9BEAC', sil: '#A79F91', lawn: '#9EAA89', fog: '#D2C9B9', void: '#D7CEBD' },
    snow:    { top: '#A7B6C4', mid: '#C6D1D9', low: '#E3E7E9', bot: '#DBDFDF', sil: '#9FA9B0', lawn: '#BCC7BC', fog: '#D3DADE', void: '#DDE2E4' },
    storm:   { top: '#7C8792', mid: '#A6ACAF', low: '#C4C1B9', bot: '#B7AC9C', sil: '#948D82', lawn: '#8E9A7E', fog: '#C2BAA9', void: '#C7BFAF' },
  };
  const NIGHT_TONE = new THREE.Color('#2B3140');
  const _c1 = new THREE.Color(), _c2 = new THREE.Color();
  const skyColor = (hex, night, amt = 0.84) => {
    _c1.set(hex);
    if (night) _c1.lerp(NIGHT_TONE, amt);
    return '#' + _c1.getHexString();
  };
  let skyDrawnFor = '';
  function paintSky(w) {
    const P = SKY_PAL[w.key] || SKY_PAL.cloudy;
    const night = !w.day;
    const sig = `${w.key}|${night ? 'n' : 'd'}`;
    if (sig === skyDrawnFor) return;
    skyDrawnFor = sig;

    /* 1) 화면 전체 하늘 — 세로 그라디언트 + 해/달 빛무리 */
    const bg = bgCtx, bw = 128, bh = 256;
    const gb = bg.createLinearGradient(0, 0, 0, bh);
    gb.addColorStop(0, skyColor(P.top, night));
    gb.addColorStop(0.42, skyColor(P.mid, night));
    gb.addColorStop(0.72, skyColor(P.low, night));
    gb.addColorStop(1, skyColor(P.bot, night));
    bg.fillStyle = gb; bg.fillRect(0, 0, bw, bh);

    // 해는 시각에 따라 왼쪽 → 오른쪽으로, 밤에는 달
    const hh = Number(String(w.localTime || '').slice(11, 13));
    const frac = isFinite(hh) ? clamp((hh - 6) / 12, 0, 1) : 0.5;
    const sx = 16 + frac * (bw - 32), sy = 86 - Math.sin(frac * Math.PI) * 44;
    const glow = bg.createRadialGradient(sx, sy, 1, sx, sy, night ? 26 : 46);
    if (night) {
      glow.addColorStop(0, 'rgba(236,240,248,.95)');
      glow.addColorStop(0.16, 'rgba(226,233,245,.55)');
      glow.addColorStop(1, 'rgba(200,214,238,0)');
    } else {
      glow.addColorStop(0, 'rgba(255,249,229,.95)');
      glow.addColorStop(0.22, 'rgba(255,240,203,.58)');
      glow.addColorStop(1, 'rgba(255,235,190,0)');
    }
    const softness = { clear: 1, partly: 0.72, cloudy: 0.28, fog: 0.18, drizzle: 0.18, rain: 0.12, showers: 0.14, snow: 0.35, storm: 0.1 }[w.key] ?? 0.5;
    bg.globalAlpha = softness;
    bg.fillStyle = glow;
    bg.beginPath(); bg.arc(sx, sy, night ? 26 : 46, 0, Math.PI * 2); bg.fill();
    if (night && softness > 0.25) {
      bg.globalAlpha = 0.95; bg.fillStyle = '#F2F5FA';
      bg.beginPath(); bg.arc(sx, sy, night ? 7 : 9, 0, Math.PI * 2); bg.fill();
    }
    bg.globalAlpha = 1;
    bgTex.needsUpdate = true;

    /* 2) 지평선 — 스카이라인과 잔디만, 위는 투명 */
    const g = skyCtx, wd = 512, ht = 256;
    g.clearRect(0, 0, wd, ht);
    const baseY = ht - 26;
    g.globalAlpha = night ? 0.62 : 0.3;
    _c2.set(skyColor(P.sil, night, 0.92));
    if (!night) _c2.lerp(new THREE.Color('#7A7466'), 0.55);
    const silHex = '#' + _c2.getHexString();
    _c1.set(silHex).lerp(new THREE.Color(skyColor(P.sil, night, 0.98)), 0.45);
    const silTop = '#' + _c1.getHexString();
    for (let i = 0; i < 16; i++) {
      const bwd = 20 + (i * 17) % 34, bht = 20 + (i * 37) % 62;
      const tg = g.createLinearGradient(0, baseY - bht, 0, baseY);
      tg.addColorStop(0, silHex);
      tg.addColorStop(1, silTop);
      g.fillStyle = tg;
      g.fillRect(i * 33 - 8, baseY - bht, bwd, bht);
    }
    if (night) {
      g.globalAlpha = 0.92; g.fillStyle = '#F5D89C';
      for (let i = 0; i < 16; i++) {
        const bwd = 20 + (i * 17) % 34, bht = 20 + (i * 37) % 62;
        for (let r = 0; r < Math.floor(bht / 22); r++) for (let c = 0; c < Math.floor(bwd / 14); c++) {
          if ((i * 7 + r * 3 + c * 5) % 4 === 0) continue;
          g.fillRect(i * 33 - 8 + 5 + c * 14, baseY - bht + 8 + r * 22, 5, 7);
        }
      }
    }
    // 지평선 근처 옅은 띠 — 스카이라인이 허공에 뜨지 않게
    const haze = g.createLinearGradient(0, baseY - 44, 0, baseY + 6);
    haze.addColorStop(0, 'rgba(0,0,0,0)');
    haze.addColorStop(1, skyColor(P.low, night));
    g.globalAlpha = 0.26; g.fillStyle = haze;
    g.fillRect(0, baseY - 44, wd, 50);
    g.globalAlpha = night ? 0.3 : 0.55; g.fillStyle = skyColor(P.lawn, night);
    for (let i = 0; i < 26; i++) { g.beginPath(); g.arc(i * 22, baseY + 12, 13, Math.PI, 0); g.fill(); }
    g.globalAlpha = 1;
    skyTex.needsUpdate = true;
  }

  /* ---------- 창밖 날씨: 하늘·구름·비·눈·낮밤 조명 ---------- */
  const WEATHER_KEY = { clear: 1, partly: 1, cloudy: 1, fog: 1, drizzle: 1, rain: 1, showers: 1, snow: 1, storm: 1 };
  const RAINY = new Set(['drizzle', 'rain', 'showers', 'storm']);
  const wGroup = new THREE.Group();
  scene.add(wGroup);

  // 구름 — 판 하나를 공유하고 층마다 조금씩 흘려보낸다
  const cloudMat = new THREE.MeshLambertMaterial({
    color: '#F8F5EC', transparent: true, opacity: 0.92, depthWrite: false, emissive: '#FFFFFF', emissiveIntensity: 0.06,
  });
  const CLOUD_N = isSmall() ? 5 : 8;
  const clouds = [];
  for (let i = 0; i < CLOUD_N; i++) {
    const cg = new THREE.Group();
    const s = rnd(0.5, 0.86);
    const n = 4 + (i % 3);
    for (let k = 0; k < n; k++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(rnd(0.8, 1.4) * s, 9, 6), cloudMat);
      m.position.set(rnd(-2.9, 2.9) * s, rnd(-0.2, 0.3) * s, rnd(-0.6, 0.6) * s);
      m.scale.set(1, rnd(0.4, 0.55), 1);
      cg.add(m);
    }
    cg.position.set(-22 + i * (44 / Math.max(1, CLOUD_N - 1)) + rnd(-2.5, 2.5), rnd(10.6, 14.2), rnd(-16.4, -12.4));
    cg.renderOrder = -1;
    cg.userData.v = rnd(0.28, 0.7) * (i % 2 ? 1 : -1);
    wGroup.add(cg);
    clouds.push(cg);
  }

  // 비 — 건물 밖(창밖) 영역에만 떨어지는 선분
  const RAIN_N = isSmall() ? 420 : 800;
  const rainGeo = new THREE.BufferGeometry();
  const rainPos = new Float32Array(RAIN_N * 6);
  const rainDrop = [];
  const outsidePoint = () => {
    for (let k = 0; k < 10; k++) {
      const x = rnd(-23, 23), z = rnd(-17.5, 13);
      if (Math.abs(x) > 10.9 || Math.abs(z) > 7.9) return [x, z];
    }
    return [13.2, 0];
  };
  for (let i = 0; i < RAIN_N; i++) {
    const [x, z] = outsidePoint();
    rainDrop.push({ x, z, y: rnd(-1, 16), v: rnd(12, 19), len: rnd(0.75, 1.35) });
  }
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.LineBasicMaterial({ color: '#8DA3B4', transparent: true, opacity: 0.0, depthWrite: false });
  const rainMesh = new THREE.LineSegments(rainGeo, rainMat);
  rainMesh.frustumCulled = false;
  wGroup.add(rainMesh);

  // 눈 — 천천히 흔들리며 내리는 점
  const SNOW_N = isSmall() ? 420 : 760;
  const snowGeo = new THREE.BufferGeometry();
  const snowPos = new Float32Array(SNOW_N * 3);
  const snowFlake = [];
  for (let i = 0; i < SNOW_N; i++) {
    const [x, z] = outsidePoint();
    snowFlake.push({ x, z, y: rnd(-1, 15), v: rnd(0.5, 1.15), ph: rnd(0, 6.28), amp: rnd(0.08, 0.3) });
  }
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  const snowMat = new THREE.PointsMaterial({ color: '#FFFFFF', size: isSmall() ? 0.22 : 0.2, transparent: true, opacity: 0.0, depthWrite: false, sizeAttenuation: true });
  const snowMesh = new THREE.Points(snowGeo, snowMat);
  snowMesh.frustumCulled = false;
  wGroup.add(snowMesh);

  // 밤 실내등 — 낮에는 꺼 두고 해가 지면 1F·2F에 따뜻한 빛을 올린다
  const lampLow = new THREE.PointLight('#FFD9A4', 0, 26, 2);
  lampLow.position.set(0.2, 2.55, 0.4);
  const lampHigh = new THREE.PointLight('#FFD9A4', 0, 24, 2);
  lampHigh.position.set(0.2, 6.5, 0.4);
  wGroup.add(lampLow, lampHigh);

  const wLight = { sun: 2.3, hemi: 0.58, amb: 0.15, fill: 0.34, exp: 1.0, lamp: 0, cloud: 0.9 };
  const wTarget = { ...wLight };
  let weather = { key: 'cloudy', day: true, cloud: 70 };
  let flashT = 0;

  const cloudCountFor = k => (k === 'clear' ? 2 : k === 'partly' ? 5 : k === 'fog' ? 3 : CLOUD_N);
  function applyWeatherLook(w) {
    const P = SKY_PAL[w.key] || SKY_PAL.cloudy;
    const night = !w.day;
    paintSky(w);
    scene.fog.color = new THREE.Color(skyColor(P.fog, night));
    const fogFar = { clear: 140, partly: 128, cloudy: 118, fog: 78, drizzle: 108, rain: 104, showers: 102, snow: 96, storm: 92 }[w.key] ?? 118;
    const fogNear = { clear: 78, partly: 68, cloudy: 58, fog: 26, drizzle: 52, rain: 48, showers: 46, snow: 44, storm: 38 }[w.key] ?? 58;
    scene.fog.near = fogNear; scene.fog.far = fogFar;

    const sunI = night ? 0.2 : ({ clear: 2.3, partly: 2.05, cloudy: 1.2, fog: 0.8, snow: 1.0, storm: 0.55 }[w.key] ?? 0.9);
    wTarget.sun = sunI;
    wTarget.hemi = night ? 0.24 : (w.key === 'clear' ? 0.62 : w.key === 'cloudy' ? 0.5 : 0.46);
    wTarget.amb = night ? 0.09 : 0.15;
    wTarget.fill = night ? 0.18 : 0.34;
    wTarget.exp = night ? 0.86 : 1.0;
    wTarget.lamp = night ? 1 : 0;

    sun.color.set(night ? '#9FB4CF' : (w.key === 'clear' || w.key === 'partly' ? '#FFF1CE' : '#EDEFF2'));
    // 낮에는 시각에 따라 해의 방향을 동쪽 → 서쪽으로 옮긴다
    if (!night && w.localTime) {
      const hh = Number(String(w.localTime).slice(11, 13));
      if (isFinite(hh)) {
        const a = clamp((hh - 6) / 12, 0, 1) * Math.PI;
        sun.position.set(-Math.cos(a) * 19, Math.sin(a) * 18 + 3.5, 12);
      }
    } else if (night) sun.position.set(-10, 14, 16);

    cloudMat.color.set(night ? '#5A6374' : (w.key === 'storm' ? '#9AA2AA' : w.key === 'rain' || w.key === 'snow' ? '#E7E8E6' : '#F8F5EC'));
    cloudMat.opacity = w.key === 'clear' ? 0.42 : w.key === 'partly' ? 0.6 : w.key === 'fog' ? 0.42 : w.key === 'storm' ? 0.82 : 0.72;
    const count = cloudCountFor(w.key);
    clouds.forEach((c, i) => {
      c.visible = i < count;
      c.userData.scale = w.key === 'storm' || w.key === 'rain' ? 1.28 : w.key === 'clear' || w.key === 'partly' ? 0.85 : 1.05;
    });
    rainMat.opacity = w.key === 'storm' ? 0.62 : w.key === 'drizzle' ? 0.34 : 0.52;
    rainMat.color.set(night ? '#9FB4C6' : (w.key === 'drizzle' ? '#93A7B4' : '#6F8697'));
    rainMesh.visible = RAINY.has(w.key);
    snowMat.opacity = w.key === 'snow' ? 0.95 : 0;
    snowMesh.visible = w.key === 'snow';
    flashT = 0;
  }

  function setWeather(w) {
    if (!w || !WEATHER_KEY[w.key]) w = { ...w, key: 'cloudy' };
    weather = { ...weather, ...w };
    applyWeatherLook(weather);
  }
  const getWeather = () => ({ ...weather });

  paintSky(weather);
  applyWeatherLook(weather);

  function updateWeather(dt) {
    // 구름은 늘 조금씩 흐른다
    for (const c of clouds) {
      c.position.x += c.userData.v * dt;
      if (c.position.x > 26) c.position.x = -26;
      if (c.position.x < -26) c.position.x = 26;
      const sc = damp(c.scale.x, c.userData.scale || 1, 3, dt);
      c.scale.setScalar(sc);
    }
    // 비
    if (rainMesh.visible) {
      for (let i = 0; i < RAIN_N; i++) {
        const d = rainDrop[i];
        d.y -= d.v * dt;
        if (d.y < -0.6) { d.y = rnd(14, 17); d.v = rnd(11, 17); }
        const o = i * 6;
        rainPos[o] = d.x; rainPos[o + 1] = d.y; rainPos[o + 2] = d.z;
        rainPos[o + 3] = d.x + 0.05; rainPos[o + 4] = d.y + d.len; rainPos[o + 5] = d.z;
      }
      rainGeo.attributes.position.needsUpdate = true;
    }
    // 눈
    if (snowMesh.visible) {
      for (let i = 0; i < SNOW_N; i++) {
        const f = snowFlake[i];
        f.y -= f.v * dt;
        f.ph += dt * 1.4;
        if (f.y < -0.4) { f.y = rnd(12, 15); const q = outsidePoint(); f.x = q[0]; f.z = q[1]; }
        const o = i * 3;
        snowPos[o] = f.x + Math.sin(f.ph) * f.amp;
        snowPos[o + 1] = f.y;
        snowPos[o + 2] = f.z + Math.cos(f.ph * 0.8) * f.amp;
      }
      snowGeo.attributes.position.needsUpdate = true;
    }
    // 조명·노출은 부드럽게 이동
    wLight.sun = damp(wLight.sun, wTarget.sun, 2.4, dt);
    wLight.hemi = damp(wLight.hemi, wTarget.hemi, 2.4, dt);
    wLight.amb = damp(wLight.amb, wTarget.amb, 2.4, dt);
    wLight.fill = damp(wLight.fill, wTarget.fill, 2.4, dt);
    wLight.exp = damp(wLight.exp, wTarget.exp, 2.4, dt);
    wLight.lamp = damp(wLight.lamp, wTarget.lamp, 1.6, dt);
    sun.intensity = wLight.sun;
    sunFill.intensity = wLight.fill;
    hemi.intensity = wLight.hemi;
    amb.intensity = wLight.amb;
    /* 워크스루에서는 1F 천장(2F 슬래브) 그늘이 너무 어두워 실내가 묻힌다 — 안에 있을 때만 조금 밝힌다 */
    if (walk && walk.active) { hemi.intensity *= 1.55; amb.intensity += 0.22; }
    renderer.toneMappingExposure = wLight.exp;
    lampLow.intensity = wLight.lamp * 13;
    lampHigh.intensity = wLight.lamp * 10;
    // 뇌우 — 아주 짧은 번쩍임
    if (weather.key === 'storm') {
      flashT -= dt;
      if (flashT <= 0) flashT = rnd(4.5, 11);
      const f = flashT < 0.14 ? 1.6 : 0;
      lampHigh.intensity = wLight.lamp * 10 + f;
      skyMat.color.setScalar(flashT < 0.1 ? 1.5 : 1);
    } else if (skyMat.color.r !== 1) skyMat.color.setScalar(1);
  }

  const tree = (x, z, s) => {
    AB.cyl(0.16 * s, 0.2 * s, 1.5 * s, '#8A6C4C', [x, 0.75 * s, z], [0, 0, 0], 8);
    AB.sph(0.95 * s, '#8FAE74', [x, 2.0 * s, z], [0, 0, 0], [1, 0.92, 1], 12);
    AB.sph(0.7 * s, '#A6C489', [x + 0.5 * s, 2.5 * s, z - 0.2 * s], [0, 0, 0], [1, 0.9, 1], 12);
    AB.sph(0.62 * s, '#7E9C66', [x - 0.5 * s, 2.3 * s, z + 0.3 * s], [0, 0, 0], [1, 0.9, 1], 12);
  };
  tree(-13.2, 6.2, 1.05);
  tree(-13.8, 2.4, 0.8);
  tree(13.6, -4.6, 1.0);
  tree(6.6, -9.2, 0.9);
  tree(-4.2, -9.6, 0.75);
  // 앞뜰 잔디 · 포장 경계
  AB.box(6.2, 0.12, 3.2, '#BCCBA2', [-6.6, -0.18, 8.6]);
  AB.box(4.6, 0.1, 2.4, '#C8D4B2', [-6.6, -0.12, 8.6]);

  const archMesh = AB.build(archMat, { cast: true, receive: true });
  if (archMesh) scene.add(archMesh);
  const archGlowMesh = AG.build(new THREE.MeshBasicMaterial({ vertexColors: true }), { cast: false, receive: false });
  if (archGlowMesh) scene.add(archGlowMesh);

  // 1F만 볼 때 걷어내는 2층 부재 (층간 슬래브 · 위층 유리벽 · 옥상)
  const arch2 = new THREE.Group();
  [slabGlass, slabGrid].forEach(o => { scene.remove(o); arch2.add(o); });
  scene.remove(upperShell); arch2.add(upperShell);
  scene.add(arch2);

  /* ---------- 선택 · 클릭 ---------- */
  const floorOf = new Map();
  const SLAB_PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(3.62 + 0.165));
  let selectedId = null;
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  function ownerFloor(id) { return floors[floorOf.get(id) || '1f']; }

  function select(id, silent) {
    selectedId = id;
    for (const f of Object.values(floors)) f.clearSelect();
    const f = ownerFloor(id);
    if (f) f.select(id);
    /* focus() 안에서 부를 때는 silent — onSelect → focus → select 무한 재귀를 막는다 */
    if (!silent) onSelect && onSelect(id);
  }
  function clearSelect() {
    selectedId = null;
    for (const f of Object.values(floors)) f.clearSelect();
  }

  function pick(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    // 두 층의 히트를 한 번에 모아 거리순으로 본다 — 캐릭터가 회의 테이블보다 우선
    const hits = [];
    /* 구역 줌(ops·tech·studio) 중에도 그 층을 집을 수 있게 — 보여 주는 층 기준으로 거른다 */
    const viewFloor = (PRESETS[currentFloor] || PRESETS.all).floor || 'all';
    for (const f of Object.values(floors)) {
      if (!f.root.visible) continue;
      if (viewFloor !== 'all' && f.floor !== viewFloor) continue;
      hits.push(...raycaster.intersectObjects(f.pickables, false));
    }
    if (!hits.length) return null;
    hits.sort((a, b) => a.distance - b.distance);
    // '건물 전체'에서 2F 바닥을 누르면 광선이 1F까지 뚫고 내려간다 — 슬래브에 먼저 막히면 1F 히트는 버린다
    let slabD = Infinity;
    if (currentFloor === 'all') {
      const p = new THREE.Vector3();
      if (raycaster.ray.intersectPlane(SLAB_PLANE, p)) {
        if (Math.abs(p.x) <= 9.85 && Math.abs(p.z) <= 6.85) slabD = raycaster.ray.origin.distanceTo(p);
      }
    }
    let meeting = null;
    for (const h of hits) {
      const u = h.object.userData;
      const belowSlab = h.distance > slabD + 0.01 && (floorOf.get(u.agentId) || '1f') === '1f';
      if (u.agentId && !belowSlab) return { type: 'agent', id: u.agentId };
      if (u.approval && !belowSlab) return { type: 'approval' };
      if (u.collab) { if (h.object.parent && h.object.parent.visible) return { type: 'collab' }; continue; }
      if (u.meeting && !meeting && !belowSlab) meeting = { type: 'meeting' };
    }
    return meeting;
  }
  function setHover(clientX, clientY) {
    const hit = pick(clientX, clientY);
    canvas.classList.toggle('pointing', !!hit);
    return hit;
  }

  let down = null;
  const activePtr = new Set();
  let multiTouch = false;
  canvas.addEventListener('pointerdown', e => {
    activePtr.add(e.pointerId);
    if (activePtr.size > 1) multiTouch = true;      // 두 손가락 확대는 클릭으로 치지 않는다
    down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
    canvas.classList.add('dragging');
  });
  const endPointer = e => {
    activePtr.delete(e.pointerId);
    canvas.classList.remove('dragging');
    const wasMulti = multiTouch;
    if (!activePtr.size) multiTouch = false;
    const d = down;
    down = null;
    if (!d) return;
    if (e.pointerId !== d.id || wasMulti || e.type === 'pointercancel') return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    const quick = performance.now() - d.t < 600;
    if (Math.hypot(dx, dy) > 7 || !quick) return;
    if (e.target !== canvas) return;
    const hit = pick(e.clientX, e.clientY);
    if (!hit) return;
    if (hit.type === 'agent') select(hit.id);
    else if (hit.type === 'approval') onApproveDesk && onApproveDesk();
    else if (hit.type === 'meeting') onMeeting && onMeeting();
    else if (hit.type === 'collab') onCollab && onCollab();
  };
  window.addEventListener('pointerup', endPointer);
  window.addEventListener('pointercancel', endPointer);
  let hoverTimer = 0;
  canvas.addEventListener('pointermove', e => {
    if (down) return;
    const now = performance.now();
    if (now - hoverTimer < 70) return;
    hoverTimer = now;
    setHover(e.clientX, e.clientY);
  });
  canvas.addEventListener('pointerleave', () => canvas.classList.remove('pointing'));
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); running = false; }, false);
  canvas.addEventListener('webglcontextrestored', () => { running = true; shadowBaked = false; onResize(); }, false);

  /* ---------- 카메라 프리셋 (1F · 2F · 전체 건물) ---------- */
  const boxPoints = (x0, x1, y0, y1, z0, z1) => {
    const out = [];
    for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) out.push([x, y, z]);
    return out;
  };
  /* 층을 고르면 조금 더 위에서 내려다봐 바닥 면이 크게 보이게 한다 */
  const DIR_ALL = VIEW_DIR.clone();
  const DIR_FLOOR = V3(0.82, 1.5, 0.98).normalize();
  /* 프리셋 하나 = 카메라 시점 하나. 층 탭(all·1f·2f)과 구역 줌(ops·tech·studio)이 같은 표를 쓴다.
     points는 '이 상자가 화면에 다 들어오게' zoom을 계산하는 데만 쓴다. */
  const PRESETS = {
    'all': { label: '건물 전체', floor: 'all', target: V3(0.3, 3.25, -0.3), dir: DIR_ALL, points: boxPoints(-12.0, 11.8, -0.4, 8.2, -7.8, 7.8) },
    '1f': { label: '1F 운영실', floor: '1f', target: V3(0.35, 1.8, -0.35), dir: DIR_FLOOR, points: boxPoints(-9.8, 9.8, 0.0, 3.8, -6.8, 6.8) },
    '2f': { label: '2F 기술실', floor: '2f', target: V3(0.35, 5.75, -0.35), dir: DIR_FLOOR, points: boxPoints(-9.8, 9.8, 3.95, 7.7, -6.8, 6.8) },
    /* 구역 줌 — 1F 운영실(총괄·기획·검토·콘텐츠·가족·기록·실행 대행 + v4.5 협업실) · 2F 기술실(오른쪽 6자리) · 창작 스튜디오(왼쪽 3자리) */
    'ops': { label: '1F 운영실', floor: '1f', target: V3(1.9, 1.75, 0.35), dir: DIR_FLOOR, points: boxPoints(-6.8, 8.4, 0.0, 3.7, -4.7, 5.8) },
    'tech': { label: '2F 기술실', floor: '2f', target: V3(4.0, 5.55, -1.05), dir: DIR_FLOOR, points: boxPoints(0.3, 7.8, 4.1, 7.1, -4.7, 2.3) },
    'studio': { label: '창작 스튜디오', floor: '2f', target: V3(-3.9, 5.45, -1.1), dir: DIR_FLOOR, points: boxPoints(-7.6, -0.3, 4.1, 7.1, -4.9, 2.3) },
  };
  /* 구역 버튼·오피스 투어 순서 — 1F 운영실 → 2F 기술실 → 창작 스튜디오 → 전체 뷰 */
  const ZONES = ['ops', 'tech', 'studio', 'all'];
  let currentZone = '1f';
  let camAnim = null;
  let currentFloor = 'all';

  /* 프리셋마다 상자를 실제 화면에 투영해 필요한 zoom을 계산한다 (세로 화면·회전에도 안전) */
  const _rot = new THREE.Matrix4();
  const _pv = new THREE.Vector3();
  function zoomForPreset(p) {
    camera.updateMatrixWorld();
    _rot.extractRotation(camera.matrixWorld).invert();
    let mx = 0.1, my = 0.1;
    for (const pt of p.points) {
      _pv.set(pt[0], pt[1], pt[2]).sub(p.target).applyMatrix4(_rot);
      mx = Math.max(mx, Math.abs(_pv.x));
      my = Math.max(my, Math.abs(_pv.y));
    }
    return clamp(Math.min(baseHalfW / mx, baseHalfH / my) * 0.94, controls.minZoom, controls.maxZoom);
  }

  const ease = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

  const _dirTmp = new THREE.Vector3();
  function setFloor(key, instant = false) {
    if (walk && walk.active) return;   // 워크스루 중에는 미니어처 시점을 건드리지 않는다
    currentFloor = key;
    const p = PRESETS[key] || PRESETS.all;
    const target = p.target.clone();
    const fromT = controls.target.clone();
    const fromD = camera.position.clone().sub(controls.target).normalize();
    const toD = p.dir.clone();
    // 목적 방향에서 필요한 zoom을 먼저 계산해 두고 되돌린다
    camera.position.copy(target).addScaledVector(toD, 56);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    const zoom = zoomForPreset(p);
    camera.position.copy(fromT).addScaledVector(fromD, 56);
    camera.lookAt(fromT);
    camera.updateMatrixWorld();
    if (instant) {
      controls.target.copy(target);
      camera.zoom = zoom;
      camera.position.copy(target).addScaledVector(toD, 56);
      camera.lookAt(target);
      camera.updateProjectionMatrix();
      controls.update();
      camAnim = null;
    } else {
      camAnim = { t: 0, dur: 0.95, start: performance.now(), fromT, toT: target, fromD, toD, fromZ: camera.zoom, toZ: zoom };
    }
    // 1F 보기·1F 구역 줌에서는 2층 부재를 잠시 감춰 1층이 가려지지 않게 한다
    const base = p.floor || 'all';
    const hide2 = base === '1f';
    floors['2f'].root.visible = !hide2;
    arch2.visible = !hide2;
    renderer.shadowMap.needsUpdate = true;
  }
  setFloor('all', true);

  /* ---------- 구역 줌 · 오피스 투어 ---------- */
  let onZone = null;                 // (zone) => void
  let tour = null;                   // { i, t, paused }
  let onTour = null;                 // (state) => void
  function setZone(key) {
    if (walk.active) exitWalk();
    if (!PRESETS[key]) key = 'all';
    currentZone = key;
    setFloor(key, false);
    if (onZone) onZone(key);
  }
  function tourState() {
    return tour
      ? { active: true, paused: tour.paused, i: tour.i, key: ZONES[tour.i], label: PRESETS[ZONES[tour.i]].label, count: ZONES.length }
      : { active: false, paused: false, i: 0, key: null, label: '', count: ZONES.length };
  }
  function emitTour() { if (onTour) onTour(tourState()); }
  function startTour() {
    if (walk.active) exitWalk();
    tour = { i: 0, t: 0, paused: false };
    const key = ZONES[0];
    setFloor(key, false);
    currentZone = key;
    if (onZone) onZone(key);
    emitTour();
  }
  function stopTour() {
    if (!tour) return;
    tour = null;
    emitTour();
  }
  function tourPause(v) {
    if (!tour) return;
    tour.paused = v == null ? !tour.paused : !!v;
    emitTour();
  }
  function stepTour(dt) {
    if (!tour || tour.paused) return;
    tour.t += dt;
    const hold = 3.6 + 0.95;          // 이동 0.95초 + 머무름 3.6초
    if (tour.t >= hold) {
      tour.t = 0;
      tour.i = (tour.i + 1) % ZONES.length;
      const key = ZONES[tour.i];
      currentZone = key;
      setFloor(key, false);
      if (onZone) onZone(key);
      emitTour();
    }
  }

  function stepCamera(dt) {
    if (!camAnim) return;
    camAnim.t = (performance.now() - camAnim.start) / (camAnim.dur * 1000);
    const k = ease(Math.min(1, camAnim.t));
    controls.target.lerpVectors(camAnim.fromT, camAnim.toT, k);
    camera.zoom = lerp(camAnim.fromZ, camAnim.toZ, k);
    _dirTmp.lerpVectors(camAnim.fromD, camAnim.toD, k).normalize();
    camera.position.copy(controls.target).addScaledVector(_dirTmp, 56);
    camera.lookAt(controls.target);
    camera.updateProjectionMatrix();
    if (camAnim.t >= 1) camAnim = null;
  }
  function resetView() { if (walk.active) exitWalk(); setFloor(currentFloor, false); }
  function zoomBy(f) {
    if (walk.active) return;
    camera.zoom = clamp(camera.zoom * f, controls.minZoom, controls.maxZoom);
    camera.updateProjectionMatrix();
  }
  function focus(id) {
    if (!id) return;
    const f = ownerFloor(id);
    if (!f) return;
    /* 워크스루 중에는 시점을 빼앗지 않는다 — 누가 어디 있는지만 표시 */
    if (walk.active) { select(id, true); return; }
    const fl = floorOf.get(id) || '1f';
    const a = f.agents.get(id);
    /* 그 사람이 있는 구역으로 함께 줌인한다 (1F 운영실 · 2F 기술실 · 창작 스튜디오) */
    const zone = fl === '2f' ? (a && a.pos.x < 0.2 ? 'studio' : 'tech') : 'ops';
    stopTour();
    currentZone = zone;
    setFloor(zone, false);
    if (onZone) onZone(zone);
    select(id, true);
  }

  /* ================================================================ 워크스루 (v4.2)
     [🚶 안으로 들어가기] — 현관 문 앞에서 사람 눈높이(1.7m)로
     1F 현관 → 복도·레몬 데스크 → 결재 데스크 → 회의·검토 테이블 → 계단 →
     2F 기술실 → 창작 스튜디오까지 걸어 들어간다.
     · 미니어처(직교) 카메라는 그대로 두고 원근 카메라를 하나 더 쓴다. 두 화면은 짧은 디졸브로 잇는다.
     · 화면 끌기 = 시선 / 휠·핀치 = 앞뒤 / 두 손가락·WASD = 옆걸음(자유 둘러보기)
     · 바닥 높이는 지점마다 정해져 있고(1F 1.7m · 2F 5.65m), 자유 이동은 그 층 안에서만 움직인다. */
  const EYE1 = 1.7, EYE2 = LEVEL2 + 1.7;
  const WALK_SPEED = 2.15;            // m/s — 사람이 사무실을 가로지르는 정도
  /* 현관 포치 안(x -11.3~-9.5)에서 문을 바라본 자리 — 더 밖으로 나가면 포치 벽에 가린다 */
  const WDoorEye = V3(-11.05, 1.72, 5.0);
  const WDoorAim = V3(-9.45, 1.72, 5.0);                    // 바라보는 곳 = 출입문
  const WDoorDir = WDoorAim.clone().sub(WDoorEye).normalize();
  const WDoorYaw = Math.atan2(-WDoorDir.x, -WDoorDir.z);
  /* 미니어처 → 워크스루 디졸브용 막 (짧게 덮었다가 걷는다) */
  const diveVeil = document.createElement('div');
  diveVeil.className = 'dive-veil';
  diveVeil.setAttribute('aria-hidden', 'true');
  wrap.appendChild(diveVeil);
  let veilOn = false;
  const veilAlpha = v => {
    const a = Math.max(0, Math.min(1, v));
    if (!veilOn && a <= 0) return;             // 이미 걷힌 막은 다시 쓰지 않는다
    diveVeil.style.opacity = String(a);
    veilOn = a > 0.001;
    /* 다 걷히면 DOM에서도 치운다 — 남은 반투명 레이어가 화면을 덮지 않도록 */
    diveVeil.style.display = veilOn ? 'block' : 'none';
  };
  /* 한 지점 = { key, label, hint, pos, look, via, dwell }. via는 '직전 지점 → 여기'로 걸어갈 때 지나는 길목. */
  const WSTOPS = [
    { key: 'gate', label: '1F 현관', hint: '현관 앞 — 문이 열려 있습니다',
      pos: [-9.1, EYE1, 4.95], look: [-6.4, 1.5, 3.6], dwell: 3.2 },
    { key: 'lemon', label: '1F 복도 · 레몬 데스크', hint: '레몬 정면 — 결재 대기 손이 보입니다',
      pos: [-1.25, EYE1, -2.05], look: [-0.2, 1.2, 1.5], dwell: 4.4,
      via: [[-7.6, EYE1, 4.3], [-5.5, EYE1, 3.1], [-5.45, EYE1, 1.9], [-5.95, EYE1, 1.1], [-5.95, EYE1, -1.25], [-2.6, EYE1, -1.25]] },
    { key: 'approval', label: '1F 결재 데스크', hint: '결재함 — 오늘 안건이 쌓여 있습니다',
      pos: [-6.35, EYE1, 3.95], look: [-6.95, 1.55, 2.45], dwell: 3.6,
      via: [[-2.8, EYE1, -1.25], [-5.6, EYE1, -1.25], [-5.9, EYE1, -0.2], [-5.45, EYE1, 1.7], [-5.4, EYE1, 2.9]] },
    { key: 'meeting', label: '1F 회의·검토 테이블', hint: '회의록 — 검토 자리',
      pos: [1.9, EYE1, 2.8], look: [4.3, 1.25, 4.15], dwell: 3.4,
      via: [[-4.2, EYE1, 3.1], [0.4, EYE1, 3.05]] },
    { key: 'stairs', label: '계단 · 2F 진입', hint: '바깥 계단으로 2층에 올라갑니다',
      pos: [10.85, EYE1, 6.15], look: [10.85, 2.3, 4.2], dwell: 2.6,
      via: [[5.4, EYE1, 2.95], [7.4, EYE1, 2.6], [8.9, EYE1, 2.9], [9.35, EYE1, 3.7], [9.95, EYE1, 4.7], [10.4, EYE1, 5.5]] },
    { key: 'tech', label: '2F 기술실', hint: '개발·품질 데스크',
      pos: [7.0, EYE2, -1.25], look: [2.6, 4.95, 1.5], dwell: 4.2,
      via: [[10.85, 2.8, 4.6], [10.85, 3.9, 3.05], [10.85, 5.2, 1.5], [10.85, EYE2, 0.3], [9.55, EYE2, 0.05], [8.2, EYE2, -0.25], [8.15, EYE2, -1.25]] },
    { key: 'studio', label: '2F 창작 스튜디오', hint: '웹툰 · 소설 · 카피 데스크',
      pos: [-1.6, EYE2, -1.25], look: [-4.6, 5.0, 1.4], dwell: 4.2,
      via: [[3.6, EYE2, -1.25], [0.2, EYE2, -1.25]] },
  ];
  walk = {
    active: false, phase: 'idle', paused: false, free: false,
    i: 0, t: 0, dwell: 0, seg: null, swapped: false,
    pos: new THREE.Vector3(), yaw: 0, pitch: 0,
    prevFloor: 'all', level: 1,
  };
  const REVEAL_IN = 0.16, REVEAL_OUT = 0.34;   // 디졸브 시간(초)
  let onWalk = null;
  function walkState() {
    const s = WSTOPS[walk.i] || WSTOPS[0];
    return {
      active: walk.active, phase: walk.phase, free: walk.free, paused: walk.paused,
      i: walk.i, count: WSTOPS.length, label: s.label, hint: s.hint || '',
      level: walk.level, zone: walk.active ? null : currentZone,
    };
  }
  function emitWalk() { if (onWalk) onWalk(walkState()); }

  const _wLook = new THREE.Vector3();
  function yawPitchOf(pos, look) {
    const dx = look.x - pos.x, dy = look.y - pos.y, dz = look.z - pos.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    return [Math.atan2(-dx / len, -dz / len), Math.asin(clamp(dy / len, -1, 1))];
  }
  function lookPointOf(pos, yaw, pitch, dist = 6) {
    const cp = Math.cos(pitch);
    return V3(pos.x - Math.sin(yaw) * cp * dist, pos.y + Math.sin(pitch) * dist, pos.z - Math.cos(yaw) * cp * dist);
  }
  /* 길목(via)을 지나는 한 구간. 시선(yaw·pitch)도 길목마다 미리 계산해 두고 같이 보간한다. */
  function buildSeg(fromPos, toPos, via, fromLook, toLook) {
    const pts = [fromPos.clone(), ...(via || []).map(p => V3(p[0], p[1], p[2])), toPos.clone()];
    const lens = [0];
    let total = 0;
    for (let i = 1; i < pts.length; i++) { total += pts[i].distanceTo(pts[i - 1]); lens.push(total); }
    const yaws = [], pitches = [];
    let prev = walk.yaw;
    for (let i = 0; i < pts.length; i++) {
      const f = total > 1e-4 ? lens[i] / total : 1;
      _wLook.copy(fromLook).lerp(toLook, f);
      const [y, p] = yawPitchOf(pts[i], _wLook);
      let yy = y;
      while (yy - prev > Math.PI) yy -= Math.PI * 2;
      while (yy - prev < -Math.PI) yy += Math.PI * 2;
      yaws.push(yy); pitches.push(p); prev = yy;
    }
    return { pts, lens, total, dur: clamp(total / WALK_SPEED, 0.55, 9), t: 0, yaws, pitches };
  }
  function segPoint(seg, k) {
    const d = seg.total * clamp(k, 0, 1);
    let i = 1;
    while (i < seg.lens.length - 1 && seg.lens[i] < d) i++;
    const span = Math.max(1e-5, seg.lens[i] - seg.lens[i - 1]);
    const f = clamp((d - seg.lens[i - 1]) / span, 0, 1);
    return seg.pts[i - 1].clone().lerp(seg.pts[i], f);
  }
  function arrAt(arr, k) {
    const n = arr.length - 1;
    const x = clamp(k, 0, 1) * n;
    const i = Math.min(n - 1, Math.floor(x));
    return lerp(arr[i], arr[i + 1], x - i);
  }
  /* 좁은 화면(세로)에서는 조금 넓게 — 실내에서 목이 잘리지 않게 */
  function fitWalkLens() {
    const asp = Math.max(0.2, wrap.clientWidth / Math.max(1, wrap.clientHeight));
    walkCam.aspect = asp;
    walkCam.fov = asp < 1.15 ? 74 : WALK_FOV;
    walkCam.updateProjectionMatrix();
  }
  function applyWalkCam(bob = 0) {
    walkCam.position.set(walk.pos.x, walk.pos.y + bob, walk.pos.z);
    walkCam.rotation.order = 'YXZ';
    walkCam.rotation.set(walk.pitch, walk.yaw, 0);
    walkCam.updateMatrixWorld(true);
  }
  function clampWalkPos(p) {
    p.z = clamp(p.z, -6.25, 6.25);
    if (p.y > 2.9) {                       // 2F — 층 안에서만
      p.y = EYE2;
      p.x = clamp(p.x, -9.3, 9.3);
    } else {                               // 1F — 현관으로만 밖에 나갈 수 있다
      p.y = EYE1;
      p.x = clamp(p.x, -14.6, 11.3);
      if (p.x < -9.4 && (p.z < 3.85 || p.z > 6.15)) p.x = -9.4;
    }
    return p;
  }
  function enterWalk() {
    if (walk.active) return;
    walk.active = true; walk.free = false; walk.paused = false;
    walk.i = 0; walk.seg = null; walk.t = 0;
    walk.prevFloor = currentFloor;
    walk.level = 1;
    stopTour();
    camAnim = null;
    controls.enabled = false;
    clearSelect();
    floors['2f'].root.visible = true;
    arch2.visible = true;
    currentFloor = 'all';
    fitWalkLens();
    walk.pos.copy(WDoorEye);
    walk.yaw = WDoorYaw; walk.pitch = 0;
    walk.swapped = false;
    applyWalkCam(0);
    /* 짧은 디졸브: 막을 덮고 → 그 사이에 원근 카메라로 바꿔 끼우고 → 막을 걷는다 */
    walk.phase = 'reveal';
    walk.t = 0;
    veilAlpha(0);
    /* 화면이 백그라운드로 가 step이 멈춰도 막이 남지 않게 안전장치 */
    setTimeout(() => veilAlpha(0), 900);
    emitWalk();
  }
  function beginWalkAt(i, first) {
    const s = WSTOPS[i];
    if (!s) return;
    walk.i = i;
    walk.level = s.pos[1] > 2.9 ? 2 : 1;
    const toPos = V3(s.pos[0], s.pos[1], s.pos[2]);
    const toLook = V3(s.look[0], s.look[1], s.look[2]);
    let fromPos, fromLook;
    if (first) {
      walk.pos.copy(WDoorEye);
      const [y, p] = yawPitchOf(walk.pos, lookPointOf(walk.pos, WDoorYaw, 0));
      walk.yaw = y; walk.pitch = p;
      fromPos = walk.pos.clone();
      fromLook = lookPointOf(walk.pos, walk.yaw, walk.pitch);
    } else {
      fromPos = walk.pos.clone();
      fromLook = lookPointOf(walk.pos, walk.yaw, walk.pitch);
    }
    walk.seg = buildSeg(fromPos, toPos, s.via, fromLook, toLook);
    walk.phase = 'go';
    walk.t = 0;
    emitWalk();
  }
  function takeOver() {
    if (!walk.active || walk.free) return;
    walk.free = true;
    walk.phase = 'free';
    walk.seg = null;
    emitWalk();
  }
  function exitWalk() {
    if (!walk.active) return;
    walk.active = false; walk.phase = 'idle'; walk.free = false; walk.paused = false;
    walk.seg = null; walk.swapped = false;
    veilAlpha(0);
    camera = orthoCam;
    controls.enabled = true;
    camera.left = -baseHalfW; camera.right = baseHalfW;
    camera.top = baseHalfH; camera.bottom = -baseHalfH;
    currentFloor = walk.prevFloor || 'all';
    /* 현관 문 앞에 서 있던 시선을 이어받아 미니어처 뷰로 뒤로 물러난다 */
    controls.target.copy(WDoorAim);
    camera.position.copy(controls.target).addScaledVector(WDoorDir, 56);
    camera.zoom = 3.2;
    camera.lookAt(controls.target);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    setFloor(currentFloor, false);
    emitWalk();
  }
  function walkPause(v) {
    if (!walk.active) return;
    if (walk.free) { beginWalkAt(walk.i, false); return; }
    walk.paused = v == null ? !walk.paused : !!v;
    emitWalk();
  }
  function walkNext() {
    if (!walk.active) return;
    walk.free = false; walk.paused = false;
    beginWalkAt(Math.min(WSTOPS.length - 1, walk.i + 1), false);
  }
  function walkPrev() {
    if (!walk.active) return;
    walk.free = false; walk.paused = false;
    beginWalkAt(Math.max(0, walk.i - 1), false);
  }
  function walkLookBy(dx, dy) {
    takeOver();
    walk.yaw -= dx * 0.0026;
    walk.pitch = clamp(walk.pitch - dy * 0.0022, -1.05, 0.95);
    applyWalkCam(0);
  }
  function walkMoveBy(dist) {
    takeOver();
    const cp = Math.cos(walk.pitch);
    walk.pos.x += -Math.sin(walk.yaw) * cp * dist;
    walk.pos.z += -Math.cos(walk.yaw) * cp * dist;
    clampWalkPos(walk.pos);
    applyWalkCam(0);
  }
  function walkStrafeBy(dist) {
    takeOver();
    walk.pos.x += Math.cos(walk.yaw) * dist;
    walk.pos.z += -Math.sin(walk.yaw) * dist;
    clampWalkPos(walk.pos);
    applyWalkCam(0);
  }
  function stepWalk(dt) {
    if (!walk.active) { veilAlpha(0); return; }
    if (walk.phase !== 'reveal') veilAlpha(0);   // 디졸브 중이 아니면 막은 걷어 둔다
    if (walk.phase === 'reveal') {
      walk.t += dt;
      if (walk.t < REVEAL_IN) {
        veilAlpha(walk.t / REVEAL_IN);
      } else {
        if (!walk.swapped) {                 // 막이 다 덮인 순간에 원근 카메라로 교체
          walk.swapped = true;
          camera = walkCam;
          walk.pos.copy(WDoorEye);
          walk.yaw = WDoorYaw; walk.pitch = 0;
          fitWalkLens();
          applyWalkCam(0);
        }
        veilAlpha(1 - (walk.t - REVEAL_IN) / REVEAL_OUT);
      }
      if (walk.t >= REVEAL_IN + REVEAL_OUT) { veilAlpha(0); beginWalkAt(0, true); }
      return;
    }
    if (walk.phase === 'go' && walk.seg) {
      if (walk.paused) { applyWalkCam(0); return; }
      const seg = walk.seg;
      seg.t = Math.min(1, seg.t + dt / seg.dur);
      const k = ease(seg.t);
      walk.pos.copy(segPoint(seg, k));
      walk.yaw = arrAt(seg.yaws, k);
      walk.pitch = arrAt(seg.pitches, k);
      const bob = Math.sin(seg.total * seg.t * 7.6) * 0.016 * Math.sin(Math.PI * seg.t);
      applyWalkCam(bob);
      if (seg.t >= 1) {
        walk.phase = 'dwell';
        walk.dwell = WSTOPS[walk.i].dwell || 3.6;
        walk.t = 0;
        emitWalk();
      }
      return;
    }
    if (walk.phase === 'dwell') {
      applyWalkCam(0);
      if (walk.paused) return;
      walk.t += dt;
      if (walk.t >= walk.dwell) {
        if (walk.i >= WSTOPS.length - 1) takeOver();   // 마지막 지점 → 자유 둘러보기
        else beginWalkAt(walk.i + 1, false);
      }
      return;
    }
    applyWalkCam(0);
  }

  /* 워크스루 조작 — 그 모드일 때만 돈다(미니어처에서는 OrbitControls가 그대로) */
  const wPt = new Map();
  let wDrag = null, wPinch = 0;
  canvas.addEventListener('pointerdown', e => {
    if (!walk.active) return;
    wPt.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (wPt.size === 1) wDrag = { x: e.clientX, y: e.clientY };
    if (wPt.size === 2) { const [a, b] = [...wPt.values()]; wPinch = Math.hypot(a.x - b.x, a.y - b.y); wDrag = null; }
  });
  canvas.addEventListener('pointermove', e => {
    if (!walk.active || !wPt.has(e.pointerId)) return;
    const prev = wPt.get(e.pointerId);
    wPt.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (wPt.size >= 2) {
      const [a, b] = [...wPt.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (wPinch) walkMoveBy((d - wPinch) * 0.014);
      wPinch = d;
      return;
    }
    if (!wDrag) return;
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    if (Math.abs(dx) + Math.abs(dy) > 0.4) walkLookBy(dx, dy);
  });
  const walkEndPointer = e => {
    wPt.delete(e.pointerId);
    if (wPt.size < 2) wPinch = 0;
    if (!wPt.size) wDrag = null;
  };
  window.addEventListener('pointerup', walkEndPointer);
  window.addEventListener('pointercancel', walkEndPointer);
  canvas.addEventListener('wheel', e => {
    if (!walk.active) return;
    e.preventDefault();
    walkMoveBy(-e.deltaY * 0.0016);
  }, { passive: false });
  window.addEventListener('keydown', e => {
    if (!walk.active) return;
    const tag = (e.target && e.target.tagName) || '';
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return;
    const m = e.shiftKey ? 0.9 : 0.34;
    if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') { walkMoveBy(m); e.preventDefault(); }
    else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') { walkMoveBy(-m); e.preventDefault(); }
    else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') { walkStrafeBy(-m); e.preventDefault(); }
    else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') { walkStrafeBy(m); e.preventDefault(); }
  });

  /* ---------- 레이블 투영 ---------- */
  function project(id) {
    const f = ownerFloor(id);
    if (!f || !f.root.visible) return null;
    return f.project(id);
  }

  /* ---------- 데이터 ---------- */
  function setData(list) {
    const byFloor = { '1f': [], '2f': [] };
    for (const rec of list) {
      const fl = rec.floor === '2f' ? '2f' : '1f';
      floorOf.set(rec.id, fl);
      byFloor[fl].push(rec);
    }
    for (const [fl, arr] of Object.entries(byFloor)) floors[fl].setData(arr);
  }
  /* 결재함 기준 대기 건수 — app.js가 확인하지 않은 안건을 담당별로 세어 넣는다 */
  function setPending(obj) {
    for (const f of Object.values(floors)) f.setPending(obj);
  }

  /* ---------- 크기 ---------- */
  let needFit = true;
  function onResize() {
    const w = wrap.clientWidth, h = wrap.clientHeight;
    if (!w || !h) return;
    const cap = isSmall() ? 1.35 : 1.55;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
    renderer.setSize(w, h, false);
    if (walk.active) {                       // 워크스루 중에는 원근 카메라 렌즈만 맞춘다
      fitWalkLens();
      return;
    }
    fitCamera();
    const p = PRESETS[currentFloor] || PRESETS.all;
    camera.position.copy(controls.target).addScaledVector(p.dir, 56);
    camera.lookAt(controls.target);
    camera.updateMatrixWorld();
    camera.zoom = zoomForPreset(p);
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(() => { onResize(); });
  ro.observe(wrap);
  onResize();

  /* ---------- 애니메이션 ---------- */
  const clock = new THREE.Clock();
  let running = true;
  let paused = false;
  let shadowBaked = false;

  function step(dt) {
    dt = Math.min(dt, 0.1);
    if (!walk.active) { stepTour(dt); stepCamera(dt); }
    stepWalk(dt);
    if (!walk.active) controls.update();
    camera.updateMatrixWorld();
    updateWeather(dt);
    for (const f of Object.values(floors)) if (f.root.visible) f.step(dt);
  }
  function renderFrame() {
    renderer.render(scene, camera);
    if (!shadowBaked) { shadowBaked = true; renderer.shadowMap.autoUpdate = false; }
    if (onFrame) onFrame();
  }
  function animate() {
    requestAnimationFrame(animate);
    if (!running || paused) return;
    step(Math.min(clock.getDelta(), 0.05));
    renderFrame();
  }
  function advance(sec, dt = 1 / 30, each) {
    const n = Math.max(1, Math.round(sec / dt));
    for (let i = 0; i < n; i++) { step(dt); if (each) each(i, dt); }
    renderFrame();
  }

  let onFrame = null;
  function setFrameHandler(fn) { onFrame = fn; }

  document.addEventListener('visibilitychange', () => {
    running = document.visibilityState === 'visible';
    if (running) clock.getDelta();
  });

  function resize() { onResize(); renderer.render(scene, camera); }
  function setPaused(v) {
    const next = !!v;
    if (paused && !next) clock.getDelta();
    paused = next;
    if (!paused) { onResize(); renderFrame(); }
  }
  function setDeployActive(v) {
    floors['2f'].setDeployActive(v);
    floors['1f'].setDeployActive(v);
  }
  /* v4.5 협업 핑 — collab-feed.json 의 진행·대기 항목 상태를 1F(레몬↔뿌요)에 넘긴다 */
  function setCollab(v) { floors['1f'].setCollab(v); }
  function refreshLabels() { if (onFrame) onFrame(); }

  animate();

  const all = () => [...Object.values(floors).flatMap(f => [...f.agents.values()])];

  return {
    setData, setPending, project, select, clearSelect, focus, resetView, zoomBy, resize, setPaused, setDeployActive, setCollab, refreshLabels,
    setFloor, get floor() { return currentFloor; },
    setZone, get zone() { return currentZone; },
    startTour, stopTour, tourPause,
    enterWalk, exitWalk, walkPause, walkNext, walkPrev,
    get walkActive() { return walk.active; },
    get walkState() { return walkState(); },
    get walkInfo() {
      return { active: walk.active, phase: walk.phase, free: walk.free, paused: walk.paused, i: walk.i, level: walk.level,
        pos: [+walk.pos.x.toFixed(2), +walk.pos.y.toFixed(2), +walk.pos.z.toFixed(2)],
        yaw: +walk.yaw.toFixed(3), pitch: +walk.pitch.toFixed(3), cam: camera === walkCam ? 'perspective' : 'ortho' };
    },
    onWalk: fn => { onWalk = fn; },
    get tourActive() { return !!tour; },
    get tourPaused() { return !!tour && tour.paused; },
    onTour: fn => { onTour = fn; },
    onZone: fn => { onZone = fn; },
    setFrameHandler, renderer, scene, get camera() { return camera; }, controls, step, renderFrame, advance,
    setWeather, getWeather,
    floors,
    /* v4.3 — GLB 로드 현황(검증용). 총원과 받아서 그려진 인원 */
    get glbReady() { return all().filter(a => a.ch.glb?.ready).length; },
    get glbTotal() { return all().filter(a => !!a.ch.glb).length; },
    debug: () => all().map(a => ({
      id: a.id, floor: floorOf.get(a.id), state: a.state, mode: a.mode, path: a.path.length, wp: a.wp,
      pos: [+a.pos.x.toFixed(2), +a.pos.z.toFixed(2)], sit: +a.ch.pose.sit.toFixed(2),
      y: +a.ch.root.position.y.toFixed(2), goal: a.goalKey, spot: a.spot?.key || null,
      glb: !!a.ch.glb?.ready,
    })),
    isReady: true,
  };
}

/* ================================================================ 한 층 */
function createFloor(cfg, LEVEL, D) {
  const FLOOR = cfg.floor || '1f';
  const DECOR = cfg.decor || 'ops';
  const ROOM = cfg.room || ROOM_OPS;
  const DOOR = cfg.door || DOOR_OPS;
  const DESKS = cfg.desks || DESKS_OPS;
  const DESK_OF = cfg.deskOf || DESK_OF_OPS;
  const C = cfg.palette || C_OPS;
  const FLOOR_TAG = cfg.tag || '1F';

  const root = new THREE.Group();
  root.name = 'floor-' + FLOOR;
  root.position.y = LEVEL;
  D.scene.add(root);

  /* 이 층의 모든 지오메트리는 root(층 그룹) 안에서 로컬 좌표로 만든다 */
  const scene = root;
  const camera = D.cam || D.camera;     // 모드를 따라가는 카메라 자리(직교 ↔ 원근)
  const wrap = D.wrap;
  const isSmall = D.isSmall;
  const GROUP_LEVEL = LEVEL;
  /* ---------- 바닥 ---------- */
  const matteM = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const glowM = new THREE.MeshBasicMaterial({ vertexColors: true });
  const screenM = new THREE.MeshBasicMaterial({ color: '#F0F5FC' });

  const B = new Builder();   // 그림자 O (정적)
  const G = new Builder();   // 빛나는 면 (그림자 X)

  // 바닥: 나무 널빤지
  B.box(19.6, 0.42, 13.6, C.floorEdge, [0, -0.24, 0]);
  const plankW = 0.52;
  for (let i = 0; i < Math.ceil(13 / plankW); i++) {
    const z = -6.5 + plankW * (i + 0.5);
    const col = i % 2 ? C.floorA : C.floorB;
    B.box(19, 0.08, plankW - 0.025, col, [0, -0.04, z]);
    // 널빤지 경계선
    B.box(19, 0.004, 0.028, C.floorSeam, [0, 0.002, z - plankW / 2]);
    // 짧은 이음매
    const seamX = -8.6 + ((i * 3.7) % 17);
    B.box(0.03, 0.004, plankW - 0.03, C.floorSeam, [seamX, 0.003, z]);
  }

  // 벽 만들기 (구멍 뚫린 Shape → Extrude)
  function wallShape(width, height, holes) {
    const s = new THREE.Shape();
    s.moveTo(-width / 2, 0); s.lineTo(width / 2, 0); s.lineTo(width / 2, height); s.lineTo(-width / 2, height); s.closePath();
    for (const h of holes) {
      const p = new THREE.Path();
      const [cx, cy, w, hh] = h;
      p.moveTo(cx - w / 2, cy - hh / 2); p.lineTo(cx + w / 2, cy - hh / 2);
      p.lineTo(cx + w / 2, cy + hh / 2); p.lineTo(cx - w / 2, cy + hh / 2); p.closePath();
      s.holes.push(p);
    }
    return s;
  }
  function wallMesh(width, height, holes, depth) {
    const geo = new THREE.ExtrudeGeometry(wallShape(width, height, holes), { depth, bevelEnabled: false, curveSegments: 1 });
    paint(geo, C.wall);
    return geo;
  }
  const WIN = [{ x: -7.3, w: 2.4 }, { x: 0.9, w: 2.4 }, { x: 6.4, w: 2.4 }];
  const winY = 1.92, winH = 1.5;

  // 뒤벽 (z = ROOM.z0)
  const backWallGeo = wallMesh(19.4, ROOM.h, WIN.map(w => [w.x, winY, w.w, winH]), 0.22);
  backWallGeo.translate(0, 0, ROOM.z0 - 0.22);
  const backWall = new THREE.Mesh(backWallGeo, matteM);
  backWall.receiveShadow = true; backWall.castShadow = true;
  scene.add(backWall);

  // 왼벽 (x = ROOM.x0) — 출입문 구멍. 도형 로컬 x 를 z 로 매핑(rotateY(-90°))
  const leftGeo = new THREE.ExtrudeGeometry((() => {
    const s = new THREE.Shape();
    s.moveTo(-6.7, 0); s.lineTo(6.7, 0); s.lineTo(6.7, ROOM.h); s.lineTo(-6.7, ROOM.h); s.closePath();
    const p = new THREE.Path();
    const cz = DOOR.z, w = DOOR.w, hh = DOOR.h, cy = DOOR.h / 2;
    p.moveTo(cz - w / 2, cy - hh / 2); p.lineTo(cz + w / 2, cy - hh / 2);
    p.lineTo(cz + w / 2, cy + hh / 2); p.lineTo(cz - w / 2, cy + hh / 2); p.closePath();
    s.holes.push(p);
    return s;
  })(), { depth: 0.22, bevelEnabled: false, curveSegments: 1 });
  paint(leftGeo, C.wall);
  leftGeo.rotateY(-Math.PI / 2);
  leftGeo.translate(ROOM.x0 + 0.22, 0, 0);
  const leftWall = new THREE.Mesh(leftGeo, matteM);
  leftWall.receiveShadow = true; leftWall.castShadow = true;
  scene.add(leftWall);

  // 벽 하단 몰딩
  B.box(19.2, 0.18, 0.06, C.trim, [0, 0.09, ROOM.z0 + 0.05]);
  B.box(0.06, 0.18, 12.9, C.trim, [ROOM.x0 + 0.05, 0.09, 0]);
  B.box(19.2, 0.07, 0.26, C.wall2, [0, ROOM.h - 0.05, ROOM.z0 - 0.02]);

  // 창문: 유리(빛) + 창틀 + 창턱, 바깥 풍경

  for (const w of WIN) {
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(w.w - 0.1, winH - 0.08), new THREE.MeshBasicMaterial({ color: '#FFEFC4', transparent: true, opacity: 0.30 }));
    pane.position.set(w.x, winY, ROOM.z0 - 0.26);
    scene.add(pane);
    // 창틀
    B.box(w.w + 0.16, 0.1, 0.16, C.trim, [w.x, winY - winH / 2 - 0.03, ROOM.z0 - 0.02]);
    B.box(w.w + 0.16, 0.1, 0.16, C.trim, [w.x, winY + winH / 2 + 0.03, ROOM.z0 - 0.02]);
    B.box(0.1, winH + 0.14, 0.16, C.trim, [w.x - w.w / 2 - 0.03, winY, ROOM.z0 - 0.02]);
    B.box(0.1, winH + 0.14, 0.16, C.trim, [w.x + w.w / 2 + 0.03, winY, ROOM.z0 - 0.02]);
    B.box(0.055, winH, 0.07, C.trim, [w.x, winY, ROOM.z0 - 0.06]);
    B.box(w.w, 0.055, 0.07, C.trim, [w.x, winY + 0.1, ROOM.z0 - 0.06]);
    // 창턱
    B.box(w.w + 0.3, 0.07, 0.34, C.trim, [w.x, winY - winH / 2 - 0.06, ROOM.z0 + 0.12]);
    // 빛줄기(창턱 위 작은 화분)
    B.cyl(0.1, 0.08, 0.12, C.terracotta, [w.x + w.w / 2 - 0.22, winY - winH / 2 + 0.02, ROOM.z0 + 0.12]);
    B.sph(0.11, C.green, [w.x + w.w / 2 - 0.22, winY - winH / 2 + 0.16, ROOM.z0 + 0.12], [0, 0, 0], [1, 0.7, 1]);
  }

  // 바닥에 드는 창빛
  const sunTex = canvasTex(256, 256, (g, w, h) => {
    const rg = g.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w / 2);
    rg.addColorStop(0, 'rgba(255,231,180,0.75)');
    rg.addColorStop(0.6, 'rgba(255,226,170,0.28)');
    rg.addColorStop(1, 'rgba(255,226,170,0)');
    g.fillStyle = rg; g.fillRect(0, 0, w, h);
  });
  const sunPatch = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 4.2), new THREE.MeshBasicMaterial({ map: sunTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  sunPatch.rotation.x = -Math.PI / 2;
  sunPatch.position.set(-4.9, 0.012, -3.9);
  scene.add(sunPatch);

  /* ---------- 출입문 ---------- */
  const doorZ = DOOR.z;
  B.box(0.3, 0.16, DOOR.w + 0.3, C.wood, [ROOM.x0 + 0.11, DOOR.h + 0.02, doorZ]);       // 상인방
  B.box(0.3, DOOR.h, 0.16, C.wood, [ROOM.x0 + 0.11, DOOR.h / 2, doorZ - DOOR.w / 2 - 0.05]);
  B.box(0.3, DOOR.h, 0.16, C.wood, [ROOM.x0 + 0.11, DOOR.h / 2, doorZ + DOOR.w / 2 + 0.05]);
  // 열린 문짝
  const doorHinge = new THREE.Group();
  doorHinge.position.set(ROOM.x0 + 0.16, 0, doorZ + DOOR.w / 2);
  doorHinge.rotation.y = -1.15;
  const DB = new Builder();
  DB.box(0.06, DOOR.h - 0.1, DOOR.w - 0.1, C.woodLt, [0, (DOOR.h - 0.1) / 2, -(DOOR.w - 0.1) / 2]);
  DB.box(0.05, 0.85, DOOR.w - 0.42, C.wood, [0.04, 1.5, -(DOOR.w - 0.1) / 2]);
  DB.sph(0.045, C.metalDk, [0.08, 1.05, -(DOOR.w - 0.12)]);
  const doorLeaf = DB.build(matteM);
  doorHinge.add(doorLeaf);
  scene.add(doorHinge);
  // 문 밖 복도
  B.box(1.8, 0.1, DOOR.w + 1.6, '#C7A87B', [ROOM.x0 - 0.9, 0.02, doorZ]);
  B.box(1.8, 0.1, DOOR.w + 1.6, '#E4D6BB', [ROOM.x0 - 0.9, ROOM.h - 0.1, doorZ]);
  B.box(0.1, ROOM.h, DOOR.w + 1.6, '#DCCBAE', [ROOM.x0 - 1.8, ROOM.h / 2, doorZ]);
  // EXIT 사인
  const exitTex = canvasTex(256, 96, (g, w, h) => {
    g.fillStyle = '#3F7A52'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#F2F8EC'; g.font = 'bold 52px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('EXIT  1F', w / 2, h / 2 + 2);
  });
  const exitSign = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.4), new THREE.MeshBasicMaterial({ map: exitTex }));
  exitSign.position.set(ROOM.x0 + 0.25, DOOR.h + 0.34, doorZ);
  exitSign.rotation.y = Math.PI / 2;
  scene.add(exitSign);

  // 업무 존 카펫
  B.box(10.2, 0.02, 7.4, '#CFC5B1', [3.3, 0.012, -1.3]);
  B.box(9.9, 0.022, 7.1, '#C7BCA6', [3.3, 0.014, -1.3]);
  B.box(9.6, 0.024, 6.8, '#CFC5B1', [3.3, 0.016, -1.3]);

  // 창작 스튜디오 러그 (2F 왼쪽 — 소설·웹툰 담당 자리)
  if (DECOR === 'tech') {
    B.box(7.4, 0.02, 3.3, '#CBD6C3', [-4.1, 0.011, 0.9]);
    B.box(7.0, 0.022, 2.9, '#BFCCB6', [-4.1, 0.013, 0.9]);
  }

  /* ---------- 책상 8개 ---------- */
  const deskProps = {
    claude: 'glasses', gemini: 'camera', family: 'calendar', cloba: 'books',
    lemon: 'trophy', blog: 'plant', reviews: 'parcel', hemory: 'mic',
    runner: 'robot', apps: 'blocks', pipelines: 'graph', qa: 'loupe', icaps: 'blueprint', release: 'rocket',
    novel: 'quill', webtoon: 'panels', gpt: 'notes',
    vooy: 'message', keyring: 'handset', ppuyo: 'collab',
  };
  for (let i = 0; i < DESKS.length; i++) buildDesk(i, DESKS[i], deskProps[Object.keys(DESK_OF).find(k => DESK_OF[k] === i)] || 'plant');

  function buildDesk(i, d, prop) {
    const { x, z } = d;
    // 상판 + 다리 + 서랍
    B.box(1.95, 0.07, 1.0, C.woodLt, [x, 0.75, z]);
    B.box(1.99, 0.035, 1.04, C.wood, [x, 0.712, z]);
    for (const sx of [-0.82, 0.82]) for (const sz of [-0.4, 0.4]) {
      B.cyl(0.035, 0.035, 0.7, C.metal, [x + sx, 0.35, z + sz], [0, 0, 0], 8);
    }
    B.box(0.9, 0.42, 0.06, C.wood, [x, 0.5, z - 0.44]);
    // 모니터 2대 (뒤쪽 z-0.28)
    for (const mx of [-0.44, 0.44]) {
      B.box(0.68, 0.42, 0.05, C.dark, [x + mx, 0.99, z - 0.3]);
      G.box(0.62, 0.36, 0.012, C.screen, [x + mx, 0.99, z - 0.272]);
      B.box(0.1, 0.16, 0.08, C.metalDk, [x + mx, 0.8, z - 0.3]);
      B.box(0.34, 0.025, 0.16, C.metalDk, [x + mx, 0.73, z - 0.29]);
      // 화면 내용(코드 줄)
      for (let k = 0; k < 3; k++) {
        G.box(0.2 + (k % 2) * 0.12, 0.018, 0.004, k === 1 ? '#9FC2E8' : '#C9D9EA', [x + mx - 0.16, 1.06 - k * 0.06, z - 0.265]);
      }
    }
    // 키보드 · 마우스 · 머그
    B.box(0.56, 0.025, 0.18, C.white, [x, 0.79, z + 0.05]);
    B.box(0.06, 0.02, 0.1, C.white, [x + 0.42, 0.785, z + 0.06]);
    B.cyl(0.05, 0.045, 0.1, i % 2 ? '#E4DCCB' : '#CFDCC6', [x - 0.72, 0.83, z + 0.22], [0, 0, 0], 10);
    // 의자
    const cz = z + SEAT_DZ;
    for (const a of [0, 1.26, 2.51, 3.77, 5.03]) {
      B.box(0.34, 0.045, 0.075, C.chairDk, [x + Math.cos(a) * 0.17, 0.075, cz + Math.sin(a) * 0.17], [0, -a, 0]);
      B.cyl(0.028, 0.028, 0.045, '#4B4E52', [x + Math.cos(a) * 0.32, 0.04, cz + Math.sin(a) * 0.32], [0, 0, 0], 8);
    }
    B.cyl(0.035, 0.035, 0.32, C.metal, [x, 0.24, cz], [0, 0, 0], 8);
    B.box(0.56, 0.11, 0.52, C.chair, [x, 0.44, cz]);
    B.box(0.5, 0.5, 0.1, C.chair, [x, 0.74, cz + 0.24], [0.13, 0, 0]);
    B.box(0.44, 0.06, 0.1, C.chairDk, [x, 0.98, cz + 0.27], [0.13, 0, 0]);
    for (const s2 of [-1, 1]) B.box(0.07, 0.07, 0.34, C.chairDk, [x + s2 * 0.25, 0.6, cz + 0.05]);
    // 개인 소품
    const px = x + 0.72, pz = z + 0.26;
    if (prop === 'glasses') { B.torus(0.06, 0.012, C.metalDk, [px, 0.8, pz], [Math.PI / 2, 0, 0]); B.torus(0.06, 0.012, C.metalDk, [px + 0.14, 0.8, pz], [Math.PI / 2, 0, 0]); }
    if (prop === 'camera') { B.box(0.14, 0.1, 0.08, C.dark, [px, 0.81, pz]); B.cyl(0.035, 0.035, 0.06, C.metalDk, [px, 0.81, pz + 0.05], [Math.PI / 2, 0, 0], 10); }
    if (prop === 'calendar') { B.box(0.18, 0.02, 0.24, C.white, [px, 0.79, pz], [0, 0.2, 0]); B.box(0.18, 0.005, 0.06, C.terracotta, [px, 0.803, pz], [0, 0.2, 0]); }
    if (prop === 'books') { B.box(0.2, 0.04, 0.26, '#8C9B7E', [px, 0.79, pz]); B.box(0.19, 0.04, 0.24, '#B08A6A', [px + 0.01, 0.83, pz]); B.box(0.17, 0.035, 0.22, '#7C869A', [px, 0.865, pz + 0.01]); }
    if (prop === 'trophy') { B.cyl(0.05, 0.06, 0.03, C.woodDk, [px, 0.79, pz]); B.cyl(0.02, 0.02, 0.06, C.metalDk, [px, 0.83, pz]); B.cyl(0.05, 0.02, 0.08, '#D8B860', [px, 0.9, pz], [0, 0, 0], 10); }
    if (prop === 'plant') { B.cyl(0.055, 0.045, 0.1, C.terracotta, [px, 0.82, pz]); B.sph(0.09, C.green, [px, 0.92, pz], [0, 0, 0], [1, 0.8, 1]); B.sph(0.06, C.green2, [px + 0.06, 0.88, pz - 0.02]); }
    if (prop === 'parcel') { B.box(0.2, 0.14, 0.16, '#D2AF83', [px, 0.86, pz]); B.box(0.2, 0.015, 0.03, '#E8D9BE', [px, 0.93, pz]); }
    if (prop === 'mic') { B.cyl(0.035, 0.05, 0.03, C.dark, [px, 0.79, pz]); B.cyl(0.012, 0.012, 0.13, C.metalDk, [px, 0.86, pz]); B.sph(0.045, '#9C93B8', [px, 0.94, pz]); }
    if (prop === 'robot') { B.box(0.16, 0.1, 0.13, '#EDE8DC', [px, 0.82, pz]); B.sph(0.055, '#EDE8DC', [px, 0.9, pz]); G.sph(0.02, '#7FE3A8', [px - 0.02, 0.91, pz + 0.045]); G.sph(0.02, '#7FE3A8', [px + 0.025, 0.91, pz + 0.045]); }
    if (prop === 'blocks') { for (const [bx, by, bw, cs] of [[-0.06, 0.8, 0.1, '#8FA9C4'], [0.05, 0.8, 0.09, '#C9B481'], [0, 0.87, 0.08, '#A9BBA0']]) B.box(bw, 0.05, bw, cs, [px + bx, by, pz]); }
    if (prop === 'graph') { B.box(0.26, 0.02, 0.2, '#FBF6E8', [px, 0.795, pz]); for (const [gx, gz] of [[-0.07, -0.04], [0.06, 0.03], [-0.02, 0.06]]) G.box(0.035, 0.008, 0.035, '#6C8FB8', [px + gx, 0.808, pz + gz]); B.box(0.02, 0.006, 0.11, '#8FA9C4', [px - 0.01, 0.806, pz], [0, 0.7, 0]); }
    if (prop === 'loupe') { B.torus(0.055, 0.012, C.metalDk, [px, 0.81, pz], [Math.PI / 2, 0, 0]); B.cyl(0.008, 0.008, 0.09, C.metalDk, [px + 0.06, 0.81, pz + 0.05], [Math.PI / 2, 0, 0], 6); G.cyl(0.045, 0.045, 0.004, '#CFE3EE', [px, 0.815, pz], [0, 0, 0], 12); }
    if (prop === 'blueprint') { B.box(0.22, 0.015, 0.28, '#DCE6EE', [px, 0.795, pz], [0, 0.15, 0]); for (let k = 0; k < 3; k++) B.box(0.16, 0.002, 0.006, '#8FA9C4', [px, 0.805, pz - 0.08 + k * 0.07], [0, 0.15, 0]); }
    if (prop === 'rocket') { B.cyl(0.03, 0.045, 0.14, '#F2EDE2', [px, 0.86, pz], [0, 0, 0], 10); B.cone(0.03, 0.06, '#C2453C', [px, 0.95, pz], [0, 0, 0], 10); B.box(0.02, 0.04, 0.02, C.metalDk, [px - 0.04, 0.83, pz]); }
    // 소설 — 만년필 + 잉크병 + 원고 더미
    if (prop === 'quill') {
      B.cyl(0.045, 0.05, 0.05, '#3E4A5C', [px - 0.04, 0.805, pz], [0, 0, 0], 10);
      B.cyl(0.008, 0.008, 0.09, '#E8E2D2', [px + 0.05, 0.86, pz], [0.2, 0, 0.5], 6);
      B.cone(0.012, 0.05, '#C9A24E', [px + 0.07, 0.91, pz], [0.2, 0, 0.5], 6);
      B.box(0.16, 0.02, 0.22, '#FBF6E8', [px - 0.02, 0.79, pz + 0.18], [0, 0.12, 0]);
      for (let k = 0; k < 3; k++) B.box(0.1, 0.002, 0.005, '#B9B2A2', [px - 0.02, 0.802 + k * 0.004, pz + 0.14 + k * 0.03], [0, 0.12, 0]);
    }
    // 웹툰 — 3컷 콘티 보드
    if (prop === 'panels') {
      B.box(0.26, 0.18, 0.012, '#F7F3E8', [px, 0.9, pz], [-0.35, 0.22, 0]);
      for (const [ox, oy] of [[-0.06, 0.04], [0.02, 0.04], [-0.02, -0.04]]) {
        B.box(0.06, 0.045, 0.004, '#DCD6C6', [px + ox, 0.9 + oy, pz + 0.008], [-0.35, 0.22, 0]);
      }
      B.cyl(0.01, 0.01, 0.09, C.metalDk, [px + 0.02, 0.82, pz - 0.03], [0.3, 0, 0], 6);
      B.box(0.03, 0.006, 0.09, '#8A6E4E', [px + 0.03, 0.795, pz - 0.03], [0, 0.3, 0]);
    }
    // 카피 — 메모지 두 장 + 연필 + 포스트잇(말맛을 다듬는 자리)
    if (prop === 'notes') {
      B.box(0.24, 0.02, 0.2, '#FBF6E8', [px, 0.792, pz], [0, 0.16, 0]);
      for (let k = 0; k < 3; k++) B.box(0.16, 0.002, 0.005, '#B9B2A2', [px, 0.804, pz - 0.055 + k * 0.05], [0, 0.16, 0]);
      B.cyl(0.009, 0.009, 0.16, '#8A6E4E', [px + 0.11, 0.82, pz + 0.02], [0, 0, 1.35], 6);
      B.cone(0.012, 0.03, '#3E4A5C', [px + 0.17, 0.828, pz + 0.02], [0, 0, 1.35], 6);
      B.box(0.09, 0.004, 0.09, '#EBD48A', [px - 0.12, 0.796, pz - 0.08], [0, 0.3, 0]);
      B.box(0.09, 0.004, 0.09, '#C9DCC0', [px - 0.09, 0.80, pz + 0.02], [0, -0.18, 0]);
    }
    /* v3.8 외부 실행형 — 역할을 책상 소품으로 알린다 (테두리 포인트 색 포함) */
    if (prop === 'message') {
      // 부이 — 메신저 말풍선 보드
      B.box(0.3, 0.2, 0.014, '#F7F3E8', [px, 0.9, pz], [-0.32, 0.2, 0]);
      B.cyl(0.01, 0.01, 0.09, C.metalDk, [px + 0.02, 0.82, pz - 0.03], [0.3, 0, 0], 6);
      for (let k = 0; k < 3; k++) B.box(0.18 - k * 0.04, 0.012, 0.004, '#B9C9BC', [px, 0.958 - k * 0.045, pz + 0.01], [-0.32, 0.2, 0]);
      B.box(0.07, 0.05, 0.01, '#8FC0A6', [px - 0.09, 0.845, pz + 0.02], [0, 0.2, 0]);
    }
    if (prop === 'handset') {
      // 키링 — 수화기 + 브라우저 창
      B.box(0.2, 0.015, 0.16, C.dark, [px, 0.795, pz], [0, 0.18, 0]);
      B.cap(0.026, 0.1, '#E8DCC4', [px - 0.05, 0.828, pz + 0.01], [0.15, 0.2, 0], [1, 1, 1]);
      B.box(0.22, 0.15, 0.012, '#EAF1F6', [px + 0.02, 0.9, pz - 0.1], [-0.25, -0.28, 0]);
      for (let k = 0; k < 3; k++) B.box(0.03, 0.012, 0.004, '#9FB6C8', [px - 0.05 + k * 0.06, 0.958, pz - 0.095], [-0.25, -0.28, 0]);
    }
    if (prop === 'collab') {
      // v4.5 뿌요 — 협업 데스크: 주고받는 말풍선 보드 + 머그 두 잔
      B.box(0.30, 0.2, 0.014, '#FFF7FA', [px, 0.9, pz], [-0.32, 0.2, 0]);
      B.cyl(0.01, 0.01, 0.09, C.metalDk, [px + 0.02, 0.82, pz - 0.03], [0.3, 0, 0], 6);
      for (let k = 0; k < 3; k++) B.box(0.18 - k * 0.04, 0.012, 0.004, '#E7A9BF', [px, 0.958 - k * 0.045, pz + 0.01], [-0.32, 0.2, 0]);
      B.box(0.07, 0.05, 0.01, '#F08CA8', [px - 0.09, 0.845, pz + 0.02], [0, 0.2, 0]);
      B.cyl(0.05, 0.045, 0.1, '#FFF3F3', [px + 0.1, 0.83, pz + 0.16], [0, 0, 0], 10);
      B.cyl(0.05, 0.045, 0.1, '#F6B8C8', [px + 0.02, 0.83, pz + 0.24], [0, 0, 0], 10);
    }
    if (prop === 'message' || prop === 'handset' || prop === 'collab') {
      const accent = prop === 'message' ? '#6FAF93' : prop === 'collab' ? '#F08CA8' : '#D99A4E';
      B.box(1.88, 0.012, 0.055, accent, [x, 0.789, z + 0.465]);
      B.box(0.055, 0.012, 0.94, accent, [x - 0.945, 0.789, z]);
    }
    // 작은 데스크 스탠드 (따뜻한 빛)
    B.cyl(0.05, 0.06, 0.02, C.metalDk, [x - 0.82, 0.78, z - 0.18], [0, 0, 0], 10);
    B.cyl(0.012, 0.012, 0.3, C.metalDk, [x - 0.82, 0.93, z - 0.18], [0, 0, 0], 6);
    B.cyl(0.09, 0.05, 0.08, '#F0E0BE', [x - 0.78, 1.07, z - 0.16], [0, 0, 0], 10);
    G.sph(0.045, '#FFE6B0', [x - 0.78, 1.02, z - 0.16]);
    // 책상 이름 표지(작은 나무판)
    B.box(0.26, 0.09, 0.02, C.woodDk, [x - 0.5, 0.8, z + 0.44], [-0.25, 0, 0]);
  }

  /* ---------- 라운지 ---------- */
  // 러그
  B.box(4.6, 0.025, 3.0, C.rug, [-7.0, 0.012, -4.9]);
  B.box(4.1, 0.026, 2.5, C.rug2, [-7.0, 0.016, -4.9]);
  B.box(3.6, 0.027, 2.0, C.rug, [-7.0, 0.02, -4.9]);
  // 소파 (등을 뒤벽으로)
  const sofa = { x: -7.15, z: -5.85, w: 3.1 };
  B.box(sofa.w, 0.34, 1.02, C.fabric2, [sofa.x, 0.24, sofa.z]);
  B.box(sofa.w - 0.1, 0.62, 0.2, C.fabric2, [sofa.x, 0.72, sofa.z - 0.42]);
  for (const ax of [-sofa.w / 2 + 0.09, sofa.w / 2 - 0.09]) {
    B.box(0.2, 0.5, 1.0, C.fabric, [sofa.x + ax, 0.52, sofa.z]);
  }
  for (let i = 0; i < 3; i++) {
    B.box(0.9, 0.16, 0.84, C.fabric, [sofa.x - 1.0 + i * 1.0, 0.49, sofa.z + 0.04]);
    B.box(0.86, 0.5, 0.16, C.fabric, [sofa.x - 1.0 + i * 1.0, 0.78, sofa.z - 0.34], [0.1, 0, 0]);
  }
  B.box(0.34, 0.3, 0.12, '#D9C08A', [sofa.x - 0.98, 0.72, sofa.z - 0.24], [0.2, 0.2, 0.1]);
  B.box(0.32, 0.28, 0.12, '#A9BBA0', [sofa.x + 1.02, 0.71, sofa.z - 0.24], [0.2, -0.2, -0.1]);
  B.box(sofa.w + 0.1, 0.06, 1.05, C.woodDk, [sofa.x, 0.05, sofa.z]);
  // 커피 테이블
  B.box(1.55, 0.07, 0.86, C.woodLt, [-7.1, 0.4, -4.42]);
  B.box(1.5, 0.05, 0.8, C.wood, [-7.1, 0.35, -4.42]);
  for (const sx of [-0.64, 0.64]) for (const sz of [-0.32, 0.32]) B.cyl(0.035, 0.03, 0.36, C.woodDk, [-7.1 + sx, 0.18, -4.42 + sz], [0, 0, 0], 8);
  B.cyl(0.06, 0.05, 0.1, '#E9E2D2', [-7.45, 0.49, -4.4], [0, 0, 0], 10);
  B.box(0.3, 0.04, 0.22, '#B08A6A', [-6.85, 0.45, -4.5], [0, 0.4, 0]);
  B.box(0.28, 0.03, 0.2, '#8C9B7E', [-6.85, 0.485, -4.48], [0, 0.35, 0]);
  // 안락의자 (커피테이블 건너)
  B.box(0.86, 0.3, 0.82, C.sage, [-5.75, 0.22, -4.2]);
  B.box(0.24, 0.6, 0.8, C.sage, [-5.5, 0.62, -4.2], [0, 0, -0.12]);
  B.box(0.14, 0.36, 0.78, C.sageDk, [-6.12, 0.44, -4.2]);
  B.box(0.8, 0.1, 0.74, C.sageDk, [-5.78, 0.09, -4.2]);
  // 플로어 스탠드
  B.cyl(0.03, 0.03, 1.6, C.metalDk, [-8.95, 0.8, -4.15], [0, 0, 0], 8);
  B.cyl(0.22, 0.3, 0.34, '#F0E2C4', [-8.95, 1.68, -4.15], [0, 0, 0], 12);
  G.sph(0.1, C.glow, [-8.95, 1.6, -4.15]);
  // 책장 (왼벽)
  B.box(0.42, 2.3, 1.7, C.wood, [ROOM.x0 + 0.25, 1.15, -1.9]);
  for (let s = 0; s < 4; s++) {
    B.box(0.36, 0.05, 1.6, C.woodLt, [ROOM.x0 + 0.28, 0.5 + s * 0.52, -1.9]);
    for (let k = 0; k < 7; k++) {
      const cs = ['#A88B6A', '#8C9B7E', '#B5836A', '#7C869A', '#C9B481', '#9A7E92', '#D2B48C'][(s * 7 + k) % 7];
      const hh = 0.26 + ((s + k) % 3) * 0.04;
      B.box(0.26, hh, 0.1, cs, [ROOM.x0 + 0.3, 0.55 + s * 0.52 + hh / 2, -1.9 - 0.65 + k * 0.19]);
    }
  }

  /* ---------- 탕비실 ---------- */
  B.box(3.3, 0.86, 0.64, C.sage, [-3.15, 0.43, -6.08]);
  B.box(3.36, 0.07, 0.7, '#EDE6D6', [-3.15, 0.89, -6.06]);
  B.box(3.3, 0.8, 0.3, C.sageDk, [-3.15, 2.25, -6.28]);
  B.box(3.0, 0.05, 0.26, C.woodLt, [-3.15, 1.84, -6.26]);
  // 커피머신
  B.box(0.42, 0.56, 0.34, '#5B5A55', [-4.05, 1.2, -6.02]);
  B.box(0.36, 0.2, 0.06, '#3C3B37', [-4.05, 1.32, -5.84]);
  B.box(0.1, 0.1, 0.08, '#8E8B82', [-4.05, 1.02, -5.86]);
  G.box(0.06, 0.05, 0.01, '#7FE3A8', [-4.16, 1.4, -5.85]);
  // 싱크
  B.box(0.56, 0.04, 0.32, '#B8B2A4', [-2.55, 0.9, -6.02]);
  B.cyl(0.02, 0.02, 0.3, C.metal, [-2.55, 1.02, -6.16], [0, 0, 0], 8);
  // 머그 줄
  for (let i = 0; i < 3; i++) B.cyl(0.045, 0.04, 0.09, ['#E4DCCB', '#CFDCC6', '#E8D3C7'][i], [-3.6 + i * 0.12, 1.0, -5.98], [0, 0, 0], 8);
  // 냉장고
  B.box(0.72, 1.86, 0.68, '#EDE9DE', [-0.95, 0.93, -6.05]);
  B.box(0.7, 0.02, 0.66, '#D6D0C2', [-0.95, 1.28, -6.05]);
  B.box(0.04, 0.3, 0.04, C.metalDk, [-0.64, 1.05, -5.72]);
  B.box(0.04, 0.3, 0.04, C.metalDk, [-0.64, 1.6, -5.72]);
  // 카페 테이블 + 스툴
  B.cyl(0.66, 0.66, 0.06, C.woodLt, [-3.3, 0.74, -3.9], [0, 0, 0], 16);
  B.cyl(0.07, 0.09, 0.7, C.woodDk, [-3.3, 0.38, -3.9], [0, 0, 0], 10);
  B.cyl(0.34, 0.34, 0.04, C.woodDk, [-3.3, 0.04, -3.9], [0, 0, 0], 12);
  B.cyl(0.05, 0.04, 0.09, '#F1E7D4', [-3.15, 0.82, -3.85], [0, 0, 0], 10);
  for (let i = 0; i < 3; i++) {
    const a = [0.5, 2.6, 4.4][i], r = 1.1;
    const sx = -3.3 + Math.cos(a) * r, sz = -3.9 + Math.sin(a) * r;
    B.cyl(0.22, 0.22, 0.07, C.chair, [sx, 0.46, sz], [0, 0, 0], 12);
    B.cyl(0.04, 0.05, 0.44, C.metal, [sx, 0.23, sz], [0, 0, 0], 8);
    B.cyl(0.16, 0.18, 0.03, C.chairDk, [sx, 0.03, sz], [0, 0, 0], 10);
  }

  /* ---------- 검토 테이블 (앞쪽) ---------- */
  B.box(3.4, 0.03, 2.5, '#D9C9AC', [4.35, 0.014, 4.35]);
  B.box(3.0, 0.028, 2.1, '#CFBD9C', [4.35, 0.02, 4.35]);
  B.cyl(0.85, 0.85, 0.07, C.woodLt, [4.35, 0.73, 4.35], [0, 0, 0], 20);
  B.cyl(0.09, 0.12, 0.68, C.woodDk, [4.35, 0.37, 4.35], [0, 0, 0], 10);
  B.cyl(0.38, 0.38, 0.05, C.woodDk, [4.35, 0.035, 4.35], [0, 0, 0], 14);
  B.cyl(0.06, 0.05, 0.1, '#E9E2D2', [4.1, 0.81, 4.2], [0, 0, 0], 10);
  B.box(0.3, 0.03, 0.22, '#8C9B7E', [4.6, 0.78, 4.5], [0, 0.5, 0]);
  for (let i = 0; i < 3; i++) {
    const a = [0.35, 2.45, 4.4][i], r = 1.32;
    const sx = 4.35 + Math.cos(a) * r, sz = 4.35 + Math.sin(a) * r;
    B.box(0.5, 0.09, 0.48, C.chair, [sx, 0.44, sz], [0, -a + Math.PI / 2, 0]);
    B.box(0.46, 0.44, 0.08, C.chair, [sx + Math.cos(a) * 0.22, 0.7, sz + Math.sin(a) * 0.22], [0.1, -a + Math.PI / 2, 0]);
    for (const [dx, dz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) {
      B.box(0.045, 0.42, 0.045, C.metalDk, [sx + dx, 0.21, sz + dz]);
    }
  }

  /* ---------- 회의 공간 표지 (1F 검토 테이블 옆) ---------- */
  if (DECOR === 'ops') {
    const meetTex = canvasTex(256, 128, (g, w, h) => {
      g.fillStyle = '#F5F2E9'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#9C9585'; g.lineWidth = 5; g.strokeRect(4, 4, w - 8, h - 8);
      g.fillStyle = '#33312B'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = 'bold 40px sans-serif'; g.fillText('회의록', w / 2, 50);
      g.fillStyle = '#6B665A'; g.font = 'bold 20px sans-serif'; g.fillText('MINUTES · DECISIONS', w / 2, 92);
    });
    const meetSign = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.46), new THREE.MeshBasicMaterial({ map: meetTex, side: THREE.DoubleSide }));
    meetSign.position.set(2.36, 1.04, 5.32);
    meetSign.rotation.y = -0.5;
    scene.add(meetSign);
    B.cyl(0.018, 0.018, 1.04, '#8D8878', [2.36, 0.52, 5.32]);
    B.cyl(0.15, 0.18, 0.035, '#B5AE9C', [2.36, 0.02, 5.32], [0, 0, 0], 14);
  }

  /* ---------- 결재 데스크 (1F) / 검수 게이트 (2F) ---------- */
  const AD = { x: -6.95, z: 2.45 };
  if (DECOR === 'ops') {
    B.box(2.5, 0.98, 0.72, C.woodLt, [AD.x, 0.49, AD.z]);
    B.box(2.6, 0.07, 0.8, C.wood, [AD.x, 1.0, AD.z]);
    B.box(2.4, 0.55, 0.06, C.woodDk, [AD.x, 0.46, AD.z + 0.38]);
    // 결재함(서류 트레이) · 종 · 도장
    B.box(0.42, 0.05, 0.3, '#E7DFCD', [AD.x - 0.72, 1.06, AD.z]);
    B.box(0.42, 0.04, 0.3, '#F4EDDD', [AD.x - 0.72, 1.1, AD.z]);
    B.box(0.4, 0.01, 0.28, '#FBF6E8', [AD.x - 0.72, 1.13, AD.z]);
    B.cyl(0.07, 0.09, 0.06, '#D8B860', [AD.x + 0.05, 1.06, AD.z], [0, 0, 0], 12);
    B.cyl(0.02, 0.02, 0.14, C.woodDk, [AD.x + 0.05, 1.03, AD.z], [0, 0, 0], 8);
    B.cyl(0.035, 0.04, 0.1, '#8C6B55', [AD.x + 0.3, 1.08, AD.z], [0, 0, 0], 10);
    B.box(0.26, 0.02, 0.34, '#FBF6E8', [AD.x + 0.62, 1.04, AD.z], [0, -0.2, 0]);
    // 데스크 의자
    B.box(0.48, 0.08, 0.46, C.chair, [AD.x - 0.1, 0.44, AD.z - 0.78]);
    B.box(0.46, 0.5, 0.07, C.chair, [AD.x - 0.1, 0.72, AD.z - 1.02]);
    B.cyl(0.04, 0.04, 0.4, C.metal, [AD.x - 0.1, 0.22, AD.z - 0.78], [0, 0, 0], 8);
  } else {
    /* 검수 게이트 — 2F에서 만든 결과가 1F로 내려가기 전에 통과하는 벤치 */
    B.box(2.5, 0.07, 0.86, '#D9D3C6', [AD.x, 0.94, AD.z]);
    B.box(2.56, 0.04, 0.9, C.metalDk, [AD.x, 0.88, AD.z]);
    for (const sx of [-1.05, 1.05]) for (const sz of [-0.32, 0.32])
      B.cyl(0.04, 0.05, 0.86, C.metalDk, [AD.x + sx, 0.44, AD.z + sz], [0, 0, 0], 8);
    B.box(2.3, 0.5, 0.06, '#A8A29A', [AD.x, 0.6, AD.z + 0.42]);
    // 모니터(검수 결과) + 계기 2개 + OK 스탬프
    B.box(0.7, 0.44, 0.05, C.dark, [AD.x - 0.7, 1.28, AD.z - 0.24]);
    G.box(0.64, 0.38, 0.012, '#DDE9F6', [AD.x - 0.7, 1.28, AD.z - 0.212]);
    for (let k = 0; k < 3; k++) G.box(0.3 + (k % 2) * 0.14, 0.02, 0.004, k === 0 ? '#7FB88A' : '#B7C9DC', [AD.x - 0.84, 1.38 - k * 0.08, AD.z - 0.205]);
    B.cyl(0.09, 0.09, 0.05, '#E7E2D6', [AD.x + 0.3, 0.98, AD.z], [Math.PI / 2, 0, 0], 14);
    G.cyl(0.06, 0.06, 0.004, '#8FBF9A', [AD.x + 0.3, 0.985, AD.z + 0.028], [Math.PI / 2, 0, 0], 12);
    B.box(0.2, 0.06, 0.14, '#8C6B55', [AD.x + 0.78, 1.0, AD.z]);
    B.box(0.14, 0.1, 0.1, '#B8B2A4', [AD.x + 0.2, 1.02, AD.z]);
    B.cyl(0.03, 0.03, 0.12, C.metal, [AD.x + 1.02, 1.02, AD.z], [0, 0, 0], 8);
  }
  // 사인 패널
  const signTex = canvasTex(512, 160, (g, w, h) => {
    g.fillStyle = '#F7EEDC'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#B99B6C'; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
    g.fillStyle = '#4A4033'; g.font = 'bold 62px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(DECOR === 'ops' ? '결재 · APPROVAL' : '검수 · QA GATE', w / 2, h / 2 + 4);
  });
  const signPanel = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 0.62), new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide }));
  signPanel.position.set(AD.x, 2.42, AD.z - 0.05);
  scene.add(signPanel);
  B.box(0.05, 1.1, 0.05, C.woodDk, [AD.x - 0.9, 1.55, AD.z - 0.2]);
  B.box(0.05, 1.1, 0.05, C.woodDk, [AD.x + 0.9, 1.55, AD.z - 0.2]);
  B.box(2.05, 0.05, 0.06, C.woodDk, [AD.x, 2.76, AD.z - 0.2]);

  /* ---------- 현관 러너 · 콘솔 ---------- */
  B.box(2.0, 0.02, 3.6, '#C9A87C', [-6.9, 0.014, 4.0], [0, 0.18, 0]);
  B.box(1.7, 0.022, 3.3, '#D8BE9A', [-6.9, 0.018, 4.0], [0, 0.18, 0]);
  B.box(1.5, 0.024, 3.1, '#C9A87C', [-6.9, 0.022, 4.0], [0, 0.18, 0]);
  // 콘솔 (왼벽, 결재 데스크 뒤)
  B.box(0.46, 0.8, 2.0, C.wood, [ROOM.x0 + 0.28, 0.4, 0.9]);
  B.box(0.52, 0.06, 2.06, C.woodLt, [ROOM.x0 + 0.28, 0.83, 0.9]);
  B.cyl(0.08, 0.06, 0.12, C.terracotta, [ROOM.x0 + 0.3, 0.92, 0.25], [0, 0, 0], 10);
  B.sph(0.13, C.green, [ROOM.x0 + 0.3, 1.02, 0.25], [0, 0, 0], [1, 0.8, 1]);
  B.box(0.24, 0.32, 0.3, '#B08A6A', [ROOM.x0 + 0.3, 1.02, 1.25], [0, 0, 0]);
  B.box(0.22, 0.28, 0.26, '#8C9B7E', [ROOM.x0 + 0.3, 1.0, 1.28], [0, 0, 0]);
  // 코트 걸이 (문 옆)
  B.cyl(0.025, 0.025, 1.5, C.woodDk, [ROOM.x0 + 0.35, 0.75, 3.9]);
  for (const a of [0, 1.05, -1.05]) B.box(0.16, 0.025, 0.025, C.woodDk, [ROOM.x0 + 0.35, 1.45, 3.9], [0, a, 0]);
  B.box(0.16, 0.4, 0.05, '#8E9B86', [ROOM.x0 + 0.4, 1.2, 3.94]);
  B.box(0.14, 0.32, 0.05, '#B08A6A', [ROOM.x0 + 0.42, 1.26, 3.82]);

  /* ---------- 앞쪽 휴게 코너 ---------- */
  B.box(3.0, 0.03, 2.6, '#D6C6A8', [7.7, 0.014, 4.5]);
  B.box(2.6, 0.028, 2.2, '#CCBB9B', [7.7, 0.02, 4.5]);
  // 1인 소파 2개 (서로 마주 보기)
  for (const [cx, cz, rot] of [[6.95, 4.5, -Math.PI / 2], [8.45, 4.5, Math.PI / 2]]) {
    B.box(0.9, 0.3, 0.86, C.sage, [cx, 0.22, cz]);
    B.box(0.2, 0.56, 0.82, C.sageDk, [cx + (rot > 0 ? 0.32 : -0.32), 0.56, cz]);
    B.box(0.14, 0.32, 0.8, C.sageDk, [cx, 0.42, cz - 0.44]);
    B.box(0.14, 0.32, 0.8, C.sageDk, [cx, 0.42, cz + 0.44]);
    B.box(0.8, 0.1, 0.78, '#B9C6AE', [cx, 0.05, cz]);
  }
  // 사이드 테이블 + 화분 + 스탠드
  B.cyl(0.3, 0.3, 0.05, C.woodLt, [7.7, 0.5, 4.5], [0, 0, 0], 14);
  B.cyl(0.05, 0.06, 0.48, C.woodDk, [7.7, 0.25, 4.5], [0, 0, 0], 8);
  B.cyl(0.05, 0.04, 0.09, '#E9E2D2', [7.62, 0.57, 4.42], [0, 0, 0], 10);
  B.cyl(0.03, 0.03, 1.5, C.metalDk, [8.9, 0.75, 3.5], [0, 0, 0], 8);
  B.cyl(0.2, 0.28, 0.3, '#F0E2C4', [8.9, 1.55, 3.5], [0, 0, 0], 12);
  G.sph(0.09, C.glow, [8.9, 1.48, 3.5]);
  plant(6.35, 5.55, 0.9);

  /* ---------- 소품 ---------- */
  // 화분
  function plant(x, z, s = 1) {
    B.cyl(0.2 * s, 0.26 * s, 0.4 * s, C.terracotta, [x, 0.2 * s, z], [0, 0, 0], 12);
    B.cyl(0.22 * s, 0.22 * s, 0.05 * s, '#B87A56', [x, 0.4 * s, z], [0, 0, 0], 12);
    B.cyl(0.035 * s, 0.05 * s, 0.5 * s, '#7C6647', [x, 0.65 * s, z], [0, 0, 0], 6);
    B.sph(0.3 * s, C.green, [x, 1.05 * s, z], [0, 0, 0], [1, 0.85, 1]);
    B.sph(0.24 * s, C.green2, [x + 0.16 * s, 0.88 * s, z - 0.08 * s], [0, 0, 0], [1, 0.8, 1]);
    B.sph(0.2 * s, C.greenDk, [x - 0.14 * s, 0.95 * s, z + 0.1 * s], [0, 0, 0], [1, 0.85, 1]);
    B.sph(0.16 * s, C.green2, [x + 0.02 * s, 1.24 * s, z + 0.04 * s]);
  }
  plant(-8.85, 5.75, 1.15);
  plant(8.75, -5.85, 1.2);
  plant(8.7, 5.65, 1.0);
  plant(-1.45, 5.7, 0.9);
  plant(8.35, 0.6, 0.75);

  // 프린터 · 정수기
  B.box(0.72, 0.62, 0.62, '#E7E2D6', [8.35, 0.31, 3.35]);
  B.box(0.66, 0.06, 0.55, '#D9D3C6', [8.35, 0.66, 3.35]);
  B.box(0.5, 0.02, 0.36, '#FBF8F0', [8.35, 0.69, 3.42]);
  B.box(0.66, 0.5, 0.6, '#EDE8DC', [8.55, 1.15, 4.65]);
  B.cyl(0.11, 0.11, 0.34, '#CFE3EE', [8.55, 1.55, 4.65], [0, 0, 0], 10);

  // 화이트보드 (뒤벽)
  B.box(2.1, 1.15, 0.05, '#FBFBF8', [8.15, 2.18, ROOM.z0 + 0.02]);
  B.box(2.2, 0.06, 0.08, C.trim, [8.15, 1.58, ROOM.z0 + 0.04]);
  for (let i = 0; i < 4; i++) {
    B.box(0.26, 0.26, 0.01, ['#F3E3A8', '#DCE8D2', '#EED6D6', '#D9E2F0'][i], [7.45 + i * 0.38, 2.34 - (i % 2) * 0.3, ROOM.z0 + 0.06]);
  }
  B.box(0.5, 0.02, 0.03, '#9AA0A4', [8.6, 1.62, ROOM.z0 + 0.08]);

  // 벽시계
  B.cyl(0.42, 0.42, 0.06, '#FBF8F0', [3.5, 2.95, ROOM.z0 + 0.05], [Math.PI / 2, 0, 0], 20);
  B.cyl(0.46, 0.46, 0.04, C.woodDk, [3.5, 2.95, ROOM.z0 + 0.02], [Math.PI / 2, 0, 0], 20);
  // 액자 2개 (왼벽)
  B.box(0.06, 0.62, 0.5, C.woodDk, [ROOM.x0 + 0.16, 2.35, -0.35]);
  B.box(0.07, 0.5, 0.38, '#DCE4D6', [ROOM.x0 + 0.19, 2.35, -0.35]);
  B.box(0.06, 0.46, 0.36, C.woodDk, [ROOM.x0 + 0.16, 2.3, 0.35]);
  B.box(0.07, 0.36, 0.26, '#EBDCC4', [ROOM.x0 + 0.19, 2.3, 0.35]);
  // 뒤벽 오른쪽 액자
  B.box(0.9, 0.7, 0.05, C.woodDk, [8.2, 2.95, ROOM.z0 + 0.03]);
  B.box(0.78, 0.58, 0.04, '#DCE4D6', [8.2, 2.95, ROOM.z0 + 0.06]);
  B.box(0.62, 0.46, 0.04, C.woodDk, [1.55, 2.7, ROOM.z0 + 0.03]);
  B.box(0.5, 0.34, 0.03, '#EBDCC4', [1.55, 2.7, ROOM.z0 + 0.06]);
  // 층 입간판 (문 옆)
  const standTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#F8F1E1'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#B99B6C'; g.lineWidth = 8; g.strokeRect(4, 4, w - 8, h - 8);
    g.fillStyle = '#4A4033'; g.textAlign = 'center';
    g.font = 'bold 76px sans-serif'; g.fillText(FLOOR_TAG, w / 2, 108);
    g.font = 'bold 30px sans-serif'; g.fillText('AGENT OFFICE', w / 2, 160);
    g.font = '24px sans-serif'; g.fillStyle = '#8A7C63'; g.fillText('TESSIOS', w / 2, 200);
  });
  B.box(0.06, 1.15, 0.06, C.woodDk, [ROOM.x0 + 0.45, 0.58, 2.9]);
  B.box(0.06, 1.15, 0.06, C.woodDk, [ROOM.x0 + 0.45, 0.58, 3.5]);
  const stand = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.86), new THREE.MeshBasicMaterial({ map: standTex, side: THREE.DoubleSide }));
  stand.position.set(ROOM.x0 + 0.48, 1.5, 3.2);
  stand.rotation.y = Math.PI / 2;
  scene.add(stand);

  // 천장 펜던트 램프
  for (const [x, z] of [[-6.4, -4.1], [1.0, -1.4], [5.3, 1.6]]) {
    B.cyl(0.015, 0.015, 0.9, C.metalDk, [x, 3.15, z], [0, 0, 0], 6);
    B.cyl(0.05, 0.34, 0.3, '#F3E6CA', [x, 2.7, z], [0, 0, 0], 16);
    B.cyl(0.34, 0.34, 0.03, '#E4D3B2', [x, 2.85, z], [0, 0, 0], 16);
    G.sph(0.1, '#FFF0C9', [x, 2.56, z]);
  }

  // 펜던트 아래 따뜻한 빛 웅덩이
  const poolTex = canvasTex(128, 128, (g, w, h) => {
    const rg = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    rg.addColorStop(0, 'rgba(255,224,166,0.55)');
    rg.addColorStop(0.55, 'rgba(255,220,160,0.2)');
    rg.addColorStop(1, 'rgba(255,220,160,0)');
    g.fillStyle = rg; g.fillRect(0, 0, w, h);
  });
  for (const [x, z] of [[-6.4, -4.1], [1.0, -1.4], [5.3, 1.6]]) {
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.6),
      new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(x, 0.019, z);
    scene.add(pool);
  }

  /* ---------- 2F 기술실 전용 설비 ---------- */
  let deployPod = null, deployT = 0, deployActive = true;
  if (DECOR === 'tech') {
    // 서버 랙 2대 (오른벽)
    for (const [rz, seed] of [[-2.7, 0], [-1.45, 1]]) {
      B.box(0.62, 1.9, 0.82, '#4E545A', [ROOM.x1 - 0.55, 0.95, rz]);
      B.box(0.56, 0.06, 0.76, '#3C4146', [ROOM.x1 - 0.55, 1.92, rz]);
      for (let k = 0; k < 7; k++) {
        B.box(0.03, 0.1, 0.72, '#5C6268', [ROOM.x1 - 0.24, 0.34 + k * 0.22, rz]);
        G.box(0.012, 0.03, 0.03, k % 3 === seed % 3 ? '#7FE3A8' : '#E8C06A', [ROOM.x1 - 0.225, 0.36 + k * 0.22, rz - 0.26]);
      }
      B.box(0.02, 1.8, 0.02, '#2F3438', [ROOM.x1 - 0.23, 0.95, rz + 0.4]);
    }
    // 빌드 보드 — 뒤벽 모니터 3장 + 진행 바
    const boardTex = canvasTex(512, 300, (g, w, h) => {
      g.fillStyle = '#22303C'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#8FD4A8'; g.font = 'bold 34px sans-serif'; g.fillText('BUILD · DEPLOY', 26, 48);
      g.fillStyle = '#5B7183'; g.fillRect(26, 74, w - 52, 12);
      g.fillStyle = '#8FD4A8'; g.fillRect(26, 74, (w - 52) * 0.78, 12);
      for (let k = 0; k < 5; k++) {
        g.fillStyle = k < 4 ? '#8FD4A8' : '#E8C06A';
        g.beginPath(); g.arc(40 + k * 34, 118, 9, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#3C4C5A'; g.fillRect(56 + k * 34, 112, 56, 6);
      }
      for (let k = 0; k < 6; k++) {
        g.fillStyle = '#4C5F70';
        g.fillRect(26 + (k % 3) * 156, 158 + Math.floor(k / 3) * 62, 140, 46);
      }
      g.fillStyle = '#8FD4A8'; g.fillRect(26, 158, 140, 46);
    });
    for (let k = 0; k < 3; k++) {
      B.box(1.42, 0.86, 0.06, '#2C3A45', [0.2 + k * 1.54, 2.28, ROOM.z0 + 0.1]);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.74), new THREE.MeshBasicMaterial({ map: boardTex }));
      scr.position.set(0.2 + k * 1.54, 2.28, ROOM.z0 + 0.14);
      scene.add(scr);
    }
    // 화이트보드에 아키텍처 스케치 (기존 보드 위에 얹는 선)
    for (let k = 0; k < 5; k++) {
      G.box(0.34, 0.012, 0.006, '#7C8FA4', [7.35 + k * 0.22, 2.06 + (k % 2) * 0.14, ROOM.z0 + 0.075]);
    }
    // 배포 캡슐 — 관 자체는 건물 쪽에서 1F까지 관통해 세우고, 여기서는 내려가는 몸체만 만든다
    deployPod = new THREE.Group();
    const podB = new Builder();
    podB.box(0.26, 0.26, 0.26, '#E6D9BE', [0, 0, 0]);
    podB.box(0.27, 0.05, 0.27, '#C9A87C', [0, 0.02, 0]);
    const podM = podB.build(matteM, { cast: false, receive: false });
    if (podM) deployPod.add(podM);
    deployPod.position.set(ROOM.x1 - 0.88, 3.0, 2.15);
    deployPod.visible = false;
    scene.add(deployPod);
  }

  /* ---------- 정적 메시 굽기 ---------- */
  const staticMatte = B.build(matteM, { cast: true, receive: true });
  if (staticMatte) scene.add(staticMatte);
  const staticGlow = G.build(glowM, { cast: false, receive: false });
  if (staticGlow) scene.add(staticGlow);

  // 벽시계 바늘 (움직임)
  const handM = new THREE.MeshBasicMaterial({ color: '#5B5445' });
  const hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.2, 0.02), handM);
  const minHand = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.31, 0.02), handM);
  hourHand.position.set(3.5, 3.0, ROOM.z0 + 0.1);
  minHand.position.set(3.5, 3.06, ROOM.z0 + 0.1);
  hourHand.geometry.translate(0, 0.1, 0); minHand.geometry.translate(0, 0.155, 0);
  scene.add(hourHand, minHand);

  /* ---------- 이동 격자 ---------- */
  const nav = new Nav(ROOM, DOOR);
  for (const d of DESKS) nav.addRect(d.x - 1.02, d.z - 0.56, d.x + 1.02, d.z + 0.56, 0.24);
  if (DECOR === 'tech') {
    nav.addRect(ROOM.x1 - 1.05, -3.2, ROOM.x1, -1.0);   // 서버 랙
  }
  nav.addRect(ROOM.x1 - 1.4, 1.5, ROOM.x1, 2.8);        // 배포 슈트(두 층을 관통)
  nav.addRect(-8.75, -6.45, -5.55, -5.3);        // 소파
  nav.addRect(-7.95, -4.9, -6.28, -3.95);        // 커피 테이블
  nav.addRect(-6.25, -4.66, -5.35, -3.75);       // 안락의자
  nav.addRect(ROOM.x0, -2.8, ROOM.x0 + 0.55, -1.0); // 책장
  nav.addRect(-4.85, -6.5, -1.5, -5.7);          // 카운터
  nav.addRect(-1.35, -6.5, -0.55, -5.65);        // 냉장고
  nav.addCircle(-3.3, -3.9, 0.85, 0.2);          // 카페 테이블
  nav.addCircle(4.35, 4.35, 1.0, 0.2);          // 검토 테이블
  nav.addRect(6.45, 4.0, 8.95, 5.05, 0.2);       // 앞쪽 휴게 코너
  nav.addRect(-8.25, 2.05, -5.65, 2.85, 0.2);    // 결재 데스크
  nav.addRect(ROOM.x0, -0.15, ROOM.x0 + 0.6, 1.95);  // 콘솔
  nav.addRect(ROOM.x0, 3.75, ROOM.x0 + 0.6, 4.05);   // 코트 걸이
  nav.addRect(7.95, 3.0, 8.75, 3.7);             // 프린터
  nav.addRect(8.2, 4.3, 8.95, 5.0);              // 정수기
  for (const [x, z] of [[-8.85, 5.75], [8.75, -5.85], [8.7, 5.65], [-1.45, 5.7], [8.35, 0.6]]) nav.addCircle(x, z, 0.35, 0.2);
  nav.bake();

  /* ---------- 휴식 자리 ---------- */
  const REST = [
    { key: 'sofa0', kind: 'sofa', pos: [-8.2, -5.62], yaw: 0, seatY: 0.58, side: 0 },
    { key: 'sofa1', kind: 'sofa', pos: [-7.15, -5.62], yaw: 0, seatY: 0.58, side: 1 },
    { key: 'sofa2', kind: 'sofa', pos: [-6.1, -5.62], yaw: 0, seatY: 0.58, side: 2 },
    { key: 'arm0', kind: 'sofa', pos: [-5.8, -4.25], yaw: -Math.PI / 2, seatY: 0.44 },
    { key: 'cafe0', kind: 'cafe', pos: [-3.3 + Math.cos(0.5) * 1.1, -3.9 + Math.sin(0.5) * 1.1], yaw: Math.atan2(-Math.cos(0.5), -Math.sin(0.5)), seatY: 0.52 },
    { key: 'cafe1', kind: 'cafe', pos: [-3.3 + Math.cos(2.6) * 1.1, -3.9 + Math.sin(2.6) * 1.1], yaw: Math.atan2(-Math.cos(2.6), -Math.sin(2.6)), seatY: 0.52 },
    { key: 'cafe2', kind: 'cafe', pos: [-3.3 + Math.cos(4.4) * 1.1, -3.9 + Math.sin(4.4) * 1.1], yaw: Math.atan2(-Math.cos(4.4), -Math.sin(4.4)), seatY: 0.52 },
    { key: 'nook0', kind: 'sofa', pos: [6.98, 4.5], yaw: Math.PI / 2, seatY: 0.5 },
    { key: 'nook1', kind: 'sofa', pos: [8.42, 4.5], yaw: -Math.PI / 2, seatY: 0.5 },
    { key: 'meet0', kind: 'cafe', pos: [4.35 + Math.cos(0.35) * 1.32, 4.35 + Math.sin(0.35) * 1.32], yaw: Math.atan2(-Math.cos(0.35), -Math.sin(0.35)), seatY: 0.52 },
    { key: 'meet1', kind: 'cafe', pos: [4.35 + Math.cos(2.45) * 1.32, 4.35 + Math.sin(2.45) * 1.32], yaw: Math.atan2(-Math.cos(2.45), -Math.sin(2.45)), seatY: 0.52 },
    { key: 'coffee0', kind: 'coffee', pos: [-4.25, -5.15], yaw: Math.PI, seatY: 0 },
    { key: 'coffee1', kind: 'coffee', pos: [-2.9, -5.15], yaw: Math.PI, seatY: 0 },
  ];
  const taken = new Map();      // spotKey -> agentId
  const spotByKey = new Map(REST.map(s => [s.key, s]));

  /* ---------- 캐릭터 ---------- */
  const characters = new Map();
  const camRight = new THREE.Vector3();
  const stateRings = new Map();
  const RING_MAT = () => new THREE.MeshBasicMaterial({ color: '#888888', transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false });
  const agents = new Map();
  const pickables = [];
  let selectedId = null;
  /* 결재 대기 건수 (에이전트 id → 건수). app.js가 결재함 기준으로 넣어 준다. */
  const pendingBy = new Map();
  function setPending(obj) {
    pendingBy.clear();
    for (const [k, v] of Object.entries(obj || {})) if (v > 0) pendingBy.set(canonAgent(k), v);
  }
  const highlight = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.56, 28),
    new THREE.MeshBasicMaterial({ color: '#2F62C4', transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false })
  );
  highlight.rotation.x = -Math.PI / 2;
  highlight.visible = false;
  scene.add(highlight);

  const blobTex = canvasTex(128, 128, (g, w, h) => {
    const rg = g.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
    rg.addColorStop(0, 'rgba(50,38,24,0.45)');
    rg.addColorStop(0.55, 'rgba(50,38,24,0.2)');
    rg.addColorStop(1, 'rgba(50,38,24,0)');
    g.fillStyle = rg; g.fillRect(0, 0, w, h);
  });
  const blobGeo = new THREE.PlaneGeometry(1, 1);
  const blobM = new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false });

  const steamTex = canvasTex(64, 64, (g, w, h) => {
    const rg = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    rg.addColorStop(0, 'rgba(255,255,255,0.9)');
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg; g.fillRect(0, 0, w, h);
  });
  const steamM = new THREE.MeshBasicMaterial({ map: steamTex, transparent: true, opacity: 0.55, depthWrite: false });

  function stateColor(st) {
    return ({ working: '#2F62C4', awaiting: '#D08A1E', idle: '#3E7D4E', handoff: '#C2453C', offline: '#A8A49B' })[st] || '#A8A49B';
  }
  /* 머리 위 높이 — GLB는 귀 끝까지 실측값을 쓴다 */
  const topLocal = ch => (ch.glb?.ready ? ch.glb.top : ch.headTop);

  /* ---------- 종별 텍스처 (줄무늬·점무늬) ---------- */
  let _seed = 20261130;
  const srand = () => { _seed = (_seed * 16807) % 2147483647; return _seed / 2147483647; };
  function stripeBand(g, x, bw, h, wav) {
    g.beginPath();
    g.moveTo(x - bw / 2, 0);
    g.bezierCurveTo(x - bw / 2 + wav, h * 0.33, x - bw / 2 - wav, h * 0.66, x - bw / 2, h);
    g.lineTo(x + bw / 2, h);
    g.bezierCurveTo(x + bw / 2 - wav, h * 0.66, x + bw / 2 + wav, h * 0.33, x + bw / 2, 0);
    g.closePath(); g.fill();
  }
  const texCache = new Map();
  function speciesTex(key) {
    if (texCache.has(key)) return texCache.get(key);
    let t = null;
    if (key === 'zebra') {
      t = canvasTex(256, 256, (g, w, h) => {
        g.fillStyle = '#F7F4EB'; g.fillRect(0, 0, w, h);
        g.fillStyle = '#2C3034';
        for (let i = 0; i < 13; i++) stripeBand(g, (i + 0.5) * w / 13, w / 13 * 0.44, h, 8);
      });
    } else if (key === 'zebraLeg') {
      t = canvasTex(64, 128, (g, w, h) => {
        g.fillStyle = '#F7F4EB'; g.fillRect(0, 0, w, h);
        g.fillStyle = '#2C3034';
        for (let i = 0; i < 5; i++) g.fillRect(0, i * h / 5 + h * 0.05, w, h * 0.15);
      });
    } else if (key === 'tiger') {
      t = canvasTex(256, 256, (g, w, h) => {
        g.fillStyle = '#E4802F'; g.fillRect(0, 0, w, h);
        g.fillStyle = '#2A2320';
        for (let i = 0; i < 9; i++) stripeBand(g, (i + 0.5) * w / 9, w / 9 * 0.30, h, 12);
        g.fillStyle = '#FBEDD3'; g.fillRect(0, h * 0.74, w, h * 0.26);
      });
    } else if (key === 'giraffe') {
      t = canvasTex(256, 256, (g, w, h) => {
        g.fillStyle = '#EEC37C'; g.fillRect(0, 0, w, h);
        g.fillStyle = '#A9702F';
        for (let i = 0; i < 46; i++) {
          const cx = srand() * w, cy = srand() * h, r = 9 + srand() * 12;
          g.beginPath();
          const n = ~~(5 + srand() * 2);
          for (let k = 0; k < n; k++) {
            const a = (k / n) * Math.PI * 2 + srand() * 0.4;
            const rr = r * (0.75 + srand() * 0.45);
            const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr * 0.85;
            if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
          }
          g.closePath(); g.fill();
        }
        g.strokeStyle = 'rgba(255,247,228,.5)'; g.lineWidth = 2;
        for (let i = 0; i < 46; i++) { }
      });
    }
    if (t) { t.wrapS = t.wrapT = THREE.RepeatWrapping; texCache.set(key, t); }
    return t;
  }
  function texMat(key) { return new THREE.MeshLambertMaterial({ map: speciesTex(key), side: THREE.DoubleSide }); }
  function place(geo, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
    const m = new THREE.Matrix4().compose(
      V3(pos[0], pos[1], pos[2]),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])),
      v3s(scale));
    geo.applyMatrix4(m);
    return geo;
  }

  /* ---------- 상태 말풍선 (⁉ / !) ---------- */
  function bubbleTexture(fg, bg, border, kind) {
    return canvasTex(192, 192, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      const x = 14, y = 12, bw = 164, bh = 120, r = 30;
      g.beginPath();
      g.moveTo(x + r, y);
      g.lineTo(x + bw - r, y); g.quadraticCurveTo(x + bw, y, x + bw, y + r);
      g.lineTo(x + bw, y + bh - r); g.quadraticCurveTo(x + bw, y + bh, x + bw - r, y + bh);
      g.lineTo(x + bw * 0.62, y + bh); g.lineTo(x + bw * 0.47, y + bh + 34); g.lineTo(x + bw * 0.36, y + bh);
      g.lineTo(x + r, y + bh); g.quadraticCurveTo(x, y + bh, x, y + bh - r);
      g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y);
      g.closePath();
      g.fillStyle = bg; g.fill();
      g.lineWidth = 9; g.strokeStyle = border; g.stroke();
      // 글끌이 글꼴에 의존하지 않도록 ! 와 ? 를 도형으로 그립니다
      g.fillStyle = fg; g.strokeStyle = fg; g.lineCap = 'round';
      const cy = y + bh * 0.52, bh2 = bh * 0.34, lw = 17;
      const ex = w * 0.335, qx = w * 0.60;
      // !
      g.beginPath(); g.moveTo(ex, cy - bh2 * 0.72); g.lineTo(ex, cy + bh2 * 0.1); g.lineWidth = lw; g.stroke();
      g.beginPath(); g.arc(ex, cy + bh2 * 0.62, lw * 0.56, 0, Math.PI * 2); g.fill();
      // ?
      g.lineWidth = lw;
      g.beginPath();
      g.arc(qx, cy - bh2 * 0.3, bh2 * 0.44, Math.PI * 0.95, Math.PI * 2.2);
      g.stroke();
      g.beginPath(); g.moveTo(qx + bh2 * 0.42, cy - bh2 * 0.06); g.lineTo(qx, cy + bh2 * 0.28); g.stroke();
      g.beginPath(); g.arc(qx, cy + bh2 * 0.66, lw * 0.56, 0, Math.PI * 2); g.fill();
    });
  }
  const bubbleM = {
    await: new THREE.SpriteMaterial({ map: bubbleTexture('#C4780C', '#FFFCF2', '#E0A02E'), transparent: true, depthWrite: false, depthTest: false }),
    handoff: new THREE.SpriteMaterial({ map: bubbleTexture('#B03A30', '#FFFBF7', '#C2453C'), transparent: true, depthWrite: false, depthTest: false }),
  };

  /* ---------- 결재 대기 배지 (손 들기 표식) ----------
     캐릭터 머리 위에 뜨는 알약 모양 배지. 왼쪽에 손 모양을 직접 그린다(이모지 대신 path). */
  const badgeCache = new Map();
  function badgeMaterial(n) {
    const key = Math.min(99, n);
    if (badgeCache.has(key)) return badgeCache.get(key);
    const W = 256, H = 128;
    const tex = canvasTex(W, H, (g) => {
      g.clearRect(0, 0, W, H);
      const pad = 8, r = (H - pad * 2) / 2;
      // 알약 바탕
      g.beginPath();
      g.moveTo(pad + r, pad);
      g.lineTo(W - pad - r, pad);
      g.arc(W - pad - r, H / 2, r, -Math.PI / 2, Math.PI / 2);
      g.lineTo(pad + r, H - pad);
      g.arc(pad + r, H / 2, r, Math.PI / 2, Math.PI * 1.5);
      g.closePath();
      g.fillStyle = 'rgba(255,251,240,0.96)'; g.fill();
      g.lineWidth = 6; g.strokeStyle = '#D08A1E'; g.stroke();
      // 손 들기 아이콘
      handGlyph(g, pad + r * 0.62, H * 0.2, r * 0.82, '#D08A1E');
      // 건수
      g.fillStyle = '#3A3020';
      g.font = '700 62px system-ui, -apple-system, "Apple SD Gothic Neo", sans-serif';
      g.textAlign = 'left'; g.textBaseline = 'middle';
      g.fillText(key >= 99 ? '99+' : String(key), pad + r * 1.44 + 10, H / 2 + 2);
    });
    tex.anisotropy = 2;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false });
    badgeCache.set(key, mat);
    return mat;
  }
  function handGlyph(g, x, y, s, color) {
    g.save();
    g.fillStyle = color;
    g.strokeStyle = color;
    g.lineWidth = s * 0.34;
    g.lineCap = 'round';
    // 손바닥
    g.beginPath();
    g.moveTo(x - s * 0.62, y + s * 1.5);
    g.lineTo(x - s * 0.62, y + s * 0.42);
    g.quadraticCurveTo(x - s * 0.62, y + s * 0.1, x - s * 0.3, y + s * 0.1);
    g.lineTo(x + s * 0.5, y + s * 0.1);
    g.quadraticCurveTo(x + s * 0.78, y + s * 0.1, x + s * 0.78, y + s * 0.42);
    g.lineTo(x + s * 0.78, y + s * 1.5);
    g.closePath(); g.fill();
    // 손가락 네 개
    for (let i = 0; i < 4; i++) {
      const fx = x - s * 0.44 + i * s * 0.34;
      const h = [1.05, 1.35, 1.3, 0.95][i];
      g.beginPath();
      g.moveTo(fx, y + s * 0.2);
      g.lineTo(fx, y - s * h);
      g.stroke();
    }
    // 엄지
    g.beginPath();
    g.moveTo(x - s * 0.66, y + s * 0.75);
    g.quadraticCurveTo(x - s * 1.15, y + s * 1.0, x - s * 1.05, y + s * 1.45);
    g.stroke();
    g.restore();
  }

  function makeCharacter(id) {
    const cid = canonAgent(id);
    const spec = SPECS[cid] || SPECS.lemon;
    const f = FUR[cid] || FUR.lemon;
    const kind = spec.kind;
    const root = new THREE.Group();
    const rig = new THREE.Group();   // 몸 기울기·갸우뚱용 묶음
    root.add(rig);

    const B = new Builder();
    const texParts = [];
    const put = (key, geo, pos, rot, scale) => texParts.push({ key, geo: place(geo, pos, rot, scale) });

    const bodyR = spec.bodyR ?? 0.24;
    const headR = spec.headR ?? 0.335;
    const hy = spec.headY ?? 1.03;
    const bodyY = spec.bodyY ?? 0.68;
    const mz = spec.muzzle || f.belly;

    /* 몸통 */
    if (spec.bodyTex) put(spec.bodyTex, new THREE.CapsuleGeometry(bodyR, 0.16, 5, 14), [0, bodyY, 0], [0, 0, 0], [spec.wide ?? 1, 1, 0.92]);
    else B.cap(bodyR, 0.16, f.fur, [0, bodyY, 0], [0, 0, 0], [spec.wide ?? 1, 1, 0.92]);
    /* 배 */
    B.sph(bodyR * 0.7, f.belly, [0, bodyY - 0.06, bodyR * 0.52], [0, 0, 0], [1, 1.25, 0.55]);
    /* 목 */
    if (spec.neck) {
      const nb = bodyY + bodyR * 0.55, nt = hy - headR * 0.62, len = Math.max(0.2, nt - nb);
      if (spec.bodyTex) put(spec.bodyTex, new THREE.CylinderGeometry(headR * 0.46, bodyR * 0.62, len, 14), [0, nb + len / 2, 0.02], [0, 0, 0], [1, 1, 1]);
      else B.cyl(headR * 0.46, bodyR * 0.62, len, f.fur, [0, nb + len / 2, 0.02], [0, 0, 0], 14);
    }
    /* 머리 */
    const hs = spec.headScale || [1, 0.96, 0.96];
    if (spec.headTex) put(spec.headTex, new THREE.SphereGeometry(headR, 18, 14), [0, hy, 0], [0, 0, 0], hs);
    else B.sph(headR, f.fur, [0, hy, 0], [0, 0, 0], hs);

    /* 주둥이 · 코 · 볼 */
    if (!spec.noMuzzle) {
      B.sph(headR * 0.46, mz, [0, hy - headR * 0.30, headR * 0.58], [0, 0, 0], [1.25, 0.86, 0.62]);
      B.sph(headR * 0.15, f.extra, [0, hy - headR * 0.16, headR * 0.95], [0, 0, 0], [1.15, 0.9, 0.95]);
      for (const s of [-1, 1]) B.sph(headR * 0.17, '#E8B0A6', [s * headR * 0.64, hy - headR * 0.46, headR * 0.66], [0, 0, 0], [1, 0.62, 0.5]);
    }

    /* ---- 종별 특징 ---- */
    if (kind === 'rabbit') {
      for (const s of [-1, 1]) {
        B.cap(headR * 0.17, headR * 0.95, f.fur, [s * headR * 0.36, hy + headR * 1.02, -headR * 0.05], [0.08, 0, s * 0.14], [1, 1, 0.68]);
        B.cap(headR * 0.095, headR * 0.74, f.inner, [s * headR * 0.36, hy + headR * 1.05, headR * 0.06], [0.08, 0, s * 0.14], [1, 1, 0.5]);
      }
      B.sph(headR * 0.26, f.belly, [0, bodyY - 0.14, -bodyR * 1.02]);
    } else if (kind === 'lion') {
      /* 풍성한 갈기 — 두룸한 원판 + 바깥으로 뻗은 갈기 술 12개 (멀리서도 실루엣이 사자) */
      B.sph(headR * 1.30, f.mane, [0, hy + headR * 0.02, -headR * 0.24], [0, 0, 0], [1, 1, 0.46]);
      B.torus(headR * 1.2, headR * 0.36, f.mane, [0, hy + headR * 0.02, -headR * 0.12], [0, 0, 0]);
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        B.cone(headR * 0.22, headR * 0.66, f.mane,
          [Math.cos(a) * headR * 1.38, hy + headR * 0.02 + Math.sin(a) * headR * 1.38, -headR * 0.12],
          [0, 0, a - Math.PI / 2], 7);
      }
      for (const s of [-1, 1]) B.sph(headR * 0.26, f.fur, [s * headR * 0.62, hy + headR * 0.72, headR * 0.04], [0, 0, 0], [1, 0.85, 0.7]);
      B.cap(headR * 0.12, headR * 1.0, f.fur, [0, bodyY - 0.16, -bodyR * 1.02], [1.05, 0, 0.18]);
      B.sph(headR * 0.2, f.mane, [0, bodyY - 0.26, -bodyR * 1.16]);
    } else if (kind === 'cat') {
      /* 샴 포인트 — 크림 벽에 묻히지 않게 귀끝·얼굴 마스크·꼬리끝을 짙게 */
      for (const s of [-1, 1]) {
        B.cone(headR * 0.30, headR * 0.52, f.fur, [s * headR * 0.48, hy + headR * 0.86, 0], [0, 0, s * 0.22]);
        B.cone(headR * 0.17, headR * 0.30, f.inner, [s * headR * 0.48, hy + headR * 0.84, headR * 0.14], [0, 0, s * 0.22]);
        B.cone(headR * 0.13, headR * 0.24, f.extra, [s * headR * 0.48, hy + headR * 1.08, 0], [0, 0, s * 0.22]);
      }
      B.sph(headR * 0.40, f.extra, [0, hy - headR * 0.34, headR * 0.52], [0, 0, 0], [1.15, 0.7, 0.42]);
      for (const s of [-1, 1]) for (let k = 0; k < 3; k++)
        B.box(headR * 0.44, 0.008, 0.008, f.extra, [s * headR * 0.72, hy - headR * 0.24, headR * 0.62], [0, 0, s * (0.1 - k * 0.1)]);
      B.cap(headR * 0.13, headR * 1.05, f.fur, [0, bodyY - 0.02, -bodyR * 0.86], [0.95, 0, 0]);
      B.sph(headR * 0.16, f.extra, [0, bodyY + headR * 0.55, -bodyR * 1.16]);
    } else if (kind === 'zebra') {
      /* 목덜미의 뻣뻣한 검은 갈기 + 귀 */
      B.box(headR * 0.16, headR * 0.66, headR * 1.0, f.dark, [0, hy + headR * 0.84, -headR * 0.14], [0.14, 0, 0]);
      for (const s of [-1, 1]) {
        B.cap(headR * 0.14, headR * 0.44, f.fur, [s * headR * 0.44, hy + headR * 0.84, -headR * 0.04], [0.1, 0, s * 0.38], [1, 1, 0.7]);
        B.cap(headR * 0.075, headR * 0.3, f.inner, [s * headR * 0.44, hy + headR * 0.84, headR * 0.03], [0.1, 0, s * 0.38], [1, 1, 0.5]);
      }
      B.cap(headR * 0.1, headR * 0.9, f.fur, [0, bodyY - 0.1, -bodyR * 0.98], [1.15, 0, 0]);
      B.sph(headR * 0.14, f.dark, [0, bodyY - 0.2, -bodyR * 1.08]);
    } else if (kind === 'tiger') {
      for (const s of [-1, 1]) {
        B.sph(headR * 0.27, f.fur, [s * headR * 0.60, hy + headR * 0.66, -headR * 0.02], [0, 0, 0], [1, 0.95, 0.55]);
        B.sph(headR * 0.14, '#F6E3C8', [s * headR * 0.60, hy + headR * 0.66, headR * 0.12], [0, 0, 0], [1, 0.95, 0.3]);
      }
      for (const s of [-1, 1]) for (let k = 0; k < 3; k++)
        B.box(headR * 0.30, 0.01, 0.01, '#2A2320', [s * headR * 0.68, hy - headR * 0.2, headR * 0.64], [0, 0, s * (0.12 - k * 0.12)]);
      B.cap(headR * 0.11, headR * 0.95, f.fur, [0, bodyY - 0.12, -bodyR * 0.98], [1.15, 0, 0]);
      for (let k = 0; k < 3; k++) B.box(headR * 0.16, 0.012, headR * 0.3, '#2A2320', [0, bodyY - 0.2 - k * 0.11, -bodyR * 1.02], [0, 0, 0]);
    } else if (kind === 'giraffe') {
      /* 긴 목 + 머리 위 뿔(오시콘) + 옆으로 뻗은 귀 */
      for (const s of [-1, 1]) {
        B.cyl(headR * 0.1, headR * 0.12, headR * 0.46, f.dark, [s * headR * 0.32, hy + headR * 1.06, -headR * 0.04], [0, 0, s * 0.1], 8);
        B.sph(headR * 0.17, f.extra, [s * headR * 0.35, hy + headR * 1.3, -headR * 0.04]);
        B.cap(headR * 0.15, headR * 0.36, f.fur, [s * headR * 0.84, hy + headR * 0.1, -headR * 0.06], [0.1, 0, Math.PI / 2 + s * 0.3], [1, 1, 0.55]);
      }
      B.sph(headR * 0.34, f.belly, [0, hy - headR * 0.5, headR * 0.42], [0.34, 0, 0], [1, 0.72, 0.9]);
      B.cap(headR * 0.08, headR * 1.0, f.fur, [0, bodyY - 0.2, -bodyR * 0.95], [1.15, 0, 0]);
      B.sph(headR * 0.17, f.dark, [0, bodyY - 0.34, -bodyR * 1.1]);
    } else if (kind === 'rhino') {
      /* 코 위 큰 뿔 — 뒤에서도 머리 위로 뿔 끝이 솟아 보이게 */
      B.cone(headR * 0.34, headR * 2.15, '#F8F2E2', [0, hy + headR * 0.46, headR * 0.62], [0.34, 0, 0], 10);
      B.cone(headR * 0.17, headR * 0.5, '#E2D8C4', [0, hy + headR * 0.2, headR * 0.36], [0.5, 0, 0], 8);
      for (const s of [-1, 1]) B.cap(headR * 0.13, headR * 0.32, f.dark, [s * headR * 0.6, hy + headR * 0.8, -headR * 0.12], [0.1, 0, s * 0.5], [1, 1, 0.7]);
      B.sph(headR * 0.33, '#CFD3D6', [0, hy - headR * 0.26, headR * 0.66], [0, 0, 0], [1.55, 0.72, 0.72]);
      B.sph(bodyR * 0.80, f.fur, [0, bodyY + 0.04, -bodyR * 0.14], [0, 0, 0], [1.16, 0.88, 0.96]);
      B.cap(headR * 0.1, headR * 0.6, f.dark, [0, bodyY - 0.2, -bodyR * 1.05], [1.35, 0, 0]);
    } else if (kind === 'elephant') {
      for (const s of [-1, 1]) {
        B.sph(headR * 1.08, f.dark, [s * headR * 0.9, hy - headR * 0.06, -headR * 0.2], [0, s * 0.42, 0], [0.15, 1.0, 0.92]);
        B.sph(headR * 0.72, f.inner, [s * headR * 0.84, hy - headR * 0.06, -headR * 0.12], [0, s * 0.42, 0], [0.1, 0.82, 0.72]);
      }
      for (let k = 0; k < 5; k++) {
        const t = k / 4;
        B.sph(headR * (0.30 - t * 0.14), f.fur, [0, hy - headR * (0.5 + t * 1.02), headR * (0.56 + Math.sin(t * 2.4) * 0.28)], [0, 0, 0], [1, 1, 1]);
      }
      for (const s of [-1, 1]) B.cone(headR * 0.09, headR * 0.5, '#FFFFFF', [s * headR * 0.32, hy - headR * 0.6, headR * 0.56], [-1.3, 0, s * 0.18], 8);
      B.cap(headR * 0.09, headR * 0.5, f.dark, [0, bodyY - 0.22, -bodyR * 1.02], [1.4, 0, 0]);
    } else if (kind === 'fox') {
      /* 뾰족 귀 + 길게 뻗은 주둥이 + 흰 끝의 부푼 꼬리 */
      for (const s of [-1, 1]) {
        B.cone(headR * 0.30, headR * 0.80, f.fur, [s * headR * 0.46, hy + headR * 0.92, -headR * 0.02], [0, 0, s * 0.30], 4);
        B.cone(headR * 0.17, headR * 0.46, f.inner, [s * headR * 0.46, hy + headR * 0.90, headR * 0.10], [0, 0, s * 0.30], 4);
      }
      B.cone(headR * 0.30, headR * 0.74, f.fur, [0, hy - headR * 0.28, headR * 0.64], [Math.PI / 2 + 0.16, 0, 0], 10);
      B.sph(headR * 0.21, f.belly, [0, hy - headR * 0.42, headR * 0.74], [0, 0, 0], [1.15, 0.66, 0.9]);
      B.cap(headR * 0.33, headR * 1.45, f.fur, [0, bodyY + 0.02, -bodyR * 1.02], [0.95, 0, 0], [1, 1, 0.85]);
      B.sph(headR * 0.25, f.belly, [0, bodyY + headR * 0.46, -bodyR * 1.62], [0, 0, 0], [1, 1.05, 0.9]);
    } else if (kind === 'owl') {
      /* 접시형 얼굴 원판 2장 + 큰 눈 + 노란 부리 + 귀깃 */
      for (const s of [-1, 1]) {
        B.cyl(headR * 0.44, headR * 0.44, 0.03, f.belly, [s * headR * 0.34, hy + headR * 0.02, headR * 0.84], [Math.PI / 2, 0, 0], 20);
        B.cyl(headR * 0.46, headR * 0.46, 0.014, f.inner, [s * headR * 0.34, hy + headR * 0.02, headR * 0.86], [Math.PI / 2, 0, 0], 20);
      }
      B.cone(headR * 0.13, headR * 0.32, f.extra, [0, hy - headR * 0.16, headR * 1.0], [Math.PI / 2, 0, 0], 4);
      for (const s of [-1, 1]) B.cone(headR * 0.16, headR * 0.52, f.fur, [s * headR * 0.52, hy + headR * 0.92, -headR * 0.06], [0, 0, s * 0.42], 5);
      for (const s of [-1, 1]) B.sph(headR * 0.30, f.dark, [s * (bodyR + 0.02), bodyY, -0.02], [0, 0, s * 0.18], [0.45, 1.2, 0.9]);
      B.cone(headR * 0.2, headR * 0.52, f.dark, [0, bodyY - 0.16, -bodyR * 0.98], [-1.95, 0, 0], 6);
    } else if (kind === 'panda') {
      /* 검은 귀·눈두덩·어깨 띠 — 흰 몸과 대비 */
      for (const s of [-1, 1]) B.sph(headR * 0.28, f.dark, [s * headR * 0.62, hy + headR * 0.74, -headR * 0.06], [0, 0, 0], [1, 1, 0.55]);
      B.box(bodyR * 1.62, bodyR * 0.42, bodyR * 1.1, f.dark, [0, bodyY + bodyR * 0.5, 0.0]);
      for (const s of [-1, 1]) B.sph(bodyR * 0.42, f.dark, [s * (bodyR * 0.62), bodyY - bodyR * 0.5, -bodyR * 0.2], [0, 0, 0], [1, 0.9, 0.9]);
    } else if (kind === 'beaver') {
      /* 작은 귀 + 앞니 2개 + 납작하고 넓은 꼬리 */
      for (const s of [-1, 1]) B.sph(headR * 0.17, f.dark, [s * headR * 0.62, hy + headR * 0.68, -headR * 0.04], [0, 0, 0], [1, 1, 0.6]);
      for (const s of [-1, 1]) B.box(headR * 0.15, headR * 0.24, 0.02, '#FBF6E8', [s * headR * 0.08, hy - headR * 0.64, headR * 0.90]);
      B.box(headR * 0.56, 0.07, headR * 0.95, f.dark, [0, bodyY - 0.26, -bodyR * 1.24], [0.18, 0, 0]);
      for (let k = 0; k < 3; k++) B.box(headR * 0.5, 0.012, 0.02, '#56381F', [0, bodyY - 0.22, -bodyR * 1.24 - 0.12 + k * 0.12]);
    } else if (kind === 'otter') {
      /* 작은 귀 + 수염 + 가늘고 긴 꼬리 */
      for (const s of [-1, 1]) B.sph(headR * 0.15, f.dark, [s * headR * 0.60, hy + headR * 0.64, -headR * 0.05], [0, 0, 0], [1, 1, 0.6]);
      for (const s of [-1, 1]) for (let k = 0; k < 3; k++)
        B.box(headR * 0.44, 0.006, 0.006, '#F1E8D6', [s * headR * 0.58, hy - headR * 0.34 + k * 0.055, headR * 0.80], [0, 0, s * (0.12 - k * 0.12)]);
      B.cap(headR * 0.20, headR * 1.15, f.fur, [0, bodyY - 0.12, -bodyR * 1.0], [1.1, 0, 0], [1, 1, 0.8]);
    } else if (kind === 'raccoon') {
      /* 눈가 검은 마스크 + 링 꼬리 + 뾰족 귀 */
      for (const s of [-1, 1]) {
        B.cone(headR * 0.24, headR * 0.54, f.fur, [s * headR * 0.50, hy + headR * 0.86, -headR * 0.02], [0, 0, s * 0.26], 4);
        B.cone(headR * 0.13, headR * 0.32, f.inner, [s * headR * 0.50, hy + headR * 0.84, headR * 0.10], [0, 0, s * 0.26], 4);
      }
      B.sph(headR * 0.64, '#2B2E31', [0, hy + headR * 0.10, headR * 0.52], [0, 0, 0], [1.15, 0.34, 0.55]);
      B.cap(headR * 0.27, headR * 1.2, f.fur, [0, bodyY - 0.02, -bodyR * 1.0], [1.0, 0, 0], [1, 1, 0.85]);
      for (let k = 0; k < 3; k++) B.cyl(headR * 0.28, headR * 0.28, headR * 0.16, '#3B4045', [0, bodyY + 0.14 + k * 0.17, -bodyR * 1.34 - k * 0.05], [1.0, 0, 0], 12);
    } else if (kind === 'turtle') {
      /* 둥근 등딱지 2겹 + 육각 판 + 짧은 부리 */
      B.sph(headR * 1.04, f.dark, [0, bodyY + 0.12, -bodyR * 1.05], [0, 0, 0], [1.56, 1.26, 0.98]);
      B.sph(headR * 0.94, f.fur, [0, bodyY + 0.12, -bodyR * 1.22], [0, 0, 0], [1.44, 1.14, 0.86]);
      B.sph(headR * 0.86, f.inner, [0, bodyY + 0.13, -bodyR * 1.40], [0, 0, 0], [1.30, 1.02, 0.70]);
      for (const [ox, oy] of [[0, 0.40], [-0.50, 0.10], [0.50, 0.10], [0, -0.30]]) {
        B.sph(headR * 0.22, f.dark, [ox * headR * 1.25, bodyY + 0.12 + oy * headR, -bodyR * 2.05], [0, 0, 0], [1, 1, 0.45]);
      }
      B.cone(headR * 0.15, headR * 0.30, f.extra, [0, hy - headR * 0.26, headR * 0.92], [Math.PI / 2, 0, 0], 5);
      B.cap(headR * 0.30, headR * 0.5, f.fur, [0, bodyY + bodyR * 0.82, -headR * 0.05], [0.25, 0, 0], [1, 1, 0.9]);
    } else if (kind === 'octopus') {
      /* 매끈한 머리(망토) + 여덟 팔 */
      B.sph(headR * 0.94, f.fur, [0, hy + headR * 0.42, -headR * 0.04], [0, 0, 0], [1.04, 1.18, 1.0]);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + 0.39;
        const dx = Math.cos(a), dz = Math.sin(a);
        B.cap(0.058, 0.34, f.fur, [dx * bodyR * 1.02, 0.30, dz * bodyR * 1.02], [dz * 1.02, 0, -dx * 1.02], [1, 1, 0.95]);
        B.sph(0.05, f.inner, [dx * bodyR * 1.78, 0.13, dz * bodyR * 1.78]);
      }
      B.sph(headR * 0.20, f.inner, [0, hy + headR * 0.72, headR * 0.72], [0, 0, 0], [1.4, 0.9, 0.5]);
    } else if (kind === 'squirrel') {
      /* 다람쥐 — 의자 뒤로 솟구치는 부푼 꼬리 + 볼 + 앞니 (토끼·고양이와 실루엣이 갈린다) */
      for (const s of [-1, 1]) {
        B.cone(headR * 0.24, headR * 0.4, f.fur, [s * headR * 0.46, hy + headR * 0.78, -headR * 0.02], [0, 0, s * 0.16], 6);
        B.cone(headR * 0.12, headR * 0.2, f.inner, [s * headR * 0.46, hy + headR * 0.78, headR * 0.08], [0, 0, s * 0.16], 6);
        B.sph(headR * 0.24, f.belly, [s * headR * 0.58, hy - headR * 0.3, headR * 0.44], [0, 0, 0], [1, 0.86, 0.62]);
        B.box(headR * 0.12, headR * 0.22, 0.02, '#FBF6E8', [s * headR * 0.075, hy - headR * 0.66, headR * 0.9]);
      }
      const tail = [
        [0.16, bodyY - 0.12, -bodyR * 1.02, 0.24, f.accent],
        [0.22, bodyY + 0.18, -bodyR * 1.3, 0.27, f.fur],
        [0.26, bodyY + 0.5, -bodyR * 1.34, 0.24, f.accent],
        [0.24, bodyY + 0.76, -bodyR * 1.12, 0.17, f.fur],
      ];
      for (const [tx, ty, tz, tr, col] of tail) B.sph(tr, col, [tx, ty, tz], [0, 0, 0], [1, 1, 0.92]);
    } else if (kind === 'parrot') {
      /* 앵무새 — 갈고리 부리 + 볏 + 접은 날개 + 긴 꼬리깃 (부엉이와 달리 얼굴 원판이 없다) */
      B.cone(headR * 0.26, headR * 0.52, f.extra, [0, hy - headR * 0.14, headR * 0.92], [Math.PI / 2 + 0.35, 0, 0], 6);
      B.sph(headR * 0.13, f.extra, [0, hy - headR * 0.34, headR * 0.96], [0, 0, 0], [1, 0.9, 1]);
      for (let k = 0; k < 3; k++) {
        const off = Math.abs(k - 1);
        B.cone(headR * 0.085, headR * (0.5 - off * 0.12), f.accent,
          [(k - 1) * headR * 0.22, hy + headR * (0.94 + 0.12 * (1 - off)), -headR * 0.14], [-0.42, 0, (k - 1) * 0.34], 5);
      }
      for (const s of [-1, 1]) {
        B.sph(bodyR * 0.94, f.dark, [s * bodyR * 0.92, bodyY + 0.06, -0.02], [0, 0, s * 0.22], [0.38, 1.12, 0.78]);
        B.sph(headR * 0.13, f.belly, [s * headR * 0.34, hy + headR * 0.08, headR * 0.86], [0, 0, 0], [1.05, 0.95, 0.3]);
      }
      for (let k = 0; k < 3; k++) {
        B.box(headR * 0.12, headR * (1.15 - k * 0.14), 0.02, k === 1 ? f.accent : f.dark,
          [(k - 1) * headR * 0.1, bodyY - 0.34 - k * 0.02, -bodyR * 0.98], [0.55, 0, (k - 1) * 0.06]);
      }
    } else if (kind === 'deer') {
      /* 사슴(카피) — 가지 진 뿔 + 옆으로 선 긴 귀 + 눈가·주둥이의 크림 털 */
      for (const s of [-1, 1]) {
        // 뿔: 위로 길게 자란 줄기 + 앞뒤로 갈라진 가지 (멀리서도 사슴)
        B.cyl(headR * 0.060, headR * 0.085, headR * 0.95, '#E7D9BE',
          [s * headR * 0.40, hy + headR * 1.32, -headR * 0.10], [0.10, 0, s * 0.34], 7);
        B.cyl(headR * 0.045, headR * 0.060, headR * 0.50, '#E7D9BE',
          [s * headR * 0.72, hy + headR * 1.62, headR * 0.10], [0.78, 0, s * 1.0], 6);
        B.cyl(headR * 0.040, headR * 0.055, headR * 0.42, '#E7D9BE',
          [s * headR * 0.47, hy + headR * 1.72, -headR * 0.22], [-0.50, 0, s * 0.45], 6);
        // 귀 — 머리 옆으로 길게 뻗어 사슴 실루엣
        B.cap(headR * 0.18, headR * 0.50, f.fur,
          [s * headR * 0.84, hy + headR * 0.40, -headR * 0.10], [0.1, 0, s * 1.02], [1, 1, 0.52]);
        B.cap(headR * 0.11, headR * 0.32, f.inner,
          [s * headR * 0.88, hy + headR * 0.41, -headR * 0.04], [0.1, 0, s * 1.02], [1, 1, 0.42]);
        // 눈가 밝은 탈
        B.sph(headR * 0.135, f.belly, [s * headR * 0.34, hy + headR * 0.07, headR * 0.70], [0, 0, 0], [1.1, 0.95, 0.30]);
      }
      // 크림 주둥이와 짧은 꼬리
      B.sph(headR * 0.29, f.belly, [0, hy - headR * 0.44, headR * 0.56], [0, 0, 0], [1.15, 0.72, 0.8]);
      B.cap(headR * 0.10, headR * 0.52, f.fur, [0, bodyY - 0.10, -bodyR * 1.02], [1.2, 0, 0]);
      B.sph(headR * 0.13, f.belly, [0, bodyY - 0.20, -bodyR * 1.18]);
    } else if (kind === 'hamster') {
      /* v4.5 뿌요 — 아가 햄스터: 동근 귀 + 볼주머니 2개 + 앞니 + 짧은 꼬리 (파스텔 핑크) */
      for (const s of [-1, 1]) {
        B.sph(headR * 0.30, f.fur, [s * headR * 0.68, hy + headR * 0.72, -headR * 0.05], [0, 0, 0], [1, 1, 0.62]);      // 동근 귀
        B.sph(headR * 0.17, f.inner, [s * headR * 0.68, hy + headR * 0.74, headR * 0.05], [0, 0, 0], [1, 1, 0.5]);    // 귀 안쪽
        B.sph(headR * 0.42, f.belly, [s * headR * 0.62, hy - headR * 0.30, headR * 0.44], [0, 0, 0], [1, 0.94, 0.74]); // 볼주머니
        B.box(headR * 0.10, headR * 0.18, 0.02, '#FFFDF8', [s * headR * 0.065, hy - headR * 0.60, headR * 0.90]);       // 앞니
      }
      B.sph(headR * 0.22, f.belly, [0, hy - headR * 0.46, headR * 0.64], [0, 0, 0], [1.2, 0.86, 0.66]);   // 입가 크림 털
      B.sph(headR * 0.15, f.extra, [0, hy - headR * 0.22, headR * 0.92], [0, 0, 0], [1.2, 0.9, 0.9]);     // 분홍 코
      B.sph(bodyR * 0.94, f.fur, [0, bodyY + 0.02, -bodyR * 0.06], [0, 0, 0], [1.08, 0.96, 1.0]);         // 통통한 몸
      B.cap(headR * 0.12, headR * 0.26, f.fur, [0, bodyY - 0.16, -bodyR * 1.02], [1.15, 0, 0]);          // 짧은 꼬리
      B.sph(headR * 0.10, f.belly, [0, bodyY - 0.20, -bodyR * 1.18]);
    }

    const bodyMesh = B.build(matteM, { cast: false, receive: false });
    if (bodyMesh) rig.add(bodyMesh);
    if (texParts.length) {
      const groups = new Map();
      for (const p of texParts) {
        if (!groups.has(p.key)) groups.set(p.key, []);
        groups.get(p.key).push(p.geo);
      }
      for (const [key, geos] of groups) {
        const m = new THREE.Mesh(mergeGeometries(geos, false), texMat(key));
        m.castShadow = false; m.receiveShadow = false;
        rig.add(m);
      }
    }

    /* 눈 (깜빡임) */
    const eyeB = new Builder();
    const ex = headR * (spec.eyeX ?? 0.34) * hs[0], ey = hy + headR * (spec.eyeY ?? 0.09) * hs[1];
    const ez = headR * hs[2] * (spec.eyeZ ?? 0.9);        // 늘린 얼굴(얼룩말 등)에서도 눈이 표면에 오도록
    const eyeR = headR * (spec.eyeR ?? 0.165);
    for (const s of [-1, 1]) {
      if (spec.eyePatch) eyeB.sph(headR * (spec.patchR ?? 0.27), spec.patchColor || f.belly, [s * ex, ey, ez - headR * 0.05], [0, 0, 0], [1.1, 1.05, 0.4]);
      eyeB.sph(eyeR, '#2B2723', [s * ex, ey, ez], [0, 0, 0], [1, 1.1, 0.7]);
      eyeB.sph(eyeR * 0.36, '#FFFFFF', [s * ex + eyeR * 0.3, ey + eyeR * 0.66, ez + eyeR * 0.54]);
    }
    const eyes = eyeB.build(matteM, { cast: false, receive: false });
    rig.add(eyes);

    /* 팔 · 다리 */
    const limbM = new THREE.MeshLambertMaterial({ color: spec.armCol || f.dark });
    const legM = spec.legTex ? new THREE.MeshLambertMaterial({ map: speciesTex(spec.legTex) }) : new THREE.MeshLambertMaterial({ color: f.fur });
    const shoulderY = spec.shoulderY ?? 0.78;
    const armR0 = spec.armR ?? 0.055, armLen = spec.armLen ?? 0.22;
    const legR0 = spec.legR ?? 0.062, legLen = spec.legLen ?? 0.2;
    const armL = new THREE.Group(), armR = new THREE.Group();
    for (const [g, s] of [[armL, -1], [armR, 1]]) {
      g.position.set(s * (bodyR + 0.03), shoulderY, 0);
      const a = new THREE.Mesh(new THREE.CapsuleGeometry(armR0, armLen, 3, 7), limbM);
      a.position.y = -0.13;
      g.add(a); root.add(g);
    }
    const legL = new THREE.Group(), legR = new THREE.Group();
    for (const [g, s] of [[legL, -1], [legR, 1]]) {
      g.position.set(s * 0.11, 0.5, 0);
      const l = new THREE.Mesh(new THREE.CapsuleGeometry(legR0, legLen, 3, 7), legM);
      l.position.y = -0.15;
      g.add(l); root.add(g);
      const foot = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), limbM);
      foot.scale.set(1.15, 0.6, 1.5); foot.position.set(0, -0.27, 0.05);
      g.add(foot);
    }

    /* 깃발 — 오른손에 쥔 채 팔을 따라 움직인다 */
    const flag = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.62, 6), new THREE.MeshLambertMaterial({ color: '#8A8274' }));
    pole.position.y = 0.24;
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.24), new THREE.MeshLambertMaterial({ color: ids_color(id), side: THREE.DoubleSide }));
    cloth.position.set(0.19, 0.44, 0);
    flag.add(pole, cloth);
    flag.position.set(0, -0.28, 0.04);
    flag.visible = false;
    armR.add(flag);

    /* 머그 */
    const mug = new THREE.Group();
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.048, 0.1, 9), new THREE.MeshLambertMaterial({ color: '#F2EBDB' }));
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.012, 5, 8), new THREE.MeshLambertMaterial({ color: '#F2EBDB' }));
    handle.position.set(0.06, 0, 0); handle.rotation.y = Math.PI / 2;
    mug.add(cup, handle);
    mug.position.set(-0.28, 0.62, 0.12);
    mug.visible = false;
    root.add(mug);

    /* 김 */
    const steam = [];
    for (let i = 0; i < 2; i++) {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), steamM.clone());
      s.position.set(-0.28 + i * 0.06, 0.76, 0.12);
      s.visible = false;
      root.add(s); steam.push(s);
    }

    /* 상태 말풍선 */
    const bubble = new THREE.Sprite(bubbleM.await);
    bubble.scale.set(0.40, 0.40, 1);
    bubble.renderOrder = 10;
    bubble.visible = false;
    scene.add(bubble);                                     // 머리 위 월드 좌표에 매 프레임 배치

    /* 결재 대기 배지 — 머리 위에 뜨는 '손 들기 + 건수' 표식 */
    const badge = new THREE.Sprite(badgeMaterial(1).clone());
    badge.scale.set(0.98, 0.49, 1);
    badge.renderOrder = 12;
    badge.visible = false;
    scene.add(badge);

    /* ---- GLB 대표 캐릭터 (레몬) ----
       v4.5 — GLB_MEMBERS 에 active:false 로 표시한 항목(뿌요)은 아직 파일이 없으므로 절차적 모델을 그대로 쓴다 */
    const glbCfg = (GLB_MEMBERS[cid] && GLB_MEMBERS[cid].active !== false) ? GLB_MEMBERS[cid] : null;
    let glb = null;
    if (glbCfg) {
      const wrap = new THREE.Group();                 // GLB 본체 — rig와 같은 자리에 겹쳐 둔다
      wrap.visible = false;
      root.add(wrap);
      /* GLB는 몸이 한 메쉬라 팔을 따로 못 움직인다 → 결재 대기 때 어깨에서 올라오는 손을 따로 붙인다 */
      const paw = new THREE.Group();
      const pawM = new THREE.MeshLambertMaterial({ color: f.fur });
      const pawArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.4, 3, 8), pawM);
      pawArm.position.y = -0.21;
      const pawBall = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 10), pawM);
      pawBall.position.set(0, -0.48, 0.01);
      pawBall.scale.set(1, 1.06, 0.92);
      paw.add(pawArm, pawBall);
      paw.position.set(0.3, 0.92, 0.03);
      paw.visible = false;
      root.add(paw);
      glb = { wrap, paw, ready: false, cfg: glbCfg, top: 0 };
      loadGLB(glbCfg.url).then(src => {
        const m = src.clone(true);
        m.scale.setScalar(glbCfg.scale);
        /* 붙이기 전에 재면 월드 배율(루트 1.34배·알파)이 섮이지 않는 순수 로컬 키가 나온다 */
        const bb = new THREE.Box3().setFromObject(m);
        wrap.add(m);
        /* 절차적 몸을 끄고 GLB로 교체 — 실패하면 이 코드에 닿지 않으므로 종전 토끼가 남는다 */
        rig.visible = false; eyes.visible = false;
        armL.visible = false; armR.visible = false; legL.visible = false; legR.visible = false;
        wrap.visible = true;
        /* 실측 키(귀 끝)로 배지·이름표·클릭 박스를 다시 맞춘다 */
        glb.top = Math.max(headTop, bb.max.y / glbCfg.scale);
        glb.ready = true;
        if (glb.ch) glb.ch.labelH = Math.max(2.2, glb.top * CH_SCALE + 0.74);
        if (glb.top > headTop) {
          hit.scale.y = glb.top / headTop;
          hit.position.y = hitH * hit.scale.y / 2;
        }
      }).catch(err => {
        console.warn('[office3d] ' + cid + '.glb 폴백 —', err?.message || err);
      });
    }

    /* 블롭 그림자 */
    const blob = new THREE.Mesh(blobGeo, blobM);
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.014;
    blob.scale.set(0.9, 0.9, 1);
    root.add(blob);

    /* 클릭 판정용 히트박스 */
    const headTop = hy + headR * (spec.headTopF ?? 1.1);
    const hitH = Math.max(1.42, headTop + 0.05);
    const hit = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.7, headR * 2.2), hitH, 0.7),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    hit.position.y = hitH / 2;
    hit.userData.agentId = id;
    root.add(hit);
    pickables.push(hit);

    root.position.set(0, 0, 0);
    scene.add(root);
    const ch = {
      id, root, rig, bodyMesh, eyes, armL, armR, legL, legR, flag, mug, steam, blob, hit, bubble, badge, glb,
      headTop, labelH: Math.max(2.2, headTop * CH_SCALE + 0.74),
      fur: f, kind, spec,
      pose: { legL: 0, legR: 0, armL: 0, armR: 0, y: 0, tilt: 0, roll: 0, sit: 0, eye: 1 },
    };
    if (glb) glb.ch = ch;          // GLB가 늦게 도착하면 이름표 높이를 그때 고친다
    return ch;
  }

  function ids_color(id) {
    return ({ lemon: '#E9B44C', claude: '#B5835A', gemini: '#6C8FB8', family: '#E3A79A', blog: '#D8B87E', reviews: '#C98252', hemory: '#9A8FA8', cloba: '#8C9498',
      runner: '#C9922E', apps: '#7E9BB8', pipelines: '#D9873F', qa: '#7C8FA4', icaps: '#A5744C', release: '#5F8C7A',
      novel: '#7FA36F', webtoon: '#9A76AB', gpt: '#B98A5C', vooy: '#6FAF93', keyring: '#D99A4E', ppuyo: '#F08CA8' })[id] || '#C2453C';
  }

  /* ---------- 책상 클릭 판정 ---------- */
  for (let i = 0; i < DESKS.length; i++) {
    const id = Object.keys(DESK_OF).find(k => DESK_OF[k] === i);
    const hb = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.2, 1.1),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    hb.position.set(DESKS[i].x, 0.55, DESKS[i].z);
    hb.userData.agentId = id;
    scene.add(hb); pickables.push(hb);
  }
  const apHb = new THREE.Mesh(new THREE.BoxGeometry(2.7, 2.6, 1.0),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
  apHb.position.set(AD.x, 1.3, AD.z);
  apHb.userData.approval = true;
  scene.add(apHb); pickables.push(apHb);
  if (DECOR === 'ops') {
    const meetHb = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.0, 3.4),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    meetHb.position.set(4.35, 1.0, 4.35);
    meetHb.userData.meeting = true;
    scene.add(meetHb); pickables.push(meetHb);
  }

  /* ---------- 꼬마 서브에이전트 ---------- */
  const minions = [];
  const MINION_MAX = 14;
  const minionBodyGeo = (() => {
    const b = new Builder();
    b.cap(0.11, 0.12, '#F2D45C', [0, 0.26, 0], [0, 0, 0], [1, 1, 0.9]);
    b.box(0.23, 0.14, 0.2, '#7A93B8', [0, 0.16, 0]);
    b.box(0.24, 0.03, 0.21, '#5E7699', [0, 0.22, 0]);
    b.sph(0.075, '#E9ECD9', [0, 0.36, 0.06], [0, 0, 0], [1, 0.7, 0.5]);
    b.torus(0.052, 0.016, '#3E4448', [-0.05, 0.38, 0.075], [0.2, 0, 0]);
    b.torus(0.052, 0.016, '#3E4448', [0.05, 0.38, 0.075], [0.2, 0, 0]);
    b.cyl(0.036, 0.036, 0.02, '#D8DDE2', [-0.05, 0.38, 0.078], [Math.PI / 2, 0, 0], 8);
    b.cyl(0.036, 0.036, 0.02, '#D8DDE2', [0.05, 0.38, 0.078], [Math.PI / 2, 0, 0], 8);
    b.cyl(0.006, 0.006, 0.06, '#3E4448', [0, 0.31, 0.08], [0, 0, 0], 6);
    b.sph(0.05, '#3E4448', [0, 0.32, 0.09], [0, 0, 0], [1, 1, 0.7]);
    b.box(0.05, 0.001, 0.02, '#3A3028', [0, 0.23, 0.1]);
    return b.build(matteM, { cast: true, receive: false });
  })();
  const minionLegGeo = new THREE.BoxGeometry(0.055, 0.12, 0.06);
  const minionLegM = new THREE.MeshLambertMaterial({ color: '#4C5665' });

  function makeMinion() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(minionBodyGeo.geometry, minionBodyGeo.material);
    g.add(body);
    const l1 = new THREE.Mesh(minionLegGeo, minionLegM); l1.position.set(-0.05, 0.06, 0);
    const l2 = new THREE.Mesh(minionLegGeo, minionLegM); l2.position.set(0.05, 0.06, 0);
    g.add(l1, l2);
    const blob = new THREE.Mesh(blobGeo, blobM);
    blob.rotation.x = -Math.PI / 2; blob.scale.set(0.5, 0.5, 1); blob.position.y = 0.012;
    g.add(blob);
    g.visible = false;
    scene.add(g);
    return { g, l1, l2, owner: null, offset: new THREE.Vector3(), phase: rnd(0, 6.28), leaving: false, fade: 1, active: false };
  }
  for (let i = 0; i < MINION_MAX; i++) minions.push(makeMinion());

  /* ---------- 에이전트 제어 ---------- */
  class Agent {
    constructor(id) {
      this.id = id;
      this.ch = makeCharacter(id);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.46, 26), RING_MAT());
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.022;
      scene.add(ring);
      stateRings.set(id, ring);
      const cid = canonAgent(id);
      this.desk = DESKS[DESK_OF[cid] ?? 0];
      this.deskIndex = DESK_OF[cid] ?? 0;
      this.pos = new THREE.Vector3(this.desk.x, 0, this.desk.z + (this.desk.standDz ?? STAND_DZ));
      this.yaw = Math.PI;
      this.state = 'offline';
      this.mode = null;         // desk | stand | rest | door
      this.path = [];
      this.wp = 0;
      this.goalKey = '';
      this.spot = null;
      this.walkPhase = rnd(0, 6.28);
      this.t = rnd(0, 10);
      this.waitPhase = rnd(0, 6.28);   // 여러 명이 동시에 대기해도 제각각 움직이도록
      this.sipT = rnd(0, 4);
      this.alpha = 1;
      this.targetY = 0;
      this.repathTimer = 0;
      this.ch.root.position.set(this.pos.x, 0, this.pos.z);
    }
    seatSpot() { return [this.desk.x, this.desk.z + SEAT_DZ]; }
    standSpot() { return [this.desk.x, this.desk.z + (this.desk.standDz ?? STAND_DZ)]; }

    setState(st) {
      if (this.state === st) return;
      this.state = st;
      const ring = stateRings.get(this.id);
      if (ring) {
        ring.material.color.set(stateColor(st));
        ring.material.opacity = (st === 'awaiting' || st === 'handoff') ? 0.65 : 0.32;
      }
      this.goalKey = '';
      this.path = [];
      this.wp = 0;
      if (st === 'offline') this.waitPhase = 0;
    }

    plan() {
      if (this.state === 'idle') {
        if (!this.spot) this.assignSpot();
      } else if (this.spot) this.releaseSpot();
      const key = this.state + '|' + (this.spot?.key || '');
      if (key === this.goalKey) return;
      this.goalKey = key;
      if (this.state === 'working') {
        this.mode = 'desk'; this.releaseSpot();
        this.goTo([this.seatSpot()]);
      } else if (this.state === 'awaiting' || this.state === 'handoff') {
        this.mode = 'stand'; this.releaseSpot();
        this.goTo([this.standSpot()]);
      } else if (this.state === 'offline') {
        this.mode = 'door'; this.releaseSpot();
        this.goTo([[ROOM.x0 + 0.55, DOOR.z], [ROOM.x0 - 0.2, DOOR.z]]);
      } else {
        this.mode = 'rest';
        if (this.spot) this.goTo([this.spot.pos]);
        else { this.mode = 'desk'; this.goTo([this.seatSpot()]); }
      }
    }
    assignSpot() {
      const s = pickSpot(this);
      if (s) { this.spot = s; taken.set(s.key, this.id); }
    }
    releaseSpot() {
      if (this.spot) { taken.delete(this.spot.key); this.spot = null; }
    }
    goTo(points) {
      const last = points[points.length - 1];
      const path = nav.find([this.pos.x, this.pos.z], last);
      // 문 밖 지점은 경로에 없으므로, 도착 후 마지막 지점으로 직선 이동
      this.path = path;
      this.wp = 0;
      if (points.length > 1 && path.length) {
        const end = path[path.length - 1];
        if (Math.hypot(end[0] - last[0], end[1] - last[1]) > 0.4) this.path.push(points[points.length - 1]);
      }
      this.goalPos = last;
    }
    restSpotFree() {}
    update(dt) {
      this.t += dt;
      // 목표 재계획(장기 정지 상태에서 자리 변경 등)
      this.plan();

      const ch = this.ch;
      let moving = false;
      if (this.path.length && this.wp < this.path.length) {
        const target = this.path[this.wp];
        const dx = target[0] - this.pos.x, dz = target[1] - this.pos.z;
        const d = Math.hypot(dx, dz);
        const speed = (this.state === 'offline' ? 1.35 : this.state === 'idle' ? 0.85 : 1.15);
        const step = speed * dt;
        if (d <= Math.max(step, 0.06)) {
          this.pos.x = target[0]; this.pos.z = target[1]; this.wp++;
          if (this.wp >= this.path.length) this.path = [];
        } else {
          this.pos.x += (dx / d) * step;
          this.pos.z += (dz / d) * step;
          const want = Math.atan2(dx, dz);
          let diff = ((want - this.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
          this.yaw += diff * Math.min(1, dt * 9);
          moving = true;
        }
        if (moving) this.walkPhase += step * 7.2;
      }

      // 휴식 자리(소파·의자)는 가구 안이라 A* 목표가 앞쪽에서 멈춘다 → 마지막 한 칸은 직선으로 앉는다
      if (this.mode === 'rest' && this.spot && !this.path.length) {
        const sx = this.spot.pos[0] - this.pos.x, sz = this.spot.pos[1] - this.pos.z;
        const sd = Math.hypot(sx, sz);
        if (sd > 0.03) {
          const st = Math.min(sd, 1.1 * dt);
          this.pos.x += (sx / sd) * st;
          this.pos.z += (sz / sd) * st;
          moving = true;
          this.walkPhase += st * 7.2;
        }
      }

      const atDesk = this.mode === 'desk' && !this.path.length;
      const atRest = this.mode === 'rest' && !this.path.length;
      const atStand = (this.mode === 'stand' || this.mode === 'door') && !this.path.length;

      // 목표 자세
      let p = ch.pose;
      let tLegL = 0, tLegR = 0, tArmL = 0, tArmR = 0, tY = 0, tSit = 0, tTilt = 0, tRoll = 0;

      if (moving) {
        tLegL = Math.sin(this.walkPhase) * 0.62;
        tLegR = -tLegL;
        tArmL = -Math.sin(this.walkPhase) * 0.4;
        tArmR = -tArmL;
        tY = Math.abs(Math.sin(this.walkPhase)) * 0.035;
        tTilt = Math.sin(this.walkPhase * 0.5) * 0.03;
      } else if (atDesk && this.state === 'working') {
        tSit = 1;
        tLegL = -1.45; tLegR = -1.45;
        tArmL = -1.15 + Math.sin(this.t * 13) * 0.12;
        tArmR = -1.15 + Math.cos(this.t * 11) * 0.12;
        tY = Math.sin(this.t * 2.4) * 0.01;
        tTilt = -0.06;
      } else if (atStand && (this.state === 'awaiting' || this.state === 'handoff')) {
        // 점프 없음 — 제자리에 서서, 가끔 손을 들고 고개를 갸우뚱하며 ⁉ 말풍선을 띄운다
        const w = this.t + this.waitPhase;
        tY = 0;
        tLegL = 0; tLegR = 0;
        if (this.state === 'awaiting') {
          // 5.2초 주기 중 2.2초만 손을 든다 → 여러 명이 대기해도 화면이 산만하지 않다
          const cyc = (w % 5.2);
          const k = cyc < 2.2 ? Math.sin((cyc / 2.2) * Math.PI) : 0;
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
      } else if (atRest && this.spot) {
        if (this.spot.kind === 'sofa' || this.spot.kind === 'cafe') {
          tSit = 1;
          tLegL = -1.45; tLegR = -1.45;
          this.sipT += dt;
          const sip = (this.sipT % 7) > 5.2 ? 1 : 0;
          tArmL = sip ? -1.5 : -0.55;
          tArmR = -0.3;
          tY = Math.sin(this.t * 1.6) * 0.012;
          tTilt = 0.04;
        } else {
          // 커피머신 앞에 서서
          tArmL = -1.4 + Math.sin(this.t * 2.2) * 0.2;
          tArmR = -0.4;
          tY = 0;
        }
      } else if (atStand && this.state === 'offline') {
        tArmL = 0; tArmR = 0;
      }

      /* ---- 결재 대기 = 손 들기 ----
         결재함에 내 안건이 남아 있는 캐릭터는 상태(작업·대기·휴식)와 상관없이
         오른팔을 높이 들고 천천히 흔든다. 머리 위 배지는 건수를 보여 준다. */
      const pend = pendingBy.get(this.id) || 0;
      const signal = pend > 0 && this.alpha > 0.3 && this.state !== 'offline' && !moving;
      if (signal) {
        const wave = Math.sin((this.t + this.waitPhase) * 5.6);
        tArmR = Math.min(tArmR, -2.42 + wave * 0.13);
        if (atDesk) { tTilt = Math.min(tTilt, -0.09); tRoll += wave * 0.012; }
      }

      // 부드럽게 섞기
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
      /* GLB는 몸이 한 덩어리 — 기울기·갸우뚱은 GLB 묶음에 그대로 옮긴다 */
      if (ch.glb?.ready) {
        ch.glb.wrap.rotation.x = p.tilt;
        ch.glb.wrap.rotation.z = p.roll * 1.6;
        ch.glb.wrap.position.y = 0;
        const showPaw = signal;
        ch.glb.paw.visible = showPaw;
        if (showPaw) {
          ch.glb.paw.rotation.set(0, Math.sin((this.t + this.waitPhase) * 2.4) * 0.22, 2.52 + Math.sin((this.t + this.waitPhase) * 5.6) * 0.13);
        }
      }

      // 앉기: 엉덩이를 의자 높이로 (GLB는 관절이 없어 선 자세로 둔다)
      const seatY = this.spot ? this.spot.seatY : 0.52;
      /* 앉기 — 절차적 캐릭터는 엉덩이를 의자 높이로 내린다.
         GLB는 관절이 없어 대신 몸을 0.30 내려 책상에 앉은 실루엣을 만든다(다리는 책상에 가린다). */
      const baseY = ch.glb?.ready ? -p.sit * 0.30 : p.sit * (seatY - 0.5 * CH_SCALE);
      let scaleY = 1;
      if (atStand && (this.state === 'awaiting' || this.state === 'handoff') && p.y > 0.02) {
        scaleY = 1 - p.y * 0.35;
      }

      // 정지 중에는 자세에 맞는 방향 보기
      if (!moving) {
        let want = this.yaw;
        if (this.mode === 'desk') want = Math.PI - 0.42;   // 책상을 보되 살짝 돌아앉아 얼굴·실루엣이 보이게
        else if (this.mode === 'rest' && this.spot) want = this.spot.yaw;
        else if (this.state === 'awaiting' || this.state === 'handoff') want = 0;
        else if (this.state === 'offline') want = -Math.PI / 2;
        const diff = ((want - this.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        this.yaw += diff * Math.min(1, dt * 4.5);
      }

      if (this.state === 'offline' && this.pos.x < ROOM.x0 + 0.3) this.alpha = damp(this.alpha, 0, 3.4, dt);
      else this.alpha = damp(this.alpha, 1, 6, dt);
      ch.root.position.set(this.pos.x, baseY + p.y * CH_SCALE, this.pos.z);
      const a = clamp(this.alpha, 0, 1);
      const sxz = (1 + (1 - scaleY) * 0.4) * a * CH_SCALE;
      ch.root.scale.set(sxz, scaleY * a * CH_SCALE, sxz);
      ch.root.visible = a > 0.04;
      ch.root.rotation.y = this.yaw;

      // 깜빡임
      const blink = (Math.sin(this.t * 0.7 + this.deskIndex) > 0.985) ? 0.12 : 1;
      ch.eyes.scale.y = damp(ch.eyes.scale.y, blink, 22, dt);

      // 깃발 · 머그 · 김
      const flagOn = this.state === 'awaiting' || this.state === 'handoff';
      const cycA = ((this.t + this.waitPhase) % 5.2);
      const gesturing = this.state === 'awaiting' ? cycA < 2.2 : this.state === 'handoff';
      // 깃발은 손을 든 동안만 — 내려 둔 동안 깃대가 몸을 뚫고 보이지 않게
      ch.flag.visible = flagOn && gesturing;
      if (flagOn) {
        ch.flag.rotation.x = -ch.armR.rotation.x * 0.92;   // 깃대는 세워 둔 채 손을 따라 올라간다
        ch.flag.rotation.z = Math.sin(this.t * 2.1) * 0.06;
        ch.flag.children[1].rotation.y = Math.sin(this.t * 3.2) * 0.3;   // 천만 펄럭임
        ch.flag.children[1].material.color.set(this.state === 'handoff' ? '#C2453C' : '#E0A02E');
      }
      // ⁉ 말풍선 — 손을 든 제스처 동안만(여러 명이 대기해도 8개가 동시에 뜨지 않게)
      ch.bubble.visible = flagOn && gesturing && this.alpha > 0.25;
      if (ch.bubble.visible) {
        camRight.setFromMatrixColumn(camera.matrixWorld, 0);
        const wob = Math.sin(this.t * 2.1 + this.waitPhase) * 0.012;
        ch.bubble.position.set(
          this.pos.x + camRight.x * 0.58,
          ch.root.position.y + topLocal(ch) * ch.root.scale.y + 0.03 + wob,
          this.pos.z + camRight.z * 0.58);
        ch.bubble.material = this.state === 'handoff' ? bubbleM.handoff : bubbleM.await;
      }
      /* 결재 대기 배지 — 머리 오른쪽에 떠서 천천히 뜨고 내려앉는다 (이름표와 겹치지 않게 beside) */
      const pendNow = pendingBy.get(this.id) || 0;
      const badgeOn = pendNow > 0 && this.alpha > 0.3 && this.state !== 'offline';
      ch.badge.visible = badgeOn;
      if (badgeOn) {
        if (ch.badge._n !== pendNow) {
          ch.badge.material.map = badgeMaterial(pendNow).map;   // 재질은 캐릭터별 복제본 — 투명도가 서로 안 엮인다
          ch.badge.material.needsUpdate = true;
          ch.badge._n = pendNow;
        }
        camRight.setFromMatrixColumn(camera.matrixWorld, 0);
        const bob = Math.sin((this.t + this.waitPhase) * 2.6) * 0.05;
        ch.badge.position.set(
          this.pos.x + camRight.x * 0.5,
          ch.root.position.y + topLocal(ch) * ch.root.scale.y * 0.94 + 0.12 + bob,
          this.pos.z + camRight.z * 0.5);
        const pulse = 1 + Math.sin((this.t + this.waitPhase) * 3.4) * 0.03;
        ch.badge.scale.set(0.98 * pulse, 0.49 * pulse, 1);
        ch.badge.material.opacity = 0.72 + Math.sin((this.t + this.waitPhase) * 3.4) * 0.16;
      }
      const restSit = atRest && this.spot && (this.spot.kind === 'sofa' || this.spot.kind === 'cafe');
      ch.mug.visible = !!restSit;
      if (restSit) {
        ch.mug.position.set(-0.3, 0.62 + p.y, 0.16);
        ch.mug.rotation.x = -0.2;
      }
      ch.steam.forEach((s, i) => {
        s.visible = !!restSit;
        if (restSit) {
          const ph = ((this.t * 0.5 + i * 0.5) % 1);
          s.position.set(-0.3 + i * 0.07, 0.78 + ph * 0.4, 0.16);
          s.material.opacity = (1 - ph) * 0.5;
          s.material.rotation = ph * 0.6;
          s.quaternion.copy(camera.quaternion);
        }
      });

      ch.blob.scale.setScalar((0.82 + p.y * 0.5) * CH_SCALE);

      // 아이들 상태에서 가끔 다른 자리로
      if (this.state === 'idle' && atRest) {
        this.restTimer = (this.restTimer || 0) + dt;
        if (this.restTimer > rnd(26, 40)) {
          this.restTimer = 0;
          const s = pickSpot(this, true);
          if (s) { this.releaseSpot(); this.spot = s; taken.set(s.key, this.id); this.goalKey = ''; }
        }
      } else this.restTimer = 0;

      const ring = stateRings.get(this.id);
      if (ring) {
        ring.position.set(this.pos.x, 0.022, this.pos.z);
        ring.visible = this.state !== 'offline' || this.pos.x > ROOM.x0 + 0.4;
        ring.scale.setScalar(THREE.MathUtils.clamp(this.alpha, 0, 1));
      }

      // 하이라이트
      if (selectedId === this.id) {
        highlight.position.set(this.pos.x, 0.03, this.pos.z);
        highlight.material.opacity = 0.55 + Math.sin(performance.now() / 300) * 0.2;
      }
    }
  }

  function pickSpot(agent, allowCurrent = false) {
    const free = REST.filter(s => {
      const owner = taken.get(s.key);
      if (owner && owner !== agent.id) return false;
      if (!allowCurrent && owner === agent.id) return false;
      return true;
    });
    if (!free.length) return null;
    // 종류 선호: 소파/안락의자 우선, 그다음 카페, 커피
    const order = ['sofa', 'cafe', 'coffee'];
    free.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) + rnd(-0.7, 0.7));
    return free[0];
  }


  /* ---------- v4.5 협업 핑 (레몬↔뿌요) ----------
     collab-feed.json 에 진행 중(progress) 또는 답변 대기(wait) 항목이 있으면
     레몬 자리와 뿌요 자리 사이에 말풍선과 연결 핑이 흐른다. 누르면 협업실 패널이 열린다. */
  const collab = { active: false, count: 0, title: '' };
  let collabT = 0;
  let collabFx = null, collabDots = [], collabPings = [], collabBubble = null, collabHit = null, collabBubbleCount = -1;
  const cA = new THREE.Vector3(), cB = new THREE.Vector3(), cM = new THREE.Vector3(), cP = new THREE.Vector3();
  const collabBez = (t, out) => {
    const u = 1 - t;
    out.set(u * u * cA.x + 2 * u * t * cM.x + t * t * cB.x,
            u * u * cA.y + 2 * u * t * cM.y + t * t * cB.y,
            u * u * cA.z + 2 * u * t * cM.z + t * t * cB.z);
    return out;
  };
  function collabBubbleTexture(count) {
    const extra = Math.max(0, Number(count || 0) - 1);
    const tex = canvasTex(320, 120, (g, w, h) => {
      const r = 30;
      g.clearRect(0, 0, w, h);
      g.fillStyle = 'rgba(255, 244, 248, 0.97)';
      g.strokeStyle = '#E27A9B'; g.lineWidth = 6;
      g.beginPath();
      g.moveTo(r, 4); g.lineTo(w - r, 4); g.quadraticCurveTo(w - 4, 4, w - 4, r + 4);
      g.lineTo(w - 4, h - r - 22); g.quadraticCurveTo(w - 4, h - 22, w - r, h - 22);
      g.lineTo(w / 2 + 22, h - 22); g.lineTo(w / 2, h - 6); g.lineTo(w / 2 - 22, h - 22);
      g.lineTo(r, h - 22); g.quadraticCurveTo(4, h - 22, 4, h - r - 22);
      g.lineTo(4, r + 4); g.quadraticCurveTo(4, 4, r, 4); g.closePath();
      g.fill(); g.stroke();
      g.fillStyle = '#9B4E6B'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = 'bold 42px sans-serif';
      g.fillText(extra > 0 ? `🤝 협업 중 +${extra}` : '🤝 협업 중', w / 2, 48);
    });
    tex.anisotropy = 2;
    return tex;
  }
  if (DECOR === 'ops') {
    collabFx = new THREE.Group();
    collabFx.visible = false;
    scene.add(collabFx);
    const dotG = new THREE.SphereGeometry(0.042, 8, 6);
    for (let i = 0; i < 20; i++) {
      const d = new THREE.Mesh(dotG, new THREE.MeshBasicMaterial({ color: '#F08CA8', transparent: true, opacity: 0.5 }));
      d.userData.t = i / 20;
      collabFx.add(d); collabDots.push(d);
    }
    const pingG = new THREE.SphereGeometry(0.085, 10, 8);
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Mesh(pingG, new THREE.MeshBasicMaterial({ color: '#FFF2F7', transparent: true, opacity: 0.95 }));
      p.userData.off = i / 4;
      collabFx.add(p); collabPings.push(p);
    }
    collabBubble = new THREE.Sprite(new THREE.SpriteMaterial({ map: collabBubbleTexture(1), transparent: true, depthWrite: false, depthTest: false }));
    collabBubble.scale.set(3.0, 1.125, 1);
    collabBubble.renderOrder = 11;
    collabFx.add(collabBubble);
    collabHit = new THREE.Mesh(new THREE.BoxGeometry(2.9, 1.05, 0.9),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    collabHit.userData.collab = true;
    collabFx.add(collabHit);
    pickables.push(collabHit);
  }
  function setCollab(v) {
    if (!collabFx) return;
    collab.active = !!(v && v.active);
    collab.count = Number(v?.count || 0);
    collab.title = String(v?.title || '');
    if (collab.count !== collabBubbleCount) {
      collabBubbleCount = collab.count;
      const old = collabBubble.material.map;
      collabBubble.material.map = collabBubbleTexture(collab.count);
      collabBubble.material.needsUpdate = true;
      if (old) old.dispose?.();
    }
    collabFx.visible = collab.active;
  }
  function stepCollab(dt) {
    if (!collabFx || !collabFx.visible) return;
    const a = agents.get('lemon'), b = agents.get('ppuyo');
    if (!a || !b) { collabFx.visible = false; return; }
    collabT += dt;
    /* 두 사람 머리 위에서 시작해 가운데 위로 솟는 둥근 아치 */
    cA.set(a.pos.x, 2.15, a.pos.z);
    cB.set(b.pos.x, 2.15, b.pos.z);
    cM.copy(cA).add(cB).multiplyScalar(0.5);
    cM.y += 1.35 + Math.sin(collabT * 1.5) * 0.08;
    for (const d of collabDots) {
      collabBez(d.userData.t, cP);
      d.position.copy(cP);
      d.material.opacity = 0.28 + 0.3 * Math.abs(Math.sin(collabT * 1.8 + d.userData.t * 9));
    }
    for (const p of collabPings) {
      const t = (collabT * 0.42 + p.userData.off) % 1;
      collabBez(t, cP);
      p.position.copy(cP);
      p.scale.setScalar(0.75 + Math.sin(t * Math.PI) * 0.5);
    }
    collabBez(0.5, cP);
    collabBubble.position.set(cP.x, cP.y + 0.32 + Math.sin(collabT * 1.9) * 0.05, cP.z);
    collabHit.position.copy(collabBubble.position);
  }

  /* ---------- 레이블 ---------- */
  const labelPos = new THREE.Vector3();
  const labelWorld = new THREE.Vector3();
  function project(id) {
    const a = agents.get(id);
    if (!a) return null;
    const ch = a.ch;
    labelWorld.set(a.pos.x, GROUP_LEVEL + ch.labelH + ch.pose.y * CH_SCALE, a.pos.z);
    const dist = camera.position.distanceTo(labelWorld);   // 워크스루에서 가까운 사람만 이름표를 띄우는 데 쓴다
    labelPos.copy(labelWorld).project(camera);
    return {
      x: (labelPos.x * 0.5 + 0.5) * wrap.clientWidth,
      y: (-labelPos.y * 0.5 + 0.5) * wrap.clientHeight,
      dist,
      visible: labelPos.z < 1 && labelPos.x > -1.4 && labelPos.x < 1.4 && labelPos.y > -1.2 && labelPos.y < 1.3,
    };
  }

  function select(id) {
    selectedId = id;
    const a = agents.get(id);
    if (a) { highlight.visible = true; highlight.position.set(a.pos.x, 0.03, a.pos.z); }
  }
  function clearSelect() { selectedId = null; highlight.visible = false; }

  /* ---------- 데이터 ---------- */
  let hasSynced = false;
  function setData(list) {
    const first = !hasSynced;
    hasSynced = true;
    for (const rec of list) {
      let a = agents.get(rec.id);
      if (!a) {
        a = new Agent(rec.id);
        agents.set(rec.id, a);
        a.pos.set(a.desk.x, 0, a.desk.z + (a.desk.standDz ?? STAND_DZ));
        a.yaw = Math.PI;
      }
      a.data = rec;
      a.setState(rec.state);
      a.plan();
    }
    syncMinions(list, first);
  }

  /* ---------- 서브에이전트 ---------- */
  function syncMinions(list, first) {
    let free = minions.filter(m => !m.active);
    const want = [];
    for (const rec of list) {
      if (rec.state === 'working') want.push({ id: rec.id, n: 2 + (hash(rec.id) % 2) });
      else if (rec.state === 'awaiting') want.push({ id: rec.id, n: 1 });
    }
    const keep = new Set();
    for (const w of want) {
      const mine = minions.filter(m => m.active && m.owner === w.id && !m.leaving);
      keep.add(w.id);
      for (let i = mine.length; i < w.n && free.length; i++) {
        const m = free.shift();
        m.active = true; m.leaving = false; m.owner = w.id; m.fade = 0; m.g.visible = true;
        const own = agents.get(w.id);
        if (first && own) m.g.position.set(own.pos.x + rnd(-0.6, 0.6), 0.02, own.pos.z + rnd(0.4, 1.0));
        else m.g.position.set(ROOM.x0 + 0.2, 0, DOOR.z + rnd(-0.4, 0.4));
        m.phase = rnd(0, 6.28);
        m.offset.set(rnd(-0.5, 0.5), 0, rnd(-0.5, 0.5));
      }
    }
    for (const m of minions) {
      if (m.active && !m.leaving && (!keep.has(m.owner) || (agents.get(m.owner)?.state === 'offline'))) {
        m.leaving = true;
      }
    }
  }
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return Math.abs(h); }

  function updateMinions(dt) {
    for (const m of minions) {
      if (!m.active) continue;
      const owner = agents.get(m.owner);
      const target = new THREE.Vector3();
      if (m.leaving || !owner || owner.state === 'offline') {
        target.set(ROOM.x0 - 0.4, 0, DOOR.z + (hash(m.owner) % 5) * 0.2 - 0.4);
        m.fade -= dt * 0.9;
      } else {
        const back = new THREE.Vector3(Math.sin(owner.yaw + 2.6), 0, Math.cos(owner.yaw + 2.6));
        target.set(owner.pos.x + back.x * 0.75 + m.offset.x * 0.35, 0,
                   owner.pos.z + back.z * 0.75 + m.offset.z * 0.35);
        m.fade = Math.min(1, m.fade + dt * 1.6);
      }
      const dx = target.x - m.g.position.x, dz = target.z - m.g.position.z;
      const d = Math.hypot(dx, dz);
      const sp = (owner && owner.state === 'working' ? 1.5 : 2.0) * dt;
      if (d > 0.12) {
        m.g.position.x += (dx / d) * Math.min(sp, d);
        m.g.position.z += (dz / d) * Math.min(sp, d);
        m.g.rotation.y = Math.atan2(dx, dz);
        m.phase += dt * 16;
      } else {
        m.phase += dt * 4;
      }
      const bob = Math.abs(Math.sin(m.phase)) * 0.06;
      m.g.position.y = 0.02 + bob;
      m.g.scale.setScalar(clamp(m.fade, 0, 1) * 1.05);
      m.g.visible = m.fade > 0.02;
      m.l1.rotation.x = Math.sin(m.phase) * 0.7;
      m.l2.rotation.x = -Math.sin(m.phase) * 0.7;
      if (m.fade <= 0.02) { m.active = false; m.g.visible = false; }
    }
  }

  /* ---------- 층 애니메이션 ---------- */
  function step(dt) {
    dt = Math.min(dt, 0.1);
    for (const a of agents.values()) a.update(dt);
    updateMinions(dt);
    stepCollab(dt);
    if (deployPod) {
      const period = deployActive ? 9.5 : 26;
      deployT += dt;
      const cyc = deployT % period;
      deployPod.visible = cyc < 2.6;
      if (deployPod.visible) {
        const t = cyc / 2.6;
        deployPod.position.y = 3.0 - t * t * 6.4;      // 2F에서 1F 수령함까지
        deployPod.rotation.y = t * 2.4;
        deployPod.scale.setScalar(1 - t * 0.18);
      }
    }
    if (selectedId) {
      const a = agents.get(selectedId);
      if (a) highlight.position.set(a.pos.x, 0.03, a.pos.z);
    }
    highlight.visible = !!selectedId;
    const now = new Date();
    const hh = (now.getHours() % 12) + now.getMinutes() / 60;
    hourHand.rotation.z = -(hh / 12) * Math.PI * 2;
    minHand.rotation.z = -(now.getMinutes() / 60) * Math.PI * 2;
  }

  function setDeployActive(v) {
    deployActive = !!v;
    if (!deployActive && deployPod) { deployPod.visible = false; deployT = 0; }
  }

  return { cfg: FLOOR, floor: FLOOR, root, agents, pickables, setData, setPending, project, select, clearSelect, step, setDeployActive, setCollab, nav };
}

/* ---------------------------------------------------------------- 캐릭터 명세 */
const SPECS = {
  /* 8명이 멀리서도 한눈에 구분되도록 종별 실루엣을 크게 벌렸습니다. */
  lemon:     { kind: 'rabbit',   desk: 4, headR: 0.33,  headY: 1.03 },                                  // 초록 토끼
  claude:    { kind: 'lion',     desk: 0, headR: 0.32,  headY: 1.02, headTopF: 1.75, bodyR: 0.27 },    // 사자
  gemini:    { kind: 'zebra',    desk: 1, headR: 0.30,  headY: 1.06, headScale: [0.92, 1.0, 1.14], eyePatch: true, bodyTex: 'zebra', headTex: 'zebra', legTex: 'zebraLeg', muzzle: '#3A4046' }, // 얼룩말
  family: { kind: 'cat',      desk: 2, headR: 0.33,  headY: 1.03 },                                  // 고양이
  blog:      { kind: 'giraffe',  desk: 5, headR: 0.25,  headY: 1.58, headTopF: 1.42, bodyR: 0.25, neck: true, eyePatch: true, bodyTex: 'giraffe', headTex: 'giraffe', shoulderY: 0.8 }, // 기린
  reviews:   { kind: 'tiger',    desk: 6, headR: 0.33,  headY: 1.03, bodyR: 0.265, eyePatch: true, bodyTex: 'tiger', headTex: 'tiger' }, // 호랑이
  hemory:    { kind: 'rhino',    desk: 7, headR: 0.30,  headY: 0.98, headTopF: 1.35, bodyR: 0.30, wide: 1.15 }, // 코뿔소
  cloba:     { kind: 'elephant', desk: 3, headR: 0.32,  headY: 1.01, headTopF: 1.15, bodyR: 0.31, wide: 1.12 }, // 코끼리

  /* ---- 2F 기술실 ---- */
  runner:    { kind: 'otter',    desk: 0, headR: 0.31, headY: 1.02, bodyR: 0.25 },                        // 수달
  apps:      { kind: 'panda',    desk: 1, headR: 0.34, headY: 1.04, headTopF: 1.15, bodyR: 0.28, wide: 1.12, eyePatch: true, patchR: 0.30, patchColor: '#2C2B27' }, // 판다
  pipelines: { kind: 'fox',      desk: 2, headR: 0.31, headY: 1.03, headScale: [1, 0.95, 1.06], bodyR: 0.25, headTopF: 1.5 }, // 여우
  qa:        { kind: 'owl',      desk: 3, headR: 0.36, headY: 1.06, headTopF: 1.22, bodyR: 0.29, wide: 1.12, noMuzzle: true, eyeR: 0.235, eyeX: 0.36, eyeY: 0.04, eyeZ: 0.96, shoulderY: 0.72 }, // 부엉이
  icaps:     { kind: 'beaver',   desk: 4, headR: 0.32, headY: 1.02, bodyR: 0.29, wide: 1.16, headTopF: 1.15 }, // 비버
  release:   { kind: 'raccoon',  desk: 5, headR: 0.32, headY: 1.03, headTopF: 1.3, bodyR: 0.26, eyePatch: true, patchR: 0.24, patchColor: '#2B2E31' }, // 너구리
  /* ---- 2F 창작 스튜디오 ---- */
  novel:     { kind: 'turtle',   desk: 6, headR: 0.31, headY: 1.02, headTopF: 1.16, bodyR: 0.27, wide: 1.1, noMuzzle: true, eyeR: 0.155, shoulderY: 0.82, armLen: 0.16 }, // 거북이(소설)
  webtoon:   { kind: 'octopus',  desk: 7, headR: 0.37, headY: 0.97, headTopF: 1.34, bodyR: 0.21, wide: 1.0, noMuzzle: true, eyeR: 0.185, shoulderY: 0.62, armLen: 0.08, armR: 0.045, legLen: 0.05, legR: 0.045 }, // 문어(웹툰)
  /* ---- 2F 창작 스튜디오 · 카피 데스크 ---- */
  gpt:       { kind: 'deer',     desk: 8, headR: 0.315, headY: 1.04, headTopF: 2.32, bodyR: 0.25 },  // 사슴(카피)

  /* ---- v3.8 1F 외부 실행형 2자리 ---- */
  vooy:      { kind: 'squirrel', desk: 8, headR: 0.32, headY: 1.03, headTopF: 2.0, bodyR: 0.25 },   // 다람쥐(생활지원)
  keyring:   { kind: 'parrot',   desk: 9, headR: 0.33, headY: 1.05, headTopF: 1.62, bodyR: 0.26, wide: 1.04, noMuzzle: true, eyeR: 0.15, shoulderY: 0.74, armLen: 0.16 }, // 앵무새(실행대행)
  /* ---- v4.5 1F 협업실 · #20 뿌요 ---- */
  ppuyo:     { kind: 'hamster',  desk: 10, headR: 0.32, headY: 1.02, headTopF: 1.30, bodyR: 0.275, wide: 1.06 }, // 햄스터(협업)
};

/* 층별 설정 — app.js가 두 층을 각각 initOffice로 세운다 */
export const FLOOR_CFG = {
  '1f': { floor: '1f', tag: '1F', decor: 'ops', room: ROOM_OPS, door: DOOR_OPS, desks: DESKS_OPS, deskOf: DESK_OF_OPS, palette: C_OPS },
  '2f': { floor: '2f', tag: '2F', decor: 'tech', room: ROOM_OPS, door: DOOR_OPS, desks: DESKS_TECH, deskOf: DESK_OF_TECH, palette: C_TECH },
};
