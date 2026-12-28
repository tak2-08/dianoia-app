"""hermes-local: a reminder beside a question that wants a picture.

The app draws ```chart and ```visual blocks (``PLATFORM_HINTS["desktop"]``). A small model knows the format from the
system prompt and still writes an HTML file by habit, so a message that asks for a chart, a formula to play with or a
moving explanation carries the shape to use right next to it. A message that asks for a file is left alone.
"""

from __future__ import annotations

import re

_FILE = re.compile(
    r"파일|엑셀|폴더|저장|코드|웹\s*사이트|홈페이지|웹\s*페이지|게임|앱(?:을|\s|$)|스크립트|라이브러리|이미지로"
    r"|\b(?:files?|folder|excel|xlsx|csv|png|svg|html|pdf|pptx?|code|script|website|app|game|matplotlib|python|react)\b", re.I)
_FORMULA = re.compile(r"\b[yf]\s*(?:\(\s*x\s*\))?\s*=\s*\S|\b(?:sin|cos|tan|log|ln|exp|sqrt)\b|[이삼일]차\s*함수|함수의?\s*그래프"
                      r"|\b(?:quadratic|sine|cosine|function graph)\b", re.I)
_CHART = re.compile(r"그래프|차트|도표|\b(?:charts?|graphs?|plot(?:ted)?)\b", re.I)
_VISUAL = re.compile(r"시각\s*(?:적|화|설명|자료)|시뮬레이션|인터랙티브|애니메이션|(?:움직여|눌러|만져|조절해|바꿔)\s*(?:보|가며|가면서)"
                     r"|그림으로|\b(?:visuali[sz]\w*|visual|simulat\w*|interactive|animat\w*)\b", re.I)

_HEAD = "[Note for this answer: the chat draws this itself. Write the block below right in your answer, no file and no tool. "
_FUNCTION = '```chart\n{"type":"function","title":"","series":["a*x^2+b"],"params":{"a":[1,-3,3],"b":[0,-5,5]},"domain":[-6,6]}\n```'
_NUMBERS = '```chart\n{"type":"line","title":"","x":["Jan","Feb"],"series":[{"name":"","data":[1,2]}],"unit":""}\n```'
_PAGE = "```visual\n<style>...</style><div>...</div><script>...</script>\n```"


def note(message: str) -> str:
    """The reminder for ``message``, or "" when it does not ask for a picture in the chat."""
    if len(message) > 2000 or _FILE.search(message):
        return ""
    chart, visual = _CHART.search(message), _VISUAL.search(message)
    if _FORMULA.search(message) and (chart or visual):
        return f"{_HEAD}Each value to play with goes in params as [start, min, max] and gets a slider:\n{_FUNCTION}]"
    if chart:
        return f"{_HEAD}type is line, area, bar, pie or scatter:\n{_NUMBERS}]"
    if visual:
        return f"{_HEAD}It is an HTML fragment with its own small script and no libraries:\n{_PAGE}]"
    return ""
