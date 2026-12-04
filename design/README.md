# design/ — 디자인 핸드오프 보관함

디자이너에게 받은 키트는 `design/<이름>/` 폴더에 넣어 둡니다. 앱이 실제로 쓰는 파일은 `public/` 또는 `src/` 쪽에 복사해서 씁니다.

## 지금 쓰는 키트: `mood-kit-v2/` (2026-12-02)

들어 있는 것: `HANDOFF.md`, `tokens/palette.json`, `reference/`(렌더러 원본 + 예시 페이지 + 폰트), `grain/`.
정답 이미지(`review/`, `map/`, `album/`, 약 65MB)는 저장소를 가볍게 하려고 넣지 않았습니다. 디자이너의 kit zip에 있습니다.

| 핸드오프 항목 | 앱에서 구현한 곳 |
|---|---|
| 토큰 (테마·감정 색·깊이·블러·그레인·구역·핀·앨범) | `src/lib/mood/palette.json` — kit의 `tokens/palette.json`과 **같은 파일**이어야 함 (단위 테스트가 확인) |
| 렌더러 (`renderOrb`, `drawZones`, `renderAlbumArt`, `drawScrim`, `zoomState`, `depthFor`) | `src/lib/mood/renderer.ts`, `src/lib/mood/rules.ts` — `reference/soundscape-mood.js`를 1:1로 옮김 |
| orb 색 레이어 28장 | `public/mood/orbs/2048/` (원본) + `1024/512/256/` (원본에서 Lanczos로 줄인 크기별 사본) |
| 그레인 | `public/mood/grain/grain-512.png` |
| orb 캐시·React 컴포넌트 | `src/lib/mood/orbs.ts`, `Orb` / `SongArt` / `SvgOrb` in `src/components/ui.tsx` |
| Night "Cream at night" 테마 | `src/app/globals.css` `:root[data-theme="night"]` (단위 테스트가 palette와 같은지 확인) |
| 지도 줌 3단계 (구역 → 묶음 핀 → 장소 핀 + 배지) | `src/lib/map/moodLayer.ts` (공용), Explore `src/components/explore/MoodMap.tsx`, My Places `src/components/map/SoundMapView.tsx` |
| 바탕 지도 색 (OSM 타일 톤 조정) | `src/components/MapToneFilters.tsx` — palette `basemap` 색으로 회색 단계를 매핑 |
| 앨범 B안 (커버·공유 카드·배너) | `src/lib/mood/album.ts`, `renderAlbumFrame()` in renderer, `src/components/archive/AlbumBuilder.tsx` |
| 검수 시트 | 앱의 `/lab/mood` 페이지 (설정 → Research tools → Mood kit review) |

### 곡별 depth (앱에서 추가한 규칙)

키트의 depth 규칙은 장소(곡 수·비율)용입니다. 곡/메모리/Drop 하나하나는 `src/lib/mood/intensity.ts`가 정합니다:
1) 글(메모·감상·Drop 메시지·큐레이터 노트)의 강도 단어(영/한) → 4/3/2/1, 2) 없으면 곡+감정 해시로 고정된 곡 고유 depth.
감정 없음은 항상 depth 1(흰색 계열). 장소·컬렉션·My Musical World는 곡 depth 평균(키트 규칙이 하한).

### 앱에서 추가한 감정: Calm (키트에 없음)

키트 v2는 감정 6개입니다. Calm은 앱이 추가한 7번째 감정입니다 (라벤더 블루, depth 1–4 core `#C3C5E6 / #A6A9DA / #8A8ECD / #6E72B8`).
- 색 레이어: `scripts/mood-derive-calm.py`가 Sad 레이어를 OKLCh로 변환해 `public/mood/orbs/*/calm-{1..4}.png` 생성
- 토큰: `src/lib/mood/palette.calm.json` (키트의 `palette.json`은 그대로 두고 `rules.ts`에서 합침)
- 디자이너 확인용: `design/calm-review-strip.png` (Sad · Calm · Nostalgic 나란히). 검수 시트(`/lab/mood`)는 키트와 픽셀 비교를 위해 6개 감정만 그립니다.

### 정답 이미지와 비교하기

```bash
npm run build && npm start   # 다른 터미널
node scripts/mood-parity.mjs ~/Downloads/soundscape-mood-kit-v2 http://127.0.0.1:3000
```

앱 코드로 검수 시트 2장과 앨범 18장을 그린 뒤 kit 이미지와 픽셀 차이(MAE, PSNR)를 출력합니다. 마지막 결과는 `docs/CHANGELOG.md`에 있습니다.

## 새 디자인을 줄 때 (그대로 반영되는 형식)

mood-kit-v2처럼 주시면 가장 정확합니다.

- `HANDOFF.md`: 무엇을 어디에, 하지 말 것, 완료 기준
- `tokens/*.json`: 색·크기·규칙 숫자
- 레퍼런스 렌더러나 정답 이미지: 같은 데이터로 앱 결과를 픽셀 단위로 비교할 수 있게
- 화면 시안: PNG @2x, 모바일 390px, Day/Night

v1 키트(`mood-kit/`, 이미지에 블러·그레인을 구운 버전)는 v2로 대체되어 삭제했습니다. git 기록에는 남아 있습니다.
