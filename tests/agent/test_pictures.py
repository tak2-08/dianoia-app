"""Which questions carry an example of the drawing that answers them, and what the two switches take away."""

import json
import re
from pathlib import Path

import pytest

from agent import pictures

ASKS = {
    "y = a·sin(bx) 에서 a와 b가 그래프를 어떻게 바꾸는지 움직여 보고 싶어": "function",
    "y = x² - 4x + 3 그래프를 그리고 근과 꼭짓점을 표시해 줘": "function",
    "원 x²+y²=25와 직선 y=x+1이 만나는 점을 그래프로 보여줘": "equation",
    "세 변이 3, 4, 5인 직각삼각형을 그리고 넓이와 각도를 보여줘": "triangle",
    "원기둥의 반지름과 높이를 바꾸면 부피가 어떻게 변하는지 움직여 보고 싶어": "cylinder",
    "단위원에서 각도를 움직이면 sin, cos 값이 어떻게 변하는지 보여줘": "unitcircle",
    "y = x²의 0부터 2까지 정적분 넓이를 그림으로 설명해 줘": "integral",
    "y = x³ - 3x에서 접선의 기울기가 점에 따라 어떻게 바뀌는지 움직여 볼래": "tangent",
    "태양계 행성 여덟 개의 지름과 거리를 정렬해 볼 수 있는 표로 정리해 줘": "table",
    "전기차와 하이브리드차를 비교해 줘. 한눈에 보이게": "compare",
    "조선 시대 주요 사건 5개를 연표로 보여줘": "timeline",
    "물의 순환 과정을 그림으로 보여줘": "cycle",
    "버블 정렬이 동작하는 모습을 한 단계씩 보여줘": "sort",
    "포물선 운동에서 각도와 속도를 바꾸며 궤적을 보고 싶어": "projectile",
    "옴의 법칙에서 전압과 저항을 바꾸면 전류가 어떻게 되는지 직접 바꿔 보고 싶어": "calc",
    "재택근무의 장점과 단점을 보기 좋게 정리해 줘": "proscons",
    "분수 1/2, 1/3, 3/4의 크기를 그림으로 비교해 줘": "fraction",
    "쇼핑몰에서 주문부터 배송까지 과정을 흐름도로 그려 줘": "flow",
    "라면 끓이는 순서를 그림으로 보여줘": "steps",
    "월급 300만원을 식비 60, 주거 90으로 나눈 비율을 보여줘": "pie",
    "2020년부터 매출 추이를 선 그래프로 보여줘": "line",
    "z = sin(x)·cos(y) 곡면을 입체로 보여줘": "surface",
    "Show the population as a bar chart": "bar",
    "Compare tea and coffee": "compare",
    "Make a quiz about capitals": "quiz",
}


@pytest.mark.parametrize("text, wanted", ASKS.items())
def test_a_picture_question_carries_its_example(text, wanted):
    assert pictures.kind_for(text).type == wanted
    note = pictures.note(text)
    assert note.startswith("[Note") and note.endswith("]") and note.count("```") == 2


@pytest.mark.parametrize("text", [
    "안녕", "한강의 길이는?", "log 폴더를 정리해 줘", "매출 그래프를 엑셀 파일로 만들어 줘", "matplotlib으로 그래프 그리는 코드 짜 줘",
    "시뮬레이션 게임 만들어 줘", "그래프 " + "x" * 2000, "삼각형이 영어로 뭐야?", "오늘 할 일 알려 줘", "What is the capital of France?", "이 함수 왜 안 돼?",
])
def test_other_questions_are_left_alone(text):
    assert pictures.note(text) == ""


