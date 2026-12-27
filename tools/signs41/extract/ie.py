"""The expressway signs IE.450 to IE.474 composed from appendix P's printed measures (pages 366-425), cm on the plate -> faces.json.
Their plates are as long as the names on them ask; here with the gazette's own examples. python ie.py [sheet.png]"""
import cv2,json,math,sys,numpy as np
from PIL import ImageFont
from potrace import Bitmap
F={f:ImageFont.truetype(f'font/qcvn41-{f}.ttf',1000) for f in('gt1','gt2')}
n=lambda v: f'{round(v*100):d}'
poly=lambda *P: 'M'+'L'.join(f'{n(x)} {n(y)}' for x,y in P)+'z'
rect=lambda x,y,w,h: poly((x,y),(x+w,y),(x+w,y+h),(x,y+h))
def rr(x,y,w,h,r): r_=n(r); return f'M{n(x+r)} {n(y)}h{n(w-2*r)}a{r_} {r_} 0 0 1 {r_} {r_}v{n(h-2*r)}a{r_} {r_} 0 0 1 -{r_} {r_}h-{n(w-2*r)}a{r_} {r_} 0 0 1 -{r_} -{r_}v-{n(h-2*r)}a{r_} {r_} 0 0 1 {r_} -{r_}z'
def disc(x,y,r): r_=n(r); return f'M{n(x-r)} {n(y)}a{r_} {r_} 0 1 1 {n(2*r)} 0a{r_} {r_} 0 1 1 -{n(2*r)} 0z'
def arrow(x,y,deg,total,L,half,inner,stem):
    "tip at (x, y), pointing deg (0 = up, 45 = up right)"
    a=math.radians(deg); d=(math.sin(a),-math.cos(a)); q=(math.cos(a),math.sin(a)); P=lambda u,v:(x-d[0]*u+q[0]*v,y-d[1]*u+q[1]*v)
    return poly(P(0,0),P(L,half),P(inner,stem/2),P(total,stem/2),P(total,-stem/2),P(inner,-stem/2),P(L,-half))
def icon(page,k):
    "the k-th framed square of a page of appendix P as black outlines, 75 cm wide"
    g=cv2.imread(f'pages/r{page:03}.png',0); N,lab,st,_=cv2.connectedComponentsWithStats((g>140).astype(np.uint8),connectivity=4); B=sorted((tuple(st[i][:4]) for i in range(1,N) if 330<st[i][2]<760 and abs(st[i][2]/st[i][3]-1)<.13),key=lambda b:b[1])
    x,y,w,h=B[k]; a=g[y:y+h,x:x+w]<140; N,lab,st,_=cv2.connectedComponentsWithStats(a.astype(np.uint8)); a=np.isin(lab,[i for i in range(1,N) if st[i][4]>60 and st[i][0]>0 and st[i][1]>0 and st[i][0]+st[i][2]<w and st[i][1]+st[i][3]<h]); a=cv2.resize(a.astype(np.uint8)*255,None,fx=3,fy=3,interpolation=cv2.INTER_CUBIC)<127
    sx,sy=71/w/3,71/h/3; o=''; f=lambda p:f'{(p.x*sx+2)*100:.0f} {(p.y*sy+2)*100:.0f}'
    for c in Bitmap(a).trace(turdsize=20,alphamax=1.,opttolerance=.6):
        o+='M'+f(c.start_point)
        for s in c.segments: o+=f'L{f(s.c)}L{f(s.end_point)}' if s.is_corner else f'C{f(s.c1)} {f(s.c2)} {f(s.end_point)}'
        o+='z'
    return o
ICON={}
def moved(d,dx,dy,k=1.): # (absolute M L C only)
    import re; i=[0]
    def f(m): i[0]+=1; return n((float(m[0])/100)*k+(dx if i[0]%2 else dy))
    return re.sub(r'-?\d+(?:\.\d+)?',f,d)
