// Korean for the few English literals the app (and its connector registry) renders without going through the i18n
// catalogs. Exact-match only: a text node, placeholder, title or aria-label that equals a key below is swapped while
// the display language is Korean. Anything not listed is left alone, so adding a line here is always safe.
import { $requestedLocale, getRuntimeI18nLocale, subscribeRuntimeI18nLocale } from '@/i18n/runtime'

import { brandText } from './brand'

const DICT: Record<string, string> = {
  // settings
  'How hard the main model thinks before responding.': '주 모델이 답하기 전에 얼마나 깊이 생각할지 정합니다.',
  'More model settings': '추가 모델 설정',
  'Specialized models for background tasks, delegation, and synthesis.': '백그라운드 작업·위임·종합에 쓰는 전용 모델입니다.',
  'Vision, compression, web extraction, and background tasks': '이미지 이해, 압축, 웹 추출, 백그라운드 작업',
  'Model, provider, and routing rules for delegated subagents': '위임된 하위 에이전트의 모델·제공업체·라우팅 규칙',
  'Combine multiple reference models and an aggregator preset': '여러 참조 모델과 종합 프리셋을 함께 사용',
  'Inherits main': '주 모델 따름',
  'More settings': '추가 설정',
  'Additional workspace-wide tools and plugin configuration.': '작업 공간 전체에 적용되는 도구와 플러그인 설정입니다.',
  'Back up or transfer your Hermes setup and agents': 'Hermes 설정과 에이전트를 백업하거나 옮깁니다',
  'Tool credentials, provider keys, and custom environment variables': '도구 자격 증명, 제공업체 키, 사용자 환경 변수',
  'Configure installed desktop and agent plugins': '설치된 데스크톱·에이전트 플러그인 설정',
  'This device': '이 컴퓨터',
  // side panel
  'Files from this chat show up here': '이 대화에서 만든 파일이 여기에 모입니다',
  Routines: '예약 작업',
  Overview: '개요',
  Market: '마켓',
  Ready: '준비됨',
  Working: '작업 중',
  Thinking: '생각 중',
  Offline: '연결 안 됨',
  'Still working': '계속 작업 중',
  'Needs you': '답이 필요해요',
  'Running in background': '백그라운드 실행 중',
  'Two-note comfort': '두 음 안정',
  'To uninstall, go to Windows Settings → Apps → Installed apps.': '제거하려면 Windows 설정 → 앱 → 설치된 앱으로 이동하세요.',
  // market: this build's own plugin
  'Agent Center': '에이전트 센터',
  'Watch and take over the agent browser, approval rules, background activity, plans and deep research.':
    '에이전트의 브라우저를 지켜보고 넘겨받고, 권한 규칙·백그라운드 작업·계획·심층 조사를 한곳에서 관리합니다.',
  // agents page
  'Your agents': '내 에이전트',
  'All agents': '모든 에이전트',
  'AI accounts & keys': 'AI 계정 및 키',
  'Shared by all your agents. Managed in Settings.': '모든 에이전트가 함께 씁니다. 설정에서 관리합니다.',
  'Open in Settings': '설정에서 열기',
  // composer placeholders (string lists in the catalog, which a language pack cannot translate)
  'What are we building?': '무엇을 만들어 볼까요?',
  "What's on your mind?": '무슨 생각을 하고 계세요?',
  'Describe what you need': '필요한 것을 설명해 주세요',
  'What should we tackle?': '무엇부터 해결할까요?',
  'Ask anything': '무엇이든 물어보세요',
  'Start with a goal': '목표부터 적어 보세요',
  'Send a follow-up': '이어서 보내기',
  'Add more context': '맥락 더하기',
  'Refine the request': '요청 다듬기',
  "What's next?": '다음은 무엇인가요?',
  'Keep it going': '계속 이어가기',
  'Push it further': '더 밀어붙이기',
  'Adjust or continue': '조정하거나 이어가기',
  // crash notice (shown before the language pack arrives)
  "Hermes didn't close normally last time": '지난번에 Hermes가 정상적으로 종료되지 않았습니다',
  'Hermes last stopped without a normal quit — for example a crash, a force-quit, the system ending it when memory ran low, or the computer shutting down. Chats saved before then are kept; a reply that was still in progress may be incomplete.':
    'Hermes가 정상 종료 없이 멈췄습니다(충돌, 강제 종료, 메모리 부족, PC 종료 등). 그전에 저장된 대화는 유지되며, 진행 중이던 답변은 불완전할 수 있습니다.',
  'Open logs': '로그 열기',
  'Get help': '도움받기',
  // window controls and chrome
  'Collapse sidebar': '사이드바 접기',
  'Resize or collapse sidebar': '사이드바 크기 조절 또는 접기',
  'New session': '새 세션',
  'Minimize window': '창 최소화',
  'Maximize window': '창 최대화',
  'Close window': '창 닫기',
  Suggestions: '추천',
  // connectors
  'Read, search, draft, and send email': '메일 읽기·검색·초안 작성·발송',
  'Read your schedule and create or change events': '일정 확인, 일정 만들기·변경',
  'Find, read, and organise files': '파일 찾기·읽기·정리',
  'Read, write, and edit documents': '문서 읽기·작성·편집',
  'Read and edit spreadsheets': '스프레드시트 읽기·편집',
  'Create, read, and edit presentations': '프레젠테이션 만들기·읽기·편집',
  'Manage zones, DNS, Workers, and storage': '영역, DNS, Workers, 스토리지 관리',
  'Manage projects and deployments, and read logs': '프로젝트·배포 관리와 로그 확인',
  'Manage projects, databases, and functions': '프로젝트, 데이터베이스, 함수 관리',
  'Search, read, and edit pages and databases': '페이지·데이터베이스 검색·읽기·편집',
  'Manage Postgres projects and branches, and run SQL': 'Postgres 프로젝트·브랜치 관리와 SQL 실행',
  'Manage projects, services, and deployments': '프로젝트, 서비스, 배포 관리',
  'Manage SQLite databases and groups': 'SQLite 데이터베이스와 그룹 관리',
  'Send and manage transactional email': '트랜잭션 메일 발송·관리',
  'Investigate issues, events, and releases': '이슈, 이벤트, 릴리스 조사',
  'Investigate monitors, incidents, and logs': '모니터, 장애, 로그 조사',
  'Read and edit bases, tables, and records': '베이스, 테이블, 레코드 읽기·편집',
  'Search, read, and write wiki pages': '위키 페이지 검색·읽기·작성',
  'Find, read, and manage files and folders': '파일과 폴더 찾기·읽기·관리',
  'Create, send, and track documents': '문서 작성·발송·추적',
  'Post and moderate in a server as a bot': '봇으로 서버에 글 작성·관리',
  'Read and post messages, and search channels': '메시지 읽기·작성, 채널 검색',
  'Find, create, and edit designs': '디자인 찾기·만들기·편집',
  'Read and manage customers, products, and payments': '고객, 상품, 결제 읽기·관리',
  'Manage products, orders, and customers': '상품, 주문, 고객 관리',
  'Send email and manage lists and templates': '메일 발송과 목록·템플릿 관리',
  'Research keywords, domains, and competitors': '키워드, 도메인, 경쟁사 조사',
  'Query product analytics and feature flags': '제품 분석과 기능 플래그 조회',
  'Run questions and read dashboards': '질문 실행과 대시보드 확인'
}

