"""Make the reusable architecture, signs and street furniture for Nightrun.
Run in Blender 5 in background mode. Dimensions are metres, facade faces -Y in Blender.
"""
import bpy, math, os, bmesh, random
from mathutils import Vector
from math import sin, cos, pi
from pathlib import Path
base=Path(__file__).resolve().parent.parent
bpy.ops.wm.read_factory_settings(use_empty=True)
random.seed(881)
bpy.context.preferences.filepaths.save_version=0

colors={'Wall':0x39547c,'Shop':0x99e2ff,'Rim':0xa3efff,'Dark':0x151c2a,'Panel':0x343c4e,'Cement':0x667ba0,'Metal':0x8591a9,
'Painted':0xf7eee4,'Amber':0xff9338,'Rebar':0xec4120,'Light':0xdbeeff,'Hot':0xff1240,'Green':0x27ffb3,'Foliage':0x26403f,
'Sign':0xff2186,'Bark':0x312931}
colors.update({'ShopHeader':0x899bc4,'Decal':0x587694,'WarmLight':0xfce3cd,'Housing':0x334c66,
               'Lantern':0xdc5d26,'Beacon':0xff0c26,'Timber':0x573423,'Fabric':0x345780,'Powdercoat':0x416387,
               'Lattice':0xde552b,'Plinth':0x737a92,
               'HarborLabel':0x97e7ff,'Cladding':0x546888,'Freight':0xb55a39,
               'ParkingLane':0x142438,'ParkingBoard':0x1b3641,'Hazard':0xf4a125})
mats={}
for n,c in colors.items():
    m=bpy.data.materials.new(n)
    m.diffuse_color=(*[(((c>>i)&255)/255)**2.2 for i in (16,8,0)],1)
    mats[n]=m

class Form:
    def __init__(self,name):
        self.name=name
        self.v=[];self.f=[];self.m=[]
    def add(self,verts,faces,mat):
        a=len(self.v); self.v.extend(verts)
        for j,f in enumerate(faces):
            self.f.append(tuple(a+i for i in f))
            self.m.append(mat if isinstance(mat,str) else mat[j])
    def box(self,mat,x,y,z,w,d,h,angle=0):
        c,s=cos(angle),sin(angle)
        pts=[(x+u*w*c-v*d*s,y+u*w*s+v*d*c,z+t*h) for u,v,t in
             [(-.5,-.5,-.5),(.5,-.5,-.5),(.5,.5,-.5),(-.5,.5,-.5),(-.5,-.5,.5),(.5,-.5,.5),(.5,.5,.5),(-.5,.5,.5)]]
        faces=[(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]
        if self.name=='ShopFrame' and isinstance(mat,str) and y+d*.5>=.04:
            del faces[4]
        self.add(pts,faces,mat)
    def tube(self,mat,p1,p2,r,n=6,r2=None,caps=True):
        a=Vector(p1);b=Vector(p2);v=(b-a).normalized()
        i=v.orthogonal().normalized();j=v.cross(i)
        vs=[p+rad*(i*cos(k*2*pi/n)+j*sin(k*2*pi/n)) for p,rad in ((a,r),(b,r2 if r2 is not None else r)) for k in range(n)]
        fs=[(k,(k+1)%n,(k+1)%n+n,k+n) for k in range(n)]
        if caps: fs.extend([tuple(reversed(range(n))),tuple(range(n,n*2))])
        self.add(vs,fs,mat)
    def make(self):
        mesh=bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.v,[],self.f)
        keys=list(dict.fromkeys(self.m))
        for k in keys: mesh.materials.append(mats[k])
        for face,m in zip(mesh.polygons,self.m): face.material_index=keys.index(m)
        mesh.update()
        ob=bpy.data.objects.new(self.name,mesh)
        bpy.context.collection.objects.link(ob)
        return ob

# Front of every 16 m module is at y=0. The shop stays the same height
# while the upper stories stretch independently in the vertex shader.
def slab(b,x,y,z,w,d,h,mat='Wall'):
    b.box(['Dark','Panel']+[mat]*4,x,y,z+h/2,w,d,h)
for k in range(5):
    b=Form('Block'+str(k))
    b.box(['Dark','Dark','Shop','Shop','Shop','Shop'],0,8.04,2.1,15.96,16,4.2)
    b.box('Panel',0,8,4.28,16.08,16.38,.28)
    b.box('Dark',0,8,4.51,16.02,16.18,.21)
    for x in [-7.88,7.88]: b.box('Cement',x,-.05,2.08,.22,.24,4.16)
    if k==0: # metal fins, inset glazing and illuminated crown
        slab(b,0,8,4.6,15.94,15.96,31.4)
        for x in [-7.85,-4,0,4,7.85]: b.box('Panel',x,-.06,20.3,.18,.26,31.5)
        b.box('Metal',0,8,35.77,16.04,16.12,.12)
        b.box('Rim',0,8,35.95,16.07,16.13,.16)
        b.box('Dark',0,8,36.36,16.03,16.1,.66)
        b.box('Panel',1,8,37.25,8,10,2)
    if k==1: # staggered tenement
        slab(b,0,8,4.6,16,16,23.5)
        slab(b,-1,9.5,28.1,13.5,12.9,7.9)
        for z in [4.9,12.4,20.2,28.1]:
            b.box('Panel',0,8,z,16.12,16.34,.37)
            b.box('Metal',0,8,z+.17,16.15,16.37,.06)
        b.box('Panel',0,6,36.15,5,3,.7)
        b.box('Dark',2,10,36.6,5,3,1.25)
    if k==2: # office tower
        slab(b,0,8,4.6,16,16,31.4)
        for x in [-7.74,7.74]:
            b.box('Panel',x,8,20.32,.35,16.26,31.54)
            b.box('Rim',x,-.145,20.34,.07,.028,31.45)
        b.box('Dark',0,8,36.45,16.07,16.08,.91)
        b.box('Panel',0,8,37.45,10,12,2.14)
        b.tube('Dark',(2,8,38),(2,8,42),.085,4)
        b.box('Beacon',2,8,42,.18,.18,.21)
    if k==3: # concrete core with lit facade
        slab(b,0,8,4.6,15.98,15.98,31.4)
        b.box('Panel',5.7,7.93,20.61,2.8,16.45,32)
        for z in [8.5,12.45,16.4,20.35,24.3,28.25,32.2,36.15]:
            b.box('Cement',-1.85,-.04,z,12.36,.26,.19)
        b.box('Dark',-2,8,36.23,12.04,16.09,.37)
        b.box('Rim',6.7,-.31,20.5,.15,.012,31.3)
    if k==4: # dark commercial podium, shop canopy
        slab(b,0,8,4.6,16,16,31.35)
        b.box('Panel',0,8,36,16.06,16.06,.54)
        b.box('Panel',0,6,37,7,9,2.3)
        b.box('Metal',0,-.46,4.215,15.98,1.45,.154)
        b.box('Light',0,-1.2,4.177,15.92,.03,.054)
        b.box('Dark',-6.9,-.035,20.5,1.25,.44,31.65)
    b.make()
