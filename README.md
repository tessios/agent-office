# 에이전트 사무실 · TESSIOS 1F

AI 에이전트 8명이 일하는 사무실을 한 화면에서 보는 정적 웹앱입니다.
서버도, 맥 데몬도 없이 **`office-status.json` 한 파일**로 동작합니다.
레몬이 이 파일을 갱신해 push하면 GitHub Pages가 그대로 서빙하고, 아이폰·데스크톱 어디서나 같은 화면이 열립니다.

- 주소: https://tessios.github.io/agent-office/
- 저장소: `tessios/agent-office` (공개)
- 공개 저장소이므로 **개인정보·실명·연락처·주소·계좌·사내 기밀은 넣지 않습니다.**

## 무엇이 보이나

| 존 | 내용 |
| --- | --- |
| 책상 8개 (2.5D 1층 사무실) | 동물 캐릭터가 앉아 있고, 상태에 따라 타이핑·깃발·커피 김이 움직입니다 |
| 결재 대기함 | 대표 확인이 필요한 안건을 오래 기다린 순·우선순위로 정렬. 원탭 확인(브라우저 저장) + ID 복사 |
| 3단 결재 라인 | 기획(클로드) → 검토(제미나이) → 승인(레몬) 단계별 건수와 안건 |
| 교대·점검 | 맥락 50%↑ + 압축 2회 이상이면 새 세션으로 교대 권고 |
| 운영 규칙 | 반복 실수를 막는 원칙 게시판 (적중 횟수 포함) |

### 직원과 동물

| id | 이름 | 동물 | 방 |
| --- | --- | --- | --- |
| `lemon` | 레몬 | 초록 토끼 | 총괄실 |
| `claude` | 클로드 | 부엉이 | 기획·개발실 |
| `gemini` | 제미나이 | 펭귄 | 미디어·검토실 |
| `myeonghwa` | 명화 | 고양이 | 가족·생활 데스크 |
| `blog` | 블로그 담당 | 강아지 | 콘텐츠 제작실 |
| `reviews` | 체험단 담당 | 다람쥐 | 리뷰 데스크 |
| `hemory` | Hemory 담당 | 수달 | 음성기록실 |
| `cloba` | 클로바 담당 | 너구리 | 지식수집실 |

### 상태 5종

`working`(작업 중, 모니터 타이핑) · `awaiting`(결재 대기, 깃발+말풍선) · `idle`(휴식, 커피김) · `handoff`(교대 필요, 붉은 점선) · `offline`(오프라인, z z)

## 데이터 형식

```jsonc
{
  "meta":       { "updated_at": "2026-11-29T21:05:00+09:00", "stale_after_min": 45 },
  "agents":     [{ "id":"blog", "name":"블로그 담당", "room":"콘텐츠 제작실", "role":"…",
                   "state":"working", "task":"한 줄 설명", "ctx_pct":78, "compactions":2,
                   "model":"Writer", "account_alias":"부계정", "last_active":"2026-11-29T20:49:00+09:00",
                   "log":["최근 기록 1","최근 기록 2"] }],
  "approvals":  [{ "id":"AP-1042", "title":"임시저장 원고 발행 승인", "from":"blog",
                   "priority":1, "requested_at":"2026-11-29T18:40:00+09:00",
                   "kind":"발행", "note":"문구 확인" }],
  "rules":      [{ "id":"R1", "title":"발행 전 한 번 더", "body":"…", "hits":12 }],
  "pipeline":   { "stages":[{"id":"plan","name":"기획","agent":"claude"}, …],
                  "items":[{"id":"P-31","title":"사무실 웹앱 v1","stage":"review",
                            "status":"moving","since":"2026-11-29T20:30:00+09:00"}] }
}
```

