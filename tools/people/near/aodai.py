"""An ao dai cut on her: blender -b -P aodai.py -- g/dai.npz [--flat]
A close surface over her with the bust bridged is cut along the tailor's lines (raglan from the collar to the armpit, side, under the arm, the slit), each piece laid flat, laid out again in fine
triangles that meet at the seams, given its ease and let fall as cloth. Twice over: hi (5 mm, with the folds) and lo (9.5 mm, what is worn; the folds become its picture, daibake.py)."""
import sys,os,json,math; sys.path.insert(0,os.getcwd()); import bpy, numpy as np, common
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt, convex_hull_2d
a=sys.argv[sys.argv.index("--")+1:]; OUT=a[0]; m,b=common.body(); J={k:np.array(v,float) for k,v in m["J"].items()}; vec=lambda P:[Vector(p) for p in P]; ss=lambda x:np.clip(x,0,1)**2*(3-2*np.clip(x,0,1)); tree=lambda V,F:BVHTree.FromPolygons(vec(V),F.tolist())
JK=os.environ.get('CUT')=='jacket' # (a light sun jacket out of the same cut: no slit, a hem at the hip, wide, elastic at hem and cuffs)
SLIT,LOW,HI,LO=1.000,.852 if JK else .80,.0044,.0095; BF=b["tri"]; BV=common.even(b,b["V"].astype(float)); nb=len(m["bones"])
# --- the skin's bones on the way from the mesh's pose (0) to how she stands (1), as in sew.py
PZ=json.load(open("g/pose.json")); par=[next((k for k,(x,_) in enumerate(m["bones"]) if x==p),-1) for _,p in m["bones"]]; O=np.array([x["o"] for x in PZ["M"]])
def rotm(q): x,y,z,w=q; return np.array([[1-2*(y*y+z*z),2*(x*y-w*z),2*(x*z+w*y)],[2*(x*y+w*z),1-2*(x*x+z*z),2*(y*z-w*x)],[2*(x*z-w*y),2*(y*z+w*x),1-2*(x*x+y*y)]])
def rig(t):
    M=[]; P=np.zeros_like(O)
    for i,x in enumerate(PZ["M"]):
        q=np.array(x["q"]); q=q*(1 if q[3]>=0 else -1); an=2*math.acos(min(1,q[3])); ax=q[:3]/(np.linalg.norm(q[:3])+1e-12); M.append(rotm(np.r_[ax*math.sin(an*t/2),math.cos(an*t/2)])); P[i]=np.array(x["p"])*t+O[i]*(1-t) if par[i]<0 else P[par[i]]+M[par[i]]@(O[i]-O[par[i]])
    return np.concatenate([np.array(M),(P-np.einsum("nij,nj->ni",np.array(M),O))[:,:,None]],2)
def pose(V,W,t,back=False):
    B=np.einsum("nk,kij->nij",W,rig(t))
    return np.linalg.solve(B[:,:,:3],(V-B[:,:,3])[:,:,None])[:,:,0] if back else np.einsum("nij,nj->ni",B[:,:,:3],V)+B[:,:,3]
BW=np.zeros((len(BV),nb)); [np.add.at(BW,(np.arange(len(BV)),b["ji"][:,k]),b["jw"][:,k]/255.) for k in range(4)]; END=.8
def soft(D,F,k,w=.6,keep=None):
    s=np.r_[F[:,0],F[:,1],F[:,2]]; d=np.r_[F[:,1],F[:,2],F[:,0]]; g=np.bincount(np.r_[s,d],minlength=len(D)).clip(1)[:,None]
    for _ in range(k): Z=np.zeros_like(D); np.add.at(Z,s,D[d]); np.add.at(Z,d,D[s]); Q=(Z/g-D)*w; D=D+(Q if keep is None else Q*keep)
    return D
# --- her upper body in triangles under 6 mm, rounded between the points
V=BV; A=np.c_[BW,b["fix"].reshape(-1,12).astype(float)]; F=BF; c=V[F].mean(1); hand=np.isin(b["ji"][:,0],[i for i,(n,_) in enumerate(m["bones"]) if n.split("_")[0] in ("thumb","index","middle","ring","pinky")])
F=F[(c[:,1]>LOW-.05)&(c[:,1]<1.40)&~hand[F].any(1)]; u,F=np.unique(F,return_inverse=True); F=F.reshape(-1,3); V,A=V[u],A[u]
for _ in range(4):
    N=common.vnormals(V,F); e=np.sort(np.r_[F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]],1); ue,inv=np.unique(e,axis=0,return_inverse=True); l=np.linalg.norm(V[ue[:,0]]-V[ue[:,1]],axis=1); big=l>.0065
    if not big.any(): break
    p,q=V[ue[big,0]],V[ue[big,1]]; mid=(p+q)/2; pr=lambda o,n:mid-((mid-o)*n).sum(1)[:,None]*n; new=mid*.3+.35*(pr(p,N[ue[big,0]])+pr(q,N[ue[big,1]])); at=np.full(len(ue),-1); at[big]=len(V)+np.arange(big.sum()); V=np.r_[V,new]; A=np.r_[A,(A[ue[big,0]]+A[ue[big,1]])/2]; k=at[inv].reshape(3,-1).T; o=[]
    for t,(x,y,z) in zip(F.tolist(),k.tolist()): # x on 01, y on 12, z on 20
        p0,p1,p2=t; w=(x>=0)+(y>=0)+(z>=0)
        if w==0: o.append(t)
        elif w==3: o+=[[p0,x,z],[x,p1,y],[z,y,p2],[x,y,z]]
        elif w==1: o+=[[p0,x,p2],[x,p1,p2]] if x>=0 else [[p0,p1,y],[p0,y,p2]] if y>=0 else [[p0,p1,z],[z,p1,p2]]
        else: o+=[[x,p1,y],[p0,x,y],[p0,y,p2]] if z<0 else [[z,y,p2],[p0,p1,y],[p0,y,z]] if x<0 else [[p0,x,z],[x,p1,p2],[x,p2,z]]
    F=np.array(o)
# --- the bust, the small of the back and between the shoulder blades bridged: the hull of each slice of the trunk, evened up and down
T0=tree(BV,BF); ys=np.arange(LOW-.06,1.31,.005); th=np.linspace(-np.pi,np.pi,121)[:-1]; ZC=.045; R0=np.zeros((len(ys),120))
for i,y in enumerate(ys):
    P=[]
    for t in th: h=T0.ray_cast(Vector((0,y,ZC)),Vector((math.sin(t),0,math.cos(t))),.3); r=h[3] if h[0] is not None else .1; P.append(r if abs(r*math.sin(t))<.152 else .152/abs(math.sin(t)))
    P=np.array(P); xy=np.c_[P*np.sin(th),P*np.cos(th)]; hu=xy[convex_hull_2d(xy.tolist())];
    for k,t in enumerate(th): # the ray against the hull
        d=np.array([math.sin(t),math.cos(t)]); p,q=hu,np.roll(hu,-1,0); e=q-p; de=d[0]*e[:,1]-d[1]*e[:,0]; s=(p[:,0]*e[:,1]-p[:,1]*e[:,0])/np.where(np.abs(de)<1e-9,1e9,de); w=(p[:,0]*d[1]-p[:,1]*d[0])/np.where(np.abs(de)<1e-9,1e9,de); ok=(s>0)&(w>=-1e-6)&(w<=1+1e-6); R0[i,k]=max(P[k],s[ok].max() if ok.any() else 0)
