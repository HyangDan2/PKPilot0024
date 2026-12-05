# Engine Architecture — RHYTHM DASH

이 문서는 PoC의 시뮬레이션 계약과 모듈 경계를 설명합니다. 목표는 하나입니다: **같은 입력은 언제나 같은 결과**를 내고, 그 결과가 음악과 같은 시간축 위에 놓이게 하는 것.

```
        입력 (키/터치)
             │  performance.now
             ▼
   InputController ──► Game ──► World (순수 시뮬레이션)
                        │         │
                        │         ├─ PhysicsEngine (고정 240 Hz)
                        │         └─ LevelManager (컴파일된 레벨)
                        │
        AudioContext ───┤  마스터 클록 (currentTime)
        (128 BPM 합성)   │
                        ▼
                  GameLoop.advance(dt)  ── 고정 스텝 N회 ──► Renderer (Canvas 2D)
```

## 1. 결정론 계약 (Determinism Contract)

| 규칙 | 구현 |
| --- | --- |
| 물리는 벽시계를 읽지 않는다 | `PhysicsEngine.step(player, wantJump, STEP_SEC)` — dt는 항상 `1/240` |
| 프레임레이트는 스텝 수만 바꾼다 | `GameLoop` 누산기: `while (acc >= STEP) step()` |
| 입력은 프레임이 아니라 스텝에 붙는다 | 점프 요청을 `Math.round(오디오시간 / STEP)` 스텝 인덱스로 변환해 큐잉 |
| 난수 없음 | 레벨·파티클 모두 `hash01(seed)` 결정론적 해시. `Math.random()` 미사용 |
| 상태는 레벨에 대해 불변 | `CompiledLevel`은 실행 중 절대 수정되지 않음 |

따라서 30 fps에서 1프레임에 8스텝, 120 fps에서 2스텝을 돌 뿐, 스텝 내용은 동일합니다. `tests/determinism.test.ts`는 30/60/120/10 fps로 같은 리플레이를 재생해 **스텝별 (x, y, vy) 배열이 완전히 일치**함을 검증합니다.

### 고정 스텝

```ts
STEP_HZ = 240, STEP_SEC = 1/240 ≈ 4.1667 ms
```

240 Hz를 고른 이유:

- 점프 정점 147 px, 최고 낙하 속도 1500 px/s → 스텝당 최대 이동 6.25 px. 가장 얇은 판정(가시 삼각형 30 px)보다 충분히 작아 관통이 구조적으로 불가능합니다.
- 128 BPM의 1비트(468.75 ms)가 정확히 112.5 스텝이라, 비트와 스텝이 우연히 맞아떨어져 생기는 착시가 없습니다.

### 프레임 드롭

`GameLoop.advance(dt)`는 `dt`를 최대 0.5 s(120 스텝)까지 따라잡습니다. 그보다 긴 정지(탭 백그라운드 등)는 백로그를 버리고 `droppedSteps`로 계수합니다. 물리 자체는 건너뛴 스텝이 없으면 동일하고, 건너뛴 경우에만 시간이 끊깁니다.

## 2. 물리 (PhysicsEngine)

한 스텝의 순서:

1. `x += SPEED * STEP` (440 px/s, 항상 일정)
2. 점프 요청이 있고 `onGround`이면 `vy = -1000`
3. `vy = min(vy + 3400 * STEP, 1500)`, `y += vy * STEP`
4. 블록 충돌(착지/머리/측면), 바닥·구덩이, 가시 삼각형, 낙사, 완주 판정

### 상수

| 상수 | 값 | 의미 |
| --- | --- | --- |
| `SPEED` | 440 px/s | 1비트 = 206.25 px |
| `GRAVITY` | 3400 px/s² | |
| `JUMP_VELOCITY` | 1000 px/s | 체공 0.588 s (1.25비트), 정점 147 px |
| `PLAYER_SIZE` | 34 px | |
| `SPIKE_HIT_BASE/HEIGHT` | 30 / 30 px | 34 px 아트 안쪽의 관대한 판정 |
| `PIT_KILL_DEPTH` | 320 px | 바닥선 아래로 이만큼 떨어지면 사망 |

### 충돌

- **블록**: 축 분리 AABB. 이전 스텝의 바닥이 블록 상단 위에 있었고(`prevY <= top + 0.5`), 이번 스텝에 아래로 교차하면 상단에 스냅합니다. 위에서 내려오지 않은 채 옆면과 겹치면 사망(Geometry Dash식). 머리 충돌은 안전하게 튕깁니다.
- **가시**: AABB vs 삼각형 **SAT**(분리축 정리). 박스 2축 + 삼각형 두 빗변의 법선, 총 4개 축. 사각형 판정보다 후하게/엄격하게 어긋나지 않습니다.
- **구덩이**: 플레이어 중심 x가 바닥 세그먼트 밖이면 지지 없음 → 낙하. 320 px 아래로 떨어지면 사망.
- **완주**: `player.x >= level.endX`에서 `clear`.

스텝당 이동량이 작기 때문에 스윕 없이도 관통이 없으며, 착지 판정은 이전 위치를 사용해 프레임 드롭에도 안전합니다.

## 3. 타임라인과 오디오 (AudioEngine)

### 마스터 클록

게임 시간은 `AudioContext.currentTime`에서 파생합니다.

```
elapsed = ctx.currentTime - anchor
매 렌더 프레임: dt = elapsed - lastElapsed
              → GameLoop.advance(dt)
simTime = stepIndex * STEP_SEC
drift(ms) = (elapsed - simTime) * 1000
```

별도의 `setInterval`/`performance.now` 타이머로 게임 시간을 굴리지 않으므로, 음악과 게임이 구조적으로 어긋날 수 없습니다. Drift는 스텝 양자화(≤4.17 ms)와 프레임 지터만 남습니다.