# Low-cost, distant skyscraper
for k in range(3):
    b=Form('Skyline'+str(k))
    slab(b,0,0,0,24,24,64)
    if k==0:
        b.box('Rim',0,0,64,24.2,24.2,.5)
        b.box('Dark',0,0,65,24.1,24.1,1.6)
    elif k==1:
        slab(b,1,-1,64,18,18,8)
        b.box('Panel',0,0,73,12,12,2)
        b.tube('Metal',(1,1,73),(1,1,77),.11,4)
        b.box('Beacon',1,1,77,.41,.41,.3)
    else:
        for x in [-11.7,11.7]:
            b.box('Panel',x,0,32.68,.7,24.45,65.4)
            b.box('Rim',x,-12.24,32.67,.16,.03,65)
        b.box('Panel',0,0,65,16,14,2.8)
    b.make()
# Rounded corner tower and chamfered skyscraper. Keep the same world-space
# envelope as the rectangular skyline so neither can encroach on the circuit.
def tower_ring(b,points,z0,z1,r0,r1,mat,lean=0,lid=False):
    n=len(points)
    verts=[(x*r,y*r,z+lean*x) for z,r in [(z0,r0),(z1,r1)] for (x,y) in points]
    faces=[(i,(i+1)%n,n+(i+1)%n,n+i) for i in range(n)]
    if lid: faces.append(tuple(range(n,n*2)))
    b.add(verts,faces,[mat]*n+['Panel'])

ellipse=[(11.97*cos(i*pi/6),11.85*sin(i*pi/6)) for i in range(12)]
b=Form('Skyline3')
tower_ring(b,ellipse,0,54,1,.94,'Wall')
tower_ring(b,ellipse,54,54.37,.957,.957,'Rim')
tower_ring(b,ellipse,54.37,56,.959,.957,'Metal')
tower_ring(b,ellipse,56,64,.88,.88,'Wall')
tower_ring(b,ellipse,64,64.6,.91,.91,'Rim')
tower_ring(b,ellipse,64.6,66.2,.89,.89,'Panel',lid=True)
b.box('Panel',-.9,0,66.73,12,8,1.77)
b.tube('Metal',(-2,0,67),(-2,0,76),.173,5,.083)
b.box('Beacon',-2,0,76,.441,.441,.39)
b.make()

corners=[(-12,-8.8),(-9.1,-12),(9.1,-12),(12,-8.8),(12,8.8),(9.1,12),(-9.1,12),(-12,8.8)]
b=Form('Skyline4')
tower_ring(b,corners,-7,62,1,.8,'Wall',.51)
tower_ring(b,corners,62,64,.822,.827,'Panel',.51)
tower_ring(b,corners,63.81,64.31,.836,.84,'Rim',.51)
tower_ring(b,corners,64.31,66,.824,.817,'Panel',.51,lid=True)
for x in [-7.2,7.2]:
    top=66+.51*x
    b.tube('Metal',(x,-5,top-1),(x,-5,top+3.5),.101,4,.063)
    b.box('Beacon',x,-5,top+3.54,.342,.342,.28)
b.make()

# The quay modules face the coast road. At normal driving distances each
# complete composition is one instanced draw, including exposed trusswork.
def harbor_letters(b,y,z):
    b.box('Dark',0,y+.09,z+1,16.36,.32,2.23)
    b.add([(-8,y-.076,z),(8,y-.076,z),(8,y-.076,z+2),(-8,y-.076,z+2)],
          [(0,1,2,3)],'HarborLabel')
def lobby(b,y):
    b.box(['Panel','Dark','Shop','Cladding','Cladding','Cladding'],0,y+3,2.1,16,6,4.2)
    for x in (-7.94,-1.48,1.48,7.94): b.box('Metal',x,y-.096,2.12,.163,.22,4.25)
    b.box('WarmLight',0,y-.132,3.098,15.9,.13,.086)

# Terraced hotel and ferry ticket hall. A ballroom bridges an open portico;
# stainless steel fins carry the soffit over a recessed glass lobby.
b=Form('BlockPier')
b.box('Plinth',0,9,.188,36,23,.376)
b.box('Metal',0,-2.58,.109,17,.47,.218)
b.box('WarmLight',0,-2.798,.113,16.46,.06,.066)
lobby(b,0)
slab(b,0,13.1,0,34,14,4.22)
for side in (-1,1):
    slab(b,side*12.28,4.57,.32,8.55,8.46,3.99)
    for x in (8.74,14.96):
        b.tube('Metal',(side*(x-.38),-1.44,.345),(side*x,-3.08,4.239),.177,7,.291)
        b.tube('Metal',(side*(x-.38),-1.44,.345),(side*(x+.16),-.09,4.239),.125,6)
    b.box('WarmLight',side*12.45,-2.846,4.074,8.67,.08,.063)
