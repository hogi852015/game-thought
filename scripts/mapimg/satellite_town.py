import json, math
FONT="'WenQuanYi Zen Hei', sans-serif"
# ---- map data (x east, z south, meters, bounds -200..200)
B=[ # name, x0,z0,x1,z1, floors, color, label, sub
 ("역사",-48,-160,-26,-132,1,"#b9a58a","위성도시역","밴딧"),
 # 북서 1구역(마이크로라이온): 5층 패널 아파트가 안뜰을 두름 + 9층 + 학교·유치원
 ("1-1동",-188,-188,-104,-176,5,"#b7c0c8","5층 패널 아파트",""),
 ("1-2동",-188,-102,-120,-90,5,"#b7c0c8","5층 패널 아파트",""),
 ("1-3동",-200+2,-170,-186,-108,5,"#b7c0c8","",""),
 ("1-4동",-100,-170,-86,-120,9,"#a3afbd","9층",""),
 ("학교",-170,-160,-120,-146,3,"#c9b37a","학교 (3층)","광신도 일부"),
 ("학교 별관",-170,-146,-158,-128,3,"#c9b37a","",""),
 ("유치원",-150,-124,-128,-110,2,"#d6b98e","유치원",""),
 # 중심부: 광장 + 문화궁전 + 호텔 + 중앙 타워 + 백화점
 ("문화궁전",-28,-58,40,-42,2,"#d5cbb5","문화궁전 (2층)",""),
 ("호텔",-46,-34,-30,8,6,"#c2b8a6","호텔 (6층)",""),
 ("중앙 타워",36,-26,54,-6,12,"#7f93ad","중앙 타워 (12층)","광신도 본거지"),
 ("백화점",-24,30,40,46,2,"#c98f8a","백화점 (2층)","밴딧 · 상점 루트"),
 # 북동: 병원 단지
 ("병원",100,-180,150,-150,5,"#d8d8d0","병원 (5층)","광신도 · 의약품"),
 ("병원 별관",100,-150,114,-118,3,"#d8d8d0","",""),
 ("방사선과",150,-176,168,-156,1,"#e0c070","방사선과","오염 · 고급 루트"),
 # 동쪽: 경기장
 ("관중석",88,-52,150,-44,2,"#bdb3a0","",""),
 # 남동 2구역: 9층 슬래브 + 5층 + 유치원
 ("2-1동",88,96,160,108,9,"#a3afbd","9층 패널 아파트",""),
 ("2-2동",88,178,160,190,9,"#a3afbd","9층 패널 아파트",""),
 ("2-3동",88,116,100,170,5,"#b7c0c8","",""),
 ("유치원2",118,128,142,150,2,"#d6b98e","유치원",""),
 ("주유소",-4,150,18,166,1,"#b5b5aa","주유소",""),
]
# 남서: 차고 단지 (등을 맞댄 차고 열, 사이 통로 6~7m)
garages=[]
for i,z in enumerate([104,123,142,161,180]):
  x=-188
  while x<-104:
    garages.append(("차고",x,z,x+4,z+12,1,"#9a8e80","",""))
    x+=4.2
# 서쪽: 개인주택지 (울타리 친 텃밭 + 1~2층 집)
houses=[]; plots=[]
import random
random.seed(11)
for gz in range(-34,60,26):
  for gx in range(-192,-100,23):
    if random.random()<0.12: continue
    plots.append((gx,gz,gx+20,gz+22))
    hx=gx+random.choice([2,4,9]); hz=gz+random.choice([2,3])
    houses.append(("집",hx,hz,hx+8,hz+8,random.choice([1,1,2]),"#a98a6c","",""))
old=garages+houses
ROADS=[(-200,-80,200,-70),(60,-200,72,200),(-200,68,200,78),(-98,-62,-88,200),(-200,88,-98,96),(72,-110,200,-102)]
RAIL=(-66,-200,-54,-120)
SQUARE=(-28,-36,58,26)
FIELD=(88,-40,150,30)
COURT=[(-184,-174,-104,-104),(102,110,158,176)]
EXTRACTS=[(45,-16,"옥상 헬기장","전력 필요 · 엘리베이터"),(66,196,"남쪽 검문소",""),(-198,82,"하천 배수관","어두움"),]
TRANSIT=(-60,-196,"철도 터널 → 강변 발전소","트랜짓")
SPAWNS=[(-198,-30,0),(-198,150,0),(10,198,-90),(130,-198,90)]
SUBST=(-20,-32,30,22)
RAD=[(172,-200,200,200)]
HEAPS=[(-70,-100,8,"흙더미"),(20,110,9,"무너진 패널 아파트 잔해"),(170,-60,6,"")]

