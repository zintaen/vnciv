"""Clothes sewn from flat pieces and let fall on her as she stands: blender -b -P sew.py -- jeans|tee OUT.npz [under.npz]
A piece: its outline in metres on the cloth (rest), where it is held round the body before it is sewn (start). Edges that belong together are pulled shut."""
import sys,os,json; sys.path.insert(0,os.getcwd()); import bpy, numpy as np, common, math
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt
a=sys.argv[sys.argv.index("--")+1:]; what,out=a[0],a[1]
m,b=common.body(); PZ=json.load(open("g/pose.json")); BX=np.array(PZ["X"]).reshape(-1,3); BF=b["tri"]; J=m["J"]
moved=lambda n:np.array(J[n]) # (she is dressed with her arms held out as the mesh has them, then lets them down)
par=[next((k for k,(x,_) in enumerate(m["bones"]) if x==p),-1) for _,p in m["bones"]]; Q1=np.array([x["q"] for x in PZ["M"]]); O=np.array([x["o"] for x in PZ["M"]])
def rotm(q): x,y,z,w=q; return np.array([[1-2*(y*y+z*z),2*(x*y-w*z),2*(x*z+w*y)],[2*(x*y+w*z),1-2*(x*x+z*z),2*(y*z-w*x)],[2*(x*z-w*y),2*(y*z+w*x),1-2*(x*x+y*y)]])
def posed(t,V=None,ji=None,jw=None,back=False):
    """the skin on the way from the mesh's own pose (0) to how she stands (1)"""
    own=V is None
    if own and t>=1: return BX
    if t<=0: return b["V"].astype(float) if own else V
    if own: V,ji,jw=b["V"].astype(float),b["ji"],b["jw"]
    M=[]; P=np.zeros_like(O); 
    for i,q in enumerate(Q1):
        q=q*(1 if q[3]>=0 else -1); an=2*math.acos(min(1,q[3])); ax=q[:3]/(np.linalg.norm(q[:3])+1e-12); M.append(rotm(np.r_[ax*math.sin(an*t/2),math.cos(an*t/2)])); P[i]=np.array(PZ["M"][i]["p"])*t+O[i]*(1-t) if par[i]<0 else P[par[i]]+M[par[i]]@(O[i]-O[par[i]])
    M=np.array(M)
    if back: # from the pose back to the mesh's own
        B=np.zeros((len(V),3,4))
        for k in range(4): i=ji[:,k]; w=(jw[:,k]/255.)[:,None,None]; B+=w*np.concatenate([M[i],(P[i]-np.einsum("nij,nj->ni",M[i],O[i]))[:,:,None]],2)
        return np.linalg.solve(B[:,:,:3],(V-B[:,:,3])[:,:,None])[:,:,0]
    X=np.zeros_like(V)
    for k in range(4): i=ji[:,k]; X+=(jw[:,k]/255.)[:,None]*(np.einsum("nij,nj->ni",M[i],V-O[i])+P[i])
    return X
STEP=float(a[a.index("--step")+1]) if "--step" in a else 0.0085
def line(pts,n=None): # a smooth line through points, n+1 stations
    p=np.array(pts,float); s=np.r_[0,np.cumsum(np.linalg.norm(np.diff(p,axis=0),axis=1))]; n=n or max(2,int(round(s[-1]/STEP)))
    if len(p)==2: u=np.linspace(0,1,n+1)[:,None]; return p[0]*(1-u)+p[1]*u
    # Catmull-Rom, then evenly
    q=np.r_[[2*p[0]-p[1]],p,[2*p[-1]-p[-2]]]; o=[]
    for i in range(1,len(q)-2):
        t=np.linspace(0,1,24,endpoint=False)[:,None]; o.append(.5*((2*q[i])+(-q[i-1]+q[i+1])*t+(2*q[i-1]-5*q[i]+4*q[i+1]-q[i+2])*t**2+(-q[i-1]+3*q[i]-3*q[i+1]+q[i+2])*t**3))
    o=np.concatenate(o+[p[-1:]]); s=np.r_[0,np.cumsum(np.linalg.norm(np.diff(o,axis=0),axis=1))]; u=np.linspace(0,s[-1],n+1); return np.stack([np.interp(u,s,o[:,k]) for k in (0,1)],1)
