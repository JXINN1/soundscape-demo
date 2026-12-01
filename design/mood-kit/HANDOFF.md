# Soundscape — 감정 무드 레이어 핸드오프

> **사용법:** 이 폴더(`soundscape-mood-kit/`)를 프로젝트 루트에 복사한 뒤, Claude Code에
> "`soundscape-mood-kit/HANDOFF.md`를 읽고 그대로 구현해줘"라고 입력하세요.
> 시각 기준은 `preview.html`입니다 (브라우저로 열면 Day/Night 전환이 됩니다).

---

## 목표

사용자가 장소에 음악을 기록할 때 감정을 함께 고릅니다. 장소마다 쌓인 곡들 중 **가장 많이 기록된 감정**이 그 장소의 지도 핀 색이 됩니다.
핀은 디자이너가 피그마에서 만든 그레인 질감의 그라디언트 원(orb) 이미지입니다. 앱 전체 톤은 untitled.stream처럼 평평하고 조용하게 맞춥니다.

## 패키지 구성

```
soundscape-mood-kit/
├─ HANDOFF.md                     ← 이 문서
├─ preview.html                   ← 시각 기준 (지도 핀, 장소 시트, 팔레트, 플레이어)
├─ pins/{emotion}-{1..4}.png      ← 64px 기준 핀 (@2x, @3x 포함) · 28종 × 3 해상도
├─ master/{emotion}-{1..4}.webp   ← 602px 원본 (큰 화면·히어로용)
└─ tokens/
   ├─ emotion-colors.css          ← --emotion-{key} 대표색, --emotion-{key}-{n} 변형별 평균색
   ├─ emotion-colors.json         ← 같은 값 + 피그마 원본 그라디언트 스톱 (참고용)
   └─ theme.css                   ← Day/Night 배경·표면·텍스트·반경 토큰, 폰트 변수
```

## 1. 감정 키

앱에서 쓰는 감정 코드를 아래 7개 키로 매핑하세요. 매핑 테이블은 한 곳(예: `lib/emotions.ts`)에만 둡니다.

| key | 라벨 | 대표색 (`--emotion-{key}`) |
|---|---|---|
| `sad` | Sad | `#5C8EB0` |
| `anger` | Anger | `#891211` |
| `romantic` | Romantic | `#D7587D` |
| `happy` | Happy | `#D9C12A` |
| `nostalgic` | Nostalgic | `#9B499D` |
| `excited` | Excited | `#74D837` |
| `unspecified` | Unspecified | `#B7AB9D` |

- **Calm은 쓰지 않습니다.** 기존 데이터에 `calm`이나 위 목록에 없는 값이 있으면 `unspecified`로 처리하세요.
- 감정을 고르지 않은 기록도 `unspecified`입니다.

## 2. 장소의 대표 감정 계산

```ts
function dominantEmotion(songs: { emotion: EmotionKey; createdAt: number }[]): EmotionKey | null {
  if (songs.length === 0) return null;            // 곡이 없는 장소: 기존 기본 핀 유지
  const count = new Map<EmotionKey, number>();
  const latest = new Map<EmotionKey, number>();
  for (const s of songs) {
    count.set(s.emotion, (count.get(s.emotion) ?? 0) + 1);
    latest.set(s.emotion, Math.max(latest.get(s.emotion) ?? 0, s.createdAt));
  }
  // unspecified는 다른 감정이 하나도 없을 때만 대표가 된다
  const named = [...count.keys()].filter(e => e !== 'unspecified');
  const pool = named.length ? named : ['unspecified' as const];
  // 개수가 같으면 가장 최근에 기록된 감정이 이긴다
  return pool.sort((a, b) => count.get(b)! - count.get(a)! || latest.get(b)! - latest.get(a)!)[0];
}
```