# Ordinary messages that share a word with some drawing. A small model given an example here copies it instead of helping.
ORDINARY = """
올해 목표를 세워줘
내일 발표를 준비해야 하는데 도와줘
발표로 긴장돼서 잠이 안 와
부산 가는 기차표를 예매해 줘
비행기 표를 취소하고 싶어
투표를 해야 하는데 누구를 뽑지
회사 대표를 만나서 무슨 말을 할까
다이어트를 목표로 운동 계획 짜줘
좌표를 알려 줘
이 글을 가운데로 정렬해 줘
메일을 날짜순으로 정렬해 줘
할 일을 목록으로 적어 줘
시험 대비 공부 계획 세워줘
작년 대비 물가가 얼마나 올랐어?
노후 대비 어떻게 해야 해?
장마 대비 점검할 것 알려줘
텐서플로우 설치가 안 돼
사진자료 어디서 구해?
어제 나눈 대화 정리해 줘
우리가 나눈 얘기 다시 보여줘
삼성 공식 사이트 보여줘
공식 문서 찾아서 보여줘
BTS 공식 유튜브 채널 보여줘
오늘 환율 보여줘
오늘 회의 내용 정리해 줘
이 메일을 영어로 바꿔 줘
이 과정에서 생긴 문제를 정리해 줘
환불 방법 정리해 줘
이 문장을 존댓말로 바꿔줘
맛집 순위 보여줘
파이썬 함수 이름 바꿔 줘
이 함수가 뭐 하는지 이해하기 쉽게 설명해 줘
리액트에서 상태 관리 방법 정리해 줘
세대 차이 때문에 부모님이랑 싸웠어
시차이 얼마나 나?
아무 차이 없어 보이는데?
미국이랑 한국 시간 차이가 몇 시간이야?
나이 차이가 많이 나는 연애 어때?
가격 비교해서 제일 싼 거 사줘
두 브랜치 비교해서 충돌 해결해 줘
사용자이자 개발자로서 의견을 보여줘
바탕화면 정리해 줘
다운로드 정리해 줘
깃 커밋 기록 보여줘
실행 중인 프로세스 보여줘
타임라인에 올릴 글 써줘
인스타 타임라인이 이상해
능력치가 제일 높은 캐릭터가 누구야
공원의 분수 보여줘
분수대 사진 보여줘
노트북 화면에 표시가 안 떠
날씨 보여줘
내 일정 보여줘
일정표에 회의 추가해 줘
퀴즈 정답이 뭐야?
SQL에서 조인 차이 설명해 줘
업무 흐름이 끊겨서 힘들어
조직도 어디서 봐?
시뮬레이션 우주론이 뭐야
이 시각 주요 뉴스 알려줘
시각 장애인용 앱 추천해 줘
애니메이션 추천해줘
넷플릭스 애니메이션 뭐 볼까
그림 그려줘 고양이
강아지 이미지 그려줘
고양이 그림으로 배경화면 만들어 줘
로고 그려줘
생활비 법칙 같은 거 있어?
머피의 법칙이 뭐야
우선 순서대로 정리해줘
버스 시간표를 찾아줘
마음이 복잡해
안녕 오늘 기분 어때
서울 부산 거리 알려줘
주식 차트 보는 방법 알려줘
주사위 던져 줘
동전 던지기 해줘
다음 주 화요일 3시에 알림 설정해 줘
농담 하나 해줘
축구 경기 결과 보여줘
비율이 안 맞는 이미지 크기 바꿔 줘
브라우저 기록에서 어제 본 사이트 보여줘
Book a table for two at 7pm
Add a table to the database called users
Create a users table in postgres
Compare these two commits and tell me which broke the build
Show me how to reset my password
Show me the process using port 8080
Show running processes
Can you see my last step?
Show me my emails from today
Let's talk about Star Wars
What's the law on tenant deposits? Show me sources
Show me the official formula for BMI
I see, thanks for the breakdown
See the attached screenshot and tell me what's wrong
Play some interactive fiction with me
Recommend an animated movie
Visual Studio won't start
Install Visual Studio for me
Show me the latest trends in AI
Do you see the difference between these sentences?
What is a derivative work in copyright? show examples
Translate: the picture on the wall shows a circle of friends
Set a timeline for the project kickoff email
Reverse a binary search tree
I want to share my screen, show me how
Show me the search log
My radar detector is broken
We are planning a waterfall hike this weekend
Fix the graph component's bug
Update the chart component so it doesn't re-render
How do I explore the cycle lanes in Seoul?
I'd like to see the Bell Curve authors' bio
flash card reader not detected
이번 주 식단 추천해 줘
엄마 생일 선물 뭐가 좋을까
대표님께 보낼 메일 써 줘
출장 보고서 초안 작성해 줘
이력서를 좀 다듬어 줘
투표로 결정하자고 말하고 싶어
발표 자료 순서 어떻게 할까
면접 때 자기소개 방법 알려줘
시험 일정표 어디서 볼 수 있어?
나니아 연대기 재밌어?
상자 그림 그려 줘
피라미드 사진 보여줘
공원 그려줘
모터사이클 그림 그려줘
미분양 아파트 보여줘
머리만 보여 주는 사진 어때
연립주택 매물 보여줘
학교점수 보여줘
직접선택해서 보여줘
확진자 몇 명이야?
라식 굴절 검사 비용 알려줘
비행 시뮬레이션 추천해 줘
이 그림 그리는 방법 알려줘
비율 좋은 옷 추천해 줘
그 사람이랑 나랑 성격 차이가 커서 힘들어
형이랑 키 차이가 많이 나
작년이랑 비교하면 살이 좀 빠졌어
두 문장의 의미 차이 때문에 헷갈려
파일 정리해 줘
주말에 볼 영화 순위 알려줘
회의록 요약해 줘: 매출 비교와 일정 표시가 주제였다
아래 글 교정해 줘. 그래프를 그려 보면 추이가 보인다.
기후 변화를 막으려면 어떻게 해야 해?
내 생활의 변화를 보여주고 싶어
옷장 정리해 줘
서랍 정리 방법 알려줘
다음 단계가 뭐야?
라면 레시피 알려줘
김치찌개 만드는 법 알려줘
스타워즈 보는 순서 알려줘
여권 발급 절차 알려줘
강아지한테 던진 공을 안 물어와
암기 카드 게임 추천
열차표 취소 수수료 얼마야
표를 두 장 예매해 줘
별표를 붙여 줘
느낌표를 빼 줘
이름표로 쓸 문구 추천해 줘
What should I cook tonight?
Write a polite email to my landlord
Tell me a story about a pyramid
Show me my calendar for tomorrow
How to get rid of ants
What's the process for renewing a passport?
Give me a recipe for pancakes
Is there a table at the restaurant for 7?
Set the table for dinner, any ideas?
Show me a table for two near the window
I have a quiz tomorrow, any advice?
My trend sucks
How do I share a folder?
Show me the best hotels in Rome
What's the difference in tone here?
Let's compare notes tomorrow
Merge these two branches and show the diff
Draw me a cat
Fix the plot hole in my story
What is the plot of Hamlet?
Tell me about derivatives trading
She went off on a tangent
Show me articles about sphere of influence
The love triangle in Twilight, show me
Do you see what I mean?
Can you see this picture?
Explain my contract step by step
What is an interactive brokers account?
Is Gaussian blur slow?
Summarize this: the chart shows growth and a comparison of regions
Rewrite this so it is clearer: we compare tea and coffee in a table
Show me how the graph component works
Can I graph on this calculator?
음원 차트 보여줘
음원 차트 1위가 뭐야
멜론 차트 알려줘
비교적 쉬운 책 추천해줘
다음 글을 영어로 번역해줘. 전기차와 내연기관차의 차이는 배터리다.
Translate to Korean: The difference between them is small.
표로 만들지 말고 글로 써줘
그래프 말고 말로 설명해줘
다시 비교하지 말고 결론만
Explain it without charts or tables
Don't draw a graph, just tell me
""".strip().splitlines()