length=lambda p:np.linalg.norm(np.diff(p,axis=0),axis=1).sum()
class Cloth:
    def __init__(s): s.R=[]; s.P=[]; s.F=[]; s.S=[]; s.pc=[]; s.n=0; s.names=[]
    def piece(s,name,edges,start):
        """edges: [(name, stations)] round the piece in order (each ends where the next begins)"""
        ring=np.concatenate([e[:-1] for _,e in edges]); k=len(ring); lo,hi=ring.min(0),ring.max(0); g=[]
        h=STEP*0.95; ys=np.arange(lo[1],hi[1],h*.866)
        for r,y in enumerate(ys): xs=np.arange(lo[0]+(r%2)*h/2,hi[0],h); g.append(np.c_[xs,np.full(len(xs),y)])
        g=np.concatenate(g); x,y=g.T; inside=np.zeros(len(g),bool); d=np.full(len(g),9.)
        for i in range(k):
            p,q=ring[i],ring[(i+1)%k]; c=((p[1]>y)!=(q[1]>y)); 
            with np.errstate(divide="ignore",invalid="ignore"): inside^=c&(x<(q[0]-p[0])*(y-p[1])/(q[1]-p[1])+p[0])
            e=q-p; t=np.clip(((g-p)@e)/(e@e),0,1); d=np.minimum(d,np.linalg.norm(g-p-t[:,None]*e,axis=1))
        g=g[inside&(d>h*.55)]; V=np.r_[ring,g]; o=delaunay_2d_cdt([Vector(v) for v in V],[(i,(i+1)%k) for i in range(k)],[],1,1e-6); assert len(o[0])==len(V),(name,len(o[0]),len(V)); F=np.array(o[2]); at={}; i=0
        for nme,e in edges: at[nme]=s.n+(np.arange(i,i+len(e))%k); i+=len(e)-1
        s.names.append(name); s.R.append(np.c_[V,np.zeros(len(V))]); s.P.append(np.array([start(v) for v in V])); s.F.append(F+s.n); s.pc.append(np.full(len(V),len(s.names)-1)); s.n+=len(V); return at
    def sew(s,p,q): assert len(p)==len(q),(len(p),len(q)); s.S.append(np.c_[p,q])
    def fall(s,*A,**K):
        return (0,)*5 if '--bind' in a else s.fall_(*A,**K)
    def fall_(s,colliders,frames,press=0,mass=.15,stiff=(15,15,5,.5),pin=None,shrink=0,thick=.003,sewf=20):
        for o in list(bpy.data.objects): bpy.data.objects.remove(o)
        S=bpy.context.scene; S.frame_start=1; S.frame_end=frames; q=lambda P:np.c_[P[:,0],-P[:,2],P[:,1]]
        for V,F in colliders:
            Vs=V if isinstance(V,list) else [V]; me=bpy.data.meshes.new("b"); me.from_pydata(q(Vs[0]).tolist(),[],F.tolist()); o=bpy.data.objects.new("b",me); bpy.context.collection.objects.link(o)
            if len(Vs)>1:
                o.shape_key_add(name="Basis"); a0,a1=DOWN; fr=np.linspace(a0,a1,len(Vs))
                for i,v in enumerate(Vs[1:],1):
                    k=o.shape_key_add(name=str(i)); k.data.foreach_set("co",q(v).astype("f4").ravel())
                    for j,f in enumerate(fr): k.value=1.0 if j==i else 0.0; k.keyframe_insert("value",frame=float(f))
                for fc in [c for l in o.data.shape_keys.animation_data.action.layers for st in l.strips for bg in st.channelbags for c in bg.fcurves]:
                    for kp in fc.keyframe_points: kp.interpolation="LINEAR"
            c=o.modifiers.new("c","COLLISION"); o.collision.thickness_outer=thick;  o.collision.thickness_inner=.004; o.collision.cloth_friction=2; o.collision.damping=.6
        R,P,F=np.concatenate(s.R),np.concatenate(s.P),np.concatenate(s.F); sw=np.concatenate(s.S); pc=np.concatenate(s.pc); R=R+np.c_[pc*2.0,0*pc,0*pc]
        me=bpy.data.meshes.new("cl"); me.from_pydata(q(P).tolist(),sw.tolist(),F.tolist()); o=bpy.data.objects.new("cl",me); bpy.context.collection.objects.link(o); o.shape_key_add(name="Basis"); k=o.shape_key_add(name="rest"); k.data.foreach_set("co",R.astype("f4").ravel()); k.value=0
        md=o.modifiers.new("cloth","CLOTH"); c=md.settings; c.quality=10; c.mass=mass; c.tension_stiffness,c.compression_stiffness,c.shear_stiffness,c.bending_stiffness=stiff; c.tension_damping=c.compression_damping=c.shear_damping=8; c.bending_damping=.5; c.air_damping=1.5; c.use_sewing_springs=True; c.sewing_force_max=sewf; c.rest_shape_key=k; c.shrink_min=shrink
        if pin is not None: vg=o.vertex_groups.new(name="pin"); [vg.add([int(i)],float(w),"REPLACE") for i,w in pin.items()]; c.vertex_group_mass="pin"; c.pin_stiffness=.4
        md.collision_settings.collision_quality=4; md.collision_settings.distance_min=.0025; md.collision_settings.use_self_collision=True; md.collision_settings.self_distance_min=.0013; md.collision_settings.self_friction=3; md.point_cache.frame_end=frames
        dg=bpy.context.evaluated_depsgraph_get()
        for f in range(1,frames+1):
            S.frame_set(f)
            if f%20==0: X=s.read(o); g=np.linalg.norm(X[sw[:,0]]-X[sw[:,1]],axis=1); print("frame",f,"open seams mm",(g.mean()*1000).round(1),(g.max()*1000).round(1),"y",X[:,1].min().round(3),X[:,1].max().round(3),flush=True)
        return s.read(o),R,F,sw,pc
    def read(s,o):
        e=o.evaluated_get(bpy.context.evaluated_depsgraph_get()); me=e.to_mesh(); X=np.empty(len(me.vertices)*3,"f4"); me.vertices.foreach_get("co",X); X=X.reshape(-1,3); e.to_mesh_clear(); return np.c_[X[:,0],X[:,2],-X[:,1]].astype(float)