const PATTERNS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^Use (.+) through (?:Hermes|Dianoia)$/, m => brandText(`Hermes에서 ${m[1]} 사용`)],
  // Composer placeholders are functions in the catalog, which a language pack cannot translate.
  [/^Ask (.+) anything$/, m => `${m[1]}에게 무엇이든 물어보세요`],
  [/^Make a routine with (.+)$/, m => `${m[1]}에게 반복할 일을 맡겨 보세요`],
  [/^Give (.+) a task$/, m => `${m[1]}에게 작업을 맡기세요`],
  [/^Automate something with (.+)$/, m => `${m[1]}(으)로 자동화하기`]
]

// The sources render with this build's product name, so the lookup carries it on both sides.
let lookup: null | Record<string, string> = null

const branded = () =>
  (lookup ??= { ...DICT, ...Object.fromEntries(Object.entries(DICT).map(([en, ko]) => [brandText(en), brandText(ko)])) })

const ATTRS = ['placeholder', 'data-placeholder', 'title', 'aria-label']

function translate(text: string): null | string {
  const t = text.trim()

  if (t.length < 4) {
    return null
  }

  // Mixed Korean/English labels such as "기본 · This device": swap the known English words only.
  if (/[가-힣]/.test(t)) {
    return t.includes('This device') ? text.replace('This device', '이 컴퓨터') : null
  }

  const hit = branded()[t] ?? PATTERNS.map(([re, fn]) => (re.test(t) ? fn(t.match(re) as RegExpMatchArray) : null)).find(Boolean)

  if (hit) {
    return text.replace(t, hit)
  }

  return t.includes('This device') ? text.replace('This device', '이 컴퓨터') : null
}