gs=lambda R,s:np.stack([(np.exp(-((ys-y)/s)**2/2)[:,None]*R).sum(0)/np.exp(-((ys-y)/s)**2/2).sum() for y in ys]); R1=R0.copy()
for _ in range(3): R1=np.maximum(R0,gs(R1,.016)); R1=R1*.5+.25*(np.roll(R1,1,1)+np.roll(R1,-1,1))
R1=np.maximum(R0*.995,gs(R1,.010))
Rf=R1.copy(); dth=2*np.pi/120
RND=float(os.environ.get('ROUND','.050' if JK else '.030')); PAD=float(os.environ.get('PAD','.008' if JK else '.003')) # (how round the bodice is over the point of the breast; the lining's stand)
for _ in range(1): Rf=gs(Rf,RND); Rf=np.stack([(np.exp(-((np.angle(np.exp(1j*(th-t)))*.12/(RND*1.1))**2)/2)*Rf).sum(1)/np.exp(-((np.angle(np.exp(1j*(th-t)))*.12/(RND*1.1))**2)/2).sum() for t in th],1)
Mf=(ss((ys-(.86 if JK else 1.03))/.04)*(1-ss((ys-1.215)/.04)))[:,None]*(1-ss((np.abs(th)-1.15)/.35)); print("chest: farthest before and after mm",(R1*Mf).max().round(4),(Rf*Mf).max().round(4)); R1=R1*(1-Mf)+(Rf+PAD)*Mf; Mb=ss((np.abs(th)-1.7)/.5); Mb=ss((ys-1.06)/.06)[:,None]*Mb; R1=R1*(1-Mb)+gs(Rf,.045)*Mb # (behind, the slices widen at once where the arms begin)
if JK: # the jacket is cut straight: from the chest to the hip nothing goes in at her waist
    iy=lambda y:int(round((y-ys[0])/.005)); a0_,a1_=R1[iy(.89)],R1[iy(1.12)]; w_=np.clip((ys-.89)/.23,0,1)[:,None]; RJ=np.where((ys<1.12)[:,None],np.maximum(R1,(a0_*(1-w_)+a1_*w_)*float(os.environ.get('BOX',.97))),R1); RJ=gs(RJ,.02); MJ=np.broadcast_to((1-ss((ys-1.10)/.05))[:,None],R1.shape)
def at_(V,R): t=np.arctan2(V[:,0],V[:,2]-ZC); fi=(V[:,1]-ys[0])/.005; ft=(t+np.pi)/(2*np.pi)*120; i=np.clip(fi.astype(int),0,len(ys)-2); k=ft.astype(int)%120; y,w=np.clip(fi-i,0,1),ft%1; return (R[i,k]*(1-w)+R[i,(k+1)%120]*w)*(1-y)+(R[i+1,k]*(1-w)+R[i+1,(k+1)%120]*w)*y
armb=BW[:,[i for i,(n,_) in enumerate(m["bones"]) if n.split("_")[0] in ("upperarm","forearm","hand","elbow")]].sum(1); r=np.hypot(BV[:,0],BV[:,2]-ZC); Ml=np.maximum(Mf,(1-ss((ys-.96)/.07))[:,None]*ss((np.abs(th)-2.3)/.4)) # (the seat's cleft only)
BC=BV+(((at_(BV,R1)-r)*at_(BV,np.broadcast_to(Ml,R1.shape))*(1-ss((armb-.1)/.3)))/np.maximum(r,1e-6))[:,None]*np.c_[BV[:,0],0*r,BV[:,2]-ZC]; T0=tree(BC,BF)
r=np.hypot(V[:,0],V[:,2]-ZC); r0_=r; r=r+(at_(V,R1)-r)*at_(V,np.broadcast_to(Mf,R1.shape)); r=np.maximum(r,r+(at_(V,RJ)-r)*at_(V,MJ)*(np.abs(V[:,0])<.19)*(V[:,1]<1.15)) if JK else r; t=np.arctan2(V[:,0],V[:,2]-ZC); fi=(V[:,1]-ys[0])/.005; ft=(t+np.pi)/(2*np.pi)*120; i0=np.clip(fi.astype(int),0,len(ys)-2); k0=ft.astype(int)%120; wy,wt=np.clip(fi-i0,0,1),ft%1
Rv=(R1[i0,k0]*(1-wt)+R1[i0,(k0+1)%120]*wt)*(1-wy)+(R1[i0+1,k0]*(1-wt)+R1[i0+1,(k0+1)%120]*wt)*wy; mk=(1-ss((np.abs(V[:,0])-.120)/.030))*(1-ss((V[:,1]-1.24)/.04)); arm=A[:,[i for i,(n,_) in enumerate(m["bones"]) if n.split("_")[0] in ("upperarm","forearm","hand","elbow")]].sum(1); mk*=1-ss((arm-.15)/.4); mk*=1-ss((np.abs(t)-1.45)/.5)*ss((V[:,1]-1.05)/.07) # (behind, over the small of the back, nothing: the hull ended in a ledge under the shoulder blades)
mk=(1-ss((arm-.15)/.4))*(1-ss((V[:,1]-1.24)/.04))*(1-ss((np.abs(V[:,0])-.17)/.03)) if JK else mk; D=((np.maximum(Rv,r)-r0_)*mk/np.maximum(r,1e-6))[:,None]*np.c_[V[:,0],0*r,V[:,2]-ZC]; i=np.linalg.norm(D,axis=1).argmax(); print("bridged mm",(np.linalg.norm(D,axis=1)[i]*1000).round(1),V[i].round(3),"in front under the bust",(np.linalg.norm(D,axis=1)[(V[:,2]>.1)&(V[:,1]>1)]*1000).max().round(1),"behind",(np.linalg.norm(D,axis=1)[(V[:,2]<0)&(V[:,1]>1)]*1000).max().round(1)); V=V+soft(D,F,20)
V=soft(V,F,10); ease=.0045+.0020*ss((arm-.3)/.4)+.007*ss((1.03-V[:,1])/.17); ease=.013+.004*ss((arm-.3)/.4)+.006*ss((1.05-V[:,1])/.15) if JK else ease; V=V+common.vnormals(V,F)*ease[:,None]
for _ in range(5): # never nearer to her than 3 mm
    D=np.zeros_like(V)
    for i,x in enumerate(V): q,n,_,_=T0.find_nearest(Vector(x),.03); D[i]=0 if q is None else np.array(n)*max(0,.0032-(x-np.array(q))@np.array(n))
    V=V+np.maximum(np.abs(D),np.abs(soft(D,F,4)))*np.sign(soft(D,F,4)+D*1e-3)
