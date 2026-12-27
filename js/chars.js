/* ============ 동물 캐릭터 (2D 아바타) ============
   3D 사무실(js/office3d.js)의 종과 같은 동물로 맞춰 목록·상세 시트에 씁니다.
   레몬=초록 토끼 · 클로드=사자 · 제미나이=얼룩말 · 가족 비서=고양이
   블로그=기린 · 체험단=호랑이 · Hemory=코뿔소 · 클로바=코끼리                */
const FUR = {
  lemon:    { fur: '#A8C97A', fur2: '#8CAF5E', belly: '#F1F6E0', inner: '#E9ADB1', line: '#5E6C46', accent: '#F5E6B4' },
  claude:   { fur: '#D9A441', fur2: '#A87B25', belly: '#F7E7C2', inner: '#E8C97F', line: '#5C3413', accent: '#6E2E10' },
  gemini:   { fur: '#F7F4EB', fur2: '#2C3034', belly: '#FFFFFF', inner: '#3D4348', line: '#2C3034', accent: '#2C3034' },
  family:{ fur: '#F3E8D2', fur2: '#DCC9A8', belly: '#FFF9EC', inner: '#E7AFA7', line: '#7A5C46', accent: '#5A4034' },
  blog:     { fur: '#EBBE6A', fur2: '#A9702F', belly: '#F8E4BF', inner: '#C08A44', line: '#7A4A1C', accent: '#8A5A28' },
  reviews:  { fur: '#EE7418', fur2: '#C05E1C', belly: '#FFF4E4', inner: '#F3C7A0', line: '#1B1B1B', accent: '#1B1B1B' },
  hemory:   { fur: '#8E949B', fur2: '#6B7178', belly: '#DDDFE1', inner: '#A9AFB4', line: '#4B5158', accent: '#F0E8D7' },
  cloba:    { fur: '#9CB0C6', fur2: '#7E93AA', belly: '#DCE4EE', inner: '#E7A7AE', line: '#4E575F', accent: '#FFFFFF' },
  /* 2F 기술실 */
  pipelines:{ fur: '#D9873F', fur2: '#A75F22', belly: '#FBEFDD', inner: '#F0C8A0', line: '#412816', accent: '#412816' },
  qa:       { fur: '#B9A385', fur2: '#7B6A52', belly: '#F6EEDF', inner: '#D8C6A8', line: '#5B4C36', accent: '#D39A2B' },
  icaps:    { fur: '#A5744C', fur2: '#6E462A', belly: '#EFDCC4', inner: '#C79E78', line: '#3A2413', accent: '#FBF6E8' },
  apps:     { fur: '#F2EFE6', fur2: '#DFDBD0', belly: '#FFFFFF', inner: '#2E2C29', line: '#2B2A27', accent: '#2B2A27' },
  runner:   { fur: '#8C7552', fur2: '#5C4A30', belly: '#E9DDC6', inner: '#BC9F77', line: '#2E251A', accent: '#2E251A' },
  release:  { fur: '#9AA0A6', fur2: '#6B7278', belly: '#E9E6DE', inner: '#C6C2B8', line: '#282C31', accent: '#2B2E31' },
  /* 2F 창작 스튜디오 */
  novel:    { fur: '#9DB48E', fur2: '#5E7355', belly: '#F1EBD8', inner: '#C8D6B4', line: '#3D4A34', accent: '#7C9269' },
  webtoon:  { fur: '#A98AB8', fur2: '#7A5F8C', belly: '#EADFF0', inner: '#D6C3E0', line: '#3C2F47', accent: '#C9A7D6' },
  /* 2F 창작 스튜디오 · 카피 데스크 */
  gpt:      { fur: '#C79A6B', fur2: '#8C6440', belly: '#F7EBD6', inner: '#EAC9A3', line: '#5A422E', accent: '#BFA277' },
  /* v3.8 외부 실행형 — 부이(다람쥐) */
  vooy:     { fur: '#C4854F', fur2: '#8B5528', belly: '#F7EAD6', inner: '#E3A98A', line: '#4A2E1B', accent: '#A9673A' },
  /* v3.8 외부 실행형 — 키링(앵무새) */
  keyring:  { fur: '#5FA98C', fur2: '#3D7A63', belly: '#EAF4E7', inner: '#C7DFC6', line: '#2F5B49', accent: '#D9584E' },
  /* v4.5 협업실 — 뿌요(햄스터) */
  ppuyo:    { fur: '#F6B8C8', fur2: '#E08FA6', belly: '#FFF3F3', inner: '#F9D6DE', line: '#8B4A5E', accent: '#F3C56B' },
};

