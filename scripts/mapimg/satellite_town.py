import json, math
FONT="'WenQuanYi Zen Hei', sans-serif"
# ---- map data (x east, z south, meters, bounds -200..200)
B=[ # name, x0,z0,x1,z1, floors, color, label, sub
 ("역사",-100,-165,-78,-135,1,"#b9a58a","위성도시역","밴딧"),
 ("학교 본관",-30,-188,60,-170,3,"#c9b37a","중학교 (3층)","광신도 일부"),
 ("학교 서관",-30,-170,-14,-140,3,"#c9b37a","",""),
 ("학교 동관",44,-170,60,-140,3,"#c9b37a","",""),
 ("체육관",70,-185,98,-160,2,"#bfa86f","체육관",""),
 ("병원",105,-150,160,-95,5,"#d8d8d0","병원 (5층)","광신도 · 의약품"),
 ("방사선과",160,-140,182,-112,1,"#e0c070","방사선과","오염 · 고급 루트"),
 ("101동",-62,-42,-14,-30,6,"#a9b7c8","101동",""),
 ("102동",-62,2,-14,14,6,"#a9b7c8","102동",""),
 ("중앙 타워",18,-34,44,-8,12,"#7f93ad","중앙 타워 (12층)","광신도 본거지"),
 ("103동",76,-42,124,-30,6,"#a9b7c8","103동",""),
 ("104동",76,2,124,14,6,"#a9b7c8","104동",""),
 ("관리동",20,10,44,24,1,"#a9b7c8","",""),
 ("쇼핑센터",-30,112,82,160,2,"#c98f8a","쇼핑센터 (2층)","밴딧 · 상점 루트"),
 ("주유소",150,40,172,58,1,"#b5b5aa","주유소",""),
]
# old town alleys grid
import random
random.seed(4)
old=[]
x=-188
while x<-100:
  w=random.choice([9,10,12]); z=-70
  while z<92:
    d=random.choice([8,10,12])
    if not (z< -40 and x>-130):
      old.append(("빌라",x,z,x+w,z+d,random.choice([2,2,3,3,4]),"#b08f74","",""))
    z+=d+random.choice([3.5,4,4])
  x+=w+random.choice([3.5,4,5])
ROADS=[(-200,66,200,76),(60,-200,70,200),(-200,-66,60,-58),(140,76,150,200),(-200,96,-30,104)]
RAIL=(-126,-200,-112,-120)
FIELD=(-30,-132,60,-80)
EXTRACTS=[(31,-21,"옥상 헬기장","전력 필요 · 엘리베이터"),(145,196,"남쪽 톨게이트",""),(-198,150,"하천 배수관","어두움"),]
TRANSIT=(-119,-196,"철도 터널 → 강변 발전소","트랜짓")
SPAWNS=[(-198,-110,0),(-198,40,0),(-90,198,-90),(100,-198,90)]
SUBST=(-4,28,58,62)  # underground substation footprint
RAD=[(165,-200,200,200)]
HEAPS=[(-75,40,9,"무너진 빌라 잔해"),(100,40,7,"잔해 더미"),(-55,-110,8,"흙더미"),(120,-60,6,"")]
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
o.append(rect(*FIELD,"#cdb98f","#a8915f",2))
o.append(text(15,-100,"운동장",28,"#6d5a2e")); o.append(text(15,-88,"트인 곳 · 광신도 낙진 제단",20,"#6d5a2e"))
for r in ROADS: o.append(rect(*r,"#a39b8c"))
o.append(rect(*RAIL,"#8a7f70"))
for z in range(-198,-120,4):
  a=P(-126,z);b=P(-112,z); o.append(f'<line x1="{a[0]}" y1="{a[1]}" x2="{b[0]}" y2="{b[1]}" stroke="#5b4a3a" stroke-width="3"/>')
o.append(rect(*SUBST,"#3c4a63","#3c4a63",4,extra='opacity="0.25" stroke-dasharray="14 10"'))
o.append(text(27,52,"지하 주차장 · 지하 변전소",22,"#2a3a58")); o.append(text(27,59,"(땅 밑) 어둠 · 변이체",19,"#2a3a58"))
for (x,z,r,n) in HEAPS:
  p=P(x,z); o.append(f'<ellipse cx="{p[0]}" cy="{p[1]}" rx="{r*S*1.3}" ry="{r*S}" fill="#a7987c" opacity="0.8"/>')
  if n: o.append(text(x,z+r+6,n,18,"#5b4c33"))
for b in old: o.append(rect(*b[1:5],b[6],"#6b5442",1.5))
o.append(text(-145,-82,"구시가지 골목 (2~4층 빌라·상가)",28,"#5a3e2a",weight="bold"))
o.append(text(-145,112,"골목 폭 3.5~5m · 근접전 · 밴딧",21,"#5a3e2a"))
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
  if n=="옥상 헬기장": n,s="중앙 타워 12층 · 옥상 헬기장","전력 필요 · 광신도 본거지"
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
a=P(27,45);b=P(31,-21)
o.append(f'<line x1="{a[0]}" y1="{a[1]}" x2="{b[0]}" y2="{b[1]}" stroke="#e2b400" stroke-width="5" stroke-dasharray="10 8"/>')
o.append(text(36,20,"전력 →",18,"#806400",anchor="start"))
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
y+=20
notes=["핵심 흐름","1. 지하 주차장으로 내려가 변전소를 복구","2. 타워 엘리베이터가 움직이고 옥상 문이 열림","3. 위층일수록 좋은 상자, 광신도도 더 많음","4. 옥상 헬기장으로 탈출","","높이","타워 12층 · 아파트 6층 · 병원 5층","학교 3층 · 쇼핑센터 2층 · 빌라 2~4층","","적 배치 (초안)","광신도: 중앙 타워, 병원, 운동장 제단","밴딧: 구시가지, 쇼핑센터, 역","변이체: 지하 주차장·변전소","","트랜짓","철도 터널 ↔ 강변 발전소 철도 터널","보상은 별도 스레드에서 정함"]
for t in notes:
  if t in ("핵심 흐름","높이","적 배치 (초안)","트랜짓"): o.append(f'<text x="{LX}" y="{y}" font-size="30" fill="#222">{t}</text>'); y+=46
  else: o.append(f'<text x="{LX}" y="{y}" font-size="23" fill="#333">{t}</text>'); y+=38
o.append('</svg>')
open('/tmp/mapimg/layout.svg','w').write("\n".join(o))

# ---------- isometric
FH=3.0
items=[]
for b in B+old: items.append(b)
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
flat(165,-200,200,200,"#e8cf86",0.8); flat(*FIELD,"#cdb98f")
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
for b in blist: box(b[1],b[2],b[3],b[4],b[5]*FH,b[6])
# plant beyond
labels=[]
for b in B:
  if b[7]: labels.append(((b[1]+b[3])/2,(b[2]+b[4])/2,b[5]*FH+4,b[7],b[8]))
labels.append((-145,10,14,"구시가지 골목","밴딧 · 근접전"))
labels.append((40,-90,2,"운동장 · 낙진 제단","광신도"))
labels.append((27,45,1,"지하 변전소 (땅 밑)","어둠 · 변이체"))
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