@pytest.mark.parametrize("text", ORDINARY)
def test_everyday_messages_get_no_note(text):
    assert pictures.note(text) == ""


@pytest.mark.parametrize(("text", "wanted"), [
    ("그래프 말고 표로 보여줘", "table"), ("Without charts, put it in a table", "table"), ("가계부를 표로 정리해 줘", "table"), ("주간 식단표 만들어 줘", "table"),
    ("기사 내용을 요약해서 표로 정리해 줘", "table"), ("도커랑 가상머신 차이가 뭐야", "compare"), ("노트북 세 가지를 비교해 줘", "compare"),
    ("Explain the difference between TCP and UDP", "compare"), ("김치찌개 끓이는 과정을 그림으로 보여줘", "steps"), ("복리로 돈이 불어나는 걸 그래프로 보여줘", "calc"),
    ("빛의 굴절을 그림으로 보여줘", "refraction"), ("프로젝트 일정표 만들어 줘", "schedule"), ("마인드맵으로 정리해 줘", "tree"), ("Plot y = sin(x)", "function"),
])
def test_what_does_ask_for_a_drawing_still_gets_it(text, wanted):
    assert pictures.kind_for(text).type == wanted and "```chart" in pictures.note(text)


@pytest.mark.parametrize("error", ["Blocked: https://cdn.jsdelivr.net/npm/chart.js", "Uncaught ReferenceError: Chart is not defined", "tan is not defined", "step is not defined", "Script error."])
@pytest.mark.parametrize("ask", ["방금 만든 시각 설명에서 오류가 났어: {}\n고쳐서 다시 보여 줘.", "The visual you just made failed: {}\nPlease fix it and show it again."])
def test_a_page_that_failed_is_answered_with_a_page(ask, error):
    note = pictures.note(ask.format(error))
    assert "```visual" in note and "```chart" not in note
    assert ("no network" in note) == ("Blocked" in error or "Chart" in error)


