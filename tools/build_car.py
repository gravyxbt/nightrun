"""Build the original Kairi R coupe at full scale. Blender 5.x, +Y nose, Z up.

Run blender -b --factory-startup --python-exit-code 1 --python tools/build_car.py.
Produces sources/coupe.blend and public/models/coupe{,-low}.glb. The high
detail model and its distant counterpart share axle pivots, material names
and a 24-ray contact occlusion bake. The game adds filtered surface detail.
"""
import bpy
import bmesh
from math import pi, sin, cos, exp, sqrt
from mathutils.bvhtree import BVHTree
from mathutils import Vector as Vec
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
MATS = {}

def material(name, hex_color, metal=0.0, rough=0.4, emit=0):
    col = tuple((c/255.0)**2.2 for c in bytes.fromhex(hex_color)) + (1,)
    m = bpy.data.materials.new(name)
    m.diffuse_color = col
    p = m.node_tree.nodes.get('Principled BSDF')
    for k, v in [('Base Color',col),('Roughness',rough),('Metallic',metal),('Emission Color',col),('Emission Strength',emit)]:
        p.inputs[k].default_value = v
    if name in ['Paint','Glass','Carbon','Reflector']:
        p.inputs['Coat Weight'].default_value = 0.68
        p.inputs['Coat Roughness'].default_value = .085
    if name in ['Glass','SideGlass']:
        p.inputs['Base Color'].default_value = (.23,.32,.42,1)
        p.inputs['Metallic'].default_value = 0
        p.inputs['Transmission Weight'].default_value = .84
        p.inputs['IOR'].default_value = 1.46
    MATS[name] = m

material('Paint','e6ecfa',.58,.20)
material('Glass','172033',.62,.11)
material('Carbon','20232d',.45,.28)
material('Grille','070912',.11,.45)
material('Rubber','18191f',0,.57)
material('Alloy','505362',.8,.26)
material('Chrome','c8cfd6',.93,.17)
material('Tail','ff162d',.12,.16,5.0)
material('Brake','ff1832',.17,.15,1.4)
material('Headlight','d6ebff',.1,.1,6.5)
material('Reflector','940619',.31,.21)
material('Caliper','cf1622',.23,.32)
material('Plate','f2f3ef',0,.3,.11)
material('Ink','0d1121',0,.56)
material('Rotor','83858c',.85,.35)
material('Titanium','9894a3',.94,.22)
material('Optic','491625',.41,.17)
material('Mesh','121622',.48,.41)
material('Web','424957',.75,.25)
material('Cell','181c25',.47,.31)
material('Cooler','858997',.71,.38)
material('Platinum','83909f',.82,.19)
material('Duct','101420',.37,.45)
material('Satin','535968',.79,.22)
material('Lens','191b28',.49,.15)
material('RearFog','c61526',.21,.18,.36)
material('Badge','c6d1e3',.92,.16)
material('Marker','ff8024',.12,.15,.82)
material('Fastener','71798a',.85,.17)
material('Seal','11121a',.03,.42)
material('Projector','e2f6ff',.35,.11,3.8)
material('Spoiler','22242b',.63,.24)
material('SideGlass','161a27',.53,.13)
material('Rim','484d56',.89,.22)
material('Spoke','484d56',.89,.22)
material('RotorBlur','484d56',.72,.36)
MATS['RotorBlur'].node_tree.nodes.get('Principled BSDF').inputs['Alpha'].default_value=0
material('Gap','090a0e',0,.72)
material('Louver','505566',.77,.24)
material('Pilot','121722',0,.65)
material('Helmet','373c48',.42,.26)
material('Visor','10273c',.67,.12)
material('Cabin','151925',0,.54)
material('Seat','2d3341',0,.41)
material('Welt','c83042',.17,.43)
material('CabinTrim','7e879c',.71,.31)
material('WindowLiner','273142',.07,.32)
MATS['WindowLiner'].use_backface_culling=True
Z=(0,0,1); X=(1,0,0); Y=(0,1,0); BACK=(0,-1,0)
TAU=2*pi
SIDES=(-1,1)

def lin(a,b,n):
    return [a+(b-a)*i/n for i in range(n+1)]

def clamp(x):
    return min(1,max(0,x))

def mix(a,b,t):
    return a+(b-a)*t

def smooth(x):
    x=clamp(x)
    return x*x*(3-2*x)

def curve(y,table):
    """Cubic Hermite loft through designer-specified cross sections."""
    for i,(a,x) in enumerate(table[:-1]):
        b,w=table[i+1]
        if y>b: continue
        prev,following=table[max(0,i-1)],table[min(len(table)-1,i+2)]
        m=(w-prev[1])/(b-prev[0])
        n=(following[1]-x)/(following[0]-a)
        t=clamp((y-a)/(b-a))
        return mix(x,w,smooth(t))+(b-a)*t*(1-t)*(m*(1-t)-n*t)
    return table[-1][1]