b.box('Cement',0,7.96,4.328,36.85,23.28,.483)
b.box('Dark',0,-3.726,4.316,36.8,.163,.286)
b.box('Rim',0,-3.817,4.39,36.7,.07,.078)
slab(b,0,9.81,4.57,35.36,20.41,10.64)
# Wraparound balconies and return rails above the footpath.
for h in (4.61,8.09,11.63,15.18):
    b.box('Panel',0,8.94,h,36.62,22.82,.257)
    b.box('Metal',0,-2.524,h+.028,36.73,.18,.118)
    b.box('Metal',0,-2.292,h+.946,36.45,.059,.064)
    if h>5:
        # Warm recessed stair and balcony lighting beneath the overhang.
        for x in (-14.65,-7.33,0,7.33,14.65):
            b.box('WarmLight',x,-1.963,h-.173,3.12,.283,.087)
    for x in range(-18,19,4):
        b.box('Metal',x,-2.284,h+.506,.075,.08,.88)
for x in (-17.62,-10.79,11.82,17.62):
    b.box('Cement',x,-1.45,9.945,.24,2.28,10.87)
    b.box('Rim',x,-2.645,9.97,.104,.115,10.74)
slab(b,-4.92,11.92,15.29,24.11,15.7,7.59)
b.box('Cement',-4.92,11.84,23.01,24.75,16.2,.281)
b.box('WarmLight',-4.92,3.704,22.759,24.62,.112,.109)
b.box('Panel',-8.72,14.15,23.999,9.6,8.73,1.97)
# A narrow service core and covered roof terrace break the roofline.
b.box('Cladding',11.27,14.31,11.25,5.74,12.53,22.51)
b.box('Rim',11.27,7.99,19.15,5.77,.102,.091)
for x in (8.98,13.51):
    b.tube('Metal',(x,9,22.51),(x,9,25.66),.062,5)
    b.box('Beacon',x,9,25.69,.198,.194,.153)
for x in (8.1,16.41):
    for y in (1.25,6.21): b.box('Metal',x,y,17.124,.123,.134,3.798)
b.box('Panel',12.21,3.77,19.061,9.98,6.36,.206)
b.box('WarmLight',12.21,.553,18.94,9.74,.106,.097)
# Balcony end screens and a pair of sculpted entrance lanterns.
for side in (-1,1):
    for dy in (.2,6.97,13.74):
        b.box('Panel',side*17.93,dy,9.864,.169,.38,10.69)
    for x in (8.25,15.42):
        b.box('Panel',side*x,-1.859,1.199,.446,.524,1.726)
        b.box('WarmLight',side*x,-1.859,2.493,.397,.424,.87)
        b.box('Metal',side*x,-1.859,2.99,.534,.577,.124)
    b.box('WarmLight',side*12.568,-2.521,.306,9.146,.094,.074)
    # A long stone seat and a pair of luminous lantern posts mark the
    # entrance forecourt. They stay under the existing building envelope.
    b.box('Plinth',side*12.791,-3.492,.236,7.616,.828,.472)
    b.box('Timber',side*12.791,-3.492,.535,7.748,.91,.128)
    b.box('WarmLight',side*12.791,-3.921,.372,7.273,.059,.074)
    for x in (9.27,16.29):
        b.box('Panel',side*x,-3.51,1.316,.397,.472,1.455)
        b.box('Metal',side*x,-3.51,2.131,.524,.571,.172)
        b.box('WarmLight',side*x,-3.51,2.996,.326,.326,1.633)
        b.box('Timber',side*x,-3.51,3.878,.512,.54,.179)
harbor_letters(b,-2.74,15.41)
b.make()

# Freight transfer shed. The open apron reveals containers, partly lit
# loading bays and the underside of three sawtooth clerestory roofs.
b=Form('BlockDepot')
b.box('Plinth',0,10.07,.295,40.21,23.8,.59)
b.box('Dark',0,-1.873,.484,40.26,.116,.24)
b.box('Cladding',0,17.2,4.23,39.66,11.26,8.05)
lobby(b,10.03)
slab(b,0,11.68,4.36,39.5,1.82,3.76)
for side in (-1,1):
    b.box('Cladding',side*19.68,8.72,4.21,.293,10.77,7.52)
    # Continuous clerestory, service door, rain leaders and pier lights
    # keep the angled approach as readable as the front of the shed.
    b.box('Wall',side*19.887,13.25,5.647,.167,18.94,2.385)
    b.box('Panel',side*19.903,13.25,1.723,.176,18.93,.211)
    b.box('Panel',side*19.929,9.47,1.98,.194,2.641,3.197)
    b.box('Metal',side*20.077,9.47,3.744,.694,3.524,.159)
    b.box('Light',side*20.319,9.47,3.58,.209,1.672,.131)
    for y in (3.62,8.02,13.16,18.4,22.68):
        b.box('Metal',side*19.995,y,4.014,.28,.239,7.82)
    b.box('Panel',side*12.52,11.235,2.62,7.94,.314,4.02)
    b.box('Light',side*12.52,11.03,4.31,6.1,.129,.149)
    for z in (1.08,1.81,2.54,3.27,4):
        b.box('Metal',side*12.52,11.042,z,7.86,.1,.053)
    for x in (9.03,17.74):
        b.box('Amber',side*x,-1.25,1.1,.161,.171,1.14)
        b.box('Dark',side*x,-1.25,1.106,.168,.182,.264)
# Distinct pitched canopy units, load-bearing uprights and paired braces.
for x in (-19.57,-6.53,6.53,19.57):
    b.box('Metal',x,-.54,4.13,.279,.338,7.24)
    b.box('Panel',x,-.54,1.061,.571,.68,.963)
    b.box('Rebar',x,-.54,1.65,.406,.51,.217)
    for sign in (-1,1):
        if abs(x+sign*3.3)<19.7:
            b.tube('Metal',(x,-.54,5.019),(x+sign*3.24,-.54,7.445),.097,5)
    b.tube('Panel',(x,-.54,5.467),(x,-3.05,7.502),.097,5)