- `stage`는 `plan` · `review` · `approve`, `status`는 `moving` · `blocked` · `returned`.
- `updated_at`이 `stale_after_min`보다 오래되면 화면이 회색 배너로 "N시간 전 데이터"를 띄웁니다.
- 확인(✓) 표시는 서버에 저장되지 않습니다(정적 사이트). 브라우저 `localStorage`에만 남고, 실제 처리는 레몬이 합니다. 그래서 카드 옆 **안건 ID 복사** 버튼을 두었습니다.

## 갱신 방법 (레몬)

`work/agent_office/update_status.py`가 저장소 밖에서 상태 파일을 고치고 커밋·푸시까지 합니다.

```bash
# 상태 바꾸기
python3 update_status.py --dir downloads/agent-office \
  --agent gemini --state working --task "썸네일 2안 확정 후 리사이즈" --ctx 61

# 결재 올리기 / 내리기
python3 update_status.py --dir downloads/agent-office \
  --add-approval AP-1044 --title "주말 원고 발행 승인" --from blog --priority 1
python3 update_status.py --dir downloads/agent-office --close-approval AP-1042

# 아침 브리핑에서: 업무 대시보드의 '액션 필요'를 결재함으로 + push
python3 update_status.py --dir downloads/agent-office --from-tasks --push
```

- 쓰기 전에 전화번호·이메일·주민번호·계좌·주소 패턴을 검사하고, 걸리면 **아무것도 쓰지 않고 중단**합니다(`--force`로만 무시).
- `--push`는 `git add office-status.json → commit → push`만 수행합니다. GitHub Pages 반영까지 약 1분.

## 3단 협업 기록

1. **기획** — Claude 프로젝트 `김윤찬프로 사용 프로젝트` 새 세션(`27d93e5b-1fe5-48f9-8af7-04cd1d9d1fce`): 3열 레이아웃, 4×2 복도형 배치, 상태 5종 전이 규칙, 모바일 리스트 전환, 함정 3가지(오래된 데이터·공개 저장소 유출·원탭 확인의 한계), 디자인 토큰을 받아 반영.
2. **그래픽·캐릭터 재지시** — David님이 보낸 스레드 스타일(따뜻한 1층 사무실)과 동물 캐릭터 8명 지시를 구현했습니다.
3. **검토** — 같은 클로드 세션에 라이브 화면(데스크톱 1440)을 첨부해 5가지 지적을 받아 반영했습니다:
   - 상태별 자세 구분 → 결재 대기는 깃발 든 자세, 휴식은 눈 감고 기댄 자세, 교대는 붉은 책상 테두리·점선 링
   - 상태를 카드 첫 줄로 → 상태색 띠 + 11px 굵은 상태명
   - 3F·회색 창문이 차갑다 → 1F, 나무결 바닥, 노란 창빛, 출입문
   - 3단 연결선이 작다 → 점선 연결선 + 건수 배지 확대
   - 작은 회색 글씨 → 10.5px 이상, 대비 상향
   제미나이 검토는 원격 브라우저의 제미나이 웹이 로그아웃 상태이고(11/29 맥 Gemini CLI 퇴역과 같은 이유) Gemini API 키도 없어, 계획의 대체 경로(**클로드 검토 + 자체 점검**)를 따랐습니다. 이 과정은 클로드 세션 `27d93e5b-1fe5-48f9-8af7-04cd1d9d1fce`에 남아 있습니다.
4. **총괄·배포** — 이 저장소, GitHub Pages, 데스크톱 1440 / 모바일 390 스크린샷 검증.

## 자체 점검 결과

- 콘솔 에러 0, 외부 라이브러리 없음(Pretendard 폰트만 CDN), 빌드 없음.
- 모션은 `transform`·`opacity`만 사용, `prefers-reduced-motion`에서 전부 정지.
- 상태는 색 + 문구 + 모양(깃발/말풍선/김)으로 함께 표시.
- 터치 영역 44px 이상, 키보드 포커스 링, `aria-label` 유지.
- 390px에서 가로 스크롤 없음.
