"""hermes-local: teaching a model, small ones included, to answer with pictures the chat draws.

Two ways, each with its own switch in Settings > Chat:

* ``display.drawings``    ```chart blocks. The model names a type and gives its values; the app does the computing, the
  layout and the motion (``apps/desktop/src/components/assistant-ui/embeds/draw``).
* ``display.drawn_pages`` ```visual blocks. The model writes a small HTML page itself, for what no type covers.

The system prompt carries the whole menu (``GUIDE``). A small model still falls back on habit, so a message that asks for
a picture also carries the one example it needs right beside it (``note``). A message that asks for a file is left alone.
"""

from __future__ import annotations

import json
import re
from typing import NamedTuple

DRAWINGS_GUIDE = """The chat draws ```chart blocks itself: JSON with a "type" and your values, typed straight into your answer; no file, no tool. Use one whenever a picture, a table or a comparison explains better. The app computes, labels, adds sliders and moves things by itself, so give only the fields below. Types and their fields (all take "title"):
line area bar pie radar: x, series:[{name,data}], unit | scatter bubble: data:[[x,y,size]] | histogram: data | box: series | heatmap: x, y, data (rows) | funnel waterfall: x, data | gauge: value, max | stat: items:[{name,value,change}]
function: series of formulas as text ("x^2-4", "x^2+y^2=25", "y>x+1", "r=2*sin(3θ)"), params:{"a":[start,min,max]} for sliders, area:[0,2], riemann:8, tangent:1, points:[[1,2,"A"]]
normal: mean, sd | binomial: n, p | unitcircle: angle | numberline: ranges:["x>=2"] | fraction: values:["1/2","1/3"] | vectors: vectors:[[3,1],[1,2]] | transform: matrix | surface: expr in x and y
triangle: sides:[3,4,5] or points | circle: radius | rectangle: width, height | polygon: sides, side | cube cuboid cylinder cone sphere pyramid prism: a, b, c, r, h, each a number or [start,min,max] | geometry: shapes
table: columns, rows | compare: items, rows:[[what,a,b]] | proscons: pros, cons | venn: sets, only:[[],[]], both | quadrant: x, y, items:[[name,0.2,0.8]]
timeline: events:[[when,what,more]] | steps: steps:[[title,text]] | flow: links:["A -> B: label"] | tree: root, children | cycle: steps | schedule: tasks:[[name,0,3]]
calc: params, results:{"I":"V/R"}, units | sort: data, method | search: data, target | projectile pendulum spring wave refraction lens orbit gears dice coin: no field needed
quiz: questions:[{q,options,answer,why}] | cards: cards:[[front,back]]
Example:
```chart
{"type":"bar","title":"Sales","x":["Jan","Feb"],"series":[{"name":"A","data":[3,5]}],"unit":"k"}
```
"""

PAGES_GUIDE = """What no chart type covers (a simulation or explorer of your own design) you can write yourself as an HTML fragment:
```visual
<style>...</style><div>...</div><script>...</script>
```
A visual has no network, so no libraries. Its frame is already themed, and plain buttons, inputs and tables already look right: color with var(--foreground), var(--muted-foreground), var(--accent), var(--border), var(--card), and set no page background, font or margins. It is as wide as the chat (up to 960px) and as tall as its content (up to 1200px): lay it out fluidly, and size drawings from the current width, redrawing on resize. data-hermes-send="prompt" on a clickable element sends that prompt as a hidden user turn; answer it with a new visual, not prose.
"""

GUIDE = DRAWINGS_GUIDE + PAGES_GUIDE


class Kind(NamedTuple):
    """One drawing: what asks for it, the block to copy, and a word of advice."""

    type: str
    asks: str
    korean: str
    english: str = ""  # when the words in the example differ
    tip: str = ""
    named: bool = False  # its name alone asks for a picture; others need a word like "show" beside them
    loose: bool = False  # its words are everyday ones: they need a word for drawing itself, not just "show"


def _k(*args, **kwargs) -> Kind:
    return Kind(*args, **kwargs)


