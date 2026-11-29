/* ============ animal characters ============ */
const FUR = {
  lemon:{fur:'#C6D9A2', fur2:'#B0C78A', belly:'#F0F4E2', inner:'#E8BFC2', line:'#6E7B52'},
  claude:{fur:'#C29A72', fur2:'#AD8560', belly:'#EADCC4', inner:'#D9B98E', line:'#6B5138'},
  gemini:{fur:'#4E5862', fur2:'#3F4851', belly:'#F3F2EC', inner:'#E0A24C', line:'#2C343B'},
  myeonghwa:{fur:'#E6D0AF', fur2:'#D3B892', belly:'#F7EFDF', inner:'#E8BFC0', line:'#7A6448'},
  blog:{fur:'#DCC4A4', fur2:'#C3A681', belly:'#F5EBD9', inner:'#C99A7A', line:'#6E573C'},
  reviews:{fur:'#CFA379', fur2:'#B98C61', belly:'#F3E4CE', inner:'#D9A88A', line:'#6B4B2E'},
  hemory:{fur:'#A9917A', fur2:'#927B65', belly:'#EFE3D2', inner:'#C79B8C', line:'#574433'},
  cloba:{fur:'#9FA6AC', fur2:'#8A9197', belly:'#E9E8E2', inner:'#B7BEC2', line:'#454C52'}
};