DOWN=(45,85); END=.62 if what in ('tee','shirt','jacket','aodai') else 1.; cm=.01; C=Cloth()
even=lambda X:common.even(b,X)
def ringat(y,cx,cz,rx,rz): return lambda t:np.array([cx+rx*np.sin(t),y,cz+rz*np.cos(t)])
# tops, cm: half the chest, waist and hem of a panel, length in the middle and at the side, half the neck, how deep it is cut in front and behind, the sleeve (half its width above, at the hem, its length, its cap), cloth (weight, stiffness)
TOPS=dict(tee=dict(ch=23,wa=21.8,he=23.4,L=60,Ls=60,nw=6.7,nf=7.0,nb=1.5,w=16.2,hw=14.6,SL=18.5,cap=11.5,mass=.16,stiff=(22,18,6,.35),FR=140),
 shirt=dict(ch=23.6,wa=21.6,he=24.2,L=69,Ls=62,nw=6.6,nf=6.6,nb=1.6,w=16.6,hw=11.2,SL=57,cap=12,mass=.13,stiff=(30,26,10,1.3),FR=150),
 jacket=dict(ch=27,wa=26,he=26,L=64,Ls=64,nw=7.4,nf=7.2,nb=1.6,w=19,hw=11.5,SL=61,cap=11.5,mass=.17,stiff=(24,20,8,1.0),FR=150),
 aodai=dict(ch=21.7,wa=18.6,he=18.0,L=43,Ls=41,nw=6.3,nf=5.6,nb=1.4,w=14.4,hw=10.8,SL=55,cap=12.5,mass=.12,stiff=(30,26,10,1.2),FR=150))