# In this order: the first that fits is given. Names of particular drawings come before general words. A wrong hint spoils
# an ordinary answer while a missed one costs little (the guide has them all), so each pattern asks for more than a word that
# also turns up in small talk: 목표를, 확진자, "a table for two" (tests/agent/test_pictures.py keeps the list).
KINDS: tuple[Kind, ...] = (
    _k("quiz", r"(?:퀴즈|객관식).{0,24}(?:만들|내\s*(?:줘|주|봐)|풀어\s*(?:보|볼)|풀\s*수|출제|해\s*보고)|\b(?:make|create|give|write|generate)\b.{0,40}\bquiz|\bquiz\s+me\b|multiple.choice\s+(?:quiz|questions?)",
       '{"type":"quiz","title":"","questions":[{"q":"물의 끓는점은?","options":["50도","100도","150도"],"answer":"100도","why":"1기압에서 100도에 끓습니다."}]}',
       '{"type":"quiz","title":"","questions":[{"q":"When does water boil?","options":["50 °C","100 °C","150 °C"],"answer":"100 °C","why":"At normal pressure."}]}',
       "answer repeats one of the options word for word.", True),
    _k("cards", r"(?:플래시|단어|암기)\s*카드(?!\s*(?:게임|앱|추천|어디))|flash\s*cards\b",
       '{"type":"cards","title":"","cards":[["apple","사과"],["book","책"]]}',
       '{"type":"cards","title":"","cards":[["apple","manzana"],["book","libro"]]}', "", True),
    _k("proscons", r"장\s*단점|장점.{0,8}단점|pros\s*(?:and|&|/)\s*cons",
       '{"type":"proscons","title":"","pros":["조용함","관리가 쉬움"],"cons":["가격이 높음","무거움"]}',
       '{"type":"proscons","title":"","pros":["quiet","easy to clean"],"cons":["expensive","heavy"]}', "", True),
    _k("venn", r"벤\s*다이어그램|공통점.{0,10}차이점|차이점.{0,10}공통점|\bvenn\b",
       '{"type":"venn","title":"","sets":["고양이","강아지"],"only":[["독립적","발톱을 숨김"],["산책을 좋아함"]],"both":["네 발","반려동물"]}',
       '{"type":"venn","title":"","sets":["Cats","Dogs"],"only":[["independent","hide claws"],["love walks"]],"both":["four legs","pets"]}',
       "only has one list for each set, in the same order.", True),
    _k("timeline", r"(?<![가-힣])(?:연표|연대표)|타임라인(?:으로|을)?\s*(?:보여|정리|그려|만들|나타)|\btime\s*line\s+of\b|\b(?:show|draw|make)\b.{0,30}\btime\s*line\b|\b(?:as|on|in)\s+a\s+time\s*line\b|chronology\s+of",
       '{"type":"timeline","title":"","events":[["1969","달 착륙","아폴로 11호가 달에 내림"],["1981","우주 왕복선","컬럼비아호 첫 비행"]]}',
       '{"type":"timeline","title":"","events":[["1969","Moon landing","Apollo 11 lands on the Moon"],["1981","Space shuttle","First flight of Columbia"]]}', "", True),
    _k("schedule", r"간트|일정\s*표(?:로|를)?\s*(?:만들|짜|그려|정리|나타)|gantt",
       '{"type":"schedule","title":"","tasks":[["설계",0,3],["개발",3,10],["시험",9,12]],"unit":"일"}',
       '{"type":"schedule","title":"","tasks":[["Design",0,3],["Build",3,10],["Test",9,12]],"unit":"days"}', "Each task is [name, start, end].", True),
    _k("gauge", r"게이지\s*(?:차트|그래프|로|그려)|gauge\s*(?:chart|graph)", '{"type":"gauge","title":"","value":72,"max":100,"unit":"점"}',
       '{"type":"gauge","title":"","value":72,"max":100,"unit":"%"}', "", True),
    _k("stat", r"(?:지표|수치|숫자|KPI)\s*카드|\b(?:kpi|stat|number)\s*(?:cards?|tiles?)\b",
       '{"type":"stat","title":"","items":[{"name":"매출","value":"1.2억","change":"+8%"},{"name":"방문자","value":"3,400","change":"-2%"}]}',
       '{"type":"stat","title":"","items":[{"name":"Sales","value":"$1.2M","change":"+8%"},{"name":"Visitors","value":"3,400","change":"-2%"}]}', "", True),
    _k("histogram", r"히스토그램|도수\s*분포|histogram", '{"type":"histogram","title":"","data":[55,62,68,71]}',
       tip="Give the raw numbers; the app counts them.", named=True),
    _k("box", r"상자\s*(?:그림으로|수염)|박스\s*플롯|box\s*-?\s*plot", '{"type":"box","title":"","series":[{"name":"A","data":[55,62,80]},{"name":"B","data":[48,70,91]}]}',
       tip="Give the raw numbers; the app finds the quartiles.", named=True),
    _k("radar", r"(?:방사형|레이더|육각형)\s*(?:그래프|차트)|능력치.{0,16}(?:그래프|그림|비교|보여)|\bradar\s*(?:chart|graph|plot)|spider\s*chart",
       '{"type":"radar","title":"","x":["힘","속도","방어"],"series":[{"name":"곰","data":[9,5,8]},{"name":"여우","data":[3,8,4]}],"max":10}',
       '{"type":"radar","title":"","x":["power","speed","defence"],"series":[{"name":"A","data":[9,5,8]},{"name":"B","data":[3,6,4]}],"max":10}', "", True),
    _k("heatmap", r"히트맵|열지도|heat\s*map", '{"type":"heatmap","title":"","x":["월","화"],"y":["오전","오후"],"data":[[1,5],[3,2]]}',
       '{"type":"heatmap","title":"","x":["Mon","Tue"],"y":["am","pm"],"data":[[1,5],[3,2]]}', "data has one row for each y.", True),
    _k("funnel", r"(?:퍼널|깔때기)\s*(?:차트|그래프|그림|분석|로)|전환율.{0,12}(?:그래프|그림|차트)|funnel\s*(?:chart|graph|diagram)|\b(?:sales|conversion|marketing)\s*funnel", '{"type":"funnel","title":"","x":["방문","가입","구매"],"data":[1000,300,90]}',
       '{"type":"funnel","title":"","x":["visit","sign up","buy"],"data":[1000,300,90]}', "", True),
    _k("waterfall", r"폭포\s*(?:차트|그래프)|워터폴\s*(?:차트|그래프)|waterfall\s*(?:chart|graph)", '{"type":"waterfall","title":"","x":["매출","원가","인건비"],"data":[100,-40,-25]}',
       '{"type":"waterfall","title":"","x":["sales","cost","wages"],"data":[100,-40,-25]}', "", True),
    _k("quadrant", r"사분면(?:으로|에)\s*.{0,10}(?:나눠|나누|정리|배치|그려|보여|분류|놓)|우선순위\s*매트릭스|quadrant\s*(?:chart|diagram|matrix)|(?:priority|eisenhower)\s*matrix",
       '{"type":"quadrant","title":"","x":["쉬움","어려움"],"y":["효과 작음","효과 큼"],"items":[["자동화",0.3,0.9],["새 디자인",0.8,0.4]]}',
       '{"type":"quadrant","title":"","x":["easy","hard"],"y":["low effect","high effect"],"items":[["Automation",0.3,0.9],["Redesign",0.8,0.4]]}', "", True),
    _k("tree", r"(?:조직도|마인드\s*맵|계통도|분류\s*(?:표|도)|계층\s*(?:도|구조))(?:으?로|를|을)?\s*.{0,8}(?:그려|그림|만들|보여|정리|나타)|\b(?:draw|make|create|show|as)\b.{0,40}(?:mind\s*map|org(?:anization)?\s*chart|hierarchy)",
       '{"type":"tree","title":"","root":"동물","children":[{"name":"척추동물","children":["포유류","조류"]},{"name":"무척추동물","children":["곤충"]}]}',
       '{"type":"tree","title":"","root":"Animals","children":[{"name":"Vertebrates","children":["Mammals","Birds"]},{"name":"Invertebrates","children":["Insects"]}]}', "", True),
    _k("flow", r"(?:흐름도|순서도)(?:로|를|\s*(?:그려|만들|보여|부탁))|플로우\s*차트|업무\s*흐름.{0,10}(?:그려|그림|보여)|flow\s*-?\s*chart|flow\s*diagram",
       '{"type":"flow","title":"","links":["주문 -> 결제","결제 -> 포장: 승인","결제 -> 취소: 실패","포장 -> 배송"]}',
       '{"type":"flow","title":"","links":["Order -> Pay","Pay -> Pack: approved","Pay -> Cancel: failed","Pack -> Ship"]}', "One link per string.", True),
    _k("unitcircle", r"단위\s*원(?![가-힣]*\s*(?:화|만))|unit\s*circle|삼각비.{0,12}(?:그림|보여|움직)", '{"type":"unitcircle","angle":30}',
       tip="Nothing else is needed: the point can be dragged and sin, cos, tan follow.", named=True),
    _k("numberline", r"수직선|number\s*line|부등식의?\s*해", '{"type":"numberline","title":"","points":[[2,"A"]],"ranges":["x>=2","-3<x<1"]}', named=True),
    _k("transform", r"(?:행렬|선형)\s*변환|(?:matrix|linear)\s*transform", '{"type":"transform","matrix":[[1,1],[0,1]]}', named=True),
    _k("binomial", r"이항\s*분포|binomial", '{"type":"binomial","n":[10,1,50],"p":[0.5,0,1]}', tip="n and p are [start, min, max] and get sliders.", named=True),
    _k("normal", r"정규\s*분포|종\s*모양\s*곡선|normal\s*distribution|\b(?:draw|show|plot)\b.{0,20}\bbell\s*curve|gaussian\s*(?:distribution|curve)", '{"type":"normal","mean":[0,-5,5],"sd":[1,0.2,3],"area":[-1,1]}',
       tip="mean and sd are [start, min, max] and get sliders; area is the part to shade.", named=True),
    _k("sort", r"(?:버블|선택|삽입|퀵|병합|합병)\s*정렬|정렬\s*알고리즘|(?:bubble|selection|insertion|quick|merge)\s*sort|sorting\s*algorithm",
       '{"type":"sort","data":[5,2,9,1,7,3],"method":"bubble"}', tip="method: bubble, selection, insertion, quick or merge. The app plays every step.", named=True),
    _k("search", r"(?:이진|이분|순차|선형)\s*탐색(?!\s*트리)|(?:binary|linear)\s*search(?!\s*tree)", '{"type":"search","data":[3,8,15,22,27,31,40],"target":27,"method":"binary"}',
       tip="The app plays every step.", named=True),
    _k("projectile", r"포물선\s*운동|발사체|투사체|던진\s*(?:공|물체).{0,14}(?:궤적|운동|높이|속도|각도)|projectile", '{"type":"projectile","speed":[20,1,50],"angle":[45,0,90]}',
       tip="The app simulates it, with sliders.", named=True),
    _k("pendulum", r"(?<![가-힣])진자|pendulum", '{"type":"pendulum","length":[1,0.2,3],"angle":[20,1,80]}', tip="The app simulates it, with sliders.", named=True),
    _k("spring", r"용수철|훅의?\s*법칙|단진동|\bspring\s*(?:mass|constant|motion)|\bhooke'?s?\b", '{"type":"spring","mass":[1,0.1,5],"k":[10,1,50]}', tip="The app simulates it, with sliders.", named=True),
    _k("refraction", r"빛.{0,8}굴절|굴절\s*(?:률|각|의\s*법칙|현상)|굴절.{0,16}(?:그림|보여|움직)|스넬|전반사|refraction|snell'?s\s*law", '{"type":"refraction","angle":[40,0,89],"n1":[1,1,2.5],"n2":[1.5,1,2.5]}', tip="The app draws the rays, with sliders.", named=True),
    _k("lens", r"(?:볼록|오목)\s*렌즈|렌즈\s*공식|(?:convex|concave)\s*lens|thin\s*lens\s*(?:equation|formula)", '{"type":"lens","f":[10,-20,20],"distance":[25,1,60]}', tip="The app draws the rays, with sliders.", named=True),
    _k("gears", r"톱니\s*바퀴|기어\s*(?:비|가|의|를|두|세|맞물)|\bgears?\b(?=.{0,40}(?:ratio|teeth|mesh|turn|rotat|wheel))|gear\s*ratio", '{"type":"gears","teeth1":[16,6,40],"teeth2":[32,6,40],"rpm":[10,1,60]}', tip="The app turns them, with sliders.", loose=True),
    _k("orbit", r"케플러.{0,8}(?:법칙|궤도)|공전\s*궤도|타원\s*궤도|kepler'?s\s*(?:\w+\s*)?laws?|orbital\s*(?:motion|mechanics|period)", '{"type":"orbit","eccentricity":[0.4,0,0.8]}', named=True),
    _k("wave", r"파동|파장|간섭|중첩|\bwave(?:length|s)?\b|interference", '{"type":"wave","amplitude":[1,0,2],"wavelength":[2,0.5,5],"speed":[1,0,3]}', tip="The app simulates it, with sliders.", loose=True),
    _k("dice", r"주사위|큰\s*수의\s*법칙|\bdice\b|law\s*of\s*large", '{"type":"dice","count":2}', tip="The app throws them and draws the results."),
    _k("coin", r"동전\s*던지기|coin\s*(?:toss|flip)", '{"type":"coin"}', tip="The app tosses it and draws the results."),
    _k("surface", r"곡면|3차원\s*그래프|3D\s*그래프|\bz\s*=\s*.*[xy]|3d\s*(?:plot|surface|graph)", '{"type":"surface","title":"","expr":"sin(x)*cos(y)","domain":[-4,4]}',
       tip="expr is a formula in x and y; the surface can be turned.", named=True),
    _k("cylinder", r"원기둥|원뿔|정육면체|직육면체|각기둥|각뿔|(?<![가-힣])구의\s*(?:부피|겉넓이)|피라미드.{0,10}(?:부피|겉넓이)|전개도|입체\s*도형|\b(?:cylinder|cuboid)\b|\b(?:cone|cube|sphere|pyramid|prism)\b.{0,30}\b(?:volume|surface|radius|height)\b|\b(?:volume|surface)\b.{0,30}\b(?:cone|cube|sphere|pyramid|prism)\b",
       '{"type":"cylinder","r":[3,1,8],"h":[5,1,10]}',
       tip="type: cube (a), cuboid (a,b,c), cylinder or cone (r,h), sphere (r), pyramid (a,h), prism (sides,a,h). The app works out volume and surface."),
    _k("triangle", r"삼각형|피타고라스|(?<!bermuda )(?<!love )\btriangles?\b|pythagor", '{"type":"triangle","title":"","sides":[3,4,5]}',
       tip='Or "points":[[0,0],[4,0],[1,3]], or "angles":[50,60,70]; "show":["height","incircle","circumcircle"] adds those. The app works out angles, area and perimeter.'),
    _k("circle", r"(?<![가-힣])원의\s*.{0,12}(?:넓이|둘레|지름)|(?:반지름|지름).{0,14}(?:넓이|둘레|원(?![가-힣]))|(?<![가-힣])원을?\s*그려|부채꼴|\bcircle\b.{0,20}(?:area|radius|circumference)", '{"type":"circle","title":"","radius":[5,1,10]}',
       tip="The app works out area and circumference."),
    _k("polygon", r"[오육칠팔구십]각형|정다각형|polygon|pentagon|hexagon|octagon", '{"type":"polygon","title":"","sides":6,"side":2}', tip="sides: how many; side: how long.", loose=True),
    _k("rectangle", r"직사각형|정사각형|사다리꼴|평행사변형|마름모|rectangle|trapezoid|parallelogram|rhombus", '{"type":"rectangle","title":"","width":[6,1,10],"height":[4,1,10]}',
       tip="Or square (side), trapezoid (top,bottom,height), parallelogram (base,height,angle), rhombus (diagonals).", loose=True),
    _k("geometry", r"도형(?:을|를)?.{0,10}그려|\bdraw\b.{0,20}\bshapes\b",
       '{"type":"geometry","title":"","shapes":[{"circle":[0,0],"r":3},{"polygon":[[0,0],[4,0],[0,3]],"labels":["A","B","C"]},{"point":[1,2],"label":"P"}]}',
       tip="Each shape is a circle, polygon, segment, line or point with its coordinates."),
    _k("vectors", r"벡터(?!\s*(?:이미지|파일|디비|DB|데이터|검색|로고|그림))|\bvectors?\b(?!\s*(?:art|image|database|db|store|search|graphic|logo))", '{"type":"vectors","title":"","vectors":[[3,1],[1,2]],"labels":["a","b"],"sum":true}', loose=True),
    _k("fraction", r"(?<![가-힣])분수(?=.{0,20}(?:크기|비교|덧셈|뺄셈|곱셈|나눗셈|\d))|\d\s*/\s*\d.{0,20}(?:크기|비교|compare)|\bfractions\b", '{"type":"fraction","title":"","values":["1/2","1/3","3/4"]}', loose=True),
    _k("integral", r"정적분|구분구적|(?<![가-힣])리만\s*(?:합|적분)|곡선\s*아래|\bintegrals?\b(?!\s+(?:part|to))|riemann|area\s*under", '{"type":"function","title":"","series":["x^2"],"area":[0,2],"riemann":8}',
       tip="area is where to integrate from and to. The app computes the value."),
    _k("tangent", r"(?<![가-힣])접선|도함수|미분(?!양)|순간\s*변화율|기울기가?.{0,12}(?:변|바뀌)|tangent\s*line|\bderivative\s+of\b|\bslope\s+of\b", '{"type":"function","title":"","series":["x^3-3*x"],"tangent":1}',
       tip='tangent is the x of the touching point and gets a slider; "derivative":true also draws the derivative.'),
    _k("equation", r"x\s*(?:\^2|²|\*\*2)\s*[+＋]\s*y|(?<![가-힣])원\s*.{0,24}직선|(?<![가-힣])교점|연립\s*(?:방정식|부등식)|만나는\s*점|\bintersect(?:s|ion)?\b.{0,30}(?:=|\blines?\b|\bcurves?\b)|(?:=|\blines?\b|\bcurves?\b).{0,30}\bintersect", '{"type":"function","title":"","series":["x^2+y^2=25","y=x+1"]}',
       tip="Write each equation as text. The app finds and marks where they meet."),
    _k("function", r"\b[yf]\s*(?:\(\s*x\s*\))?\s*=\s*\S|\b(?:sin|cos|tan|log|ln|exp|sqrt)\s*\(?\s*[\dxθ(]|[이삼일1-3]차\s*(?:함수|방정식)|(?:삼각|지수|로그|유리|무리)\s*함수|함수.{0,12}(?:그래프|그려)|그래프.{0,12}함수|quadratic|parabola|function\s*graph|graph\s*of\s+(?:the\s+function|[yf]\b|[\d.]*x\b)",
       '{"type":"function","title":"","series":["a*x^2+b"],"params":{"a":[1,-3,3],"b":[0,-5,5]}}',
       tip="Each formula is text. Leave params out unless there are values to play with; each is [start, min, max]. The app marks roots, vertex and crossings and says which way a parabola opens: do not repeat those in the text."),
    _k("calc", r"[가-힣]의\s*(?:제?\s*\d\s*)?법칙|(?:의|계산|수학|물리)\s*공식(?!\s*(?:사이트|홈|문서|유튜브|채널|계정|발표|입장))|방정식|복리|원리금|(?<![가-힣])이자(?:를|가|는|율|\s*계산)|환율\s*계산|bmi|단위\s*환산|계산기|\bformula\s+(?:for|of)|compound\s*interest|\b(?:ohm|newton|boyle|charles|coulomb|gas)(?:'?s)?\s+(?:\w+\s+)?law\b|calculator\s+(?:for|that)",
       '{"type":"calc","title":"옴의 법칙","params":{"V":[12,0,24,"전압 V"],"R":[6,1,50,"저항 Ω"]},"results":{"I":"V/R"},"units":{"I":"A"}}',
       '{"type":"calc","title":"Ohm\'s law","params":{"V":[12,0,24,"Voltage V"],"R":[6,1,50,"Resistance Ω"]},"results":{"I":"V/R"},"units":{"I":"A"}}',
       "params are [start, min, max, label]; results are formulas of them. The app adds sliders and a graph.", loose=True),
    _k("cycle", r"(?<![가-힣])순환(?!\s*(?:버스|도로|선|열차))|주기\s*과정|(?<![가-힣])(?:라이프\s*)?사이클|\b(?:life|water|carbon|rock|nitrogen|cell|business)\s*cycle\b", '{"type":"cycle","title":"","steps":[["알","잎에 붙어 있음"],["애벌레","잎을 먹고 자람"],["번데기","몸이 바뀜"],["나비","알을 낳음"]]}',
       '{"type":"cycle","title":"","steps":[["Egg","on a leaf"],["Caterpillar","eats and grows"],["Chrysalis","changes"],["Butterfly","lays eggs"]]}', loose=True),
    _k("pie", r"비율|비중|구성비|점유율|파이\s*차트|(?<![가-힣])원\s*그래프|pie\s*chart|\bmarket\s*share\b|proportions?\s+of|(?:percentage\s*breakdown|breakdown\s+of)",
       '{"type":"pie","title":"","data":{"식비":60,"주거":90,"교통":20},"unit":"만원"}', '{"type":"pie","title":"","data":{"food":60,"rent":90,"travel":20},"unit":"$"}'),
    _k("scatter", r"산점도|상관\s*관계.{0,14}(?:그래프|그림|보여)|scatter\s*-?\s*(?:plot|chart|graph)|correlation.{0,24}\b(?:plot|chart|graph)", '{"type":"scatter","title":"","xLabel":"키","yLabel":"몸무게","data":[[160,55],[172,68],[181,80]]}',
       '{"type":"scatter","title":"","xLabel":"height","yLabel":"weight","data":[[160,55],[172,68],[181,80]]}', named=True),
    _k("line", r"추이|추세|변화를?.{0,10}(?:그래프|차트)|꺾은\s*선|(?<![가-힣])선\s*그래프|line\s*(?:chart|graph)|trends?\s*(?:line|of|over)\b|over\s*time",
       '{"type":"line","title":"","x":["1월","2월","3월"],"series":[{"name":"본점","data":[3,5,4]},{"name":"분점","data":[2,3,6]}],"unit":"만원"}',
       '{"type":"line","title":"","x":["Jan","Feb","Mar"],"series":[{"name":"A","data":[3,5,4]},{"name":"B","data":[2,3,6]}],"unit":""}'),
    _k("bar", r"막대\s*(?:그래프|차트|도표)|(?:그래프|차트|도표)로|(?<!음원 )(?<!멜론 )(?:그래프|차트|도표)(?:를|을)?\s*.{0,6}(?:그려|보여|만들|나타|부탁)|\bbar\s*(?:chart|graph)|\b(?:draw|show|make|create|give|plot|as|in|on|with)\b.{0,40}\b(?:charts?|graphs?)\b(?!\s*component)|\bplot\s+(?:the|a|my|these|this)\b",
       '{"type":"bar","title":"","x":["사과","배","감"],"series":[{"name":"","data":[3,5,4]}],"unit":"개"}',
       '{"type":"bar","title":"","x":["A","B","C"],"series":[{"name":"","data":[3,5,4]}],"unit":""}', "type is bar, line, area or pie; several series are allowed."),
    _k("table", r"(?<![가-힣])표로(?![가-힣])|(?<![가-힣])표(?:를|\s)?\s*(?:하나\s*)?(?:만들|그려|작성|정리)|(?:시간|가격|비교|식단|계획)표(?:로|를)?\s*(?:만들|짜|정리|그려|작성)|\b(?:in|as|into)\s+a\s+(?:\w+\s+)?table\b|\btable\s+(?:comparing|showing|listing|summari[sz]ing)\b|\b(?:make|give|show|draw|create)\s+(?:me\s+)?a\s+(?:\w+\s+)?table\s+of\b",
       '{"type":"table","title":"","columns":["산","높이(m)"],"rows":[["한라산",1947],["지리산",1915],["설악산",1708]]}',
       '{"type":"table","title":"","columns":["mountain","height (m)"],"rows":[["Everest",8849],["K2",8611],["Lhotse",8516]]}', "Numbers without units in the cells; the reader can sort and filter.", True),
    _k("compare", r"비교|차이|\bvs\b|compar|difference\s*between|versus",
       '{"type":"compare","title":"","items":["버스","지하철"],"rows":[["요금","1,500원","1,400원"],["교통 체증","있음","없음"],["노선","많음","보통"]]}',
       '{"type":"compare","title":"","items":["Bus","Subway"],"rows":[["fare","$2.50","$2.90"],["traffic jams","yes","no"],["routes","many","some"]]}',
       "items are the things being compared, here bus and subway. Each row is [the question, answer for the first, answer for the second].", True),
    _k("steps", r"(?:단계|순서|절차|과정|방법|레시피|만드는\s*법).{0,14}(?:그림으로|한눈|도식|그려)|단계별로?\s*.{0,8}(?:보여|정리|그려|그림)|\b(?:draw|illustrate|visuali[sz]e|picture|diagram)\b.{0,40}\b(?:steps|procedure|process|recipe|how\s+to)\b|\b(?:steps|procedure|process|recipe)\b.{0,30}\b(?:as|in|with)\s+(?:an?\s+)?(?:pictures?|diagrams?|visuals?|cards)\b",
       '{"type":"steps","title":"","steps":[["물 끓이기","냄비에 물 500ml"],["면 넣기","4분 동안"]]}',
       '{"type":"steps","title":"","steps":[["Boil water","500 ml in a pot"],["Add noodles","for 4 minutes"]]}'),
)

