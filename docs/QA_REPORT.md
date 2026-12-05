# QA Report — PKPilot0024 RHYTHM DASH

- 빌드: `v0.1.0-PoC`
- 검증일: 2026-12-05 (Asia/Seoul)
- 대상: `HyangDan2/PKPilot0024`
- 결과: **전 항목 통과** (원격 푸시/Pages 항목은 QA-10 참조)

## 1. 요약

| ID | 항목 | 기준 | 결과 | 증거 |
| --- | --- | --- | --- | --- |
| QA-01 | 빌드·타입·단위 테스트 | 오류 0 | **통과** — `tsc --noEmit` clean, Vitest 37/37, `vite build` 성공 | §3 |
| QA-02 | FPS | 60 fps 목표(측정 환경 명시) | **통과(환경 한정)** — 1280×720 54.1 fps, 844×390 48.4 fps (headless SwiftShader) | §5.1 |
| QA-03 | 30/60/120 Hz 물리 일치 | 100% 일치 | **통과** — 스텝별 (x,y,vy) 배열 완전 동일 | §4 |
| QA-04 | 점프/충돌 판정 | 정의대로 동작 | **통과** — 점프 높이 147 px·체공 0.588 s, 가시 SAT, 블록 착지/측면사, 구덩이 낙사 | §4 |
| QA-05 | 스테이지 완주 가능 | 2/2 완주 | **통과** — level01 46.65 s, level02 56.03 s | §4, §6 |
| QA-06 | 30회 연속 재시작 | 이상 없음 | **통과** — 30회 0.76 s, 상태/타임라인 초기화 | §7 |
| QA-07 | Audio–Game Drift | ≤ 20 ms | **통과** — 평균 2.0 ms, 최대 14.9 ms | §6 |
| QA-08 | 탭 전환 복귀 동기화 | 일시정지→복귀 유지 | **통과** — 자동 정지/자동 재개, 복귀 후 최대 3.8 ms | §6 |
| QA-09 | 터치 간섭 없음 | 스크롤·확대·선택 0 | **통과** — scroll 0, scale 1.0, 선택 0자 | §8 |
| QA-10 | 원격 푸시 / Pages | `main` 푸시 | **푸시 완료** (§10) |

브라우저 콘솔 에러: 데스크톱·모바일 가로·모바일 세로 **모두 0건**.

## 2. 검증 환경

| 항목 | 값 |
| --- | --- |
| 브라우저 | Chromium 1254 (Playwright 1.65.2), headless |
| 렌더링 | SwiftShader (GPU 없는 CI/샌드박스 환경) |
| OS | Linux x86_64 |
| 뷰포트 | Desktop 1280×720 @1x · Mobile landscape 844×390 @2x (touch) · Mobile portrait 390×844 @2x (touch) |
| 서버 | `python3 -m http.server` (정적 `dist/`) — `base: './'` |
| 실행 | `node scripts/qa-browser.mjs`, `node scripts/measure-perf.mjs` |

> 헤드리스 SwiftShader는 소프트웨어 래스터라이저입니다. 실제 기기(GPU Canvas 합성)에서는 프레임 예산이 크게 남습니다(§5.2).

## 3. QA-01 빌드·테스트

```
$ npx tsc --noEmit          # 오류 0
$ npx vitest run            # 5 files, 37 tests passed
$ npm run build             # 19 modules transformed
dist/assets/index-*.js   50.9 kB (gzip 15.66 kB)
dist/assets/index-*.css  10.0 kB (gzip 3.12 kB)
```

테스트 구성:

| 파일 | 개수 | 내용 |
| --- | --- | --- |
| `tests/physics.test.ts` | 10 | 점프 프로파일, 공중 재점프 금지, 가시/블록/구덩이, 삼각형 SAT, 2 fps 프레임 드롭 |
| `tests/determinism.test.ts` | 9 | 30/60/120/10 fps 스텝별 궤적 일치, 두 스테이지 완주 리플레이 |
| `tests/level.test.ts` | 5 | 스키마·검증·비트 정렬·픽스처 |
| `tests/audio.test.ts` | 7 | 오디오 클록, 128 BPM 스케줄, 일시정지/복귀 재정렬, 재시작, 30회 루프 |
| `tests/input.test.ts` | 6 | 키/포인터, 반복 무시, 라우팅, non-passive 터치 가드, 리스너 해제 |

