"""The ao dai's pictures from its fall: python daibake.py g/dai.npz OUTDIR → near-tunic.jpg (grey: shade in the folds, the yarn, seams), near-tunic-2.jpg (the same with a woven pattern), near-tunic-h.jpg (what the fine cloth's folds turn the light mesh's normals by), g/aodai0.npz for wear.py, g/tunic-uv.npy
One picture runs from the collar to the hem: the bodice ends at the slit, js panels.js goes on below it in the same places of the picture (U_, V_ and EDGE are its numbers too)."""
import sys,numpy as np,cv2,common
JK='jk' in sys.argv[1] # (the sun jacket: g/jk.npz -> near-jacket*.jpg, g/jacket0.npz)
z=np.load(sys.argv[1],allow_pickle=True); O=sys.argv[2]; H,L=z["H"].item(),z["L"].item(); m,b=common.body(); W_,H_,PX=2048,1664,1230.; U_,V_=PX/W_,PX/H_; EDGE,HEM,SLIT=.235,.055,1.0; r=np.random.default_rng(5)
SH={0:(.245,-.040),1:(.245,-.040),2:(.735,-.040),3:(.735,-.040)}
for p in (4,5): # the sleeves beside them, upright
    q=L["R"][L["pc"]==p]; SH[p]=((1.145 if p==4 else 1.480)-(q[:,0].min()+q[:,0].max())/2,.02-q[:,1].min())
SH[6]=(.02,.045); RIBY=.50 if JK else 1.269
at=lambda M:M["R"]+np.array([SH[p] for p in M["pc"]]); RH,RL=at(H)*PX,at(L)*PX; assert RL.min()>4 and RL[:,0].max()<W_-4 and RL[:,1].max()<H_-4,(RL.min(0),RL.max(0))
unit=lambda v:v/np.maximum(np.linalg.norm(v,axis=-1,keepdims=True),1e-12)
X,Y,Fh,Fl=z["X"],z["Y"],z["Fh"],z["Fl"]; NX,NY=common.vnormals(X,Fh),common.vnormals(Y,Fh); NL=common.vnormals(z["Xl"],Fl)
def raster(R,F): # which triangle a texel lies in, and where in it
    I=np.full((H_,W_),-1,np.int32)
    for i,t in enumerate(F): cv2.fillConvexPoly(I,np.round(R[t]*16).astype(np.int32),i,cv2.LINE_8,4)
    y,x=np.where(I>=0); t=F[I[y,x]]; A,B,C=R[t[:,0]],R[t[:,1]],R[t[:,2]]; P=np.c_[x,y].astype(float); cr=lambda a,b:a[:,0]*b[:,1]-a[:,1]*b[:,0]; d=cr(B-A,C-A); u=cr(P-A,C-A)/d; v=cr(B-A,P-A)/d; w=np.clip(np.c_[1-u-v,u,v],0,1); return y,x,I[y,x],t,w/w.sum(1,keepdims=True)
def frame(P,R,F): # how the picture lies on each triangle, as three's perturbNormal2Arb has it
    e1,e2=P[F[:,1]]-P[F[:,0]],P[F[:,2]]-P[F[:,0]]; a,c=R[F[:,1]]-R[F[:,0]],R[F[:,2]]-R[F[:,0]]; n=unit(np.cross(e1,e2)); d=a[:,0]*c[:,1]-a[:,1]*c[:,0]; g=lambda k:(np.cross(e2,n)*a[:,k,None]+np.cross(n,e1)*c[:,k,None])*np.sign(d)[:,None]; return g(0),g(1)
nt=np.zeros((H_,W_,3),"f4"); nt[...,2]=1; dsp=np.zeros((H_,W_),"f4"); mask=np.zeros((H_,W_),"u1"); who=np.full((H_,W_),9,"u1")
y,x,i,t,w=raster(RH,H["F"]); wt=H["w"][t]; mix=lambda Q,k,w_:np.einsum("nk,nkc->nc",w_,Q[k]); nh=unit(mix(NX,wt,w)); d=(mix(X-Y,wt,w)*unit(mix(NY,wt,w))).sum(1)*1000; dsp[y,x]=d; mask[y,x]=1; who[y,x]=H["pc"][t[:,0]]; NH=np.zeros((H_,W_,3),"f4"); NH[y,x]=nh
def into(y,x,N,T,B,n): # the fine cloth's normal in the light one's frame
    s=1/np.sqrt(np.maximum((T*T).sum(1),(B*B).sum(1)))[:,None]; return np.linalg.solve(np.stack([T*s,B*s,N],2),n[:,:,None])[:,:,0]