class Part:
    def __init__(self,name,origin=(0,0,0)):
        self.name=name
        self.origin=Vec(origin)
        self.verts=[]
        self.faces=[]
        self.shading=[]
        self.materials={}
    def add(self,vertices,faces,mat,normal=None,smooth=True):
        start=len(self.verts)
        mi=self.materials.setdefault(mat,len(self.materials))
        vertices=[Vec(v) for v in vertices]
        self.verts.extend([v-self.origin for v in vertices])
        flip=False
        if normal is not None:
            # Use the center of the patch as winding reference.
            f=faces[len(faces)//2]
            a,b,c=[vertices[i] for i in f[:3]]
            flip=(b-a).cross(c-a).dot(Vec(normal)) < 0
        for f in faces:
            self.faces.append(tuple(i+start for i in (reversed(f) if flip else f)))
            self.shading.append((mi,smooth))
    def build(self):
        mesh=bpy.data.meshes.new(self.name)
        # Exact-coordinate welding gives shared normals at the rolled-over
        # corners of adjacent body panels without rounding a manufactured seam.
        keys={}
        remap=list(range(len(self.verts)))
        if 'Paint' in self.materials:
            paint=self.materials['Paint']
            for f,(mi,sm) in zip(self.faces,self.shading):
                if mi!=paint or not sm: continue
                for i in f:
                    key=tuple(round(u,6) for u in self.verts[i])
                    remap[i]=keys.setdefault(key,i)
        faces=[tuple(remap[i] for i in face) for face in self.faces]
        mesh.from_pydata(self.verts,[],faces)
        for mat in self.materials:
            mesh.materials.append(MATS[mat])
        for f,(mi,smooth) in zip(mesh.polygons,self.shading):
            f.material_index=mi
            f.use_smooth=smooth
        mesh.update()
        ob=bpy.data.objects.new(self.name,mesh)
        scene.collection.objects.link(ob)
        ob.location=self.origin
        return ob

def grid(rows,mat,normal=None,smooth=True,loop=False,closed=False,reverse=False):
    nx=len(rows[0]); ny=len(rows)
    faces=[]
    for j in range(ny if closed else ny-1):
        for i in range(nx if loop else nx-1):
            b=(i+1)%nx; k=(j+1)%ny
            f=(j*nx+i,j*nx+b,k*nx+b,k*nx+i)
            faces.append(f[::-1] if reverse else f)
    P.add([v for row in rows for v in row],faces,mat,normal,smooth)

def tube(points,r,mat,n=8,cap=True,closed=False):
    pts=[Vec(a) for a in points]
    rows=[]
    for j,v in enumerate(pts):
        u=(pts[(j+1)%len(pts) if closed else min(j+1,len(pts)-1)] - pts[j-1 if closed else max(j-1,0)]).normalized()
        if j==0:
            s=u.cross(Vec(Z if abs(u.z)<.9 else X)).normalized()
        else:
            s=(s-u*s.dot(u)).normalized()
        t=u.cross(s)
        radius=r[j] if isinstance(r,list) else r
        rows.append([v+radius*(cos(i*TAU/n)*s+sin(i*TAU/n)*t) for i in range(n)])
    grid(rows,mat,loop=True,closed=closed)
    if cap and not closed:
        P.add(rows[0],[tuple(reversed(range(n)))],mat,smooth=False)
        P.add(rows[-1],[tuple(range(n))],mat,smooth=False)

def convex(verts,mat,direction):
    P.add(verts,[list(range(len(verts)))],mat,direction,False)

def extrude(poly,axis,mat):
    """Convex polygon and extrusion vector, with correctly wound side faces."""
    axis=Vec(axis)
    front=[Vec(p) for p in poly]
    if (front[1]-front[0]).cross(front[2]-front[0]).dot(axis)<0:
        front.reverse()
    back=[v+axis for v in front]
    grid([front,back],mat,smooth=False,loop=True)
    convex(front,mat,-axis);convex(back,mat,axis)

def block(c,size,mat):
    x,y,z=c; a,b,d=[v/2 for v in size]
    extrude([(x-a,y-b,z-d),(x+a,y-b,z-d),(x+a,y+b,z-d),(x-a,y+b,z-d)],(0,0,d*2),mat)

def rectpoints(w,h,r,n=4):
    r=min(w*.499,h*.499,r)
    return [(s*(w*.5-r)+r*cos(a), t*(h*.5-r)+r*sin(a))
            for i,(s,t) in enumerate(((1,1),(-1,1),(-1,-1),(1,-1)))
            for a in lin(i*pi/2,(i+1)*pi/2,n)]

def panel(x,y,z,w,h,r,d,mat,warp=None,n=4,curved=False):
    """Rear-facing, radiused panel with a rolled edge, projecting toward -Y."""
    warp=warp or (lambda x,z:0)
    def outline(inset,ofs):
        return [(x+u,y+ofs+warp(x+u,z+v),z+v) for u,v in rectpoints(w-2*inset,h-2*inset,max(.001,r-inset),n)]
    b=min(d*.46,r*.48,.01)
    rows=[outline(0,d),outline(0,b),outline(b*.29,b*.29),outline(b,0)]
    # CCW in XZ points outward (-Y). Ring from back to front.
    grid(rows,mat,loop=True)
    front=rows[-1]
    if not curved and warp(0,0)==warp(w/2,0)==0:
        convex(front,mat,BACK)
    else:
        # Tesselate a curved face in strips to follow the body.
        f=rectpoints(w-2*b,h-2*b,max(.001,r-b),n)
        top=list(reversed(f[:2*n+2]))
        for i,a in enumerate(top):
            if i==0: continue
            prev=top[i-1]
            n=max(1,round(abs(a[0]-prev[0])/.045))
            strips=[]
            for t in lin(0,1,n):
                xx=x+mix(prev[0],a[0],t)
                zz=mix(prev[1],a[1],t)
                strips.append([(xx,y+warp(xx,z+v),z+v) for v in [-zz,zz]])
            grid(strips,mat,BACK)

def lathe(center,axis,profile,mat,n=32):
    """Rotate a radius/axial profile. Advance towards the outside for an outward normal."""
    axis=Vec(axis)
    s=Vec(X) if abs(axis.x)<.5 else Vec(Y)
    t=axis.cross(s)
    dirs=[s*cos(a)+t*sin(a) for a in lin(0,TAU,n)[:-1]]
    grid([[Vec(center)+d*r+axis*q for d in dirs] for r,q in profile],mat,loop=True)

def disc(center,axis,r,d,mat,n=24):
    axis=Vec(axis);s=Vec(X) if abs(axis.x)<.5 else Vec(Y);t=axis.cross(s)
    lathe(center,axis,[(r,0),(r,d)],mat,n)
    convex([Vec(center)+d*axis+r*(cos(a)*s+sin(a)*t) for a in lin(0,TAU,n)[:-1]],mat,axis)

def ellipsoid(center,radii,mat,n=20,m=9):
    x,y,z=center;a,b,c=radii
    grid([[(x+a*cos(u)*cos(v),y+b*sin(u)*cos(v),z+c*sin(v)) for u in lin(0,TAU,n)[:-1]] for v in lin(-pi/2+.001,pi/2-.001,m)],mat,loop=True)

def label(text,center,height,mat,spacing=1,shear=.0):
    font=bpy.data.curves.new('Letterform','FONT')
    font.body=text; font.align_x='CENTER';font.align_y='CENTER'
    font.size=height; font.space_character=spacing; font.shear=shear
    font.extrude=.0007; font.offset=height*(.018 if mat=='Ink' else .011); font.resolution_u=3
    ob=bpy.data.objects.new('Letterform',font)
    scene.collection.objects.link(ob)
    bpy.context.view_layer.update()
    geo=ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    x,y,z=center
    P.add([(x+v.co.x,y-v.co.z,z+v.co.y) for v in geo.vertices],[list(f.vertices) for f in geo.polygons],mat,smooth=False)
    bpy.data.objects.remove(ob,do_unlink=True)
    bpy.data.curves.remove(font)

# Lower body station guides in metres.
A=-2.31;B=2.30
WIDTH=[(A,.957),(-2.264,.984),(-2.21,.997),(-1.86,1.020),(-1.44,1.044),(-1.11,1.019),(-.68,.951),(-.28,.923),(.45,.935),(.92,.971),(1.36,1.018),(1.69,.997),(2.06,.959),(2.25,.914),(B,.888)]
BELT=[(A,.936),(-2.05,.96),(-1.49,.99),(-1.05,.975),(-.36,.92),(.53,.861),(1.19,.844),(1.56,.837),(1.92,.786),(2.17,.742),(B,.711)]
TOP=[(A,1.017),(-2.24,1.048),(-1.85,1.041),(-1.34,1.024),(-.86,.994),(-.42,.954),(.35,.915),(.97,.891),(1.42,.861),(1.79,.795),(2.13,.715),(B,.68)]
def width(y): return curve(y,WIDTH)
def belt(y): return curve(y,BELT)
def top(y): return curve(y,TOP)
def dy(y,t):
    # Match the surface tangent where each bumper rounds into the quarter.
    back=clamp((-y-1.86)/.45)
    front=clamp((y-1.83)/.47)
    return (.14*back**2*(1.64-.64*back)-.225*front**2*(2.25-1.25*front))*abs(t)**5

def body(y,t):
    u=abs(t); v=smooth((u-.72)/.28)
    z=mix(top(y),belt(y),v)
    z-=.026*u*u*(1-v)
    z+=.051*exp(-((u-.833)/.113)**2)*exp(-((abs(y)-1.42)/.8)**2)
    z+=.027*exp(-((u-.603)/.075)**2)*smooth((y-.85)/.5)
    z-=.013*exp(-((u-.4)/.119)**2)*smooth((y-.84)/.5)
    # Return lips at the leading and trailing edges of the bonnet and deck.
    z-=.025*clamp((u-.96)/.04)**2.5
    z-=.017*(1-smooth((y-A)/.036))
    z-=.016*(1-smooth((B-y)/.031))
    z+=.012*exp(-((u-.713)/.040)**2)*smooth((-y-1.23)/.58)
    z+=.014*exp(-((u-.21)/.141)**2)*smooth((y-.7)/1.0)
    # The outside front shoulders meet the rising line of the DRLs.
    ledge=.69+.119*(u*.888-.593)-.017*smooth((u-.968)/.032)
    z=mix(z,z+.5*(ledge-z+sqrt((ledge-z)**2+.00036)),smooth((y-1.98)/.32)*smooth((u-.3)/.236))
    return (width(y)*t,y+dy(y,t),z)

def side(y,z,s):
    u=clamp((z-.158)/(body(y,1)[2]-.158))
    # A high character line over the door flows into each wheel arch.
    ridge=exp(-((u-.852)/.104)**2)-u**6*exp(-(.148/.104)**2)
    middle=exp(-((y+.03)/.90)**4)
    waist=.43+.165*y
    scoop=exp(-((u-waist)/.195)**2)
    crease=exp(-((u-waist+.157)/.082)**2)
    inset=.037*(1-u)+.033*sin(pi*u)**2-.018*ridge
    inset+=middle*(.038*scoop-.023*crease)*smooth((1-u)/.18)
    inset*=1-.93*exp(-((abs(y)-1.39)/.53)**4)
    inset*=smooth(min(abs(abs(y)-1.),abs(abs(y)-1.78))/.095)
    inset+=.044*smooth((-y-1.79)/.47)*(1-smooth((z-.171)/.407))
    return (s*(width(y)-inset),y+dy(y,1),z)

# Match the perimeter vertices of the front, side and rear lofts exactly.
RAILS=[0,.045,.12,.21,.30,.38,.45,.52,.61,.70,.76,.81,.856,.90,.95,.98,1]
def extractors(rows,ys,ts):
    """Form real openings in the bonnet, returning their edges into a dark
    cavity. Five separate airfoils reveal their undersides from the hood cam."""
    start=next(i for i,y in enumerate(ys) if y>1.365)
    end=next(i for i,y in enumerate(ys) if y>1.814)
    grid(rows[:start+1],'Paint',Z)
    grid(rows[end:],'Paint',Z)
    for i,j in [(0,ts.index(-.47)),(ts.index(-.25),ts.index(.25)),(ts.index(.47),len(ts)-1)]:
        grid([r[i:j+1] for r in rows[start:end+1]],'Paint',Z)
    y0,y1=ys[start],ys[end]
    ys=ys[start:end+1]
    xs=ts[ts.index(.25):ts.index(.47)+1]
    for s in SIDES:
        outline=([(t,y0) for t in xs[:-1]]+[(.47,y) for y in ys[:-1]]+
                 [(t,y1) for t in xs[:0:-1]]+[(.25,y) for y in ys[:0:-1]])
        def lip(t,y,progress,depth):
            u=(t-.36)/.11
            v=2*(y-y0)/(y1-y0)-1
            radius=(abs(u)**8+abs(v)**12)**(-.125)
            a=mix(t,.36+.11*u*radius*(.878-.064*v),progress)
            b=mix(y,mix(y0,y1,.5+.464*v*radius),progress)
            return Vec(body(b,s*a))+Vec((0,0,depth))
        rings=[ [lip(t,y,k,h) for t,y in outline] for k,h in
                 [(0,0),(.58,.0006),(.858,.0001),(1,-.003),(1.19,-.01),(1.28,-.046)] ]
        grid(rings[:4],'Paint',Z,loop=True)
        grid(rings[3:],'Carbon',Z,loop=True)
        grid([[Vec(body(y,s*t))+Vec((0,0,-.042)) for t in lin(.25,.47,10)] for y in lin(y0,y1,11)],'Grille',Z)
        for y in lin(y0+.057,y1-.084,5):
            radius=.095-.013*(y-y0)/(y1-y0)
            slat=[]
            for q,z in [(-.008,-.035),(.012,-.024),(.034,-.0015),(.044,.003),(.048,-.004),(.024,-.024)]:
                r=[]
                for t in lin(-1,1,10):
                    d=y+q-.011*t*t+.004*t
                    v=Vec(body(d,s*(.36+t*radius)))
                    v.z+=z+.0024*(1-t*t)
                    r.append(v)
                slat.append(r)
            grid(slat[:3],'Louver',Z)
            grid(slat[2:4],'Platinum',Z)
            grid(slat[3:],'Carbon',Z)

def shell():
    ribs=[.1,.20,.25,.272,.29,.315,.342,.37,.407,.47,.54,.575,.604,.643,.69,.72,.754,.79,.83,.87,.91,.945,.968,.98,.991,.998,1]
    ts=[-t for t in reversed(ribs)]+[0]+ribs
    rear_ys=[A+.004,A+.013,A+.026]+lin(A,-1.78,14)
    front_ys=lin(1.78,B,16)+[B-.026,B-.012,B-.004]
    middle_ys=lin(-1.,1.,36)
    ys=rear_ys+front_ys+middle_ys
    for axle in [-1.39,1.39]:
        ys.extend(axle-.39*cos(a) for a in lin(0,pi,30)[1:-1])
    # Cut the passenger compartment out of the monocoque. The painted sills
    # share vertices with the bonnet and the rear deck at the bulkheads.
    ys=sorted(ys)
    rear=next(i for i,y in enumerate(ys) if y> -1.686)
    front=next(i for i,y in enumerate(ys) if y>1.245)
    rows=[[body(y,t) for t in ts] for y in ys]
    grid(rows[:rear+1],'Paint',Z)
    extractors(rows[front:],ys[front:],ts)
    middle=rows[rear:front+1]
    grid([row[:ts.index(-.83)+1] for row in middle],'Paint',Z)
    grid([row[ts.index(.83):] for row in middle],'Paint',Z)
    for s in SIDES:
        # Continuous flared wheel openings and a recessed black liner.
        for axle in [-1.39,1.39]:
            angles=lin(0,pi,45)
            arc=[(axle-.39,.158),(axle-.39,.28)]+[(axle-.39*cos(a),.355+.39*sin(a)) for a in angles]+[(axle+.39,.28),(axle+.39,.158)]
            arches=[]
            for i,(y,z) in enumerate(arc):
                a=angles[min(max(i-2,0),len(angles)-1)]
                # Roll the return over the tire and feather the raised brow
                # into the rocker and bumper where it reaches the sill.
                f=.48+.52*smooth((z-.158)/.23)
                cut=[]
                for k,w in [(0,-.043),(0,.002),(.003,.011),(.009,.017),
                            (.019,.019),(.032,.017),(.051,.01),(.067,.002),(.078,-.004)]:
                    u=y-k*cos(a)*f
                    h=z+k*sin(a)
                    cut.append((side(u,h,s)[0]+s*min(w,w*f),u,h))
                arches.append(cut)
            grid(arches,'Paint',reverse=s>0)
            grid([[(s*.57,y,z),(side(y,z,s)[0]-s*.043,y,z)] for y,z in arc],'Grille',(0,0,-1))
            convex([(s*.57,y,z) for y,z in arc],'Grille',(s,0,0))
            rails(s,[(axle-.39*cos(a),.355+.39*sin(a)) for a in lin(0,pi,30)])
        for rows in (rear_ys,middle_ys,front_ys):
            rails(s,[(y,.158) for y in sorted(rows)],door=rows is middle_ys)
        # A rising press line over a hollow sill and a separate carbon flange.
        # The returning step hides the lip fasteners from above.
        top=[]
        sill=[]
        for y in lin(-1,1,34):
            h=.071*smooth((-y-.415)/.564)+.027*smooth((y-.59)/.398)
            flare=.024*smooth((abs(y)-.43)/.55)
            tuck=smooth((abs(y)-.901)/.092)
            top.append([(s*(width(y)+dx-tuck*.051),y,z+h*k) for dx,z,k in
                [(-.107,.303,1),(-.069,.269,.98),(-.041,.237,.935),(-.017,.211,.76),
                 (.009,.191,.62),(.017,.183,.56),(.015,.175,.54),(-.004,.163,.37),(-.038,.148,.32)]])
            sill.append([(s*(width(y)+dx+flare*k),y,z+h*b) for dx,z,k,b in
                [(-.041,.183,0,.46),(-.018,.159,.25,.4),(-.013,.143,.42,.26),(.009,.139,.7,.201),
                 (.043,.128,1,.133),(.048,.119,1,.115),(.045,.107,1,.107),(.027,.098,1,.084),(-.225,.1,0,0)]])
        grid(top,'Paint',(s,0,0))
        grid(sill,'Carbon',(s,0,0))
        tube([r[5] for r in sill],.0024,'Satin',5)
        for direction in SIDES:
            i=0 if direction<0 else -1
            convex(sill[i],'Carbon',(0,direction,0))
            convex(top[i],'Grille',(0,direction,0))
            # Close the rocker return on the wheel-well side.
            convex([(s*x,direction*1.002,z) for x,z in
                    [(.744,.133),(.976,.137),(.968,.318),(.764,.318)]],'Grille',(0,direction,0))
            # Return the outer valance into the wheel opening, with a
            # continuous black underskirt linking lip, rocker and diffuser.
            edge=[]
            for u in lin(0,1,20):
                q=direction*mix(1.78,2.30 if direction>0 else 2.31,u)
                x,q,z=side(q,.158,s)
                edge.append([(x+s*k,q,z+h) for k,h in [(-.034,.022),(.003,.004),(.01,-.018),(.009,-.038),(-.025,-.054),(-.24,-.058)]])
            grid(edge,'Carbon',(s,0,0))
            convex(edge[0],'Grille',(0,-direction,0))
        # Sculpted ducts ahead of the rear tire and a flush, inset door grille.
        def skin(y,z,depth=.005):
            p=Vec(side(y,z,s))
            p.x+=s*depth
            return p
        for y0,y1,z0,z1,mat,depth in [
            (-.994,-.851,.279,.669,'Carbon',.006),(-.979,-.867,.306,.646,'Mesh',.009),
            (.882,.995,.411,.739,'Carbon',.006),(.898,.982,.432,.712,'Mesh',.009),
        ]:
            rows=[]
            for v in lin(0,1,14):
                y2=y1-.075*(1-v)**1.4 if y0<0 else y1-.034*(1-v)**2
                z=mix(z0,z1,v)
                rows.append([skin(mix(y0,y2,t),z,depth) for t in lin(0,1,3)])
            grid(rows,mat,(s,0,0))
        for z in [.467,.529,.591,.653]:
            tube([skin(.89,z,.013),skin(.951+.041*(z-.467)/.186,z+.016,.013)],.006,'Satin',5)
        for z in [.379,.451,.524,.596]:
            tip=-.867-.075*(1-(z-.318)/.34)**1.4
            tube([skin(-.969,z,.013),skin(tip,z-.011,.013)],.005,'Satin',5)
        # Alcove, leading spine and rocker winglet.
        wing=[(-.984,.132),(-.974,.316),(-.961,.328),(-.842,.251),(-.594,.147)]
        extrude([(s*(width(y)+.036),y,z) for y,z in wing],(s*.016,0,0),'Carbon')
        tube([(s*(width(y)+.047),y,z) for y,z in wing],.004,'Satin',5,closed=True)
        for y,z in [(-.945,.279),(-.811,.176)]:
            disc((s*(width(y)+.051),y,z),(s,0,0),.006,.005,'Fastener',7)
        # Door gaps turn over the upper shoulder to meet the window trim.
        knots=[(-.823,body(-.823,1)[2]),(-.813,.792),(-.804,.61),(-.80,.47),
               (-.764,.375),(-.735,.337),(-.691,.320),(-.47,.302),(.225,.304),
               (.624,.32),(.737,.332),(.786,.364),(.803,.412),(.837,.691),(.850,body(.85,1)[2])]
        pts=[body(-.823,s*t) for t in lin(.83,1,6)[:-1]]
        for i in range(len(knots)-1):
            a,b=knots[i],knots[i+1]
            for t in lin(0,1,max(2,int((Vec(b)-Vec(a)).length/.027)))[:-1]:
                y=mix(a[0],b[0],t); z=mix(a[1],b[1],t)
                pts.append(skin(y,z,.002))
        pts+=[body(.85,s*t) for t in lin(1,.82,6)]
        tube(pts,.0023,'Gap',5)
        # Flush door handle with a shallow cup and a satin top blade.
        c=side(-.526,.754,s)
        ellipsoid(c,(.012,.092,.020),'Seal',16,6)
        ellipsoid((c[0]+s*.009,-.523,.756),(.009,.077,.012),'Satin',20,6)
        tube([skin(-.582,.76,.015),skin(-.536,.762,.017),skin(-.461,.76,.014)],.002,'Chrome',5)
        if s<0:
            boundary=rectpoints(.212,.149,.031,6)
            cap=[]
            for i,a in enumerate(boundary):
                b=boundary[(i+1)%len(boundary)]
                for t in lin(0,1,max(1,int((Vec(b)-Vec(a)).length/.014)))[:-1]:
                    cap.append(skin(-1.789+mix(a[0],b[0],t),.812+mix(a[1],b[1],t),.002))
            tube(cap,.0021,'Gap',5,closed=True)
        # Wraparound panel seams at both wheel arches.
        for a,b,c in [(-2.31,-1.666,.649),(2.3,1.755,.489)]:
            tube([skin(mix(a,b,t),c+.015*sin(pi*t),.002) for t in lin(0,1,24)],.0021,'Gap',5)
    block((0,0,.178),(1.21,4.308,.106),'Grille')
    for y,normal in [(A,BACK),(B,Y)]:
        rows=[]
        for v in list(reversed(RAILS))+[-.052]:
            row=[]
            for t in ts:
                _,q,z0=body(y,t)
                z=mix(.158,z0,v)
                x=abs(side(y,z,1)[0])*t
                u=abs(x)
                if y==A:
                    # Sweep the painted bumper around the recessed plate and
                    # form the muscle between it and each slanted corner vent.
                    valance=smooth((z-.285)/.118)*(1-smooth((z-.583)/.108))
                    center=(1-smooth((u-.273)/.131))*(1-smooth((abs(z-.492)-.091)/.076))
                    cheek=(1-smooth((u-.496)/.087))
                    rib=exp(-((u-.424-.23*(.55-z))/.069)**2)
                    bulge=.008+.009*exp(-((z-.94)/.037)**2)
                    bulge+=valance*(.007+cheek*(.034+.019*rib-.076*center))
                    bulge-=.032*(1-smooth((z-.13)/.18))
                else:
                    # Recess the painted valance behind the cooler and ducts.
                    throat=.553-.389*(z-.16)
                    duct=(1-smooth((u-throat)/.052))*(1-smooth((z-.45)/.061))
                    side_duct=smooth((u-.556)/.058)*(1-smooth((u-.793)/.071))
                    side_duct*=smooth((z-.119)/.061)*(1-smooth((z-.451)/.066))
                    bulge=.011+.022*exp(-((z-.519)/.057)**2)
                    bulge+=.037*exp(-((u-.555+.219*(z-.38))/.059)**2)*(1-smooth((z-.446)/.091))
                    bulge-=.187*duct+.121*side_duct
                    # Curl the lower return under the edge of the splitter.
                    bulge-=.052*(1-smooth((z-.128)/.067))
                    # Lead the front wing press lines into the center badge.
                    bulge+=.003*exp(-((z-.55-.252*u)/.056)**2)*(1-smooth((u-.23)/.12))
                bulge*=smooth((1-v)/.081)*(1-abs(t)**6)
                row.append((x,q+normal[1]*bulge,z))
            rows.append(row)
        grid(rows,'Paint',normal)

def rails(s,arc,door=False):
    rows=[]
    for y,h in arc:
        z1=body(y,1)[2]
        steps=RAILS
        if door:
            # Follow the pressed waistline with the topology. Pack the rows
            # around the tight return to keep long reflections continuous.
            lip=.43+.165*y-.157
            low,high=lip-.085,lip+.121
            steps=(lin(0,low,6)[:-1]+lin(low,high,14)[:-1]+
                   lin(high,.76,8)+RAILS[11:])
        rows.append([side(y,mix(h,z1,v),s) for v in steps])
    grid(rows,'Paint',(s,0,0))
ARCH=[(-1.81,1.024),(-1.69,1.068),(-1.28,1.215),(-.86,1.341),(-.55,1.384),(-.17,1.399),(.20,1.378),(.42,1.336),(.61,1.263),(1.27,.888),(1.34,.837)]
ROOF=[(-1.81,.676),(-1.4,.644),(-.83,.605),(-.51,.601),(.20,.596),(.54,.613),(1.31,.771)]
def roof(y,t):
    w=curve(y,ROOF)
    h=curve(y,ARCH)
    return (t*w,y,h-(.043*t*t+.009*t**8)*smooth((h-top(y))/.22))

def pillar(y,t,s):
    w,_,h=roof(y,1)
    base=body(y,.858)
    return (s*mix(w,base[0],t),y,mix(h,base[2]-.014,t)+.011*sin(t*pi))

def pilot():
    """Low-contrast helmet, suit and gloved hands for the driving camera."""
    x=.372
    profile=[(.926,.081,.075,-.062),(.947,.109,.144,-.054),(.957,.123,.156,-.052),
             (1.006,.133,.157,-.061),(1.083,.141,.145,-.078),(1.162,.129,.128,-.087),
             (1.206,.096,.097,-.089),(1.227,.055,.055,-.093),(1.233,.011,.011,-.093)]
    shell=[[(x+w*sin(a),y+d*cos(a),z) for a in lin(0,TAU,20)[:-1]] for z,w,d,y in profile]
    grid(shell,'Helmet',loop=True,reverse=True)
    convex(shell[-1],'Helmet',Z)
    visor=[[(x+w*sin(a),y+d*cos(a),z+b*sin(a)**2) for a in lin(-1.48,1.48,16)] for z,w,d,y,b in
          [(1.008,.137,.164,-.061,.041),(1.02,.141,.167,-.064,.035),(1.073,.147,.158,-.073,.016),
           (1.104,.144,.152,-.076,.004),(1.112,.14,.148,-.078,.001)]]
    grid(visor,'Visor',Y)
    tube(visor[0],.004,'Pilot',5)
    tube(visor[-1],.003,'Pilot',5)
    ellipsoid((x,-.101,.741),(.216,.134,.241),'Pilot',16,8)
    for s in SIDES:
        disc((x+s*.136,-.068,1.069),(s,0,0),.019,.009,'Visor',10)
        tube([(x+s*.151,-.115,.871),(x+s*.184,-.073,.835),
              (x+s*.217,.033,.758),(x+s*.175,.198,.827),
              (x+s*.149,.331,.911)],[.088,.079,.066,.051,.038],'Pilot',8)
        ellipsoid((x+s*.151,.336,.911),(.041,.043,.056),'Pilot',10,5)

def cabin():
    """Trimmed inner tub with two bolstered seats, wheel and instrument cowl."""
    block((0,-.02,.545),(1.55,2.65,.16),'Cabin')
    for s in SIDES:
        # Black upper door cards follow the painted shoulder.
        rows=[]
        for y in lin(-1.57,1.24,31):
            x,_,z=body(y,.83)
            rows.append([(s*(x+dx),y,z+h) for dx,h in [(.042,-.001),(-.019,-.004),(-.05,-.016),(-.063,-.061),(-.07,-.12),(-.112,-.31),(-.09,-.458)]])
        grid(rows,'Cabin',(-s,0,.2))
        tube([rows[i][2] for i in range(7,26)],.005,'CabinTrim',5)
        # High-backed sport bucket. The bolsters roll forward as the support
        # flares out at shoulder height. A stitched welt runs up either side.
        x0=s*.372
        stations=[(.487,.202,-.196,.13),(.615,.221,-.209,.143),(.836,.215,-.249,.108),
            (.931,.227,-.267,.087),(.985,.204,-.28,.066),(1.019,.168,-.285,.041),
            (1.035,.109,-.293,.057),(1.061,.102,-.301,.059),(1.088,.114,-.299,.064),
            (1.186,.111,-.307,.065),(1.21,.102,-.308,.06),(1.225,.077,-.305,.043),(1.229,.058,-.305,.02)]
        rows=[]
        for z,r,y,depth in stations:
            rim=[]
            for a in lin(0,TAU,16)[:-1]:
                u=cos(a);v=sin(a)
                base=y+.057*u*u*(1-smooth((z-.931)/.105))
                rim.append((x0+r*u*(1+.172*v*v),base+depth*v*(1+.445*u*u),z))
            rows.append(rim)
        grid(rows,'Seat',loop=True)
        convex(rows[-1],'Seat',Z)
        for sign in SIDES:
            # Twin harness slots and satin trim sit just below the headrest.
            slot=x0+sign*.074
            ellipsoid((slot,-.262,.976),(.046,.063,.018),'Cabin',12,5)
            tube([(slot+u,-.215,.976+v) for u,v in rectpoints(.085,.033,.012,3)],.004,'CabinTrim',5,closed=True)
            tube([row[2 if sign>0 else 6] for row in rows[:-1]],.0033,'Welt',5)
            tube([row[14 if sign>0 else 10] for row in rows[2:-1]],.0024,'Welt',5)
        ellipsoid((x0,-.12,.568),(.219,.29,.088),'Seat',14,5)
        tube([(x0-.04,-.243,1.141),(x0+.04,-.243,1.141)],.003,'CabinTrim',5)
    # Rear shelf and a satin edging strip on the fascia.
    grid([[(x,y,h-.034*x*x) for x in lin(-.82,.82,14)] for y,h in
          [(-1.7,1.008),(-1.537,1.008),(-1.26,1.002),(-1.113,.978),(-.927,.934),(-.599,.609)]],'Cabin',Z)
    dash=[]
    for x in lin(-.783,.783,24):
        dome=exp(-((x-.367)/.225)**4)
        dash.append([(x,y-.101*x*x,z-.049*x*x+b*dome) for y,z,b in
            [(.527,.577,0),(.491,.807,0),(.497,.847,.043),(.515,.881,.071),
            (.58,.892,.078),(.68,.887,.048),(.993,.875,0),(1.271,.862,0)]])
    grid(dash,'Cabin',Z)
    tube([row[3] for row in dash],.007,'CabinTrim',6)
    tube([row[2] for row in dash],.003,'Welt',5)
    # Padded instrument binnacle and a dark windshield cowl.
    grid([[Vec(roof(y,t))+Vec((0,0,-.004)) for t in lin(-1,1,16)] for y in lin(1.17,1.334,5)],'Cabin',Z)
    # Right-hand drive, three-spoke steering wheel with a centering stripe.
    def rim(a):
        return (.372+.178*cos(a),.313+.056*sin(a),.836+.165*sin(a))
    tube([rim(a) for a in lin(0,TAU,34)[:-1]],.018,'Seat',7,closed=True)
    tube([rim(a) for a in lin(1.49,1.65,3)],.019,'Welt',7)
    for angle in [0,pi,-.5*pi]:
        tube([(.372,.313,.836),rim(angle)],[.033,.014],'CabinTrim',6)
    ellipsoid((.372,.315,.836),(.071,.049,.064),'Cabin',14,6)
    for x in [.299,.444]:
        lathe((x,.474,.847),BACK,[(.056,0),(.052,.012),(.044,.01)],'CabinTrim',18)
    block((0,.032,.68),(.155,.681,.187),'Cabin')
    panel(0,.481,.812,.235,.118,.013,.035,'CabinTrim',n=3)
    panel(0,.477,.812,.218,.101,.009,.011,'Cabin',n=2)
    # Interior mirror, short arm and dark sun visors.
    tube([(0,.479,1.314),(0,.399,1.225)],.012,'Cabin',6)
    panel(0,.378,1.224,.249,.064,.018,.034,'Cabin',n=3)
    panel(0,.377,1.224,.232,.052,.014,.009,'CabinTrim',n=3)
    for s in SIDES:
        block((s*.342,.297,1.299),(.356,.192,.021),'Cabin')

def canopy():
    def glazing(rows,mat,normal,innerOffset):
        # A far-side pane holds a dim view of the glass beyond the seats.
        # Keep this facing inward to avoid a second full transparent pass.
        grid([[Vec(p)+Vec(innerOffset) for p in row] for row in rows],'WindowLiner',-Vec(normal))
        grid(rows,mat,normal)
    for a,b,mat,n in [(-1.81,-1.706,'Carbon',4),(-1.706,-.713,'Glass',19),(-.713,-.682,'Seal',2),(-.682,.381,'Paint',18),(.381,.417,'Seal',2),(.417,1.254,'Glass',16),(1.254,1.34,'Seal',4)]:
        rows=[[roof(y,t) for t in lin(-1,1,20)] for y in lin(a,b,n)]
        if mat=='Glass':
            glazing(rows,mat,Z,(0,0,-.006))
        else:
            grid(rows,mat,Z)
    for s in SIDES:
        # Open A and C pillars around a genuine window opening.
        def edge(t):
            v=clamp((t-.056)/.813)
            return (-1.81,-.593-.75*v+.09*v**6,.37+.665*v,1.34)
        ts=[0]+lin(.056,.869,10)+[1]
        for i,n in [(0,15),(1,27),(2,10)]:
            for rows in ([ts[:2],ts[-2:]] if i==1 else [ts]):
                grid([[pillar(y,t,s) for y in lin(edge(t)[i],edge(t)[i+1],n)] for t in rows],'Paint',(s,0,1))
        tube([roof(y,s) for y in lin(-1.725,1.28,53)],.007,'Seal',6)
        def sideglass(u,v):
            t=.056+.813*v
            y=mix(edge(t)[1],edge(t)[2],u)
            x,q,z=pillar(y,t,s)
            return (x+s*.003,q,z+.001)
        for a,b,mat,n in [(0,.349,'SideGlass',10),(.349,.381,'Seal',2),(.381,1,'SideGlass',16)]:
            rows=[[sideglass(u,v) for u in lin(a,b,n)] for v in lin(0,1,10)]
            if mat=='SideGlass':
                glazing(rows,mat,(s,0,.5),(-s*.006,0,0))
            else:
                grid(rows,mat,(s,0,.5))
        outline=([sideglass(u,0) for u in lin(0,1,24)[:-1]]+[sideglass(1,v) for v in lin(0,1,10)[:-1]]+
                 [sideglass(u,1) for u in lin(1,0,24)[:-1]]+[sideglass(0,v) for v in lin(1,0,10)[:-1]])
        tube(outline,.009,'Seal',6,closed=True)
        tube([sideglass(u,1) for u in lin(0,1,24)],.0037,'Satin',5)
        # Sculpted mirrors with stalk and tinted reflective face.
        tube([(s*.782,.66,.939),(s*.941,.646,.984),(s*1.004,.637,.994)],[.034,.023,.038],'Carbon')
        ellipsoid((s*1.022,.637,1.016),(.121,.09,.059),'Carbon')
        ellipsoid((s*1.022,.647,1.039),(.119,.085,.041),'Paint')
        ellipsoid((s*1.025,.578,1.009),(.09,.022,.043),'Alloy')
        tube([(s*.98,.728,1.024),(s*1.032,.731,1.024),(s*1.08,.717,1.024),(s*1.127,.68,1.021)],.0036,'Headlight',6)
    # The thin window heater is shaded analytically at screen resolution.
    # High stop lamp and shark fin.
    panel(0,-1.699,1.076,.563,.039,.015,.069,'Seal')
    panel(0,-1.703,1.077,.522,.017,.007,.013,'Brake')
    fin=[(-.584,.024,1.384),(-.56,.035,1.419),(-.548,.032,1.466),(-.535,.026,1.479),(-.515,.025,1.475),(-.417,.038,1.416),(-.389,.041,1.385)]
    grid([[(w*cos(t),y,h-(h-1.354)*(.5-.5*sin(t))) for t in lin(0,TAU,12)[:-1]] for y,w,h in fin],'Carbon',loop=True,reverse=True)

def emblem(y,z,scale,direction=1):
    """Two milled wings split by the Kairi vermilion stripe."""
    for sign in SIDES:
        q=sign*scale
        for coords in [
            [(.013,.044),(.103,.019),(.090,.012),(.016,.026)],
            [(.103,.019),(.027,-.039),(.009,-.038),(.075,.015)],
            [(.076,.008),(.034,.011),(.006,-.011),(.040,-.005)]
        ]:
            extrude([(q*x,y,z+u*scale) for x,u in coords],(0,direction*.009,0),'Badge')
    extrude([(x*scale,y-.004*direction,z+u*scale) for x,u in [(-.024,-.029),(-.008,-.029),(.024,.036),(.009,.036)]],(0,direction*.012,0),'Reflector')

def rear():
    warp=lambda x,z:.14*(abs(x)/.957)**5
    panel(0,-2.34,.82,1.88,.296,.117,.049,'Carbon',warp,8)
    panel(0,-2.348,.82,1.854,.272,.109,.024,'Lens',warp,8)
    for s in SIDES:
        # Each light guide has a continuous rounded outer lens over two
        # concentric LED rows. Fine prism grooves are filtered in the shader.
        for x,r in [(.519,.112),(.787,.118)]:
            first=len(P.verts)
            c=(s*x,-2.351,.82)
            def bezel(profile,mat,n=60):
                lathe(c,BACK,[(r-b,d) for b,d in profile],mat,n)
            bezel([(-.009,-.021),(-.009,.001),(-.006,.007),(-.002,.009),(.001,.007)],'Satin')
            bezel([(-.002,.002),(.001,.011),(.006,.011),(.007,.008)],'Reflector')
            bezel([(.002,.009),(.005,.015),(.013,.018),(.027,.019),(.039,.018),(.044,.012)],'Tail',68)
            bezel([(.044,.013),(.046,.015),(.049,.014),(.053,.008),(.062,.002)],'Lens',48)
            bezel([(.061,.002),(.064,.006),(.067,.007),(.069,.005)],'Satin',40)
            disc(c,BACK,r-.068,.005,'Optic',40)
            for v in P.verts[first:]:
                v.y+=warp(v.x,v.z)
        # Swept reflector and a duct with three vanes ahead of the mesh.
        vents=len(P.verts)
        panel(s*.748,-2.332,.469,.366,.231,.042,.046,'Carbon',warp,6)
        panel(s*.748,-2.335,.468,.341,.207,.030,.035,'Mesh',warp,5)
        for k in range(3):
            z=.408+k*.055
            panel(s*.745,-2.351,z,.321-k*.004,.018,.007,.024,'Carbon',warp)
            panel(s*.745,-2.354,z+.004,.31-k*.004,.006,.002,.012,'Satin',warp,2)
        panel(s*.746,-2.335,.608,.334,.032,.012,.032,'Seal',warp)
        panel(s*.746,-2.341,.608,.317,.021,.01,.016,'Reflector',warp)
        panel(s*.746,-2.344,.608,.287,.006,.002,.011,'Brake',warp,2)
        for v in P.verts[vents:]:
            old=abs(v.x)
            v.y+=.008*smooth((old-.67)/.19)
            v.x+=s*.095*clamp((.612-v.z)/.25)*clamp((.918-old)/.36)
            v.y+=warp(v.x,v.z)-warp(old,v.z)
            v.z+=.028*(old-.742)/.185
        # Titanium exhausts with a double rolled wall and a recessed bore.
        for x in [.588,.763]:
            c=(s*x,-2.365+warp(x,.225),.218)
            lathe(c,BACK,[(.068,-.157),(.079,-.038),(.079,.011),(.078,.016),(.074,.019),(.07,.019),(.066,.016),(.064,.006),(.064,-.021)],'Titanium',44)
            lathe(c,BACK,[(.064,.009),(.063,.01),(.061,.009),(.058,-.021)],'Grille',40)
            # The hidden cap follows the bumper warp so that the backing
            # mesh cannot project through the bore at oblique angles.
            i=len(P.verts)
            disc((c[0],-2.357,c[2]),BACK,.067,.003,'Gap',40)
            for v in P.verts[i:]:
                v.y+=min(warp(v.x,v.z),warp(x,0)+.013)
        # Fins extend below the valance and taper back into the flat floor.
        for x in [.155,.324,.463,.887]:
            y=-2.373+warp(x,0)
            pts=[(s*x,y,.23),(s*x,y-.033,.083),(s*x,y+.057,.069),(s*x,-1.95,.103),(s*x,-1.97,.177)]
            extrude(pts,(s*.017,0,0),'Carbon')
            tube([(s*(x+.008),y,.221),(s*(x+.008),y-.033,.083)],.006,'Satin',5)
    emblem(-2.362,.84,1.07)
    label('K A I R I',(-.025,-2.354,.735),.046,'Badge',1.19)
    label('R',(.108,-2.355,.736),.061,'Reflector',1,.27)
    # Rear diffuser cage: body-colored outer lip, matrix stop lamp, fins.
    tube([(x,-2.33-.012*exp(-((abs(x)-.418)/.11)**2)+warp(x,0),.656+.007*abs(x)**3) for x in lin(-.92,.92,48)],.0031,'Gap',6)
    panel(0,-2.344,.21,1.847,.256,.081,.094,'Carbon',warp,6)
    panel(0,-2.35,.221,1.752,.197,.078,.063,'Mesh',warp)
    panel(0,-2.356,.197,1.028,.223,.057,.069,'Carbon',warp,6)
    panel(0,-2.36,.228,.91,.114,.031,.049,'Mesh',warp)
    panel(0,-2.368,.222,.239,.106,.024,.025,'Seal')
    panel(0,-2.373,.222,.201,.075,.013,.016,'RearFog')
    # A pressed plate within the modeled bumper recess.
    panel(0,-2.303,.497,.544,.215,.024,.047,'Grille')
    panel(0,-2.313,.497,.517,.198,.018,.019,'Satin')
    panel(0,-2.318,.497,.499,.18,.014,.012,'Plate')
    label('NIGHTRUN',(0,-2.321,.487),.087,'Ink',1.01,.12)
    label('KAIYO  330',(0,-2.321,.553),.025,'Ink',1.25)
    for s in SIDES:
        for z in [.431,.56]:
            disc((s*.22,-2.318,z),BACK,.007,.004,'Fastener',10)
        panel(s*.132,-2.323,.599,.061,.007,.003,.012,'Plate',n=2)
        # Trunk shut line around the deck and up to the rear glass.
        x,y,z=body(A,s*.754)
        tube([(x,y-.022,.956),(x,y-.003,z-.014)]+[body(mix(A,-1.694,t),s*(.754-.085*t)) for t in lin(0,1,20)],.003,'Gap',6)
    # Swept GT airfoil on cross-braced cast uprights with bolted endplates.
    for s in SIDES:
        for pts in [[(-2.167,1.035),(-2.042,1.036),(-2.146,1.257),(-2.207,1.257)],[(-1.953,1.042),(-1.89,1.033),(-2.031,1.231),(-2.075,1.221)],[(-2.067,1.099),(-1.931,1.083),(-1.933,1.102),(-2.087,1.151)]]:
            extrude([(s*.599,y,z) for y,z in pts],(s*.027,0,0),'Carbon')
            tube([(s*.626,y,z) for y,z in pts],.0035,'Satin',5,closed=True)
        block((s*.612,-2.039,1.039),(.079,.333,.04),'Satin')
        for y in [-2.19,-1.889]:
            disc((s*.611,y,1.059),Z,.009,.006,'Fastener',8)
        tip=[(-2.302,1.321),(-2.292,1.344),(-2.275,1.352),(-1.992,1.298),(-1.941,1.238),(-1.934,1.219),(-2.011,1.184),(-2.255,1.205)]
        extrude([(s*1.001,y,z) for y,z in tip],(s*.017,0,0),'Spoiler')
        tube([(s*1.009,y,z) for y,z in tip],.006,'Satin',6,closed=True)
        for y,z in [(-2.251,1.299),(-2.037,1.248)]:
            disc((s*1.018,y,z),(s,0,0),.008,.003,'Fastener',8)
    wingsec=[(-2.269,1.305),(-2.266,1.313),(-2.261,1.316),(-2.24,1.313),(-2.215,1.295),(-2.093,1.27),(-2.01,1.266),(-1.976,1.26),(-1.969,1.245),(-1.986,1.234),(-2.028,1.231),(-2.159,1.245),(-2.255,1.282)]
    grid([[(x,y-.02*x*x,z-.022*(1-x*x)) for y,z in wingsec] for x in lin(-1.006,1.006,28)],'Spoiler',loop=True,reverse=True)
    tube([(x,-2.269-.02*x*x,1.303-.022*(1-x*x)) for x in lin(-1.001,1.001,28)],.0055,'Satin',6)

def honeycomb(p,outline):
    """Open punched cells, clipped in the bumper plane. Both the front web
    and the dark return on each hole have thickness and parallax."""
    bounds=[]
    for i,(x,z) in enumerate(outline):
        x1,z1=outline[(i+1)%len(outline)]
        n=Vec((z-z1,x1-x,0)).normalized()
        bounds.append((n,n.x*x+n.y*z-.002))
    def clip(points):
        for normal,bound in bounds:
            result=[]
            first=points[-1]
            d=first.dot(normal)-bound
            for second in points:
                e=second.dot(normal)-bound
                if (d>0)!=(e>0):
                    result.append(first.lerp(second,d/(d-e)))
                if e>0:
                    result.append(second)
                first,d=second,e
            if len(result)<3: return []
            points=result
        return points
    radius=.031
    height=.0227
    for j in range(-12,13):
        x=j*1.5*radius
        for k in range(-5,6):
            z=.305+(k+.5*(j%2))*sqrt(3)*height
            if z<.135 or z>.477 or abs(x)>.569-.386*(z-.156): continue
            def loop(scale,d):
                return [Vec((x+scale*radius*cos(a),z+scale*height*sin(a),d))
                        for a in lin(0,TAU,6)[:-1]]
            outer=loop(1,-.025)
            opening=loop(.84,-.024)
            return_edge=loop(.816,-.0335)
            whole=all(n.x*x+n.y*z>b+radius for n,b in bounds)
            for a,b,mat in [(outer,opening,'Web'),(opening,return_edge,'Cell')]:
                for i in range(6):
                    poly=[a[i-1],a[i],b[i],b[i-1]]
                    if not whole:
                        poly=clip(poly)
                    if len(poly)<3: continue
                    # The angular walls face the interior of the aperture.
                    d=Vec((x-a[i].x,0,z-a[i].y))
                    convex([p(u,v,t) for u,v,t in poly],mat,Y if mat=='Web' else d)

def intake(p):
    """Curved, undercut carbon surround, front mesh and separate intercooler."""
    # Traverse the rounded trapezoid counterclockwise in XZ.
    right=[(.13,.155),(.27,.155),(.4,.155),(.498,.155),(.517,.157),
           (.531,.163),(.538,.171),(.539,.183),(.536,.198),(.45,.406),
           (.44,.424),(.426,.438),(.405,.447),(.379,.451),(.289,.453),(.143,.454)]
    outline=right+[(-x,z) for x,z in reversed(right)]
    normals=[]
    for i,q in enumerate(outline):
        t=Vec(q)-Vec(outline[i-1])
        u=Vec(outline[(i+1)%len(outline)])-Vec(q)
        delta=(t.normalized()+u.normalized()).normalized()
        normals.append((delta.y,-delta.x))
    def ring(offset,d):
        return [p(x+offset*dx,z+offset*dz,d) for (x,z),(dx,dz) in zip(outline,normals)]
    def section(rows,mat):
        grid([ring(w,d) for w,d in rows],mat,loop=True,reverse=True)
    # The top shoulder rolls into the throat and drags the street highlights
    # around the corners. A narrow machined edge catches glancing light.
    section([(.048,-.078),(.044,-.033),(.038,-.012),(.03,.001)],'Paint')
    section([(.03,.001),(.022,.011),(.013,.013),(.009,.012)],'Carbon')
    section([(.009,.012),(.004,.01),(.001,.006)],'Platinum')
    section([(.001,.006),(-.002,-.002),(-.004,-.016),(-.004,-.04)],'Carbon')
    section([(-.004,-.04),(-.011,-.129),(-.014,-.154)],'Duct')
    convex([(x,2.198,z) for x,z in outline],'Duct',Y)
    honeycomb(p,outline)
    # Aluminum end tanks, crimped upper and lower rails, deep fluted face.
    block((0,2.213,.252),(.787,.035,.168),'Duct')
    for s in SIDES:
        block((s*.379,2.227,.251),(.038,.033,.17),'Cooler')
        for x in (.096,.277):
            block((s*x,2.242,.25),(.009,.011,.155),'Duct')
        tube([(s*.383,2.223,.244),(s*.428,2.213,.243),(s*.477,2.172,.212)],.032,'Satin',10)
    for z in [.173,.33]:
        tube([(-.397,2.237,z),(.397,2.237,z)],.007,'Cooler',7)
    for k in range(11):
        z=.18+k*.0141
        rows=[[(x,2.229+d,z+h) for x in [-.365,.365]] for h,d in
              [(-.006,0),(-.002,.01),(.001,.011),(.004,.009),(.007,0)]]
        grid(rows,'Cooler',Y,smooth=False)
    block((0,2.207,.392),(.835,.026,.034),'Duct')
    # Offset enamel recognition plaque on a stepped satin base.
    count=len(P.verts)
    panel(.292,-2.33,.39,.127,.062,.012,.026,'Platinum',n=3)
    panel(.292,-2.333,.39,.12,.055,.009,.012,'Grille',n=3)
    label('R',(.281,-2.336,.39),.06,'Reflector',1,.27)
    for x in [.318,.329]:
        extrude([(x+u,-2.336,.39+v) for u,v in
                 [(-.008,-.014),(-.002,-.014),(.008,.014),(.002,.014)]],(0,.006,0),'Badge')
    for v in P.verts[count:]:
        v.x=-v.x
        v.y=-v.y-.225*(abs(v.x)/.891)**5

def corner_duct(p,s):
    """Deep brake cooling duct with a rolled shoulder and staggered blades."""
    def face(u,v,d):
        x=.718+u+.14*v
        z=.333+v+.132*u+.796*v*u
        return p(s*x,z,d-.017-.024*smooth((x-.697)/.103))
    def ring(w,d):
        return [face(u,v,d) for u,v in rectpoints(.185+2*w,.229+2*w,.024+w,4)]
    def section(rows,mat):
        grid([ring(w,d) for w,d in rows],mat,loop=True,reverse=s>0)
    section([(.041,-.092),(.036,-.043),(.029,-.016),(.024,-.005)],'Paint')
    section([(.024,-.005),(.021,.003),(.016,.008),(.009,.009)],'Carbon')
    section([(.009,.009),(.005,.008),(.002,.004)],'Platinum')
    section([(.002,.004),(-.002,-.009),(-.006,-.023),(-.009,-.066)],'Duct')
    grid([[face(u,v,-.064) for u in lin(-.085,.085,8)] for v in lin(-.106,.106,5)],'Mesh',Y)
    for j in range(3):
        z=-.063+j*.063
        def slat(d,q):
            return [face(u,z+q-.006*(u/.093)**2,d-.007*(u/.093)**2) for u in lin(-.093,.093,8)]
        grid([slat(-.066,-.018),slat(-.019,-.012),slat(-.004,-.006)],'Carbon',Y)
        grid([slat(-.004,-.006),slat(-.002,.001),slat(-.005,.004)],'Platinum',Y)
        grid([slat(-.005,.004),slat(-.026,.009),slat(-.064,.012)],'Carbon',Z)

def nose():
    def p(x,z,d=0):
        return (x,2.345-.225*(abs(x)/.891)**5-.033*smooth((abs(x)-.45)/.408)*smooth((z-.604)/.105)+d,z)
    for s in SIDES:
        # A common swept surface keeps lens, bezel, LED trim and reflectors
        # aligned as they turn into the fender. Positive d is forward.
        def lamp(x,z,d):
            return p(s*x,z,.007-.004*smooth((x-.71)/.12)+d)
        # The light blade wraps behind the outer projector. A tapered inner
        # return and a longer upper lid follow the crease in the bonnet.
        upper=[(.319,.615),(.323,.632),(.333,.642),(.349,.648),(.41,.655),
               (.51,.661),(.604,.672),(.735,.699),(.814,.708),(.85,.709),
               (.866,.705),(.872,.698)]
        lower=[(.319,.615),(.332,.579),(.351,.551),(.374,.542),(.41,.541),
               (.52,.551),(.622,.567),(.727,.589),(.781,.604),(.814,.624),
               (.855,.671),(.872,.698)]
        perimeter=[.319,.321,.325,.332,.339,.347,.357,.37,.386,.41,.449,.499,
                   .543,.585,.626,.673,.713,.753,.781,.802,.818,.836,.85,.861,.869,.872]
        def outline(w,d):
            points=[]
            for x in perimeter:
                t=(x-.319)/.553
                a=x+w*(1.-2*t)
                h=curve(x,upper)
                l=curve(x,lower)
                z=.5*(h+l)+w*(.69-.9*t)
                r=.5*(h-l)*(1.-w/.059)
                lip=min(0,d)*.76*smooth((h-l)/.068)
                points.append([lamp(a,z-r,d),lamp(a,z+r+lip,d)])
            return points
        def rim(steps,mat):
            rows=[outline(w,d) for w,d in steps]
            grid([[p[0] for p in row[:-1]]+[p[1] for p in reversed(row[1:])] for row in rows],mat,loop=True,reverse=s>0)
        rim([(0,-.075),(0,-.009),(.003,-.002),(.007,.001)],'Carbon')
        rim([(.007,.001),(.009,.0024),(.011,.002)],'Platinum')
        rim([(.011,.002),(.015,.004)],'Lens')
        grid(outline(.015,.004),'Lens',Y)
        # A continuous light guide sweeps up into a spear at the fender.
        pts=[(x,curve(x,lower)+.015) for x in lin(.703,.389,15)]
        pts.extend([(.372,.558),(.361,.565),(.353,.577),(.341,.607),
                    (.34,.619),(.344,.626),(.352,.631)])
        pts.extend([(x,curve(x,upper)-.016) for x in lin(.364,.846,23)])
        tube([lamp(x,z,.011) for x,z in pts],
             [.0048+.0019*smooth((i-14)/8)*smooth((len(pts)-1-i)/3) for i in range(len(pts))],'Headlight',7)
        tube([lamp(x,z,.011) for x,z in [(.793,.633),(.809,.648),(.823,.669)]],
             [.0035,.0058,.005],'Marker',6)
        for x,z,r in [(.483,.603,.0325),(.608,.619,.034),(.73,.642,.03)]:
            c=lamp(x,z,.006)
            first=len(P.verts)
            lathe(c,Y,[(r,-.009),(r,.005),(r-.003,.009),(r-.007,.009),(r-.009,.006)],'Satin',26)
            disc(c,Y,r-.006,.009,'Lens')
            lathe(c,Y,[(r-.009,.009),(r-.011,.013),(r-.015,.013),(.015,.011)],'Projector',26)
            disc(c,Y,.013,.015,'Headlight')
            for v in P.verts[first:]:
                v.y+=lamp(abs(v.x),v.z,0)[1]-lamp(x,z,0)[1]
        corner_duct(p,s)
        # Narrow pressed lines along the hood.
        for t in [.634,.915]:
            tube([Vec(body(y,s*t))+Vec((0,0,.0014)) for y in lin(1.164,2.286,42)],.0021,'Gap',5)
    intake(p)
    # A continuous rolled edge connects the front lip to the fairings with a
    # broad corner radius instead of a rectangular flat plate behind the lip.
    bend=[(.95,1.847),(.946,1.936),(.935,2.015),(.916,2.072),(.884,2.124),(.845,2.164),(.795,2.201)]
    edge=[(-x,y) for x,y in bend]+[(x,2.35-.158*(abs(x)/.79)**3.83) for x in lin(-.765,.765,36)]+bend[::-1]
    lip=[]
    for i,(x,y) in enumerate(edge):
        delta=Vec(edge[min(i+1,len(edge)-1)])-Vec(edge[max(0,i-1)])
        n=Vec((-delta.y,delta.x)).normalized()
        lip.append([(x+n.x*d,y+n.y*d,z-.012*smooth((abs(x)-.5)/.35)) for d,z in
            [(-.125,.165),(-.033,.157),(-.019,.137),(-.008,.129),(.022,.124),(.035,.118),
             (.041,.106),(.04,.095),(.028,.084),(-.008,.082),(-.133,.083)]])
    grid(lip,'Carbon',Y)
    tube([r[6] for r in lip],.0024,'Satin',5)
    convex(lip[0],'Carbon',BACK)
    convex(lip[-1],'Carbon',BACK)
    emblem(2.349,.548,.76,-1)

def wheel(s,axle):
    """Forged Y spokes, cross-drilled floating disc and fixed six-pot brake."""
    center=Vec((s*.865,axle,.355))
    axis=Vec((s,0,0))
    def ring(profile,mat,n=56):
        lathe(center,axis,profile,mat,n)
    ring([(.244,-.103),(.279,-.144),(.316,-.149),(.341,-.14),(.354,-.117),
          (.355,-.083),(.355,.083),(.354,.118),(.348,.132),(.338,.142),
          (.322,.148),(.3,.151),(.284,.15),(.273,.147),(.267,.142),(.245,.132),(.244,-.11)],'Rubber',64)
    ring([(.282,.149),(.28,.152),(.275,.151),(.272,.147)],'Rubber')
    ring([(.267,-.11),(.267,.134),(.265,.149),(.262,.152),(.253,.152),(.249,.149),(.245,.139),(.245,-.099)],'Rim',64)
    ring([(.264,.149),(.262,.153),(.258,.153),(.256,.15)],'Chrome',64)
    ring([(.246,.122),(.244,.126),(.241,.125),(.241,.121)],'Rim')
    disc(center-axis*.09,axis,.244,.101,'Grille',40)
    ring([(.211,.018),(.211,.035),(.208,.039),(.101,.039),(.099,.043)],'Rotor',60)
    disc(center+axis*.033,axis,.1,.018,'Grille',36)
    ring([(.104,.035),(.100,.044),(.095,.045),(.092,.044)],'Rim',40)
    # The brake shares the wheel draw call but stays fixed to the upright.
    def circle(r,a,q):
        return center+Vec((s*q,-r*cos(a),r*sin(a)))
    span=.55 if axle>0 else .465
    angles=lin(-span,span,12)
    grid([[circle(r-.015*(a/span)**6,a*(1-.04*max(0,(q-.068)/.015)),q) for a in angles]
        for r,q in [(.216,.018),(.222,.041),(.221,.066),(.211,.078),(.184,.083),(.151,.08),(.14,.067),(.14,.041)]],'Caliper',(-1,0,0) if s<0 else X)
    for a in [-span,span]:
        convex([circle(r-.015,a,q) for r,q in [(.216,.018),(.222,.041),(.221,.066),(.211,.078),(.184,.083),(.151,.08),(.14,.067),(.14,.041)]],'Caliper',(0,0,a))
    for a in [-.34,0,.34]:
        disc(circle(.186,a,.076),axis,.024,.009,'Caliper',12)
    for i in range(5):
        a=i*TAU/5
        def spoke(r,phi,q):
            return center+Vec((s*q,r*cos(a+phi),r*sin(a+phi)))
        for sign in SIDES:
            rows=[]
            for r,u,b,q in [(.052,.228,.242,.115),(.085,.188,.19,.126),(.112,.159,.155,.137),(.169,.208,.093,.151),(.219,.258,.061,.149),(.244,.283,.061,.143),(.252,.29,.071,.137)]:
                # A milled taper leaves a narrow highlight on the crown.
                rows.append([spoke(r,sign*(u+b*k),q+h) for k,h in [(-1,-.032),(-1,-.008),(-.77,-.002),(-.21,.002),(.50,.001),(.94,-.004),(1,-.011),(1,-.032)]])
            grid(rows,'Spoke',axis)
            grid([[row[-1],row[0]] for row in rows],'Spoke',-axis)
        lug=spoke(.046,.63,.132)
        disc(lug-axis*.012,axis,.012,.016,'Grille',12)
        disc(lug,axis,.008,.008,'Fastener',6)
    # Transparent at rest. At speed this annulus carries the integrated
    # angular coverage of the spokes over the camera exposure.
    ring([(.246,.155),(.025,.155)],'RotorBlur',48)
    ring([(.069,.044),(.074,.099),(.071,.12),(.06,.132),(.032,.132),(.025,.123)],'Rim',32)
    ring([(.03,.129),(.028,.135),(.025,.135),(.024,.13)],'Chrome',28)
    disc(center+axis*.12,axis,.024,.016,'Carbon')
    for sign in SIDES:
        extrude([center+Vec((s*.137,sign*y,z)) for y,z in [(.002,.011),(.018,.004),(.002,-.01),(.01,.002)]],axis*.002,'Badge')

def bake_ambient(ob):
    """Bake filtered, contact-scale occlusion into a scalar glTF attribute.

    The wheels use their own BVH so ambient shadow does not orbit with the
    chassis. A wider tire-to-fender shadow is added relative to world up.
    """
    data=ob.data
    tree=BVHTree.FromPolygons([v.co for v in data.vertices],[p.vertices[:] for p in data.polygons])
    steps=24
    samples=[]
    for i in range(steps):
        r=sqrt((i+.5)/steps)
        phi=i*2.3999632297
        samples.append(Vec((r*cos(phi),r*sin(phi),sqrt(1-r*r))))
    distance=.24 if ob.name=='Kairi R' else .083
    values=[]
    for v in data.vertices:
        norm=v.normal
        if norm.length<.2:
            values.append(1.)
            continue
        rot=norm.to_track_quat('Z','Y')
        p=v.co+.0016*norm
        total=0.
        for sample in samples:
            hit=tree.ray_cast(p,rot@sample,distance)[3]
            if hit is not None:
                total+=1-hit/distance
        values.append(max(.22,1.-1.14*total/steps))
    edges=[e.vertices[:] for e in data.edges]
    for _ in range(2):
        weights=[3]*len(values)
        acc=[3*a for a in values]
        for i,j in edges:
            acc[i]+=values[j];acc[j]+=values[i]
            weights[i]+=1;weights[j]+=1
        values=[v/n for v,n in zip(acc,weights)]
    data.attributes.new(name='_AO',type='FLOAT',domain='POINT').data.foreach_set('value',values)
    data.update()

P=Part('Kairi R')
shell()
cabin()
pilot()
canopy()
rear()
nose()
P.build()
for s,side_name in [(-1,'L'),(1,'R')]:
    for axle,axle_name in [(-1.39,'R'),(1.39,'F')]:
        P=Part('Wheel'+axle_name+side_name,(s*.865,axle,.355))
        wheel(s,axle)
        P.build()

for ob in scene.objects:
    bake_ambient(ob)
    print(ob.name, len(ob.data.vertices), len(ob.data.polygons), ob.dimensions[:])
(ROOT/'sources').mkdir(parents=True,exist_ok=True)
(ROOT/'public'/'models').mkdir(parents=True,exist_ok=True)
# Keep the editable source framed on the car and lit for material inspection.
for area in bpy.context.screen.areas:
    if area.type!='VIEW_3D':
        continue
    view=area.spaces.active
    view.overlay.show_overlays=False
    view.region_3d.view_location=(0,0,.73)
    view.region_3d.view_distance=6.6
    view.region_3d.view_rotation=Vec((-4.2,7.3,-1.85)).to_track_quat('-Z','Y')
    view.shading.type='MATERIAL'
    view.shading.studio_light='studio.exr'
    view.shading.studiolight_background_alpha=0
    view.shading.studiolight_rotate_z=1.2
def export_model(name):
    bpy.ops.export_scene.gltf(
        filepath=str(ROOT/'public'/'models'/name),export_format='GLB',
        export_attributes=True,export_animations=False,export_yup=True,
        export_cameras=False,export_lights=False,
        export_copyright='NIGHTRUN | Original Kairi R model')

bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'sources'/'coupe.blend'),compress=True)
export_model('coupe.glb')

