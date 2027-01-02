import type { SessionMode } from '@/store/session-mode'

export interface Starter {
  icon: string
  label: string
  /** The whole request; what the person has to fill in stands in [brackets]. */
  prompt: string
}

const en: Record<SessionMode, readonly Starter[]> = {
  chat: [
    {
      icon: 'graph-line',
      label: 'See a function as a graph',
      prompt: 'Draw the graph of y = [x² − 4x + 3]. Mark the vertex and the x-intercepts, and explain how to find them.'
    },
    {
      icon: 'lightbulb',
      label: 'Understand a hard idea',
      prompt: 'Explain [idea] to someone new to it. Include one drawing and an example from everyday life.'
    },
    {
      icon: 'list-ordered',
      label: 'Solve a problem step by step',
      prompt: 'Solve this problem step by step, and say why each step works.\n\n[problem]'
    },
    {
      icon: 'edit',
      label: 'Polish my writing',
      prompt: 'Polish the text below without changing its meaning. Then list briefly what you changed and why.\n\n[text]'
    }
  ],
  work: [
    {
      icon: 'globe',
      label: 'Research and write a report',
      prompt:
        'Research [topic] on the web, compare at least five reliable sources, and write a report with sources as a Word file.'
    },
    {
      icon: 'device-desktop',
      label: 'Look something up on a site',
      prompt: 'In the browser on your own computer, open [site address], find [what to find], and sum it up with a screenshot.'
    },
    {
      icon: 'graph',
      label: 'Analyse a data file',
      prompt:
        'Analyse the data in [file]. Show the three most notable findings with charts, and save the result as a new Excel file.'
    },
    {
      icon: 'folder',
      label: 'Tidy up a folder',
      prompt: 'Look through the files in [folder] and show me a plan for tidying them. Move nothing until I agree.'
    }
  ],
  code: [
    {
      icon: 'bug',
      label: 'Fix a bug',
      prompt: 'Find the cause of this problem and fix it. Then run the code or its tests to check.\n\n[error message or symptom]'
    },
    {
      icon: 'folder-opened',
      label: 'Explain this folder',
      prompt:
        'Read the code in this folder and explain what the program does, how the main files fit together and how to run it. Do not change any files.'
    },
    {
      icon: 'beaker',
      label: 'Write tests',
      prompt: 'Write tests for [file or feature] in the style this project already uses, run them, and tell me the result.'
    },
    {
      icon: 'browser',
      label: 'Build a small page',
      prompt: 'Build a web page that [does what] as a single HTML file. It should open without installing anything and work on a phone.'
    }
  ]
}

const ko: typeof en = {
  chat: [
    {
      icon: 'graph-line',
      label: '함수를 그래프로 보기',
      prompt: 'y = [x² − 4x + 3]의 그래프를 그려 주세요. 꼭짓점과 x절편을 표시하고 구하는 방법도 설명해 주세요.'
    },
    {
      icon: 'lightbulb',
      label: '어려운 개념 이해하기',
      prompt: '[개념]을 처음 배우는 사람에게 설명해 주세요. 그림 하나와 생활 속 예시를 넣어 주세요.'
    },
    {
      icon: 'list-ordered',
      label: '문제를 단계별로 풀기',
      prompt: '아래 문제를 단계별로 풀고, 각 단계에서 왜 그렇게 하는지 알려 주세요.\n\n[문제]'
    },
    {
      icon: 'edit',
      label: '글 다듬기',
      prompt: '아래 글을 뜻은 그대로 두고 자연스럽게 다듬어 주세요. 바꾼 곳과 이유도 짧게 알려 주세요.\n\n[글]'
    }
  ],
  work: [
    {
      icon: 'globe',
      label: '조사해서 보고서 쓰기',
      prompt: '[주제]를 웹에서 조사해 주세요. 믿을 만한 자료를 5개 이상 비교하고, 출처를 단 보고서를 Word 파일로 만들어 주세요.'
    },
    {
      icon: 'device-desktop',
      label: '사이트에서 찾아보기',
      prompt: '에이전트 컴퓨터의 브라우저로 [사이트 주소]에 들어가서 [찾을 내용]을 확인하고, 화면과 함께 정리해 주세요.'
    },
    {
      icon: 'graph',
      label: '데이터 파일 분석하기',
      prompt: '[파일]의 데이터를 분석해 주세요. 눈에 띄는 점 세 가지를 차트로 보여 주고, 결과를 새 엑셀 파일로 저장해 주세요.'
    },
    {
      icon: 'folder',
      label: '폴더 정리하기',
      prompt: '[폴더 경로]의 파일을 살펴보고 정리 계획을 먼저 보여 주세요. 제가 좋다고 하기 전에는 아무것도 옮기지 마세요.'
    }
  ],
  code: [
    {
      icon: 'bug',
      label: '버그 고치기',
      prompt: '아래 문제의 원인을 찾아 고쳐 주세요. 고친 뒤에는 실행하거나 테스트해서 확인해 주세요.\n\n[오류 메시지나 증상]'
    },
    {
      icon: 'folder-opened',
      label: '폴더 설명 듣기',
      prompt:
        '이 폴더의 코드를 읽고 무엇을 하는 프로그램인지, 주요 파일이 어떻게 이어지는지, 어떻게 실행하는지 설명해 주세요. 파일은 고치지 마세요.'
    },
    {
      icon: 'beaker',
      label: '테스트 쓰기',
      prompt: '[파일이나 기능]의 테스트를 이 프로젝트가 쓰던 방식대로 작성하고, 돌려 본 결과를 알려 주세요.'
    },
    {
      icon: 'browser',
      label: '작은 웹 페이지 만들기',
      prompt: '[어떤 일을 하는] 웹 페이지를 HTML 파일 하나로 만들어 주세요. 설치 없이 열리고 휴대폰에서도 잘 보여야 해요.'
    }
  ]
}

export const startersFor = (mode: SessionMode, locale: string): readonly Starter[] =>
  (locale.startsWith('ko') ? ko : en)[mode]

/** Selects the first [blank] of the text in `editor`, so that typing replaces it. False without one. */
export function selectFirstBlank(editor: HTMLElement): boolean {
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT)

  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const match = /\[[^[\]]+\]/.exec(node.nodeValue ?? '')

    if (match) {
      const range = document.createRange()
      range.setStart(node, match.index)
      range.setEnd(node, match.index + match[0].length)
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)

      return true
    }
  }

  return false
}