for j in (-1,0,1):
    x=13.064*j
    # High-side glazing on the right, ribbed roof falling to the left.
    profile=[(x-6.53,7.82),(x+6.53,7.82),(x+6.53,10.916)]
    b.add([(xx,y,z) for y in (-3.21,22.87) for xx,z in profile],
          [(0,1,2),(3,5,4),(0,3,4,1),(1,4,5,2),(2,5,3,0)],
          ['Cladding','Cladding','Panel','Wall','Metal'])
    b.tube('Metal',(x-6.53,-3.249,7.84),(x+6.53,-3.249,10.92),.141,5)
    b.box('Metal',x+6.49,-3.26,9.413,.179,.171,3.144)
    b.box('Rebar',x+6.49,-3.26,11.18,.214,.206,.42)
    b.box('Metal',x,-3.257,7.805,13.14,.252,.426)
    b.box('Light',x,-2.83,7.513,6.66,.18,.182)
    b.box('WarmLight',x,-3.398,7.761,11.78,.069,.096)
    for y in (1.78,6.949):
        b.box('Panel',x,y,7.65,13.08,.38,.47)
        b.box('WarmLight',x,y,7.37,8.03,.269,.141)
    for k in range(3):
        height=3.07*(k+1)*.25
        b.box('Metal',x-6.535+(k+1)*3.264,-3.271,7.83+height*.5,.102,.115,height)
for x,y,stack in ((-13.43,4.18,2),(14.26,6.817,1),(13.85,2.25,1)):
    for j in range(stack):
        z=1.831+j*2.51
        b.box('Freight',x,y,z,8.053,2.512,2.434)
        for dx in (-3.939,3.939): b.box('Metal',x+dx,y-1.31,z,.129,.11,2.45)
        for dz in (-1.151,1.151): b.box('Panel',x,y-1.299,z+dz,8.057,.125,.161)
        b.box('Painted',x+2.558,y-1.283,z+.718,1.734,.081,.329)
        b.box('Panel',x+2.558,y-1.335,z+.716,1.413,.039,.09)
harbor_letters(b,-3.575,5.563)
b.make()

# Higher street-level detail is a separate batch, culled before the single
# background storefront. A narrow projecting fascia catches the sky, while
# dark mullions cast their own silhouettes in front of the shop windows.
b=Form('ShopFrame')
b.box(['Dark','Metal','ShopHeader','Panel','Panel','Panel'],0,-.166,3.604,15.74,.528,.984)
b.box('Dark',0,-.258,3.055,15.6,.59,.075)
b.box('Metal',0,-.375,3.013,15.64,.179,.046)
for x in (-6.67,-4.81,-2.9,-.82,.82,2.9,4.81,6.67):
    b.box('WarmLight',x,-.412,2.997,.46,.116,.035)
for x in (-6.17,-4.59,-3.01,3.01,4.59,6.17):
    b.box('Panel',x,-.018,1.58,.08,.176,2.97)
    b.box('Metal',x-.019,-.114,1.58,.015,.031,2.97)
for x in (-4.63,4.63):
    b.box('Panel',x,-.062,2.394,6.28,.147,.057)
    b.box('Dark',x,-.071,.17,6.29,.221,.34)
    b.box('Metal',x,-.13,.331,6.29,.144,.04)
for x in (-1.49,1.49):
    b.box('Panel',x,-.024,1.54,.155,.224,3.08)
    b.box('Metal',x,-.144,1.54,.089,.035,3.08)
for x in (-.188,.188):
    b.box('Metal',x,-.121,1.5,.034,.041,.729)
    for h in (1.17,1.817): b.box('Metal',x,-.056,h,.031,.154,.044)
b.box('Panel',0,-.028,2.717,2.92,.218,.105)
b.box('Metal',0,-.281,.032,3.02,.64,.064)
b.box('Dark',0,-.325,.073,2.67,.42,.023)
b.make()

# Twin underground portals. Only the fascia and lane signs use the original
# printed art. The concrete reveal, ticket booths and arms cast real silhouettes.
b=Form('GarageEntry')
b.box('Dark',0,2.27,3.59,15.94,5.68,1.17)
b.box('Panel',0,-.35,3.557,15.88,.57,1.06)
b.box(['Dark','Metal','ShopHeader','Panel','Panel','Panel'],0,-.575,3.648,15.69,.18,.938)
b.box('Metal',0,-.678,3.103,15.83,.118,.076)
b.box('Dark',0,4.957,1.56,15.9,.12,3.13)
b.box('ParkingLane',0,1.986,.008,15.77,5.91,.077)
for x in (-7.11,0,7.11):
    w=1.68 if x else 1.45
    b.box('Cement',x,2.32,1.516,w,5.45,3.04)
    b.box('Panel',x,-.423,1.518,w-.032,.125,2.968)
    for side in (-1,1):
        b.box('Hazard',x+side*(w*.5-.178),-.513,.796,.257,.092,1.514)
        b.box('Metal',x+side*(w*.5-.178),-.513,2.18,.251,.084,1.214)
        b.box('Light',x+side*(w*.5-.178),-.564,2.294,.078,.033,.622)
    b.box('Dark',x,-.48,.13,w+.044,.35,.247)
