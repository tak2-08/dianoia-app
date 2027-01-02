import { useI18n } from '@/i18n'

const en = {
  activity: 'Activity',
  agent: 'Agent',
  browser: 'Browser',
  projects: 'Projects',
  switcher: 'Side',
  running: 'Working',
  waiting: 'Waiting for your answer',
  starters: 'Ways to start',
  greeting: { morning: 'Good morning', afternoon: 'Good afternoon', evening: 'Good evening', night: 'Up late?' },
  names: { chat: 'Chat', work: 'Work', code: 'Code' },
  about: {
    chat: 'For questions and writing. It loads few tools, so answers start sooner.',
    work: 'For jobs with files, the web and the agent’s own computer.',
    code: 'For reading, changing and testing code in one folder.'
  },
  empty: {
    chat: 'Your questions will be listed here.',
    work: 'Jobs you hand over will be listed here.',
    code: 'Chats about code will be listed here.'
  },
  palette: {
    placeholder: 'Search chats, pages and settings',
    recent: 'Recent chats',
    chats: 'Chats',
    more: (count: number) => `Show ${count} more chats`,
    searching: 'Searching older chats…'
  }
}

const ko: typeof en = {
  activity: '진행 현황',
  agent: '에이전트',
  browser: '브라우저',
  projects: '프로젝트',
  switcher: '화면 선택',
  running: '진행 중',
  waiting: '답을 기다려요',
  starters: '시작해 보기',
  greeting: { morning: '좋은 아침이에요', afternoon: '좋은 오후예요', evening: '좋은 저녁이에요', night: '늦은 밤이네요' },
  names: { chat: '채팅', work: '작업', code: '코드' },
  about: {
    chat: '묻고 답하고 글을 써요. 도구를 적게 불러와서 답이 빨리 시작돼요.',
    work: '파일, 웹, 에이전트 컴퓨터를 써서 일을 맡아 해요.',
    code: '고른 폴더에서 코드를 읽고, 고치고, 확인해요.'
  },
  empty: {
    chat: '나눈 대화가 여기에 모여요.',
    work: '맡긴 일이 여기에 모여요.',
    code: '코드 대화가 여기에 모여요.'
  },
  palette: {
    placeholder: '대화, 화면, 설정 검색',
    recent: '최근 대화',
    chats: '대화',
    more: count => `대화 ${count}개 더 보기`,
    searching: '지난 대화를 찾고 있어요…'
  }
}

export type ModeCopy = typeof en

export const modeCopy = (locale: string): ModeCopy => (locale.startsWith('ko') ? ko : en)

export const useModeCopy = (): ModeCopy => modeCopy(useI18n().locale)