_BY_TYPE = {kind.type: kind for kind in KINDS}

# What a drawing that failed may have been called, as in embeds/draw/names.ts: a block of its own, or the kind that draws it.
MORE = {
    "area": '{"type":"area","title":"","x":["1월","2월","3월"],"series":[{"name":"","data":[3,5,4]}],"unit":""}',
    "donut": '{"type":"donut","title":"","data":{"식비":60,"주거":90,"교통":20},"unit":""}',
    "bubble": '{"type":"bubble","title":"","data":[[160,55,3],[172,68,5],[181,80,8]]}',
    "cube": '{"type":"cube","a":[3,1,8]}',
    "cuboid": '{"type":"cuboid","a":[4,1,8],"b":[3,1,8],"c":[2,1,8]}',
    "cone": '{"type":"cone","r":[3,1,8],"h":[5,1,10]}',
    "sphere": '{"type":"sphere","r":[3,1,8]}',
    "pyramid": '{"type":"pyramid","a":[4,1,8],"h":[5,1,10]}',
    "prism": '{"type":"prism","sides":3,"a":[3,1,8],"h":[5,1,10]}',
    "square": '{"type":"square","title":"","side":3}',
    "trapezoid": '{"type":"trapezoid","title":"","top":3,"bottom":6,"height":4}',
    "parallelogram": '{"type":"parallelogram","title":"","base":6,"height":3,"angle":60}',
    "rhombus": '{"type":"rhombus","title":"","diagonals":[6,4]}',
    "ellipse": '{"type":"ellipse","title":"","a":5,"b":3}',
    "angle": '{"type":"angle","title":"","degrees":60}',
    "progress": '{"type":"progress","title":"","items":[["독해",80],["문법",55]]}',
}
_ALIASES = {alias: name for name, aliases in {
    "area": "areachart", "donut": "doughnut", "bar": "bars column chart barchart", "pie": "piechart", "line": "linechart", "scatter": "scatterplot scatterchart",
    "cube": "box3d solid", "pyramid": "tetrahedron", "geometry": "shape shapes figure", "circle": "sector semicircle",
    "polygon": "pentagon hexagon heptagon octagon", "triangle": "righttriangle", "function": "functions graph plot plane curve equation polar parametric implicit",
    "steps": "step stepper howto procedure", "tree": "mindmap hierarchy org orgchart", "flow": "flowchart process network diagram", "timeline": "history chronology",
    "schedule": "gantt", "table": "datatable grid", "compare": "comparison versus vs", "proscons": "prosandcons pros", "cards": "flashcards flashcard card",
    "quiz": "question questions test", "stat": "stats kpi numbers metrics", "gauge": "meter", "radar": "spider radarchart", "box": "boxplot",
    "histogram": "hist distribution", "normal": "normaldistribution gaussian bell", "calc": "calculator formula calculation", "binomial": "binomialdistribution", "fraction": "fractions",
    "numberline": "inequality interval", "unitcircle": "trig trigonometry", "vectors": "vector", "transform": "matrix lineartransform", "surface": "surface3d plot3d 3d",
    "sort": "sorting bubblesort quicksort mergesort insertionsort selectionsort", "search": "binarysearch linearsearch", "wave": "waves", "gears": "gear",
    "projectile": "sim simulation", "venn": "venndiagram", "cycle": "circular loop", "quadrant": "matrix2x2 quadrants", "heatmap": "heat matrixmap",
}.items() for alias in aliases.split()}