for side in (-1,1):
    c=3.491*side
    # Entrance and exit signs hang below the lintel.
    b.box(['Dark','Panel','ParkingBoard','Panel','Panel','Panel'],c,-.233,2.71,2.37,.182,.409)
    for k in (-.78,.78): b.box('Metal',c+k,-.228,2.963,.047,.04,.156)
    for y in (.26,1.91,3.56):
        b.box('Panel',c,y,2.948,5.66,.195,.197)
        for k in (-1,1):
            b.box('Light',c+k*1.52,y,2.83,1.57,.115,.049)
            b.box('Cement',c+k*2.68,y,1.496,.208,.234,2.78)
            b.box('Amber',c+k*2.56,y,.68,.073,.226,.086)
    for k in (-1,1):
        x=c+k*2.52
        b.box('Panel',x,2.13,.146,.411,5.44,.207)
        b.box('Painted',x-k*.24,2.07,.055,.063,5.39,.013)
    # Traffic islands, touch reader, card slot, signal head and striped gate.
    x=c+side*2.055
    b.box('Cement',x,1.646,.161,.931,3.24,.242)
    b.box('Dark',x,.534,.35,.702,.79,.181)
    b.box('Powdercoat',x,.534,.872,.64,.726,1.079)
    b.box('Dark',x,.16,1.135,.495,.046,.319)
    b.box('Green' if side<0 else 'Hot',x,.13,1.167,.366,.025,.09)
    b.box('Dark',x,.154,.812,.326,.045,.07)
    b.box('Metal',x,.534,1.447,.692,.796,.089)
    b.tube('Metal',(x,.55,1.47),(x,.55,2.203),.054)
    b.box('Dark',x,.551,2.078,.27,.214,.491)
    b.tube('Hot',(x,.451,2.168),(x,.402,2.168),.087,10)
    b.tube('Panel',(x,.451,1.991),(x,.402,1.991),.087,10)
    for j in range(13):
        b.box('Painted' if j%2==0 else 'Rebar',x-side*(j+.5)*.324,.027,.981,.326,.092,.116)
    b.box('Metal',x,.149,.981,.237,.26,.268)
    # Inner light trough and damp floor markings recede in perspective.
    for j in range(4):
        b.box('Painted',c,.521+j*1.2,.052,.13,.546,.012)
    b.box('Metal',c,-.721,.055,5.27,.198,.02)
    for k in range(3): b.box('Dark',c,-.664-.057*k,.074,5.24,.032,.023)
b.make()

# Timber canopy, four turned paper lanterns and split battens outside restaurants.
b=Form('LanternShop')
b.box('Timber',0,-.53,2.965,15.78,1.19,.163)
b.box('Panel',0,-.64,3.064,15.92,1.38,.107)
b.box('Timber',0,-1.197,2.979,15.92,.074,.108)
for x in (-7.73,-1.69,1.69,7.73):
    b.box('Timber',x,-.269,1.453,.174,.201,2.91)
    b.box('Metal',x,-.269,.134,.212,.226,.268)
    b.box('Timber',x,-.684,2.805,.12,1.13,.142)
    b.tube('Timber',(x,-.279,2.29),(x,-.958,2.794),.059,4)
for x in (-6.75,-2.25,2.25,6.75):
    b.tube('Dark',(x,-.931,2.526),(x,-.931,2.9),.018,5)
    b.tube('Dark',(x,-.931,1.742),(x,-.931,2.544),.129,9)
    spans=[(1.78,.136),(1.86,.22),(1.982,.241),(2.353,.237),(2.437,.201),(2.51,.128)]
    for (z,r),(z1,r1) in zip(spans,spans[1:]):
        b.tube('Lantern',(x,-.931,z),(x,-.931,z1),r,10,r1,False)
for s in (-1,1):
    for j in range(9):
        b.box('Timber',s*(7.38-.119*j),-.342,1.425,.058,.075,2.821)
b.make()

def printed_front(b,x,y,z,width,height):
    l=x-width/2;r=x+width/2
    b.add([(l,y,z),(r,y,z),(r,y,z+height),(l,y,z+height)],[(0,1,2,3)],'Decal')

# Tensioned canvas on a galvanized folding frame. The valance has a
# narrow weighted hem, and projects below the fascia rather than over its type.
b=Form('Canopy')
for x in (-5.95,-2.13,2.13,5.95):
    b.box('Panel',x,-.26,2.68,.09,.24,.59)
    b.tube('Metal',(x,-.31,2.44),(x,-1.43,2.585),.031,5)
    b.tube('Metal',(x,-.26,2.963),(x,-1.43,2.585),.029,5)
for y,z in ((-.28,2.986),(-1.443,2.585)):
    b.tube('Metal',(-6.27,y,z),(6.27,y,z),.047,6)
profile=[(-.25,3.018),(-1.413,2.64),(-1.49,2.588),(-1.49,2.365)]
for (y,z),(yy,zz) in zip(profile,profile[1:]):
    b.add([(-6.21,y,z),(-6.21,yy,zz),(6.21,yy,zz),(6.21,y,z)],
          [(0,1,2,3),(0,3,2,1)],'Fabric')
b.box('Timber',0,-1.493,2.359,12.45,.041,.035)
b.make()

# Station furniture. The wood and powder-coated aluminium can take on the
# local street lighting while the low strip under the seat stays warm.
b=Form('Bench')
for x in (-.88,.88):
    b.box('Panel',x,0,.036,.177,.597,.073)
    b.box('Metal',x,0,.206,.106,.44,.373)
    b.box('Dark',x,0,.371,.128,.591,.083)
    b.tube('Metal',(x,.177,.241),(x,.351,.846),.035,5)
    b.tube('Metal',(x,-.192,.405),(x,-.192,.63),.026,5)
    b.tube('Metal',(x,-.216,.63),(x,.273,.63),.026,5)
for y in (-.248,-.128,-.008,.112,.232): b.box('Timber',0,y,.433,2.341,.105,.059)
for j in range(3): b.box('Timber',0,.247+.037*j,.569+.115*j,2.342,.07,.098)
b.box('Panel',0,.004,.321,1.816,.259,.132)
b.box('WarmLight',0,-.129,.28,1.76,.017,.021)
b.make()

# Curb-side distribution cabinet on a raised precast base, with two locks,
# cooling louvres, conduit and a small enamel safety label.
b=Form('Cabinet')
b.box('Cement',0,0,.085,1.48,.764,.17)
b.box('Dark',0,0,.224,1.3,.64,.144)
b.box('Powdercoat',0,0,.869,1.38,.657,1.178)
b.box('Metal',0,0,1.484,1.424,.723,.076)
for x in (-.339,.339):
    b.box('Panel',x,-.336,.876,.648,.031,1.095)
    b.box('Powdercoat',x,-.36,.878,.62,.046,1.074)
    for j in range(6):
        b.box('Panel',x,-.392,.435+j*.041,.494,.032,.021)
    b.box('Panel',x*.301,-.389,.977,.049,.047,.151)
    b.box('Metal',x*.301,-.416,.987,.036,.031,.105)
