import { getRuntimeI18nLocale } from '@/i18n/runtime'
import { isOwnBuild } from '@/lib/brand'

import { compactPreview } from './format'

type Words = Record<string, string>

// What one step of the agent's hands is called: on its own computer, in the user's apps, and among its tools.
const KO: Record<'desktop' | 'more' | 'sandbox', Words> = {
  desktop: {
    check: '선택하기', clear: '비우기', click: '누르기', close_app: '앱 닫기', collapse: '접기', double_click: '두 번 누르기', expand: '펼치기', find: '화면에서 찾기', focus: '입력란 고르기',
    focus_window: '창 앞으로 가져오기', get: '값 읽기', is: '상태 확인', launch: '앱 열기', list_apps: '앱 목록 보기', list_surfaces: '화면 구성 보기', list_windows: '창 목록 보기',
    maximize: '창 키우기', minimize: '창 내리기', press: '키 누르기', restore: '창 되돌리기', right_click: '오른쪽 누르기', screenshot: '창 보기', scroll: '스크롤',
    scroll_to: '보이는 곳으로 옮기기', select: '목록에서 고르기', set_value: '값 넣기', snapshot: '버튼과 입력란 읽기', toggle: '켜고 끄기', type: '입력', uncheck: '선택 풀기'
  },
  more: { browser_handoff: '화면 넘기기', computer_use: '내 화면 조작', tool_describe: '도구 사용법 읽기', tool_search: '쓸 도구 찾기' },
  sandbox: {
    click: '누르기', double_click: '두 번 누르기', drag: '끌어 옮기기', exec: '명령 실행', get: '파일 가져오기', key: '키 누르기', launch: '프로그램 열기', move: '가리키기',
    put: '파일 보내기', right_click: '오른쪽 누르기', screenshot: '화면 보기', scroll: '스크롤', type: '입력', windows: '창 목록 보기'
  }
}

const EN: typeof KO = {
  desktop: {
    check: 'Check a box', clear: 'Clear a field', click: 'Click', close_app: 'Close the app', collapse: 'Collapse', double_click: 'Double-click', expand: 'Expand', find: 'Find on the screen', focus: 'Go to a field',
    focus_window: 'Bring the window forward', get: 'Read a value', is: 'Check a state', launch: 'Open an app', list_apps: 'List the apps', list_surfaces: 'List the surfaces', list_windows: 'List the windows',
    maximize: 'Maximise the window', minimize: 'Minimise the window', press: 'Press a key', restore: 'Restore the window', right_click: 'Right-click', screenshot: 'Look at the window', scroll: 'Scroll',
    scroll_to: 'Scroll into view', select: 'Choose from a list', set_value: 'Fill in a value', snapshot: 'Read the buttons and fields', toggle: 'Switch on or off', type: 'Type', uncheck: 'Clear a box'
  },
  more: { browser_handoff: 'Hand the screen over', computer_use: 'Use my screen', tool_describe: 'Read how a tool works', tool_search: 'Look for a tool' },
  sandbox: {
    click: 'Click', double_click: 'Double-click', drag: 'Drag', exec: 'Run a command', get: 'Bring a file over', key: 'Press a key', launch: 'Open a program', move: 'Point',
    put: 'Send a file', right_click: 'Right-click', screenshot: 'Look at the screen', scroll: 'Scroll', type: 'Type', windows: 'List the windows'
  }
}

/** Null where the tool has a name of its own. Never what is typed. */
export function agentStepTitle(tool: string, args: Record<string, unknown>): null | string {
  if (!isOwnBuild()) {
    return null
  }

  const words = getRuntimeI18nLocale() === 'ko' ? KO : EN

  if (tool in words.more) {
    return words.more[tool]!
  }

  if (tool !== 'sandbox' && tool !== 'desktop') {
    return null
  }

  const action = typeof args.action === 'string' ? args.action : ''
  const name = words[tool][action]

  if (!name) {
    return null
  }

  const what = tool === 'sandbox' ? { exec: args.cmd, get: args.path, launch: args.cmd, put: args.local_path }[action] : { close_app: args.app, launch: args.app }[action]
  // Of a script the first line that says something.
  const line = typeof what === 'string' ? what.split('\n').find(part => part.trim() && !part.trim().startsWith('#')) : undefined

  return line ? `${name} · ${compactPreview(line, 72)}` : name
}
