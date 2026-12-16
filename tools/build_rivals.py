"""Blender kit for the two NIGHTRUN circuit cars, in metres. +Y is forward.

Run blender -b --factory-startup --python-exit-code 1 --python tools/build_rivals.py.
The body station curves drive both levels of detail. Each model uses just one
mesh, including the wheels, optics and interior. Decals are applied in-game.
"""
from math import cos, sin, pi, sqrt, exp
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
bpy.context.scene.unit_settings.system = 'METRIC'

palette = dict(
    Crimson=0xff2d50, Azure=0x14b7fe, Carbon=0x1b202d, Dark=0x090d14, Gap=0x191b28,
    Steel=0x8490ab, Bright=0xc0cfed, Intake=0x151c25, Accent=0xffb640, White=0xeef3ff,
    Lens=0x590718, Running=0xff112c, Brake=0xff1731, Day=0xd7f1ff, Projector=0xf2ffff,
    Copper=0xe56210, Tag=0xe0dbe7, Cabin=0x141929, Cage=0xff824a, Helmet=0x687393, Visor=0x0b1325,
    Glass=0x132136, SideGlass=0x151e32, Caliper=0xe73821, Tyre=0x111621, Rotor=0x5b6572,
    Barrel=0x222636, Polish=0xa6b1c8, Spoke=0xb9c0d3, Nut=0xc0c4d1, Hub=0x151922,
    Spinner=0x555c72, Accessory=0x161921,
)
materials = {}
for key, rgb in palette.items():
    m = bpy.data.materials.new(key)
    m.diffuse_color = (*[((rgb >> j & 255) / 255.)**2.2 for j in (16, 8, 0)], 1)
    if key in ('Steel', 'Polish', 'Spoke', 'Bright', 'Azure', 'Crimson'):
        m.metallic = .54
        m.roughness = .19
    materials[key] = m

X, Y, Z = Vector((1,0,0)), Vector((0,1,0)), Vector((0,0,1))
tau = 2*pi

def mix(a,b,t):
    return a+(b-a)*t

def ramp(t):
    t=max(0,min(1,t))
    return t*t*(3-2*t)

def fractions(n):
    return [i/n for i in range(n+1)]

def sample(a,b,n):
    return [mix(a,b,t) for t in fractions(n)]

def gauss(t):
    return exp(-t*t)

class Model:
    """A small patch modeller. Shared vertices make each loft fair, distinct
    seams retain the hard highlights on pressed shut lines and forged rims."""
    def __init__(self):
        self.points=[]
        self.faces=[]
        self.mats=[]

    def face(self,ids,mat,out=None,smooth=True):
        if out is not None:
            a,b,c=(self.points[i] for i in ids[:3])
            if (b-a).cross(c-a).dot(out)<0:
                ids=ids[::-1]
        self.faces.append(ids)
        self.mats.append((mat,smooth))

    def patch(self,mat,rows,out=None,smooth=True):
        start=len(self.points)
        n=len(rows[0])
        for row in rows:
            assert len(row)==n
            self.points.extend(Vector(p) for p in row)
        for i in range(len(rows)-1):
            for j in range(n-1):
                k=start+i*n+j
                self.face((k,k+1,k+n+1,k+n),mat(i,j) if callable(mat) else mat,out,smooth)

    def poly(self,mat,pts,out):
        k=len(self.points)
        self.points.extend(Vector(p) for p in pts)
        self.face(tuple(range(k,k+len(pts))),mat,out,False)

    def plate(self,mat,pts,offset):
        d=Vector(offset)
        a=list(map(Vector,pts))
        b=[p+d for p in a]
        self.poly(mat,a,-d)
        self.poly(mat,b,d)
        self.patch(mat,[a+[a[0]],b+[b[0]]],smooth=False)

    def box(self,mat,x,y,z,w,d,h):
        self.plate(mat,[(x+i*w/2,y+j*d/2,z-h*.5) for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]],(0,0,h))

    def tube(self,mat,a,b,r,n=6,cap=False):
        a,b=Vector(a),Vector(b)
        axis=(b-a).normalized()
        v=axis.cross(Z if abs(axis.z)<.88 else X).normalized()*r
        u=axis.cross(v)
        ring=[cos(t*tau)*v+sin(t*tau)*u for t in fractions(n)]
        self.patch(mat,[[c+p for p in ring] for c in (a,b)])
        if cap:
            self.poly(mat,[a+p for p in ring[:-1]],-axis)
            self.poly(mat,[b+p for p in ring[:-1]],axis)

    def bulb(self,mat,center,size,n=12):
        c=Vector(center)
        self.patch(mat,[[c+Vector((size[0]*cos(a)*cos(t),size[1]*cos(a)*sin(t),size[2]*sin(a)))
                         for t in sample(0,tau,n)] for a in sample(-1.565,1.565,6)])

    def finish(self,name):
        mesh=bpy.data.meshes.new(name)
        mesh.from_pydata(self.points,[],self.faces)
        surfaces=list(dict.fromkeys(mat for mat,_ in self.mats))
        for key in surfaces:
            mesh.materials.append(materials[key])
        for face,(mat,smooth) in zip(mesh.polygons,self.mats):
            face.material_index=surfaces.index(mat)
            face.use_smooth=smooth
        assert not mesh.validate()
        ob=bpy.data.objects.new(name,mesh)
        bpy.context.collection.objects.link(ob)
        bpy.context.view_layer.objects.active=ob
        mirror=ob.modifiers.new('Body symmetry','MIRROR')
        mirror.merge_threshold=.00008
        bpy.ops.object.modifier_apply(modifier=mirror.name)
        if 'Helmet' in surfaces:
            # Mirror the coachwork but keep just one driver, aerial and wiper.
            bm=bmesh.new()
            bm.from_mesh(ob.data)
            unique={i for i,k in enumerate(surfaces) if k in ('Helmet','Visor','Accessory')}
            copies=[v for v in bm.verts if v.co.x<0 and all(f.material_index in unique for f in v.link_faces)]
            bmesh.ops.delete(bm,geom=copies,context='VERTS')
            bm.to_mesh(ob.data)
            bm.free()
            ob.data.update()
        ob.data.calc_loop_triangles()
        print(name,len(ob.data.loop_triangles),'triangles')
        return ob