if what in TOPS:
    g_=TOPS[what]; LONG=g_["SL"]>30
    # a woman's loose T-shirt, size M: chest 92 cm round (body 83), 60 long, set-in sleeves
    nk=moved("neck"); HP=1.318; cz=0.0
    half=g_['ch']*cm; hem=g_['he']*cm; L=-g_['L']*cm; LS=-g_['Ls']*cm; NW=g_['nw']*cm; WA=-38*cm if what!='aodai' else -31*cm
    def panel(front):
        nd=-(g_['nf'] if front else g_['nb'])*cm; neck=line([(NW,0),(NW*.948,nd*.42),(NW*.687,nd*.86),(0,nd),(-NW*.687,nd*.86),(-NW*.948,nd*.42),(-NW,0)],30 if front else 22)
        arm=lambda s:line([(s*18.2*cm,-3.6*cm),(s*(16.9 if front else 17.4)*cm,-10*cm),(s*(17.6 if front else 18)*cm,-15.5*cm),(s*half,-20.5*cm)],22)
        side=lambda s:line([(s*half,-20.5*cm),(s*g_['wa']*cm,WA),(s*hem,LS)],46); sh=lambda s:line([(s*NW,0),(s*18.2*cm,-3.6*cm)],13)
        z=1 if front else -1
        def start(v):
            t=v[0]/(half*1.02)*math.pi/2; w=np.clip((-v[1])/(.12),0,1); rz=(0.105 if front else 0.115)*w**.5+.012; gw=np.clip((1.06-(HP+v[1]))/.16,0,1); rz+=.032*gw; return np.array([math.sin(np.clip(t,-1.57,1.57))*(.175+.045*gw) if abs(v[0])>0 else 0,HP+.012+v[1]*0.985,cz+z*(rz*max(0,math.cos(t))**.6+.006)])
        return C.piece("front" if front else "back",[("neck",neck),("shR",sh(-1)),("armR",arm(-1)),("sideR",side(-1)),("hem",line([(-hem,LS),(-hem*.62,LS*.35+L*.65),(0,L),(hem*.62,LS*.35+L*.65),(hem,LS)] if LS!=L and (front or what!='aodai') else [(-hem,LS),(hem,LS)],54)),("sideL",side(1)[::-1]),("armL",arm(1)[::-1]),("shL",sh(1)[::-1])],start)
    f,k=panel(True),panel(False)
    for e in ("shR","shL","sideR","sideL"): C.sew(f[e],k[e])
    for s,n in ((1,"L"),(-1,"R")):
        sh,el=moved(f"upperarm_{n}"),moved(f"forearm_{n}"); ax=(el-sh)/np.linalg.norm(el-sh); out_=np.array([s,0,0])-ax*ax[0]*s; out_/=np.linalg.norm(out_); fw=np.cross(ax,out_)*s; w=g_['w']*cm; cap=g_['cap']*cm; SL=g_['SL']*cm; hw=g_['hw']*cm; wr=moved(f'hand_{n}'); l1=np.linalg.norm(el-sh); ax2=(wr-el)/np.linalg.norm(wr-el); out2=np.array([s,0,0])-ax2*ax2[0]*s; out2/=np.linalg.norm(out2); fw2=np.cross(ax2,out2)*s
        # cap: from the front underarm over the top to the back one (x>0 is the front half)
        half1=line([(w,-cap),(w*.72,-cap*.80),(w*.45,-cap*.28),(w*.18,-cap*.03),(0,0)],22); half2=line([(0,0),(-w*.20,-cap*.03),(-w*.50,-cap*.25),(-w*.74,-cap*.74),(-w,-cap)],22)
        def start(v,s=s,sh=sh,ax=ax,out_=out_,fw=fw,ax2=ax2,out2=out2,fw2=fw2,l1=l1):
            u=-v[1]+.012; W_=w+(hw-w)*np.clip((-v[1]-cap)/(SL-cap),0,1); t=v[0]/W_*math.pi*.97; k_=math.cos(t)
            if not LONG: r=.060; return sh+ax*u+out_*(k_*(r if k_>0 else .047)+.004)+fw*math.sin(t)*r*.92
            r=max(W_/math.pi*1.04,.034); q=np.clip((u-l1+.03)/.06,0,1); c=sh+ax*min(u,l1)+ax2*max(0,u-l1); o_=out_*(1-q)+out2*q; f_=fw*(1-q)+fw2*q; return c+o_*(k_*(r if k_>0 else min(r,.050))+.004)+f_*math.sin(t)*r*.95
        under=lambda x:line([(x*w,-cap),(x*hw,-SL)],54 if LONG else 9)
        e=C.piece("sleeve"+n,[("back",half1[::-1][::-1]) if False else ("f",half1),("k",half2),("uk",under(-1)),("hem",line([(-hw,-SL),(hw,-SL)],34)),("uf",under(1)[::-1])],start)
        C.sew(e["f"][::-1],f["arm"+n] if n=="R" else f["arm"+n][::-1]); C.sew(e["k"],k["arm"+n] if n=="R" else k["arm"+n][::-1]); C.sew(e["uk"],e["uf"][::-1])
    col=[([even(posed(t)) for t in np.linspace(0,END,7)],BF)]
    # (jeans under it: the hips a little fuller; hands and forearms stay out of the cloth's way)
    fat=(4.5*np.clip((.985-b["V"][:,1])/.02,0,1)*(np.abs(b["V"][:,0])<.21))[:,None]/1000; col=[([X_+common.vnormals(X_,BF)*fat for X_ in col[0][0]],BF[~(np.isin(b["ji"][:,0],[i for i,(n_,_) in enumerate(m["bones"]) if n_.split("_")[0] in ("hand","thumb","index","middle","ring","pinky")+(() if LONG else ("forearm",))])[BF].any(1))])]
    for under_ in [x for x in a[2:] if x.endswith('npz')]:
        u=np.load(under_); jx=u['X0']; jf=u['F'].copy(); cn=np.array([0,0,.02]); fn=np.cross(jx[jf[:,1]]-jx[jf[:,0]],jx[jf[:,2]]-jx[jf[:,0]]); up_=(jx[jf]).mean(1)[:,1]>.70; jf=jf[up_]; fn=fn[up_]; inv=((jx[jf].mean(1)-cn)*fn*[1,0,1]).sum(1)<0; jf[inv]=jf[inv][:,::-1]; col.append(([posed(t,jx,u['ji'],u['jw']) for t in np.linspace(0,END,7)],jf))
    X,R,F,sw,pc=C.fall(col,int(os.environ.get("FR",g_['FR'])),mass=g_['mass'],stiff=g_['stiff'])
