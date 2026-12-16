"""Model the offshore structures in Blender. Local dimensions use Y-up metres.

Run blender -b --factory-startup --python-exit-code 1 --python tools/build_bay.py.
The parts are laid out for inspection in the .blend. The renderer instances
their local meshes at the different ports around the island.
"""
from pathlib import Path
from math import pi, sin, cos
from random import Random
import bpy
from mathutils import Vector

ROOT=Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.unit_settings.system='METRIC'
random=Random(34)
materials={}
for name,rgb in {
    'Structural':0x30394e, 'Concrete':0x717ca1, 'Tower':0xbdd7fb, 'Cable':0x74eaff,
    'Truss':0x505d7e, 'Lamp':0xffc375, 'LED':0xc5edff, 'Warning':0xff1735,
    'Cladding':0x41577d, 'Crane':0xe86442, 'White':0xd4deec, 'Windows':0xffe297,
    'Hull':0x141d36, 'Containers':0xab5752, 'Strip':0xedffff, 'Stack':0xac554f,
    'Rim':0x67deff, 'Spoke':0x6586d0, 'Cabin':0x403d65, 'CabGlass':0xffc8ab,
    'Chase':0xd0f4ff, 'Stop':0xff1e38, 'Moving':0x252d42, 'Rail':0x91a0b9,
    'Marker':0xff9a10, 'Drain':0x202738, 'Bend':0xffde49, 'Panel':0x283845,
    'Footing':0x263355, 'Stay':0xc4bdef, 'Beacon':0xff2349,
    'Gallery':0xceeaff, 'Marine':0x296584, 'Launch':0xe06d24,
    'Tank':0xbacbec, 'Pipe':0x9a9cb3, 'Guard':0xffac3a, 'Winch':0x28446b,
    'Terminal':0x345072, 'Glazing':0x728da0, 'Letter':0xffdba0, 'Roof':0x386278,
    'Service':0x526189, 'Hazard':0xffaf30, 'Chimney':0xd04c33, 'Spindrift':0xb0d0fb,
}.items():
    m=bpy.data.materials.new(name)
    m.diffuse_color=tuple(((rgb>>b & 255)/255.)**2.2 for b in (16,8,0))+(1,)
    materials[name]=m

class Piece:
    def __init__(self,name):
        self.name=name
        self.verts=[]
        self.faces=[]
        self.slots={}
        self.indices=[]
        self.beacons=[]
    def add(self,verts,faces,mat):
        start=len(self.verts)
        self.verts.extend((x,-z,y) for x,y,z in verts)
        index=self.slots.setdefault(mat,len(self.slots))
        for face in faces:
            self.faces.append(tuple(start+i for i in face))
            self.indices.append(index)
    def finish(self,offset):
        mesh=bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.verts,[],self.faces)
        for m in self.slots:
            mesh.materials.append(materials[m])
        for face,index in zip(mesh.polygons,self.indices):
            face.material_index=index
        mesh.update()
        obj=bpy.data.objects.new(self.name,mesh)
        if self.beacons:
            obj['beacons']=self.beacons
        scene.collection.objects.link(obj)
        obj.location=(offset[0],-offset[2],offset[1])
        print(self.name,sum(len(f)-2 for f in self.faces),'triangles')

def block(mat,x,y,z,w,h,d):
    # Keep the centres of fixed harbor lights in the model's extras. The
    # runtime draws a single batch of light diffusion sprites per shoreline.
    if mat in ('Warning','Beacon','Lamp','LED') and P.name!='Ferry':
        if mat not in ('Lamp','LED') or z>=0:
            kind=1 if mat=='Lamp' else (2 if mat=='LED' else 3)
            P.beacons.extend([float(x),float(y),float(z),max(w,h,d)**.5,float(kind)])
    P.add([(x+u*w/2,y+v*h/2,z+t*d/2) for t in (-1,1) for u,v in [(-1,-1),(1,-1),(1,1),(-1,1)]],
          [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],mat)