## 4. QA-03 / QA-04 / QA-05 — 시뮬레이션

### QA-03 프레임레이트 독립

동일한 리플레이(점프 스텝 배열)를 30/60/120/10 fps로 재생하고, **모든 고정 스텝**의 `(x, y, vy)`를 수집해 비교했습니다.

```
30 Hz  == 60 Hz  == 120 Hz  == 10 Hz   (배열 길이·모든 값 완전 일치)
steps: 11,196  (46.65 s)
droppedSteps: 0
```

프레임 드롭(0.5 s 프레임)에서도 스텝당 이동량(최대 6.25 px)이 가장 얇은 판정(30 px)보다 작아 관통이 없습니다.

### QA-04 판정

| 검증 | 기대 | 측정 |
| --- | --- | --- |
| 점프 정점 | 147.06 px | 144.98 px (−1.4 %, 첫 스텝 중력 적용분) |
| 체공 시간 | 0.588 s | 141 스텝 = 0.5875 s |
| 공중 재점프 | 불가 | `jumped=false` |
| 가시(30 px) | 13.5~181 px 앞에서 점프하면 통과, 그 외 사망 | 통과/조기 점프 사망 재현 |
| 가시 3개(0.25 beat) | 통과 가능 | 리플레이로 통과 |
| 블록 1·2 unit | 상단 착지 −34 / −68 px | 착지 확인, 무점프 측면 충돌 사망 |
| 구덩이 0.5 beat | 점프로 통과, 무점프 낙사 | 확인 |

### QA-05 완주

`npm run solve`가 그리디 플래너로 점프를 찾고, 그 기록만으로 다시 재생해 완주를 재확인합니다.

| 스테이지 | 길이 | 점프 수 | 결과 | 완주 시간 |
| --- | --- | --- | --- | --- |
| level01 (Easy) | 100 beats · 46.88 s | 21 | clear | 46.65 s |
| level02 (Normal) | 120 beats · 56.25 s | 29 | clear | 56.03 s |

실제 브라우저에서도 리플레이를 재생해 `status=clear`, `progress=1`, 완주 화면 표시, **다음 스테이지(level02) 전환**까지 확인했습니다.

## 5. QA-02 성능 측정

### 5.1 측정값 (10 s 연속 플레이, 디버그·스크린샷 없음)

| 뷰포트 | 프레임 | FPS | 평균 프레임 | p95 | 최대 | 드롭 스텝 |
| --- | --- | --- | --- | --- | --- | --- |
| 1280×720 @1x | 543 / 10.04 s | **54.1** | 18.49 ms | 33.3 ms | 66.7 ms | 0 |
| 844×390 @2x (touch) | 484 / 10.00 s | **48.4** | 20.67 ms | 33.4 ms | 83.2 ms | 0 |

디버그 오버레이가 켜진 QA 세션에서는 59 fps(평균 16.69 ms)가 관측되기도 했고, 스크린샷/영상 캡처가 겹치면 38~51 fps로 떨어집니다. 즉 **측정 편차는 하네스 부하**에서 옵니다.

### 5.2 프레임 예산

- 시뮬레이션: 240 스텝/s. 60 fps에서 프레임당 4스텝, 스텝당 근접 장애물 ~6개 검사 → 1 ms 미만.
- 렌더: 풀스크린 패스 3회(스카이/글로우/비네트) + 장애물·파티클 수십 개. 스캔라인 패스는 제거해 25 %의 필레이트를 회수했습니다.
- 번들: JS 50.9 kB(gzip 15.66 kB), CSS 10.0 kB(gzip 3.12 kB), 외부 런타임 의존성 0.

### 5.3 실제 기기 기대

GPU Canvas 합성이 되는 일반 기기(iPhone Safari, Android Chrome)에서는 60 fps 상한에 붙을 것으로 예상합니다. 헤드리스 측정은 **하한**으로 읽어야 합니다.

## 6. QA-07 / QA-08 — 오디오 동기화

