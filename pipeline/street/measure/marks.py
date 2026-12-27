# paint on the road, found by itself: the road from above (1.5 cm a pixel, middle colour of 3 photos), yellow and white patches, their rectangles -> joint/marks.json, check/marks.jpg
import sys,os; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import json,math,numpy as np,cv2
from flat import ground,pickcams,shot
from surface import ground_z,kl,kr; from axis import CUM
PX=.015; use=pickcams(pano=True,dates=(cfg.day(),)*2); out=[]; shots=[]
for a0 in np.arange(1,CUM[-1]+1,24.):  # tiles overlap by 6 m: a bar of a crossing (3 to 4 m) cut by the edge of one tile lies whole in the next
    p,w,aa,oo=ground(a0,a0+30,*(lambda l,r:(r-6.5,l+6))(float(kl(a0+15)),float(kr(a0+15))),px=PX,use=use,z=ground_z,k=3); im=cv2.cvtColor(p,cv2.COLOR_RGB2BGR); hsv=cv2.cvtColor(im,cv2.COLOR_BGR2HSV); V=hsv[...,2].astype(np.float32); seen=(w>=0)
    lab=cv2.cvtColor(im,cv2.COLOR_BGR2LAB).astype(np.float32); sm=cv2.resize(lab,None,fx=.2,fy=.2,interpolation=cv2.INTER_AREA); md=np.dstack([cv2.medianBlur(np.clip(sm[...,k],0,255).astype(np.uint8),61) for k in range(3)]); md=cv2.resize(md,(lab.shape[1],lab.shape[0])).astype(np.float32); d=lab-md
    yel=((d[...,2]>11)&(d[...,0]>-5)&seen).astype(np.uint8); whi=((d[...,0]>22)&(abs(d[...,2])<14)&(abs(d[...,1])<8)&seen).astype(np.uint8)
    for nm,m in (("yellow",yel),("white",whi)):
        m=cv2.morphologyEx(m,cv2.MORPH_OPEN,np.ones((3,3),np.uint8)); m=cv2.morphologyEx(m,cv2.MORPH_CLOSE,np.ones((5,15) if nm=="yellow" else (7,7),np.uint8)); n,L,S,Ce=cv2.connectedComponentsWithStats(m)
        for k in range(1,n):
            x,y,ww,hh,ar=S[k]
            if ar*PX*PX<.05 or x<2 or x+ww>m.shape[1]-2: continue
            c=np.argwhere(L[y:y+hh,x:x+ww]==k)[:,::-1].astype(np.float32); (cx,cy),(l1,l2),ang=cv2.minAreaRect(c); l,s=max(l1,l2)*PX,min(l1,l2)*PX; ang=ang if l1>=l2 else ang+90; ang=(ang+90)%180-90; fill=ar*PX*PX/max(l*s,1e-6); a=float(aa[0]+(x+cx)*PX); o=float(oo[0]-(y+cy)*PX)
            if not a0+3<=a<=a0+27: continue
            t=None
            if nm=="yellow" and .7<l<1.5 and .07<s<.24 and fill>.6 and abs(ang)<12 and kr(a)+.6<o<kl(a)-.6: t="dash"
            if nm=="yellow" and l>1.5 and s<.35 and (o>kl(a)+.3 or o<kr(a)-.3): t="line"
            if nm=="white" and 1.8<l<4 and .25<s<.7 and fill>.7: t="stripe"
            if nm=="white" and 1.<l<6 and s<.5 and 65<abs(ang)<=90 and min(kl(a)-o,o-kr(a))>0 and min(kl(a)-o,o-kr(a))<5: t="bay"
            if t: out.append(dict(t=t,a=round(a,2),o=round(o,2),l=round(l,2),w=round(s,2),ang=round(-ang,1),fill=round(fill,2),photo=shot(w[y:y+hh,x:x+ww],ground.use),a0=float(x*PX+aa[0]),a1=float((x+ww)*PX+aa[0]))); bx=cv2.boxPoints(((x+cx,y+cy),(l1,l2),cv2.minAreaRect(c)[2])).astype(int); cv2.drawContours(im,[bx],0,(255,0,255),3)
    shots.append(cv2.resize(im,None,fx=.55,fy=.55,interpolation=cv2.INTER_AREA))
# the same mark seen in two overlapping tiles counts once
out.sort(key=lambda r:(r["t"],r["a"])); keep=[]
for r in out:
    if not any(q["t"]==r["t"] and abs(q["a"]-r["a"])<.5 and abs(q["o"]-r["o"])<.25 for q in keep): keep.append(r)
json.dump(keep,open("joint/marks.json","w"),indent=0); cv2.imwrite("check/marks_a.jpg",np.vstack([s[:min(map(len,shots[:5]))] for s in shots[:5]])); shots[5:] and cv2.imwrite("check/marks_b.jpg",np.vstack([s[:min(map(len,shots[5:]))] for s in shots[5:]]))
for r in keep: print(r)
