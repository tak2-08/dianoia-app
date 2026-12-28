import { useI18n } from '@/i18n'

import type { TrailKind } from './work-trail-model'

const en = {
  title: 'What the agent used',
  replay: 'Replay',
  play: 'Play',
  pause: 'Pause',
  previous: 'Previous step',
  next: 'Next step',
  step: (n: number, total: number) => `Step ${n} of ${total}`,
  more: (n: number) => `+${n}`,
  openPage: 'Open in browser',
  noShot: 'No picture was kept for this step.',
  loading: 'Loading…',
  forget: 'Delete this record',
  forgotten: 'Deleted',
  kept: 'Kept on this PC only.',
  failed: 'Did not work',
  pressed: (what: string) => (what ? `Click: ${what}` : 'Click'),
  stepped: { hold: 'You took over, then handed back', touch: 'You worked on the page alongside the agent' } as Record<string, string>,
  counts: {
    app: n => `App steps ${n}`,
    browser: n => `Browser steps ${n}`,
    command: n => `Commands ${n}`,
    file: n => `Files ${n}`,
    sandbox: n => `Agent computer ${n}`,
    search: n => `Web searches ${n}`,
    user: n => `You stepped in ${n}×`
  } as Record<TrailKind, (n: number) => string>,
  kinds: {
    app: 'Your app',
    browser: 'Browser',
    command: 'Command',
    file: 'File',
    sandbox: 'Agent computer',
    search: 'Web search',
    user: 'You'
  } as Record<TrailKind, string>
}

const ko: typeof en = {
  title: '에이전트가 사용한 것',
  replay: '다시 보기',
  play: '재생',
  pause: '일시 정지',
  previous: '이전 단계',
  next: '다음 단계',
  step: (n, total) => `${n} / ${total}단계`,
  more: n => `+${n}`,
  openPage: '브라우저에서 열기',
  noShot: '이 단계는 저장된 화면이 없어요.',
  loading: '불러오는 중…',
  forget: '이 기록 삭제',
  forgotten: '삭제했어요',
  kept: '이 PC에만 저장돼요.',
  failed: '실패',
  pressed: what => (what ? `클릭: ${what}` : '클릭'),
  stepped: { hold: '내가 넘겨받아 조작한 뒤 돌려줌', touch: '에이전트와 함께 화면을 조작함' },
  counts: {
    app: n => `내 앱 ${n}단계`,
    browser: n => `브라우저 ${n}단계`,
    command: n => `명령 ${n}개`,
    file: n => `파일 ${n}개`,
    sandbox: n => `에이전트 컴퓨터 ${n}단계`,
    search: n => `웹 검색 ${n}회`,
    user: n => `내가 개입 ${n}회`
  },
  kinds: {
    app: '내 앱',
    browser: '브라우저',
    command: '명령',
    file: '파일',
    sandbox: '에이전트 컴퓨터',
    search: '웹 검색',
    user: '나'
  }
}

export function useTrailCopy(): typeof en {
  return useI18n().locale === 'ko' ? ko : en
}
