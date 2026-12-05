# Level Schema — RHYTHM DASH

레벨은 **비트 단위 수작업 데이터**입니다. 랜덤 생성기는 없고, 컴파일 결과는 실행 중 변하지 않습니다.

## 1. 데이터 형식

`src/levels/level01.ts` · `level02.ts`가 따르는 `LevelData`(`src/engine/types.ts`):

```ts
interface LevelData {
  id: string;              // 'level01' — 저장 키, 픽스처 파일명에 사용
  name: string;            // 'STAGE 01' — HUD 표기
  tagline: string;         // 'FIRST PULSE' — 메뉴 카드 표기
  difficulty: 'Easy' | 'Normal';
  bpm: number;             // PoC는 128 고정
  durationBeats: number;   // 트랙 길이(비트). 45~60초가 되도록 96~128 사용

  spikes: SpikeSpec[];
  blocks: BlockSpec[];
  pits: PitSpec[];
}

interface SpikeSpec {
  beat: number;        // 가시 왼쪽 끝의 비트 위치
  run?: number;        // 연속 개수 (기본 1)
  spacing?: number;    // 연속 간격(비트, 기본 0.5)
  stack?: number;      // 세로 적층(단위: 가시 높이, PoC 미사용)
  note?: string;       // 작성 메모(문서/디버그용)
}

interface BlockSpec {
  beat: number;         // 블록 왼쪽 끝
  widthBeats: number;   // 폭(비트)
  heightUnits: number;  // 높이(1 unit = 34 px). 1 또는 2
  note?: string;
}

interface PitSpec {
  beat: number;         // 구덩이 시작
  widthBeats: number;   // 폭(비트)
  note?: string;
}
```

모든 위치는 **비트**로 적고, 컴파일 단계에서 픽셀로 변환합니다. 픽셀을 직접 쓰지 않습니다.

## 2. 비트 ↔ 픽셀 ↔ 시간

128 BPM 기준:

| 단위 | 값 |
| --- | --- |
| 1 beat | `60 / 128 = 0.46875 s` |
| 1 beat | `440 × 0.46875 = 206.25 px` |
| 1/4 beat (16분음표) | 0.1171875 s · 51.5625 px |
| 1 bar (4 beats) | 1.875 s · 825 px |
| 100 beats | 46.875 s · 20,625 px |
| 120 beats | 56.25 s · 24,750 px |

점프 물리(240 Hz 고정):

| 항목 | 값 |
| --- | --- |
| 체공 시간 | `2 × 1000 / 3400 = 0.588 s` = **1.25 beat** |
| 수평 이동 | 258.8 px = **1.255 beat** |
| 정점 높이 | `1000² / (2×3400) = 147 px` = 4.3 unit |
| 가시 판정 | 밑변 30 px · 높이 30 px (아트는 34 px) |

## 3. 통과 가능 구간 (저작 규칙)

점프 시작 시점의 "가시 왼쪽 끝 − 플레이어 오른쪽 끝" 거리 `d`로 계산한 안전 구간입니다. 플레이어 바닥이 가시 높이(30 px) 위에 있는 시간은 0.0306~0.5576 s입니다.

| 패턴 | 가로 폭(판정) | 안전 `d` | 창 크기 |
| --- | --- | --- | --- |
| 가시 1개 | 30 px | 13.5 ~ 181.3 px | **168 px (0.38 s)** |
| 가시 2개 (0.5 beat) | 133.1 px | 13.5 ~ 78.2 px | **65 px (0.15 s)** |
| 가시 3개 (0.25 beat) | 133.1 px | 13.5 ~ 78.2 px | **65 px** |
| 블록 1 unit (34 px) 착지 | — | 15 ~ 243 px | 228 px |
| 블록 2 unit (68 px) 착지 | — | 32 ~ 227 px | 195 px |
| 구덩이 0.5 beat (103 px) | 플레이어 폭 포함 137 px | ≈ 0 ~ 122 px | 넓음 |
| 구덩이 0.75 beat (155 px) | 189 px | ≈ 0 ~ 70 px | 좁음 |

**하지 말 것**