class Plate:
    def __init__(s,code,W,H,ground='green',**k): s.r={'code':code,'shape':'rect','w':round(W*100),'h':round(H*100),'layers':[[ground,'*']],'text':[],**k}; s.W,s.H,s.g=W,H,ground
    def fill(s,c,*d): s.r['layers'].append([c,''.join(d)]); return s
    def panels(s,*hs): # 3 cm of ground, a white line of 5 cm, corners of radius 10 (page 371)
        s.fill('white',rr(3,3,s.W-6,s.H-6,13)); y=8; o=[]
        for h in hs: o.append(rr(8,y,s.W-16,h,8)); y+=h+5
        assert abs(y+3-s.H)<.01,(s.r['code'],y+3,s.H); return s.fill(s.g,*o)
    def put(s,t,x,y,h,at='l',f='gt2',c='white',k=None,sx=1.):
        "a line of text; y: the capitals' top"
        w=F[f].getlength(t)*h/1000*sx; x-={'l':0,'m':w/2,'r':w}[at]; s.r['text'].append({'t':t,'f':f,'h':round(h*100),'s':round(sx,3),'x':round(x*100),'y':round((y+h)*100),'c':c,**({'k':k} if k else {})}); return w
    def many(s,v,u,x,y,h,hu,at='l',k='distance'):
        "a number and its unit in smaller letters"
        gap=h*.28; a,b=F['gt2'].getlength(v)*h/1000,F['gt2'].getlength(u)*hu/1000; w=a+gap+b; x-={'l':0,'m':w/2,'r':w}[at]; s.put(v,x,y,h,k=k); s.put(u,x+a+gap,y+h-hu,hu); return w
    def shield(s,t,x,y,w=120,h=55,c='yellow',k='route'):
        s.fill('white',rect(x,y,w,h)).fill('black',rect(x+1.2,y+1.2,w-2.4,h-2.4)).fill(c,rect(x+2.6,y+2.6,w-5.2,h-5.2)); H=h*.61; W=F['gt2'].getlength(t)*H/1000; q=min(1.,(w-12)/W); s.put(t,x+w/2,y+(h-H)/2,H,'m',c='black',k=k,sx=q)
    def way(s,x,y,end=False,w=70): # the expressway's symbol, page 374 (1750 x 2500 mm)
        k=w/175; P=lambda *p: poly(*((x+a/10*k,y+b/10*k) for a,b in p)); M=lambda *p: P(*p)+P(*((1750-a,b) for a,b in p))
        s.fill('white',rect(x,y,w,250*k)).fill('green',P((40,40),(1710,40),(1710,2460),(40,2460)))
        s.fill('white',M((750,248),(845,248),(824,738),(622,738)),P((122,770),(1628,770),(1628,890),(1560,915),(1510,935),(1510,1000),(1420,1000),(1420,950),(1150,930),(875,922),(600,930),(330,950),(330,1000),(240,1000),(240,935),(190,915),(122,890)),M((568,962),(811,940),(750,2250),(250,2250)))
        if end: s.fill('red',P((40,2460),(40,2300),(1600,40),(1710,40),(1710,200),(150,2460)))
    def icon(s,name,x,y,w=75):
        d=ICON.setdefault(name,icon(*{'fuel':(388,0),'food':(388,1),'info':(389,0),'repair':(385,1),'plane':(398,0),'golf':(401,0)}[name])); k=w/75
        s.fill('black',rr(x,y,w,w,5*k)).fill('white',rr(x+2*k,y+2*k,w-4*k,w-4*k,3.4*k)).fill('black',moved(d,x,y,k))
    def box(s,a,b,x,y,w): # a service's blue board, 100 cm high (pages 383, 394)
        s.fill('white',rr(x,y,w,100,3)).fill('blue',rr(x+3,y+3,w-6,94,1.5))
        for t,h,t0 in((a,33,14.5),(b,25,60.5)): q=min(1.,(w-14)/(F['gt1'].getlength(t)*h/1000)); s.put(t,x+w/2,y+t0,h,'m',f='gt1',sx=q)
    def exit(s,x,y): # LỐI RA, page 377: 150 wide, on the plate 100 high (page 375)
        s.fill('white',rr(x,y,150,100,3)).fill('black',rr(x+1.5,y+1.5,147,97,2.5)).fill('yellow',rr(x+4.5,y+4.5,141,91,1)); s.put('LỐI RA',x+75,y+14,33,'m',f='gt1',c='black'); s.put('EXIT',x+75,y+61,25,'m',f='gt1',c='black')
    def fork(s,x,y,head,h,st,foot,tipx,ax,L,half):
        "ahead and off to the right: ax the stem's middle, st its width, foot: where the branch leaves it"
        r=ax+st/2; ay=h-foot-st*.7071; ty=ay-(tipx-r); tot=(tipx-ax)*1.4142
        s.fill('white',arrow(x+ax,y,0,h,L,half,L*.86,st) if head else rect(x+ax-st/2,y,st,h)).fill('white',arrow(x+tipx,y+ty,45,tot,L,half,L*.86,st))
    def turn(s,x,y,h=63.): # the arrow to the exit, up right (page 384), its box h high round (x, y)
        k=h/63.3; e=h/2; s.fill('white',arrow(x+e,y-e,45,80*k,38.5*k,22*k,33*k,19*k))
    def down(s,x,y,h=55): s.fill('white',arrow(x,y+h/2,180,h,38,41,29,17))
