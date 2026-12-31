"""What the flat pieces of a garment look like before they are sewn: seams, stitching, pockets, wear. clothpic.py g/wear.npz NAME OUT.jpg OUT-h.jpg → also writes g/NAME-uv.npy"""
import sys,numpy as np,cv2
z=np.load(sys.argv[1],allow_pickle=True); n=sys.argv[2]; pc=z[n+"_pc"]; R=z[n+"_R"]-np.c_[pc*2.,0*pc]; F=z[n+"_F"]; ins=z[n+"_inside"]>0; names=[str(x) for x in z[n+"_names"]]; rim=z[n+"_rim"]; hem=z[n+"_hem"]; LEG=n in ("jeans","slacks","silk"); PX=dict(jeans=1450.,tee=1250.,silk=1150.,slacks=1300.).get(n,1000.); GAP=.012; r=np.random.default_rng(4)
box=[(R[pc==k].min(0),R[pc==k].max(0)) for k in range(len(names))]; at=[]; x=y=GAP; row=0; WID=2048/PX
for k,(a,b) in sorted(enumerate(box),key=lambda t:-(t[1][1]-t[1][0])[1]):
    w,h=b-a
    if x+w+GAP>WID: x=GAP; y+=row+GAP; row=0
    at.append((k,x,y)); x+=w+GAP; row=max(row,h)
org={k:(np.array([x,y])-box[k][0]) for k,x,y in at}; H=int(np.ceil((y+row+GAP)*PX/64)*64); W=2048; print(n,W,H); assert H<=2048,H
uv=np.array([R[i]+org[pc[i]] for i in range(len(R))])*PX/[W,H]; np.save(f"g/{n}-uv.npy",uv.astype("f4")) # v grows upwards
px=lambda k,p:(np.asarray(p,float)+org[k])*PX # row 0 is v=0 (the picture is written upside down at the end)
mask=np.zeros((H,W),"u1"); who=np.full((H,W),255,"u1"); lum=np.zeros((H,W),"f4"); hgt=np.zeros((H,W),"f4"); thread=np.zeros((H,W),"f4")
seam=np.full((H,W),255,"u1"); hm=seam.copy()
for t in F:
    if ins[t].any(): continue
    q=np.round(px(pc[t[0]],R[t])).astype(np.int32); cv2.fillConvexPoly(mask,q,1); cv2.fillConvexPoly(who,q,int(pc[t[0]]))
hs={tuple(sorted(e)) for e in hem.tolist()}
for e in rim: q=np.round(px(pc[e[0]],R[e])).astype(int); cv2.line(hm if tuple(sorted(e.tolist())) in hs else seam,tuple(map(int,q[0])),tuple(map(int,q[1])),0,1)
ds=cv2.distanceTransform(seam,cv2.DIST_L2,5)/PX*1000; dh=cv2.distanceTransform(hm,cv2.DIST_L2,5)/PX*1000 # mm
neck=np.full((H,W),255,'u1')
if True:
    hm[:]=255
    for e in hem:
        q=np.round(px(pc[e[0]],R[e])).astype(int); up=names[pc[e[0]]] in ('front','back') and R[e[0],1]>-.15 if not LEG else R[e[0],1]>.8
        if n=='tunic' and not up and names[pc[e[0]]] in ('front','back'): continue # (an ao dai has no hem at the waist: its panels go on from there)
        cv2.line(neck if up else hm,tuple(map(int,q[0])),tuple(map(int,q[1])),0,1)
    dh=cv2.distanceTransform(hm,cv2.DIST_L2,5)/PX*1000
