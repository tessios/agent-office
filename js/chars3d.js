/* ============================================================================
   동물 캐릭터 3D 메쉬 — v3.9(js/office3d.js)의 makeCharacter를 뽑아낸 모듈
   ----------------------------------------------------------------------------
   ?scene=25 하이브리드(2.5D 배경 + 3D 동물)에서 씁니다. 원본과 다른 점은 셋뿐:
     · scene.add(캐릭터)를 하지 않는다 — 부르는 쪽이 배치한다
     · 상태 말풍선 Sprite를 만들지 않는다 (상태는 DOM 라벨이 보여 준다)
     · 김(steam) 평면을 만들지 않는다 (카메라가 고정이라 필요 없다)
   색·비율·종별 실루엣은 라이브 v3.9와 같으므로 캐릭터 인상이 바뀌지 않는다.
============================================================================ */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';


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

const CH_SCALE = 1;
const pickables = [];
const matteM = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
const blobTex = canvasTex(128, 128, (g, w, h) => {
  const rg = g.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
  rg.addColorStop(0, 'rgba(46,34,20,0.42)');
  rg.addColorStop(0.55, 'rgba(46,34,20,0.18)');
  rg.addColorStop(1, 'rgba(46,34,20,0)');
  g.fillStyle = rg; g.fillRect(0, 0, w, h);
});
const blobGeo = new THREE.PlaneGeometry(1, 1);
const blobM = new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false });

function ids_color(id) {
  return ({ lemon: '#E9B44C', claude: '#B5835A', gemini: '#6C8FB8', family: '#E3A79A', blog: '#D8B87E', reviews: '#C98252', hemory: '#9A8FA8', cloba: '#8C9498',
    runner: '#C9922E', apps: '#7E9BB8', pipelines: '#D9873F', qa: '#7C8FA4', icaps: '#A5744C', release: '#5F8C7A',
    novel: '#7FA36F', webtoon: '#9A76AB', gpt: '#B98A5C', vooy: '#6FAF93', keyring: '#D99A4E' })[id] || '#C2453C';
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

    /* 김 — 2.5D에서는 생략(카메라 고정) */
    const steam = [];

    /* 상태 말풍선 자리 (2.5D에서는 DOM 라벨이 상태를 보여 준다) */
    const bubble = new THREE.Object3D();
    bubble.visible = false;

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
    return {
      id, root, rig, bodyMesh, eyes, armL, armR, legL, legR, flag, mug, steam, blob, hit, bubble,
      headTop, labelH: Math.max(2.2, headTop * CH_SCALE + 0.74),
      fur: f, kind, spec,
      pose: { legL: 0, legR: 0, armL: 0, armR: 0, y: 0, tilt: 0, roll: 0, sit: 0, eye: 1 },
    };
  }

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
};

export function makeAnimal(id) { return makeCharacter(id); }
export { FUR, SPECS, canonAgent };