function eyes(x1,x2,y,closed){
  if(closed) return `<path d="M${x1-4} ${y}q4 4.2 8 0M${x2-4} ${y}q4 4.2 8 0" stroke="#2A2723" stroke-width="2" fill="none" stroke-linecap="round"/>`;
  return `<ellipse cx="${x1}" cy="${y}" rx="3.2" ry="3.9" fill="#2A2723"/><circle cx="${x1+1.1}" cy="${y-1.4}" r="1.15" fill="#fff"/>
          <ellipse cx="${x2}" cy="${y}" rx="3.2" ry="3.9" fill="#2A2723"/><circle cx="${x2+1.1}" cy="${y-1.4}" r="1.15" fill="#fff"/>`;
}
function bodyBase(f, paws){
  return `<path d="M25 100V80c0-12 11-19 25-19s25 7 25 19v20z" fill="${f.fur}"/>
    <ellipse cx="50" cy="88" rx="15.5" ry="12.5" fill="${f.belly}"/>
    ${paws?`<ellipse cx="27" cy="86" rx="6.5" ry="5" fill="${f.fur2}"/><ellipse cx="73" cy="86" rx="6.5" ry="5" fill="${f.fur2}"/>`:''}`;
}
function animalHead(id, st){
  const f = FUR[id]||FUR.lemon;
  const closed = st==='idle' || st==='offline';
  switch(id){
    case 'lemon': // rabbit
      return `<g>
        <ellipse cx="37" cy="17" rx="7" ry="19" fill="${f.fur}" transform="rotate(-9 37 17)"/>
        <ellipse cx="37" cy="18" rx="3.2" ry="13" fill="${f.inner}" transform="rotate(-9 37 18)"/>
        <ellipse cx="63" cy="17" rx="7" ry="19" fill="${f.fur}" transform="rotate(9 63 17)"/>
        <ellipse cx="63" cy="18" rx="3.2" ry="13" fill="${f.inner}" transform="rotate(9 63 18)"/>
        <circle cx="50" cy="45" r="22" fill="${f.fur}"/>
        <ellipse cx="50" cy="54" rx="11" ry="8" fill="${f.belly}"/>
        ${eyes(42,58,43,closed)}
        <path d="M47 50l3-2 3 2-3 2.4z" fill="#C9837E"/>
        <path d="M50 52v3M50 55q-2.6 2.2-4.6.2M50 55q2.6 2.2 4.6.2" stroke="${f.line}" stroke-width="1.3" fill="none" stroke-linecap="round"/>
        <rect x="47.4" y="57.6" width="2.4" height="3.4" rx="1" fill="#fff"/><rect x="50.2" y="57.6" width="2.4" height="3.4" rx="1" fill="#fff"/>
        <ellipse cx="35" cy="52" rx="3.4" ry="2" fill="#E8B6B0" opacity=".6"/><ellipse cx="65" cy="52" rx="3.4" ry="2" fill="#E8B6B0" opacity=".6"/>
      </g>`;
    case 'claude': // owl
      return `<g>
        <path d="M31 30l-6-18 17 8z" fill="${f.fur2}"/><path d="M69 30l6-18-17 8z" fill="${f.fur2}"/>
        <circle cx="50" cy="45" r="23" fill="${f.fur}"/>
        <circle cx="41" cy="46" r="13" fill="${f.belly}"/><circle cx="59" cy="46" r="13" fill="${f.belly}"/>
        ${eyes(41,59,45,closed)}
        <path d="M46 53l4-4 4 4-4 5z" fill="${f.inner}"/>
        <g opacity=".55" stroke="${f.fur2}" stroke-width="1.5" fill="none" stroke-linecap="round"><path d="M40 62q10 4 20 0"/><path d="M42 67q8 3 16 0"/></g>
        <circle cx="41" cy="45" r="5.6" fill="none" stroke="#5B4A35" stroke-width="1.3" opacity=".8"/>
        <circle cx="59" cy="45" r="5.6" fill="none" stroke="#5B4A35" stroke-width="1.3" opacity=".8"/>
        <path d="M46.5 45h7" stroke="#5B4A35" stroke-width="1.3"/>
      </g>`;
    case 'gemini': // penguin
      return `<g>
        <circle cx="50" cy="45" r="22" fill="${f.fur}"/>
        <ellipse cx="50" cy="48" rx="15.5" ry="17" fill="${f.belly}"/>
        ${eyes(43,57,44,closed)}
        <path d="M45 52h10l-5 6z" fill="${f.inner}"/>
        <ellipse cx="33" cy="52" rx="3.2" ry="2" fill="#DFA6A0" opacity=".55"/><ellipse cx="67" cy="52" rx="3.2" ry="2" fill="#DFA6A0" opacity=".55"/>
        <path d="M22 74c-4 6-4 14 0 20" stroke="${f.fur2}" stroke-width="7" fill="none" stroke-linecap="round"/>
        <path d="M78 74c4 6 4 14 0 20" stroke="${f.fur2}" stroke-width="7" fill="none" stroke-linecap="round"/>
      </g>`;
    case 'myeonghwa': // cat
      return `<g>
        <path d="M30 28l2-18 16 10z" fill="${f.fur}"/><path d="M34 25l1-9 8 5z" fill="${f.inner}"/>
        <path d="M70 28l-2-18-16 10z" fill="${f.fur}"/><path d="M66 25l-1-9-8 5z" fill="${f.inner}"/>
        <circle cx="50" cy="45" r="22" fill="${f.fur}"/>
        <path d="M46 24l4 6 4-6M41 26l3 5M59 26l-3 5" stroke="${f.fur2}" stroke-width="2" stroke-linecap="round" opacity=".8"/>
        ${eyes(42,58,43,closed)}
        <ellipse cx="50" cy="53" rx="9.5" ry="6.5" fill="${f.belly}"/>
        <path d="M47 51l3-1.6 3 1.6-3 2.2z" fill="#C9837E"/>
        <path d="M50 53v2.4M50 55.4q-2.4 2-4.2.2M50 55.4q2.4 2 4.2.2" stroke="${f.line}" stroke-width="1.2" fill="none" stroke-linecap="round"/>
        <g stroke="${f.line}" stroke-width="1" opacity=".55" stroke-linecap="round"><path d="M30 47h-6M30 51l-6 2M70 47h6M70 51l6 2"/></g>
      </g>`;
    case 'blog': // dog
      return `<g>
        <ellipse cx="29" cy="42" rx="7.5" ry="17" fill="${f.fur2}" transform="rotate(12 29 42)"/>
        <ellipse cx="71" cy="42" rx="7.5" ry="17" fill="${f.fur2}" transform="rotate(-12 71 42)"/>
        <circle cx="50" cy="45" r="22" fill="${f.fur}"/>
        <ellipse cx="50" cy="55" rx="12" ry="9" fill="${f.belly}"/>
        ${eyes(42,58,43,closed)}
        <path d="M46 51q4-3 8 0-4 4-8 0z" fill="#5C4632"/>
        <path d="M50 54v3" stroke="${f.line}" stroke-width="1.2"/>
        <path d="M50 57q-3 3-6 1M50 57q3 3 6 1" stroke="${f.line}" stroke-width="1.2" fill="none" stroke-linecap="round"/>
        <path d="M51 59q3 1 3 5 0 4-4 5-3-1-2-5 0-3 3-5z" fill="#E39B97"/>
      </g>`;
    case 'reviews': // squirrel
      return `<g>
        <path d="M76 76c12-4 16-16 12-26-3-8-11-10-15-4 6 2 8 7 6 12-2 6-8 9-13 9z" fill="${f.fur2}"/>
        <path d="M79 70c8-4 10-13 7-20" stroke="${f.belly}" stroke-width="3" fill="none" opacity=".5" stroke-linecap="round"/>
        <path d="M33 30l-3-14 14 7z" fill="${f.fur}"/><path d="M67 30l3-14-14 7z" fill="${f.fur}"/>
        <circle cx="50" cy="45" r="21" fill="${f.fur}"/>
        ${eyes(43,57,43,closed)}
        <ellipse cx="50" cy="53" rx="9" ry="6" fill="${f.belly}"/>
        <path d="M47 51l3-1.4 3 1.4-3 2z" fill="#7A4E36"/>
        <rect x="47.6" y="55" width="2.2" height="3.4" rx="1" fill="#fff"/><rect x="50.4" y="55" width="2.2" height="3.4" rx="1" fill="#fff"/>
      </g>`;
    case 'hemory': // otter
      return `<g>
        <circle cx="31" cy="29" r="7" fill="${f.fur2}"/><circle cx="31" cy="29" r="3.4" fill="${f.inner}"/>
        <circle cx="69" cy="29" r="7" fill="${f.fur2}"/><circle cx="69" cy="29" r="3.4" fill="${f.inner}"/>
        <circle cx="50" cy="45" r="22" fill="${f.fur}"/>
        <ellipse cx="50" cy="54" rx="13" ry="9" fill="${f.belly}"/>
        ${eyes(41,59,43,closed)}
        <path d="M46 50q4-2.6 8 0-4 3.4-8 0z" fill="#5C4632"/>
        <path d="M50 53v2.6" stroke="${f.line}" stroke-width="1.2"/>
        <g stroke="${f.line}" stroke-width="1" opacity=".6" stroke-linecap="round"><path d="M32 50l-7-1M32 54l-7 2M68 50l7-1M68 54l7 2"/></g>
      </g>`;
    case 'cloba': // raccoon
      return `<g>
        <path d="M32 28l-4-15 15 6z" fill="${f.fur2}"/><path d="M68 28l4-15-15 6z" fill="${f.fur2}"/>
        <circle cx="50" cy="45" r="22" fill="${f.fur}"/>
        <path d="M30 42q8-6 15 0 4 3 10 0 8-6 15 0 3 6-1 8-7 8-14 2-4-3-10 0-7 6-14-2-4-2-1-8z" fill="#5E6468"/>
        ${eyes(42,58,43,closed)}
        <path d="M24 34q10-5 20 1" stroke="${f.belly}" stroke-width="2.4" fill="none" opacity=".5" stroke-linecap="round"/>
        <path d="M76 34q-10-5-20 1" stroke="${f.belly}" stroke-width="2.4" fill="none" opacity=".5" stroke-linecap="round"/>
        <ellipse cx="50" cy="54" rx="9.5" ry="6.5" fill="${f.belly}"/>
        <path d="M47 52l3-1.6 3 1.6-3 2.2z" fill="#2E3236"/>
        <path d="M50 54v2.4M50 56.4q-2.4 2-4.2.2M50 56.4q2.4 2 4.2.2" stroke="${f.line}" stroke-width="1.2" fill="none" stroke-linecap="round"/>
      </g>`;
  }
  return '';
}
function animalSVG(id, st){
  const f = FUR[id]||FUR.lemon;
  const closed = st==='idle'||st==='offline';
  const raised = st==='awaiting';
  return `<g class="char">
    <ellipse cx="50" cy="101" rx="27" ry="3.4" fill="rgba(90,70,45,.12)"/>
    ${bodyBase(f, true)}
    ${raised
      ? `<path d="M27 76c-6 3-9 9-9 15" stroke="${f.fur2}" stroke-width="7" fill="none" stroke-linecap="round"/>
         <ellipse cx="18" cy="88" rx="5.4" ry="4.6" fill="${f.fur}"/>
         <path d="M73 84c4 5 7 10 8 15" stroke="${f.fur2}" stroke-width="7" fill="none" stroke-linecap="round"/>`
      : `<path d="M27 82c-4 4-5 9-4 13M73 82c4 4 5 9 4 13" stroke="${f.fur2}" stroke-width="7" fill="none" stroke-linecap="round"/>`}
    ${animalHead(id, st)}
    ${st==='offline'?`<text class="zzz" x="70" y="26" font-size="12" font-weight="700" fill="#8E8A80" font-family="system-ui">z z</text>`:''}
    ${st==='handoff'?`<path d="M79 30c3 1 4 4 3 7-1 3-4 4-7 3" stroke="#C2453C" stroke-width="1.6" fill="none" stroke-linecap="round" opacity=".75"/>`:''}
    ${closed?'':`<g class="eyes-blink"><circle cx="50" cy="43" r="0" fill="none"/></g>`}
  </g>`;
}
function deskProp(id){
  switch(id){
    case 'lemon': return `<g class="prop"><rect x="144" y="92" width="20" height="24" rx="2" fill="#FCFAF3" stroke="#CFC5B2"/><rect x="149" y="89" width="10" height="5" rx="1.6" fill="#B9B0A0"/><path d="M148 99h12M148 103h9M148 107h11" stroke="#CFC5B2" stroke-width="1.3" stroke-linecap="round"/></g>`;
    case 'claude': return `<g class="prop"><rect x="142" y="104" width="24" height="10" rx="2" fill="#FCFAF3" stroke="#CFC5B2"/><rect x="145" y="99" width="21" height="7" rx="2" fill="#EFE8D8" stroke="#CFC5B2"/><path d="M148 102h14" stroke="#C9BFAC" stroke-width="1.2"/></g>`;
    case 'gemini': return `<g class="prop"><circle cx="152" cy="103" r="8" fill="#F7FBFD" stroke="#8E97A0" stroke-width="1.8"/><path d="M158 109l7 6" stroke="#8E97A0" stroke-width="2.4" stroke-linecap="round"/><path d="M149 101l2.6 3.4 3.4-4.4" stroke="#B9C2CA" stroke-width="1.4" fill="none"/></g>`;
    case 'myeonghwa': return `<g class="prop"><rect x="143" y="94" width="22" height="20" rx="2" fill="#FCFAF3" stroke="#CFC5B2"/><rect x="143" y="94" width="22" height="6" rx="2" fill="#E6D0AF"/><path d="M147 104h2M152 104h2M157 104h2M147 109h2M152 109h2" stroke="#C9BFAC" stroke-width="1.4" stroke-linecap="round"/></g>`;
    case 'blog': return `<g class="prop"><rect x="142" y="104" width="26" height="4" rx="1.5" fill="#FCFAF3" stroke="#CFC5B2"/><rect x="144" y="99" width="22" height="4" rx="1.5" fill="#F4EEE0" stroke="#CFC5B2"/><rect x="147" y="94" width="17" height="4" rx="1.5" fill="#EAE2D1" stroke="#CFC5B2"/><rect x="166" y="90" width="3.4" height="18" rx="1.7" fill="#8FA98F" transform="rotate(16 168 99)"/></g>`;
    case 'reviews': return `<g class="prop"><path d="M142 100l9-4.4 10 4.4v12l-10 4.6-9-4.6z" fill="#E4D3B4" stroke="#C9B892"/><path d="M151 95.6v21M142 100l9 4.6 10-4.6" stroke="#C9B892" fill="none"/><rect x="147" y="105" width="4" height="9" fill="#F2E8D2"/></g>`;
    case 'hemory': return `<g class="prop"><rect x="150" y="92" width="8" height="13" rx="4" fill="#9C93B8"/><path d="M147 100c0 4 3 7 7 7s7-3 7-7" fill="none" stroke="#7A7468" stroke-width="1.7" stroke-linecap="round"/><path d="M154 107v6M150 113h8" stroke="#7A7468" stroke-width="1.7" stroke-linecap="round"/></g>`;
    case 'cloba': return `<g class="prop"><rect x="142" y="106" width="26" height="4" rx="1.5" fill="#B9B3A5"/><rect x="144" y="101" width="22" height="4" rx="1.5" fill="#D6CFC0"/><rect x="146" y="96" width="18" height="4" rx="1.5" fill="#E7E0D0"/></g>`;
  }
  return '';
}
function deskSVG(agent){
  const s = agent.state;
  const working = s==='working', awaiting = s==='awaiting', idle = s==='idle';
  const handoff = s==='handoff', offline = s==='offline';
  return `<svg class="scene" viewBox="0 0 200 150" role="img" aria-label="${esc(agent.name)} 책상">
    <ellipse cx="100" cy="143" rx="88" ry="6.5" fill="#E7DCC8" opacity=".45"/>
    ${handoff?`<ellipse class="ring" cx="100" cy="86" rx="52" ry="46" fill="none" stroke="#C2453C" stroke-width="1.5" stroke-dasharray="4 6" opacity=".7"/>`:''}
    <g transform="translate(40,14) scale(1.16)">${animalSVG(agent.id, s)}</g>
    <!-- monitor -->
    <g>
      <rect x="16" y="84" width="42" height="29" rx="3.5" fill="#3A3733"/>
      <rect x="19" y="87" width="36" height="23" rx="2" fill="${working?'#F6F2E6':'#EFEADE'}"/>
      ${working?`<g class="key"><rect x="23" y="90" width="15" height="2" rx="1" fill="#8FA6C4"/><rect x="23" y="94" width="24" height="2" rx="1" fill="#C9C2B2"/><rect x="23" y="98" width="18" height="2" rx="1" fill="#C9C2B2"/><rect x="23" y="102" width="11" height="2" rx="1" fill="#8FA6C4"/></g>`:`<path d="M26 99h22" stroke="#CFC7B6" stroke-width="2" stroke-linecap="round"/>`}
      <rect x="32" y="113" width="10" height="4" fill="#3A3733"/><rect x="27" y="116" width="20" height="2" rx="1" fill="#46423C"/>
    </g>
    <!-- desk -->
    <rect x="4" y="116" width="192" height="9" rx="4" fill="#E2C9A6" stroke="#CBB08A"/>
    <rect x="8" y="125" width="184" height="21" rx="3.5" fill="#EBDCC5" stroke="#D6C4A7"/>
    <path d="M12 131h176" stroke="#DFCFB4" stroke-width="1"/>
    <rect x="88" y="131" width="24" height="9" rx="2" fill="#E5D5BC" stroke="#D2C0A3"/>
    <circle cx="100" cy="135.5" r="1.6" fill="#B7A488"/>
    <!-- keyboard + mouse -->
    <rect x="86" y="106" width="46" height="9" rx="2.5" fill="#FBF7EC" stroke="#D5C9B4"/>
    <g stroke="#D3C8B4" stroke-width="1"><path d="M90 109h38M90 112h38"/></g>
    <rect class="key" x="138" y="107" width="7" height="9" rx="3" fill="#FBF7EC" stroke="#D5C9B4"/>
    ${deskProp(agent.id)}
    <!-- state props -->
    ${awaiting?`<g class="flag"><path d="M176 108V80" stroke="#9A917F" stroke-width="2"/><path d="M176 80l14 3.6-14 4.2z" fill="#C07A17"/><g class="alert"><circle cx="170" cy="60" r="11" fill="#FBF8F1" stroke="#E7D9C0"/><path d="M170 54v7" stroke="#C07A17" stroke-width="2.2" stroke-linecap="round"/><circle cx="170" cy="65" r="1.4" fill="#C07A17"/></g></g>`:''}
    ${idle?`<g><path d="M152 105h12v6a4.5 4.5 0 0 1-4.5 4.5h-3A4.5 4.5 0 0 1 152 111z" fill="#FDFBF5" stroke="#C9C2B2"/><path d="M164 107h3a2.6 2.6 0 0 1 0 5.2h-3" fill="none" stroke="#C9C2B2" stroke-width="1.4"/><path class="steam" d="M155 102c0-3 3-3 3-6M160 102c0-3 3-3 3-6" stroke="#C9C2B2" stroke-width="1.4" fill="none" stroke-linecap="round"/></g>`:''}
    ${working?`<g><path class="key" d="M174 100c0-2 2-2 2-4M179 100c0-2 2-2 2-4" stroke="#CFC7B6" stroke-width="1.3" fill="none" stroke-linecap="round"/></g>`:''}
    ${offline?`<rect x="4" y="82" width="192" height="64" rx="6" fill="rgba(247,244,238,.38)"/>`:''}
  </svg>`;
}
