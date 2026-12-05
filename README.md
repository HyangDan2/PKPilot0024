# PKPilot0024 — RHYTHM DASH (v0.1.0-PoC)

128 BPM 리듬 기반 원버튼 플랫포머 PoC입니다. 스페이스(또는 화면 탭) 한 번으로 점프하고, 박자에 맞춰 설계된 장애물을 넘어 45~60초 스테이지를 완주합니다. 서버 없이 브라우저에서만 동작하며, 음악은 Web Audio API로 실시간 합성합니다.

**Zero Backend · Pure Client · TypeScript + Vite + Canvas 2D + Web Audio API + LocalStorage**

![RHYTHM DASH gameplay](docs/media/gameplay-pc-1280x720.png)

## 핵심 특징

- **고정 타임스텝 물리 (240 Hz)** — 30/60/120 fps 어디서든 같은 입력은 같은 궤적을 만듭니다. 프레임 드롭 시에도 관통이 없습니다.
- **결정론적 리플레이** — 스테이지별 점프 스텝 인덱스를 저장한 리플레이로 완주 가능성을 자동 검증합니다(`tests/fixtures/`).
- **자체 합성 128 BPM 트랙** — Kick / Snare / Hi-hat / Bass / Lead를 Web Audio로 합성하고, 오디오 클록을 게임 타임라인의 기준으로 사용합니다.
- **네온 렌더러** — 어두운 배경, 박자에 반응하는 Pulse, 점프/착지 파티클, 사망 시 분해 효과. 과도한 Bloom/Blur 없이 Canvas 2D만 사용합니다.
- **즉시 재시작** — 충돌 시 탭/스페이스로 바로 다시 시작합니다. 최고 기록은 LocalStorage에 저장됩니다.
- **디버그 오버레이** — FPS, 프레임 타임, 게임/음악 시간, **Drift(ms)**, 스텝 수, 비트 위치를 실시간 표시합니다.

## 실행

```bash
npm install
npm run dev        # http://127.0.0.1:5174 (base: './')
npm run build      # dist/ — 정적 호스팅 어디서나 동작
npm run preview    # dist/ 미리보기 (http://127.0.0.1:4174)
npm test           # Vitest 37개 (물리/결정론/레벨/오디오/입력)
npm run solve      # 스테이지 완주 검증 + 리플레이 픽스처 재생성
```

## 조작

| 동작 | PC | 모바일 |
| --- | --- | --- |
| 점프 | `Space` / `ArrowUp` / `W` / 마우스 클릭 | 화면 탭 |
| 재시작 | `R` | 우하단 ↻ 버튼 |
| 일시정지 | `ESC` / `P` | 상단 ❚❚ 버튼 |
| 디버그 오버레이 | `D` / `F3` | 상단 ◈ 버튼 |
| 음소거 | `M` | 상단 🔊 버튼 |

모바일은 **가로 화면**에서 플레이합니다. 세로 화면에서는 회전 안내가 표시되고 게임이 자동으로 일시정지됩니다.

## 스테이지

| ID | 이름 | 난이도 | 길이 | BPM | 점프 수(완주 리플레이) |
| --- | --- | --- | --- | --- | --- |
| `level01` | FIRST PULSE | Easy | 100 beats · 46.88 s | 128 | 21 |
| `level02` | OVERDRIVE | Normal | 120 beats · 56.25 s | 128 | 29 |

두 스테이지 모두 장애물이 비트 그리드(0.125 beat 단위)에 수작업 배치되어 있고, 랜덤 생성은 사용하지 않습니다. 모든 패턴은 리플레이 테스트로 통과 가능성이 증명되어 있습니다.

## 구조