_FILE = re.compile(
    r"파일|엑셀|폴더|저장|코드|(?:웹\s*사이트|홈페이지|웹\s*페이지|게임|앱|프로그램)\s*(?:을|를|으로|로)?\s*(?:하나\s*)?(?:만들|개발|제작|짜)|스크립트|라이브러리|이미지로|파워포인트|\b피피티\b"
    r"|\b(?:files?|folder|excel|xlsx|csv|png|svg|html|pdf|pptx?|code|script|website|matplotlib|python|react|database|sql|postgres|mysql)\b|\b(?:make|build|write|create|code)\b.{0,24}\b(?:app|game|site)\b", re.I)
# Words for drawing itself, and those that also ask for a web page, a mail or the news.
_DRAW = re.compile(
    r"그려|그림|그래프|차트|도표|시각(?:적|화)|한눈|움직|(?:바꿔|조절해|눌러|만져)\s*(?:보|볼|가며)|시뮬레이션|애니메이션으로|인터랙티브"
    r"|\b(?:draw|visuali[sz]\w*|visual|picture|diagram|chart|graph|plot|simulat\w*|animat\w*|interactive|illustrate|play\s+with)\b", re.I)
_SHOW = re.compile(rf"{_DRAW.pattern}|보여|보고\s*싶|나타내|\bshow\b", re.I)
_OWN = re.compile(
    r"시각\s*(?:적|화|설명|자료)|시뮬레이션(?:을|으로|해|하).{0,12}(?:보여|만들|돌려|보고|설명)|인터랙티브(?:하게|한|로)|애니메이션으로|그림으로\s*(?:보여|설명|그려|나타|이해|알려|정리)"
    r"|(?:움직여|눌러|만져|조절해)\s*(?:보고\s*싶|볼래|볼\s*수|보면서|가며)"
    r"|\bvisuali[sz]\w*|\bvisually\b|\bvisual\s+(?:explanation|explainer|guide|aid)|\bsimulat(?:e|ion\s+of)\b|\binteractively\b"
    r"|\binteractive\s+(?:visual\w*|diagram|demo|explanation|explainer|page|chart|model|simulation|map)|\banimate\b|\banimation\s+of\b|\bas\s+an\s+animation\b", re.I)
