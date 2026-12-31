"""The fallen ao dai as it lies on her, before it goes to the game: blender -b -P dv.py -- g/dai.npz OUT.jpg (Cycles on the processor)"""
import sys,os; sys.path.insert(0,os.getcwd()); import bpy, numpy as np, common, math
from mathutils import Vector
a=sys.argv[sys.argv.index("--")+1:]; m,b=common.body(); z=np.load(a[0],allow_pickle=True); f=np.load(a[0].replace(".npz","-fall.npz")); q=lambda P:np.c_[P[:,0],-P[:,2],P[:,1]]
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
S=bpy.context.scene; S.render.engine="CYCLES"; S.cycles.device="CPU"; S.cycles.samples=40; S.cycles.use_denoising=True; S.view_settings.view_transform="Standard"
def mat(c,r): M=bpy.data.materials.new("m"); M.use_nodes=True; p=next(n for n in M.node_tree.nodes if n.type=="BSDF_PRINCIPLED"); p.inputs["Base Color"].default_value=(*c,1); p.inputs["Roughness"].default_value=r; return M
def add(P,F,c,r=.5): me=bpy.data.meshes.new("x"); me.from_pydata(q(P).tolist(),[],np.asarray(F).tolist()); me.polygons.foreach_set("use_smooth",[True]*len(me.polygons)); me.materials.append(mat(c,r)); o=bpy.data.objects.new("x",me); bpy.context.collection.objects.link(o)
add(f["B1"],b["tri"],(.55,.36,.27)); add(f["X"],z["Fh"],(.62,.16,.22),.42); add(np.zeros((3,3)),[[0,1,2]],(.8,.79,.76),.45)
for r,e,s in (((50,0,35),3.2,.25),((60,0,-120),1.0,1.)): l=bpy.data.lights.new("s","SUN"); l.energy=e; l.angle=s; o=bpy.data.objects.new("s",l); o.rotation_euler=[math.radians(x) for x in r]; bpy.context.collection.objects.link(o)
w=bpy.data.worlds.new("w"); S.world=w; w.use_nodes=True; w.node_tree.nodes["Background"].inputs[0].default_value=(.75,.8,.9,1); w.node_tree.nodes["Background"].inputs[1].default_value=.55
c=bpy.data.objects.new("c",bpy.data.cameras.new("c")); bpy.context.collection.objects.link(c); S.camera=c; c.data.lens=85; S.render.resolution_x,S.render.resolution_y=620,820; ims=[]
for i,(ang,y,d) in enumerate(((0,1.10,1.45),(60,1.12,1.05),(180,1.10,1.45),(20,1.22,.95))):
    t=Vector((0,-.03,y)); an=math.radians(ang); c.location=t+Vector((math.sin(an)*d,-math.cos(an)*d,.05)); c.rotation_euler=(t-c.location).to_track_quat("-Z","Y").to_euler(); S.render.filepath=os.path.abspath(f"g/dv{i}.png"); bpy.ops.render.render(write_still=True); I=bpy.data.images.load(S.render.filepath); x=np.empty(620*820*4,"f4"); I.pixels.foreach_get(x); ims.append(x.reshape(820,620,4))
X=np.concatenate(ims,1); I=bpy.data.images.new("o",X.shape[1],820); I.pixels.foreach_set(X.ravel()); I.filepath_raw=os.path.abspath(a[1]); I.file_format="JPEG"; I.save()
