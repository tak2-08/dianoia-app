import { panelLocale } from './screen-copy'

import { useI18n } from '@/i18n'

const en = {
  mine: 'My space',
  mineHint: 'Sign in here and the agent uses the same logins. Its pages never cover yours.',
  agentTask: 'Agent task',
  working: 'Working now',
  finished: 'Finished',
  tabs: (n: number) => `${n} tab${n === 1 ? '' : 's'}`,
  newTab: 'New tab',
  address: 'Search or type an address',
  back: 'Back',
  forward: 'Forward',
  reload: 'Reload',
  stop: 'Stop loading',
  close: 'Close tab',
  keep: 'Open this page in my browser',
  openMine: 'Open in my own browser',
  giveTask: 'Give the agent a task on this page',
  taskPrompt: (url: string) => `On the page ${url}, `,
  files: 'Saved files',
  failed: 'The browser could not do that',
  notReached: (code: string) => `The site cannot be reached (${code.replace('net::', '')}).`,
  startTitle: 'Where to?',
  startHint: 'Browse here yourself, or give the agent a web task and watch it work.',
  agentEmptyHint: 'When the agent opens a web page for a task, you can watch it here.',
  agentEmpty: 'The agent has no page open',
  offline: 'The app server is not answering',
  offlineHint: 'It reconnects by itself.',
  restore: (n: number) => `Reopen ${n} tab${n === 1 ? '' : 's'}`,
  askAgent: 'Or ask the agent',
  sites: [
    ['Wikipedia', 'https://en.wikipedia.org'],
    ['YouTube', 'https://www.youtube.com'],
    ['GitHub', 'https://github.com'],
    ['DuckDuckGo', 'https://duckduckgo.com']
  ] as [string, string][],
  tryPrompts: [
    'Find today’s top 3 news stories and summarize them with links',
    'Search the weather in Seoul and tell me today’s forecast',
    'Find the Wikipedia article on large language models and summarize its first paragraph'
  ]
}

const ko: typeof en = {
  mine: '내 공간',
  mineHint: '여기서 로그인하면 에이전트도 같은 로그인을 써요. 에이전트가 여는 페이지는 내 탭을 가리지 않아요.',
  agentTask: '에이전트 작업',
  working: '지금 작업 중',
  finished: '작업 끝남',
  tabs: n => `탭 ${n}개`,
  newTab: '새 탭',
  address: '검색하거나 주소 입력',
  back: '뒤로',
  forward: '앞으로',
  reload: '새로고침',
  stop: '불러오기 중지',
  close: '탭 닫기',
  keep: '이 페이지를 내 브라우저에서 열기',
  openMine: '내 브라우저로 열기',
  giveTask: '이 페이지에서 할 일을 에이전트에게 맡기기',
  taskPrompt: url => `${url} 페이지에서 `,
  files: '받은 파일',
  failed: '브라우저가 처리하지 못했어요',
  notReached: code => `사이트에 연결할 수 없어요 (${code.replace('net::', '')}).`,
  startTitle: '어디로 갈까요?',
  startHint: '직접 둘러보거나, 에이전트에게 웹 작업을 맡기고 지켜보세요.',
  agentEmptyHint: '에이전트가 작업 중에 웹 페이지를 열면 여기에서 지켜볼 수 있어요.',
  agentEmpty: '에이전트가 연 페이지가 없어요',
  offline: '앱 서버가 응답하지 않아요',
  offlineHint: '저절로 다시 연결돼요.',
  restore: n => `지난번 탭 ${n}개 다시 열기`,
  askAgent: '에이전트에게 맡겨 보기',
  sites: [
    ['네이버', 'https://www.naver.com'],
    ['위키백과', 'https://ko.wikipedia.org'],
    ['유튜브', 'https://www.youtube.com'],
    ['GitHub', 'https://github.com']
  ],
  tryPrompts: [
    '오늘 주요 뉴스 3개를 찾아서 링크와 함께 요약해줘',
    '네이버에서 "서울 날씨"를 검색해서 오늘 날씨 알려줘',
    '위키백과에서 "대형 언어 모델" 문서를 찾아 첫 문단을 요약해줘'
  ]
}

export function useBrowserCopy() {
  return panelLocale(useI18n().locale).startsWith('ko') ? ko : en
}
