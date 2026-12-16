"""Build and export KAIYO's two-panel steel highway gantry.

Run blender -b --factory-startup --python-exit-code 1 --python tools/build_gantry.py.
Dimensions use the in-game Y-up frame. Sign fronts look down +Z.
"""
import bpy
from math import cos, sin, pi
from mathutils import Vector as V
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.unit_settings.system='METRIC'
mats={}
for name,rgb,metal,emission in [
    ('Panel','5b6878',.46,0), ('Metal','a0a9b7',.68,0),
    ('Dark','262f40',.46,0), ('Light','f2faff',.04,4.1),
    ('Amber','ffa525',.12,.8), ('RoadsignA','0e775b',.08,.18),
    ('RoadsignB','164998',.08,.18)]:
    rgba=tuple((x/255)**2.2 for x in bytes.fromhex(rgb))+(1,)
    mat=bpy.data.materials.new(name)
    mat.diffuse_color=rgba
    mat.use_nodes=True
    shader=mat.node_tree.nodes['Principled BSDF']
    for key,val in [('Base Color',rgba),('Roughness',.37),('Metallic',metal),('Emission Color',rgba),('Emission Strength',emission)]:
        shader.inputs[key].default_value=val
    mats[name]=mat

class Object:
    def __init__(self,name):
        self.name=name
        self.vertices=[]
        self.faces=[]
        self.shading=[]
        self.mats={}
        self.uv={}
    def add(self,verts,faces,mat,smooth=False,uvs=None):
        base=len(self.vertices)
        mi=self.mats.setdefault(mat,len(self.mats))
        self.vertices.extend((x,-z,y) for x,y,z in verts)
        for f in faces:
            self.faces.append(tuple(i+base for i in f))
            self.shading.append((mi,smooth))
        if uvs:
            self.uv.update({base+i:u for i,u in enumerate(uvs)})
    def build(self):
        mesh=bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.vertices,[],self.faces)
        for name in self.mats:
            mesh.materials.append(mats[name])
        for poly,(mi,sm) in zip(mesh.polygons,self.shading):
            poly.material_index=mi
            poly.use_smooth=sm
        if self.uv:
            layer=mesh.uv_layers.new(name='Sign UV')
            for loop in mesh.loops:
                layer.data[loop.index].uv=self.uv.get(loop.vertex_index,(0,0))
        mesh.update()
        obj=bpy.data.objects.new(self.name,mesh)
        scene.collection.objects.link(obj)
        print(self.name,len(mesh.vertices),'vertices',sum(len(f)-2 for f in self.faces),'triangles')

def box(center,size,mat='Panel',rot=0):
    c=V(center); a,b,d=[v/2 for v in size]
    def vertex(x,y,z):
        return c + V((x,cos(rot)*y-sin(rot)*z,sin(rot)*y+cos(rot)*z))
    verts=[vertex(x,y,z) for z in [-d,d] for x,y in [(-a,-b),(a,-b),(a,b),(-a,b)]]
    P.add(verts,[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],mat)

def beam(a,b,r,mat='Metal',n=7,cap=False,top_r=None):
    start=V(a);end=V(b);axis=(end-start).normalized()
    u=axis.cross(V((0,1,0)) if abs(axis.y)<.85 else V((0,0,1))).normalized()
    v=axis.cross(u)
    ring=[u*cos(i*2*pi/n)+v*sin(i*2*pi/n) for i in range(n)]
    verts=[start+r*p for p in ring]+[end+(top_r or r)*p for p in ring]
    P.add(verts,[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)],mat,True)
    if cap:
        P.add(verts,[range(n-1,-1,-1),range(n,2*n)],mat)