- `spacing: 0.5`인 가시 3개 — 폭 236 px + 플레이어 34 px = 270 px > 258.8 px라서 **물리적으로 통과 불가**합니다. (0.25 또는 0.375 사용)
- 점프 착지(장애물 + 1.25 beat) 직후에 다음 장애물 배치 — 패턴 시작 간격을 **최소 3 beat** 두세요.
- 블록 끝에서 1 beat 안에 가시 — 블록에서 떨어지는 동안 점프할 수 없습니다.

## 4. 컴파일 (`LevelManager.compileLevel`)

1. `SpikeSpec.run`을 펼쳐 개별 `Spike`로 변환 (`x = (beat + i·spacing) × beatPx`, 폭 34, 높이 34)
2. 블록: `x = beat × beatPx`, `width = widthBeats × beatPx`, `height = heightUnits × 34`, `top = -height`
3. 구덩이: 정렬 후 바닥 세그먼트 계산(`-2000 ~ endX + 2000` 사이에서 pit 구간을 제외)
4. `endX = durationBeats × beatPx`
5. `lastObstacleX` 계산(문서·검증용)

`CompiledLevel`은 `Object.freeze` 수준은 아니지만 실행 중 절대 수정하지 않는 계약입니다. 리플레이가 유효한 이유입니다.

## 5. 검증 (`validateLevel`) — 부팅·테스트에서 실행

| 규칙 | 결과 |
| --- | --- |
| 길이 45~60초 | 위반 시 error |
| BPM 128 | 다르면 warning |
| 구덩이끼리 겹침 | error |
| 블록이 구덩이 안에 놓임 | error |
| 가시/블록이 트랙 밖 | error |
| 마지막 장애물 뒤 2 beat 미만 | error |
| 첫 장애물이 스폰 + 2 beat 이내 | error |
| 블록/가시가 4~6 beat 이전 | warning |

`tests/level.test.ts`가 두 스테이지에 대해 `errors === []`를 확인합니다.

## 6. 완주 증명 (Deterministic Replay)

`npm run solve`는 각 스테이지를 결정론적 그리디 봇으로 플레이합니다.

- 위험물이 560 px 안에 들어오면 4스텝(16.7 ms)마다 점프 여부를 평가
- "점프하지 않음"과 "지금 점프"를 1.75 s 롤아웃으로 비교
- 점프가 살아남고 대기만 죽으면 점프 → 점프 스텝 인덱스 기록
- 구덩이는 가장자리 48 px 전에 반드시 점프
- 완주 후 기록된 스텝만으로 **다시 재생**해 완주를 재확인
- `tests/fixtures/replay-<id>.json`에 저장

픽스처 형식:

```json
{
  "levelId": "level01",
  "stepHz": 240,
  "bpm": 128,
  "generatedBy": "scripts/generate-replays.ts (deterministic greedy planner)",
  "jumps": [420, 812, 1190, ...],
  "expected": { "clear": true, "steps": 11196, "timeSec": 46.65, "progress": 1 }
}
```

`tests/determinism.test.ts`는 이 배열만으로 30/60/120/10 fps에서 재생해 완주와 스텝별 궤적 일치를 검증합니다. 즉 **스테이지 전체가 통과 가능함이 자동으로 증명**됩니다.

## 7. 새 스테이지 추가

1. `src/levels/level03.ts`에 `LevelData` 작성 (위 규칙 준수)
2. `src/levels/index.ts`의 `levels` 배열에 추가
3. `npm run solve` — 완주하지 못하면 죽은 비트가 출력됩니다. 그 지점의 패턴 간격을 조정하세요.
4. `cp tests/fixtures/replay-level03.json public/replays/`
5. `npm test` — 검증·완주·결정론 테스트 통과 확인
6. README의 스테이지 표와 QA 문서 갱신

## 8. 밸런스 기준

| 난이도 | 패턴 시작 간격 | 사용 패턴 |
| --- | --- | --- |
| Easy (`level01`) | 3.5 ~ 4.5 beat | 단일/더블/16분 트리플, 1~2 unit 블록, 0.5~0.75 beat 구덩이 |
| Normal (`level02`) | 3 ~ 3.5 beat | 같은 어휘를 더 촘촘히, 구덩이 → 가시 연계 |

장애물은 모두 0.125 beat(32분음표) 그리드에 맞춰 배치되어 있어, 비트 위에서 시각적 리듬이 일정합니다.