- 서버에서 계산할 수 있으면 장소 API 응답에 `dominantEmotion`과 감정별 개수를 함께 내려주세요. 그렇지 않으면 클라이언트에서 위 함수를 씁니다.
- 새 곡이 기록되면 해당 장소의 대표 감정을 다시 계산합니다.

## 3. 4가지 변형 중 하나 고르기

감정마다 이미지가 4개(`-1`~`-4`)이고 **랜덤 변형**입니다. 단, 렌더링마다 바뀌면 안 되므로 **장소 ID로 고정된 랜덤**을 씁니다.

```ts
function variantFor(placeId: string, emotion: EmotionKey): 1 | 2 | 3 | 4 {
  let h = 2166136261;                               // FNV-1a
  for (const c of `${placeId}:${emotion}`) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 4 + 1) as 1 | 2 | 3 | 4;
}
// pins/ 를 public/mood/pins/ 로 복사했다면:
// src = `/mood/pins/${emotion}-${variantFor(id, emotion)}.png` (+ srcset @2x, @3x)
```

곡 목록 등에서 곡 단위로 orb를 보여줄 때는 `placeId` 대신 곡 ID를 넣으면 됩니다.

## 4. 지도 핀 적용

현재 Explore 지도의 핀(동심원 + 초록 부채꼴 원)에서 **초록으로 채워진 원을 orb 이미지로 교체**하세요. 바깥 halo 원, 장소 이름 라벨, 거리 텍스트는 유지합니다. 

- 이미지 파일은 정사각형이고 orb 본체가 가운데 **86.7%**(64px 파일에서 약 55px)를 차지합니다. 나머지는 가장자리 블러가 번지는 투명 영역이니 **자르지 말고** 정사각형 그대로 가운데 정렬하세요.
- 기본 표시 크기는 64×64px입니다. 다른 크기가 필요하면 `pins/`의 @2x·@3x 중 가까운 것을 쓰고, 128px보다 크게 쓸 때는 `master/*.webp`를 씁니다.
- `<img srcset="…png 1x, …@2x.png 2x, …@3x.png 3x">` 형태로 넣고 `image-rendering`, `filter`, `mix-blend-mode`, `opacity`를 **걸지 마세요.** 그레인과 색이 이미 구워져 있습니다.
- **Day/Night 모두 같은 이미지**를 씁니다. 크림 배경 위 피그마 색 그대로 구워 두었기 때문에 어두운 배경에서도 색이 탁해지지 않습니다.
- 선택된 핀: halo 바깥에 `box-shadow: 0 0 0 2px var(--emotion-{key})` 링을 둘러 표시합니다.
- hover/탭: halo만 `scale(1.06)`, 220ms `cubic-bezier(.2,.8,.2,1)`.
- 장소 시트(핀을 눌렀을 때)에는 대표 감정 칩(점 + 라벨)과 감정 비율 막대(`--emotion-{key}` 색, 개수 순)를 보여줍니다. `preview.html` 오른쪽 카드를 참고하세요.

## 5. 테마 (Day / Night)

이미 있는 `Auto / Day / Night` 스위치에 `tokens/theme.css`를 연결하세요. `<html data-theme="day|night">`로 전환하고, `Auto`는 지금 앱의 동작(시간대 또는 시스템 설정)을 그대로 따릅니다.

| | Day | Night |
|---|---|---|
| 배경 (지도 포함) | `#FFF6EF` | `#212121` |
| 카드·시트 | `#FFFFFF` | `#2A2A2A` |
| 본문 텍스트 | `#111111` | `#F4F1EC` |
| 보조 텍스트 | `#8A847E` | `#9A9690` |
| 플로팅 플레이어 | `#161616` | `#0E0E0E` |

지도에 하드코딩된 색(링, 핀 halo 등)도 `--map-ring`, `--pin-halo` 변수로 바꿔주세요.

## 6. 타이포그래피