# Mirror reflections and distant opponents do not require submillimeter
# hardware. Reduce the same mesh after baking, preserving transforms and AO.
def reduced_geometry(ob):
    old=ob.data
    if ob.name=='Kairi R':
        # The black intake backing is enough at mirror resolution. Removing
        # thin perforations first preserves more of the silhouette at this LOD.
        omit={i for i,m in enumerate(old.materials) if m.name in ('Web','Cell','Cooler')}
        mesh=bmesh.new()
        mesh.from_mesh(old)
        bmesh.ops.delete(mesh,geom=[f for f in mesh.faces if f.material_index in omit],context='FACES')
        mesh.to_mesh(old)
        mesh.free()
    modifier=ob.modifiers.new(name='Reflection mesh',type='DECIMATE')
    modifier.ratio=.205 if ob.name=='Kairi R' else .145
    modifier.use_collapse_triangulate=True
    graph=bpy.context.evaluated_depsgraph_get()
    reduced=bpy.data.meshes.new_from_object(ob.evaluated_get(graph))
    ob.modifiers.remove(modifier)
    ob.data=reduced
    bpy.data.meshes.remove(old)
    ob.data.name=ob.name
    print('LOD',ob.name,len(ob.data.vertices),len(ob.data.polygons))

for ob in scene.objects:
    reduced_geometry(ob)
export_model('coupe-low.glb')