class Racer(Model):
    def __init__(self,hatch,far):
        super().__init__()
        self.hatch=hatch
        self.far=far
        self.paint='Azure' if hatch else 'Crimson'
        # Axles and the side-window envelope are individual to each chassis.
        if hatch:
            self.front,self.rear,self.radius=1.277,-1.285,.341
            self.nose,self.tail=1.777,-1.814
            self.back,self.roofback,self.rooffront,self.wind=-1.79,-1.403,.351,1.152
            self.roof,self.base,self.hip,self.width=1.497,.912,.835,.971
            self.glass,self.railwidth=.807,.648
        else:
            self.front,self.rear,self.radius=1.422,-1.367,.357
            self.nose,self.tail=1.994,-1.954
            self.back,self.roofback,self.rooffront,self.wind=-1.78,-.997,-.106,.722
            self.roof,self.base,self.hip,self.width=1.243,.842,.776,1.002
            self.glass,self.railwidth=.79,.591
        self.sill=.122 if hatch else .097
        self.gap=self.radius+.033
        self.samples=[0,.51,.806,.953,1] if far else [0,.14,.28,.38,.467,.531,.592,.661,.726,.803,.86,.916,.957,.984,1]
        self.skin()
        self.cabin()
        for side in (-1,1):
            self.deck(side)
        self.optics()
        self.aero()
        for axle in (self.front,self.rear):
            self.wheel(axle)

    def flare(self,y):
        return max(gauss((y-self.front)/.56),gauss((y-self.rear)/.59))

    def lip(self,y):
        f=ramp((y-1.6)/.45)
        return self.hip+.049*self.flare(y)+.02*ramp(-y/1.5)-(.081 if self.hatch else .131)*f

    def wide(self,y):
        return self.width-.049*(1-self.flare(y))-.026*ramp((abs(y)-1.6)/.41)

    def flank(self,y,z):
        u=max(0.,min(1.,(z-self.sill)/(self.lip(y)-self.sill)))
        waiver=(1.-self.flare(y))**1.5
        mid=gauss(y/1.13)**2
        hollow=.4+.18*y
        pinch=mid*(.19+.81*ramp(abs(y)/.72))*((.029 if self.hatch else .046)*gauss((u-hollow)/.172)
              -.015*gauss((u-hollow+.187)/.113))
        edge=(.021-.006*mid)*gauss((u-.839)/.072)
        under=.094*(1.-ramp(u/.26))
        dx=under+.021*(1-u)+waiver*(.034*sin(u*pi)**2+pinch)-edge
        return Vector((self.wide(y)-dx,y,z))

    def skin(self):
        r,g=self.radius,self.gap
        low=self.sill
        a,b=self.rear,self.front
        rows=[0,.22,.78,1.] if self.far else [0,.045,.091,.171,.26,.36,.47,.58,.671,.749,.816,.864,.926,.977,1.]
        self.section=rows
        for y0,y1,n in [(self.tail,a-g,3),(a+g,b-g,19),(b+g,self.nose,5)]:
            ys=sample(y0,y1,max(1,n//3) if self.far else n)
            self.patch(self.paint,[[self.flank(y,mix(low,self.lip(y),v)) for y in ys] for v in rows],X)
        # Proper open wheel wells, with rolled fender lips and dark return walls.
        for y in (a,b):
            arc=[(y-g*cos(t),r+g*sin(t)) for t in sample(0,pi,8 if self.far else 23)]
            def above(t):
                return [self.flank(u,mix(h,self.lip(u),t)) for u,h in arc]
            self.patch(self.paint,[above(t) for t in ([0,1] if self.far else [0,.24,.59,.85,1])],X)
            edge=[(y-g,low),(y-g,r*.73),*arc,(y+g,r*.73),(y+g,low)]
            def ring(w,dr):
                return [(self.width+w,y+(u-y)*(1+dr/g),h+max(0,h-r)*dr/g) for u,h in edge]
            # Rolled opening and the painted shoulder of a flared arch.
            lip=.041 if self.hatch else .034
            self.patch(self.paint,[ring(lip,0),ring(lip+.004,.014),ring(lip-.008,.04),
                        [self.flank(y+(u-y)*(1+.077/g),h+max(0,h-r)*.077/g) for u,h in edge]],X)
            self.patch('Dark',[ring(lip,.001),ring(-.286,0)],(0,0,-1))
            self.patch('Dark',[ring(-.286,0),[(self.width-.286,u,low-.015) for u,_ in edge]],X)
            if not self.far and self.hatch:
                for i in (3,7,12,17,22,26):
                    if i>=len(edge): continue
                    x,u,z=ring(lip+.004,.019)[i]
                    self.tube('Steel',(x-.009,u,z),(x+.004,u,z),.008,6,True)
        self.patch('Dark',[[(u,y,low) for u in (0,self.width-.121)] for y in (self.tail,self.nose)],-Z)
        # Side skirts, front wheel exhaust vent, and the long door scallop.
        left,right=a+g-.03,b-g+.03
        self.patch('Carbon',[[(self.width+dx,y,z) for y in (left,right)] for dx,z in
             [(-.13,low+.137),(.003,low+.064),(.038,low+.026),(.026,low-.004),(-.11,low-.012)]],X)
        self.box('White' if self.hatch else 'Crimson',self.width+.036,.5*(left+right),low+.023,.011,right-left,.014)
        if self.far: return
        def ribbon(mat,stations,offset=.005):
            self.patch(mat,[[self.flank(y,z[k])+X*offset for y,*z in stations] for k in (0,1)],X)
        back=-.724 if self.hatch else -.808
        front=.819 if self.hatch else .687
        for start,bend in [(back,-.111),(front,.198)]:
            lines=[]
            for t in rows[1:]:
                y=start+bend*t*t
                z=mix(low,self.lip(y),t)
                lines.append([self.flank(y+v,z)+X*.0037 for v in (-.004,.004)])
            self.patch('Gap',lines,X)
        y,z=back+.086,self.hip-.039
        self.bulb('Carbon',self.flank(y,z)+X*.009,(.015,.097,.021),10)
        self.bulb(self.paint,self.flank(y,z)+X*.021,(.013,.074,.013),8)
        if not self.hatch:
            for k in range(4):
                y=.718+k*.055
                z=.434+.024*k
                line=[(y+.151*t,z+.2*t) for t in fractions(5)]
                self.patch('Carbon',[[self.flank(u+o,h)+X*.014 for u,h in line] for o in (0,.037)],X)
                self.patch('Steel',[[self.flank(u+o,h)+X*.019 for u,h in line] for o in (.031,.036)],X)
        else:
            self.box('Carbon',self.width-.035,self.front-g-.092,.17,.104,.081,.194)
            for k in range(3):
                ribbon('Dark',[(-.852,.554+.046*k,.578+.046*k),(-.69,.592+.046*k,.617+.046*k)],.022)

    def rail(self,t,u):
        # Glass and its mouldings share a curved roof gutter and raked belt.
        a=mix(self.back,self.roofback,t)-.036*sin(t*pi)
        b=mix(self.wind,self.rooffront,t)+.042*sin(t*pi)
        w=mix(self.glass,self.railwidth,t)+.041*sin(pi*t)+.041*sin(pi*u)
        belt=self.base+(.073 if self.hatch else .083)*(1-u)**2-.017*sin(pi*u)
        top=self.roof-.134+.084*sin(pi*u)
        return Vector((w,mix(a,b,u),mix(belt,top,t)+.047*sin(t*pi)))

    def screen(self,s,t,x):
        w,y,z=self.rail(t,(s+1)*.5)
        bow=mix(.102 if s<0 else .151,.073,t)
        return Vector((w*x,y+s*bow*(1.-x*x),z+mix(.036,.05,t)*(1-x*x)))

    def shoulder(self,p):
        x,y,h=p
        outer=self.flank(y,self.lip(y))
        return [outer,mix(outer,p,.24)+Vector((.024,0,.023)),
                mix(outer,p,.58)+Vector((.029,0,.032)),p]

    def cabin(self):
        hatch=self.hatch
        levels=[0,.109,.867,1] if self.far else [0,.034,.087,.163,.36,.61,.784,.854,.901,.948,1.]
        def columns(t):
            corner=.043*(max(0,(t-.71)/.21)**2+max(0,1.-t/.32)**2)
            post=mix(.433,.375,t) if hatch else mix(.384,.307,t)
            quarter=mix(.156,.112,t)+min(.066,corner)
            front=.946-min(.066,corner)
            return [0,quarter-.026,quarter,mix(quarter,post,.49),post-.019,post+.019,
                    mix(post,front,.33),mix(post,front,.71),front,front+.022,1]
        for s in (-1,1):
            def glazing(i,j):
                if j==len(self.samples)-2: return self.paint
                if i in (0,len(levels)-2) or (not self.far and j==len(self.samples)-3): return 'Dark'
                return 'Glass'
            self.patch(glazing,[[self.screen(s,t,x) for x in self.samples] for t in levels],(0,s,1))
        def roof(x,u):
            w,y,h=self.rail(1,u)
            return (x*w,y+.073*(2*u-1)*(1-x*x),h+.05*(1-x*x))
        self.patch(self.paint if hatch else 'Carbon',[[roof(x,u) for x in self.samples] for u in columns(1)],Z)
        def door(i,j):
            if j in (0,9) or i==len(levels)-2: return self.paint
            if i==0 or j in (1,4,8): return 'Carbon'
            return 'SideGlass'
        self.patch(door,[[self.rail(t,u) for u in columns(t)] for t in levels],X)
        self.patch(self.paint,[self.shoulder(self.rail(0,u)) for u in columns(0)],X)
        if not self.far:
            self.patch('Dark',[[self.rail(.012,u)+X*delta for u in columns(0)] for delta in (.001,.012)],X)
            self.interior()
        # Streamlined painted mirror and a recessed dark folded stem.
        y=self.wind-(.284 if hatch else .243)
        h=self.base+.07
        self.tube('Carbon',(.781,y+.041,h-.056),(.94,y,h),.023,6)
        if self.far:
            self.box('Carbon',.96,y,h,.201,.111,.076)
        else:
            self.bulb('Carbon',(.959,y,h),(.117,.085,.065))
            self.bulb('White' if hatch else self.paint,(.955,y+.004,h+.021),(.119,.08,.053))
            self.bulb('Steel',(.96,y-.078,h+.003),(.092,.012,.042),8)
            self.box('Day',1.056,y+.034,h,.024,.032,.009)

    def interior(self):
        roof=self.roof
        z=roof-.303
        seat=-.19 if self.hatch else -.496
        # The safety cell and cross-bracing are visible through the glazing.
        self.box('Cabin',.396,-.12,.58,.792,3.02,.293)
        self.box('Cabin',.375,self.wind-.29,self.base-.119,.75,.683,.204)
        self.box('Cabin',.362,self.back+.341,self.base-.055,.724,.719,.236)
        self.box('Cabin',.343,seat,z-.247,.405,.175,.425)
        self.bulb('Cabin',(.343,seat-.01,z+.019),(.137,.085,.146))
        self.bulb('Helmet',(.348,seat+.147,z+.021),(.123,.121,.126))
        self.bulb('Visor',(.348,seat+.209,z+.03),(.124,.081,.058))
        for x in (.233,.456):
            self.tube('Cage',(x,seat+.081,z-.044),(x+.014,seat+.107,z-.272),.017,5)
        self.box('Cabin',.376,self.wind-.31,self.base-.047,.726,.248,.114)
        y=seat-.205
        for a,b in [((.736,y,.686),(.568,y-.011,roof-.13)),((.568,y-.011,roof-.13),(0,y,roof-.09)),
                    ((.638,y-.01,roof-.16),(0,y-.026,.732)),((.674,y,.73),(0,y+.006,roof-.104)),
                    ((.612,y,roof-.181),(.621,self.back+.23,self.base+.042))]:
            self.tube('Cage',a,b,.023)

    def cap(self,s,t,z,offset=0):
        y=self.nose if s>0 else self.tail
        w=self.flank(y,z).x
        v=(z-self.sill)/(self.lip(y)-self.sill)
        reach=(.267 if s>0 else .243) if self.hatch else (.341 if s>0 else .322)
        bow=(.4*(1.-t*t)+.6*sqrt(max(0,1.-t**6)))
        d=reach-.057*gauss(v/.135)+.022*gauss((v-.32)/.161)-.021*gauss((v-.933)/.11)
        return Vector((w*t+offset*t**5,y+s*(d*bow+offset),z))

    def deck(self,s):
        end=self.nose if s>0 else self.tail
        lip=self.lip(end)
        def row(z):
            return [self.cap(s,x,z) for x in self.samples]
        rows=[row(mix(self.sill,lip,v)) for v in self.section]
        self.patch(self.paint,rows,(0,s,0))
        fs=[0,.63,.9,1] if self.far else [0,.083,.199,.331,.483,.597,.739,.844,.921,.974,1]
        def loft(f,t):
            p=self.screen(s,0,t)
            q=self.cap(s,t,lip)
            body=mix(p,q,f)
            body.z=mix(p.z,q.z,f*f)
            press=gauss((t-.69)/.099)
            wheel=gauss((t-.89)/.135)
            # Proud front fenders flanking a dropped centre channel.
            swell=.043*press+.086*wheel-.037*gauss((t-.44)/.14) if s>0 else .022*wheel
            body.z+=sin(pi*f)*swell+.039*sin(pi*f**4)
            if t==1: body.z=max(body.z,self.lip(body.y)+.032*sin(pi*f))
            return body
        self.patch(self.paint,[[loft(f,t) for t in self.samples] for f in fs],(0,s*.27,1))
        shoulder=[self.shoulder(loft(f,1)) for f in fs[:-1]]
        self.patch(self.paint,shoulder,X)
        for a,b in zip(shoulder[-1],shoulder[-1][1:]):
            self.poly(self.paint,[a,b,rows[-1][-1]],X)
        if self.far: return
        t=.726
        self.patch('Gap',[[loft(f,t)+Vector((dx,0,.003)) for f in fs[:-1]] for dx in (-.004,.004)],Z)
        if self.hatch and s<0:
            # Articulated rear-screen wiper with a central pivot.
            self.tube('Accessory',self.screen(-1,.047,.021)-.025*Y,self.screen(-1,.093,.429)-.026*Y,.012)
            self.patch('Accessory',[[self.screen(-1,t,u)-.018*Y for u in sample(.19,.742,7)]
                                for t in (.068,.117)],-Y)
        if s<0: return
        # Recessed heat extractors on the GT and a raised rally intake.
        if self.hatch:
            x,y,z=loft(.387,.236)
            self.patch('Carbon',[[(u*x,y+t,z+dz-.019*u*u) for u in fractions(7)]
                        for t,dz in [(-.238,.008),(-.105,.055),(.041,.082),(.156,.074),(.149,.015)]],Z)
            self.box('Dark',x*.456,y+.154,z+.039,x*.914,.022,.041)
            self.plate('Carbon',[(x*.94,y+v,z+dz) for v,dz in [(-.216,-.011),(-.101,.034),(.142,.058),(.159,-.031)]],(.021,0,0))
            self.box('Carbon',x*.5,y+.143,z-.007,x,.044,.043)
        else:
            for i in range(5):
                f=.215+i*.058
                ts=[.296,.38,.467,.531,.592]
                self.patch('Carbon',[[loft(f+v,t)+Z*h for t in ts]
                            for v,h in ((0,.013),(.031,.021),(.046,.006))],Z)
                self.patch('Dark',[[loft(f+v,t)+Z*h for t in ts]
                            for v,h in ((0,.008),(.031,.014))],Z)

    def strip(self,mat,s,pts,offset=.024):
        self.patch(mat,[[self.cap(s,t,z[k],offset) for t,*z in pts] for k in (0,1)],(0,s,0))

    def band(self,mat,s,a,b,h,width,offset=.024,rise=0):
        n=max(1,round((b-a)*(5 if self.far else 17)))
        self.strip(mat,s,[(mix(a,b,t),h+t*rise,h+width+t*rise) for t in fractions(n)],offset)

    def rim(self,s,pts,mat,face,depth):
        def rim(w,d):
            def vert(i,k):
                x,a,b=pts[i]
                if x:x+=w*(-1 if i==0 else 1 if i==len(pts)-1 else 0)
                return self.cap(s,x,b+w if k else a-w,d)
            return [vert(i,0) for i in range(len(pts))]+[vert(i,1) for i in reversed(range(len(pts)))]+[vert(0,0)]
        if not self.far:
            self.patch(lambda i,j:self.paint if i==0 else 'Carbon',
                       [rim(.022,.004),rim(.011,depth),rim(0,face)],(0,s,0),False)
        self.strip(mat,s,pts,face)

    def lamp(self,s,pts):
        self.rim(s,pts,'Lens' if s<0 else 'Dark',.023,.035)

    def optics(self):
        if self.hatch:
            # Angular double boomerangs wrap around the hatch corners.
            self.lamp(-1,[(.308,.744,.773),(.395,.663,.799),(.617,.65,.819),(.786,.642,.85),(.907,.755,.843)])
            self.strip('Running',-1,[(.356,.737,.766),(.486,.751,.794),(.679,.769,.8),(.788,.787,.829),(.872,.79,.827)],.059)
            self.strip('Running',-1,[(.603,.676,.701),(.742,.663,.705),(.791,.685,.808),(.841,.763,.814)],.06)
            self.band('Brake',-1,.481,.715,.7,.021,.063,.015)
            self.lamp(1,[(.309,.613,.651),(.467,.549,.67),(.721,.567,.729),(.864,.624,.745),(.916,.695,.742)])
            self.band('Day',1,.355,.893,.618,.033,.044,.092)
            self.band('Day',1,.761,.892,.577,.026,.044,.124)
            bulbs=[(.506,.608),(.678,.639)]
        else:
            # Dark rear light bridge with four separate swept light blades.
            self.band('Carbon',-1,0,.488,.601,.161,.029)
            self.lamp(-1,[(.326,.643,.727),(.472,.592,.752),(.71,.577,.756),(.848,.612,.776),(.926,.709,.768)])
            self.band('Running',-1,0,.884,.704,.018,.066,.033)
            for t in (.389,.507,.625,.743):
                self.strip('Running',-1,[(t,.622,.64),(t+.039,.604,.659),(t+.106,.677,.711),(t+.118,.7,.709)],.062)
            self.band('Brake',-1,.473,.759,.676,.016,.067,.002)
            self.lamp(1,[(.352,.548,.586),(.531,.493,.595),(.727,.52,.64),(.879,.589,.664),(.931,.639,.69)])
            self.band('Day',1,.401,.918,.558,.022,.048,.111)
            self.band('Day',1,.609,.864,.517,.015,.048,.062)
            bulbs=[(.54,.55),(.678,.58),(.781,.605)]
        if not self.far:
            for x,z in bulbs:
                def lens(r,d):
                    return [self.cap(1,x+r*cos(t),z+r*sin(t),d) for t in sample(0,tau,14)]
                self.patch(lambda i,j:['Bright','Dark','Projector'][i],
                           [lens(.041,.027),lens(.036,.042),lens(.027,.046),lens(.001,.054)],Y)
            self.band('Copper',1,.886,.947,.579 if not self.hatch else .648,.024,.044,.052)
            self.band('Lens',-1,.655,.888,.364,.031,.048,.026)
            self.band('Bright',-1,.458,.583,.652 if self.hatch else .616,.012,.053,.003)
            self.band('Copper',-1,.864,.93,.73,.014,.047,.022)
            for s,z in [(1,.546 if self.hatch else .51),(-1,.725 if self.hatch else .663)]:
                self.strip('Bright',s,[(0,z-.036,z-.011),(.068,z+.028,z+.041)],.064)
                self.strip('Bright',s,[(0,z-.008,z+.017),(.038,z+.028,z+.044)],.067)
        if self.hatch:
            self.rim(1,[(0,.217,.463),(.342,.219,.457),(.494,.224,.434),(.553,.251,.33)],'Intake',.042,.058)
            self.rim(1,[(.579,.239,.425),(.644,.224,.496),(.788,.246,.5),(.866,.302,.436)],'Dark',.037,.047)
            self.band('Dark',1,0,.397,.521,.071,.027,.019)
            # Inset amber spot lamps, protected by the rally bumper.
            if self.far:
                self.poly('Accent',[self.cap(1,.712+.079*cos(t),.362+.079*sin(t),.068)
                          for t in sample(0,tau,10)[:-1]],Y)
            else:
                def fog(r,d):
                    return [self.cap(1,.712+r*cos(t),.362+r*sin(t),d) for t in sample(0,tau,19)]
                self.patch(lambda i,j:['Steel','Dark','Bright','Accent'][i],
                    [fog(.11,.039),fog(.103,.063),fog(.089,.057),fog(.079,.06),fog(.001,.084)],Y)
                self.band('Day',1,.084,.288,.53,.009,.04,.009)
        else:
            self.rim(1,[(0,.186,.506),(.309,.187,.483),(.466,.223,.449),(.538,.332,.41)],'Intake',.041,.055)
            self.rim(1,[(.562,.223,.268),(.602,.213,.468),(.781,.185,.497),(.887,.26,.434)],'Dark',.04,.053)
        self.strip('Carbon',-1,[(0,.167,.341),(.336,.153,.294),(.558,.113,.322),(.788,.148,.32),(.902,.154,.223)],.056)
        self.band('Dark',-1,0,.228,.365,.211,.052)
        self.band('Tag',-1,0,.195,.391,.154,.064)
        if not self.far:
            if not self.hatch:
                for i in range(5):
                    self.band('Carbon',1,.611,.803,.247+i*.041,.015,.059,.023)
            for t in (.112,.273,.425,.791):
                p=self.cap(-1,t,.224,.079)
                self.box('Carbon',p.x,p.y+.061,.173,.024,.194,.18)
            # Double-wall heat-treated stainless tips.
            for t in ([.633] if self.hatch else [.569,.69]):
                p=self.cap(-1,t,.231,.089)
                r=.072 if self.hatch else .056
                def ring(r,y):
                    return [p+Vector((r*cos(a),y,r*sin(a))) for a in sample(0,tau,16)]
                self.patch(lambda i,j:['Steel','Bright','Dark','Dark'][i],
                         [ring(r,.119),ring(r,0),ring(r*.86,-.003),ring(r*.79,.034),ring(.001,.034)],-Y)

    def aero(self):
        for s in (-1,1):
            # Wind-tunnel splitters with a thin colored edge and end fence.
            h=self.sill
            self.patch(lambda i,j:('White' if self.hatch else 'Crimson') if i==1 else 'Carbon',
                    [[self.cap(s,t,h+dz,delta) for t in self.samples]
                     for dz,delta in [(.091,.01),(.045,.11),(.031,.116),(.0,.103),(-.01,0)]],(0,s,0),False)
        hatch=self.hatch
        if hatch:
            # Closed double-plane hatch wing with end caps and roof snorkel.
            for y,z,w in [(-1.69,1.482,.78),(-1.67,1.376,.71)]:
                self.patch('Carbon',[[(w*t,y+u+.097*t*t,z+v-.041*t*t) for t in fractions(7)] for u,v in
                      [(.23,-.033),(.13,.021),(-.11,.032),(-.124,.001),(.12,-.026),(.23,-.033)]],Z)
            self.plate(self.paint,[(.755,y,z) for y,z in [(-1.818,1.339),(-1.735,1.525),(-1.401,1.495),(-1.537,1.31)]],(.026,0,0))
            self.box('Brake',.144,-1.82,1.49,.288,.014,.023)
            # A tapered pair of pylons ties both blades to the rear header.
            self.plate('Carbon',[(.441,y,z) for y,z in [(-1.739,1.371),(-1.591,1.484),(-1.422,1.478),
                        (-1.296,1.358),(-1.458,1.31),(-1.611,1.332)]],(.048,0,0))
            self.plate('Carbon',[(.779,y,z) for y,z in [(-1.774,1.366),(-1.719,1.489),(-1.482,1.47),(-1.574,1.347)]],(.006,0,0))
            self.patch('Carbon',[[(.192*t,y,z-.021*t*t) for t in fractions(5)]
                        for y,z in [(0.,1.45),(-.072,1.536),(.106,1.574),(.187,1.555),(.191,1.478)]],Z)
            self.box('Dark',.072,.193,1.513,.144,.017,.049)
            self.plate('Carbon',[(.183,y,z) for y,z in [(-.092,1.403),(-.071,1.519),(.184,1.538),(.209,1.385)]],(.014,0,0))
            self.box('Carbon',.093,.173,1.452,.186,.061,.068)
            if not self.far:
                self.tube('Accessory',(.009,-1.061,1.461),(.009,-1.217,1.663),.007,5)
                self.box('Carbon',.02,-1.061,1.466,.041,.076,.034)
        else:
            # The GT carries a bowed carbon aerofoil on paired swan-neck mounts.
            self.patch('Carbon',[[(.983*t,y+.103*t*t,z-.047*t*t) for t in fractions(12 if not self.far else 5)]
                        for y,z in [(-1.944,1.034),(-2.013,1.083),(-2.194,1.113),(-2.183,1.08),(-2.029,1.025),(-1.944,1.034)]],Z)
            self.plate('Carbon',[(.968,y,z) for y,z in [(-2.145,.939),(-2.127,1.105),(-1.857,1.076),(-1.819,.984)]],(.023,0,0))
            self.plate('Steel',[(.534,y,z) for y,z in [(-2.106,.793),(-1.959,1.109),(-2.08,1.106),(-2.094,1.075),
                        (-2.017,1.067),(-2.213,.782)]],(.032,0,0))
            self.box('Brake',.12,-2.288,.831,.24,.012,.019)
        if self.far:return
        for k in range(2):
            y=self.nose+.095
            z=.252+k*.08
            self.plate('Carbon',[(.887,y+.04,z),(.993,y+.094,z+.025),(1.04,y-.174,z+.066),(.91,y-.186,z+.063)],(0,0,.015))

    def wheel(self,y):
        r=self.radius
        w=self.width+.022
        def circle(rad,depth,angle):
            return Vector((w+depth,y+rad*cos(angle),r+rad*sin(angle)))
        def ring(q):
            a,d=q
            return [circle(a,d,t) for t in sample(0,tau,16 if self.far else 31)]
        if self.far:
            profile=[(.94*r,-.25),(r,-.031),(.92*r,0),(.73*r,0),(.696*r,.004),(.001,.002)]
            mats=['Tyre','Tyre','Tyre','Polish','Spinner']
        else:
            profile=[(.71*r,-.25),(.94*r,-.254),(.992*r,-.231),(r,-.204),(r,-.053),
                     (.981*r,-.017),(.925*r,-.005),(.845*r,.001),(.767*r,.001),(.748*r,-.006),
                     (.734*r,.002),(.718*r,.004),(.7*r,-.003),(.657*r,-.078),
                     (.601*r,-.081),(.586*r,-.062),(.309*r,-.062),(.299*r,-.059),(.001,-.059)]
            mats=['Tyre']*9+['Barrel','Polish','Barrel','Barrel','Hub','Rotor','Rotor','Hub','Hub']
        for i,mat in enumerate(mats):
            self.patch(mat,[ring(p) for p in profile[i:i+2]],X if i>=4 else None)
        if self.far: return
        # Fixed four-piston caliper in the gap behind the rotating spokes.
        def piston(rad,d):
            return [circle(rad,d,t) for t in sample(-.54,.54,8)]
        self.patch('Caliper',[piston(*v) for v in [(.142,-.06),(.154,-.039),(.198,-.033),(.213,-.042),(.219,-.058)]],X)
        def blade(a,sign):
            rows=[]
            track=[(.041,.229,.013,-.028),(.128,.148,.059,-.009),(.213,.101,.088,.001),(.251,.098,.096,-.006)] if self.hatch else [
               (.048,.21,.088,-.026),(.131,.115,.139,-.004),(.222,.078,.217,.001),(.255,.063,.236,-.005)]
            for radius,width,angle,depth in track:
                rows.append([circle(radius,depth+delta,a+sign*angle+width*t)
                             for t,delta in [(-1,-.022),(-.8,-.005),(-.49,.002),(.61,.002),(.97,-.007),(1,-.024)]])
            self.patch('Spoke',rows,X)
        for j in range(9 if self.hatch else 5):
            angle=tau*j/(9 if self.hatch else 5)
            blade(angle,1)
            if not self.hatch: blade(angle,-1)
        self.patch('Barrel',[ring(v) for v in [(.073,-.059),(.069,-.023),(.056,-.009),(.001,-.009)]],X)
        self.patch('Polish',[ring((.033,-.006)),ring((.027,-.003))],X)
        self.patch('Hub',[ring((.027,-.003)),ring((.001,-.003))],X)
        for j in range(5):
            p=circle(.044,-.006,j*tau/5)
            self.tube('Nut',p,p+.011*X,.009,6,True)

def bake_contact(mesh):
    """Small-radius ambient visibility in creases and under the aero kit."""
    bvh=BVHTree.FromPolygons([v.co for v in mesh.vertices],[p.vertices[:] for p in mesh.polygons])
    rays=[]
    for k in range(16):
        rad=sqrt((k+.5)/16.)
        rays.append(Vector((rad*cos(k*2.39996),rad*sin(k*2.39996),sqrt(1-rad*rad))))
    samples=[]
    for v in mesh.vertices:
        n=v.normal
        if n.length<.2:
            samples.append(1.)
            continue
        rot=n.to_track_quat('Z','Y')
        origin=v.co+n*.0018
        occ=0.
        for ray in rays:
            distance=bvh.ray_cast(origin,rot@ray,.115)[3]
            if distance is not None: occ+=1-distance/.115
        samples.append(max(.23,1-occ/15.))
    weights=[4]*len(samples)
    total=[v*4 for v in samples]
    for edge in mesh.edges:
        a,b=edge.vertices
        weights[a]+=1;weights[b]+=1
        total[a]+=samples[b];total[b]+=samples[a]
    ao=mesh.attributes.new(name='_AO',type='FLOAT',domain='POINT')
    ao.data.foreach_set('value',[v/w for v,w in zip(total,weights)])
    mesh.update()

cars=[]
for far in (False,True):
    for hatch,name in [(False,'AkaneGT'),(True,'HayateRX')]:
        car=Racer(hatch,far)
        obj=car.finish(name+('Far' if far else ''))
        if not far:bake_contact(obj.data)
        obj.location=(1.6 if hatch else -1.6,6.32 if far else 0,0)
        cars.append(obj)
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        view=area.spaces.active
        view.overlay.show_overlays=False
        view.region_3d.view_location=(0,0,.63)
        view.region_3d.view_distance=9.
        view.region_3d.view_rotation=Vector((-3,5,-2)).to_track_quat('-Z','Y')
        view.shading.color_type='MATERIAL'
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'sources/rivals.blend'),compress=True)
for ob in cars:ob.location=(0,0,0)
bpy.context.view_layer.update()
bpy.ops.export_scene.gltf(filepath=str(ROOT/'public/models/rivals.glb'),export_format='GLB',
    export_attributes=True,export_texcoords=False,export_animations=False,export_yup=True,
    export_copyright='NIGHTRUN | Akane GT and Hayate RX')