wd=lambda t,h,f='gt2': F[f].getlength(t)*h/1000
def build():
    O={}
    def P(code,W,H,*a,**k): p=Plate(code,W,H,*a,**k); O[code]=p.r; return p
    # 450: the scheme and the road's numbers
    for c,H1,ex in(('IE.450a',33,73),('IE.450b',33,0)):
        inner=33+33+33+55+33+170+33+ex; R=wd('TRUNG LƯƠNG',33); W=16+33+125+33+120+33+R+33; p=P(c,W,inner+16,'blue').panels(inner)
        y=8+33; p.put('ĐỨC HÒA',41,y,33,k='name'); y+=66; p.shield('ĐT.830',41,y,c='white',k='road'); y+=88; p.fork(41,y,1,170,21,35,125,26,45,26); p.shield('CT.01',199,y+14); cx=W-8-33-R/2
        p.way(cx-35,47); p.put('TP. HCM',cx,184,33,'m',k='name2'); p.put('TRUNG LƯƠNG',cx,250,33,'m',k='name3')
        if ex: p.many('500','m',41,y+203,40,25)
    # 451-453: number, names and symbol; under them entrance, speeds or end
    for c,g,end in(('IE.451a','blue',0),('IE.451b','blue',0),('IE.452','green',0),('IE.453a','green',1),('IE.453b','green',1)):
        R=wd('TRUNG LƯƠNG',33); W=16+33+120+33+R+33+70+33; p=P(c,W,207+160+21,g).panels(207,160); p.shield('CT.01',41,8+76); cx=41+120+33+R/2; p.put('TP. HCM',cx,41,33,'m',k='name'); p.put('TRUNG LƯƠNG',cx,107,33,'m',k='name2'); p.put('EXPRESSWAY',cx,165,25,'m'); p.way(W-8-33-70,8+53.5,end)
        y=220
        if c=='IE.452':
            for i,(t,a,b,k) in enumerate((('100','red','white','speed'),('60','blue',None,'min'))): x=8+(W-16)*(i+1)/3; p.fill(a,disc(x,y+80,60)); b and p.fill(b,disc(x,y+80,43)); p.put(t,x,y+60,40,'m',c='black' if b else 'white',f='gt1' if b else 'gt2',k=k)
        else:
            a,b=('KẾT THÚC','END') if end else('LỐI VÀO','ENTRANCE')
            if c.endswith('a'): p.put(a,41,y+30,40); p.put(b,41,y+100,30); p.many('500','m',W-41,y+60,40,25,'r')
            else: p.put(a,W/2,y+30,40,'m'); p.put(b,W/2,y+100,30,'m')
    p=P('IE.453c',175,250); p.way(0,0,1,175)
    # 454, 455: exits
    W=16+20+150+40+wd('BẾN LỨC',40)+40+wd('2',40)+11+wd('km',33)+20; p=P('IE.454',W,140+220+21).panels(140,220); p.exit(28,28); x=28+150+40; x+=p.put('BẾN LỨC',x,58,40,k='name')+40; p.many('2','km',x,58,40,33); p.fork(28,173,0,180,20,35,150,10,50,26); p.put('TT. BẾN LỨC',218,193,40,k='name2'); p.put('TT. ĐỨC HÒA',218,273,40,k='name3')
    for c,L in(('IE.455a',(('BẾN LỨC','16'),('CHỢ ĐỆM','27'))),('IE.455b',(('THÂN CỬU NGHĨA','7'),('TÂN AN','18'),('BẾN LỨC','40')))):
        R=max(wd(a,33) for a,_ in L); W=16+20+150+40+R+40+wd('40',40)+11+wd('km',33)+20; p=P(c,W,145*len(L)+11).panels(*[140]*len(L))
        for i,(a,b) in enumerate(L): y=8+145*i; p.exit(28,y+20); p.put(a,218,y+53.5,33,k='name'+(str(i+1) if i else '')); p.many(b,'km',W-28,y+50,40,33,'r',k='distance'+(str(i+1) if i else ''))
    # 456-459: rest areas, parking, sights
    for c in('IE.456a','IE.456b','IE.456c'):
        W=16+20+250+33+max(wd('THÂN CỬU',33),wd('NGHĨA',33))+20; hs=(140,115) if c[-1]=='c' else(140,115,100); p=P(c,W,sum(hs)+5*len(hs)+11).panels(*hs); p.box('TRẠM DỪNG NGHỈ','REST AREA',28,28,250); p.put('THÂN CỬU',311,8+28,33,k='name'); p.put('NGHĨA',311,8+79,33,k='name2')
        for i,q in enumerate(('fuel','food','info','repair')): p.icon(q,28+(W-56-75)*i/3,153+20)
        if c[-1]=='a': p.many('750','m',W/2,273+30,40,25,'m')
        if c[-1]=='b': p.turn(W/2,273+50)
    for c in('IE.457a','IE.457b'): # (page 384: 159 x 217, two fields of 100)
        p=P(c,159,217).fill('white',rr(3,3,153,211,8)).fill('green',rr(6,6,147,100,5),rr(6,111,147,100,5)); p.put('P',79.5,6+12.5,75,'m')
        if c[-1]=='a': p.many('750','m',79.5,141,40,25,'m')
        else: p.turn(79.5,161)
    L=(('TÂN AN','7'),('BẾN LỨC','18'),('THÂN CỬU NGHĨA','40')); W=16+20+250+40+wd(L[2][0],33)+40+wd('40',40)+11+wd('km',33)+20; p=P('IE.458',W,446).panels(140,140,140)
    for i,(a,b) in enumerate(L): y=8+145*i; p.box('TRẠM DỪNG NGHỈ','REST AREA',28,y+20,250); p.put(a,318,y+53.5,33,k='name'+(str(i+1) if i else '')); p.many(b,'km',W-28,y+50,40,33,'r',k='distance'+(str(i+1) if i else ''))
    for c in('IE.459a','IE.459b'):
        W=16+20+180+40+wd('BẾN LỨC',40)+20; p=P(c,W,261).panels(140,100); p.box('KHU DU LỊCH','TOURIST AREA',28,28,180); p.put('BẾN LỨC',248,58,40,k='name')
        if c[-1]=='a': p.many('750','m',W/2,183,40,25,'m')
        else: p.turn(W/2,203)
    # 460 and the plates of other roads: kilometres (figure I.3, page 224)
    for c,H,v,g in(('IE.460a',60,'5',9),('IE.460b',94,'55',9),('IE.460c',128,'555',9),('KM.3a',60,'5',9),('KM.3b',94,'55',9),('KM.3c',128,'555',9)):
        p=P(c,30,H,'green' if c[0]=='I' else 'blue'); p.r['ring']=[[round((X+4*math.cos(math.radians(a+t)))/30,4),round((Y+4*math.sin(math.radians(a+t)))/H,4)] for X,Y,a in((4,4,180),(26,4,270),(26,H-4,0),(4,H-4,90)) for t in(0,30,60,90)]; p.fill('white',rr(0,0,30,H,4)).fill(p.g,rr(1.2,1.2,27.6,H-2.4,2.8)); p.put('Km',15,9,10,'m')
        for i,t in enumerate(v): p.put(t,15,26+i*(25+g),25,'m',k='km'+(str(i+1) if i else ''))
    # 461, 463c, 464b: services and exits; the pointed boards (120 degrees, a white band of 25 at 8,5 from the edge)
    for c in('IE.461a','IE.461b'):
        T=('SÂN BAY','LONG THÀNH','CLB GÔN','LONG BÌNH'); R=max(wd(t,33) for t in T); W=16+33+R+33+75+33; hs=(33*7+2*16.5,100); p=P(c,W,sum(hs)+21).panels(*hs); y=41
        for i,t in enumerate(T): p.put(t,41,y,33,k='name'+(str(i+1) if i else '')); y+=33+(33 if i%2 else 16.5)
        for i,q in enumerate(('plane','golf')): p.icon(q,W-8-33-75,41+41.25-37.5+i*115.5)
        y=8+hs[0]+5
        if c[-1]=='a': p.many('750','m',W/2,y+30,40,25,'m')
        else: p.turn(W/2,y+50)
    def point(c,W0,H,g='green'):
        t=H/2*math.tan(math.pi/6); W=W0+t; p=P(c,W,H,g); p.r['shape']='right'; p.r['tip']=round(t*100); e=1/math.cos(math.pi/6)
        q=lambda d,y:(W-t*abs(y-H/2)/(H/2)-d*e,y); ring=lambda d: poly((d,d),q(d,d),q(d,H/2),q(d,H-d),(d,H-d)); p.fill('white',ring(1.5)).fill(g,ring(5)); p.fill('white',poly(q(8.5,12),q(8.5,H/2),q(8.5,H-12),q(33.5,H-12),q(33.5,H/2),q(33.5,12))); return p
    for c,a,b,q,g in(('IE.461c','SÂN BAY','LONG THÀNH','plane','green'),('IE.461d','CLB GÔN','LONG BÌNH','golf','brown')): p=point(c,8+33+75+33+max(wd(a,33),wd(b,33))+33+15,181,g); p.icon(q,41,53); p.put(a,149,41,33,k='name'); p.put(b,149,107,33,k='name2')
    p=P('IE.462',16+80+wd('THÔNG TIN GIAO THÔNG',33),40+33+25+25+40+40+40+16).panels(243); W=p.W; p.put('THÔNG TIN GIAO THÔNG',W/2,48,33,'m'); p.put('TRAFFIC INFO',W/2,106,25,'m'); p.many('91','MHz',W/2,171,40,33,'m',k='frequency')
    for c in('IE.463a','IE.463b'):
        W=16+66+wd('CÔNG TRÌNH KSTTX',33); p=P(c,W,270).panels(149,100); p.put('CÔNG TRÌNH KSTTX',W/2,41,33,'m'); p.put('WEIGH STATION',W/2,99,25,'m')
        if c[-1]=='a': p.many('750','m',W/2,192,40,25,'m')
        else: p.turn(W/2,212)
    p=point('IE.463c',8+33+wd('CÔNG TRÌNH KSTTX',33)+33+8,165); p.put('CÔNG TRÌNH KSTTX',41,41,33); p.put('WEIGH STATION',41,99,25)
    W=16+80+wd('LONG THÀNH',40); p=P('IE.464a',W,351).panels(230,100); p.shield('CT.01',W/2-75,48,150,70); p.put('LONG THÀNH',W/2,158,40,'m',k='name'); p.down(W/2,293)
    p=point('IE.464b',8+40+wd('TP. TÂN AN',40)+40+10,216); p.put('TP. TÂN AN',48,48,40,k='name'); p.put('LONG AN',48,128,40,k='name2')
    for c,L in(('IE.465a',(('TP. TÂN AN','23'),)),('IE.465b',(('TP. TÂN AN','23'),('TP. MỸ THO','50')))):
        W=16+40+wd('TP. TÂN AN',40)+40+wd('23',40)+11+wd('km',33)+40; H=40+80*(len(L)+1); p=P(c,W,H+16).panels(H); p.shield('ĐT.830',48,40.5,120,55,'white','road'); p.many('8','km',W-48,48,40,33,'r')
        for i,(a,b) in enumerate(L): p.put(a,48,128+80*i,40,k=f'name{i+1 if i else ""}'); p.many(b,'km',W-48,128+80*i,40,33,'r',k=f'distance{i+2}')
    a=wd('TÂN SƠN',40); b=wd('TT. ĐỨC HÒA',40); W=16+40+75+20+max(a,150)+40+190+40+b+40; p=P('IE.466',W,386).panels(370); x=8+40+75+20+max(a,150); p.shield('CT.01',x-150,48,150,70); p.put('TP. HCM',x,158,40,'r',k='name'); p.put('TÂN SƠN',x,238,40,'r',k='name2'); p.put('NHẤT',x,298,40,'r',k='name3'); p.icon('plane',48,250); x+=40; p.fork(x,48,1,290,30,70,190,39,68,39); x+=230; p.shield('ĐT.830',x,48,150,70,'white','road'); p.put('TT. BẾN LỨC',x,158,40,k='name4'); p.put('TT. ĐỨC HÒA',x,238,40,k='name5')
    for c in('IE.467a','IE.467b'):
        W=282; hs=(382,) if c[-1]=='a' else(382,100); p=P(c,W,sum(hs)+5*len(hs)+11).panels(*hs); X,Y=41,41; q=lambda *v: poly(*((X+a,Y+b) for a,b in v))
        p.fill('black',q((6,0),(124,0),(124,47.5),(200,123.5),(200,196),(124,120),(124,200),(6,200))).fill('white',q((0,0),(6,0),(6,200),(0,200)),q((124,0),(130,0),(130,45),(200,115),(200,123.5),(124,47.5)),q((124,200),(124,120),(200,196),(200,200),(195.5,200),(130,134.5),(130,200)),*[rect(X+63.5,Y+t,3,15) for t in range(5,200,30)]).fill('white',arrow(X+35,Y+120,0,80,39,24,36,16),arrow(X+95,Y+120,0,80,39,24,36,16)).fill('yellow',arrow(X+136,Y+95,-45,76,39,24,36,16))
        p.put('NHẬP LÀN',W/2,274,33,'m'); p.put('MERGE LANE',W/2,332,25,'m')
        if c[-1]=='b': p.many('250','m',W/2,425,40,25,'m')
    # 468-470
    for c in 'abc':
        p=P('IE.468'+c,30,90,'black'); d=7.5*math.sqrt(2); o=[]
        for i in range(-3,9):
            if c=='b': y=81.5-2*d*i; o.append(poly((0,y+15),(15,y),(30,y+15),(30,y+15+d),(15,y+d),(0,y+15+d)))
            else: k=107.5-2*d*i; V=[(-9,k+9),(39,k-39),(39,k-39-d),(-9,k+9-d)]; o.append(poly(*[(x if c=='a' else 30-x,y) for x,y in V]))
        p.fill('yellow',*o)
    C=((2,2),(30,2),(58,40),(30,78),(2,78),(30,40))
    P('IE.469a',60,80,'yellow').fill('black',poly(*C)); P('IE.469b',60,80,'yellow').fill('black',poly(*((60-x,y) for x,y in C)))
    P('H.34b1',60,80,'red').fill('white',poly(*C)); P('H.34b2',60,80,'red').fill('white',poly(*((60-x,y) for x,y in C)))
    p=P('IE.470',148,206).panels(190); W=148
    for t,y,h,k in(('KHẨN CẤP',23,20,0),('EMERGENCY',53,15,0),('0904 XXX XXX',173,20,'phone')): p.put(t,W/2,y,h,'m',k=k or None,sx=min(.8,124/wd(t,h)))
    p.fill('white',rr(W/2-37.5,78,75,75,4)).fill('black',moved(sos(),W/2-37.5,78))
    # 471-474
    for c,a,b in(('IE.471','GIỮ KHOẢNG CÁCH AN TOÀN','Keep Safe Distance'),('IE.473','GIẢM TỐC ĐỘ','SLOW DOWN')): W=6+80+wd(a,40); p=P(c,W,186,'black'); p.fill('yellow',rr(3,3,W-6,180,6)); p.put(a,W/2,43,40,'m',c='black'); p.put(b,W/2,113,30,'m',c='black')
    for c,a,b in(('IE.472a','TRẠM THU PHÍ','TOLL PLAZA'),('IE.472b','TRẠM THU PHÍ','TOLL PLAZA'),('IE.474','LỐI RA','EXIT')):
        W=16+80+wd(a,40); hs=(180,) if c[-1]=='b' else(180,100); p=P(c,W,sum(hs)+5*len(hs)+11).panels(*hs); p.put(a,W/2,48,40,'m'); p.put(b,W/2,118,30,'m')
        if c=='IE.472a': p.many('750','m',W/2,223,40,25,'m')
        if c=='IE.474': p.turn(W/2,243,61.5)
    for c,a,b,W,k in(('IE.472c','KHÔNG DỪNG','ETC',230,'green'),('IE.472d','RÚT THẺ','TAKE CARD',160,'black'),('IE.472e','THU PHÍ','PAY TOLL',160,'black')): p=P(c,W,100,'black'); p.fill('yellow',rr(5,5,W-10,90,6)); p.put(a,W/2,16,33,'m',f='gt1',c=k); p.put(b,W/2,62,25,'m',f='gt1',c=k)
    # appendix I: the bodies seen from the front, as high as they stand over the ground; ring: the outline, d: how deep, head: the coloured top, legs
    def body(c,W,H,ring,d,head,**k): p=P(c,W,H,'white'); p.r.update(shape='post',ring=[[round(x/W,4),round(y/H,4)] for x,y in ring],d=d,head=[round(head[0]/H,4),head[1]] if head else None,**k); head and p.fill(head[1],rect(0,0,W,head[0])); return p
    dome=lambda x0,w,n_=16: [(x0+w/2-w/2*math.cos(math.pi*i/n_),w/2-w/2*math.sin(math.pi*i/n_)) for i in range(n_+1)]
    for i,g in enumerate(('red','blue','brown','yellow')):
        a='abcd'[i]; T=('QL.1','ĐT.830','ĐH.10','CD.1')[i]; ink='white'
        for c,W,H,w,d,k in(('KM.1',52,78,40,20,{}),('KM.2',52,95,52,26,{'up':120,'legs':[-15,15]})):
            R=dome((W-w)/2,w); R=R+([(46,73),(52,78),(0,78),(6,73)] if c=='KM.1' else [(52,95),(0,95)]); p=body(c+a,W,H,R,d,(w/2,g),**k); y=w/2
            p.put(T,W/2,y-15.5,4,'m',f='gt1',c=ink,k='road'); p.put('Km 131',W/2,y-9.5,8,'m',f='gt1',c=ink,k='km',sx=.9); p.put('BẮC NINH',W/2,y+12,12,'m',f='gt1',c='black',k='name',sx=min(1.,36/wd('BẮC NINH',12,'gt1'))); p.put('10 km',W/2,y+34,10,'m',f='gt1',c='black',k='distance')
    p=body('H.1',40,60,[(10,5),(20,0),(30,5),(30,55),(40,60),(0,60),(10,55)],20,(15,'red')); p.put('H2',20,24,10,'m',f='gt1',c='black',k='h'); p.fill('black',rect(14,37,12,.9)); p.put('80',20,40,8,'m',f='gt1',c='black',k='km')
    p=body('H.2',20,50,[(0,1.5),(1.5,0),(18.5,0),(20,1.5),(20,43.5),(18.5,45),(13,45),(13,50),(7,50),(7,45),(1.5,45),(0,43.5)],1.5,None); p.put('H2',10,9,10,'m',f='gt2',c='black',k='h'); p.fill('black',rect(4,22,12,.9)); p.put('80',10,25,8,'m',f='gt2',c='black',k='km')
    p=body('MLG',40,50,[(10,3),(20,0),(30,3),(30,35),(40,40),(40,50),(0,50),(0,40),(10,35)],20,(8,'red'))
    for i,t in enumerate(('MỐC','LỘ','GIỚI')): p.put(t,20,11+9*i,6,'m',f='gt1',c='black')
    body('CT',12,70,[(0,0),(12,0),(12,70),(0,70)],12,(10,'red'))
    return O