function fixNode(node: Node) {
  if (node.nodeType === Node.TEXT_NODE) {
    if (node.parentElement?.closest('pre,code,textarea,[contenteditable=true]')) {
      return
    }

    const out = translate(node.textContent ?? '')

    if (out !== null) {
      node.textContent = out
    }

    return
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return
  }

  const el = node as Element
  // An editor's own placeholder is chrome, not content: translate it, but never what is typed inside.
  const inEditor = el.closest('pre,code,textarea,[contenteditable=true]') !== null

  for (const a of ATTRS) {
    if (inEditor && a !== 'placeholder' && a !== 'data-placeholder') {
      continue
    }

    const v = el.getAttribute(a)
    const out = v ? translate(v) : null

    if (out !== null) {
      el.setAttribute(a, out)
    }
  }

  el.childNodes.forEach(fixNode)
}

const isKorean = () => /^ko/i.test($requestedLocale.get() ?? '') || /^ko/i.test(getRuntimeI18nLocale())

/** A whole UI phrase in Korean when the display language is Korean and a line above knows it. For text
 *  a component splits before it reaches the DOM (the composer's word-by-word placeholder). */
export function koreanLiteral(text: string): string {
  return isKorean() ? (translate(text) ?? text) : text
}

/** Start translating leftover English literals while the display language is Korean. */
export function installKoreanLiterals(): void {
  let queued = false
  const pending = new Set<Node>()

  const flush = () => {
    queued = false

    document.documentElement.toggleAttribute('data-ko', isKorean())

    if (!isKorean()) {
      pending.clear()

      return
    }

    observer.disconnect()
    pending.forEach(n => n.isConnected && fixNode(n))
    pending.clear()
    observer.observe(document.body, { attributeFilter: ATTRS, attributes: true, characterData: true, childList: true, subtree: true })
  }

  const queue = (n: Node) => {
    pending.add(n)

    if (!queued) {
      queued = true
      requestAnimationFrame(flush)
    }
  }

  const observer = new MutationObserver(records => {
    for (const r of records) {
      if (r.type === 'childList') {
        r.addedNodes.forEach(queue)
      } else {
        queue(r.target)
      }
    }
  })

  observer.observe(document.body, { attributeFilter: ATTRS, attributes: true, characterData: true, childList: true, subtree: true })
  subscribeRuntimeI18nLocale(() => queue(document.body))
  $requestedLocale.listen(() => queue(document.body))
  queue(document.body)
}
