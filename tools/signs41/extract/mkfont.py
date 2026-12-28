"""gt1/gt2 of QCVN 41:2024 appendix K as two fonts: outlines of DINish (OFL 1.1, DIN 1451), every letter set to the
appendix's left margin, middle and right margin (mm at a letter height of 100 mm); Vietnamese marks composed. 1000 units = 100 mm."""
import json,sys,unicodedata,math
from fontTools.ttLib import TTFont
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.basePen import BasePen
K=json.load(open(sys.argv[1])); D=sys.argv[2]; out=sys.argv[3]
class P(TTGlyphPen): pass
def rec(gs,n,T): r=DecomposingRecordingPen(gs); gs[n].draw(TransformPen(r,T)); return r.value
def bnd(v):
    b=BoundsPen(None)
    for op,a in v: getattr(b,op)(*a)
    return b.bounds
def mv(v,a,b,c,d):
    r=DecomposingRecordingPen(None); t=TransformPen(r,(a,0,0,b,c,d))
    for op,x in v: getattr(t,op)(*x)
    return r.value
def poly(*pts): return [('moveTo',(pts[0],))]+[('lineTo',(p,)) for p in pts[1:]]+[('closePath',())]
def stroke(pts,w):
    "an open centre line of width w as one outline"
    L=[];R=[]
    for i,(x,y) in enumerate(pts):
        a=pts[max(i-1,0)]; b=pts[min(i+1,len(pts)-1)]; l=math.hypot(b[0]-a[0],b[1]-a[1]); nx,ny=-(b[1]-a[1])/l*w/2,(b[0]-a[0])/l*w/2; L.append((x+nx,y+ny)); R.append((x-nx,y-ny))
    return poly(*(L[::-1]+R)) if False else poly(*(L+R[::-1]))
def bend(pts,k,n=10):
    "a polyline with rounded corners: [(x,y[,radius])] on the gazette's pixels, k units a pixel"
    out=[]
    for i,p in enumerate(pts):
        x,y=p[:2]; r=p[2] if len(p)>2 else 0
        if not r or i in(0,len(pts)-1): out.append((x*k,y*k)); continue
        A,B=pts[i-1],pts[i+1]; la,lb=math.hypot(A[0]-x,A[1]-y),math.hypot(B[0]-x,B[1]-y); a=((A[0]-x)/la,(A[1]-y)/la); b=((B[0]-x)/lb,(B[1]-y)/lb)
        th=math.acos(max(-1,min(1,a[0]*b[0]+a[1]*b[1]))); t=min(r/math.tan(th/2),la*.999,lb*.999); r=t*math.tan(th/2); m=(a[0]+b[0],a[1]+b[1]); lm=math.hypot(*m); d=math.hypot(r,t); c=(x+m[0]/lm*d,y+m[1]/lm*d)
        s=math.atan2(y+a[1]*t-c[1],x+a[0]*t-c[0]); e=math.atan2(y+b[1]*t-c[1],x+b[0]*t-c[0]); w=(e-s+math.pi)%(2*math.pi)-math.pi
        out+=[((c[0]+r*math.cos(s+w*j/n))*k,(c[1]+r*math.sin(s+w*j/n))*k) for j in range(n+1)]
    return out