# legs, m and cm: the hem's height; how far each edge at the knee and the hem stands off the jeans'; cloth
LEGS=dict(jeans=dict(H=.060,kn=0,he=0,mass=.38,stiff=(45,40,18,3.0)),slacks=dict(H=.050,kn=.9,he=.2,mass=.20,stiff=(30,26,10,.9)),silk=dict(H=.058,kn=3.8,he=7.5,mass=.12,stiff=(26,22,8,.7)))
if what in LEGS:
    g_=LEGS[what]
    # straight women's jeans, waist at y=.965, 4 panels and a band; hips 90 round (body 85), knee 41, hem 39
    TOP,CR,KN,HE=.966,.722,.42,g_['H']; th,shi,fo=[moved(n+"_L") for n in ("thigh","shin","foot")]
    lx=lambda y:np.interp(y,[fo[1],shi[1],th[1]],[fo[0],shi[0],th[0]]); lz=lambda y:np.interp(y,[fo[1],shi[1],th[1]],[fo[2],shi[2],th[2]+.004])
    ed={}
    for n,s in (("L",1),("R",-1)):
        for fr in (1,0):
            w_,h_,c_,k0,k1,e0,e1=(17.6,21.6,-4.2,-.8,18.6,-.4,18.4) if fr else (18.6,23.2,-8.6,-4.0,17.6,-3.4,17.0); k0-=g_['kn']; k1+=g_['kn']; e0-=g_['he']; e1+=g_['he']; cre=(h_+c_)/2; rise=0 if fr else 2.6; q=lambda x,y:(x*cm,y); cx=0. if fr else 2.6
            cent=line([q(cx,TOP+rise*cm),q(cx*.45,CR+.13),q(cx*.05+(0 if fr else -.6),CR+.055),q(c_*.38,CR+.012),q(c_,CR)],30)
            ins=line([q(c_,CR),q((c_+k0)/2-(-.3 if fr else -1.0),(CR+KN)/2+.03),q(k0,KN),q(e0,HE)],76); hem=line([q(e0,HE),q(e1,HE)],22); out_=line([q(e1,HE),q(k1,KN),q(h_-.7,CR+.0),q(h_,CR+.09),q(w_+cx+1.1,TOP-.045),q(w_+cx+.4,TOP)],100); top=line([q(w_+cx+.4,TOP),q(cx,TOP+rise*cm)],22); z=1 if fr else -1; W2=(h_-c_)/2
            def start(v,s=s,z=z,cre=cre,fr=fr,h_=h_,rise=rise):
                x,y=v[0]/cm,v[1]; t=(x-cre)/11.2*math.pi/2*.93; t=np.clip(t,-1.62,1.62); r=np.interp(y,[.04,.10,.42,.70],[.086,.070,.066,.088])*np.interp(y,[.06,.42,.70],[1+2*g_['he']/18.8,1+2*g_['kn']/19.4,1]); rx=min(r,.088); A=np.array([lx(y)+rx*math.sin(t),y,lz(y)+z*((2*r-rx)*math.cos(t)+.006)]); u=np.clip(x/h_,-.05,1.0)*math.pi/2; B_=np.array([.182*math.sin(u),y,np.interp(y,[.80,.97],[.018,.048])+z*(np.interp(y,[.8,.97],[.125,.075])*max(0,math.cos(u))**.8+.004)]); k=np.clip((y-CR+.015)/.075,0,1); k=k*k*(3-2*k); p=A*(1-k)+B_*k; p[0]=max(p[0],.0022); p[0]*=s; return p
            E=[("cent",cent),("ins",ins),("hem",hem),("out",out_),("top",top)]
            ed[n,fr]=C.piece(("front" if fr else "back")+n,E,start)
        C.sew(ed[n,1]["ins"],ed[n,0]["ins"]); C.sew(ed[n,1]["out"],ed[n,0]["out"])
    for fr in (1,0): C.sew(ed["L",fr]["cent"],ed["R",fr]["cent"])
    sh_=np.load('g/shoe.npz'); hull=sh_['part']<2; FS=sh_['F'][hull[sh_['F'][:,0]]]
    X,R,F,sw,pc=C.fall([([even(posed(t)) for t in np.linspace(0,END,7)],BF),([posed(t,sh_['X0'],sh_['ji'],sh_['jw']) for t in np.linspace(0,END,7)],FS)],int(os.environ.get("FR",120)),mass=g_['mass'],stiff=g_['stiff'],sewf=30)
