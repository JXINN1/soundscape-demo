# design/ — 디자인 핸드오프 보관함

디자이너에게 받은 키트는 `design/<이름>/` 폴더에 그대로 넣어 둡니다(예: `design/mood-kit/`).
앱이 실제로 쓰는 이미지는 `public/` 아래로 복사해서 씁니다(예: `public/mood/pins`, `public/mood/master`).

## 지금 들어 있는 것

- `mood-kit/` — 감정 무드 레이어 (HANDOFF.md, preview.html, tokens/, screens/). 구현 위치:
  - 감정 키·색·대표 감정 규칙·orb 경로: `src/lib/domain/emotions.ts` (한 곳에만 있음)
  - 색·폰트·반경 토큰: `src/app/globals.css` 맨 위 `:root` / `[data-theme="night"]`
  - 지도 핀: `src/components/explore/SoundField.tsx`, 장소 시트: `src/components/explore/PlaceSummary.tsx`
  - 내 지도 마커: `src/lib/map/markers.ts`, 감정 클러스터: `src/components/archive/MusicalWorld.tsx`

## 새 디자인을 줄 때 (그대로 반영되는 형식)

- **화면 시안**: PNG @2x, 모바일 390px · 데스크톱 1280/1440px 폭, Day/Night 각각, 상태별(기본/선택/빈 화면/긴 이름/많은 핀).
- **이미지 에셋**: 질감·그라디언트가 있는 것은 PNG(@1x/@2x/@3x) 또는 WebP. 정사각형, 가장자리 투명 여백 포함 그대로.
- **아이콘·도형**: SVG (Figma export에서 *Include "id" attribute* 체크). 감정 색으로 바뀌어야 하는 부분은 레이어 이름 `emotion-fill`.
- **토큰**: 색(Day/Night)·폰트·크기·반경·간격을 표나 CSS/JSON으로(`mood-kit/tokens/`처럼).
- **동작**: 시간(ms)·easing·크기 변화를 짧은 메모로. 영상보다 핵심 프레임 몇 장이 정확합니다.
- **HANDOFF.md**: "무엇을 어디에 어떻게"와 "하지 말 것", "완료 기준" 체크리스트 — mood-kit처럼 쓰면 가장 정확하게 반영됩니다.