P=Object('Expressway truss')
# The plates sit outside the 20.8 m drivable surface.
for s in [-1,1]:
    x=s*10.85
    box((x,.091,0),(.83,.182,.83))
    beam((x,.18,0),(x,.935,0),.371,'Panel',10,True,.31)
    box((x,.958,0),(.496,.073,.496),'Dark')
    beam((x,.989,0),(x,7.93,0),.203,'Metal',14,True,.169)
    for y,r,w,mat in [(1.01,.235,.13,'Panel'),(1.31,.209,.17,'Dark'),(1.52,.21,.24,'Amber'),(1.72,.209,.16,'Dark'),(4.23,.202,.091,'Panel'),(6.01,.187,.10,'Panel'),(7.93,.199,.081,'Metal')]:
        beam((x,y,0),(x,y+w,0),r,mat,12,True)
    for dx in [-.185,.185]:
        for z in [-.184,.184]:
            beam((x+dx,.99,z),(x+dx,1.056,z),.032,'Metal',6,True)
    for y in [6.475,7.56]:
        box((x,y,0),(.45,.363,.996))
        box((x,y,.511),(.364,.282,.03),'Metal')
        for dx in [-.109,.109]:
            for dy in [-.081,.081]:
                beam((x+dx,y+dy,.517),(x+dx,y+dy,.552),.027,'Dark',6,True)
    beam((x,5.23,0),(x-s*1.364,6.475,0),.102,'Panel',8)
    beam((x-s*1.364,6.475,-.387),(x-s*1.364,6.475,.387),.074,'Panel')
    # Waterproof junction box and conduit.
    box((x,3.08,-.228),(.335,.552,.165),'Panel')
    box((x,3.08,-.314),(.255,.481,.019),'Dark')
    beam((x,3.31,-.24),(x,6.405,-.24),.028,'Dark',6)

for z in [-.387,.387]:
    for y in [6.475,7.56]:
        beam((-10.85,y,z),(10.85,y,z),.097,'Panel',9)
    for k in range(18):
        x=(k/18-.5)*21.70
        y0,y1=(6.475,7.56) if k%2==0 else (7.56,6.475)
        beam((x,y0,z),(x+21.70/18,y1,z),.045,'Metal',6)
for k in range(1,18,2):
    x=(k/18-.5)*21.70
    for y in [6.475,7.56]:
        beam((x,y,-.387),(x,y,.387),.048,'Panel',6)
    beam((x,6.475,-.387),(x,7.56,.387),.038,'Panel',6)
    for z in [-.387,.387]:
        beam((x,6.475,z),(x,7.56,z),.034,'Panel',6)

for x in [-3.9,3.9]:
    box((x,7.025,.563),(6.90,2.35,.077),'Panel')
    for y in [5.874,8.176]:
        box((x,y,.614),(6.898,.051,.048),'Metal')
    for off in [-3.426,3.426]:
        box((x+off,7.025,.614),(.052,2.25,.048),'Metal')
    for off in [-2.73,-1.36,0,1.36,2.73]:
        box((x+off,7.025,.498),(.093,2.31,.074),'Metal')
        for y in [6.475,7.56]:
            box((x+off,y,.458),(.174,.233,.133),'Dark')
    for off in [-2.23,0,2.23]:
        xx=x+off
        beam((xx,8.20,.523),(xx,8.42,.76),.029,'Dark')
        beam((xx,8.42,.76),(xx,8.42,1.31),.029,'Dark')
        box((xx,8.39,1.289),(.845,.116,.29),'Dark',.43)
        box((xx,8.329,1.261),(.753,.016,.214),'Light',.43)
        box((xx,8.333,1.422),(.859,.161,.052),'Panel',.43)
P.build()
for x,name in [(-3.9,'RoadsignA'),(3.9,'RoadsignB')]:
    P=Object(name)
    P.add([(x-3.4,5.9,.62),(x+3.4,5.9,.62),(x+3.4,8.15,.62),(x-3.4,8.15,.62)],[(0,1,2,3)],name,uvs=[(0,0),(1,0),(1,1),(0,1)])
    P.build()

(ROOT/'sources').mkdir(exist_ok=True)
(ROOT/'public'/'models').mkdir(parents=True,exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'sources'/'gantry.blend'),compress=True)
bpy.ops.export_scene.gltf(filepath=str(ROOT/'public'/'models'/'gantry.glb'),export_format='GLB',export_animations=False,export_yup=True,export_copyright='NIGHTRUN | Highway gantry')