from mathutils.bvhtree import BVHTree
if '--bind' in a: u=np.load(out); X,R,F,sw,pc=[u[k] for k in ('X','R','F','sew','pc')]; C.names=list(u['names'])
if '--arms' in a: # a long loose sleeve that crumpled as it fell: it lies round the arm as its pattern says, with slack folds at the elbow and over the cuff
    P0=np.concatenate(C.P).astype(float); on=np.array(['sleeve' in str(C.names[k]) for k in pc]); V0=b["V"].astype(float); up_=np.isin(b['ji'][:,0],[i for i,(n_,_) in enumerate(m['bones']) if n_.split('_')[0] in ('upperarm','forearm','elbow')])
    k_=np.where(up_)[0]; q=k_[np.array([((V0[k_]-p_)**2).sum(1).argmin() for p_ in P0[on]])]; c0=V0[q]; v_=-R[on][:,1]; x_=R[on][:,0]-2.0*pc[on]; SL_=v_.max(); f_=np.exp(-((v_-.30)/.055)**2)+.8*np.exp(-((v_-SL_+.045)/.035)**2)
    axs=np.array([moved('forearm_L' if 'L' in str(C.names[k])[-1] else 'forearm_R') for k in pc[on]]); shs=np.array([moved('upperarm_L' if str(C.names[k])[-1]=='L' else 'upperarm_R') for k in pc[on]]); hds=np.array([moved('hand_L' if str(C.names[k])[-1]=='L' else 'hand_R') for k in pc[on]])
    lo_=np.linalg.norm(P0[on]-shs,axis=1)>np.linalg.norm(axs-shs,axis=1); A_,B_=np.where(lo_[:,None],axs,shs),np.where(lo_[:,None],hds,axs); d_=(B_-A_)/np.linalg.norm(B_-A_,axis=1)[:,None]; ct=A_+((P0[on]-A_)*d_).sum(1)[:,None]*d_; o_=P0[on]-ct; o_/=np.linalg.norm(o_,axis=1)[:,None]+1e-9
    P1=P0[on]+o_*((.005 if what=='jacket' else 0)+f_*.0036*np.sin(v_*2*np.pi/.024+x_*34+1.5*np.sin(x_*31))*np.clip(.45+.75*np.sin(x_*52+v_*38+pc[on]*1.7),0,1)+.0015*np.sin(v_*61+x_*40))[:,None]
    P1=P1-d_*(np.where(lo_,{'shirt':.07,'jacket':.11}.get(what,0),0)*((P0[on]-A_)*d_).sum(1))[:,None] # (the cuff ends at the wrist)
    ji_,jw_=b['ji'][q],b['jw'][q]; X=X.astype(float); Y_=posed(END,P1,ji_,jw_); X[on]=Y_
