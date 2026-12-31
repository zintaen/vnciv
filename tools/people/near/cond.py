import sys,os; sys.path.insert(0,os.getcwd()); from view import *
d=np.load("g/head.npz",allow_pickle=True); X=d["X"]; L=d["land"]; new(); F=d["F"]; k=float(d["k"]); t=d["t"]; c=np.array([0,L[27,1]-0.012,0.035]); bpy.context.scene.world.node_tree.nodes["Background"].inputs[1].default_value=1.0
for o in bpy.data.objects:
    if o.type=="LIGHT": o.data.energy*=0.45
P=X-c; az=np.degrees(np.arctan2(P[:,0],P[:,2])); y=(X[:,1]-L[27,1])*1000/k # mm over the nose's root
aaz=np.abs(az); hl=np.interp(aaz,[0,20,38,52,62,72,84,100,112,125,150,180],[66,65,59,43,22,-6,8,30,0,-40,-62,-66]); 
np.save("g/inhair.npy",y-hl)
# hair colour by point
m=bpy.data.materials.new("s"); m.use_nodes=True; nt=m.node_tree; p=nt.nodes["Principled BSDF"]; p.inputs["Roughness"].default_value=.5; vc=nt.nodes.new("ShaderNodeVertexColor"); vc.layer_name="c"; nt.links.new(vc.outputs[0],p.inputs["Base Color"])
o=add(X,F,m); u=np.unique(F); w=np.clip((y-hl)[u]/4+0.5,0,1)[:,None]; col=np.array([[.60,.37,.27]])*(1-w)+np.array([[.012,.008,.006]])*w
lip=np.zeros(len(X)); 
ca=o.data.color_attributes.new("c","FLOAT_COLOR","POINT"); ca.data.foreach_set("color",np.c_[col,np.ones(len(u))].ravel().astype("f4"))
# eyes: white, a dark iris
eye=d["eye"]; em=bpy.data.materials.new("e"); em.use_nodes=True; q=em.node_tree.nodes["Principled BSDF"]; q.inputs["Roughness"].default_value=.15; v2=em.node_tree.nodes.new("ShaderNodeVertexColor"); v2.layer_name="c"; em.node_tree.links.new(v2.outputs[0],q.inputs["Base Color"])
o=add(X,d["FI"],em); u=np.unique(d["FI"]); E=X[u]; r=np.minimum(*[np.where(E[:,2]>e[2],np.hypot(E[:,0]-e[0],E[:,1]-e[1]+0.0006),1) for e in eye]); w=np.clip((0.0058-r)/0.0004,0,1)[:,None]; ca=o.data.color_attributes.new("c","FLOAT_COLOR","POINT"); ca.data.foreach_set("color",np.c_[np.array([[.62,.58,.55]])*(1-w)+np.array([[.03,.015,.008]])*w,np.ones(len(u))].ravel().astype("f4"))
S=bpy.context.scene; S.render.image_settings.file_format="PNG"
b=S.world.node_tree.nodes["Background"]; b.inputs[0].default_value=(.75,.75,.75,1)
R=2.2
for n,a,e in [("f",0,0),("l",42,0),("r",-42,0),("pl",88,0),("pr",-88,0)]:
    A=math.radians(a); shot(c+R*np.array([math.sin(A),0,math.cos(A)]),c,math.degrees(2*math.atan(0.15/R)),f"c_{n}.png",1024,1024)
np.savez("g/cams.npz",c=c,R=R,half=0.15)