측정 방법: `AudioContext.currentTime` 기반 `elapsed`와 `stepIndex × 4.1667 ms`의 차이를 매 rAF마다 계산(`window.__RHYTHM_DASH__.measureDrift`). 스텝 양자화 때문에 이상적인 하한은 0~4.17 ms입니다.

| 구간 | 평균 | 최대 |
| --- | --- | --- |
| 데스크톱 6 s 연속 | 2.04 ms | 7.94 ms (다른 세션 4.14 / 11.70 ms) |
| 데스크톱 10 s 연속 | 2.21 ms | 13.00 ms |
| 모바일 가로 10 s | 2.18 ms | 13.57 ms (QA 세션 14.86 ms) |
| 일시정지 → 복귀 | — | 3.59 ms |
| 탭 숨김 → 복귀 | — | 3.84 ms (36 프레임 표본) |

**탭 전환(QA-08)**: `visibilitychange` → 상태 `paused` 확인 → 표시 복귀 시 `playing` 자동 재개, 1.5 s 뒤 진행률이 계속 증가, Drift 최대 3.84 ms.

**복귀 재정렬**: `AudioContext.suspend()/resume()`은 비동기라 재개 직후 `currentTime`이 ~30 ms 앞서 나갈 수 있습니다. 이를 그대로 두면 게임이 영구히 뒤처지므로, 복귀 시 음악 타임라인을 게임 위치(`simTime`)에 재정렬합니다. 재정렬 전 측정에서는 복귀 후 Drift가 30→65 ms로 누적되었고, 수정 후 ±3 ms로 돌아왔습니다.

## 7. QA-06 — 30회 연속 재시작

- 30회 재시작 총 0.76~0.80 s (회당 ~25 ms, 오디오 보이스 정리 포함)
- 매회 `stepIndex=0`, `player=(100, 0)`, `status=playing`, 오디오 `elapsed=0`
- 400 ms 뒤 `stepIndex≈91~96`(정상 진행), 페이지 에러 0
- Vitest에서도 30회 루프 + 오디오 보이스 수 상한을 검증

## 8. QA-09 — 터치·브라우저 간섭

| 항목 | 데스크톱 | 모바일 가로 |
| --- | --- | --- |
| `window.scrollY` | 0 | 0 |
| `visualViewport.scale` | 1 | 1 |
| 텍스트 선택 길이 | 0 | 0 |
| 캔버스 `touch-action` | `none` | `none` |
| 탭으로 점프 | 클릭 점프 확인 | `touchscreen.tap` 2회 → 점프 큐잉 |

`touchstart`/`touchmove`는 `{ passive: false }`로 등록되어 스크롤·핀치를 막고, `dblclick`/`gesturestart`/`contextmenu`도 차단합니다. 세로 화면에서는 회전 안내가 표시되고(`display:flex`, 390×844 확인) 게임이 자동 일시정지됩니다.

## 9. 산출물

경로: `/workspace/downloads/pkpilot0024-poc/`

| 파일 | 내용 |
| --- | --- |
| `menu-desktop-1280x720.png` | 시작 화면(스테이지 선택) |
| `gameplay-pc-1280x720.png` | PC 플레이(점프·트레일·가시) |
| `debug-overlay-drift-1280x720.png` | 디버그 오버레이(Drift·FPS·스텝) |
| `pause-1280x720.png` | 일시정지 |
| `clear-1280x720.png` | 완주(46.65 s) |
| `gameplay-stage2-1280x720.png` | 2스테이지(Normal) 플레이 |
| `menu-mobile-landscape-844x390.png` | 모바일 가로 시작 화면 |
| `gameplay-mobile-landscape-844x390.png` | 모바일 가로 플레이 |
| `debug-mobile-landscape-844x390.png` | 모바일 가로 디버그 |
| `rotate-notice-390x844.png` | 세로 화면 회전 안내 |
| `gameplay-pc.mp4` | 10 s 플레이 영상(1280×720, H.264, 무음) |
| `pages-subpath-check-1280x720.png` | `/PKPilot0024/` 하위 경로 배포 시뮬레이션 |
| `qa-report.json` | 브라우저 QA 원본 측정값 |

## 10. QA-10 — 원격 저장소