def beam(mat,a,b,r,top=None,n=4,cap=False):
    a,b=Vector(a),Vector(b)
    # The stiffening trusses are thin steel plates visible from the side.
    # Model their web as a two-sided quad, saving ~4,700 triangles per span.
    if P.name=='Deck' and mat=='Truss' and abs(a.z-b.z)<.01 and abs(a.z)>17:
        w=(b-a).cross(Vector((0,0,1))).normalized()*r
        P.add((a-w,b-w,b+w,a+w),[(0,1,2,3)],mat)
        return
    axis=(b-a).normalized()
    u=axis.cross(Vector((0,1,0)) if abs(axis.y)<.85 else Vector((0,0,1))).normalized()
    v=axis.cross(u)
    ring=[u*cos((i+.5)*2*pi/n)+v*sin((i+.5)*2*pi/n) for i in range(n)]
    vertices=[a+r*p for p in ring]+[b+(top or r)*p for p in ring]
    faces=[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
    if cap:
        faces.extend([tuple(reversed(range(n))),tuple(range(n,n*2))])
    P.add(vertices,faces,mat)

def flat(mat,a,b,width,axis=(0,0,1)):
    # Thin sheet stock, painted railings and distant rigging.
    a,b=Vector(a),Vector(b)
    d=(b-a).cross(Vector(axis)).normalized()*(width*.5)
    P.add((a-d,b-d,b+d,a+d),[(0,1,2,3)],mat)

def hoop(mat,x,y,z,r,width,n=20):
    for i in range(n):
        a=i*2*pi/n
        b=(i+1)*2*pi/n
        flat(mat,(x+r*cos(a),y,z+r*sin(a)),(x+r*cos(b),y,z+r*sin(b)),width,
             (cos((a+b)*.5),0,sin((a+b)*.5)))

def steps(mat,x,y,z,width,run,rise):
    # A sloped access gangway with a raised handrail and intermediate posts.
    flat(mat,(x,y,z),(x+run,y+rise,z),width)
    flat('Guard',(x,y+1.48,z),(x+run,y+1.48+rise,z),.23)
    for i in range(6):
        u=i/5
        flat('Pipe',(x+run*u,y+rise*u,z),(x+run*u,y+rise*u+1.5,z),.19)

def ladder(x,y,z,h,width,axis=(0,0,1)):
    for side in (-1,1):
        dx=x+width*side/2
        flat('Guard',(dx,y,z),(dx,y+h,z),.21,axis)
    for i in range(int(h/1.15)):
        dy=y+.55+i*1.15
        flat('Pipe',(x-width/2,dy,z),(x+width/2,dy,z),.18,axis)

# Bridge lengths are expressed from midspan. The main suspension cables follow
# a parabola under the uniform load of the deck, between saddles at ±320 m.
span=Piece('Span')
road=Piece('Deck')
P=span
def deck(x):
    return 47-.000016*x*x-.000093*max(0,abs(x)-320)**2
def cable(x):
    if abs(x)<=320:
        return 57+103*(x/320)**2
    t=(abs(x)-320)/320
    return 160-175*t+50*t*t

for x in [-320,320]:
    block('Concrete',x,3,0,28,12,69)
    block('Structural',x,9.7,0,25,1.7,65)
    for z in [-1,1]:
        # Tapered, faceted portal towers and navigation lights.
        beam('Tower',(x,8,z*25),(x,165,z*17),9,5.8,4,True)
        block('Concrete',x,17,z*24.67,14,17,14)
        block('Tower',x,162,z*17,10,8,10)
        block('Strip',x,166.3,z*17,10.15,1.1,10.15)
        block('Warning',x,168.45,z*17,3.15,3.3,3.15)
        beam('Strip',(x,24,z*30.8),(x,161,z*21.13),.70)
        for dx in [-1,1]:
            beam('Strip',(x+dx*6.22,25,z*24.34),(x+dx*4.26,161,z*17.1),.70)
        block('Lamp',x,12,z*32.8,6,1.5,1.1)
        # Ribbed concrete fenders, maintenance landings and cap transoms.
        for y in (22,42,87,145,159):
            w=14.7-.04*y
            block('Truss',x,y,z*(25-(y-8)*8/157),w,1,w)
        for dx in (-1,1):
            block('Structural',x+dx*9.75,3.5,33.3*z,1.86,11.8,3.05)
            block('Lamp',x+dx*9.75,9.5,33.3*z,1.86,1.2,3.05)
        for dx in (-6,-2,2,6):
            beam('Structural',(x+dx,11,z*31.3),(x+dx,24,z*30.7),.4)
        # Stepped portal landings, corrosion guards and navigation ladders.
        zz=z*34.85
        flat('Hazard',(x-13.9,8.18,zz),(x+13.9,8.18,zz),.94)
        flat('Guard',(x-12.3,11.38,zz),(x+12.3,11.38,zz),.25)
        for dx in range(-12,13,3):
            flat('Truss',(x+dx,9.,zz),(x+dx,11.46,zz),.34)
        for dx in (-6,0,6):
            block('Footing',x+dx,3.1,zz,1.38,8.93,1.86)
        ladder(x+3.62,9.31,zz,14.,1.66)
        for y in (41,87,145):
            zz=(25-(y-8)*8/157)*z
            w=15.4-.04*y
            block('Truss',x,y-.75,zz,w,1.03,w)
            flat('Pipe',(x-w*.51,y+.79,zz+z*w*.49),(x+w*.51,y+.79,zz+z*w*.49),.3)
            block('Lamp',x+w*.41,y+.11,zz+z*w*.51,1.11,.68,.91)
        for y in (151,161):
            block('Truss',x,y,z*17,10.82,.73,10.91)
    for y,w,h in [(36,49,8),(92,43,4.5),(150,38,6.5)]:
        block('Tower',x,y,0,9.2,h,w)
        block('Strip',x,y-h*.5,0,9.35,.73,w-2)
    for z in [-1,1]:
        beam('Tower',(x,94,19*z),(x,111,0),2.1)
        beam('Tower',(x,148,17*z),(x,131,0),2.1)
        beam('Structural',(x,48,21*z),(x,57,14*z),1.8)
    beam('Truss',(x,111,0),(x,131,0),1.4)

# Deep stiffening truss and the continuous illuminated edge of the deck.
for x in range(-848,848,16):
    P=road
    h=deck(x); k=deck(x+16)
    block('Structural',x+8,(h+k)*.5-1.48,0,16.09,3.3,36.5)
    for s in [-1,1]:
        z=s*18.15
        beam('Truss',(x,h-8,z),(x+16,k-8,z),.86)
        beam('Truss',(x,h-8,z),(x+8,(h+k)*.5-2,z),.75)
        beam('Truss',(x+8,(h+k)*.5-2,z),(x+16,k-8,z),.75)
        beam('Strip',(x,h-.5,z+s*.26),(x+16,k-.5,z+s*.26),.56)
        beam('Truss',(x,h-8,z),(x,h-1.6,z),.43)
        # Maintenance catwalk and raised crash rail along the visible fascia.
        if s==1:
            flat('Pipe',(x,h+1.04,z),(x+16,k+1.04,z),.35)
            flat('Truss',(x,h+1.08,z),(x,h,z),.32)
            flat('Winch',(x,h-6.8,z+.28),(x+16,k-6.8,z+.28),.38)
            if abs(x)<365:
                flat('Pipe',(x,h-5.87,z+.28),(x+16,k-5.87,z+.28),.18)
                for i in (0,8):
                    flat('Truss',(x+i,h-6.8,z+.28),(x+i,h-5.87,z+.28),.22)

        if x%64==0: block('Lamp',x,h-7.9,z,.91,1.04,.88)
        if x%32==0:
            beam('Structural',(x,h,z),(x,h+6,z),.29)
            block('Lamp',x,h+6,z,1.85,1.18,1.65)
        if -640<=x<640:
            P=span
            c,d=cable(x),cable(x+16)
            beam('Cable',(x,c,z),(x+16,d,z),1.03,n=5)
            if abs(x) not in [320,640]:
                beam('Truss',(x,h,z),(x,c,z),.47)
                block('LED',x,c,z,1.95,1.95,1.95)
                if s==1:
                    flat('Pipe',(x,c+1.84,z),(x+16,d+1.84,z),.26)
                    flat('Truss',(x,c,z),(x,c+1.8,z),.28)
                    if abs(x)<300:
                        flat('Truss',(x+.92,h,z),(x+.92,c,z),.24)

            P=road
span.finish((0,0,0))
P=road
# Distant highway traffic. The renderer translates these vehicles along the
# same parabolic grade as the deck while keeping their light pairs attached.
for sign in (-1,1):
    for x in random.sample(range(-800,801,16),20):
        y=deck(x)
        z=sign*12.
        block('Moving',x,y+.83,z,5.2,1.59,2.6)
        block('Moving',x,y+1.86,z,2.8,.94,2.48)
        block('Chase',x+2.28*sign,y+1.21,z+.5*sign,1.07,1.02,2.06)
        block('Stop',x-2.28*sign,y+1.21,z+.5*sign,.96,1.12,2.)
for s in [-1,1]:
    # Close both ends against the quay instead of leaving a floating deck.
    block('Concrete',s*846,4,0,12,10,39)
    P.add([(s*x,y,z*w) for x,h,w in [(848,9.7,18.25),(914,3.55,10.8)]
           for z,y in [(-1,3),(1,3),(1,h),(-1,h)]],
          [(0,3,2,1),(0,4,7,3),(3,7,6,2),(1,2,6,5)],'Structural')
    for side in [-1,1]:
        beam('Strip',(s*848,9.7,side*18.25),(s*914,3.55,side*10.8),.52)
    block('Concrete',s*640,deck(640)-1.5,0,26,13,45)
    for xx in [400,480,560,640,720,800,844]:
        x=xx*s
        h=deck(x)-7
        block('Concrete',x,h*.5-1,0,7.5,h+2,23)
        block('Concrete',x,h-1,0,12,3.25,37)
        block('Structural',x,1,0,12,4,32)
        for z in [-1,1]:
            block('Lamp',x,3,z*16,2.3,1.55,1.2)
P.finish((0,0,0))

# Eastern crossing. A pair of inclined delta pylons with a fan of stays
# carries the same highway deck as the suspension bridge.
P=Piece('Sail')
for sign in (-1,1):
    x=320*sign
    block('Concrete',x,3,0,34,13,84)
    block('Structural',x,10,0,30,1.84,80)
    for side in (-1,1):
        z=33*side
        block('Concrete',x,18,z,14,25,15)
        beam('Tower',(x,17,z),(x+15*sign,174,0),10,5.4,4,True)
        beam('Strip',(x,20,z+side*6.9),(x+15*sign,174,side*3.8),.96)
        block('Lamp',x,12,z+side*7.5,4,1.9,1.4)
        block('Lamp',x,27,z+side*7.5,1.8,1.4,1.2)
    block('Tower',x+15*sign,186,0,9,32,9)
    block('Strip',x+15*sign,201.5,0,9.1,1.8,9.1)
    block('Beacon',x+15*sign,205,0,3.3,3.5,3.3)
    for direction in (-1,1):
        for j in range(1,15):
            x1=x+direction*(22+20*j)
            h=104+j*6.64
            x2=x+sign*min(15,(h-17)/157*15)
            for side in (-1,1):
                beam('Stay',(x2,h,side*max(3.,(174-h)*.23)),(x1,deck(x1),side*17.93),.59)
                if j%2==0:block('LED',x1,deck(x1)+.45,side*18.,1.34,1.54,1.60)
    for y in (71,101,146):
        width=(174-y)*.397
        block('Tower',x+sign*(y-17)/157*15,y,0,9,5.6,width)
        block('Strip',x+sign*(y-17)/157*15,y-3.,0,9.6,1.06,width)
P.finish((0,0,-218))

# A deep-water quay with storage sheds, stacked containers, fuel silos and a
# striped stack. The crane is separate so each terminal gets a different row.
P=Piece('Quay')
block('Structural',0,-.25,0,376,6,164)
block('Concrete',0,3,0,375,1.1,164)
for s in [-1,1]:
    for x in range(-180,181,15):
        block('Structural',x,1,s*82.1,2.3,6,2.3)
        if x%30==0:
            block('Lamp',x,4.1,s*82.6,2.3,1.3,1.6)
    for x in [-157,-61,14,142]:
        z=s*59
        beam('Truss',(x,3,z),(x,23,z),.45)
        block('LED',x,23.4,z,2.6,1.7,2.6)
for x,z,w,h,d in [(-95,-34,110,26,50),(6,-41,79,18,36),(111,-45,112,23,44)]:
    block('Cladding',x,3.5+h*.5,z,w,h,d)
    block('Truss',x,h+4,z,w+3,2,d+3)
    block('Windows',x,h-.7,z,w+.4,3,d+.4)
    for xx in [-.3,.1,.33]:
        block('Concrete',x+xx*w,h+5.8,z,10,3.9,7)
    block('Warning',x+w*.45,h+6,z,1.4,1.7,1.4)
    for k in range(-2,3):
        block('Structural',x+k*w*.17,9,z+d*.5,9.3,10,.46)
        block('Lamp',x+k*w*.17,14.8,z+d*.5,3.6,1.22,.82)
# A welded reservoir farm with dished roof, breather and cooling bands.
for x in [-143,-110,-77]:
    beam('Tank',(x,3,29),(x,25,29),15,n=20)
    beam('Footing',(x,3,29),(x,4.45,29),15.4,n=20)
    for y in (9.6,20.6,24.91):
        hoop('Truss',x,y,29,15.22,.46)
    beam('Roof',(x,25,29),(x,28.66,29),15.22,3,20,True)
    beam('Pipe',(x,28.3,29),(x,30,29),2.51,n=8,cap=True)
    block('Lamp',x,30.44,29,1.32,1.24,1.32)
for i in range(11):
    for j in range(4):
        levels=random.randint(1,5)
        block('Containers',-39+i*19,3.55+levels*2.28,-9+j*10,18.1,levels*4.55,8.8)
for x,levels in [(-162,6),(-139,5)]:
    top=3+11*levels
    beam('Chimney',(x,3,-62),(x,top,-62),4.9,2.89,12)
    beam('Winch',(x,top-.6,-62),(x,top+1,-62),3.3,n=10)
    block('Warning',x,top+1.78,-62,1.39,1.46,1.39)
# The refinery service pipe bridge ties the stacks to a processing tower.
for x in [-174,-127,-55,-41]:
    for dx in [-3,3]:
        flat('Winch',(x+dx,4,-10),(x+dx,42,-10),1.09)
    for i in range(6):
        y=4+i*6.2
        flat('Pipe',(x-3,y,-10),(x+3,y+6.2,-10),.48)
        flat('Pipe',(x+3,y,-10),(x-3,y+6.2,-10),.48)
        flat('Truss',(x-3,y,-10),(x+3,y,-10),.71)
    block('Service',x,41.8,-10,8,4.5,9)
    block('Lamp',x,41.64,-4.81,3.3,.85,1.)
    beam('Pipe',(x+1.35,44,-10),(x+1.35,46.7+(x%6),-10),.84)
for y,z in [(33,-6),(35,-7),(36.2,-11)]:
    beam('Pipe',(-176,y,z),(-39,y,z),.68)
for x in range(-174,-39,7):
    flat('Winch',(x,32,-5),(x+7,36,-5),.43)
    flat('Truss',(x,32,-5),(x+7,32,-5),.67)
P.finish((0,0,177))

# A second level of detail over the quay. All of these objects share a draw
# with the storage tanks and warehouses, and are omitted from far views.
P=Piece('Works')
for x,levels in [(-162,6),(-139,5)]:
    top=3+11*levels
    for y in (top-25,top-10,top-3):
        r=4.02+(top-y)*.045
        hoop('Winch',x,y,-62,r,.87,12)
        hoop('Guard',x,y+1.39,-62,r,.26,12)
        for i in range(0,12,2):
            a=i*pi/6
            flat('Pipe',(x+r*cos(a),y,-62+r*sin(a)),(x+r*cos(a),y+1.41,-62+r*sin(a)),.28)
    ladder(x+2.64,24,-58,top-25,1.48)
    block('Lamp',x-3.72,top-10,-60,1.33,.68,1.11)
# Ladder cages, roof gallery and fill pipes. Slight offsets separate the
# handrail highlights from the tanks' broad specular reflections.
for i,x in enumerate([-143,-110,-77]):
    hoop('Guard',x,26.8,29,15.27,.22)
    hoop('Pipe',x,25.98,29,15.27,.16)
    for k in range(20):
        a=k*pi/10
        xx=x+15.27*cos(a)
        zz=29+15.27*sin(a)
        flat('Truss',(xx,24.8,zz),(xx,26.86,zz),.25)
        if k%4==1:
            flat('Pipe',(xx,25,zz),(x+2*cos(a),28.71,29+2*sin(a)),.21,(0,1,0))
    ladder(x+9.1,4.86,41.94,22.04,1.74)
    for j in (0,1):
        y=10.1+10.74*j
        block('Truss',x+9.01,y,42.,5.53,.48,3.23)
        flat('Guard',(x+6.32,y+1.71,43.68),(x+11.66,y+1.71,43.68),.18)
        block('Lamp',x+6.67,y+.31,43.7,.76,.52,.72)
    for j in (0,1):
        u=x-10.64+2.28*j
        beam('Pipe',(u,4.,42.62),(u,26.8,42.62),.51)
        beam('Pipe',(u,26.8,42.62),(u,26.8,35.2),.51)
        for y in [7.,18.7]: block('Hazard',u,y,42.62,.92,.92,.92)
    # Silver exterior stairs break the long horizontal panel courses.
    steps('Truss',x-11,4.9,46,.59,13.97,4.91)
    block('Truss',x+6.31,9.8,45.76,7,.72,2.1)
    for u in (-4,3,10):
        flat('Winch',(x+u,3.92,47.),(x+u,5.38,47.),.71)
    block('Service',x-4,5.6,47.07,2.6,4.03,3.)
    block('LED',x-4,7.69,47.11,1.22,.54,1.23)
for y,z in [(4.42,48.33),(5.84,48.3),(7.41,47.92)]:
    beam('Pipe',(-167,y,z),(-54,y,z),.58)
    beam('Pipe',(-54,y,z),(-49,y+2.83,z),.58)
for j in range(13):
    x=-171+j*10
    block('Winch',x,5.66,49,.78,4.8,1.68)
    if j%4==0: block('Lamp',x,7.79,49.55,1.23,.42,.6)
# High bay sheds with corrugated sides, roof glazing and rooftop ventilation.
for x,z,w,h,d in [(-95,-34,110,26,50),(6,-41,79,18,36),(111,-45,112,23,44)]:
    for i in range(5):
        u=x+(i-2)*w*.193
        block('Roof',u,6.1+h,z,w*.19,1.92,13.8)
        flat('Glazing',(u-w*.09,6.24+h,z+7),(u+w*.09,6.24+h,z+7),.91)
        for dx in [-4.,4.]:
            beam('Pipe',(u+dx,h+6,z-6),(u+dx,h+9.2,z-6),1.,n=5,cap=True)
        flat('Winch',(u-w*.097,3.4,z+d*.5+.14),(u-w*.097,h+4,z+d*.5+.14),.95)
    for u in [-1,1]:
        block('Service',x+u*w*.5,h*.5+4,z,1.2,h*.94,d*.77)
        block('Glazing',x+u*w*.506,h-.83,z,.71,2.77,d*.77)
    flat('Guard',(x-w*.5,h+5.94,z+d*.5),(x+w*.5,h+5.94,z+d*.5),.25)
    flat('Strip',(x-w*.5,h+2.91,z+d*.5),(x+w*.5,h+2.91,z+d*.5),.43)
for x in range(-173,182,24):
    for j in range(3):
        u=x-2.+2.*j
        flat('Truss',(u,3.7,72.),(u,5.2,72.),.31)
    flat('Guard',(x-2,5.2,72.),(x+2,5.2,72.),.33)
    block('Hazard',x,2.86,82.49,5.4,.91,.62)
P.finish((0,0,177))

P=Piece('Crane')
# Ship-to-shore container crane. The hoist travels along the projecting boom.
for s in [-1,1]:
    x=s*9
    for z in [-15,15]:
        block('Structural',x,5,z,6,3,9)
        beam('Crane',(x,6,z),(x,39,z*.49),2.13)
        block('Lamp',x,10,z*.95,1.6,1.75,1.75)
    beam('Crane',(x,36,-18),(x,36,19),1.8)
    beam('Crane',(x,38,-7),(x,73,7),1.7)
    beam('Crane',(x,38,8),(x,73,7),1.56)
    beam('Truss',(x,73,7),(x,43,-34),.55)
    beam('Truss',(x,73,7),(x,43,37),.48)
    beam('Truss',(x,73,7),(x,43,61),.48)
    block('Warning',x,74.5,7,2.14,2.33,2.14)
    for y in [39,43]:
        beam('Crane',(x,y,-34),(x,y,67),1.14)
    for i in range(20):
        z=-34+i*5
        beam('White' if i>=16 else 'Crane',(x,39+4*(i%2),z),(x,43-4*(i%2),z+5),.65)
    block('Lamp',x,43.6,66,1.65,1.36,1.65)
    beam('Structural',(s*5,39,50),(s*5,23,50),.33)
for z in [-15,15]:
    beam('Crane',(-9,12,z),(9,12,z),1.5)
    beam('Crane',(-9,13,z),(9,36,z*.55),1.28)
block('Crane',0,72,7,20,3,3)
block('Cladding',0,45,-23,18,8,18)
block('Windows',0,46,-23,18.4,2.7,18.4)
block('Crane',0,40,50,20,4,5)
block('LED',0,37,51,7,1.3,2.6)
block('Containers',0,21,50,14,5,5)
for x in (-9,9):
    block('Lamp',x,38.3,12,1.8,1.39,2.5)
    block('LED',x,38.2,48,1.5,1.2,1.41)
    beam('Truss',(x,39.,-11),(x,54,7),.65)
    beam('Truss',(x,68.,6),(x,43,-32),.4)
    block('Structural',x,41,-34,1.3,7.4,2.1)
block('White',0,35,40,6,5,5)
block('Windows',0,35.6,40,6.2,2.2,5.2)
P.finish((243,0,221))

P=Piece('Rig')
# Traveling bogies, spreader, service stairs, winch drum and boom rails.
for side in (-1,1):
    x=side*9.
    block('Winch',x,9.2,0,3.9,2.2,41)
    for z in (-15,15):
        block('Hazard',x,7.74,z,5.03,1.18,9.41)
        for j in (-2.,2.):
            beam('Footing',(x-2.62,5.06,z+j),(x+2.62,5.06,z+j),1.73,n=6,cap=True)
        flat('Guard',(x+1.5,9.4,z),(x+1.5,36,z*.5),.28)
    for z in range(-32,67,5):
        flat('Guard',(x,43.31,z),(x,45.32,z),.24,(1,0,0))
        flat('Truss',(x,39,z),(x,43,z),.48,(1,0,0))
    flat('Guard',(x,45.28,-33),(x,45.28,67),.25,(1,0,0))
    flat('Pipe',(x,44.4,-33),(x,44.4,67),.23,(1,0,0))
    for height in range(40,70,5):
        t=(height-38.)/35.
        u=(height+5.-38.)/35.
        flat('Crane',(x,height,-7+t*14),(x,height+5,8-u),.66,(1,0,0))
        flat('Pipe',(x,height,8-t),(x,height+5,8-u),.32,(1,0,0))
    block('Service',x,68.3,7,4.19,1.,5.8)
    block('Lamp',x,68.1,10.46,1.3,.81,.9)
    for z in (-21,17,37):
        block('Hazard',x,40.92,z,3.8,3.1,3.32)
    for i in (-1,1):
        flat('Winch',(x+i,73.78,7),(x+i,43,66),.19,(1,0,0))
        flat('Winch',(x+i,73.78,7),(x+i,43,-25),.26,(1,0,0))
    # A diagonally braced maintenance ladder up each leg.
    for k in range(5 if side==1 else 0):
        y=10+k*5.1
        a=5.8*(-1)**k
        z=15-(y-5)*.23
        flat('Pipe',(a,y,z),(-a,y+5.1,z-1.16),.53)
        flat('Guard',(a,y+1.47,z),(-a,y+6.57,z-1.16),.23)
        flat('Winch',(-a-1.,y+5.,z-1.),(-a+1.,y+5.,z-1.),.86)
    flat('Truss',(x,51.,1.6),(x,51.,8.),.69,(1,0,0))
    flat('Pipe',(x,52.42,1.6),(x,52.42,8.),.24,(1,0,0))
    for u in (-1.,1.):
        flat('Winch',(side*5.+u*.6,38.6,50),(side*5.+u*1.2,23.4,50),.27)
    block('Hazard',side*7.,23.8,50,2.6,1.2,5.64)
for y in (15,23,30):
    block('Crane',0,y,11.48-(y-15)*.216,18,.74,2)
    block('Lamp',-6.1,y+.28,12.7-(y-15)*.216,1.4,.66,.61)
block('Winch',0,23.6,50,13,1.1,5.93)
block('Hazard',0,38.3,53.47,14,1.83,.87)
block('Glazing',0,35,54.27,4.53,3.14,1.72)
block('Service',0,33.27,54.23,5.1,.73,3.12)
beam('Marine',(-9.4,47,-19),(9.4,47,-19),3.18,n=8,cap=True)
for i in range(8):
    flat('Truss',(-9,43.1,-33+i*12),(9,43.1,-21+i*12),.49,(0,1,0))
    flat('Crane',(-9,43.1,-33+i*12),(9,43.1,-33+i*12),.63,(0,1,0))
P.finish((243,0,221))

P=Piece('Ferry')
# Faceted marine hull with tapered stem and illuminated passenger galleries.
stations=[(-51,6,5),(-43,10,6),(-30,10.6,6.2),(26,10.6,6.2),(43,7,7),(54,.35,9)]
for (x,w,h),(u,v,k) in zip(stations,stations[1:]):
    for s in [-1,1]:
        P.add([(x,-2,w*.73*s),(u,-2,v*.73*s),(u,k,v*s),(x,h,w*s)],[(0,1,2,3)],'Hull')
        beam('Strip',(x,h,w*s),(u,k,v*s),.36)
        beam('Stack',(x,h-1.55,(w-.36)*s),(u,k-1.55,(v-.36)*s),.51)
    P.add([(x,h,-w),(x,h,w),(u,k,v),(u,k,-v)],[(0,1,2,3)],'White')
for x,w,h in (stations[0],stations[-1]):
    P.add([(x,-2,-w*.73),(x,-2,w*.73),(x,h,w),(x,h,-w)],[(0,1,2,3)],'Hull')
for i in range(3):
    y=7.8+i*3.6
    w=79-i*7
    x=-4+i*1.6
    block('White',x,y,0,w,3.7,17-i*1.3)
    block('Gallery',x,y+.22,0,w+.4,1.52,17.4-i*1.3)
    block('Marine',x,y+1.7,0,w+1.8,.57,18.94-i*1.3)
    block('White',x,y+1.98,0,w+2.,.23,19.-i*1.3)
for s in (-1,1):
    # Recessed lifeboats and davits, slender aft railings, wheelhouse wings.
    for x in (-26,-13,0):
        beam('Launch',(x-4,11.67,9.17*s),(x+4,11.67,9.17*s),.83,.96,n=6,cap=True)
        block('White',x,12.41,9.17*s,6.4,.42,1.08)
        for side in (-1,1):
            beam('White',(x+side*3.2,10,9*s),(x+side*3.2,13.27,9.48*s),.19)
    beam('White',(-48,7.36,s*7.2),(-43,7.4,s*9),.15)
    beam('White',(31,7.7,9*s),(47,8.87,5.55*s),.14)
    beam('White',(31,7.7,9*s),(31,6.23,9*s),.18)
    block('White',25,18.1,s*7.4,6,1.23,3)
    block('Strip',26,18.54,s*8.93,1.23,.6,.47)
block('White',20.5,18.6,0,18,4.6,14)
block('Gallery',20.5,19.3,0,19.2,1.79,14.78)
block('Marine',20.5,20.9,0,20.2,.62,15.7)
for z in [-3.6,3.6]:
    beam('Stack',(-15,16.8,z),(-17.8,24.2,z),4.17,3.54,n=8)
    beam('White',(-17.34,23,z),(-17.66,24,z),3.77,3.62,n=8)
    beam('Hull',(-17.67,24.01,z),(-18.45,26.1,z),3.68,3.52,n=8,cap=True)
    beam('Truss',(12,29,0),(-6,16.84,z),.084)
    beam('Truss',(12,29,0),(29,21.17,z),.084)
beam('White',(12,17,0),(12,31,0),.66)
beam('White',(-26,16,0),(-26,23,0),.36)
block('White',-26,21.3,0,3.1,.56,6)
block('White',12,27,0,1.2,.75,11)
block('White',12,29,0,2.68,.4,6)
block('LED',12,31,0,1.11,1.11,1.11)
block('Warning',-26,23.1,0,.88,.78,.84)
block('Warning',-48,6.26,0,1.17,1.26,1.17)
block('Lamp',48,8.27,0,1.5,1.32,1.57)
# Short broken ridges of foam at the bow and alongside the propeller wash.
for side in (-1,1):
    for points in [
        [(-64,10,-.99),(-59,9,-.66),(-56,8,-.79),(-52,7.5,-.28),(-48,8.1,-.48),
         (-45,8.7,-.27),(-39,9.23,-.79),(-33,9.51,-.6),(-30,9.73,-1)],
        [(31,8.83,-1.),(36,8.28,-.76),(42,6.76,-.59),(48,4.21,-.12),
         (51,2.58,-.31),(53,1.37,.09),(54.7,.87,-.41),(56,.52,-1.)]
    ]:
        for (x,z,h),(u,v,k) in zip(points,points[1:]):
            P.add([(x,-1.31,z*side),(u,-1.31,v*side),(u,k,v*side),(x,h,z*side)],
                  [(0,1,2,3)],'Spindrift')
P.finish((44,0,305))

# The observation wheel at Minami Pier. The hub is 72 m above the water.
# Gondolas are exported upright so they can counter-rotate around their axles.
# Roof lettering is original linework incorporated in the pier mesh.
def roof_sign(word,mid,y,z):
    glyphs={
      'M':'00 04 22 44 40', 'I':'10 30/20 24/14 34', 'N':'00 04 40 44',
      'A':'00 14 34 40/11 31', 'P':'00 04 34 43 42 02', 'E':'44 04 00 40/02 32',
      'R':'00 04 34 43 42 02/22 40', '0':'10 01 03 14 34 43 41 30 10', '7':'04 44 10'
    }
    for i,char in enumerate(word):
        if char==' ': continue
        off=mid+(i-(len(word)-1)*.5)*5.06-1.6
        for stroke in glyphs[char].split('/'):
            pts=[(off+int(v[0])*.81,y+int(v[1])*1.03,z) for v in stroke.split()]
            for a,b in zip(pts,pts[1:]): flat('Letter',a,b,.85)

P=Piece('Pier')
block('Footing',0,1,0,184,6.,96)
block('Concrete',0,4,0,184,1.5,96)
for i in range(-8,9):
    block('Structural',i*10,2.2,48.2,2.7,6.2,2.8)
    block('Lamp',i*10,5.36,48.2,1.5,1.26,1.5)
for side in (-1,1):
    x=side*60
    block('Terminal',x,10.,21,49,12.5,36)
    block('Glazing',x,12.56,21,49.63,4.64,36.73)
    block('Glazing',x,7.48,21,49.56,2.67,36.69)
    block('Roof',x,16.46,21,52.34,1.29,39.5)
    block('Strip',x,15.83,21,52.28,.42,39.74)
    block('Winch',x,9.43,39.9,51,.81,7.56)
    block('Lamp',x,9.71,43.64,1.42,.69,.37)
    for k in range(10):
        u=x+(k-4.5)*5.1
        block('Truss',u,10.29,39.53,.64,11.56,.62)
        flat('Pipe',(u,9.82,39.92),(u+2.35,15.9,39.92),.37)
        if k%3==0:
            block('Terminal',u,18.86,8.1,6.3,3.8,11)
            flat('Strip',(u-3.2,19.9,14),(u+3.2,19.9,14),.51)
    block('Winch',x,20.63,28.,39.,6.7,1.3)
    block('Marine',x,17.51,28.,43.2,.71,1.58)
    roof_sign('MINAMI' if side==-1 else 'PIER 07',x,18.69,28.87)
    for dx in (-22.1,22.1):
        block('Service',x+dx,11.58,34,3.72,14.63,12.84)
        block('Strip',x+dx,18.62,34,3.93,.74,13.04)
    for k in range(6):
        u=x+(k-2.5)*8
        flat('Guard',(u,6.4,44),(u,9,44),.31)
        flat('Pipe',(u-4.,6.52,44),(u+4.,6.52,44),.26)
    for face in (-1,1):
        beam('White',(side*25,5,face*17),(0,72,face*6),2.58,1.5,6,True)
        block('LED',side*25,5.63,face*17,5,2.9,5)
    beam('Structural',(side*25,5,-17),(side*25,5,17),1.45)
block('White',0,8.2,0,45,7.82,29.5)
block('Windows',0,9.9,0,45.8,1.9,30)
beam('Tower',(0,72,-9),(0,72,9),4.4,n=20,cap=True)
beam('LED',(0,72,9),(0,72,9.22),2.8,n=16,cap=True)
P.finish((0,0,440))

P=Piece('Wheel')
def spoke(i,r,z=0):
    a=i/48*2*pi
    return (cos(a)*r,72+sin(a)*r,z)
for i in range(48):
    for z in (-3.1,3.1):
        beam('Rim',spoke(i,56,z),spoke(i+1,56,z),.67)
        beam('Spoke',spoke(i,52.8,z),spoke(i+1,52.8,z),.45)
        for j in (-.5,.5):
            beam('Spoke',spoke(i,56,z),spoke(i+j,52.8,z),.35)
        if i%2==0:
            beam('Spoke',spoke(i,2.1,z*1.6),spoke(i,56,z),.49)
    beam('Structural',spoke(i,56,-3.1),spoke(i,56,3.1),.32)
    x,y,z=spoke(i,56)
    block('Cabin',x,y-1.69,z,3.16,3.36,4.7)
    block('CabGlass',x,y-1.36,z,3.23,1.83,4.75)
P.finish((0,0,440))

# Repeating road furniture. Local X follows the barrier, -Z faces the road.
P=Piece('Delineator')
block('Panel',0,.067,-.24,.41,.13,.18)
block('Rail',0,.536,-.181,.135,.91,.12)
block('Panel',0,.86,0,.186,.194,.42)
block('Rail',0,1.052,-.125,.072,.401,.073)
block('Panel',0,1.121,-.125,.141,.044,.163)
beam('Marker',(0,1.143,-.125),(0,1.236,-.125),.097,.088,n=8)
block('Panel',0,1.254,-.125,.143,.036,.164)
block('Rail',0,.216,-.247,.176,.157,.045)
P.add([(-.54,.012,-.235),(.54,.012,-.235),(.54,.012,-.586),(-.54,.012,-.586)],[(0,1,2,3)],'Drain')
P.finish((0,0,510))

P=Piece('Chevron')
block('Rail',0,1.211,0,.112,.835,.117)
block('Bend',0,1.736,0,.15,1.11,1.05)
P.finish((3,0,510))

for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        view=area.spaces.active
        view.overlay.show_overlays=False
        view.region_3d.view_location=(0,-85,55)
        view.region_3d.view_distance=1360
        view.region_3d.view_rotation=Vector((-2,7,-2.5)).to_track_quat('-Z','Y')
        view.clip_end=5000
        view.shading.color_type='MATERIAL'
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'sources'/'bay.blend'),compress=True)
bpy.ops.export_scene.gltf(filepath=str(ROOT/'public'/'models'/'bay.glb'),export_format='GLB',export_animations=False,export_yup=True,export_extras=True,export_copyright='NIGHTRUN | Offshore terminal and suspension bridge')