function eyes(x1, x2, y, closed) {
  if (closed) return `<path d="M${x1 - 4} ${y}q4 4.2 8 0M${x2 - 4} ${y}q4 4.2 8 0" stroke="#2A2723" stroke-width="2" fill="none" stroke-linecap="round"/>`;
  return `<ellipse cx="${x1}" cy="${y}" rx="3.2" ry="3.9" fill="#2A2723"/><circle cx="${x1 + 1.1}" cy="${y - 1.4}" r="1.15" fill="#fff"/>
          <ellipse cx="${x2}" cy="${y}" rx="3.2" ry="3.9" fill="#2A2723"/><circle cx="${x2 + 1.1}" cy="${y - 1.4}" r="1.15" fill="#fff"/>`;
}

function animalHead(id, st) {
  id = canonChar(id);
  const f = FUR[id] || FUR.lemon;
  const closed = st === 'idle' || st === 'offline';
  switch (id) {
    case 'lemon': // 초록 토끼
      return `<g>
        <ellipse cx="37" cy="17" rx="7" ry="19" fill="${f.fur}" transform="rotate(-9 37 17)"/>
        <ellipse cx="37" cy="18" rx="3.2" ry="13" fill="${f.inner}" transform="rotate(-9 37 18)"/>
        <ellipse cx="63" cy="17" rx="7" ry="19" fill="${f.fur}" transform="rotate(9 63 17)"/>
        <ellipse cx="63" cy="18" rx="3.2" ry="13" fill="${f.inner}" transform="rotate(9 63 18)"/>
        <circle cx="50" cy="45" r="22" fill="${f.fur}"/>
        <ellipse cx="50" cy="54" rx="11" ry="8" fill="${f.belly}"/>
        ${eyes(42, 58, 43, closed)}
        <path d="M47 50l3-2 3 2-3 2.4z" fill="#C9837E"/>
        <path d="M50 52v3M50 55q-2.6 2.2-4.6.2M50 55q2.6 2.2 4.6.2" stroke="${f.line}" stroke-width="1.3" fill="none" stroke-linecap="round"/>
        <rect x="47.6" y="57.6" width="2.2" height="3.4" rx="1" fill="#fff"/><rect x="50.2" y="57.6" width="2.2" height="3.4" rx="1" fill="#fff"/>
        <ellipse cx="35" cy="52" rx="3.4" ry="2" fill="#E8B6B0" opacity=".6"/><ellipse cx="65" cy="52" rx="3.4" ry="2" fill="#E8B6B0" opacity=".6"/>
      </g>`;
    case 'claude': // 사자
      return `<g>
        ${Array.from({ length: 14 }, (_, k) => {
          const a = (k / 14) * Math.PI * 2;
          const cx = 50 + Math.cos(a) * 32, cy = 46 + Math.sin(a) * 32;
          return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="8.5" fill="${f.accent}"/>`;
        }).join('')}
        <circle cx="50" cy="46" r="24" fill="${f.accent}"/>
        <circle cx="44" cy="27" r="6" fill="${f.fur}"/><circle cx="56" cy="27" r="6" fill="${f.fur}"/>
        <circle cx="50" cy="46" r="19.5" fill="${f.fur}"/>
        <ellipse cx="50" cy="55" rx="12" ry="8.4" fill="${f.belly}"/>
        ${eyes(43, 57, 44, closed)}
        <path d="M46.5 51l3.5-2 3.5 2-3.5 2.6z" fill="#7A4322"/>
        <path d="M50 53.6v2.6M50 56.2q-2.6 2.2-4.6.2M50 56.2q2.6 2.2 4.6.2" stroke="${f.line}" stroke-width="1.3" fill="none" stroke-linecap="round"/>
      </g>`;
    case 'gemini': // 얼룩말
      return `<g>
        <path d="M40 24h20l-2-14h-16z" fill="${f.fur2}"/>
        <path d="M33 30l-6-13 13 4z" fill="${f.fur}" stroke="${f.fur2}" stroke-width="1.6"/>
        <path d="M67 30l6-13-13 4z" fill="${f.fur}" stroke="${f.fur2}" stroke-width="1.6"/>
        <ellipse cx="50" cy="47" rx="21" ry="24" fill="${f.fur}"/>
        <g fill="${f.fur2}">
          <path d="M31 40q7-2 10 3M31 50q8-1 11 4M37 33q6 1 8 5"/>
          <path d="M69 40q-7-2-10 3M69 50q-8-1-11 4M63 33q-6 1-8 5"/>
        </g>
        <ellipse cx="50" cy="62" rx="12" ry="9" fill="${f.fur2}"/>
        ${eyes(42, 58, 44, closed)}
        <ellipse cx="47" cy="60" rx="1.4" ry="1.1" fill="#1B1E22"/><ellipse cx="53" cy="60" rx="1.4" ry="1.1" fill="#1B1E22"/>
        <ellipse cx="35" cy="52" rx="3" ry="1.8" fill="#E8B6B0" opacity=".5"/><ellipse cx="65" cy="52" rx="3" ry="1.8" fill="#E8B6B0" opacity=".5"/>
      </g>`;
    case 'family': // 고양이 (샴 포인트)
      return `<g>
        <path d="M30 28l2-18 16 10z" fill="${f.fur}"/><path d="M34 25l1-9 8 5z" fill="${f.inner}"/>
        <path d="M70 28l-2-18-16 10z" fill="${f.fur}"/><path d="M66 25l-1-9-8 5z" fill="${f.inner}"/>
        <path d="M32 22l1-7 5 3z" fill="${f.accent}"/><path d="M68 22l-1-7-5 3z" fill="${f.accent}"/>
        <circle cx="50" cy="45" r="22" fill="${f.fur}"/>
        <ellipse cx="50" cy="52" rx="12" ry="9" fill="${f.accent}" opacity=".85"/>
        ${eyes(42, 58, 43, closed)}
        <ellipse cx="50" cy="53" rx="9.5" ry="6.5" fill="${f.belly}"/>
        <path d="M47 51l3-1.6 3 1.6-3 2.2z" fill="#C9837E"/>
        <path d="M50 53v2.4M50 55.4q-2.4 2-4.2.2M50 55.4q2.4 2 4.2.2" stroke="${f.line}" stroke-width="1.2" fill="none" stroke-linecap="round"/>
        <g stroke="${f.line}" stroke-width="1" opacity=".6" stroke-linecap="round"><path d="M30 47h-7M30 51l-7 2M70 47h7M70 51l7 2"/></g>
      </g>`;
    case 'blog': // 기린
      return `<g>
        <ellipse cx="50" cy="52" rx="19" ry="23" fill="${f.fur}"/>
        <g fill="${f.fur2}">
          <path d="M38 40l7 5-8 4zM54 36l7 4-8 4zM60 48l7 3-7 4zM34 53l6 3-6 4zM45 58l7 4-6 4z"/>
        </g>
        <path d="M40 30l-1-9h4v9zM60 30l1-9h-4v9z" fill="${f.fur}"/>
        <circle cx="41.5" cy="18" r="3.4" fill="${f.accent}"/><circle cx="58.5" cy="18" r="3.4" fill="${f.accent}"/>
        <ellipse cx="26" cy="34" rx="8" ry="4.4" fill="${f.fur}" transform="rotate(-22 26 34)"/>
        <ellipse cx="74" cy="34" rx="8" ry="4.4" fill="${f.fur}" transform="rotate(22 74 34)"/>
        <ellipse cx="50" cy="62" rx="11" ry="9" fill="${f.belly}"/>
        ${eyes(42, 58, 45, closed)}
        <ellipse cx="47" cy="61" rx="1.5" ry="1.2" fill="${f.fur2}"/><ellipse cx="53" cy="61" rx="1.5" ry="1.2" fill="${f.fur2}"/>
      </g>`;
    case 'reviews': // 호랑이
      return `<g>
        <circle cx="34" cy="29" r="7" fill="${f.fur}"/><circle cx="34" cy="29" r="3.4" fill="${f.inner}"/>
        <circle cx="66" cy="29" r="7" fill="${f.fur}"/><circle cx="66" cy="29" r="3.4" fill="${f.inner}"/>
        <ellipse cx="50" cy="45" rx="23" ry="22" fill="${f.fur}"/>
        <g fill="${f.accent}">
          <path d="M28 38l9 2-1 4-9-3zM72 38l-9 2 1 4 9-3z"/>
          <path d="M46 24l4 7-3 2-4-8zM60 25l-5 7 3 2 5-8z"/>
        </g>
        <path d="M31 54l7-3M31 60l8-1M69 54l-7-3M69 60l-8-1" stroke="${f.accent}" stroke-width="2.4" stroke-linecap="round"/>
        <ellipse cx="50" cy="56" rx="13" ry="9" fill="${f.belly}"/>
        ${eyes(42, 58, 43, closed)}
        <path d="M46.5 51l3.5-2 3.5 2-3.5 2.4z" fill="#B5544C"/>
        <path d="M50 53.4v2.4M50 55.8q-2.6 2-4.6.2M50 55.8q2.6 2 4.6.2" stroke="${f.line}" stroke-width="1.2" fill="none" stroke-linecap="round"/>
        <g fill="${f.belly}"><circle cx="30" cy="52" r="4"/><circle cx="70" cy="52" r="4"/></g>
      </g>`;
    case 'hemory': // 코뿔소
      return `<g>
        <path d="M34 28l-1-10 8 6z" fill="${f.fur2}"/><path d="M66 28l1-10-8 6z" fill="${f.fur2}"/>
        <ellipse cx="50" cy="46" rx="23" ry="21" fill="${f.fur}"/>
        <ellipse cx="50" cy="58" rx="16" ry="11" fill="${f.belly}"/>
        <path d="M50 30c5 0 7 6 6 12-1 5-6 9-9 9-2 0-3-2-2-5 3-2 5-6 5-9 0-4-1-7 0-7z" fill="${f.accent}"/>
        <path d="M44 44c2-2 5 0 5 5 0 4-2 7-4 7s-3-3-3-6 0-5 2-6z" fill="${f.accent}" opacity=".9"/>
        ${eyes(41, 59, 43, closed)}
        <ellipse cx="47" cy="60" rx="1.6" ry="1.3" fill="${f.fur2}"/><ellipse cx="54" cy="60" rx="1.6" ry="1.3" fill="${f.fur2}"/>
        <ellipse cx="30" cy="54" rx="4" ry="2.4" fill="${f.inner}" opacity=".7"/><ellipse cx="70" cy="54" rx="4" ry="2.4" fill="${f.inner}" opacity=".7"/>
      </g>`;
    case 'cloba': // 코끼리
      return `<g>
        <ellipse cx="24" cy="46" rx="15" ry="18" fill="${f.fur2}"/>
        <ellipse cx="24" cy="46" rx="10" ry="13" fill="${f.inner}"/>
        <ellipse cx="76" cy="46" rx="15" ry="18" fill="${f.fur2}"/>
        <ellipse cx="76" cy="46" rx="10" ry="13" fill="${f.inner}"/>
        <ellipse cx="50" cy="43" rx="20" ry="20" fill="${f.fur}"/>
        ${eyes(42, 58, 41, closed)}
        <path d="M50 52c-4 0-6 5-6 11 0 7 3 12 6 12s6-5 6-12c0-6-2-11-6-11z" fill="${f.fur}"/>
        <path d="M44 62c2 2 4 3 6 3M56 62c-2 2-4 3-6 3" stroke="${f.fur2}" stroke-width="1.2" fill="none"/>
        <path d="M41 60l-5 9 4 1 4-8zM59 60l5 9-4 1-4-8z" fill="${f.accent}"/>
        <ellipse cx="34" cy="52" rx="3.4" ry="2.2" fill="#E8B6B0" opacity=".5"/><ellipse cx="66" cy="52" rx="3.4" ry="2.2" fill="#E8B6B0" opacity=".5"/>
      </g>`;
    case 'pipelines': // 여우
      return `<g>
        <path d="M32 30L28 11l17 9z" fill="${f.fur}"/><path d="M34 27l-2-9 8 4z" fill="${f.inner}"/>
        <path d="M68 30L72 11 55 20z" fill="${f.fur}"/><path d="M66 27l2-9-8 4z" fill="${f.inner}"/>
        <circle cx="50" cy="45" r="22" fill="${f.fur}"/>
        <path d="M31 47q4-8 9-4-3 3-2 7zM69 47q-4-8-9-4 3 3 2 7z" fill="${f.belly}" opacity=".85"/>
        <ellipse cx="50" cy="57" rx="10" ry="7.5" fill="${f.belly}"/>
        ${eyes(42, 58, 43, closed)}
        <path d="M50 51.6l3.2-1.8 3.2 1.8-3.2 2.6z" fill="${f.line}"/>
        <path d="M50 54.2v2.8M50 57q-2.6 2.2-4.6.2M50 57q2.6 2.2 4.6.2" stroke="${f.line}" stroke-width="1.3" fill="none" stroke-linecap="round"/>
      </g>`;
    case 'qa': // 부엉이
      return `<g>
        <path d="M31 27l-6-14 14 6z" fill="${f.fur}"/><path d="M69 27l6-14-14 6z" fill="${f.fur}"/>
        <circle cx="50" cy="46" r="23" fill="${f.fur}"/>
        <ellipse cx="40" cy="45" rx="12" ry="13.5" fill="${f.belly}"/>
        <ellipse cx="60" cy="45" rx="12" ry="13.5" fill="${f.belly}"/>
        <circle cx="40" cy="45" r="7.6" fill="#FFFFFF" stroke="${f.fur2}" stroke-width="1.1"/>
        <circle cx="60" cy="45" r="7.6" fill="#FFFFFF" stroke="${f.fur2}" stroke-width="1.1"/>
        <circle cx="40" cy="45" r="4" fill="#2A2723"/><circle cx="60" cy="45" r="4" fill="#2A2723"/>
        <circle cx="41.5" cy="43.5" r="1.3" fill="#fff"/><circle cx="61.5" cy="43.5" r="1.3" fill="#fff"/>
        <path d="M50 51.5l-3.4 4.6h6.8z" fill="${f.accent}"/>
        <path d="M37 63q13 6 26 0" stroke="${f.fur2}" stroke-width="1.5" fill="none" stroke-linecap="round" opacity=".7"/>
      </g>`;
    case 'apps': // 판다
      return `<g>
        <circle cx="32" cy="26" r="7.6" fill="${f.accent}"/><circle cx="68" cy="26" r="7.6" fill="${f.accent}"/>
        <circle cx="50" cy="45" r="22" fill="${f.fur}" stroke="#E2DED3" stroke-width="1"/>
        <ellipse cx="41" cy="43" rx="7.4" ry="9" fill="${f.accent}" transform="rotate(-14 41 43)"/>
        <ellipse cx="59" cy="43" rx="7.4" ry="9" fill="${f.accent}" transform="rotate(14 59 43)"/>
        <circle cx="41.4" cy="43" r="2.7" fill="#fff"/><circle cx="58.6" cy="43" r="2.7" fill="#fff"/>
        <ellipse cx="50" cy="56" rx="8" ry="6" fill="${f.belly}"/>
        <path d="M47.2 53.4h5.6l-2.8 2.8z" fill="${f.accent}"/>
        <path d="M50 56.2v2.4M50 58.4q-2.2 1.8-4 .2M50 58.4q2.2 1.8 4 .2" stroke="${f.line}" stroke-width="1.2" fill="none" stroke-linecap="round"/>
      </g>`;
    case 'icaps': // 비버
      return `<g>
        <circle cx="34" cy="29" r="6.2" fill="${f.fur2}"/><circle cx="66" cy="29" r="6.2" fill="${f.fur2}"/>
        <circle cx="50" cy="45" r="22" fill="${f.fur}"/>
        <ellipse cx="50" cy="56" rx="12" ry="8" fill="${f.belly}"/>
        ${eyes(42, 58, 43, closed)}
        <ellipse cx="50" cy="52.6" rx="3.8" ry="2.8" fill="${f.line}"/>
        <rect x="46.3" y="55.4" width="3.3" height="7.2" rx="1" fill="#FFFFFF" stroke="#E4DCCB" stroke-width=".6"/>
        <rect x="50.4" y="55.4" width="3.3" height="7.2" rx="1" fill="#FFFFFF" stroke="#E4DCCB" stroke-width=".6"/>
        <g stroke="${f.fur2}" stroke-width="1" opacity=".7"><path d="M37 60l-7 2M63 60l7 2M37 63l-7 4M63 63l7 4"/></g>
      </g>`;
    case 'runner': // 수달
      return `<g>
        <circle cx="35" cy="30" r="5" fill="${f.fur2}"/><circle cx="65" cy="30" r="5" fill="${f.fur2}"/>
        <circle cx="50" cy="45" r="22" fill="${f.fur}"/>
        <ellipse cx="50" cy="54" rx="13" ry="9.5" fill="${f.belly}"/>
        ${eyes(42, 58, 43, closed)}
        <path d="M47 51.4l3-1.8 3 1.8-3 2.4z" fill="${f.line}"/>
        <path d="M50 54v2M50 56q-2.4 2-4.2.2M50 56q2.4 2 4.2.2" stroke="${f.line}" stroke-width="1.2" fill="none" stroke-linecap="round"/>
        <g stroke="${f.belly}" stroke-width="1.1" opacity=".95" stroke-linecap="round"><path d="M36 54l-9-2M36 56.5l-9 1.5M64 54l9-2M64 56.5l9 1.5"/></g>
      </g>`;
    case 'release': // 너구리
      return `<g>
        <path d="M32 28l-3-15 15 8z" fill="${f.fur}"/><path d="M34 25l-1.6-8 7 4z" fill="${f.inner}"/>
        <path d="M68 28l3-15-15 8z" fill="${f.fur}"/><path d="M66 25l1.6-8-7 4z" fill="${f.inner}"/>
        <circle cx="50" cy="45" r="22" fill="${f.fur}"/>
        <path d="M28 40q22-9 44 0v10q-22 9-44 0z" fill="${f.accent}" opacity=".9"/>
        <ellipse cx="50" cy="57" rx="10" ry="7" fill="${f.belly}"/>
        <circle cx="42" cy="42" r="4.6" fill="#F5F2EA"/><circle cx="58" cy="42" r="4.6" fill="#F5F2EA"/>
        <circle cx="42" cy="42" r="2.4" fill="#2A2723"/><circle cx="58" cy="42" r="2.4" fill="#2A2723"/>
        <path d="M47 53l3-1.6 3 1.6-3 2.2z" fill="#2B2E31"/>
        <path d="M50 55v2.4M50 57.4q-2.4 2-4.2.2M50 57.4q2.4 2 4.2.2" stroke="${f.line}" stroke-width="1.2" fill="none" stroke-linecap="round"/>
      </g>`;
    case 'novel': // 거북이
      return `<g>
        <ellipse cx="50" cy="52" rx="33" ry="25" fill="${f.fur2}"/>
        <ellipse cx="50" cy="50" rx="26" ry="19" fill="${f.accent}"/>
        <ellipse cx="50" cy="49" rx="18" ry="12.5" fill="${f.inner}"/>
        <circle cx="34" cy="38" r="3.4" fill="${f.fur2}"/><circle cx="66" cy="38" r="3.4" fill="${f.fur2}"/>
        <circle cx="34" cy="62" r="3" fill="${f.fur2}"/><circle cx="66" cy="62" r="3" fill="${f.fur2}"/>
        <circle cx="50" cy="46" r="20" fill="${f.fur}"/>
        <ellipse cx="50" cy="55" rx="9.5" ry="6.6" fill="${f.belly}"/>
        ${eyes(43, 57, 43, closed)}
        <path d="M47 51l3-1.4 3 1.4-3 2z" fill="${f.line}"/>
        <path d="M50 53.4v2M50 55.4q-2.2 1.8-4 .1M50 55.4q2.2 1.8 4 .1" stroke="${f.line}" stroke-width="1.2" fill="none" stroke-linecap="round"/>
      </g>`;
    case 'webtoon': // 문어
      return `<g>
        <path d="M30 58q-6 12-2 20M40 62q-4 10-1 17M50 63q0 11 0 18M60 62q4 10 1 17M70 58q6 12 2 20" stroke="${f.fur2}" stroke-width="6" fill="none" stroke-linecap="round"/>
        <path d="M30 58q-6 12-2 20M40 62q-4 10-1 17M50 63q0 11 0 18M60 62q4 10 1 17M70 58q6 12 2 20" stroke="${f.fur}" stroke-width="4" fill="none" stroke-linecap="round"/>
        <circle cx="50" cy="44" r="23" fill="${f.fur}"/>
        <ellipse cx="50" cy="33" rx="9" ry="6" fill="${f.accent}" opacity=".55"/>
        <ellipse cx="50" cy="57" rx="10" ry="6.6" fill="${f.belly}"/>
        ${eyes(42, 58, 43, closed)}
        <path d="M46.5 51.5q3.5 2.6 7 0" stroke="${f.line}" stroke-width="1.4" fill="none" stroke-linecap="round"/>
        <circle cx="38" cy="50" r="2" fill="${f.inner}"/><circle cx="62" cy="50" r="2" fill="${f.inner}"/>
      </g>`;
    case 'gpt': // 사슴
      return `<g>
        <g stroke="${f.accent}" stroke-width="3.2" stroke-linecap="round" fill="none">
          <path d="M38 31l-3-13 2-8M34 20l-8-4M72 31l3-13-2-8M66 20l8-4"/>
          <path d="M38 26l-8-5M72 26l8-5"/>
        </g>
        <ellipse cx="26" cy="34" rx="9" ry="4.6" fill="${f.fur}" transform="rotate(-24 26 34)"/>
        <ellipse cx="25" cy="33.4" rx="5" ry="2.4" fill="${f.inner}" transform="rotate(-24 25 33)"/>
        <ellipse cx="74" cy="34" rx="9" ry="4.6" fill="${f.fur}" transform="rotate(24 74 34)"/>
        <ellipse cx="75" cy="33.4" rx="5" ry="2.4" fill="${f.inner}" transform="rotate(24 75 33)"/>
        <circle cx="50" cy="45" r="22" fill="${f.fur}"/>
        <ellipse cx="50" cy="56" rx="12" ry="9" fill="${f.belly}"/>
        <ellipse cx="41" cy="44" rx="5.2" ry="4.2" fill="${f.belly}" opacity=".7"/>
        <ellipse cx="59" cy="44" rx="5.2" ry="4.2" fill="${f.belly}" opacity=".7"/>
        ${eyes(42, 58, 43, closed)}
        <ellipse cx="50" cy="53" rx="4.2" ry="3" fill="${f.line}"/>
        <path d="M50 55.8v2.6M50 58.4q-2.6 2.2-4.6.2M50 58.4q2.6 2.2 4.6.2" stroke="${f.line}" stroke-width="1.3" fill="none" stroke-linecap="round"/>
        <ellipse cx="34" cy="52" rx="3.4" ry="2" fill="#E8B6B0" opacity=".5"/><ellipse cx="66" cy="52" rx="3.4" ry="2" fill="#E8B6B0" opacity=".5"/>
      </g>`;
    case 'vooy': // 다람쥐
      return `<g>
        <path d="M70 78c17-4 26-23 19-40-3-10-14-13-19-5-4 6-1 14 6 17" fill="${f.fur2}"/>
        <path d="M73 71c12-5 18-19 13-31-2-6-9-8-12-3-2 4-1 9 4 11" fill="${f.fur}"/>
        <ellipse cx="27" cy="32" rx="6.2" ry="7.4" fill="${f.fur}"/>
        <ellipse cx="63" cy="31" rx="6.2" ry="7.4" fill="${f.fur}"/>
        <ellipse cx="27" cy="32.4" rx="2.9" ry="3.5" fill="${f.inner}"/>
        <ellipse cx="63" cy="31.4" rx="2.9" ry="3.5" fill="${f.inner}"/>
        <circle cx="46" cy="45" r="22" fill="${f.fur}"/>
        <ellipse cx="46" cy="56" rx="12" ry="9" fill="${f.belly}"/>
        <ellipse cx="33" cy="51" rx="5.2" ry="4.2" fill="${f.accent}" opacity=".45"/>
        <ellipse cx="59" cy="51" rx="5.2" ry="4.2" fill="${f.accent}" opacity=".45"/>
        ${eyes(38, 54, 43, closed)}
        <ellipse cx="46" cy="50.6" rx="3.2" ry="2.2" fill="${f.line}"/>
        <rect x="43.2" y="53.4" width="2.6" height="5" rx="1" fill="#FFFCF4" stroke="#D9CFBB" stroke-width=".5"/>
        <rect x="46.6" y="53.4" width="2.6" height="5" rx="1" fill="#FFFCF4" stroke="#D9CFBB" stroke-width=".5"/>
        <path d="M39 57.6q7 3 14 0" stroke="${f.line}" stroke-width="1.1" fill="none" stroke-linecap="round" opacity=".5"/>
      </g>`;
    case 'keyring': // 앵무새
      return `<g>
        <g fill="${f.accent}">
          <path d="M40 27c0-8 4-13 9-14 0 5 2 7 6 8-3 5-9 8-15 6z"/>
          <path d="M58 24c3-6 8-9 12-7-1 4 0 7 3 9-5 3-11 2-15-2z" opacity=".85"/>
        </g>
        <ellipse cx="24" cy="34" rx="6" ry="7.4" fill="${f.fur2}" transform="rotate(-18 24 34)"/>
        <ellipse cx="76" cy="34" rx="6" ry="7.4" fill="${f.fur2}" transform="rotate(18 76 34)"/>
        <circle cx="50" cy="45" r="22" fill="${f.fur}"/>
        <ellipse cx="50" cy="57" rx="12" ry="8.6" fill="${f.belly}"/>
        <ellipse cx="41" cy="43" rx="5.8" ry="4.6" fill="${f.belly}" opacity=".75"/>
        <ellipse cx="59" cy="43" rx="5.8" ry="4.6" fill="${f.belly}" opacity=".75"/>
        ${eyes(42, 58, 43, closed)}
        <path d="M50 47.6c4.2 0 6.4 3.2 5.6 6.8-.6 3-3.2 4.8-5.6 4.8 2-2 3-3.4 2.4-5.4-.5-1.7-1.8-2.6-2.4-2.8z" fill="${f.extra}"/>
        <ellipse cx="33" cy="52" rx="3.2" ry="1.9" fill="#E8B6B0" opacity=".45"/><ellipse cx="67" cy="52" rx="3.2" ry="1.9" fill="#E8B6B0" opacity=".45"/>
        <g>
          <rect x="70" y="52" width="6" height="27" rx="3" fill="${f.dark}" transform="rotate(12 73 65)"/>
          <rect x="77" y="50" width="5" height="23" rx="2.5" fill="${f.accent}" transform="rotate(20 79 61)"/>
        </g>
      </g>`;
    case 'ppuyo': // v4.5 협업실 — 햄스터(동근 귀·볼주머니·앞니)
      return `<g>
        <circle cx="31" cy="26" r="8.4" fill="${f.fur}"/><circle cx="31" cy="27" r="4.2" fill="${f.inner}"/>
        <circle cx="69" cy="26" r="8.4" fill="${f.fur}"/><circle cx="69" cy="27" r="4.2" fill="${f.inner}"/>
        <circle cx="50" cy="45" r="22" fill="${f.fur}"/>
        <ellipse cx="50" cy="54" rx="13" ry="10" fill="${f.belly}"/>
        <ellipse cx="30" cy="53" rx="7.6" ry="6.8" fill="${f.belly}"/>
        <ellipse cx="70" cy="53" rx="7.6" ry="6.8" fill="${f.belly}"/>
        ${eyes(42, 58, 43, closed)}
        <ellipse cx="50" cy="50.4" rx="3.1" ry="2.3" fill="${f.line}"/>
        <path d="M50 52.8v2.4M50 55.2q-2.6 2.2-4.6.2M50 55.2q2.6 2.2 4.6.2" stroke="${f.line}" stroke-width="1.3" fill="none" stroke-linecap="round"/>
        <rect x="47.4" y="56.6" width="2.4" height="4.4" rx="1" fill="#FFFDF8" stroke="#D9CFBB" stroke-width=".5"/>
        <rect x="50.4" y="56.6" width="2.4" height="4.4" rx="1" fill="#FFFDF8" stroke="#D9CFBB" stroke-width=".5"/>
        <ellipse cx="26" cy="46" rx="3.2" ry="1.9" fill="#E8B6B0" opacity=".6"/><ellipse cx="74" cy="46" rx="3.2" ry="1.9" fill="#E8B6B0" opacity=".6"/>
      </g>`;
  }
  return '';
}

/* 상태 파일의 id가 바뀌어도(예: family) 같은 동물로 그린다 */
const CHAR_ALIAS = { assistant: 'family' };
function canonChar(id) { return CHAR_ALIAS[id] || id; }

function animalSVG(id, st) {
  id = canonChar(id);
  const f = FUR[id] || FUR.lemon;
  const closed = st === 'idle' || st === 'offline';
  const raised = st === 'awaiting';
  return `<g class="char">
    <ellipse cx="50" cy="101" rx="27" ry="3.4" fill="rgba(90,70,45,.12)"/>
    <path d="M25 100V80c0-12 11-19 25-19s25 7 25 19v20z" fill="${f.fur}"/>
    <ellipse cx="50" cy="88" rx="15.5" ry="12.5" fill="${f.belly}"/>
    <ellipse cx="27" cy="86" rx="6.5" ry="5" fill="${f.fur2}"/><ellipse cx="73" cy="86" rx="6.5" ry="5" fill="${f.fur2}"/>
    ${raised
      ? `<path d="M27 76c-6 3-9 9-9 15" stroke="${f.fur2}" stroke-width="7" fill="none" stroke-linecap="round"/>
         <ellipse cx="18" cy="88" rx="5.4" ry="4.6" fill="${f.fur}"/>
         <path d="M73 84c4 5 7 10 8 15" stroke="${f.fur2}" stroke-width="7" fill="none" stroke-linecap="round"/>`
      : `<path d="M27 82c-4 4-5 9-4 13M73 82c4 4 5 9 4 13" stroke="${f.fur2}" stroke-width="7" fill="none" stroke-linecap="round"/>`}
    ${animalHead(id, st)}
    ${st === 'offline' ? `<text class="zzz" x="70" y="26" font-size="12" font-weight="700" fill="#8E8A80" font-family="system-ui">z z</text>` : ''}
    ${st === 'handoff' ? `<path d="M79 30c3 1 4 4 3 7-1 3-4 4-7 3" stroke="#C2453C" stroke-width="1.6" fill="none" stroke-linecap="round" opacity=".75"/>` : ''}
  </g>`;
}
