"""Which questions carry the reminder that the chat draws pictures itself."""

import pytest

from agent import pictures


@pytest.mark.parametrize("text, wanted", [
    ("y = a·sin(bx) 에서 a와 b가 그래프를 어떻게 바꾸는지 움직여 보고 싶어", '"function"'),
    ("이차함수의 그래프를 보여줘", '"function"'),
    ("2020년부터 매출을 선 그래프로 보여줘", '"line"'),
    ("Show the population as a bar chart", '"line"'),
    ("버블 정렬을 눌러 보며 볼 수 있는 시각 설명을 만들어 줘", "```visual"),
    ("Visualize how a stack works", "```visual"),
])
def test_a_picture_question_is_told_its_block(text, wanted):
    assert wanted in pictures.note(text)


@pytest.mark.parametrize("text", [
    "안녕", "한강의 길이는?", "log 폴더를 정리해 줘", "매출 그래프를 엑셀 파일로 만들어 줘",
    "matplotlib으로 그래프 그리는 코드 짜 줘", "시뮬레이션 게임 만들어 줘", "그래프 " + "x" * 2000,
])
def test_other_questions_are_left_alone(text):
    assert pictures.note(text) == ""
