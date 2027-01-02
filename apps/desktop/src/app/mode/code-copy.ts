import { useI18n } from '@/i18n'

const en = {
  tools: 'Coding tools',
  changes: 'Changes',
  changesCount: (n: number) => (n === 1 ? '1 file changed' : `${n} files changed`),
  files: 'Files',
  terminal: 'Terminal',
  preview: 'Preview',
  needsFolder: 'Choose a folder first',
  planFirst: 'Plan first',
  planHint: 'Writes a plan and waits for your go-ahead. Applies to the next message only.',
  planGo: 'Go ahead with this plan',
  planOpen: 'View plan',
  planNext: 'Nothing is changed until you say so. To adjust the plan, just write what should be different.',
  planMessage: (path: string) =>
    path
      ? `The plan in ${path} is approved. Carry it out step by step, check each step, and summarize the changes at the end. Ask before doing anything outside the plan.`
      : 'The plan above is approved. Carry it out step by step, check each step, and summarize the changes at the end. Ask before doing anything outside the plan.',
  continueIn: 'Continue as',
  toWork: 'Continue as work',
  toCode: 'Continue as code',
  toWorkHint: 'With files, the browser and apps',
  toCodeHint: 'With coding tools in a folder',
  continuing: 'Moving…',
  notGit: 'This folder is not tracked by git. Files an answer changed are listed under that answer.',
  viewChanges: 'View changes',
  viewChangesOf: (name: string) => `View changes: ${name}`
}

const ko: typeof en = {
  tools: '코딩 도구',
  changes: '변경 사항',
  changesCount: n => `파일 ${n}개 변경`,
  files: '파일',
  terminal: '터미널',
  preview: '미리보기',
  needsFolder: '먼저 폴더를 골라 주세요',
  planFirst: '계획 먼저',
  planHint: '계획을 쓰고 승인을 기다려요. 다음 메시지에만 적용돼요.',
  planGo: '이대로 진행',
  planOpen: '계획 보기',
  planNext: '승인하기 전에는 아무것도 바꾸지 않아요. 고칠 점이 있으면 그대로 적어 보내세요.',
  planMessage: path =>
    `${path ? `${path} 계획` : '위 계획'}대로 진행해 주세요. 단계마다 확인하고, 끝나면 바뀐 내용을 요약해 주세요. 계획에 없는 일은 먼저 물어봐 주세요.`,
  continueIn: '이어가기',
  toWork: '작업으로 이어가기',
  toCode: '코드로 이어가기',
  toWorkHint: '파일, 브라우저, 앱까지 써요',
  toCodeHint: '폴더에서 코딩 도구를 써요',
  continuing: '옮기는 중…',
  notGit: 'git으로 관리하지 않는 폴더예요. 답변이 바꾼 파일은 그 답변 아래에 나와요.',
  viewChanges: '변경 내용 보기',
  viewChangesOf: name => `변경 내용 보기: ${name}`
}

export const codeCopy = (locale: string): typeof en => (locale.startsWith('ko') ? ko : en)

export const useCodeCopy = (): typeof en => codeCopy(useI18n().locale)
