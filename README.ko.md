# Dianoia

[English](README.md)

내 PC에서 도는 AI 에이전트를 위한 단정한 데스크톱 앱입니다. Nous Research의
[Hermes Agent](https://github.com/NousResearch/hermes-agent)(MIT)를 고쳐 만들었습니다.

개인이 만든 비공식 프로젝트이며, Nous Research가 만들거나 지원하거나 보증하지 않습니다.

![답변 안에서 슬라이더로 움직이는 수식 그래프](docs/dianoia/images/formula.png)

## 달라진 점

**그림으로 답하기**
- 선·영역·막대·원·산점도 그래프를 답변 안에 바로 그립니다. 값 읽기, 표로 보기, PNG·CSV 저장이 됩니다. 수식은 슬라이더로
  움직여 볼 수 있습니다.
- 시뮬레이션이나 단계별 설명처럼 눌러 보는 화면이 대화 안에서 움직입니다. 인터넷과 앱에 닿지 못하는 격리된 칸에서
  실행되고, 오류가 나면 알려 주고 고쳐 달라고 할 수 있습니다.

**파일**
- 답변마다 바뀐 파일을 보여 줍니다. 열기, 하나씩 또는 모두 받기, 되돌리기와 다시 적용이 됩니다. 터미널 명령이 바꾼 파일은
  되돌리기에 들어가지 않습니다.
- PDF 뷰어: 쪽 목록, 확대, 찾기, 글자 선택
- 마크다운 뷰어: 목차

**에이전트 작업**
- 작업 현황판: 답이 필요한 일, 진행 중, 끝난 일을 한곳에서 봅니다.
- 단계 표시: 일하는 중에 단계를 건너뛰거나 고칩니다.
- 명령을 돌리는 샌드박스, 에이전트 전용 브라우저, 승인 규칙. 샌드박스는 작은 가상 머신이며 Windows에서만 됩니다.

**화면과 시작 속도**
- 두 줄이던 사이드바를 하나로 합치고 세부 기능은 설정으로 옮겼습니다. 밝은 화면과 어두운 화면, 한국어와 영어를 지원합니다.
- 시험한 PC에서 서버 준비 시간은 16.0초에서 8.4초로, 메모리는 약 900MB에서 540MB로 줄었습니다. Windows 11 PC 한 대에서
  몇 번 잰 값입니다.

| | |
|---|---|
| ![답변 속 그래프](docs/dianoia/images/chart.png) | ![눌러 보는 설명](docs/dianoia/images/visual.png) |
| ![PDF 뷰어](docs/dianoia/images/pdf.png) | ![답변이 만든 파일과 마크다운 뷰어](docs/dianoia/images/files.png) |
| ![첫 화면](docs/dianoia/images/home.png) | |

그림 속 숫자와 문서는 모두 지어낸 예시입니다.

## 저장소 구성

첫 커밋은 `.github` 폴더를 뺀 Hermes Agent `364f6582` 원본이고, 둘째 커밋이 바꾼 내용입니다. 기존 자료가 그대로 열리도록
`hermes` 명령, `~/.hermes` 폴더 같은 내부 이름은 바꾸지 않았습니다. 원본 설명은 [README.hermes.md](README.hermes.md)에
있습니다.

Dianoia 언어 모델과 지식베이스는 **들어 있지 않습니다.** `llama-server`처럼 OpenAI 호환 서버라면 설정에서 주소를 넣어 쓸 수
있습니다.

## 빌드

도구 준비는 [CONTRIBUTING.md](CONTRIBUTING.md)를 따르고, 저장소 맨 위 폴더에서 실행합니다.

```
pnpm install --frozen-lockfile
cd apps/desktop
pnpm run dev      # 개발용
pnpm run pack     # 설치 없이 쓰는 앱
```

저희는 Windows 11에서 설치된 Hermes Agent 앱 위에 빌드 결과를 덮어 쓰고 있습니다. 이 변경을 넣은 전체 설치 파일 빌드와
macOS·Linux는 시험하지 않았고, 바로 받는 설치 파일도 없습니다.

선택 사항:
- 한국어 화면: `extras/ko/ko.desktop.yaml`을 Hermes 폴더의 `locales`에 넣고 한국어를 고릅니다.
- 지식 지도: Dianoia가 따로 설치되어 있으면 `DIANOIA_HOME`을 정하거나 Hermes 폴더의 `dianoia-home.txt`에 그 폴더를 적습니다.
  없으면 메뉴에 나타나지 않습니다.

## 라이선스

MIT입니다. [LICENSE](LICENSE)를 보세요. 다른 곳에서 가져온 부분은 각자의 라이선스를 따릅니다:
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). 배포판을 만들 때 Nous Research의 Google 로그인 정보는 쓸 수 없으니 직접 등록해야
합니다([NOTICE](NOTICE)). Hermes Agent와 Nous Research의 이름과 그림은 각 소유자의 것입니다.