dn=cv2.distanceTransform(neck,cv2.DIST_L2,5)/PX*1000
rim_=(mask>0)&(cv2.erode(mask.astype('u1'),np.ones((3,3),'u1'))==0)&(np.minimum(dh,dn)/1000*PX>2.5); seam[rim_]=0; ds=cv2.distanceTransform(seam,cv2.DIST_L2,5)/PX*1000 # (every pixel of the edge: one left out ran outwards as a light dash)
yy,xx=np.mgrid[0:H,0:W]; noise=lambda sx,sy:(lambda q:(q-q.mean())/q.std())(cv2.GaussianBlur(r.normal(size=(H,W)).astype("f4"),(0,0),sigmaX=sx,sigmaY=sy))
def dash(D,at,w=.45,ph=None): # a row of stitches at `at` mm from an edge, in the field D
    D=np.asarray(D,"f4"); g=np.clip(1-(np.abs(D-at)-w*.5)/.55,0,1); gx,gy=cv2.Sobel(cv2.GaussianBlur(D,(0,0),1.5),cv2.CV_32F,1,0),cv2.Sobel(cv2.GaussianBlur(D,(0,0),1.5),cv2.CV_32F,0,1); vert=np.abs(gx)>np.abs(gy); s=np.where(vert,yy,xx)/PX*1000; return g*(np.mod(s,3.1)<2.35)
def path(k,pts,closed=False):
    f=np.full((H,W),255,"u1"); cv2.polylines(f,[np.round(px(k,pts)).astype(np.int32)],closed,0,1); return cv2.distanceTransform(f,cv2.DIST_L2,5)/PX*1000