@pytest.mark.parametrize(("named", "shown"), [
    ("area", "area"), ("stat", "stat"), ("gauge", "gauge"), ("donut", "donut"), ("doughnut", "donut"), ("bubble", "bubble"), ("geometry", "geometry"), ("square", "square"),
    ("cone", "cone"), ("graph", "function"), ("plot", "function"), ("trapezoid", "trapezoid"), ("cuboid", "cuboid"), ("sphere", "sphere"), ("step", "steps"),
    ("binary search", "search"), ("mindmap", "tree"), ("nonsense", "bar"), ("", "bar"),
])
def test_a_failed_drawing_gets_the_example_of_its_own_type(named, shown):
    for ask in (f"방금 만든 그림{f'(type: {named})' if named else ''}을 앱이 그리지 못했어: 사과 3, 배 4 파일\n형식을 고쳐서 다시 그려 줘.",
                f"The app could not draw the block you just made{f' (type: {named})' if named else ''}: x\nPlease correct its format and draw it again."):
        note = pictures.note(ask)
        assert f'{{"type":"{shown}"' in note and f'Keep "type":"{shown}"' in note


def test_every_name_the_app_knows_has_an_example():
    names = (Path(__file__).parents[2] / "apps/desktop/src/components/assistant-ui/embeds/draw/names.ts").read_text(encoding="utf-8")
    table = names[names.index("const NAMES"):names.index("const BY_NAME")]
    known = {*pictures._BY_TYPE, *pictures.MORE, *pictures._ALIASES}
    # Too rare for an example of their own.
    rare = {"coins", "frustum", "kite", "quadrilateral"}
    assert {name for line in re.findall(r": '([^']+)'", table) for name in line.split()} - known - rare == set()
    assert set(pictures._ALIASES.values()) <= {*pictures._BY_TYPE, *pictures.MORE}


def test_a_switch_turned_off_in_a_running_chat_is_said():
    ask, own = "막대그래프로 보여줘", "인터랙티브하게 태양계 보여줘"
    assert "chart blocks are switched off" in pictures.note(ask, False, True) and pictures.note(ask, True, False).count("```chart") == 1
    assert "visual blocks" in pictures.note(own, True, False) and "```visual" in pictures.note(own, False, True)
    assert pictures.note("안녕", False, True) == pictures.note("안녕", True, False) == ""



def test_every_example_is_whole_and_taught():
    names = set()
    for kind in pictures.KINDS:
        re.compile(kind.asks)
        for example in filter(None, (kind.korean, kind.english)):
            block = json.loads(example)
            assert re.search(rf"\b{block['type']}\b", pictures.DRAWINGS_GUIDE), block["type"]
        assert kind.type not in names
        names.add(kind.type)


def test_a_request_to_correct_a_drawing_gets_the_right_shape():
    note = pictures.note("방금 만든 그림(type: triangle)을 앱이 그리지 못했어: No sides\n형식을 고쳐서 다시 그려 줘.")
    assert '"type":"triangle"' in note
    assert '"type":"cylinder"' in pictures.note("The app could not draw the block you just made (type: cylinder): x")