V=soft(V,F,3)
# --- the lines, as fields that are 0 on them
def armfield(V):
    s=np.where(V[:,0]>=0,1.,-1.); o=np.zeros(len(V)); up=np.zeros(len(V)); far=np.zeros(len(V))
    for sg,n in ((1,"L"),(-1,"R")):
        S,E,H=J["upperarm_"+n],J["forearm_"+n],J["hand_"+n]; x1=(E-S)/np.linalg.norm(E-S); x2=(H-E)/np.linalg.norm(H-E); l1=np.linalg.norm(E-S); w=s==sg; v=V[w]; u1=(v-S)@x1; q=ss((u1-l1+.04)/.08)[:,None]; c=(S+x1*u1[:,None])*(1-q)+(E+x2*((v-E)@x2)[:,None])*q
        f=[]
        for x in (x1,x2): ou=np.array([sg,0,0])-x*x[0]*sg; ou/=np.linalg.norm(ou); fw=np.cross(x,ou)*sg; f.append((ou,fw if fw[2]>0 else -fw))
        ou=f[0][0]*(1-q)+f[1][0]*q; fw=f[0][1]*(1-q)+f[1][1]*q; o[w]=((v-c)*fw).sum(1); up[w]=((v-c)*ou).sum(1); far[w]=(v-H)@x2+.010
    k=ss((np.abs(V[:,0])-.13)/.03)*ss((V[:,1]-(1.30-1.05*np.abs(V[:,0])))/.02) if False else (np.abs(V[:,0])>.145).astype(float)*(V[:,1]>1.30-1.02*np.abs(V[:,0]))
    return np.where(k>0,o,V[:,2]-J["upperarm_L"][2]-.020*np.exp(-((V[:,1]-1.02)/.070)**2)),np.where(k>0,up,1.),np.where(k>0,far,-1.)
Lb=np.zeros((len(F),0),int)
def cut(f):
    """every triangle the field changes sign in is parted; its sign is kept as a column of Lb"""
    global V,A,F,Lb
    g=np.where(np.abs(f)<1e-7,1e-7,f); sg=g>0; e=np.sort(np.r_[F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]],1); ue,inv=np.unique(e,axis=0,return_inverse=True); x=sg[ue[:,0]]!=sg[ue[:,1]]; w=(g[ue[x,0]]/(g[ue[x,0]]-g[ue[x,1]]))[:,None]; at=np.full(len(ue),-1); at[x]=len(V)+np.arange(x.sum()); V=np.r_[V,V[ue[x,0]]*(1-w)+V[ue[x,1]]*w]; A=np.r_[A,A[ue[x,0]]*(1-w)+A[ue[x,1]]*w]; k=at[inv].reshape(3,-1).T; o,l=[],[]
    for t,y,L in zip(F.tolist(),k.tolist(),Lb.tolist()):
        s=[bool(sg[i]) for i in t]
        if s[0]==s[1]==s[2]: o.append(t); l.append(L+[int(s[0])]); continue
        i=next(i for i in range(3) if s[i]!=s[(i+1)%3] and s[i]!=s[(i+2)%3]); p,q,r_=t[i],t[(i+1)%3],t[(i+2)%3]; pq,rp=y[i],y[(i+2)%3]; o+=[[p,pq,rp],[pq,q,r_],[pq,r_,rp]]; l+=[L+[int(s[i])]]+[L+[int(not s[i])]]*2
    F,Lb=np.array(o),np.array(l)
cut(armfield(V)[0]); z0=np.where(np.abs(armfield(V)[0])<2e-6)[0]; PIT={}
for s in (1,-1): q=z0[(V[z0,0]*s>.142)&(V[z0,0]*s<.165)&(V[z0,1]<1.215)&(V[z0,1]>1.12)]; PIT[s]=V[q[np.argmin(np.abs(V[q,0]*s-.1515))]]; print("armpit",PIT[s].round(4))
PF,PB=(.036,1.304),(.040,1.340); neck=lambda V:1.294+(.058-V[:,2])*.42+.20*np.abs(V[:,0])+1.2*np.maximum(0,np.abs(V[:,0])-.085)
def rag(V,P):
    f=np.zeros(len(V))
    for s in (1,-1):
        w=(V[:,0]>=0)==(s>0); x,y=np.abs(V[w,0]),V[w,1]; ax,ay=abs(PIT[s][0]),PIT[s][1]; dx,dy=ax-P[0],ay-P[1]; L=math.hypot(dx,dy); al=((x-P[0])*dx+(y-P[1])*dy)/L; ac=((x-P[0])*-dy+(y-P[1])*dx)/L; tt=np.clip(al/L,0,1); f[w]=ac-(.006*np.sin(np.pi*tt)-.0)*(-1) # (a little hollow, as it is cut)
    return f
cut(rag(V,PF)); cut(rag(V,PB)); cut(V[:,1]-neck(V)); cut(armfield(V)[2]); cut(V[:,1]-SLIT); cut(V[:,1]-LOW)
lab=np.arange(len(V)); e=np.r_[F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]; e=e[np.linalg.norm(V[e[:,0]]-V[e[:,1]],axis=1)<1.2e-4] # (points a line left all but together become one)
for _ in range(20): np.minimum.at(lab,e[:,0],lab[e[:,1]]); np.minimum.at(lab,e[:,1],lab[e[:,0]])
F=lab[F]; k=(F[:,0]!=F[:,1])&(F[:,1]!=F[:,2])&(F[:,2]!=F[:,0]); F,Lb=F[k],Lb[k]
c=V[F].mean(1); fr,rf,rb,nk,wr,sl,lo=Lb.T.astype(bool); sleeve=np.where(fr,rf,rb); LEFT=c[:,0]>0; pid=np.where(sleeve,np.where(LEFT,4,5),np.where(fr,np.where(sl,0,1),np.where(sl,2,3))); pid[nk|(sleeve&wr)|(~sleeve&~lo)]=-1; pid[(pid<4)&(np.abs(c[:,0])>.24)]=-1
print("pieces",np.bincount(pid+1).tolist())
def biggest(p): # crumbs a line cut off beside a piece go (joined by edges)
    w=np.where(pid==p)[0]; G=F[w]; e=np.sort(np.r_[G[:,[0,1]],G[:,[1,2]],G[:,[2,0]]],1); _,i=np.unique(e,axis=0,return_inverse=True); i=i.reshape(3,-1); f=np.arange(len(G))
    for _ in range(2000):
        old=f; mn=np.full(i.max()+1,len(G)); [np.minimum.at(mn,x,f) for x in i]; f=np.minimum(f,mn[i].min(0))
        if (old==f).all(): break
    k,n=np.unique(f,return_counts=True); print("piece",p,"crumbs",len(f)-n.max()); pid[w[f!=k[n.argmax()]]]=-1
for p in range(6): biggest(p)
u,F=np.unique(F[pid>=0],return_inverse=True); F=F.reshape(-1,3); fr,pid=fr[pid>=0],pid[pid>=0]; V,A=V[u],A[u]; up=armfield(V)[1]
# --- each piece laid flat (front and back keep what hangs below the slit)
edge={}
for i,t in enumerate(F.tolist()):
    for k in range(3): edge.setdefault((min(t[k],t[(k+1)%3]),max(t[k],t[(k+1)%3])),[]).append(i)