b.box('Painted',.407,-.389,1.203,.325,.009,.132)
b.box('Rebar',.407,-.396,1.232,.307,.007,.034)
b.box('Dark',.423,-.396,1.174,.214,.008,.019)
for x in (-.716,.716):
    b.tube('Metal',(x,.188,.142),(x,.188,1.017),.044,6)
    b.box('Panel',x,.003,1.07,.086,.453,.176)
b.make()

# Inverted-U parking hoops and a step-through commuter bike. The bicycle
# wheels are narrow polygon strips with a separate steel rim, not solid disks.
b=Form('CycleStand')
for x in (-1.05,-.35,.35,1.05):
    for sign in (-1,1):
        y=.37*sign
        b.box('Panel',x,y,.022,.161,.181,.044)
        b.tube('Metal',(x,y,.025),(x,y,.64),.029,5,caps=False)
        b.tube('Metal',(x,y,.64),(x,.255*sign,.76),.029,5,caps=False)
    b.tube('Metal',(x,-.255,.76),(x,.255,.76),.029,5,caps=False)
    b.box('Powdercoat',x,.019,.564,.048,.543,.166)
    b.box('Painted',x,-.359,.47,.074,.062,.054)
def bike(y,h): return (.003+y*.178,y,h)
for y in (-.535,.535):
    hub=bike(y,.319)
    rings=[bike(y+radius*cos(k*pi/8),.319+radius*sin(k*pi/8))
           for radius in (.322,.293,.282) for k in range(16)]
    for j in (0,16):
        faces=[]
        for k in range(16):
            p=j+k;q=j+(k+1)%16
            faces.extend([(p,q,q+16,p+16),(p,p+16,q+16,q)])
        b.add(rings,faces,'Dark' if j==0 else 'Metal')
    for k in range(4): b.tube('Panel',rings[32+k*2],rings[40+k*2],.006,3,caps=False)
    if y<0: b.tube('Metal',hub,bike(-.386,.86),.018,5)
for a,z,c,h in ((-.535,.319,-.386,.86),(-.39,.783,.124,.35),
                (-.397,.712,.126,.687),(.128,.345,.128,.835),
                (.128,.346,.535,.319),(.535,.319,.128,.71)):
    b.tube('Powdercoat',bike(a,z),bike(c,h),.024,5,caps=False)
b.tube('Metal',bike(-.386,.86),bike(-.392,1.02),.017,5)
b.box('Metal',-.067,-.392,1.02,.552,.041,.042)
for x in (-.316,.178): b.box('Dark',x,-.322,1.02,.048,.172,.051)
b.box('Dark',.022,.131,.862,.168,.248,.066)
b.box('Dark',.1,.536,.696,.17,.362,.052)
b.box('Rebar',.101,.705,.694,.119,.027,.059)
b.box('Panel',-.094,-.615,.858,.341,.287,.178)
b.box('Metal',-.094,-.615,.948,.359,.311,.028)
b.box('Painted',-.094,-.778,.858,.054,.023,.045)
b.make()

b=Form('Vending')
b.box('Housing',0,.008,1.01,1.216,.749,1.85)
b.box('Panel',0,.008,.087,1.19,.68,.132)
for x in (-.49,.49):
    b.box('Metal',x,.008,.024,.109,.72,.059)
    b.box('Metal',x,.412,1.03,.096,.041,1.73)
b.box('Metal',0,-.373,1.916,1.204,.082,.054)
b.box('Dark',0,-.383,1.03,1.182,.053,1.786)
printed_front(b,0,-.412,.136,1.153,1.766)
b.box('Metal',0,-.439,.881,1.161,.066,.047)
b.box('Dark',0,-.427,.386,1.064,.045,.035)
b.box('WarmLight',0,-.451,1.876,1.109,.088,.017)
b.box('Panel',.325,-.431,.675,.141,.063,.044)
b.box('Dark',.425,-.424,.57,.133,.049,.155)
b.box('Green',.425,-.453,.627,.112,.018,.011)
for i in range(7): b.box('Panel',.61,.103,.361+i*.047,.017,.382,.021)
# Machines in the promenade are also seen from behind. A framed drinks
# advertisement, service label and compressor vents face the public square.
b.box('Panel',0,.396,1.249,.922,.027,1.092)
b.add([(-.436,.412,.741),(.436,.412,.741),(.436,.412,1.755),(-.436,.412,1.755)],
      [(0,3,2,1)],'Decal')
b.box('Metal',0,.418,1.807,.956,.054,.058)
b.box('Panel',-.181,.392,.412,.543,.026,.319)
for j in range(5): b.box('Metal',-.181,.412,.304+j*.054,.485,.029,.015)
b.box('Painted',.238,.388,.544,.221,.018,.116)
b.box('Rebar',.238,.399,.569,.201,.01,.02)
b.make()

b=Form('Menu')
for x in (-.326,.326):
    b.box('Metal',x,-.05,.612,.037,.049,1.218)
    b.tube('Panel',(x,-.05,1.20),(x,.484,.024),.031,4)
    b.box('Metal',x,.19,.361,.039,.399,.041)
b.box('Timber',0,-.051,.706,.643,.035,1.018)
printed_front(b,0,-.074,.238,.582,.948)
b.box('Panel',0,-.112,1.22,.69,.181,.053)
b.box('WarmLight',0,-.18,1.19,.593,.026,.019)
b.make()

b=Form('Kiosk')
b.box('Panel',0,.03,1.18,1.07,.347,2.35)
b.box('Metal',0,0,.17,1.134,.414,.34)
b.box('Dark',0,0,.364,1.096,.4,.093)
for x in (-.51,.51):
    b.box('Metal',x,-.148,1.389,.066,.129,1.953)
    b.box('Rim',x,-.218,1.39,.015,.014,1.872)