def test_the_switches_take_away_what_they_name(monkeypatch):
    from agent.prompt_builder import PLATFORM_HINTS

    hint = PLATFORM_HINTS["desktop"]
    ask, own = "막대그래프로 보여줘", "태풍이 생기는 원리를 인터랙티브하게 보여줘"
    states = {}
    for state in [(True, True), (True, False), (False, True), (False, False)]:
        monkeypatch.setattr(pictures, "switches", lambda state=state: state)
        fitted = pictures.fit(hint)
        states[state] = ("```chart" in fitted, "```visual" in fitted, "```chart" in pictures.note(ask, *state), "```visual" in pictures.note(own, *state))
        assert "A whole page, app or game to keep" in fitted
    assert states == {
        (True, True): (True, True, True, True), (True, False): (True, False, True, False),
        (False, True): (False, True, False, True), (False, False): (False, False, False, False)}
    assert "switched off" in pictures.note(ask, False, False) and pictures.note("안녕", False, False) == ""


def test_the_app_is_tested_with_the_same_examples():
    """The interface draws every example from this copy (embeds/draw/examples.test.tsx); it must not go stale."""
    copy = Path(__file__).parents[2] / "apps/desktop/src/components/assistant-ui/embeds/draw/examples.json"
    wanted = {kind.type: [example for example in (kind.korean, kind.english) if example] for kind in pictures.KINDS} | {name: [example] for name, example in pictures.MORE.items()}
    assert json.loads(copy.read_text(encoding="utf-8")) == wanted


@pytest.mark.parametrize(("message", "two"), [
    ("전기차와 하이브리드차를 비교해 줘. 한눈에 보이게", '["전기차","하이브리드차"]'),
    ("아이폰 15와 갤럭시 S24 비교해줘", '["아이폰 15","갤럭시 S24"]'),
    ("사과랑 배의 차이가 뭐야", '["사과","배"]'),
    ("Compare electric cars and hybrids in a table", '["electric cars","hybrids"]'),
    ("노트북 세 가지를 비교해 줘", ""),
])
def test_names_the_two_things_compared(message, two):
    assert pictures._two(message) == two


@pytest.mark.parametrize(("message", "shown"), [
    ("점수 55,62,68,71,73,74의 분포를 히스토그램으로 보여줘", '"data":[55,62,68,71,73,74]'),
    ("금액 1,200, 3,400, 900을 히스토그램으로 보여줘", '"data":[1200,3400,900]'),
    ("버블 정렬로 8, 3, 5, 1을 정렬하는 모습을 보여줘", '"data":[8,3,5,1]'),
    ("월급 300만원을 식비 60, 주거 90, 교통 20, 저축 80, 기타 50으로 나눈 비율을 보여줘", '"data":{"식비":60,"주거":90,"교통":20,"저축":80,"기타":50},"unit":""'),
    ("사과 3개, 배 5개, 감 4개를 막대그래프로 그려줘", '"x":["사과","배","감"],"series":[{"name":"","data":[3,5,4]}],"unit":"개"'),
    ("막대그래프로 그려줘: 1분기 120, 2분기 150, 3분기 90", '"x":["1분기","2분기","3분기"],"series":[{"name":"","data":[120,150,90]}]'),
    ("2021년 30, 2022년 45, 2023년 60 막대그래프로", '"x":["2021년","2022년","2023년"],"series":[{"name":"","data":[30,45,60]}]'),
    ("서울 940만명, 부산 330만명, 대구 240만명 막대그래프로 그려줘", '"x":["서울","부산","대구"],"series":[{"name":"","data":[940,330,240]}],"unit":"만명"'),
    ("국어 90 영어 85 도덕 70 막대그래프로 그려줘", '"x":["국어","영어","도덕"],"series":[{"name":"","data":[90,85,70]}]'),
    ("월별 매출 1월 100, 2월 120 선 그래프로", '"type":"line","title":"","x":["1월","2월"],"series":[{"name":"","data":[100,120]}]'),
    ("올해 3월 매출 변화를 선 그래프로 보여줘", '"x":["1월","2월","3월"],"series":[{"name":"본점"'),
    ("버블 정렬이 동작하는 모습을 한 단계씩 보여줘", '"data":[5,2,9,1,7,3]'),
])
def test_the_example_carries_the_figures_of_the_message(message, shown):
    assert shown in pictures.note(message)