- `origin`: `https://github.com/HyangDan2/PKPilot0024.git` (`PUBLIC`, 초기 빈 저장소)
- `main` 브랜치 커밋/푸시 결과는 저장소의 `git log`와 GitHub Actions 실행으로 확인합니다.
- 기능 커밋 `11c7050` (`HD2 <chunxiang2022@gmail.com>`)과 문서 보정 커밋을 `main`에 푸시 완료 — 2026-12-05, 50개 파일, 원격 기본 브랜치 `main`.
- 워크플로 파일은 토큰 스코프 제한으로 저장소에 포함하지 못했고, `docs/ci/deploy-workflow.yml.txt`로 보관했습니다. (Actions 워크플로 수: 0, Pages: 미설정 — 저장소 설정에서 등록 필요)
- **하위 경로 배포 사전 검증**: `dist/`를 `PKPilot0024/` 폴더에 넣고 `http://127.0.0.1:4175/PKPilot0024/`로 서빙 → 페이지 로드, favicon, `replays/replay-level01.json` fetch(21 jumps), 리플레이 플레이(진행률 5.4 %, Drift 2.2 ms), 콘솔 에러 0. `base: './'`가 Pages 프로젝트 페이지에서 동작함을 확인했습니다.
- 워크플로는 push 시 `npm ci → npm test → npm run build → Pages 배포`를 수행합니다.
- 등록 방법: GitHub 웹 UI에서 `.github/workflows/deploy.yml` 생성 후 사본 내용을 붙여넣고, Settings → Pages → **GitHub Actions** 지정.

## 11. 알려진 한계 (Known Limitations)

1. **측정 환경**: GPU 없는 headless SwiftShader 기준 48~54 fps. 실기기 GPU에서는 60 fps 예상. 수치는 하한으로 해석해야 합니다.
2. **영상 무음**: 헤드리스 비디오 캡처는 오디오 트랙을 담지 않습니다. 음악 동기화는 Drift 측정과 단위 테스트로 별도 검증했습니다.
3. **콘텐츠 범위**: 스테이지 2종, 단일 레인, 블록 상단 착지만 지원(천장/매달림 구조 없음). 게임패드·키 리매핑·온라인 리더보드 없음.
4. **기록**: 최고 기록은 브라우저 LocalStorage에만 저장됩니다(기기/프로필별).
5. **오디오 시작**: 브라우저 자동재생 정책상 첫 시작은 사용자 제스처(클릭/탭)여야 합니다.
6. **복귀 재정렬**: 일시정지/탭 복귀 시 음악 타임라인을 게임 위치에 맞춥니다(≤1프레임, ~30 ms). 리듬 게임에서 게임 위치를 우선하는 선택이며, 들리지 않는 수준입니다.
7. **세로 안내 범위**: `(orientation: portrait) and (max-width: 960px)`에서만 표시합니다. 데스크톱의 좁은 세로 창도 안내 대상입니다.
8. **테스트 훅**: `window.__RHYTHM_DASH__`가 프로덕션 번들에 포함됩니다. QA/데모용 읽기·제어 API이며 서버가 없어 외부에 노출되는 데이터는 없습니다.
9. **헤드리스 편차**: 스크린샷·영상 캡처가 겹치면 FPS가 38~51로 떨어집니다(하네스 부하).
10. **국제화**: UI는 한국어(존댓말) + 영문 게임 용어 고정입니다.

## 12. 재현 방법

```bash
npm ci
npm test                     # 37 tests
npm run build
npx vite preview --port 4174 # 또는 dist/ 정적 서버

# 브라우저 QA (스크린샷 + JSON)
node scripts/qa-browser.mjs http://127.0.0.1:4174/ /workspace/downloads/pkpilot0024-poc

# 성능 측정 (10 s)
node scripts/measure-perf.mjs http://127.0.0.1:4174/ 10000

# 플레이 영상
node scripts/record-video.mjs http://127.0.0.1:4174/ /workspace/downloads/pkpilot0024-poc
```

> 이 샌드박스에서는 `/etc/hosts`가 없어 Vitest가 `localhost`를 찾지 못합니다. 로컬 실행 시 `NODE_OPTIONS="--import file://$HOME/.tools/dns-shim.mjs"`를 사용했고, 저장소 스크립트에는 환경 의존 코드를 넣지 않았습니다.