T,B=frame(Y[H["w"]],RH,H["F"]); low=(who[y,x]==1)|(who[y,x]==3); nt[y[low],x[low]]=into(0,0,unit(mix(NY,wt[low],w[low])),T[i[low]],B[i[low]],nh[low])
y,x,i,t,w=raster(RL,L["F"]); T,B=frame(z["Xl"][L["w"]],RL,L["F"]); ok=mask[y,x]>0; nt[y[ok],x[ok]]=into(0,0,unit(mix(NL,L["w"][t[ok]],w[ok])),T[i[ok]],B[i[ok]],NH[y[ok],x[ok]]); print("turned by, degrees",np.degrees(np.arccos(np.clip(unit(nt[mask>0])[:,2],-1,1)))[::50].mean().round(1),"at most",np.percentile(np.degrees(np.arccos(np.clip(unit(nt[mask>0])[::50,2],-1,1))),99).round(1),"folds mm",np.percentile(dsp[mask>0],[1,99]).round(1))
# --- below the fall's end the panels hang free: a few long soft folds, no more
yy,xx=np.mgrid[0:H_,0:W_]; my=yy/PX; mx=xx/PX; noise=lambda sx,sy:(lambda q:(q-q.mean())/q.std())(cv2.GaussianBlur(r.normal(size=(H_,W_)).astype("f4"),(0,0),sigmaX=sx*PX/1000,sigmaY=sy*PX/1000)); ss=lambda x:np.clip(x,0,1)**2*(3-2*np.clip(x,0,1)); edge=np.full((H_,W_),99.,"f4"); RY=my-SH[0][1]
hgt=np.zeros((H_,W_),"f4"); long_=noise(9,150)*.9+noise(4,60)*.18
for p in (() if JK else (0,2)):
    rim=RL[(L["pc"]==p)&(np.abs(L["R"][:,1]-SLIT)<.02)]/PX; X_=mx-SH[p][0]; cx=SH[p][0]; q=L["R"][(L["pc"]==p)]; q=q[np.abs(L["P"][L["pc"]==p][:,1]-SLIT)<3e-4]; a0,a1=q[:,0].min(),q[:,0].max(); mid=(a0+a1)/2; hw=(a1-a0)/2; print("panel half wide at the slit",p,hw.round(4),"middle",mid.round(4)); tt=np.clip((SLIT-RY)/(SLIT-HEM),0,1); half=hw+(EDGE-hw)*tt; on=(np.abs(mx-SH[p][0])<.24)&(RY<SLIT)&(RY>HEM-.012); mask[on]=1; e=np.minimum((half-np.abs(X_-mid)),RY-HEM)*1000; edge[on]=e[on]; k=1-ss((RY-.835)/.10); k=np.where(on,k,0); hgt+=long_*k*1.0
    fl=np.clip((RY-.80)/.06,0,1); nt[on]=nt[on]*ss((RY-.825)/.10)[on][:,None]+np.array([0,0,1.])*(1-ss((RY-.825)/.10)[on][:,None]); dsp[on]*=ss((RY-.825)/.10)[on]
mask[(my>RIBY-.003)&(my<RIBY+(.13 if JK else .081))&(mx<.50)]=1 # (the collar's place)
# --- seams: raglan and side as fine grooves, on her right the closing edge that lies over; darts; the cuffs' turned edge
def lines(sel):
    f=np.full((H_,W_),255,"u1"); [cv2.line(f,tuple(np.round(p).astype(int).tolist()),tuple(np.round(q).astype(int).tolist()),0,1) for p,q in sel]; return cv2.distanceTransform(f,cv2.DIST_L2,5)/PX*1000