# --- what it hangs on: the body's bones under every point, evened out; then back to the mesh's own pose
EV=even(posed(END)); dom=np.array([n_.split('_')[0] for n_,_ in m['bones']])[b['ji'][:,0]]; low_=np.isin(dom,['forearm','hand','thumb','index','middle','ring','pinky']); arm_=low_|((dom=='upperarm')&(EV[:,1]<1.17)); T1=BF[~arm_[BF].any(1)]; trees=[(BVHTree.FromPolygons([Vector(v) for v in EV],t_.tolist()),t_) for t_ in (T1,BF)]; # (trunk pieces hang on the trunk, not on the arm beside them)
nbn=len(O); WW=np.zeros((len(X),nbn)); best=np.zeros(len(X),int); gap=np.zeros(len(X))
LEG_=str(C.names[0])[:-1] in ('front','back') and str(C.names[0])[-1] in 'LR'; own=[(BVHTree.FromPolygons([Vector(v) for v in EV],t_.tolist()),t_) for s_ in (1,-1) for t_ in [T1[(EV[T1][:,:,0].mean(1)*s_>-.002)]]] if LEG_ else 0 # (a wide leg's inner side hangs on its own leg, however near the other is)
for i,x in enumerate(X):
    tree,TF=own[0 if str(C.names[pc[i]])[-1]=='L' else 1] if LEG_ else trees[int('sleeve' in str(C.names[pc[i]]))]; p,n,f,d=tree.find_nearest(Vector(x)); q=TF[f]; A_,B_,C_=EV[q]; v0,v1,v2=B_-A_,C_-A_,np.array(p)-A_; d00,d01,d11,d20,d21=v0@v0,v0@v1,v1@v1,v2@v0,v2@v1; de=d00*d11-d01*d01+1e-18; v=(d11*d20-d01*d21)/de; w=(d00*d21-d01*d20)/de; gap[i]=d; best[i]=q[np.argmax([1-v-w,v,w])]
    for c,u in zip((1-v-w,v,w),q):
        for k in range(4): WW[i,b["ji"][u,k]]+=c*b["jw"][u,k]/255.