def bez(a,b,c,m=40): t=np.linspace(0,1,m)[:,None]; a,b,c=map(lambda v:np.array(v,float),(a,b,c)); return a*(1-t)**2+2*b*t*(1-t)+c*t**2
groove=lambda D,w=1.2:np.exp(-(D/w)**2); pk=noise(3,3)
if n=="jeans":
    fade=np.zeros((H,W),"f4")
    for k,nm in enumerate(names):
        me=who==k; X=(xx/PX-org[k][0])*100; Y=yy/PX-org[k][1]; T=np.zeros((H,W),"f4"); f=np.zeros((H,W),"f4"); cr=np.zeros((H,W),"f4"); q9=np.random.default_rng(30+k)
        # creases where the leg bends: fans from the crotch, across the knee in front, a honeycomb behind it, under the seat, stacked over the shoe
        rows=[(.80-.022*i,.0030*(1+.4*i)/3,0,15-i,.0034,1.) for i in range(6)]+[(.500-.017*i,(-1)**i*.0012,4,15,.0032,.8) for i in range(6)]+[(.115-.021*i,(-1)**i*.0016,1,17,.0045,.9) for i in range(4)] if nm.startswith("front") else [(.725-.016*i,-.0022,3,16,.0036,.9) for i in range(4)]+[(.505-.018*i,(-1)**i*.0026,2,16,.0036,1.) for i in range(7)]+[(.110-.021*i,(-1)**i*.0018,1,18,.0045,.9) for i in range(4)] if nm.startswith("back") else []
        for y0,sl,xa,xb,wd,am in rows: y0+=.004*q9.normal(); mid_=(xa+xb)/2; l=Y-(y0+sl*(X-mid_)+.0025*np.sin(X*.55+q9.uniform(0,6))); en=np.clip((X-xa)/3,0,1)*np.clip((xb-X)/4,0,1)*(.65+.35*np.sin(X*.8+q9.uniform(0,6))); cr+=am*en*(np.exp(-(l/wd)**2)-.75*np.exp(-((l-2.1*wd)/wd)**2))
        f+=.30*np.clip(cr,-1,1)
        if nm.startswith("front"):
            f+=.85*np.exp(-((X-8.5)/5.0)**2-((Y-.62)/.13)**2)+.75*np.exp(-((X-8.7)/5)**2-((Y-.43)/.07)**2)+.25*np.exp(-((X-8.7)/7)**2)
            for i in range(5): c=.80-.019*i+.004*r.normal(); l=(Y-(c+.0016*(X-3)*(1+.25*i)+.002*np.sin(X*.7+i))); f+=.42*np.exp(-(l/.0028)**2)*np.clip((X+1)/3,0,1)*np.clip((15-i-X)/6,0,1)-.25*np.exp(-((l-.006)/.003)**2)*np.clip((X+1)/3,0,1)*np.clip((14-X)/6,0,1)
            for i in range(4): c=.455-.02*i; f+=.22*np.exp(-((Y-c-.0008*(X-9)**2*.1*(1 if i%2 else -1))/.003)**2)*np.exp(-((X-9)/6)**2)
            p=path(k,bez((.086,.934),(9.6*.01,.868),(.222,.862))); below=(Y<.934)&me; T=np.maximum(T,np.maximum(dash(p,2.),dash(p,7.5))*(X>8.2)); hgt-=1.0*groove(p,.9)*me; f+=.35*np.exp(-((p-.6)/1.)**2)
            if nm.endswith("L"): q=path(k,np.r_[[(.036,.95),(.036,.83)],bez((.036,.83),(.034,.800),(.0,.796))[1:]]); T=np.maximum(T,np.maximum(dash(q,.0),dash(q,6.))*(X<4.4)); hgt+=.5*np.clip((36-X*10)/2,0,1)*(Y>.80)*me*.6
        elif nm.startswith("back"):
            f+=.8*np.exp(-((X-11.5)/6.5)**2-((Y-.80)/.075)**2)+.35*np.exp(-((X-7)/6)**2-((Y-.42)/.06)**2)+.15*np.exp(-((X-7)/7)**2)
            p=path(k,[(.012,.893),(.232,.912)]); T=np.maximum(T,np.maximum(dash(p,1.8),dash(p,7.6))*(Y>.80)); hgt-=.9*groove(p,.9)*me
            C_=[(.050,.878),(.188,.890),(.186,.768),(.122,.742),(.056,.756)]; q=path(k,C_,True); ip=np.zeros((H,W),"u1"); cv2.fillPoly(ip,[np.round(px(k,C_)).astype(np.int32)],1); T=np.maximum(T,np.maximum(dash(q,1.6),dash(q,7.))*ip); T=np.maximum(T,dash(path(k,[(.050,.862),(.188,.874)]),0)*ip); hgt+=.9*cv2.GaussianBlur(ip.astype("f4"),(0,0),1.0)*me; f+=.30*groove(q-1,1.6)-.25*np.exp(-((q-3)/2)**2)*(1-ip)
        # the waistband, 36 mm, with its loops
        bd=(dn<36)&me; T=np.where(bd,np.maximum(dash(dn,2.4),dash(dn,33.5)),T); f=np.where(bd,.12,f); hgt+=.8*np.clip((36-dn)/.8,0,1)*me; hgt-=1.*groove(dn-36.6,.9)*me; f-=.25*np.exp(-((dn-38.5)/2.)**2)*(dn>36)
        for cx_ in ((9.4,) if nm.startswith("front") else (2.6+.7,15.5)): lp=np.clip(5.5-np.abs(X-cx_)*10,0,1)*(dn<44)*(dn>-1); hgt+=1.6*lp*me; f=f*(1-lp)+lp*(.10+.5*(np.abs(np.abs(X-cx_)*10-5)<.8)); T=np.maximum(T*(1-lp),lp*(np.abs(np.abs(X-cx_)*10-3)<.45)*(np.mod(Y*1000,3.1)<2.3))
        if nm=="frontL": bt=np.hypot((X-1.6)*10,(Y-(.966-.018))*1000); hgt+=2.2*np.clip((8.5-bt)/.8,0,1)-1.2*np.clip(1-np.abs(bt-5.5)/1,0,1); metal=np.clip((8.5-bt)/.7,0,1) if "metal" not in globals() else metal
        if nm!="band": T=np.maximum(T,dash(dh,12.)); T=np.maximum(T,dash(ds,2.2)*((X<3)&(Y>.70))); f+=.30*np.exp(-(dh/2.)**2)+.25*np.exp(-(dn/1.5)**2)
        # roped seams: light and dark pulled along them
        if nm!="band": f+=(.30*np.clip(pk,-1,2)+.18)*np.exp(-((ds-4)/3.5)**2)*.7+(.4*np.clip(pk,-1,2)+.2)*np.exp(-((dh-6)/4.5)**2)
        thread[me]=T[me]; fade[me]=f[me]; hgt[me]+=(1.9*cr)[me]
    hgt-=1.3*groove(ds,1.1); hgt+=.35*pk*(np.exp(-((ds-4)/3.5)**2)+np.exp(-((dh-6)/5)**2)); hgt+=.8*thread
    fade=np.clip(.16+.75*fade+.045*noise(26,40)+.035*noise(.6,14)+.03*noise(9,.6)+.035*noise(.6,.6),0,1)
    lin=lambda c:(np.array(c)/255.)**2.2; d0,d1=lin([33,43,66]),lin([118,136,160]); C=d0+(d1-d0)*(fade[...,None]**np.array([1.15,1.05,.95])); C*=(1-.45*groove(ds,.9))[...,None]*(1-.10*np.exp(-((ds-1)/2.5)**2))[...,None]; tc=lin([176,122,62])*.85; T=np.clip(thread,0,1)[...,None]; C=C*(1-T)+tc*T; M_=metal[...,None]; C=C*(1-M_)+lin([150,118,82])*M_