def sos():
    g=cv2.imread('pages/r418.png',0); H,W=g.shape; N,lab,st,_=cv2.connectedComponentsWithStats((g>235).astype(np.uint8),connectivity=4); b=max((tuple(st[i][:4]) for i in range(1,N) if 250<st[i][2]<700 and abs(st[i][2]/st[i][3]-1)<.1),key=lambda b:b[2]); x,y,w,h=b; m=round(w*.03); a=g[y+m:y+h-m,x+m:x+w-m]<110; a=cv2.resize(a.astype(np.uint8)*255,None,fx=3,fy=3,interpolation=cv2.INTER_CUBIC)<127; o=''; f=lambda p:f'{(p.x/3+m)*7500/w:.0f} {(p.y/3+m)*7500/h:.0f}'
    for c in Bitmap(a).trace(turdsize=40,alphamax=1.,opttolerance=.6):
        o+='M'+f(c.start_point)
        for s in c.segments: o+=f'L{f(s.c)}L{f(s.end_point)}' if s.is_corner else f'C{f(s.c1)} {f(s.c2)} {f(s.end_point)}'
        o+='z'
    return o
if __name__=='__main__':
    A=json.load(open('faces.json')); O=build(); A.pop('IE.469',0); A.update(O); json.dump(A,open('faces.json','w'),ensure_ascii=False,separators=(',',':')); print(len(O),len(A),sum(len(json.dumps(v)) for v in O.values()))