sd=np.r_[F[:,0],F[:,1],F[:,2],sw[:,0],sw[:,1]]; dd=np.r_[F[:,1],F[:,2],F[:,0],sw[:,1],sw[:,0]]; dg=np.bincount(np.r_[sd,dd],minlength=len(X))[:,None]
for _ in range(14): Z=np.zeros_like(WW); np.add.at(Z,sd,WW[dd]); np.add.at(Z,dd,WW[sd]); WW=Z/dg
# seams shut: both sides meet in the middle, the cloth beside follows
def shut(X):
    rt=np.arange(len(X)); 
    def find(i):
        while rt[i]!=i: i=rt[i]
        return i
    for p,q in sw: rt[find(p)]=find(q)
    g=np.array([find(i) for i in range(len(X))]); cn=np.bincount(g,minlength=len(X)); M_=np.stack([np.bincount(g,X[:,k],minlength=len(X)) for k in range(3)],1)/np.maximum(cn,1)[:,None]; on=cn[g]>1; D=np.where(on[:,None],M_[g]-X,0); D0=D.copy()
    a_=np.r_[F[:,0],F[:,1],F[:,2]]; b_=np.r_[F[:,1],F[:,2],F[:,0]]; dg=np.bincount(np.r_[a_,b_],minlength=len(X))[:,None]
    for _ in range(12): Z=np.zeros_like(D); np.add.at(Z,a_,D[b_]); np.add.at(Z,b_,D[a_]); D=np.where(on[:,None],D0,Z/dg)
    return X+D,g
_,g0=shut(X.astype(float)); WW=np.stack([np.bincount(g0,WW[:,k],minlength=len(X)) for k in range(nbn)],1)[g0]; WW/=WW.sum(1,keepdims=True); best=best[g0] # (both sides of a seam hang on the same bones: else it opened as an arm came down)
ji=np.argsort(-WW,1)[:,:4]; w4=np.take_along_axis(WW,ji,1); w4/=w4.sum(1,keepdims=True); jw=np.round(w4*255).astype(int); jw[:,0]+=255-jw.sum(1)
X,group=shut(X)
if '--arms' in a: # and where it is set in, the cloth evens out
    on=np.array(['sleeve' in str(C.names[k]) for k in pc]); near_=np.zeros(len(X)); np.maximum.at(near_,sw[on[sw[:,0]]!=on[sw[:,1]]].ravel(),1.); a_=np.r_[F[:,0],F[:,1],F[:,2],F[:,1],F[:,2],F[:,0]]; b_=np.r_[F[:,1],F[:,2],F[:,0],F[:,0],F[:,1],F[:,2]]; cg=np.bincount(group,minlength=len(X)); dg_=np.bincount(a_,minlength=len(X))[:,None]
    mean=lambda Z:np.stack([np.bincount(group,Z[:,k],minlength=len(X)) for k in range(Z.shape[1])],1)[group]/cg[group][:,None]
    for _ in range(9): Z=near_.copy(); np.maximum.at(Z,a_,near_[b_]-.1); near_=mean(Z[:,None])[:,0]
    k_=np.maximum(np.clip(near_*1.4,0,1)*.6,np.where(on,0,.5)*np.clip((1.318-X[:,1])/.05,.08,1))[:,None] # (and what crumpled in the body)
    for _ in range(34): Z=np.zeros_like(X); np.add.at(Z,a_,X[b_]); X=mean(X+(Z/dg_-X)*k_)
X0=posed(END,X,ji,jw,back=True); print("back and forth mm",(np.abs(posed(END,X0,ji,jw)-X).max()*1000).round(3))
np.savez(out,X0=X0,ji=ji,jw=jw,best=best,group=group,X=X,R=R,F=F,sew=sw,pc=pc,names=C.names); print("points",len(X),"tris",len(F))