else: # a knit shirt: the picture is grey, its colour comes from the maker
    T=np.zeros((H,W),"f4"); dark=np.zeros((H,W),'f4')
    for k,nm in enumerate(names):
        me=who==k; X=(xx/PX-org[k][0])*100; Y=yy/PX-org[k][1]; a_,b_=box[k]; sl=nm.startswith("sleeve"); bodyp=nm in ("front","back")
        if n=="tee": t=np.maximum(np.maximum(dash(dh,19.),dash(dh,14.)),dash(dn,3.4))
        elif n=="tunic": t=dash(dh,5.)*.5*sl; f_=np.exp(-((dn-1)/1.)**2)*0
        elif n=="silk": t=dash(dh,9.)*.4; bd=dn<26; hgt+=me*bd*(.28*np.sin(X*10*6.2832/7.+.5*np.sin(Y*300))); t=np.maximum(t,dash(dn,26.)*.6) # (a waist with elastic in it)
        else: t=np.maximum(dash(dh,6.),dash(ds,1.6)*(n=="shirt")*.7)
        if n=="shirt": # placket with seven buttons, a pocket on the left breast, a yoke, cuffs
            if nm=="front":
                pl=np.clip((15-np.abs(X*10))/.6,0,1); hgt+=.9*pl*me; t=np.maximum(t,dash(np.abs(X*10),12.,.4)); hgt-=1.1*groove(np.abs(X*10)-15.4,.7)*me
                for i in range(7): bt=np.hypot(X*10,(Y-(b_[1]-.085-.082*i))*1000); hgt+=me*(1.6*np.clip((5.4-bt)/.7,0,1)-.7*np.clip((3.6-bt)/.6,0,1)); dark+=me*(.10*np.clip((5.4-bt)/.7,0,1)+.35*np.exp(-((bt-5.7)/.5)**2)+.6*((np.abs(np.abs(X*10)-1.1)<.5)&(np.abs(np.abs((Y-(b_[1]-.085-.082*i))*1000)-1.1)<.5)))
                C_=[(.062,-.170),(.150,-.170),(.150,-.262),(.106,-.278),(.062,-.262)]; q=path(k,C_,True); ip=np.zeros((H,W),"u1"); cv2.fillPoly(ip,[np.round(px(k,C_)).astype(np.int32)],1); t=np.maximum(t,dash(q,1.6)*ip); t=np.maximum(t,dash(path(k,[(.062,-.192),(.150,-.192)]),0)*ip); hgt+=.7*cv2.GaussianBlur(ip.astype("f4"),(0,0),.8)*me; dark+=.25*groove(q-.8,.8)*(1-ip)*me
            if nm=="back": q=path(k,[(-.3,-.095),(.3,-.095)]); hgt-=1.0*groove(q,.8)*me; t=np.maximum(t,dash(q,2.)*(Y<-.095)); q2=np.abs(X*10); hgt-=.7*groove(q2-12,1.)*me*(Y<-.095)*np.clip((Y+.42)/.3,0,1)
            if sl: cuff=dh<58; hgt+=.8*np.clip((58-dh)/.8,0,1)*me; hgt-=1.0*groove(dh-58.6,.8)*me; t=np.maximum(t*(dh>5),np.maximum(dash(dh,4.),dash(dh,54.))*(dh<60)); hgt+=me*.7*np.sin(X*10*6.2832/11)*np.exp(-((dh-66)/14)**2)*(dh>59)
        if n=="jacket": # a zip, two slanting pockets, cuffs and a hem with elastic
            if nm=="front":
                z_=np.abs(X*10); hgt+=me*(.7*np.clip((3.2-z_)/.5,0,1)*(.8+.2*np.sign(np.sin(Y*1000*6.2832/2.6)))); dark+=me*(.22*(z_<3.4)+.10*((z_>3.4)&(z_<9))); t=np.maximum(t,dash(z_,10.)); 
                for sg in (1,-1): q=path(k,[(sg*.105,-.40),(sg*.165,-.54)]); hgt-=1.3*groove(q,1.)*me; t=np.maximum(t,dash(q,6.)*(np.abs(Y+.47)<.085)); dark+=.4*groove(q,.8)*me
            el=(dh<32)&(sl|bodyp); hgt+=me*el*1.1*np.sin((X*10+1.5*np.sin(Y*140))*6.2832/6.5)*np.clip((34-dh)/5,0,1); t=np.where(el,np.maximum(dash(dh,3.),dash(dh,30.)),t)
        if n=="slacks": # a pressed crease, slant pockets, a fly, a band
            if nm.startswith("front"): q=np.abs(X*10-np.interp(Y,[.05,.42,.97],[90,89,88])); hgt+=1.5*np.exp(-(q/1.6)**2)*me*np.clip((.9-Y)/.1,0,1); q=path(k,[(.150,.932),(.205,.800)]); hgt-=1.*groove(q,.8)*me; t=np.maximum(t,dash(q,3.)*(Y>.79)*.5); dark+=.3*groove(q,.8)*me
            if nm=="frontL": q=path(k,np.r_[[(.034,.95),(.034,.84)],bez((.034,.84),(.032,.805),(.0,.800))[1:]]); t=np.maximum(t,dash(q,0.)*(X<4.2)*.5)
            if nm.startswith("back"): q=np.abs(X*10-np.interp(Y,[.05,.42,.97],[70,72,90])); hgt+=1.3*np.exp(-(q/1.6)**2)*me*np.clip((.80-Y)/.1,0,1); q=path(k,[(.070,.872),(.190,.884)]); hgt-=1.2*groove(q,.9)*me; dark+=.5*groove(q,.7)*me
            bd=(dn<34); hgt+=.8*np.clip((34-dn)/.8,0,1)*me; hgt-=1.*groove(dn-34.5,.8)*me; t=t*(dn>36)
        T[me]=t[me]*(nm not in ('rib','collar'))
        if nm=="collar" and n in ("shirt","jacket"): e_=np.minimum(X*10-0,99); hgt+=0*me
    g0=np.random.default_rng(7); band=np.zeros((H,W),'f4'); ribs=.5+.5*np.cos((xx/PX*1000)*6.2832/2.1); rb=(who==names.index('rib')) if 'rib' in names else np.zeros((H,W),bool); ds=np.where(rb,99,ds); hgt+=.9*(ribs-.5)*rb-.7*groove(dn-.5,1.)*~rb; hgt-=1.1*groove(ds,1.)-.35*np.exp(-((ds-3)/2)**2); hgt-=.5*T; hgt+=.30*pk*np.exp(-((dh-9)/8)**2)-.35*np.exp(-((dh-20.5)/1.2)**2)
    g=1-.22*groove(dn-.6,.8)*~rb-.20*(1-ribs)*rb-.30*groove(ds,.8)-.16*T+.012*noise(1,1)+.012*noise(12,12)-np.clip(dark,0,.8); C=np.repeat(np.clip(g,0,1)[...,None],3,2)*.93
# colour runs over the edges
o=mask.astype("f4"); C=C*o[...,None]; hgt=hgt*o
for _ in range(10):
    c=cv2.blur(C.astype("f4"),(3,3)); h_=cv2.blur(hgt.astype("f4"),(3,3)); q=cv2.blur(o,(3,3)); w=(o==0)&(q>0); C[w]=(c/np.maximum(q,1e-6)[...,None])[w]; hgt[w]=(h_/np.maximum(q,1e-6))[w]; o[w]=1
C[o==0]=C[mask>0].mean(0); cv2.imwrite(sys.argv[3],(np.clip(C,0,1)**(1/2.2)*255).round().astype("u1")[::-1,:,::-1],[cv2.IMWRITE_JPEG_QUALITY,84]); cv2.imwrite(sys.argv[4],np.clip(110+hgt*48,0,255).round().astype("u1")[::-1],[cv2.IMWRITE_JPEG_QUALITY,86])