# "표로 만들지 말고", "without charts": what is refused is taken out before looking at what is asked.
_REFUSED = re.compile(
    r"[가-힣]{0,6}(?:표|그래프|차트|그림|도표|다이어그램|퀴즈|비교|시각화|애니메이션)(?:으로|로|를|을|은|는|이|가)?\s*(?:(?:만들|그리|하|보여\s*주|쓰|넣|필요하)지\s*)?(?:말고|말아|마(?:라|세요|시고)?(?![가-힣])|않|없이|필요\s*없|빼고)"
    r"|\b(?:no|without|don'?t|do\s+not|not|instead\s+of|rather\s+than)\b[^.!?\n,]{0,24}?\b(?:charts?|graphs?|tables?|pictures?|diagrams?|visuals?|animations?|quiz(?:zes)?|compar\w*)\b", re.I)
# Work on a text: words in it that name a drawing belong to the text.
_TEXT = re.compile(r"번역|영작|교정|맞춤법|(?:영어|한국어|한글|일본어|중국어|존댓말|반말)로\s*(?:바꿔|바꾸|옮겨|고쳐|써)|\b(?:translate|translation|rewrite|rephrase|proofread|paraphrase)\b", re.I)
_SUMMARY = re.compile(r"요약|\b(?:summari[sz]e|summary|tl;?dr)\b", re.I)
_INTO = re.compile(r"(?:표|그래프|차트|그림|도표|맵|흐름도|카드|퀴즈)(?:으로|로)|\b(?:as|in|into)\s+an?\s+(?:\w+\s+)?(?:table|chart|graph|timeline|mind\s*map|diagram)\b", re.I)
_GIT = re.compile(r"브랜치|커밋|머지|풀\s*리퀘|\b(?:git|commits?|branch(?:es)?|merge|diff|pull\s+request)\b", re.I)
# "차이" and "비교" are said in passing too; these ask for the comparison itself.
_COMPARE = re.compile(
    r"비교(?:해|하여)?(?:서)?\s*(?:줘|주세요|주라|주십|줄래|봐|달라|분석|설명|정리|부탁|표)|차이(?:점)?(?:를|가|는|은|이|좀)?\s*(?:좀\s*)?(?:뭐|뭔|무엇|무슨|어떤|알려|설명|정리|보여|비교|\?|$)"
    r"|\bcompare\b|\bcomparison\b|difference\s*between|\bvs\b|versus", re.I)
