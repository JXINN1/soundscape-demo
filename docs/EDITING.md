# 수정 루프 — 고치고, 미리보고, 남기거나 버리기

운영 사이트(평소 링크)는 그대로 둔 채, 수정할 때마다 **별도 미리보기 링크(Vercel Preview)**에서 먼저 확인합니다.
마음에 들면 `keep`으로 운영에 반영하고, 아니면 `drop`으로 버립니다. 모든 명령은 `soundscape-demo` 폴더 안에서 실행합니다.

| 하고 싶은 것 | 명령 |
|---|---|
| Claude가 준 업데이트(zip)를 미리보기로 올리기 | `bash scripts/ss/try.sh ~/Downloads/업데이트.zip 이름` |
| 내가 직접 고친 파일을 미리보기로 올리기 | `bash scripts/ss/try.sh --here 이름` |
| 미리보기가 마음에 들어서 운영에 반영 | `bash scripts/ss/keep.sh` |
| 미리보기가 마음에 안 들어서 버리기 | `bash scripts/ss/drop.sh` |
| 방금 운영에 반영한 것을 되돌리기 | `bash scripts/ss/undo-last.sh` |
| 지금 어떤 상태인지 보기 | `bash scripts/ss/status.sh` |

- `이름`은 짧은 영어로 씁니다(예: `mood-layer`, `pin-size`). 브랜치 `try/이름`이 만들어집니다.
- `--quick`을 붙이면 1분 정도 걸리는 테스트를 건너뜁니다(타입 검사와 빌드는 항상 실행). 예: `bash scripts/ss/try.sh --here pin-size --quick`
- 검사(타입·테스트·빌드)가 하나라도 실패하면 **아무것도 올라가지 않습니다.**

## 미리보기 링크는 어디서 보나요?

`try.sh`가 끝나면 1~2분 뒤에 Vercel이 그 브랜치만의 링크를 만듭니다.
- vercel.com → 프로젝트 → **Deployments** → 맨 위의 `try/이름` 줄 → **Visit**
- 또는 GitHub 저장소 → 브랜치 `try/이름` → 최신 커밋 옆 ✓ → *Vercel – Preview* → **Details**

이 링크는 운영 링크와 다르며, 같은 브랜치에 다시 `try.sh --here`로 올리면 같은 링크가 자동으로 갱신됩니다.
Vercel 로그인을 요구하면 Settings → Deployment Protection 때문입니다. 본인은 Vercel에 로그인된 브라우저로 보면 되고,
다른 사람에게도 보여 주려면 Protection을 끄거나 *Shareable Link*를 만드세요.

## 데이터베이스가 바뀌는 업데이트

업데이트에 `supabase/migrations/` 새 파일이 있으면 `try.sh`가 알려 주고 `npx supabase db push --remote`를 할지 묻습니다(`y`). (`--remote`가 없으면 내 컴퓨터의 로컬 DB(Docker)로 보내려다 실패합니다.)
미리보기와 운영은 **같은 Supabase DB**를 씁니다. Soundscape의 마이그레이션은 항상 "추가만" 하도록 만들어서,
적용해도 현재 운영 사이트가 계속 정상 동작하고, `drop`/`undo-last`를 해도 DB는 그대로 두어도 안전합니다.

## 급할 때 바로 되돌리기 (명령 없이)

vercel.com → Deployments → 이전 운영 배포의 `⋯` → **Promote to Production** (몇 초 안에 이전 버전으로 돌아감).
이후 터미널에서 `bash scripts/ss/undo-last.sh`로 코드도 맞춰 두면 됩니다.

## Claude에게 수정 요청할 때

1. 요청에 "무엇을, 어느 화면에서, 어떻게"를 적고, 가능하면 스크린샷/디자인 파일을 함께 주세요(디자인 파일 규칙은 `design/README.md`).
2. Claude는 매번 **전체 프로젝트 zip**(`soundscape-update-이름.zip`)과 무엇이 바뀌었는지, 어떤 검사를 통과했는지를 줍니다.
3. 받은 zip으로 `try.sh` → 미리보기 확인 → `keep` 또는 `drop`.
4. GitHub를 Claude에 연결해 두면(claude.ai 설정 → GitHub 연결 + Claude GitHub App에 저장소 접근 허용) Claude가
   `try/이름` 브랜치를 **직접 올릴 수 있어서**, zip 없이 미리보기 링크만 확인하고 `keep`/`drop`하면 됩니다.
   운영(main)에는 Claude가 직접 올리지 않습니다 — 반영은 항상 본인이 `keep`으로 합니다.
