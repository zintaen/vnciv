# pictures for the eye pass: looks straight across from about 8 m before the wall every STEP metres, both sides, with metre lines on the wall (yellow, height dots every 3 m) and ticks on the kerb (cyan) -> check/eye_left*.jpg, eye_right*.jpg (4 views a sheet). eye_views.py [day] [step]
import sys,os,math,json; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import numpy as np; from PIL import Image,ImageDraw; from geo import xy,view_rays,sample; from axis import U,CUM; from flat import pickcams,photo,F; from surface import ground_z,kl,kr; from auto_boards import wallline
S=940; FOV=100; PITCH=14
def frame(c,side):  # camera frame -> turned view
    s=1 if side=="left" else -1; i=int(np.clip(np.searchsorted(CUM,c.a)-1,0,len(U)-1)); d=np.array([-U[i][1],U[i][0],0])*s; v=c.R@d; q=math.atan2(v[0],v[2]); p=math.radians(PITCH); Ry=np.array([[math.cos(q),0,math.sin(q)],[0,1,0],[-math.sin(q),0,math.cos(q)]]); Rx=np.array([[1,0,0],[0,math.cos(p),-math.sin(p)],[0,math.sin(p),math.cos(p)]]); return math.degrees(q),Ry@Rx
def look(c,side,ww):
    s=1 if side=="left" else -1; yaw,M=frame(c,side); D=view_rays(yaw,PITCH,FOV,S,S); I=Image.fromarray(sample(photo(c.name),D)); g=ImageDraw.Draw(I)
    f=S/2/math.tan(math.radians(FOV/2))
    def px(X): z=c.cam(np.array(X))@M; return (z[0]/z[2]*f+S/2,z[1]/z[2]*f+S/2) if z[2]>.3 else None
    aa,oo=ww; k=np.isfinite(oo)
    for a in range(int(c.a)-9,int(c.a)+10):
        if not 0<=a<=CUM[-1]: continue
        o=float(np.interp(a,aa[k],oo[k])); gz=float(ground_z(np.array([float(a)]),np.array([o]))[0]); L=[px(np.r_[xy(a,o)[0],gz+z]) for z in(0,3,6,9,12,15)]
        if a%2==0:
            for x,y in zip(L,L[1:]):
                if x and y: g.line([x,y],fill=(255,230,0),width=1)
            if L[1]: g.text((L[1][0]+2,L[1][1]-14),str(a),fill=(255,230,0),font=F(15),stroke_width=2,stroke_fill="black")
            for x in L[1:]:
                if x: g.ellipse([x[0]-2,x[1]-2,x[0]+2,x[1]+2],fill=(255,80,0))
        e=float((kl if s>0 else kr)(a)); t=px(np.r_[xy(a,e)[0],float(ground_z(np.array([float(a)]),np.array([e-s*.1]))[0])])
        if t: g.line([t[0],t[1]-5,t[0],t[1]+5],fill=(0,255,255),width=2); a%2==0 and g.text((t[0]-8,t[1]+5),str(a),fill=(0,255,255),font=F(13),stroke_width=2,stroke_fill="black")
    g.text((6,S-24),f"{side} a {c.a:.1f} o {c.o:.1f} {c.date}",fill="white",font=F(17),stroke_width=2,stroke_fill="black"); return I
def pick(rows):  # what the eye saw -> metres. rows: (side, sheet, x, y, o or None) with x,y on the 2x2 sheet; o None: the point lies on the ground, else on the upright plane o -> (a, o, height over the ground)
    from axis import ao; C={c.name:c for c in pickcams(pano=True)}; J=json.load(open("check/eye_views.json")); R=[]; f=S/2/math.tan(math.radians(FOV/2))
    for side,n,x,y,o in rows:
        c=C[J[f"{side}{n}"][int(y>=S)*2+int(x>=S)]]; _,M=frame(c,side); r=(np.array([(x%S)-S/2,(y%S)-S/2,f])@M.T)@c.R; r/=np.linalg.norm(r); t=np.linspace(1,30,2901)[:,None]; P=c.C+r*t; a,b=ao(P[:,0],P[:,1]); g=ground_z(np.clip(a,0,CUM[-1]),b); k=int(np.argmin(abs(P[:,2]-g))) if o is None else int(np.argmin(abs(b-o))); R.append((round(float(a[k]),1),round(float(b[k]),1),round(float(P[k,2]-g[k]),1)))
    return R
if __name__=="__main__":
    day=sys.argv[1] if len(sys.argv)>1 else cfg.day(); st=float(sys.argv[2]) if len(sys.argv)>2 else 8.; C=pickcams(pano=True,dates=(day,)*2) if len(sys.argv)>1 else pickcams(pano=True); tag="" if day==cfg.day() else "_"+day
    J={}
    for side in("left","right"):
        ww=wallline(side); L=[]; k=np.isfinite(ww[1]); sg=1 if side=="left" else -1; mid=lambda c:abs(float(np.interp(c.a,ww[0][k],ww[1][k]))-sg*8-c.o)
        for a in np.arange(st/2+2,CUM[-1],st): c=min(C,key=lambda c:abs(c.a-a)+.5*mid(c)+3*(c.date!=day)); c in L or L.append(c)
        for n in range(0,len(L),4):
            T=Image.new("RGB",(2*S,2*S)); [T.paste(look(c,side,ww),(k%2*S,k//2*S)) for k,c in enumerate(L[n:n+4])]; T.save(f"check/eye_{side}{tag}{n//4}.jpg",quality=88)
            J[f"{side}{tag}{n//4}"]=[c.name for c in L[n:n+4]]
        print(side,len(L),"views")
    f=Path("check/eye_views.json"); json.dump({**(json.loads(f.read_text()) if f.exists() else {}),**J},f.open("w"))