P3=H["P"]; e=np.r_[H["F"][:,[0,1]],H["F"][:,[1,2]],H["F"][:,[2,0]]]; k=np.sort(e,1); _,ix,ct=np.unique(k,axis=0,return_index=True,return_counts=True); rim=e[ix[ct==1]]; mid=P3[rim].mean(1); wl=H["w"][rim]; dup=np.bincount(H["w"],minlength=H["w"].max()+1)>1; pc=H["pc"][rim[:,0]]; col=mid[:,1]>1.285; col&=(np.abs(mid[:,0])<.09)&(pc<6); cuff=(pc>3)&(pc<6)&~dup[wl].any(1)&~col; sewn=dup[wl].all(1)&~((pc==1)|(pc==3))&(np.abs(mid[:,1]-SLIT)>.004); right=sewn&(mid[:,0]<0)&np.isin(pc,(0,))&(not JK)
ds,dr,dc,dn=lines(RH[rim[sewn]]),lines(RH[rim[right]]),lines(RH[rim[cuff]]),lines(RH[rim[col]]); g=lambda D,w:np.exp(-(D/w)**2)
hgt-=1.0*g(ds,.9)-.25*np.exp(-((ds-2.6)/1.8)**2)*(1+.6*noise(2.5,2.5)); hgt+=.8*ss((4-dr)/1.)*(who==0); hgt-=.8*g(dn,.8); hgt+=.6*np.clip((9-dc)/.8,0,1)*(who>3)*(who<9)
dart=[]
for p,(x0,y0,y1,x1) in ((0,(.078,.925,1.115,.070)),(2,(.072,.92,1.14,.066))): dart+=[[np.array([s*x0+SH[p][0],y0+SH[p][1]])*PX,np.array([s*x1+SH[p][0],y1+SH[p][1]])*PX] for s in (1,-1)]
for s in (1,-1): dart.append([np.array([s*.150+SH[0][0],1.095+SH[0][1]])*PX,np.array([s*.095+SH[0][0],1.135+SH[0][1]])*PX])
dd=lines(dart); fade=1-np.max([np.exp(-(((xx-q[0])**2+(yy-q[1])**2)/(2*(.014*PX)**2))) for _,q in dart],0); fade=fade*(not JK); hgt-=fade*(.26*g(dd,.8)-.08*np.exp(-((dd-2.2)/1.5)**2)) # (a dart runs out to nothing at its point)
hgt+=.9*np.clip((5-edge)/.8,0,1)*(edge>-1)*(edge<90); hgt-=.5*g(edge-5.3,.7)*(edge<90) # the panels' rolled edge
if JK: exec(open('jackpic.py').read())
yarn=noise(9,.32)*.55+noise(.32,5)*.30; hgt+=.016*yarn; hgt+=.05*noise(3,3)*ss((40-np.minimum(ds,dn))/40)
gy,gx=np.gradient(cv2.GaussianBlur(hgt,(0,0),.6)); q=PX/1000; nt[...,0]-=gx*q*nt[...,2]; nt[...,1]-=gy*q*nt[...,2]; nt=unit(nt)
hollow=cv2.GaussianBlur(dsp,(0,0),7*q)-dsp; shade=1-.055*np.clip(hollow,0,5)+.012*np.clip(-hollow,0,3); C=shade*(1+.007*yarn+.010*noise(14,14))*(1-.26*g(ds,.7))*(1-.22*g(dn-.4,.7))*(1-.10*fade*g(dd,.6))*(1-.20*g(edge-5.2,.6)*(edge<90))*(1-.35*g(np.minimum(dr-4.2,9),.6)*(who==0)); C=np.clip(C*.93,0,1)
if JK: C=C*(1-dark); jacktile()
# --- the pattern: small five-petalled flowers with two leaves, woven in the same yarn, half set, every other one turned
step=.058; row=np.floor(my/step*1.15); cx=(np.floor(mx/step-.5*(row%2))+.5+.5*(row%2))*step; cy=(row+.5)*step/1.15; ax,ay=(mx-cx)*1000,(my-cy)*1000; tn=((np.floor(mx/step)+row)%2)*.63+.2; rx,ry=ax*np.cos(tn)-ay*np.sin(tn),ax*np.sin(tn)+ay*np.cos(tn); rad,ang=np.hypot(rx,ry),np.arctan2(ry,rx); pet=6.4+2.3*np.cos(5*ang)-.9*np.cos(10*ang); fl=np.clip((pet-rad)/.5,0,1); fl*=1-.8*np.clip((1.5-np.abs(rad-2.6))/.5,0,1)*(rad<3.2)*(rad>2.0); fl=np.maximum(fl,np.clip((1.3-rad)/.4,0,1)); fl*=1-.6*(np.abs(((ang/(2*np.pi)*5+.0)%1)-.0)<.03)*(rad>3)
for s in (1,-1): lx,ly=rx-s*11.5,ry+6.0; c_,s_=np.cos(s*.75),np.sin(s*.75); u,v=lx*c_-ly*s_,lx*s_+ly*c_; lf=np.clip((1-(u/6.2)**2-(v/(2.4*(1-.25*u/6.2)))**2)*4,0,1); fl=np.maximum(fl,lf*(1-.7*(np.abs(v)<.28)))
fl=cv2.GaussianBlur(fl.astype("f4"),(0,0),.7); twill=.5+.5*np.sin((mx*1000+my*1000)*2*np.pi/1.7); P=np.clip(C*(.80+fl*(.17+.06*twill)),0,1) # (the ground a little deeper, so that the flowers' brighter weave is not cut off at white)
def spread(C): # colour runs over the edges
    C=C.astype("f4"); C=C[...,None] if C.ndim==2 else C; o=(mask>0).astype("f4"); C=C*o[...,None]
    for _ in range(12):
        c=cv2.blur(C,(3,3)); c=c[...,None] if c.ndim==2 else c; q=cv2.blur(o,(3,3)); w=(o==0)&(q>0); C[w]=(c/np.maximum(q,1e-6)[...,None])[w]; o[w]=1
    C[o==0]=C[mask>0].mean(0); return C