### 합성 (128 BPM)

- 4마디 루프(A minor – F – C – G), 16분음표 1칸 = 117.1875 ms
- Kick 0/4/8/12, Snare 4/12, Hi-hat 8분 + 16분 고스트
- Bass: 톱니파 + 로우패스 엔벨로프, 루트 음 6곳
- Lead: 트라이앵글 아르페지오(2·4마디), C마디 패드
- 노이즈는 LCG로 만든 버퍼(샘플 에셋 없음), 마스터 게인 0.7

스케줄러는 220 ms 룩어헤드로 `nextNote`를 전진시키며, 모든 노드는 재시작 시 `stop()` 후 해제됩니다.

### 일시정지 / 복귀 / 재시작

| 사건 | 처리 |
| --- | --- |
| 일시정지 | `elapsedAtPause` 기록 → `ctx.suspend()` (오디오 클록 동결) |
| 복귀 | **게임 위치를 기준으로 음악 타임라인 재정렬**: `resume(simTime)` → 다음 `tick()`에서 `anchor = currentTime - simTime` |
| 탭 전환 | `visibilitychange` → 자동 일시정지, 복귀 시 자동 재개(위와 동일 재정렬) |
| 재시작 | 진행 중 보이스 전부 `stop()`, `anchor = currentTime`, `nextNote = 0`, 월드/루프 `reset()` — 음악과 게임이 동시에 0으로 |

`resume(simTime)`이 필요한 이유: `AudioContext.suspend()/resume()`은 비동기이고, 재개 직후 `currentTime`이 한두 프레임(≈30 ms) 앞서 나갈 수 있습니다. 그대로 두면 게임이 음악보다 영구히 뒤처집니다. 재정렬은 그 점프를 흡수해 Drift를 ±2 ms로 되돌립니다(측정: `docs/QA_REPORT.md` QA-08).

## 4. 입력 (InputController)

- PC: `Space` / `ArrowUp` / `W` / 마우스 왼쪽 클릭 → 점프, `R` 재시작, `ESC`/`P` 일시정지, `D`/`F3` 디버그, `M` 음소거
- 모바일: 캔버스 탭 → 점프, HUD 버튼으로 일시정지/재시작
- 이벤트 타임스탬프(`performance.now`)를 오디오 시간으로 환산한 뒤 **스텝 인덱스**로 큐잉:
  `step = round((audioNow - (now - pressMs)/1000) / STEP_SEC)`
- `touch-action: none`, `user-select: none`, `overflow: hidden`, `touchstart/touchmove` non-passive `preventDefault`, `contextmenu`/`dblclick`/`gesturestart` 차단
- 키 반복(`event.repeat`) 무시, 홀드 시 착지마다 자동 점프(원터치 감각)

## 5. 렌더러 (Renderer)

- 캔버스는 CSS 크기 × DPR(최대 2)로 백킹 스토어를 잡고, 월드→스크린 스케일은 `height/470`(0.72~1.9)로 고정해 모든 해상도에서 같은 시야를 유지합니다.
- 카메라: 플레이어가 화면 폭의 30% 지점.
- 레이어: 스카이 그라디언트 → 네온 링/별 → 패럴랙스 타워 → 비트 그리드/수평선 글로우 → 트랙(바닥·구덩이) → 블록·가시·피니시 → 파티클 → 플레이어/잔상 → 비네트.
- 박자 펄스: `pulse = (1 - beatPhase)^3` — 바닥선·블록 테두리·가시·배경 글로우가 함께 숨 쉽니다.
- 파티클: 점프 8개, 착지 12개, 사망 30개(분해), 완주 46개. 중력·회전·페이드.
- 성능: 풀스크린 그라디언트/패턴은 `resize()` 시점에 캐시, 스캔라인 패스 제거(헤드리스 60 fps 확보).

## 6. 상태와 기록 (GameState)

```
menu ──start──► playing ──pause──► paused ──resume──► playing
                  │  │                 │
                  │  └──death──► dead ──retry──► playing
                  └──finish──► clear ──next──► playing(다음 스테이지)
```

- LocalStorage 키: `pkpilot0024.best.<stageId>` → `{ attempts, clears, bestProgress, bestTimeSec }`
- 진행률: `(x - START_X) / (endX - START_X)`, HUD % 표시
- 신속 재시작: 사망 상태에서 탭/스페이스 즉시 재시작

## 7. 테스트 훅

QA 자동화를 위해 `window.__RHYTHM_DASH__`를 노출합니다(프로덕션 빌드 포함, 읽기/제어용).

| 메서드 | 용도 |
| --- | --- |
| `getSnapshot()` | 상태·진행률·스텝·게임/오디오 시간·Drift·FPS·플레이어 좌표 |
| `start(stageId, jumps?)` | 스테이지 시작(점프 스텝 배열로 리플레이 재생) |
| `pause() / resume() / restart() / menu()` | 상태 제어 |
| `press()` | 실제 입력과 동일한 점프 큐잉 |
| `setDebug(bool)` | 디버그 오버레이 토글 |
| `measureDrift(ms)` | rAF 기반 Drift 통계(최대/최소/평균) |
| `replay(levelId)` | `public/replays/`의 픽스처로 리플레이 |

## 8. 성능 메모

- 시뮬레이션: 240 스텝/s × (플레이어 1 + 근접 장애물 ~6) — 60 fps에서 프레임당 4스텝, 1 ms 미만.
- 렌더: 장애물 수십 개 + 파티클 수십 개. 헤드리스 SwiftShader에서 1280×720 60 fps, 844×390(Dpr 2) 50 fps.
- 번들: JS 50.9 kB(15.7 kB gzip), CSS 10.0 kB(3.1 kB gzip).