# ---- 블록 사이 생활 흔적
PARK=(-18,-190,54,-92)
MARKET=(-74,108,-8,144)
def inrect(x,z,r,m=0): return r[0]-m<=x<=r[2]+m and r[1]-m<=z<=r[3]+m
def blocked(x,z,m=2.5):
  if any(inrect(x,z,b[1:5],m) for b in B+old): return True
  if any(inrect(x,z,r,1.5) for r in ROADS): return True
  if inrect(x,z,SQUARE) or inrect(x,z,FIELD) or inrect(x,z,RAIL,3) or inrect(x,z,MARKET,1) or inrect(x,z,RAD[0]): return True
  if any(inrect(x,z,p,0.5) for p in plots): return False
  return abs(x)>197 or abs(z)>197
random.seed(5)
TREES=[]
for (x0,z0,x1,z1) in ROADS:
  horiz=(x1-x0)>(z1-z0)
  L=(x1-x0) if horiz else (z1-z0)
  t=4
  while t<L:
    for side in (-5,5):
      x,z=((x0+t, (z0 if side<0 else z1)+side) if horiz else ((x0 if side<0 else x1)+side, z0+t))
      if not blocked(x,z): TREES.append((x,z))
    t+=random.choice([8,9,10])
for i in range(900):
  x=random.uniform(PARK[0],PARK[2]); z=random.uniform(PARK[1],PARK[3])
  if i%3==0 and not blocked(x,z): TREES.append((x,z))
for c in COURT:
  for i in range(40):
    x=random.uniform(c[0]+6,c[2]-6); z=random.uniform(c[1]+6,c[3]-6)
    if not blocked(x,z,4): TREES.append((x,z))
for i in range(140):
  x=random.uniform(-195,195); z=random.uniform(-195,195)
  if not blocked(x,z,4) and not inrect(x,z,PARK): TREES.append((x,z))
# 지상 난방 배관 (넘어가거나 숨을 수 있는 엄폐물, 도로 위로는 ㄷ자로 높이 넘어감)
PIPES=[[(-104,-112),(-80,-112),(-80,-40)],[(-80,-40),(-30,-40)],[(54,-88),(80,-88),(80,60)],[(80,60),(80,92)],[(-8,60),(-8,100),(58,100)],[(-104,100),(-104,92)]]
pipe_boxes=[]
for pl in PIPES:
  for (a,b) in zip(pl,pl[1:]):
    x0,x1=sorted([a[0],b[0]]); z0,z1=sorted([a[1],b[1]])
    pipe_boxes.append(("배관",x0-0.7,z0-0.7,x1+0.7,z1+0.7,0.5,"#c9a27a","",""))
CARS=[]
for i in range(400):
  r=random.choice(ROADS); horiz=(r[2]-r[0])>(r[3]-r[1])
  if horiz: x=random.uniform(r[0]+5,r[2]-5); z=random.choice([r[1]+1.5,r[3]-1.5]); w,d=4.5,2
  else: z=random.uniform(r[1]+5,r[3]-5); x=random.choice([r[0]+1.5,r[2]-1.5]); w,d=2,4.5
  if any(inrect(x,z,q,3) for q in ROADS if q!=r): continue
  if len(CARS)<34: CARS.append(("차",x-w/2,z-d/2,x+w/2,z+d/2,0.5,random.choice(["#7d5a48","#5f6f63","#6b6f80","#8a7a52"]),"",""))
STALLS=[]
for zz in range(112,142,8):
  for xx in range(-70,-12,5): STALLS.append(("가판",xx,zz,xx+3.6,zz+2.6,0.7,"#9c7d6a","",""))