for n,c in ((("near-jacket.jpg",C),) if JK else (("near-tunic.jpg",C),("near-tunic-2.jpg",P))): cv2.imwrite(f"{O}/{n}",(spread(c)[...,0]**(1/2.2)*255).round().clip(0,255).astype("u1")[::-1],[cv2.IMWRITE_JPEG_QUALITY,88])
cv2.imwrite(f"{O}/near-{'jacket' if JK else 'tunic'}-h.jpg",((spread(nt)*.5+.5)*255).round().clip(0,255).astype("u1")[::-1,:,::-1],[cv2.IMWRITE_JPEG_QUALITY,90,cv2.IMWRITE_JPEG_SAMPLING_FACTOR,cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444])
# --- what is worn, for wear.py: the pieces side by side as sew.py leaves them
pk=np.array([0,0,1,1,2,3,4])[L["pc"]]; w=L["w"]; first=z["fl"]; s=np.where(first[w]!=np.arange(len(w)))[0]; Xl=z["Xl"][w]; nb=int(z["nb"]); Alw=z["Al"][w]
for p in (() if JK else (0,2)): # at the slit the panels hang from every other point: those between lie on the straight line the panel draws there, no slit of light
    k=np.where((L["pc"]==p)&(np.abs(L["P"][w][:,1]-SLIT)<3e-4) if len(L["P"])!=len(w) else (L["pc"]==p)&(np.abs(L["P"][:,1]-SLIT)<3e-4))[0]; k=k[np.argsort(L["R"][k,0])]; assert len(k)==75,len(k)
    for Q in (Xl,Alw): Q[k[2:-2:2]]=(Q[k[1:-3:2]]+Q[k[3:-1:2]])/2
def four(A): A=np.clip(A[:,:nb],0,None); ji=np.argsort(-A,1)[:,:4]; w4=np.take_along_axis(A,ji,1); w4/=w4.sum(1,keepdims=True); jw=np.round(w4*255).astype(int); jw[:,0]+=255-jw.sum(1); return ji,jw
ji,jw=four(Alw); V=b["V"].astype(float); best=np.array([((V-p)**2).sum(1).argmin() for p in z["Xl"]])[w]
rib=z["rib"].item(); rib["uv"]=np.c_[(.03+rib["u"])*PX/W_,(RIBY+rib["v"])*PX/H_]; kd=rib.get("kind",np.zeros(len(rib["u"]))); rib["uv"][kd==1]=ZIP(rib["u"],rib["v"])[kd==1] if JK else 0; rib["uv"][kd==2]=METAL if JK else 0; rib["ji"],rib["jw"]=four(rib["A"]); rib["fix"]=rib["A"][:,nb:nb+12]; assert rib["u"][kd==0].max()<.47 and rib["v"][kd==0].max()<.13
np.savez("g/jacket0.npz" if JK else "g/aodai0.npz",rib=rib,ready=1,fixv=Alw[:,nb:nb+12],X0=Xl,X=Xl,F=L["F"],R=np.c_[L["R"][:,0]+pk*2.,L["R"][:,1],0*pk],pc=pk,names=["front","back","sleeveL","sleeveR"]+["hood"]*JK,sew=np.c_[first[w][s],s],group=w,ji=ji,jw=jw,best=best,uv=(RL+.5)/[W_,H_]); print("worn points",len(w),"tris",len(L["F"]))