- **Geist Mono가 메인**입니다. 페이지 제목, 장소 이름, 핀 라벨, 감정 칩, 시간(`0:07 / 3:33`), 상단 eyebrow(`SOUNDSCAPE · SOUND FIELD / 04`, 대문자 + 자간 0.12em)에 씁니다.
- **Geist**는 곡 제목, 아티스트·메타 정보, 본문 같은 기본 텍스트에 씁니다.
- Next.js라면 `npm i geist` 후 `geist/font/sans`, `geist/font/mono`를 쓰고, 아니면 Google Fonts에서 불러오세요. CSS 변수는 `--font-mono`, `--font-sans`입니다.
- 제목은 굵게(700), 자간 -0.02em으로 촘촘하게 씁니다.

## 7. 전체 분위기 (untitled.stream 레퍼런스)

- **평평한 면:** 배경 위에 카드 한 겹만 둡니다. 그림자를 쓰지 않고, 구분이 필요하면 1px `--line`을 씁니다.
- **큰 반경:** 카드·시트 24px, 썸네일 16px, 작은 버튼·라벨 10px, 플레이어는 완전한 알약형입니다.
- **목록:** 왼쪽 정사각 썸네일, 진한 제목 + 그 아래 회색 메타, 오른쪽에 시간(모노) 또는 `…` 메뉴를 둡니다.
- **플로팅 플레이어:** 화면 아래 가운데에 검은 알약을 띄우고, 썸네일·곡명·메타·시간을 넣습니다. 썸네일에는 지금 재생 중인 곡의 orb를 써도 됩니다.
- **색은 orb에만:** UI 크롬(버튼, 탭, 텍스트)은 무채색으로 두고, 감정 색은 핀·칩·비율 막대·썸네일에만 씁니다.
- **모션:** 짧고 부드럽게(220ms). 튀는 바운스는 쓰지 않습니다.

## 8. 하지 말 것

- orb를 CSS 그라디언트로 다시 그리지 마세요. 피그마의 progressive blur와 노이즈는 CSS로 똑같이 나오지 않습니다. 그라디언트 스톱은 참고용으로만 `emotion-colors.json`에 들어 있습니다.
- 핀 이미지에 테마별 필터나 블렌드 모드를 적용하지 마세요.
- 변형을 `Math.random()`으로 고르지 마세요 (렌더링마다 바뀝니다).
- 감정 키를 여러 파일에 흩어 두지 마세요.

## 9. 완료 기준

- [ ] 곡이 있는 모든 장소 핀이 대표 감정의 orb로 보인다.
- [ ] 새로고침해도 각 장소의 orb 변형이 그대로다.
- [ ] Day/Night 전환 시 배경·카드·텍스트가 바뀌고 orb 색은 그대로다.
- [ ] 동점일 때 최근 감정이 이기고, `unspecified`는 다른 감정이 없을 때만 대표가 된다.
- [ ] `calm` 등 목록에 없는 값이 `unspecified`로 표시된다.
- [ ] 핀 라벨·시간·제목은 Geist Mono, 본문·메타는 Geist다.
- [ ] 레티나 화면에서 orb 가장자리가 잘리거나 흐릿하지 않다 (@2x/@3x가 로드됨).
- [ ] `preview.html`과 나란히 놓고 비교했을 때 톤이 맞는다.

---

### 참고: 피그마 원본 설정

- 파일: 디자인창업 · 프레임 `Main Campus` (node 9:264)
- 모든 orb: 지름 261px, 레이어 블렌드 `LINEAR_BURN`, 배경 `#FFF6EF`
- 레이어 블러: progressive, 위 0 → 아래 10px (Romantic만 20px)
- 노이즈: monotone, 검정 25%, size 0.1, density 1
- 내보내기 방식: 피그마 2x 렌더 → 크림 배경 기준 색으로 고정 → 각 해상도에서 그레인을 다시 입힘 (작은 크기에서도 질감이 뭉개지지 않도록)