b.box('Metal',0,-.017,2.36,1.201,.511,.098)
b.box('Light',0,-.211,2.302,.984,.088,.041)
printed_front(b,0,-.154,.444,.926,1.811)
b.make()

b=Form('StreetPost')
b.tube('Metal',(0,0,0),(0,0,3.39),.043,7)
b.tube('Cement',(0,0,0),(0,0,.138),.108,7)
b.tube('Painted',(0,0,.49),(0,0,.87),.047,7)
for z in (.47,.79): b.tube('Amber',(0,0,z),(0,0,z+.07),.049,7)
b.tube('Metal',(0,-.035,3.147),(0,-.149,3.147),.394,20)
# Sign inlay follows the circular silhouette. No masked quad overdraw.
b.add([(.383*sin(i*pi/11),-.154,3.147+.383*cos(i*pi/11)) for i in range(22)],
      [tuple(reversed(range(22)))],'Decal')
b.box('Painted',0,-.09,2.523,.692,.112,.302)
b.box('Panel',-.193,-.153,2.515,.233,.024,.034)
b.box('Panel',.154,-.153,2.515,.261,.024,.034)
b.make()

# The printed faces attach to continuous sheet-metal boxes. Edge rails remain
# silhouette detail, while small seams and panel fasteners come from the shader.
b=Form('Lightbox')
b.box(['Metal','Panel','Sign','Housing','Dark','Housing'],0,.5,.5,1,1,1)
b.make()

b=Form('Solid');b.box('Metal',0,0,0,1,1,1);b.make()
b=Form('Lamp')
b.tube('Metal',(0,0,.05),(0,0,8.2),.098,7,.064,False)
b.tube('Panel',(0,0,0),(0,0,.83),.147,8,.126,False)
b.tube('Metal',(0,0,.006),(0,0,.184),.192,7,.162)
b.tube('Metal',(0,0,.811),(0,0,.875),.138,8,.129)
b.tube('Painted',(0,0,1.05),(0,0,1.26),.101,7,caps=False)
b.tube('Metal',(0,0,8.12),(0,-.44,8.74),.07)
b.tube('Metal',(0,-.44,8.74),(0,-2.26,8.92),.07,caps=False)
b.box('Metal',0,-2.48,8.9,.42,1.22,.17)
b.box('Panel',0,-2.51,9.011,.317,.896,.077)
b.box('Light',0,-2.52,8.8,.35,1.07,.06)
b.box('Metal',0,.075,1.43,.24,.24,.62)
b.make()
b=Form('Crosslight')
b.tube('Panel',(0,0,0),(0,0,6.87),.112,8,.077)
b.tube('Metal',(-.15,0,6.23),(6.07,0,6.23),.068,6)
b.tube('Metal',(0,0,6.8),(4.54,0,6.23),.036,4)
b.box('Dark',5.15,-.026,6.1,1.48,.43,.6)
b.box('Panel',5.15,-.043,6.03,1.56,.27,.73)
for i,x in enumerate((4.67,5.15,5.63)):
    b.tube('Dark',(x,-.14,6.07),(x,-.287,6.07),.215,10,caps=False)
    b.tube(['Green','Panel','Panel'][i],(x,-.281,6.07),(x,-.298,6.07),.16,10)
    b.box('Dark',x,-.33,6.27,.42,.35,.065)
b.box('Panel',0,-.14,3,.41,.31,.76)
b.box('Hot',0,-.3,3.15,.24,.01,.2)
b.make()
b=Form('Guard')
for x in [-1.91,1.91]:
    b.box('Metal',x,0,.49,.068,.077,.98)
    b.box('Painted',x,0,.95,.071,.088,.09)
    b.box('Panel',x,0,.061,.108,.121,.122)
for z in [.31,.9]: b.tube('Metal',(-1.92,0,z),(1.92,0,z),.042,6,caps=False)
b.make()
b=Form('Bollard')
b.tube('Dark',(0,0,0),(0,0,.78),.103,8,.079)
b.tube('Metal',(0,0,.65),(0,0,.76),.086,8)
b.tube('Amber',(0,0,.56),(0,0,.61),.091,8,caps=False)
b.make()
# Roadside trees. Deliberately asymmetrical crowns with overlapping rough leaves.
b=Form('Tree')
b.tube('Bark',(0,0,0),(.08,0,3.7),.126,6,.064)
for i in range(10):
    a=i*2.4; x=cos(a)*random.uniform(.35,1.25); y=sin(a)*random.uniform(.45,1.34); z=3.4+i*.225
    if i%3==0: b.tube('Bark',(0,0,1.95+i*.12),(x,y,z),.071,4,.034)
    bm=bmesh.new(); bmesh.ops.create_icosphere(bm,subdivisions=1,radius=1)
    bm.verts.ensure_lookup_table();bm.verts.index_update()
    v=[(x+t.co.x*random.uniform(.78,1.54),y+t.co.y*random.uniform(.82,1.4),z+t.co.z*random.uniform(.64,1.36)) for t in bm.verts]
    b.add(v,[tuple(j.index for j in f.verts) for f in bm.faces],'Foliage');bm.free()
b.make()
# The illuminated steel lattice of the radio tower, with two observation floors.
b=Form('Spire')
def leg(n,z,r):
    return (((-1,1,1,-1)[n%4])*r,((-1,-1,1,1)[n%4])*r,z)
