import { useI18n } from '@/i18n'

const en = {
  active: 'Active time',
  average: 'Average',
  cache: 'Cache',
  cacheHit: 'read from cache',
  calls: (n: number) => (n === 1 ? '1 model call' : `${n} model calls`),
  close: 'Turn PRO mode off',
  context: 'Context',
  cpu: 'CPU',
  first: 'first token',
  fold: 'Fold',
  gpu: 'GPU',
  memory: 'Memory',
  move: 'Drag to move the panel. Enter switches between beside and below.',
  phases: { reading: 'Reading', thinking: 'Thinking', tool: 'Writing a tool call', working: 'Working', writing: 'Writing' },
  resize: 'Resize the PRO panel',
  speed: 'Speed',
  title: 'PRO',
  tokens: 'Tokens',
  tools: 'Tools and others',
  tps: 'tok/s',
  unfold: 'Unfold',
  vram: 'Video memory',
  waiting: 'Reading, waiting',
  working: 'Working',
  writing: 'Writing'
}

const ko: typeof en = {
  active: '활성 시간',
  average: '평균',
  cache: '캐시',
  cacheHit: '캐시에서 읽음',
  calls: n => `모델 호출 ${n}회`,
  close: 'PRO 모드 끄기',
  context: '컨텍스트',
  cpu: 'CPU',
  first: '첫 토큰',
  fold: '접기',
  gpu: 'GPU',
  memory: '메모리',
  move: '끌어서 패널을 옮깁니다. Enter를 누르면 옆과 아래가 바뀝니다.',
  phases: { reading: '읽는 중', thinking: '생각 중', tool: '도구 호출 작성 중', working: '작업 중', writing: '쓰는 중' },
  resize: 'PRO 패널 크기 조절',
  speed: '속도',
  title: 'PRO',
  tokens: '토큰',
  tools: '도구와 그 밖',
  tps: '토큰/초',
  unfold: '펼치기',
  vram: '그래픽 메모리',
  waiting: '읽기와 대기',
  working: '작업 중',
  writing: '쓰기'
}

export type ProCopy = typeof en

export const useProCopy = (): ProCopy => (useI18n().locale === 'ko' ? ko : en)