FLAT=[]; X2=lambda U,g:(lambda a,b:a[:,0]*b[:,1]-a[:,1]*b[:,0])(U[g[:,1]]-U[g[:,0]],U[g[:,2]]-U[g[:,0]])
def flatten(ps):
    w=np.where(np.isin(pid,ps))[0]; G=F[w].copy(); own={}
    if ps[0]>3: # opened under the arm: the back half has its own points there
        dup=set()
        for (x,y),f in edge.items():
            if len(f)==2 and pid[f[0]]==pid[f[1]]==ps[0] and fr[f[0]]!=fr[f[1]] and up[x]+up[y]<0: dup|={x,y}
        G=np.where(np.isin(G,list(dup))&~fr[w][:,None],G+len(V),G)
    ids,g=np.unique(G,return_inverse=True); g=g.reshape(-1,3); P=V[ids%len(V)]; me=bpy.data.meshes.new("p"); me.from_pydata(P.tolist(),[],g.tolist()); o=bpy.data.objects.new("p",me); bpy.context.collection.objects.link(o); bpy.context.view_layer.objects.active=o; o.select_set(True); me.uv_layers.new(name="u"); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.unwrap(method="MINIMUM_STRETCH",margin=0,iterations=60); bpy.ops.object.mode_set(mode="OBJECT"); q=np.zeros(len(g)*6,"f4"); me.uv_layers[0].data.foreach_get("uv",q); q=q.reshape(-1,2); lv=np.zeros(len(g)*3,int); me.loops.foreach_get("vertex_index",lv); U=np.zeros((len(ids),2)); U[lv]=q; bpy.data.objects.remove(o)
    e=np.r_[g[:,[0,1]],g[:,[1,2]],g[:,[2,0]]]; ln=lambda Q:np.linalg.norm(Q[e[:,0]]-Q[e[:,1]],axis=1); U*=np.median(np.maximum(ln(P),1e-7)/np.maximum(ln(U),1e-9)) # (the middle edge, not the area: one point that flew off made the whole back half as big)
    for _ in range(60):
        far=e[(ln(U)>1.6*ln(P)+.0004)]; bad=np.zeros(len(U),bool); bad[far]=True
        if not bad.any(): break
        N_=np.zeros((len(U),2)); c_=np.zeros(len(U)); [(np.add.at(N_,e[:,a],U[e[:,b]]),np.add.at(c_,e[:,a],1)) for a,b in ((0,1),(1,0))]; U[bad]=(N_/c_[:,None])[bad]
    print("strays left",int(bad.sum()))
    if X2(U,g).sum()<0: U[:,0]*=-1
    # up is up: along the middle of the front, or from the wrist to the shoulder
    ax=P[:,1] if ps[0]<4 else -(P-J["upperarm_"+"LR"[ps[0]-4]])@((J["hand_"+"LR"[ps[0]-4]]-J["upperarm_"+"LR"[ps[0]-4]])); w_=(np.abs(P[:,0])<.03) if ps[0]<4 else np.ones(len(P),bool); d=np.array([np.polyfit(ax[w_],U[w_,k],1)[0] for k in (0,1)]); d/=np.linalg.norm(d); U=np.c_[U@[d[1],-d[0]],U@d]; U-=[np.mean(U[w_,0]),0]
    if ps[0]<4: U[:,1]+=SLIT-np.mean(U[(np.abs(P[:,1]-SLIT)<1e-5)&w_,1])
    e=np.r_[g[:,[0,1]],g[:,[1,2]]]; s=np.linalg.norm(U[e[:,0]]-U[e[:,1]],axis=1)/np.maximum(np.linalg.norm(P[e[:,0]]-P[e[:,1]],axis=1),1e-9); print("flat",ps,"stretch",np.percentile(s,[2,50,98]).round(3),"size",np.ptp(U,axis=0).round(3)); assert .97<np.median(s)<1.03 and np.percentile(s,99.9)<2,"flattening failed"; return ids,g,U
for ps in ((0,1),(2,3),(4,),(5,)): FLAT.append(flatten(ps))
# --- the outlines, in runs between corners; and the fine triangles within
def runs(p):
    ids,g,U=FLAT[{0:0,1:0,2:1,3:1,4:2,5:3}[p]]; w=np.where(np.isin(pid,(0,1) if p<2 else (2,3) if p<4 else (p,)))[0]; on=pid[w]==p; G=ids[g[on]]; f=w[on]; nxt={}
    d={(int(x),int(y)) for t in G for x,y in ((t[0],t[1]),(t[1],t[2]),(t[2],t[0]))}
    for x,y in d:
        if (y,x) in d: continue
        k=(min(x%len(V),y%len(V)),max(x%len(V),y%len(V))); o=[pid[i] for i in edge[k]]; nb_=[int(q) for q in o if q!=p]; kind=nb_[0] if nb_ else (p if len(o)==2 else (9 if V[k[0],1]>1.2 else 8)); nxt[x]=(y,kind)
    s=next(iter(nxt)); loop=[]; x=s
    while True:
        y,k=nxt[x]; loop.append((x,k)); x=y
        if x==s: break
    if len(loop)!=len(nxt): q=np.array([[*V[x%len(V)].round(3),k_,x>=len(V)] for x,(y,k_) in nxt.items() if x not in {l[0] for l in loop}]); print("LEFT",p,q[:12],q.min(0),q.max(0))
    assert len(loop)==len(nxt),("loops",p,len(loop),len(nxt)); n=len(loop); st=[i for i in range(n) if loop[i][1]!=loop[i-1][1] or (p>3 and loop[i][1]==p and loop[i-1][1]==p and (loop[i-1][0]>=len(V))!=(loop[(i+1)%n][0]>=len(V)))]; o=[]
    for j,i in enumerate(st): e=st[(j+1)%len(st)]; e=e+n if e<=i else e; o.append((loop[i][1],[loop[q%n][0] for q in range(i,e+1)]))
    print("piece",p,[(k,len(r)) for k,r in o]); return o