levels=[(0,9.6),(5,7.3),(10,5.2),(15,3.9),(20,3.06),(24,2.64),(28,2.12),(32,1.86),(36,1.58),(40,1.36),(44,1.17),(48,.99),(52,.87),(56,.72),(60,.63)]
for idx,((z,r),(h,s)) in enumerate(zip(levels,levels[1:])):
    m='Lattice'
    for i in range(4):
        p=leg(i,z,r);q=leg(i,h,s);u=leg(i+1,z,r);v=leg(i+1,h,s)
        if idx==0:
            # The perimeter beams terminate on clamped base plates.
            x,y,_=p
            # Stepped concrete footing, inset drainage course, and corner
            # haunches below the plate, visible from the adjacent avenue.
            cx,cy=x*.968,y*.968
            b.box('Plinth',cx,cy,.198,2.015,2.015,.396)
            b.box('Panel',cx,cy,.423,1.841,1.841,.066)
            b.box('Plinth',cx,cy,.821,1.88,1.88,.749)
            b.box('Panel',x*.968,y*.968,1.242,1.826,1.826,.104)
            b.box('Metal',x*.968,y*.968,1.325,1.55,1.55,.091)
            for a in (-.635,.635):
                for d in (-.635,.635):
                    b.box('Metal',x*.968+a,y*.968+d,1.414,.112,.112,.097)
            b.box('Powdercoat',cx,cy,.949,1.915,1.915,.12)
            b.box('WarmLight',cx,cy,.949,1.922,1.922,.048)
            for sx in (-1,1):
                for sy in (-1,1):
                    b.box('Metal',cx+.912*sx,cy+.912*sy,.821,.113,.113,.774)
                    b.box('Dark',cx+.912*sx,cy+.912*sy,.519,.129,.129,.052)
            # Bolted compression collar around the base of the steel leg.
            start=Vector(p)
            axis=Vector(q)-start
            for seat,t,rad,finish in [(1.16,.58,.608,'Panel'),(1.42,.113,.653,'Metal'),
                                      (1.71,.083,.616,'Metal'),(3.78,.071,.577,'Metal')]:
                b.tube(finish,start+axis*(seat/5),start+axis*((seat+t)/5),rad,10,caps=False)
            for sx in (-1,1):
                for sy in (-1,1):
                    b.tube('Metal',(cx+.61*sx,cy+.61*sy,1.36),
                           (cx+.61*sx,cy+.61*sy,1.55),.065,6)
            # Curved haunches leave the public footpath under the tower open.
            for corner in (i-1,i+1):
                neighbor=Vector(leg(corner,5,7.3))
                origin=Vector(q)
                previous=Vector(p).lerp(origin,.39)
                for f in (.19,.42,.69,1):
                    arc=origin.lerp(neighbor,.5*f)
                    arc.z=1.95+3.05*(1-(1-f)**2.35)
                    b.tube('Lattice',previous,arc,.211,5,caps=False)
                    if f<.6: b.tube('Lattice',arc,origin.lerp(neighbor,.5*f),.043,4,caps=False)
                    previous=arc
        b.tube(m,p,q,r*.05+.071,10 if idx<2 else 5)
        if idx: b.tube(m,p,u,r*.023+.038,4)
        if idx: b.tube(m,p,v,r*.012+.036,4)
        if idx: b.tube(m,q,u,r*.012+.036,4)
        if 0<idx<7:
            middle=lambda a,b: (Vector(a)+Vector(b))*.5
            b.tube('Rebar',middle(p,u),middle(p,v),.072,4)
            b.tube('Rebar',middle(p,v),middle(q,v),.072,4)
        if idx in (3,7,11,13): b.box('Hot',*p,.28,.28,.31)
for z,r in [(27,5.33),(50,2.46)]:
    for a,h,scale,m in ((-.49,.49,.91,'Lattice'),(0,.216,1.045,'Metal'),(.216,.108,1.056,'WarmLight'),
                         (.324,.211,1.04,'Lattice'),(.535,1.35,.96,'Dark'),(1.885,.116,1.04,'Light'),
                         (2.001,.376,1.032,'Lattice'),(2.377,.155,1.051,'Metal'),(2.532,.25,.87,'Panel')):
        b.tube(m,(0,0,z+a),(0,0,z+a+h),scale*r,24)
    # Shadow gap, underside service ring and projecting I-beams become
    # visible as the chase camera passes under the observation gallery.
    b.tube('Panel',(0,0,z-.565),(0,0,z-.486),.871*r,24)
    b.tube('Metal',(0,0,z-.647),(0,0,z-.564),.622*r,16)
    b.tube('Lattice',(0,0,z-.824),(0,0,z-.64),.439*r,16)
    for i in range(16):
        a=i*pi/8
        b.box('Metal',r*.68*cos(a),r*.68*sin(a),z-.615,.544*r,.091,.127,a)
        if i%2==0:
            b.box('WarmLight',r*.824*cos(a),r*.824*sin(a),z-.704,.227,.137,.098,a)
    for i in range(24):
        a=i*pi/12
        b.box('Metal',r*.965*cos(a),r*.965*sin(a),z+1.21,.143,.146,1.351,a)
        # Narrow slit windows between the deep structural piers.
        half=a+pi/24
        b.box('WarmLight' if i%7 in (0,1,4) else 'Cement',r*.958*cos(half),r*.958*sin(half),
              z+1.189,.057,.213*r,.818,half)
        if i%2==0:
            b.box('Panel',r*.948*cos(a),r*.948*sin(a),z+2.752,.076,.076,.514,a)
    b.tube('Metal',(0,0,z+2.971),(0,0,z+3.035),.954*r,24)
for i in range(6):
    b.tube(['Light','Rebar'][i%2],(0,0,60+i*2.1),(0,0,62.1+i*2.1),.54-i*.081,8)
b.box('Beacon',0,0,72.75,.38,.38,.41)
b.make()
# Archive a browsable kit laid out in rows, then export with reusable origins.
for i,ob in enumerate(bpy.context.scene.objects):
    ob.location=((i%6)*32,(i//6)*34,0)
bpy.ops.wm.save_as_mainfile(filepath=str(base/'sources/city.blend'),compress=True)
for ob in bpy.context.scene.objects: ob.location=(0,0,0)
bpy.context.view_layer.update()
bpy.ops.export_scene.gltf(filepath=str(base/'public/models/city.glb'),export_format='GLB',export_animations=False,export_yup=True,export_cameras=False,export_lights=False,export_texcoords=False)