```
src/engine/
  GameLoop.ts        고정 타임스텝 누산기 (240 Hz, 최대 0.5 s 캐치업)
  PhysicsEngine.ts   중력·원터치 점프·AABB/삼각형 충돌·낙사
  InputController.ts 키보드/포인터 입력, 스크롤·확대·선택 간섭 차단
  LevelManager.ts    비트 단위 레벨 → 픽셀 컴파일 + 검증
  AudioEngine.ts     Web Audio 신디사이저 + 마스터 클록 + 리스케줄링
  Renderer.ts        Canvas 2D 네온 렌더러 (카메라/파티클/펄스)
  GameState.ts       상태 머신 + 최고 기록 LocalStorage
src/game/
  World.ts           한 번의 시도: 순수 시뮬레이션 (DOM/타이머 없음)
  Game.ts            오디오·렌더·입력·UI 오케스트레이션 + 테스트 훅
src/ui/UI.ts         HUD / 메뉴 / 디버그 오버레이 (DOM)
src/levels/          level01.ts, level02.ts (비트 단위 데이터)
tests/               Vitest 5개 파일 + 리플레이 픽스처
scripts/             완주 검증/리플레이 생성, 브라우저 QA, 영상 녹화
docs/                엔진/레벨/QA 문서, 배포 워크플로 사본
```

## 검증 요약

| 항목 | 결과 |
| --- | --- |
| 단위/결정론 테스트 | **37 passed** (5 files) |
| 30/60/120 Hz 물리 일치 | 스텝별 궤적 **완전 동일** (QA-03) |
| 스테이지 완주 리플레이 | level01 46.65 s / level02 56.03 s **완주** (QA-05) |
| 30회 연속 재시작 | 상태·타임라인 초기화 정상, 0.52 s (QA-06) |
| 데스크톱 1280×720 FPS | 60 fps, 평균 16.67 ms (headless Chromium) (QA-02) |
| Audio–Game Drift | 평균 2.38 ms, 최대 15.22 ms (목표 ≤20 ms) (QA-07) |
| 탭 전환 복귀 | 자동 일시정지 → 자동 재개, Drift ±2 ms 이내 (QA-08) |
| 터치 간섭 | 스크롤 0, 배율 1.0, 선택 0자, `touch-action: none` (QA-09) |

자세한 측정값과 한계는 [`docs/QA_REPORT.md`](docs/QA_REPORT.md)에 정리했습니다.

## 배포 (GitHub Pages)

- `vite.config.ts`의 `base: './'` — 프로젝트 페이지(`/PKPilot0024/`)에서도, `dist/`를 그대로 열어도 동작합니다.
- 배포 워크플로 원본은 [`docs/ci/deploy-workflow.yml.txt`](docs/ci/deploy-workflow.yml.txt)에 있습니다 (테스트 → 빌드 → Pages 배포).
- 이 저장소의 GitHub App 토큰에 `workflows` 권한이 없어 `.github/workflows/` 경로는 푸시할 수 없었습니다. GitHub 웹 UI에서 해당 파일 내용을 `.github/workflows/deploy.yml`로 붙여넣고 커밋한 뒤, Settings → Pages → Source를 **GitHub Actions**로 지정하면 배포가 시작됩니다. 자세한 절차는 [`docs/ci/README.md`](docs/ci/README.md).

## 에셋·저작권

- Geometry Dash 원본 이미지·음원·로고·레벨 데이터를 사용하지 않았습니다.
- 모든 사운드는 `AudioEngine`이 Web Audio로 실시간 합성합니다(샘플 파일 없음).
- 캐릭터·장애물·배경·파비콘은 이 저장소에서 직접 그린 Canvas 도형/SVG입니다.

## 알려진 한계 (PoC)

- 스테이지 2종, 단일 레인, 블록 위 착지만 지원(천장에 매달리는 구조물 없음).
- 게임패드/키 리매핑 없음, 온라인 리더보드 없음(기록은 로컬).
- 헤드리스 Chromium(SwiftShader) 측정치는 실제 GPU 환경보다 낮게 나올 수 있습니다.
- 플레이 영상은 무음입니다(헤드리스 비디오 캡처는 오디오를 담지 않음).