_GAP = re.compile(r"(?:시간|나이|세대|키|온도|기온|날짜|금액)\s*차이|차이.{0,6}(?:몇|얼마)|비교적", re.I)
_FIX = re.compile(r"\(type:\s*([\w -]{2,24})\)")
_FIX_DRAWING = re.compile(r"\s*(?:방금 만든 그림|The app could not draw the block you just made)")
_WANTS_LIBRARY = re.compile(r"Blocked: http|\b(?:Chart|d3|THREE|Plotly|React|p5|echarts|\$|jQuery) is not defined")
_FIX_PAGE = re.compile(r"\s*(?:방금 만든 시각 설명에서 오류|The visual you just made failed)")
_HANGUL = re.compile(r"[가-힣]")
# "A와 B를 비교", "A vs B 차이", "compare A and B": the two things, when they are said plainly at the start.
_TWO = (re.compile(r"^\s*([^\n,.?!:]{1,30}?)(?:와|과|이랑|랑|하고|\s+vs\.?|\s+대)\s+([^\n,.?!:]{1,30}?)(?:을|를|의|은|는|이|가)?\s*(?:비교|차이|공통|장단점|중에?|벤|한눈|표로)", re.I),
        re.compile(r"\b(?:compar\w*|between|of)\s+(?:the\s+)?([\w' -]{1,30}?)\s+(?:and|with|to|vs\.?|versus)\s+(?:the\s+)?([\w' -]{1,30}?)(?=[,.?!\n]|\s+(?:in|by|on|as|for|at|with|so|using)\b|$)", re.I))