RUN={p:runs(p) for p in range(6)}; LOC={}
def layout(step,ps):
    R2,P3,AA,PC,FF,WE=[],[],[],[],[],[]; seen={}; n=0; free=[0]
    for p in ps:
        ids,g,U=FLAT[{0:0,1:0,2:1,3:1,4:2,5:3}[p]]; at={int(v):i for i,v in enumerate(ids)}; ring,rw,r3,ra=[],[],[],[]
        for kind,r in RUN[p]:
            o=[x%len(V) for x in r]; rev=(o[0],o[1])>(o[-1],o[-2]); o_=o[::-1] if rev else o; r_=r[::-1] if rev else r; s=np.r_[0,np.cumsum(np.linalg.norm(np.diff(V[o_],axis=0),axis=1))]; k=74 if step==LO and {p,kind} in ({0,1},{2,3}) else max(1,int(round(s[-1]/step))); # (the slit's line has the points the panels hang from: parts.py)
            t=np.linspace(0,s[-1],k+1); f=lambda Y:np.stack([np.interp(t,s,Y[:,c_]) for c_ in range(Y.shape[1])],1)
            key=tuple(o_) if JK or (min(p,kind),max(p,kind))!=(1,3) else (p,)+tuple(o_); we=[("v",o_[0])]+[(key,i) for i in range(1,k)]+[("v",o_[-1])]; u2,u3,ua=f(U[[at[x] for x in r_]]),f(V[o_]),f(A[o_])
            if rev: we,u2,u3,ua=we[::-1],u2[::-1],u3[::-1],ua[::-1]
            ring.append(u2[:-1]); r3.append(u3[:-1]); ra.append(ua[:-1]); rw+=we[:-1]
        ring,r3,ra=map(np.concatenate,(ring,r3,ra)); k=len(ring); h=step*.96; lo_,hi_=ring.min(0),ring.max(0); q=np.concatenate([np.c_[np.arange(lo_[0]+(i%2)*h/2,hi_[0],h),np.full(len(np.arange(lo_[0]+(i%2)*h/2,hi_[0],h)),y)] for i,y in enumerate(np.arange(lo_[1],hi_[1],h*.866))]); x,y=q.T; ins=np.zeros(len(q),bool); d=np.full(len(q),9.)
        for i in range(k):
            p0,p1=ring[i],ring[(i+1)%k]; c_=(p1[1]>y)!=(p0[1]>y)
            with np.errstate(divide="ignore",invalid="ignore"): ins^=c_&(x<(p1[0]-p0[0])*(y-p0[1])/(p1[1]-p0[1])+p0[0])
            e=p1-p0; t=np.clip(((q-p0)@e)/(e@e),0,1); d=np.minimum(d,np.linalg.norm(q-p0-t[:,None]*e,axis=1))
        q=q[ins&(d>h*.55)]; X=np.r_[ring,q]; o=delaunay_2d_cdt(vec(X),[(i,(i+1)%k) for i in range(k)],[],1,1e-7); assert len(o[0])==len(X),(p,len(o[0]),len(X)); T=np.array(o[2]); T=np.where((X2(X,T)<0)[:,None],T[:,::-1],T)
        i3,ia=lift(p,q); R2.append(X); P3.append(np.r_[r3,i3]); AA.append(np.r_[ra,ia]); PC.append(np.full(len(X),p)); FF.append(T+n); WE+=[seen.setdefault(w,len(seen)) for w in rw]+[seen.setdefault((p,"i",i),len(seen)) for i in range(len(q))]; n+=len(X)
    return dict(R=np.concatenate(R2),P=np.concatenate(P3),A=np.concatenate(AA),pc=np.concatenate(PC),F=np.concatenate(FF),w=np.array(WE))
def where(p,q): # which triangle of the piece as cut, and where in it
    k={0:0,1:0,2:1,3:1,4:2,5:3}[p]; ids,g,U=FLAT[k]
    if k not in LOC: LOC[k]=BVHTree.FromPolygons(vec(np.c_[U,0*U[:,0]]),g.tolist())
    return ids,g,U,LOC[k]
def bary(P,Q,t): a_,b_,c_=(P[t[:,i]] for i in range(3)); cr=lambda x,y:x[:,0]*y[:,1]-x[:,1]*y[:,0]; d=cr(b_-a_,c_-a_); d=np.where(np.abs(d)<1e-14,1e-14,d); u_=cr(Q-a_,c_-a_)/d; v_=cr(b_-a_,Q-a_)/d; w=np.clip(np.c_[1-u_-v_,u_,v_],0,1); return w/w.sum(1,keepdims=True)
def lift(p,q):
    ids,g,U,B=where(p,q); t=np.array([B.find_nearest(Vector((x,y,0)))[2] for x,y in q]); w=bary(U,q,g[t]); i=ids[g[t]]%len(V); return np.einsum("nk,nkc->nc",w,V[i]),np.einsum("nk,nkc->nc",w,A[i])
H=layout(HI,range(6)); LP=range(6) if JK else (0,2,4,5); L=layout(LO,LP)
HR=np.zeros(0,int)
if JK and '--nohood' not in a: exec(open('hood.py').read()); LP=(*LP,6); H,HR=hood(H,HI); L,_=hood(L,LO)
def weld(M): n=M["w"].max()+1; first=np.zeros(n,int); first[M["w"][::-1]]=np.arange(len(M["w"]))[::-1]; return first,M["w"][M["F"]]
fh,Fh=weld(H); fl,Fl=weld(L); print("hi",len(fh),len(Fh),"lo",len(fl),len(Fl)); Xh=H["P"][fh]; Wh=soft(H["A"][fh],Fh,8); Wh[:,:nb]/=Wh[:,:nb].sum(1,keepdims=True)
np.savez(OUT,H=H,L=L,**{f"{k}{i}":x for i,f in enumerate(FLAT) for k,x in zip("igU",f)})
if "--flat" in a: sys.exit()
# --- it falls: silk, with ease in its length (the sleeves 5 %, the body 1.2 %), held at the collar
rest=Xh.copy(); sleeve=np.isin(H["pc"][fh],(4,5)); hoody=H["pc"][fh]==6;
for sg,n in ((1,"L"),(-1,"R")):
    S,E,Hn=J["upperarm_"+n],J["forearm_"+n],J["hand_"+n]; x1=(E-S)/np.linalg.norm(E-S); x2=(Hn-E)/np.linalg.norm(Hn-E); l1=np.linalg.norm(E-S); w=sleeve&(rest[:,0]*sg>0); v=rest[w]; u1=(v-S)@x1; q=ss((u1-l1+.03)/.06)[:,None]; rest[w]=v+float(os.environ.get('EASE',.07 if JK else .05))*(x1*np.clip(u1,0,l1)[:,None]+x2*np.clip((v-E)@x2,0,None)[:,None]*q)
rest[:,1]-=.014*np.clip(1.24-rest[:,1],0,.3)/.3*.24*(~sleeve); rest[~sleeve]=rest[~sleeve]*[1.006,1,1.006]
if JK: # longer than her (the hood of more cloth than its shape has: it creases)
    rest[hoody]=(Xh[hoody]-Xh[hoody].mean(0))*float(os.environ.get('HOOD',1.03))+Xh[hoody].mean(0)
if JK: # longer than her, so that it falls in folds over the elastic; the elastic draws hem and cuffs in
    bd_=~sleeve&~hoody; rest[bd_,1]-=.05*np.clip(1.20-Xh[bd_,1],0,None); k=ss((LOW+.034-Xh[:,1])/.008)*(~sleeve); rest[:,[0,2]]-=(rest[:,[0,2]]-[0,.03])*k[:,None]*float(os.environ.get('HEM',.16))
    for sg,n in ((1,'L'),(-1,'R')):
        E,Hn=J['forearm_'+n],J['hand_'+n]; x2=(Hn-E)/np.linalg.norm(Hn-E); w=sleeve&(Xh[:,0]*sg>0); v=Xh[w]; k=ss(((v-Hn)@x2+.044)/.008); r_=v-E; r_=r_-(r_@x2)[:,None]*x2; rest[w]-=r_*k[:,None]*float(os.environ.get('CUFF',.42))