KIOSKS=[("매점",-96,-86,-92,-83,1,"#5b7a8c","",""),("정류장",40,80,48,82,1,"#6b8c5b","",""),("매점",74,-64,78,-61,1,"#5b7a8c","",""),("정류장",-60,62,-52,64,1,"#6b8c5b","","")]
SMALL=pipe_boxes+CARS+STALLS+KIOSKS
W,H=2600,1960
S=3.0; OX=100; OY=190
def P(x,z): return (OX+(x+200)*S, OY+(z+200)*S)
o=[]
o.append(f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" font-family="{FONT}"><rect width="{W}" height="{H}" fill="#f4f1ea"/>')
o.append(f'<text x="80" y="90" font-size="46" fill="#222">두 번째 맵 「원전 위성도시」 배치 초안 · 400m × 400m</text>')
o.append(f'<text x="80" y="140" font-size="24" fill="#666">위에서 내려다본 평면도 · 동쪽 담장 너머가 원자력발전소 · 건물 위치와 크기는 블록아웃 단계에서 걸어 보며 조정</text>')
def rect(x0,z0,x1,z1,fill,stroke="none",sw=0,extra=""):
  a=P(x0,z0);b=P(x1,z1)
  return f'<rect x="{a[0]:.1f}" y="{a[1]:.1f}" width="{b[0]-a[0]:.1f}" height="{b[1]-a[1]:.1f}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}" {extra}/>'
def text(x,z,t,size=26,fill="#222",anchor="middle",dy=0,weight="normal"):
  p=P(x,z)
  return f'<text x="{p[0]:.1f}" y="{p[1]+dy:.1f}" font-size="{size}" fill="{fill}" text-anchor="{anchor}" font-weight="{weight}" paint-order="stroke" stroke="#f4f1ea" stroke-width="5">{t}</text>'
o.append(rect(-200,-200,200,200,"#dcd5c2","#555",6))
for r in RAD: o.append(rect(*r,"#e8cf86",extra='opacity="0.75"'))
for c in COURT: o.append(rect(*c,"#c9d0a6"))
o.append(text(-130,-136,"안뜰 (놀이터·나무)",18,"#55602f"))
o.append(rect(*SQUARE,"#e6e1d6","#b5ab98",2))
o.append(text(8,-24,"중앙 광장",26,"#6a604e"))
o.append(rect(*FIELD,"#b9c48f","#8a9a5f",2))
o.append(text(119,8,"경기장",28,"#4d5a2a")); o.append(text(119,18,"트인 곳 · 광신도 낙진 제단",19,"#4d5a2a"))
for r in ROADS: o.append(rect(*r,"#a39b8c"))
o.append(rect(*RAIL,"#8a7f70"))
for z in range(-198,-120,4):
  a=P(RAIL[0],z);b=P(RAIL[2],z); o.append(f'<line x1="{a[0]}" y1="{a[1]}" x2="{b[0]}" y2="{b[1]}" stroke="#5b4a3a" stroke-width="3"/>')
o.append(rect(*SUBST,"#3c4a63","#3c4a63",4,extra='opacity="0.25" stroke-dasharray="14 10"'))
o.append(text(5,-2,"광장 지하 · 변전소",20,"#2a3a58")); o.append(text(5,4,"(땅 밑) 어둠 · 변이체",17,"#2a3a58"))
for (x,z,r,n) in HEAPS:
  p=P(x,z); o.append(f'<ellipse cx="{p[0]}" cy="{p[1]}" rx="{r*S*1.3}" ry="{r*S}" fill="#a7987c" opacity="0.8"/>')
  if n: o.append(text(x,z+r+6,n,18,"#5b4c33"))
o.append(rect(*PARK,"#c2cc9e"))
o.append(rect(*MARKET,"#d9cfb9","#a8987c",1.5))
for p in plots: o.append(rect(*p,"#cfd3a8","#8a7a55",1.5,extra='stroke-dasharray="5 4"'))
for b in SMALL: o.append(rect(*b[1:5],b[6],"#0004",0.8))
for (x,z) in TREES:
  p=P(x,z); o.append(f'<circle cx="{p[0]:.1f}" cy="{p[1]:.1f}" r="{random.choice([5,6,7])}" fill="#6f8f4e" opacity="0.85"/>')
o.append(text(18,-176,"자작나무 공원 (숲)",22,"#3d5a22"))
o.append(text(-41,105,"시장 가판대",20,"#5b4532"))
for b in old: o.append(rect(*b[1:5],b[6],"#5e4d3d",1))
o.append(text(-146,-44,"개인주택지 (울타리 텃밭 + 1~2층 집)",24,"#4f3a26",weight="bold"))
o.append(text(-146,100,"차고 단지 (차고 열 사이 통로 6~7m)",24,"#4f3a26",weight="bold"))
o.append(text(-146,200,"밴딧 · 근접전",20,"#4f3a26",dy=-6))
for b in B:
  n,x0,z0,x1,z1,f,c,l,sub=b
  o.append(rect(x0,z0,x1,z1,c,"#333",2.5))
  if l and n!="중앙 타워":
    cx=(x0+x1)/2
    o.append(text(cx,(z0+z1)/2,l,22,"#1d2a3a",dy=4))
    if sub: o.append(text(cx,(z0+z1)/2+7,sub,17,"#5a2020",dy=4))
# plant beyond east
o.append(text(196,-185,"→ 원자력발전소",22,"#7a5a00",anchor="end"))
o.append(text(182,180,"낙진 오염 띠",22,"#7a5a00",anchor="middle"))
for (x,z,n,s) in EXTRACTS:
  p=P(x,z); o.append(f'<circle cx="{p[0]}" cy="{p[1]}" r="20" fill="#2e9e44" stroke="#fff" stroke-width="5"/>')
  if n=="옥상 헬기장":
    o.append(text(57,-19,"중앙 타워 12층",21,"#145a22",anchor="start",weight="bold")); o.append(text(57,-12,"옥상 헬기장 탈출",19,"#145a22",anchor="start")); o.append(text(57,-6,"전력 필요",17,"#145a22",anchor="start")); continue
  o.append(text(x,z-9,n,21,"#145a22",weight="bold"))
  if s: o.append(text(x,z+12,s,17,"#145a22"))
x,z,n,s=TRANSIT; p=P(x,z)
o.append(f'<rect x="{p[0]-20}" y="{p[1]-20}" width="40" height="40" fill="#e07b1a" stroke="#fff" stroke-width="5" transform="rotate(45 {p[0]} {p[1]})"/>')
o.append(text(x+12,z+4,n,21,"#8a4200",anchor="start",weight="bold"))
for (x,z,a) in SPAWNS:
  p=P(x,z); r=math.radians(a)
  pts=[(p[0]+22*math.cos(r),p[1]+22*math.sin(r)),(p[0]+16*math.cos(r+2.4),p[1]+16*math.sin(r+2.4)),(p[0]+16*math.cos(r-2.4),p[1]+16*math.sin(r-2.4))]
  o.append('<polygon points="'+" ".join(f"{a:.1f},{b:.1f}" for a,b in pts)+'" fill="#2b6fd6"/>')
# power line
a=P(28,-10);b=P(43,-16)
o.append(f'<line x1="{a[0]}" y1="{a[1]}" x2="{b[0]}" y2="{b[1]}" stroke="#e2b400" stroke-width="5" stroke-dasharray="10 8"/>')

# scale & north
a=P(-195,200); o.append(f'<line x1="{a[0]}" y1="{a[1]+30}" x2="{a[0]+100*S}" y2="{a[1]+30}" stroke="#333" stroke-width="5"/><text x="{a[0]+150}" y="{a[1]+65}" font-size="22" text-anchor="middle">100m</text><text x="{P(200,0)[0]-10}" y="{a[1]+60}" font-size="24" text-anchor="end">N ↑</text>')
# legend
LX=P(200,0)[0]+60; y=210
def leg(sym,t):
  global y; o.append(sym(LX,y)); o.append(f'<text x="{LX+44}" y="{y+9}" font-size="25" fill="#222">{t}</text>'); y+=52
leg(lambda x,y:f'<circle cx="{x+12}" cy="{y}" r="15" fill="#2e9e44" stroke="#fff" stroke-width="4"/>',"탈출구 (옥상은 전력 필요)")
leg(lambda x,y:f'<rect x="{x}" y="{y-12}" width="24" height="24" fill="#e07b1a" transform="rotate(45 {x+12} {y})"/>',"트랜짓 (다른 맵으로 넘어감)")
leg(lambda x,y:f'<polygon points="{x+24},{y} {x},{y-13} {x},{y+13}" fill="#2b6fd6"/>',"플레이어 스폰 (매번 무작위)")
leg(lambda x,y:f'<rect x="{x}" y="{y-14}" width="28" height="28" fill="#e8cf86"/>',"방사능 오염 (발전소 쪽)")
leg(lambda x,y:f'<rect x="{x}" y="{y-14}" width="28" height="28" fill="#3c4a63" opacity="0.3" stroke="#3c4a63" stroke-dasharray="6 4" stroke-width="3"/>',"지하 공간")
leg(lambda x,y:f'<line x1="{x}" y1="{y}" x2="{x+28}" y2="{y}" stroke="#e2b400" stroke-width="5" stroke-dasharray="8 6"/>',"전력 연결 (변전소 → 타워)")
leg(lambda x,y:f'<circle cx="{x+12}" cy="{y}" r="9" fill="#6f8f4e"/>',"가로수·공원 나무 (시야 가림)")
leg(lambda x,y:f'<rect x="{x}" y="{y-4}" width="28" height="8" fill="#c9a27a"/>',"지상 난방 배관 (허리 높이 엄폐물)")
leg(lambda x,y:f'<rect x="{x+4}" y="{y-6}" width="20" height="12" fill="#7d5a48"/>',"버려진 차·매점·정류장")
y+=20
notes=["구성 (소련식 위성도시)","큰 블록마다 패널 아파트가 넓은 안뜰을 두르고","안뜰 안에 학교·유치원, 한가운데 광장과 문화궁전","가장자리에 차고 단지와 개인주택지","블록 사이: 가로수 길, 난방 배관, 버려진 차,","매점·정류장, 공원 숲, 시장 가판대로 이어짐","","핵심 흐름","1. 광장 지하로 내려가 변전소를 복구","2. 타워 엘리베이터가 움직이고 옥상 문이 열림","3. 위층일수록 좋은 상자, 광신도도 더 많음","4. 옥상 헬기장으로 탈출","","높이","중앙 타워 12층 · 호텔 6층 · 병원 5층","9층·5층 패널 아파트 · 학교 3층 · 주택 1~2층","","적 배치 (초안)","광신도: 중앙 타워, 병원, 경기장 제단","밴딧: 차고 단지, 주택지, 백화점, 역","변이체: 광장 지하 변전소","","트랜짓","철도 터널 ↔ 강변 발전소 철도 터널","보상은 별도 스레드에서 정함"]
for t in notes:
  if t in ("구성 (소련식 위성도시)","핵심 흐름","높이","적 배치 (초안)","트랜짓"): o.append(f'<text x="{LX}" y="{y}" font-size="30" fill="#222">{t}</text>'); y+=46
  else: o.append(f'<text x="{LX}" y="{y}" font-size="23" fill="#333">{t}</text>'); y+=38
o.append('</svg>')
open('/tmp/mapimg/layout.svg','w').write("\n".join(o))

# ---------- isometric
FH=3.0
items=[]
for b in B+old+SMALL: items.append(b)
for (x,z) in TREES: items.append(("나무",x,z,x,z,0,"",""," "))
W2,H2=3200,2200
ang=math.radians(30); sc=3.4; cx0=1560; cy0=1230
def iso(x,z,y=0):
  # view from SW: rotate so north is up-right
  u=(x - z)*math.cos(ang)*sc/1.0*0.86
  v=(x + z)*math.sin(ang)*sc*0.86 - y*sc*1.0
  return (cx0+u, cy0+v)
def poly(pts,fill,stroke="#3333",sw=1,op=1):
  return '<polygon points="'+" ".join(f"{a:.1f},{b:.1f}" for a,b in pts)+f'" fill="{fill}" stroke="{stroke}" stroke-width="{sw}" opacity="{op}"/>'
def shade(c,k):
  c=c.lstrip('#'); r,g,b=[int(c[i:i+2],16) for i in (0,2,4)]
  return '#%02x%02x%02x'%tuple(max(0,min(255,int(v*k))) for v in (r,g,b))
q=[f'<svg xmlns="http://www.w3.org/2000/svg" width="{W2}" height="{H2}" font-family="{FONT}"><rect width="{W2}" height="{H2}" fill="#f4f1ea"/>']
q.append('<text x="70" y="90" font-size="50" fill="#222">두 번째 맵 「원전 위성도시」 입체 조감도 (블록아웃 초안)</text>')
q.append('<text x="70" y="140" font-size="26" fill="#666">남동쪽 하늘에서 내려다본 모습 · 층수대로 쌓은 높이 (한 층 3m) · 동쪽 너머 원자력발전소</text>')
# ground slab
g=[iso(-200,-200),iso(200,-200),iso(200,200),iso(-200,200)]
q.append(poly([iso(-200,200),iso(200,200),iso(200,200,-6),iso(-200,200,-6)],"#b3a98f"))
q.append(poly([iso(200,-200),iso(200,200),iso(200,200,-6),iso(200,-200,-6)],"#9e957d"))
q.append(poly(g,"#dcd5c2","#888",2))
def flat(x0,z0,x1,z1,fill,op=1,stroke="none"):
  q.append(poly([iso(x0,z0),iso(x1,z0),iso(x1,z1),iso(x0,z1)],fill,stroke,2,op))
flat(*RAD[0],"#e8cf86",0.8); flat(*PARK,"#c2cc9e"); flat(*MARKET,"#d9cfb9"); flat(*FIELD,"#b9c48f"); flat(*SQUARE,"#e6e1d6")
for c in COURT: flat(*c,"#c9d0a6")
for p in plots: flat(*p,"#cfd3a8")
for r in ROADS: flat(*r,"#a39b8c")
flat(*RAIL,"#8a7f70")
flat(*SUBST,"#3c4a63",0.18,"#3c4a63")
for (x,z,r,n) in HEAPS:
  pts=[iso(x+r*1.3*math.cos(t/12*math.pi*2), z+r*math.sin(t/12*math.pi*2), 0) for t in range(12)]
  q.append(poly(pts,"#a7987c","none",0,0.9))
  q.append(poly([iso(x+r*0.6*math.cos(t/8*math.pi*2), z+r*0.5*math.sin(t/8*math.pi*2), 3) for t in range(8)],"#958667","none",0,0.9))
# boxes sorted back-to-front (view from SW: far = small (z - x)? viewer at SW => x small, z large near). depth = x - z
def box(x0,z0,x1,z1,h,c):
  top=[iso(x0,z0,h),iso(x1,z0,h),iso(x1,z1,h),iso(x0,z1,h)]
  # visible sides from SW: south (z1) and west (x0)? viewer looks from SW toward NE; screen: u=x-z (right=east/north), v=x+z down = south/east... 
  south=[iso(x0,z1,0),iso(x1,z1,0),iso(x1,z1,h),iso(x0,z1,h)]
  west=[iso(x0,z0,0),iso(x0,z1,0),iso(x0,z1,h),iso(x0,z0,h)]
  east=[iso(x1,z0,0),iso(x1,z1,0),iso(x1,z1,h),iso(x1,z0,h)]
  q.append(poly(east,shade(c,0.72),"#0003",1)); q.append(poly(south,shade(c,0.86),"#0003",1)); q.append(poly(top,c,"#0003",1))
  # floor lines on south face
  if h>3.5:
    for k in range(1,int(h/FH)):
      a=iso(x0,z1,k*FH);b=iso(x1,z1,k*FH); q.append(f'<line x1="{a[0]:.1f}" y1="{a[1]:.1f}" x2="{b[0]:.1f}" y2="{b[1]:.1f}" stroke="#0002" stroke-width="1.2"/>')
      a=iso(x1,z0,k*FH);b=iso(x1,z1,k*FH); q.append(f'<line x1="{a[0]:.1f}" y1="{a[1]:.1f}" x2="{b[0]:.1f}" y2="{b[1]:.1f}" stroke="#0002" stroke-width="1.2"/>')
# which faces visible: v increases with x+z, so screen-down is SE. Viewer from the bottom = SE?? adjust: use (x+z) depth
blist=sorted(items,key=lambda b:(b[3]+b[4]))
for b in blist:
  if b[0]=="나무":
    t=iso(b[1],b[2],0); c=iso(b[1],b[2],5.5)
    q.append(f'<line x1="{t[0]:.1f}" y1="{t[1]:.1f}" x2="{c[0]:.1f}" y2="{c[1]:.1f}" stroke="#6b5a45" stroke-width="2"/>')
    q.append(f'<ellipse cx="{c[0]:.1f}" cy="{c[1]:.1f}" rx="7" ry="9" fill="#6f8f4e" stroke="#4d6a33" stroke-width="1"/>')
  else: box(b[1],b[2],b[3],b[4],b[5]*FH,b[6])
# plant beyond
labels=[]
for b in B:
  if b[7] and "패널" not in b[7] and b[7]!="9층" and b[7]!="유치원": labels.append(((b[1]+b[3])/2,(b[2]+b[4])/2,b[5]*FH+4,b[7],b[8]))
labels.append((-146,20,10,"개인주택지","밴딧"))
labels.append((-146,150,8,"차고 단지","밴딧 · 좁은 통로"))
labels.append((-140,-140,20,"1구역 (마이크로라이온)","패널 아파트 · 안뜰 · 학교"))
labels.append((119,-10,2,"경기장 · 낙진 제단","광신도"))
labels.append((18,-140,8,"자작나무 공원","숲 · 시야 가림"))
labels.append((-41,126,4,"시장 가판대",""))
labels.append((0,10,1,"광장 지하 변전소","어둠 · 변이체"))
labels.append((124,143,30,"2구역 (마이크로라이온)","9층 패널 아파트 · 안뜰 · 유치원"))
def tag(x,z,y,t,s,col="#222"):
  p=iso(x,z,y); w=max(len(t),len(s)*0.8)*26+30; hh=44 if not s else 70
  q.append(f'<rect x="{p[0]-w/2:.0f}" y="{p[1]-hh:.0f}" width="{w:.0f}" height="{hh}" rx="6" fill="#ffffffe8" stroke="#bbb"/>')
  q.append(f'<text x="{p[0]:.0f}" y="{p[1]-hh+31:.0f}" font-size="26" text-anchor="middle" fill="{col}">{t}</text>')
  if s: q.append(f'<text x="{p[0]:.0f}" y="{p[1]-10:.0f}" font-size="19" text-anchor="middle" fill="#666">{s}</text>')
for (x,z,y,t,s) in labels: tag(x,z,y,t,s)
for (x,z,n,s) in EXTRACTS:
  yb=36*1 if n=="옥상 헬기장" else 0
  y0=12*FH if n=="옥상 헬기장" else 0
  a=iso(x,z,y0); b=iso(x,z,y0+40)
  q.append(f'<line x1="{a[0]}" y1="{a[1]}" x2="{b[0]}" y2="{b[1]}" stroke="#55e07a" stroke-width="16" opacity="0.6"/>')
  q.append(f'<ellipse cx="{a[0]}" cy="{a[1]}" rx="22" ry="11" fill="#2e9e44"/>')
  tag(x,z,y0+48,n+" 탈출",s,"#145a22")
x,z,n,s=TRANSIT; a=iso(x,z,0); b=iso(x,z,30)
q.append(f'<line x1="{a[0]}" y1="{a[1]}" x2="{b[0]}" y2="{b[1]}" stroke="#f0a050" stroke-width="16" opacity="0.7"/>')
tag(x,z,36,"철도 터널 트랜짓","→ 강변 화력발전소","#8a4200")
# plant on horizon beyond east edge
for (px,pz,r) in [(250,-120,26),(250,-40,26)]:
  base=iso(px,pz,0)
  for k in range(0,30,2):
    pass
  c=iso(px,pz,30)
  q.append(f'<rect x="{c[0]-r*2.6:.0f}" y="{c[1]:.0f}" width="{r*5.2:.0f}" height="{30*sc:.0f}" fill="#c9c6bd" stroke="#888"/>')
  q.append(f'<ellipse cx="{c[0]:.0f}" cy="{c[1]:.0f}" rx="{r*2.6:.0f}" ry="{r*1.9:.0f}" fill="#d6d3ca" stroke="#888"/>')
tag(262,-40,60,"원자력발전소 (맵 밖 배경)","낙진의 근원","#7a5a00")
q.append('</svg>')
open('/tmp/mapimg/iso.svg','w').write("\n".join(q))