_HEAD = ("[Note for this answer: the chat draws this itself. Put one block like the one below right in your answer, with your own values "
         "in place of these, and explain briefly around it. No file, no tool, no HTML.\n```chart\n")
_PAGE = ("[Note for this answer: the chat can run a small page inside it. Write one block like the one below right in your answer, no file and "
         "no tool. It is an HTML fragment with its own small script and no libraries. Keep it short, under about 120 lines: one clear picture, one or two "
         "controls, lists of data in one array.\n```visual\n<style>...</style><div>...</div><script>...</script>\n```]")
_NO_LIBRARY = "]\n[The page has no network: do not load Chart.js or any other library, write the drawing code yourself.]"
_OFF = "[Note: pictures drawn in the chat are switched off in the settings. Answer with text or a Markdown table.]"
# A chat that began before the switch was changed still has the block in its guide.
_OFF_DRAWINGS = "[Note: chart blocks are switched off in the settings and would show as raw JSON. Answer with text or a Markdown table.]"
_OFF_PAGES = "[Note: visual blocks (HTML pages in the chat) are switched off in the settings and would show as raw code. Do not write one.]"


def switches() -> tuple[bool, bool]:
    """(drawings, pages) as set by the user; both on unless switched off."""
    try:
        from hermes_cli.config import load_config_readonly

        display = load_config_readonly().get("display") or {}
        return display.get("drawings") is not False, display.get("drawn_pages") is not False
    except Exception:
        return True, True


def fit(hint: str) -> str:
    """The desktop hint without the parts that are switched off."""
    drawings, pages = switches()
    if not drawings:
        hint = hint.replace(DRAWINGS_GUIDE, "")
    return hint if pages else hint.replace(PAGES_GUIDE, "")


