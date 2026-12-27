# sheets for counting a street by eye, twice and independently: every STEP metres of both sides one sheet of 4 looks at the same piece of wall (round photo straight across + the best other days, newest first), yellow = metres along the wall, cyan = metres along the kerb -> FOLDER/left_010.jpg ...; the ends all round -> FOLDER/end_*.jpg. recount.py FOLDER [step]
import sys,math; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import numpy as np; from PIL import Image,ImageDraw; from geo import xy,view_rays,sample; from axis import CUM; from flat import allcams,photo,F,sees; from towers import view; from surface import ground_z,kl,kr; from auto_boards import wallline
S=940
def ticks(im,to,side,a0,a1,ww):
    g=ImageDraw.Draw(im); s=1 if side=="left" else -1; aa,oo=ww; k=np.isfinite(oo); inside=lambda p:-200<p[0]<S+200 and -200<p[1]<S+200
    for a in range(math.ceil(a0-6),int(a1+6)+1):
        o=float(np.interp(a,aa[k],oo[k])); gz=float(ground_z(np.array([float(a)]),np.array([o]))[0]); X,Y,ok=to(np.array([np.r_[xy(a,o)[0],gz+z] for z in(0,3,6,9,12)])); P=[(float(x),float(y)) for x,y,t in zip(X,Y,ok) if t]
        P=[p for p in P if inside(p)]; q=P[len(P)//2] if P else None
        if a%2==0 and len(P)>1:
            g.line(P,fill=(255,230,0),width=1); g.text((q[0]+2,q[1]-14),str(a),fill=(255,230,0),font=F(16),stroke_width=2,stroke_fill="black"); [g.ellipse([x-2,y-2,x+2,y+2],fill=(255,80,0)) for x,y in P]
        e=float((kl if s>0 else kr)(a)); X,Y,ok=to(np.r_[xy(a,e)[0],float(ground_z(np.array([float(a)]),np.array([e-s*.1]))[0])][None])
        if ok[0] and inside((X[0],Y[0])): x,y=float(X[0]),float(Y[0]); g.line([x,y-5,x,y+5],fill=(0,255,255),width=2); a%2==0 and g.text((x-8,y+5),str(a),fill=(0,255,255),font=F(13),stroke_width=2,stroke_fill="black")
def cut(c,side,a0,a1,o,ww):  # a flat photo itself, cut to the piece asked for: larger than a turned view of it
    X=np.array([np.r_[xy(a,o)[0],z] for a in(a0-3,a1+3,(a0+a1)/2) for z in(0,9.)]); x,y,ok=c.px(X); x=np.where(ok,x,np.nan); lo,hi=(float(np.nanmin(x)),float(np.nanmax(x))) if ok.any() else (0,c.w); w=min(c.w,max(hi-lo,c.w*.45)); m=np.clip((lo+hi)/2,w/2,c.w-w/2); h=min(c.h,w); b=(int(m-w/2),0,int(m+w/2),int(h)) ; f=S/max(b[2]-b[0],b[3]); im=Image.new("RGB",(S,S)); im.paste(Image.fromarray(photo(c.name)).crop(b).resize((int((b[2]-b[0])*f),int(b[3]*f))),(0,0))
    def to(X): x,y,ok=c.px(np.asarray(X,float)); return (x-b[0])*f,y*f,ok
    return im,to
def main(out,step=8.):
    out=Path(out); out.mkdir(parents=True,exist_ok=True); C=[c for c in allcams() if c.light>60]; n=0
    for side in("left","right"):
        ww=wallline(side); k=np.isfinite(ww[1]); s=1 if side=="left" else -1
        for a in np.arange(step/2,CUM[-1]+step/2,step):
            o=float(np.interp(a,ww[0][k],ww[1][k])); X=np.r_[xy(a,o)[0],4.2]; N=np.r_[xy(a,o-s*5)[0]-X[:2],0]/5; L=[]
            for c in C:
                d=c.C-X; r=float(np.linalg.norm(d)); q=float(d@N/r)
                if r>22 or q<.2 or sum(sees(c,np.r_[xy(a+t,o)[0],z]) for t in(-2.5,0,2.5) for z in(2.,5.))<4: continue
                L.append((q*min(1,(c.w/(2*math.pi) if c.pano else c.p[0])/r/90)*(1.25 if c.date>="2025-07" else 1.1 if c.date>="2025" else 1),c,r))
            L.sort(key=lambda t:-t[0]); T=[]; P=[t for t in L if t[1].pano][:1]
            for far in(1e9,5,2):  # other days first, then the same day from elsewhere
                for t in P+L:
                    if len(T)<4 and all(t[1].date!=u[1].date and far>99 or abs(t[1].a-u[1].a)>far for u in T): T.append(t)
            I=Image.new("RGB",(2*S,2*S)); 
            for j,(q,c,r) in enumerate(T): im,to=view(c,X,min(105.,2*math.degrees(math.atan((step/2+2.5)/r))+12),S,S) if c.pano else cut(c,side,a-step/2,a+step/2,o,ww); ticks(im,to,side,a-step/2,a+step/2,ww); ImageDraw.Draw(im).text((6,S-26),f"{side} {a-step/2:.0f}-{a+step/2:.0f}  {c.date}",fill="white",font=F(20),stroke_width=2,stroke_fill="black"); I.paste(im,(j%2*S,j//2*S))
            if T: I.save(out/f"{side}_{a-step/2:03.0f}.jpg",quality=88); n+=1
    for nm,a in(("end_start",0.),("end_far",float(CUM[-1]))):
        P=sorted((c for c in C if c.pano),key=lambda c:abs(c.a-a))[:1]
        for c in P:
            I=Image.new("RGB",(2*S,2*S))
            for j in range(4): im=Image.fromarray(sample(photo(c.name),view_rays(j*90,-14,95,S,S))); ImageDraw.Draw(im).text((6,S-26),f"{nm} view {j} from a {c.a:.0f} {c.date}",fill="white",font=F(20),stroke_width=2,stroke_fill="black"); I.paste(im,(j%2*S,j//2*S))
            I.save(out/f"{nm}.jpg",quality=88); n+=1
    print(n,"sheets")
if __name__=="__main__": main(sys.argv[1],*map(float,sys.argv[2:3]))