X1=pose(Xh,Wh[:,:nb],END); B1=pose(BC,BW,END); BFk=BF[(~hand[BF].any(1))]
sk=np.load("g/silk0.npz",allow_pickle=True); SW=np.zeros((len(sk["X0"]),nb)); [np.add.at(SW,(np.arange(len(SW)),sk["ji"][:,k]),sk["jw"][:,k]/255.) for k in range(4)]; Xs=pose(sk["X0"].astype(float),SW,END); Fs=sk["F"]; Fs=Fs[Xs[Fs].mean(1)[:,1]>.6]
z=lambda P:np.c_[P[:,0],-P[:,2],P[:,1]]
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
def obj(n,P,F_): me=bpy.data.meshes.new(n); me.from_pydata(z(P).tolist(),[],F_.tolist()); o=bpy.data.objects.new(n,me); bpy.context.collection.objects.link(o); return o
iy_,it_=np.meshgrid(np.arange(1,int((.97-ys[0])/.005),2),np.arange(120),indexing='ij'); TP=np.stack([R1[iy_,it_]*np.sin(th[it_]),ys[iy_],ZC+R1[iy_,it_]*np.cos(th[it_])],-1).reshape(-1,3); a_=((iy_[:-1]//2)*120+it_[:-1]).ravel(); b_=((iy_[:-1]//2)*120+(it_[:-1]+1)%120).ravel(); TF=np.r_[np.c_[a_,b_,a_+120],np.c_[b_,b_+120,a_+120]]; TW=np.array([BW[((BV-p)**2).sum(1).argmin()] for p in TP]); TP=pose(TP,TW,END) # (round her seat an even barrel: no cloth caught in the cleft)
for n,P,F_,t in (("b",B1,BFk,.0022),)+((("seat",TP,TF,.0022),) if JK else ()): # (not the trousers: their waist rolled the panels up; panels.js hangs them over those)
    o=obj(n,P,F_); o.modifiers.new("c","COLLISION"); o.collision.thickness_outer=t; o.collision.thickness_inner=.004; o.collision.cloth_friction=4; o.collision.damping=.6
FR=int(os.environ.get("FR",48)); S=bpy.context.scene; S.frame_start,S.frame_end=1,FR; o=obj("dai",X1,Fh); o.shape_key_add(name="Basis"); k=o.shape_key_add(name="rest"); k.data.foreach_set("co",z(rest).astype("f4").ravel()); k.value=0
md=o.modifiers.new("cloth","CLOTH"); c=md.settings; c.quality=12; c.mass=float(os.environ.get('MASS',.09 if JK else .03)); c.tension_stiffness=c.compression_stiffness=28; c.compression_stiffness=18; c.shear_stiffness=7; c.bending_stiffness=float(os.environ.get('BEND',.12)); c.tension_damping=c.compression_damping=c.shear_damping=6; c.bending_damping=.4; c.air_damping=2; c.rest_shape_key=k
rim=np.r_[np.where((np.abs(Xh[:,1]-neck(Xh))<6e-4)&~hoody)[0],HR]; vg=o.vertex_groups.new(name="pin"); vg.add(rim.tolist(),1.0,"REPLACE"); c.vertex_group_mass="pin"; c.pin_stiffness=5
if JK: vh=o.vertex_groups.new(name="hood"); vh.add(np.where(hoody)[0].tolist(),1.0,"REPLACE"); c.vertex_group_bending="hood"; c.bending_stiffness_max=float(os.environ.get('HBEND',14))
q=md.collision_settings; q.collision_quality=4; q.distance_min=.002; q.use_self_collision=True; q.self_distance_min=.0012; q.self_friction=4; md.point_cache.frame_end=FR
def read(): e=o.evaluated_get(bpy.context.evaluated_depsgraph_get()); me=e.to_mesh(); X=np.empty(len(me.vertices)*3,"f4"); me.vertices.foreach_get("co",X); X=X.reshape(-1,3); e.to_mesh_clear(); return np.c_[X[:,0],X[:,2],-X[:,1]].astype(float)
e_=np.r_[Fh[:,[0,1]],Fh[:,[1,2]]]
for f in range(1,FR+1):
    S.frame_set(f)
    if f%8==0: X=read(); s=np.linalg.norm(X[e_[:,0]]-X[e_[:,1]],axis=1)/np.maximum(1e-9,np.linalg.norm(rest[e_[:,0]]-rest[e_[:,1]],axis=1)); print("frame",f,"stretch",np.percentile(s,[2,50,98]).round(3),"moved mm",(np.linalg.norm(X-X1,axis=1).mean()*1000).round(1),flush=True)
X=read(); np.savez(OUT.replace(".npz","-fall.npz"),X=X,X1=X1,B1=B1,Xs=Xs,Fs=Fs)
# --- what is worn: the fallen cloth evened (its folds go to the picture), never in her
X=pose(X,Wh[:,:nb],END,back=True); bw=lambda *k:Wh[:,[i for i,(n,_) in enumerate(m['bones']) if n.split('_')[0] in k]].sum(1); up,lo_=bw('upperarm'),bw('forearm','hand','elbow'); wa=(ss((up-.80)/.15)+ss((lo_-.80)/.15))[:,None].clip(0,1); X=X-wa*(.25 if JK else 1)*((X-Xh)-soft(X-Xh,Fh,60)); # (of the fall, not of the sleeve itself: that would draw it tight)
TB=tree(BC,BF); TIGHT=float(os.environ.get('TIGHT',.0034)); top_=ss((np.abs(Xh[:,0])-.055)/.04)*ss((Xh[:,1]-1.235)/.03); wt_=np.maximum(ss((up+lo_-.35)/.4),top_); D_=np.zeros_like(X)
for i in np.where(wt_>0)[0]:
    q_,n_,_,_=TB.find_nearest(Vector(X[i]),.035)
    if q_ is not None: n_=np.array(n_); d_=(X[i]-np.array(q_))@n_; D_[i]=-n_*wt_[i]*max(0,d_-TIGHT)*.72
D_=soft(D_,Fh,12); print('drawn in at most mm',(np.linalg.norm(D_,axis=1).max()*1000).round(1)); D_=D_*(not JK); X=X+D_
# the baked folds: at the chest's side and on the shoulder's top only the long ones
calm=np.maximum(top_,ss((np.abs(Xh[:,0])-.05)/.03)*ss((Xh[:,1]-1.10)/.03)*(1-ss((up-.5)/.3)))[:,None]; calm=calm*~hoody[:,None]; X=X-calm*(.4 if JK else .85)*((X-Xh-D_)-soft(X-Xh-D_,Fh,50))
# silk lies over a hollow, not in it: under the shoulder blades and round the point of the breast what lies deeper than its neighbours comes out to them (outwards only: never into her)
span=(np.maximum(ss((-Xh[:,2]-.0)/.03)*ss((Xh[:,1]-1.02)/.05)*(1-ss((Xh[:,1]-1.24)/.04)),ss((Xh[:,2]-.03)/.03)*ss((Xh[:,1]-1.04)/.04)*(1-ss((Xh[:,1]-1.22)/.04)))*(1-ss((up-.3)/.3)))[:,None]; X0_=X.copy()
span=span*~hoody[:,None]
for _ in range(70): n_=common.vnormals(X,Fh); d_=((soft(X,Fh,3)-X)*n_).sum(1)[:,None]; X=X+span*n_*np.maximum(d_,-.00008) # (a point that stands out alone goes in by a hair's breadth at a time)
print('bridged at most mm',(np.linalg.norm(X-X0_,axis=1).max()*1000).round(1))
back=(ss((-Xh[:,2]-.0)/.03)*ss((Xh[:,1]-1.03)/.04)*(1-ss((Xh[:,1]-1.25)/.05))*(1-ss((np.abs(Xh[:,0])-.125)/.02))*(1-ss((up-.3)/.3)))[:,None]; X=X+back*(0 if JK else .92)*(soft(X,Fh,90)-X) # (from blade to blade one even stretch of silk: no dent under their tips)
S1=soft(X,Fh,16); Y=S1+soft(X-S1,Fh,16)
def out_(Y,h,n=6):
    for _ in range(n):
        D=np.zeros_like(Y)
        for i,x in enumerate(Y): q_,n_,_,_=TB.find_nearest(Vector(x),.03); D[i]=0 if q_ is None else np.array(n_)*max(0,h-(x-np.array(q_))@np.array(n_))
        Sg=soft(D,Fh,5); Y=Y+np.where(np.linalg.norm(Sg,axis=1)[:,None]>np.linalg.norm(D,axis=1)[:,None],Sg,D)
    print("worn: pushed at last mm",(np.linalg.norm(D,axis=1).max()*1000).round(2)); return Y
Y=out_(Y,.008 if JK else .0026); Xl=np.zeros((len(L["R"]),3)); Al=np.zeros((len(L["R"]),A.shape[1]))
for p in LP: # each point of lo in hi's flat triangles
    w=np.where(L["pc"]==p)[0]; T=H["F"][H["pc"][H["F"][:,0]]==p]; B=BVHTree.FromPolygons(vec(np.c_[H["R"],0*H["R"][:,0]]),T.tolist()); t=np.array([B.find_nearest(Vector((x,y,0)))[2] for x,y in L["R"][w]]); g=bary(H["R"],L["R"][w],T[t]); i=H["w"][T[t]]; Xl[w]=np.einsum("nk,nkc->nc",g,Y[i]); Al[w]=np.einsum("nk,nkc->nc",g,Wh[i])
Xl,Al=[(np.stack([np.bincount(L["w"],Q[:,k],minlength=len(fl)) for k in range(Q.shape[1])],1)/np.bincount(L["w"],minlength=len(fl))[:,None]) for Q in (Xl,Al)]
# --- the stand of the collar: stiff, everywhere 36 mm high and 5 mm off her neck, its two ends meeting in front with rounded corners
PL=L["P"][fl]; un=np.where((np.abs(PL[:,1]-neck(PL))<6e-4)&(L['pc'][fl]!=6))[0]; c0=Xl[un].mean(0); an=np.arctan2(Xl[un,0]-c0[0],Xl[un,2]-c0[2]); base=lambda t,n=3:np.stack([np.ones_like(t)]+[f(k*t) for k in range(1,n+1) for f in (np.cos,np.sin)],1); rho=lambda Q:np.hypot(Q[:,0]-c0[0],Q[:,2]-c0[2]); wq=np.ones(len(un))
for _ in range(12): cB=np.linalg.lstsq(base(an)*wq[:,None],Xl[un]*wq[:,None],rcond=None)[0]; wq=np.where(rho(Xl[un])>rho(base(an)@cB),5.,1.) # (it lies over what stands out, the ends of the collar bones, and bridges the pit between them)
print("collar line inside by mm",((rho(Xl[un])-rho(base(an)@cB)).max()*1000).round(1)); un_=np.linalg.norm(base(an)@cB-Xl[un],axis=1); print("at",Xl[un][un_.argsort()[-4:]].round(3).tolist(),PL[un][un_.argsort()[-4:]].round(3).tolist()); print("collar line uneven by mm",(np.linalg.norm(base(an)@cB-Xl[un],axis=1).max()*1000).round(1)); Dn=base(an)@cB-Xl[un]; Un=Xl[un].copy()
def along(Q): d=np.linalg.norm(Q[:,None]-Un[None],axis=2); w=np.exp(-(d/.012)**2)+1e-12; return Q+(w[:,:,None]*Dn[None]).sum(1)/w.sum(1)[:,None]*(1-ss(d.min(1)/.045))[:,None]
Xl,X,Y=along(Xl),along(X),along(Y); Xl[un]=base(an)@cB; cA=np.linalg.lstsq(base(an),Al[un],rcond=None)[0]; Al[un]=base(an)@cA # (its line and the stiff stand on it move as one)
hd=np.load("g/head.npz",allow_pickle=True); TH=tree(hd["X"].astype(float),hd["F"].astype(int)); CH,TK=(.046,.0034) if JK else (.036,.0018); tt=np.linspace(-np.pi,np.pi,97); lb=base(tt)@cB; ctr=lambda q:c0+np.array([0,CH*q,.010*q]) # (the neck leans forward)
def neckr(q):
    R=[]
    for t in tt: d=Vector((math.sin(t),0,math.cos(t))); o_=lb[np.argmin(np.abs(tt-t))]; p=ctr(q); p=Vector((p[0],o_[1]+CH*q,p[2])); R.append(max([.030]+[h[3] for T_ in (TB,TH) for h in [T_.ray_cast(p,d,.12)] if h[0] is not None]))
    R=np.array(R); f=base(tt,2)@np.linalg.lstsq(base(tt,2),R,rcond=None)[0]; print("neck mm at",q,(R.min()*1000).round(1),(R.max()*1000).round(1),"off the even line",((R-f).max()*1000).round(1)); return f+max(0,(R-f).max()-.003)+.005,R
rt,_=neckr(1.); mid_=[(q,neckr(q)[1]) for q in (.25,.5,.75)]; r0=np.hypot(lb[:,0]-c0[0],lb[:,2]-c0[2]); arc=np.r_[0,np.cumsum(np.linalg.norm(np.diff(lb,axis=0),axis=1))]
u_=np.unique(np.r_[np.linspace(0,.022,9),np.linspace(.022,arc[-1]-.022,79),np.linspace(arc[-1]-.022,arc[-1],9)]); ph=np.interp(u_,arc,tt)+np.pi; ph=np.where(ph>np.pi,ph-2*np.pi,ph) # (from the middle of the front once round)
arcF=np.interp(np.zeros(1),tt,arc)[0]; lk=np.r_[0,np.cumsum(np.linalg.norm(np.diff(base(np.linspace(0,2*np.pi,400))@cB,axis=0),axis=1))]; ph=np.interp(u_/u_[-1]*lk[-1],lk,np.linspace(0,2*np.pi,400)); wr=lambda f:np.interp((ph+np.pi)%(2*np.pi)-np.pi,tt,f); d_=np.minimum(u_,u_[-1]-u_)*lk[-1]/u_[-1]; rc=.003 if JK else .011; hh=CH-rc+np.sqrt(np.maximum(0,rc**2-np.maximum(0,rc-d_)**2)); side=np.where(ph<np.pi,1,-1)*np.clip(1-d_/.003,0,1)*.0004
r0=r0+0*r0; vi=np.max([np.maximum(0,R+.0025-(r0*(1-q)+rt*q)) for q,R in mid_],0); print('wall nearer to the neck than 2.5 mm by',(vi.max()*1000).round(1)); vi=base(tt,2)@np.linalg.lstsq(base(tt,2),vi,rcond=None)[0].clip(-1,1); vi=np.maximum(vi,0)
prof=[(-.10,.3),(.03,.8),(.25,1),(.5,1),(.75,1),(.93,1),(.985,.72),(1.,0),(.985,-.72),(.93,-1),(.6,-1),(.25,-1),(-.06,-.8)]; W_=[]; B_=base(ph)@cB
for q,o_ in prof:
    k=np.clip(q,0,1)*hh/CH; R=wr(r0)*(1-k)+wr(rt)*k; R=R+wr(vi)*4*k*(1-k); cc=c0+np.outer(k,[0,0,.010]); W_.append(np.c_[cc[:,0]+np.sin(ph)*(R+o_*TK/2)+side,B_[:,1]+q*hh,cc[:,2]+np.cos(ph)*(R+o_*TK/2)])
W_=np.array(W_); nC=len(ph); i_,j_=np.meshgrid(np.arange(len(prof)-1),np.arange(nC-1),indexing="ij"); a_=(i_*nC+j_).ravel(); Fb=np.r_[np.c_[a_,a_+1,a_+nC],np.c_[a_+1,a_+nC+1,a_+nC]]; Wf=W_.reshape(-1,3); Nb=common.vnormals(Wf,Fb); o_=((Nb*np.c_[Wf[:,0]-c0[0],0*Wf[:,0],Wf[:,2]-c0[2]]).sum(1)[:nC*6]).sum(); Fb,Nb=(Fb[:,::-1],-Nb) if o_<0 else (Fb,Nb); acr=np.r_[0,np.cumsum(np.linalg.norm(np.diff(np.array([(q*CH,o_*TK/2) for q,o_ in prof]),axis=0),axis=1))]
near_=np.array([un[((Xl[un]-p)**2).sum(1).argmin()] for p in B_]); rib=dict(A=np.tile(base(ph)@cA,(len(prof),1)),X=Wf,N=Nb,F=Fb,u=np.tile(u_,len(prof)),v=np.repeat(acr,nC),src=np.tile(near_,len(prof)),ao=np.repeat([.6,.8,.95,1,1,1,1,1,.9,.7,.45,.3,.2],nC)); print("collar height mm",(W_[7,:,1]-B_[:,1]).min().round(4),(W_[7,:,1]-B_[:,1]).max().round(4))
if JK: # the zip up the middle, tape, teeth and slider, on what lies there: every 13 mm a row across
    T1_,T2_=tree(Xl,Fl[(L['pc'][L['F'][:,0]]!=6)]),tree(Wf,Fb); ys_=np.arange(LOW+.003,W_[7,:,1][np.r_[:3,-3:0]].min()-.002,.013); zz=[]
    for y in ys_: zz.append(max(h[0][2] for t_ in (T1_,T2_) for x_ in (-.004,.004,0) for h in [t_.ray_cast(Vector((x_,y,.5)),Vector((0,0,-1)))] if h[0] is not None))
    zz=np.array(zz); print('zip',len(ys_),'rows, depth',zz.min().round(3),zz.max().round(3)); zs=zz.copy(); [zs.__setitem__(slice(1,-1),zs[1:-1]*.5+(zs[:-2]+zs[2:])*.25) for _ in range(3)]; zs=np.maximum(zs,zz)
    cr=[(-7.,.3),(-3.1,.5),(-2.7,1.5),(2.7,1.5),(3.1,.5),(7.,.3)]; ty=np.gradient(zs,ys_); ny=1/np.hypot(1,ty); nz=-ty*ny; Zx=[]; Zu=[]; Zf=[]; n_=len(cr); i_=0
    for r_ in range(len(ys_)-1): # (each stretch has its own points: the picture of 26 mm of zip begins again)
        for e_ in (r_,r_+1): Zx+=[[a_*1e-3,ys_[e_]+nz[e_]*b_*1e-3,zs[e_]+ny[e_]*b_*1e-3] for a_,b_ in cr]; Zu+=[[a_*1e-3,((r_%2)+(e_-r_))*.013] for a_,b_ in cr]
        Zf+=[t for q_ in range(n_-1) for t in ([i_+q_,i_+q_+1,i_+n_+q_],[i_+q_+1,i_+n_+q_+1,i_+n_+q_])]; i_+=2*n_
    def box(c_,s_,tp=.8): P_=np.array([[x_,y_,z_] for z_ in (0,1) for y_ in (-1,1) for x_ in (-1,1)],float); P_[:,:2]*=np.where(P_[:,2:]>0,tp,1); return P_*[s_[0]/2,s_[1]/2,s_[2]]+c_,np.array([[4,5,6],[5,7,6],[0,1,5],[0,5,4],[2,6,7],[2,7,3],[0,4,6],[0,6,2],[1,3,7],[1,7,5]])
    e_=len(ys_)-2; at3=lambda dy,b_:np.array([0,ys_[e_]+dy,np.interp(ys_[e_]+dy,ys_,zs)+b_]); Zk=[1]*len(Zx)
    for c_,s_,tp in ((at3(-.004,.0012),(.0085,.012,.0030),.75),(at3(-.004,.0040),(.0035,.007,.0016),.7),(at3(-.020,.0030),(.0055,.026,.0011),.85)): P_,T_=box(c_,s_,tp); Zf+=(T_+len(Zx)).tolist(); Zx+=P_.tolist(); Zu+=[[0,0]]*8; Zk+=[2]*8
    Zx,Zu,Zf=np.array(Zx),np.array(Zu),np.array(Zf); near2=((Zx[:,None]-Xl[None])**2).sum(2).argmin(1); k_=np.ones(len(Zx)); rib=dict(A=np.r_[rib['A'],Al[near2]],X=np.r_[rib['X'],Zx],N=np.r_[rib['N'],common.vnormals(Zx,Zf)],F=np.r_[rib['F'],Zf+len(rib['X'])],u=np.r_[rib['u'],Zu[:,0]],v=np.r_[rib['v'],Zu[:,1]],src=np.r_[rib['src'],near2],ao=np.r_[rib['ao'],k_*.95],kind=np.r_[np.zeros(len(rib['u'])),Zk])
np.savez(OUT,rib=rib,H=H,L=L,X=X,Y=Y,Fh=Fh,fh=fh,Fl=Fl,fl=fl,Xl=Xl,Al=Al,nb=nb); print("OK")
