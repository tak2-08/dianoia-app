import { useI18n } from '@/i18n'

const en = {
  all: 'All sources',
  another: 'Also found',
  cited: 'Used in the answer',
  close: 'Close',
  imageFailed: (name: string) => `Couldn't load ${name}.`,
  imageOpen: 'Open image',
  inApp: 'Open in the app browser',
  matched: 'Matched by the app: this page says much the same.',
  more: (n: number) => `+${n}`,
  next: 'Next source',
  open: 'Open page',
  picture: 'Picture from',
  pictures: 'Pictures from the pages found',
  previous: 'Previous source',
  read: (n: number) => (n === 1 ? 'Read 1 page' : `Read ${n} pages`),
  reading: 'Reading pages…',
  searched: 'Searched the web',
  searching: 'Searching the web…',
  showLess: 'Less',
  sites: (n: number) => (n === 1 ? '1 result' : `${n} results`),
  source: 'Source',
  sources: (n: number) => (n === 1 ? '1 source' : `${n} sources`)
}

const ko: typeof en = {
  all: '출처 모두 보기',
  another: '함께 찾은 페이지',
  cited: '답변에 쓴 출처',
  close: '닫기',
  imageFailed: name => `${name} 이미지를 불러오지 못했어요.`,
  imageOpen: '이미지 열기',
  inApp: '앱 브라우저에서 열기',
  matched: '앱이 답변과 내용을 맞춰 찾은 페이지예요.',
  more: n => `+${n}`,
  next: '다음 출처',
  open: '페이지 열기',
  picture: '이미지 출처',
  pictures: '찾은 페이지의 사진',
  previous: '이전 출처',
  read: n => `페이지 ${n}개 읽음`,
  reading: '페이지 읽는 중…',
  searched: '웹 검색',
  searching: '웹 검색 중…',
  showLess: '접기',
  sites: n => `결과 ${n}개`,
  source: '출처',
  sources: n => `출처 ${n}개`
}

export const useSourceCopy = () => {
  const { locale } = useI18n()

  return { copy: locale === 'ko' ? ko : en, locale }
}