def arc(cx,cy,r,a,b,n=14): return [(cx+r*math.cos(math.radians(a+(b-a)*i/n)),cy+r*math.sin(math.radians(a+(b-a)*i/n))) for i in range(n+1)]
for kind,file,stem in (('gt2','ofl/dinish/DINish-SemiBold.ttf',165.4),('gt1','ofl/dinishcondensed/DINishCondensed-SemiBold.ttf',141.3)):
    t=TTFont(f'{D}/{file}'); gs=t.getGlyphSet(); m=t.getBestCmap(); q=BoundsPen(gs); gs[m[72]].draw(q); s=1000/q.bounds[3]; T=K[kind]; G={}
    narrow={'gt2':1.0,'gt1':.87}[kind]; low={'gt2':.99,'gt1':.93}[kind]
    XH=1000*36.5/51.5; xh=bnd(rec(gs,m[ord('x')],(s,0,0,s,0,0)))[3]; print(kind,'x-height of DINish',round(xh),'here',round(XH))
    def base(c):
        v=rec(gs,m[ord(c)],(s,0,0,s,0,0))
        if c.islower(): # the small letters are lower in the gazette: 36.5 of 51.5 pixels
            low_=-bnd(v)[1]; dn=315/low_ if c in 'pqy' else 1 # (and p, q, y reach lower: 16 of 51.5)
            f=lambda y: y*dn if y<=0 else y*XH/xh if y<=xh else XH+(y-xh)*(1000-XH)/(1000-xh)
            v=[(op,tuple(p and (p[0],f(p[1])) for p in a)) for op,a in v]
        return v
    def fit(c,row=None):
        "outline set to the table's margins"
        v=base(c); b=bnd(v); row=row or T.get(c); L,W,R=[10*x for x in row]; k=W/(b[2]-b[0]); return mv(v,k,1,L-b[0]*k,0),L+W+R
    def put(c,v,adv): G[c]=(v,round(adv))
    for c in "ABCDEFGHIKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyzĂÂÊÔăâêô": put(c,*fit(c))
    # J: the gazette's has a long foot, the open font's has not
    L,W,R=[10*x for x in T['J']]; r=W*.42; y0=stem/2; x1=L+W-stem/2; put('J',stroke([(x1,1000),(x1,r+y0)]+arc(x1-r,r+y0,r,0,-75)+[(L+W*.35,y0-5),(L+W*.12,y0+12),(L,y0+45)],stem),L+W+R)
    # Q: the gazette's tail ends on the base line
    L,W,R=[10*x for x in T['Q']]; v,_=G['O']; b=bnd(v); e=L+W; put('Q',mv(v,1,1,L-b[0]+15,0)+poly((e-W*.58,300),(e-W*.42,400),(e,105),(e-W*.11,-5)),L+W+R)
    for c in 'Đđ': put(c,*fit(c))
    for c in '0123456789':
        v=base(c); b=bnd(v); a=gs[m[ord(c)]].width*s; put(c,mv(v,narrow,1,0,0),a*narrow)
    for c in ' .,:;-–+/()%&!?\'"°²³':
        if ord(c) in m: v=base(c); a=gs[m[ord(c)]].width*s; k=narrow; put(c,mv(v,k,1,0,0),a*k)
    # letters whose shape in the gazette is another than DIN 1451's: drawn anew from the pictures of appendix K (pixels of 1/51.5
    # of a letter height; capitals and gt1's figures 1/43), then set to the table's width and margins
    q=stem; L_=1000/51.5; C_=1000/43
    def own(c,v,free=False):
        b=bnd(v)
        if c in T: L,W,R=[10*x for x in T[c]]; k=W/(b[2]-b[0]); put(c,mv(v,k,1,L-b[0]*k,0),L+W+R)
        else: a=G[c][1]; o=bnd(G[c][0]); L,R=o[0],a-o[2]; put(c,mv(v,1,1,L-b[0],0),L+b[2]-b[0]+R)
    S=lambda pts,k,w=None: stroke(bend(pts,k),w or q)
    def P_(k,*p):
        p=[(x*k,y*k) for x,y in p]; a=sum(p[i-1][0]*p[i][1]-p[i][0]*p[i-1][1] for i in range(len(p))); return poly(*(p if a<0 else p[::-1])) # (all clockwise: parts may overlap)
    if kind=='gt2':
        k=1000/51.5
        six=S([(25,40.5),(25,48,8),(3.8,48,9.5),(3.8,3.6,9.5),(25.2,3.6,9.5),(25.2,30.4,9.5),(3.8,30.4)],k,138); own('6',six); b=bnd(six); own('9',mv(six,-1,-1,b[2],1000))
        own('7',P_(k,(0,51.5),(29,51.5),(29,44.5),(12,0),(4,0),(21,44.5),(7,44.5),(7,36.5),(0,36.5)))
        own('1',P_(k,(7.4,0),(15,0),(15,51.5),(8.5,51.5),(1,46),(1,39.5),(7.4,44)))
        own('S',S([(26.6,33.6),(22.5,39.4,6),(5.2,39.4,9),(5.2,25.8,7),(26,19,7),(26,3.6,9),(8.5,3.6,7),(2,9.2)],C_))
        own('c',S([(27.2,29.3),(22.5,33,5),(4,33,11),(4,3.6,11),(22.5,3.6,5),(27.2,7.3)],L_,138)); own('s',S([(27,29.8),(23,33.4,5),(5.6,33.4,7),(5.6,20.3,6),(26.3,17.2,6),(26.3,3.6,7.5),(8,3.6,5),(2.6,7.6)],L_,138))
        own('a',S([(3.6,29.8),(8,33.2,4),(25,33.2,9),(25,0)],L_,142)+S([(25,19.4),(3.7,19.4,8.5),(3.7,3.6,8.5),(25,3.6)],L_,138))
        own('e',S([(3.8,19),(25.2,19),(25.2,33,10),(3.8,33,10),(3.8,3.6,10),(21.5,3.6,5),(26.4,7.6)],L_,138))
        own('r',S([(3.6,0),(3.6,33.1,8),(20.5,33.1)],L_,140))
        own('t',P_(L_,(3,0),(10,0),(10,49),(8.5,49),(3,42.5))+P_(L_,(0,32),(17,32),(17,36.5),(0,36.5)))
        own('f',S([(6.5,0),(6.5,48,7),(19,48)],L_,138)+P_(L_,(0,32),(19,32),(19,36.5),(0,36.5)))
        own('u',S([(3.6,36.7),(3.6,3.6,9),(24,3.6)],L_,138)+P_(L_,(21.5,0),(29,0),(29,36.7),(21.5,36.7)))
        hat=lambda x: mv(P_(L_,(-12,43),(-6,43),(0,46.6),(6,43),(12,43),(2.8,51.5),(-2.8,51.5)),1,1,x,0); bre=lambda x: mv(S([(-8.6,51.5),(-7.2,44.8,5.5),(7.2,44.8,5.5),(8.6,51.5)],L_,92),1,1,x,0)
    else:
        k=C_; own('7',P_(k,(0,43),(19,43),(19,37),(9,0),(2.6,0),(12,37),(6.3,37),(6.3,32),(0,32)))
        own('c',S([(18.8,27.6),(18.8,33.4,7.5),(3.6,33.4,8),(3.6,3.6,8),(18.8,3.6,7.5),(18.8,10)],L_,130))
        own('u',S([(3.5,36.7),(3.5,3.6,7),(18,3.6)],L_,130)+P_(L_,(15.3,0),(22,0),(22,36.7),(15.3,36.7)))
        own('f',S([(7.5,0),(7.5,48.4,5),(15,48.4)],L_,128)+P_(L_,(0,32),(15,32),(15,36.3),(0,36.3)))
        hat=lambda x: mv(P_(L_,(-9.4,43.2),(-4.6,43.2),(0,46.4),(4.6,43.2),(9.4,43.2),(2.4,51),(-2.4,51)),1,1,x,0); bre=lambda x: mv(S([(-7.6,51),(-6.4,44.6,4.5),(6.4,44.6,4.5),(7.6,51)],L_,84),1,1,x,0)
    for c,p,m_ in (('â','a',hat),('ă','a',bre),('ê','e',hat),('ô','o',hat)):
        v,a=G[p]; b=bnd(v); put(c,list(v)+m_((b[0]+b[2])/2),a)
    dot=bnd(G['.'][0]); ds=dot[2]-dot[0]; capAcc=G['Ô']; b=bnd(G['O'][0])
    def mark(n):
        "mark centred on 0, foot at 0"
        w=stem*.62; k=.9 if kind=='gt1' else 1 # (sizes: the gazette's sheet of marks, one square 10 mm)
        if n==0x300: return mv(poly((-80,112),(8,112),(70,0),(-10,0)),k,1,0,0)
        if n==0x301: return mv(poly((80,112),(-8,112),(-70,0),(10,0)),k,1,0,0)
        if n==0x303: return mv(stroke([(-112,22),(-90,50),(-58,62),(-28,56),(0,45),(28,34),(58,28),(90,40),(112,68)],52),k,1,0,10)
        if n==0x309: return mv(stroke([(-72,98),(-44,124),(-4,132),(38,118),(56,88),(40,58),(8,36),(-6,0)],44),k,1,0,0)
    def vert(c,marks):
        up=c.isupper(); v,a=G[c]; b=bnd(v); cx=(b[0]+b[2])/2
        if c in 'Ơơ': cx=(bnd(G['O' if up else 'o'][0])[0]+bnd(G['O' if up else 'o'][0])[2])/2+b[0]-bnd(G['O' if up else 'o'][0])[0]
        if c in 'Ưư': cx=b[0]+(bnd(G['U' if up else 'u'][0])[2]-bnd(G['U' if up else 'u'][0])[0])*.5
        if c=='i': v,a=dotless; b=bnd(v)
        o=list(v)
        for n in marks:
            if n==0x323: d=90; o+=mv(G['.'][0],90/ds,90/ds,cx-(dot[0]+dot[2])/2*90/ds,-60-d-(190 if c=='y' else 0))
            else:
                hat=c in 'ĂÂÊÔăâêô'; top=1000 if up else (XH); top=b[3] if hat else top
                o+=mv(mark(n),1,1,cx+(0 if not hat or n in(0x303,0x309) else 55*(1 if n==0x301 else -1)),top+(30 if hat else 70))
        return o,a
    # letters with a horn
    for c,p in (('Ơ','O'),('Ư','U'),('ơ','o'),('ư','u')):
        L,W,R=[10*x for x in T[c]]; v,a=G[p]; b=bnd(v); up=c.isupper(); h=1000 if up else XH; o=mv(v,1,1,L-b[0],0); e=L+b[2]-b[0]; X=L+W; w=stem*.55
        if p.lower()=='o': pts=[(e-stem*.9,h-150),(e-stem*.1,h-110),(X-w/2-6,h-40),(X-w/2,h+20),(X-w/2,h+125)]
        else: pts=[(e-stem*.6,h-w/2),(e+20,h-w/2+4),(X-w/2-14,h+20),(X-w/2,h+60),(X-w/2,h+110)]
        put(c,o+stroke(pts,w),X+R)
    q=G['i'][0]; cut=[];cur=[]
    for op,x in q:
        cur.append((op,x))
        if op=='closePath': cut.append(cur); cur=[]
    dotless=([e for z in cut if bnd(z)[1]<700 for e in z],G['i'][1])
    for n in list(range(0x1ea0,0x1efa))+[ord(x) for x in 'ÀÁÃÈÉÌÍÒÓÕÙÚÝàáãèéìíòóõùúýĨĩŨũ']:
        c=chr(n); d=unicodedata.normalize('NFD',c); b0=d[0]; ms=[ord(x) for x in d[1:]]
        for z in (0x302,0x306,0x31b):
            if z in ms: ms.remove(z); b0=unicodedata.normalize('NFC',b0+chr(z))
        if b0 in G: G[c]=(lambda r:(r[0],r[1]))(vert(b0,ms))
    names={c:(f'uni{ord(c):04X}' if c!=' ' else 'space') for c in G}; fb=FontBuilder(1000*1,isTTF=True); order=['.notdef']+[names[c] for c in sorted(G)]
    fb.setupGlyphOrder(order); fb.setupCharacterMap({ord(c):names[c] for c in G}); gl={'.notdef':TTGlyphPen(None).glyph()}; H={'.notdef':(500,0)}
    for c,(v,a) in G.items():
        p=TTGlyphPen(None)
        for op,x in v: getattr(p,op)(*[tuple(round(i) for i in pt) if pt else pt for pt in x])
        gl[names[c]]=p.glyph(); H[names[c]]=(a,0)
    fb.setupGlyf(gl); H={n:(a,getattr(fb.font['glyf'][n],'xMin',0) or 0) for n,(a,_) in H.items()}; fb.setupHorizontalMetrics(H); fb.setupHorizontalHeader(ascent=1350,descent=-350)
    fb.setupNameTable({'familyName':f'QCVN41 {kind}','styleName':'Regular','copyright':'Outlines: Copyright 2021 The DINish Project Authors (https://github.com/playbeing/dinish), SIL OFL 1.1. Widths, margins and Vietnamese marks set to QCVN 41:2024/BGTVT, appendix K.','licenseDescription':'SIL Open Font License 1.1','licenseInfoURL':'https://scripts.sil.org/OFL'})
    fb.setupOS2(sTypoAscender=1350,sTypoDescender=-350,usWinAscent=1350,usWinDescent=350,sCapHeight=1000,sxHeight=709); fb.setupPost(); fb.font.flavor='woff2'; fb.save(f'{out}/qcvn41-{kind}.woff2'); fb.font.flavor=None; fb.save(f'{out}/qcvn41-{kind}.ttf'); print(kind,len(G))