def kind_for(message: str) -> Kind | None:
    """The drawing this message asks for, by the first words that fit."""
    if _FIX_DRAWING.match(message):
        return _failed(message)
    message = _REFUSED.sub(" ", message)
    shows, draws = _SHOW.search(message), _DRAW.search(message)
    if _TEXT.search(message) or (_SUMMARY.search(message) and not _INTO.search(message)):
        return None
    return next((k for k in KINDS if (k.named or (draws if k.loose else shows)) and re.search(k.asks, message, re.I) and (k.type != "compare" or _compares(message))), None)


def _failed(message: str) -> Kind:
    """The kind of the drawing that could not be read, with the example of its own name where there is one."""
    fix = _FIX.search(message)
    named = re.sub(r"[\s_-]+", "", fix[1].lower()) if fix else ""
    named = _ALIASES.get(named, named)
    if named in MORE:
        return Kind(named, "", MORE[named])
    return _BY_TYPE.get(named) or _BY_TYPE["bar"]


def _compares(message: str) -> bool:
    """Whether two things are to be set side by side: not a gap in years, nor two branches."""
    if _GIT.search(message) or _GAP.search(message):
        return False
    asked = _COMPARE.search(message)
    return bool(asked and (_two(message) or asked[0].startswith("비교") or _DRAW.search(message)))


# "55, 62, 68, 71" and "식비 60, 주거 90만원, 교통 20": figures the message already gives.
_FIGURE = r"-?\d{1,3}(?:,\d{3})+(?!\d)|-?\d+(?:\.\d+)?"
_LIST = re.compile(rf"(?<![\d.,/])(?:{_FIGURE})(?:\s*[,·]\s*(?:{_FIGURE})|\s+(?:{_FIGURE})){{2,}}(?![\d/])")
# A name may begin with a number: 1분기, 2021년, 3학년. A unit of one letter stands right after its figure, or "수학 90 도덕 85" loses a letter.
_PAIR = (rf"((?:\d{{1,4}}\s?(?:년|월|일|분기|학년|반|주차|위|회차)|[^\W\d_][^\s,:=()]{{0,19}}))\s*[:=(]?\s*({_FIGURE})"
         r"\s*((?:%|[만천]\s*명|[만천억]\s*원|kg|km|cm|시간|달러)|(?:원|개|명|점|회|분|도|세)(?:(?<=\d.)|(?![가-힣])))?\)?")
_PAIRS = (re.compile(rf"{_PAIR}(?:\s*[,·/]\s*{_PAIR}){{1,}}"), re.compile(rf"{_PAIR}(?:\s+{_PAIR}){{2,}}"))


def _own_numbers(kind: Kind, example: str, message: str) -> str:
    """The example with the message's own figures in it: the smallest models copy what they are shown."""
    drawn = json.loads(example)
    if kind.type in ("histogram", "sort"):
        # A blank or a comma may stand between them, but "1,000, 2,000" are two numbers.
        found = _LIST.search(message)
        figures = [float(n.replace(",", "")) for n in re.findall(_FIGURE, found[0])] if found else []
        if len(figures) < 3:
            return example
        drawn["data"] = [int(n) if n.is_integer() else n for n in figures]
    elif drawn["type"] in ("pie", "bar", "line"):
        found = next((match for pattern in _PAIRS if (match := pattern.search(message))), None)
        pairs = re.findall(_PAIR, found[0]) if found else []
        if len(pairs) < 2 or len({name for name, _, _ in pairs}) < len(pairs):
            return example
        values = [float(n.replace(",", "")) for _, n, _ in pairs]
        values = [int(n) if n.is_integer() else n for n in values]
        names, units = [name for name, _, _ in pairs], {unit for _, _, unit in pairs if unit}
        drawn |= {"data": dict(zip(names, values))} if drawn["type"] == "pie" else {"x": names, "series": [{"name": "", "data": values}]}
        drawn["unit"] = units.pop() if len(units) == 1 else ""
    else:
        return example
    return json.dumps(drawn, ensure_ascii=False, separators=(",", ":"))


def _two(message: str) -> str:
    """'["전기차","하이브리드차"]' for a message that compares two named things, else ""."""
    found = next((match for pattern in _TWO if (match := pattern.search(message))), None)
    parts = [part.strip() for part in found.groups()] if found else []
    # "Compare these two essays and tell me which is better" names nothing.
    if not parts or re.match(r"(?:these|those|this|them|both|the\s+two)\b", parts[0], re.I) or re.match(r"(?:tell|give|say|show|see|pick|choose|let|explain|find)\b", parts[1], re.I):
        return ""
    return json.dumps(parts, ensure_ascii=False, separators=(",", ":"))


def note(message: str, drawings: bool = True, pages: bool = True) -> str:
    """The reminder for ``message``, or "" when it does not ask for a picture in the chat."""
    if _FIX_PAGE.match(message):
        return (_PAGE[:-1] + _NO_LIBRARY if _WANTS_LIBRARY.search(message) else _PAGE) if pages else _OFF_PAGES
    fixing = _FIX_DRAWING.match(message)
    if len(message) > 2000 or (_FILE.search(message) and not fixing):
        return ""
    kind = kind_for(message)
    own_page = not fixing and not _TEXT.search(message) and _OWN.search(_REFUSED.sub(" ", message))
    if kind and drawings:
        example = kind.korean if _HANGUL.search(message) or not kind.english else kind.english
        example = example if fixing else _own_numbers(kind, example, message)
        field = {"compare": "items", "venn": "sets"}.get(kind.type)
        own = f' For this question "{field}" is {two}.' if field and not fixing and (two := _two(message)) else ""
        return f'{_HEAD}{example}\n```\nKeep "type":"{re.search(r'"type":"(\w+)"', example)[1]}". {kind.tip}{own}'.rstrip() + "]"
    if pages and own_page:
        return _PAGE
    if kind and not drawings:
        return _OFF_DRAWINGS if pages else _OFF
    return "" if pages or not own_page else _OFF_PAGES if drawings else _OFF
