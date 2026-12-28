import { getRuntimeI18nLocale } from '@/i18n/runtime'

const KO: Record<string, string> = {
  back: '뒤로 가기', click: '클릭', close_popup: '팝업 닫기', dialog: '알림창에 답하기', double_click: '두 번 클릭', drag: '끌어 옮기기',
  fill_form: '양식 입력', hover: '가리키기', key: '키 누르기', look: '화면 보기', open: '페이지 열기', read: '페이지 읽기',
  right_click: '오른쪽 클릭', screenshot: '화면 찍기', scroll: '스크롤', select: '목록에서 고르기', type: '입력', wait: '기다리기'
}

const EN: Record<string, string> = {
  back: 'Go back', click: 'Click', close_popup: 'Close popups', dialog: 'Answer a message', double_click: 'Double-click', drag: 'Drag',
  fill_form: 'Fill in a form', hover: 'Point', key: 'Press a key', look: 'Look at the page', open: 'Open a page', read: 'Read the page',
  right_click: 'Right-click', screenshot: 'Take a picture', scroll: 'Scroll', select: 'Choose from a list', type: 'Type', wait: 'Wait'
}

/** A browser_act step the model left without words of its own. Never what it types. */
export function browserActTitle(args: Record<string, unknown>): string {
  const action = typeof args.action === 'string' ? args.action : ''
  const name = (getRuntimeI18nLocale() === 'ko' ? KO : EN)[action] ?? ''

  if (action !== 'open' || typeof args.url !== 'string') {
    return name
  }

  try {
    return `${name} · ${new URL(args.url).hostname.replace(/^www\./, '')}`
  } catch {
    return name
  }
}
