"""Street trees for NIGHTRUN. Run in Blender's background Python.

Blender makes four crown profiles in paired levels of detail. An external
Python with Pillow creates a matching cutout atlas. During GLB export the
atlas is referenced by the game's shader to avoid embedding it twice.
"""
import math
import os
from pathlib import Path
from random import Random
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
ATLAS = ROOT / 'public/textures/foliage.webp'
TAU = math.tau


def foliage():
    from PIL import Image, ImageDraw, ImageFilter

    rnd = Random(26390)
    rand = rnd.uniform
    sin, cos = math.sin, math.cos
    atlas = Image.new('RGBA', (1024,1024))
    # Four habits per species share the original 1024² atlas. Use broad
    # fans for the crown interior and open, forked shoots around the edges.
    profiles=[
        [(284,614),(386,551),(354,352),(501,227),(567,518),(706,333),(759,609),(546,733)],
        [(228,604),(350,465),(486,606),(464,339),(612,268),(710,512),(769,366)],
        [(247,374),(462,443),(397,275),(560,733),(683,517),(789,684)],
        [(268,713),(328,458),(436,709),(563,432),(543,229),(717,600),(766,368)],
    ]
    for index in range(16):
        tile,habit=divmod(index,4)
        # Each frond is a dense collection of dozens of overlapping sprays.
        # Work at four times the final resolution to preserve veins and fine twigs.
        im = Image.new('RGBA', (1024,1024))
        d = ImageDraw.Draw(im)
        def leaf(x,y,az,length,brightness):
            # Four distinct sprays: serrated zelkova, fan-shaped ginkgo,
            # black pine needles and palmate Japanese maple.
            a,b=cos(az),sin(az)
            light=brightness*rand(.66,1.14)
            tint=rand(.88,1.27)
            def color(v):
                return (min(255,int(76*tint*light*v)),min(255,int(147*light*v)),min(255,int(78*light*v/tint)))
            def xy(dx,dy):
                return (x+length*(a*dx+b*dy),y+length*(b*dx-a*dy))
            if tile==2:
                for k in range(7):
                    t=k/6-.5
                    end=xy(rand(.56,1.07),t*rand(.42,.87))
                    d.line([(x,y),end],color(rand(.63,1.3)),width=int(rand(3.,7.)))
                return
            p0=(x,y)
            if tile==3:
                # Seven lobes, with a shadowed side on each.
                for k in range(-3,4):
                    angle=k*.651+rand(-.087,.087)
                    h=.69-.101*abs(k)
                    point=xy(.42+h*cos(angle),h*sin(angle))
                    left=xy(.42+h*.54*cos(angle-.32),h*.54*sin(angle-.32))
                    right=xy(.42+h*.54*cos(angle+.32),h*.54*sin(angle+.32))
                    d.polygon([xy(.42,0),left,point],color(.82))
                    d.polygon([xy(.42,0),right,point],color(1.15))
                d.line([p0,xy(1,0)],color(1.33),2)
                return
            if tile==1:
                d.line([p0,xy(.36,0)],color(.82),2)
                for sign in (-1,1):
                    pts=[xy(.31,0)]
                    for j in range(11):
                        r=.57+rand(-.034,.041)+(.06 if j else -.087)
                        pts.append(xy(.35+r*cos(j*.096),r*sign*sin(j*.096)))
                    d.polygon(pts,color(.84 if sign<0 else 1.11))
                    d.line(pts[1:],color(1.27),2)
                    for e in pts[1::4]: d.line([xy(.31,0),e],color(1.13),1)
                return
            width=rand(.17,.32)
            bend=rand(-.146,.146)
            for sign in (-1,1):
                outline=[p0]
                for j in range(1,11):
                    step=j/11
                    height=sin(math.pi*step)**.84*width*(.92 if j%2 else 1.05)
                    outline.append(xy(step,bend*step+height*sign))
                outline.append(xy(1,bend))
                d.polygon(outline,color(.82 if sign<0 else 1.13))
                d.line(outline[3:9],color(1.22 if sign<0 else 1.52),1)
            d.line([p0,xy(1,bend)],color(1.39),width=1)

        def spray(x,y,az,length,span,brightness):
            col=(int(61*brightness),int(71*brightness),int(60*brightness))
            dev=rand(-.48,.48)
            p=0
            sx=x
            sy=y
            for k in range(6):
                a=az+dev*p+rand(-.11,.11)
                xx=sx+cos(a)*length/6
                yy=sy+sin(a)*length/6
                d.line([(sx,sy),(xx,yy)],col,width=3 if k<3 else 2)
                if k:
                    for sign in [-1,1]:
                        angle=a+sign*rand(.49,1.45)
                        leaf(xx,yy,angle,span*rand(.56,1.19),brightness*(.77+.37*p))
                p+=.2
                sx,sy=xx,yy
            leaf(sx,sy,az,span*.82,brightness)

        # Each shoot grows from its own crook in the main stem. Preserve
        # clear channels along the wood between concentrations of leaves.
        trunk=[(512,996),(495,830),(531,693),(482,546),(511,428),(487,275)]
        for k,(a,b) in enumerate(zip(trunk,trunk[1:])):
            d.line([a,b],(59,51,41),width=26-4*k)
            d.line([a,b],(89,76,59),width=7-k)
        branches=[]
        for i,(xx,yy) in enumerate(profiles[habit]):
            x=(xx-512)*.93+512+rand(-43,43)
            y=(yy-512)*(.71 if tile==2 else .95)+520+rand(-39,39)
            origin=trunk[min(4,max(1,int((972-y)/152)))]
            knee=(origin[0]*.48+x*.52+rand(-52,52),origin[1]*.43+y*.57+rand(-14,39))
            d.line([origin,knee],(60,56,43),width=11)
            d.line([knee,(x,y)],(68,73,52),width=7)
            branches.append((x,y,math.atan2(y-knee[1],x-knee[0])))
        for layer in range(3):
            for x,y,az in branches:
                sc=[.916,.86,.78,.887][habit]
                for j in range(4 if layer==0 else 3):
                    direction=az+rand(-2.36,2.36)
                    angle=direction+rand(-.48,.48)
                    ext=rand(9,86)*sc
                    tip=(x+cos(angle)*ext,y+sin(angle)*ext)
                    energy=[.51,.76,1.01][layer]*rand(.87,1.31)
                    d.line([(x,y),tip],(54,73,45),width=4)
                    spray(*tip,direction,rand(86,161)*sc,rand(46,81)*sc,energy)
        # Keep outer clumps separate from neighboring atlas tiles.
        for i in range(12):
            d.rectangle((i,i,1023-i,1023-i),outline=(0,0,0,0))
        im=im.resize((256,256),Image.Resampling.LANCZOS)
        # Pad RGB beyond the leaf edges so mip filtering doesn't create a black fringe.
        rgb=im.convert('RGB')
        padded=rgb.filter(ImageFilter.MaxFilter(3))
        padded.paste(rgb,mask=im.getchannel('A').point(lambda a:min(255,4*a)))
        padded.putalpha(im.getchannel('A'))
        atlas.paste(padded,(habit*256,tile*256))
    atlas.save(ATLAS,quality=82,method=6,exact=True)


if '--foliage' in sys.argv:
    foliage()
    sys.exit()

import bpy
from mathutils import Vector
subprocess.run([os.getenv('TREE_PYTHON','/usr/bin/python3'),__file__,'--foliage'],check=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version=0

def mat(name,color):
    material=bpy.data.materials.new(name)
    material.diffuse_color=(*color,1)
    return material

bark=mat('Bark',(.082,.056,.03))
leaves=mat('Leaf spray',(.12,.32,.21))
steel=mat('Tree grate',(.065,.07,.08))
planter=mat('Planter',(.145,.171,.228))
leaves.use_nodes=True
nodes=leaves.node_tree.nodes
bsdf=nodes.get('Principled BSDF')
image=nodes.new('ShaderNodeTexImage')
# Load a packed image without storing a machine-specific absolute path in the scene.
atlas=bpy.data.images.new(ATLAS.name,width=1024,height=1024,alpha=True)
atlas.source='FILE'
atlas.filepath_raw='//../public/textures/foliage.webp'
packed=ATLAS.read_bytes()
atlas.pack(data=packed,data_len=len(packed))
atlas.reload()
assert tuple(atlas.size)==(1024,1024) and atlas.packed_file
image.image=atlas
image.location=(-350,240)
leaves.node_tree.links.new(image.outputs['Color'],bsdf.inputs['Base Color'])
leaves.node_tree.links.new(image.outputs['Alpha'],bsdf.inputs['Alpha'])
leaves.surface_render_method='DITHERED'
shrubs=leaves.copy()
shrubs.name='Shrub'

def radial(angle,distance,height=0):
    return Vector((math.cos(angle)*distance,math.sin(angle)*distance,height))

class Parts:
    def __init__(self,far):
        self.far=far
        self.vertices=[]
        self.faces=[]
        self.uvs=[]
        self.mats=[]
        self.occluders=[]
        self.details=[]

    def points(self,positions,uv):
        idx=len(self.vertices)
        self.vertices.extend(positions)
        self.uvs.extend(uv)
        self.details.extend([(0.,0.)]*len(positions))
        return idx

    def face(self,indices,material):
        self.faces.append(indices)
        self.mats.append(material)

    def branch(self,chain,radii,n,material=0):
        # Parallel transport keeps the branch sections aligned as the stem bends.
        tangent=Vector((1,0,0))
        for j,c in enumerate(chain):
            if not self.far and j==len(chain)-1 and radii[j]<=.012:
                # Taper fine twigs to a bud instead of leaving an open tube.
                tip=self.points([c],[(0,0)])
                for k in range(n):
                    self.face((tip-n+k,tip-n+(k+1)%n,tip),material)
                break
            axis=(chain[min(j+1,len(chain)-1)]-chain[max(0,j-1)]).normalized()
            tangent=(tangent-axis*tangent.dot(axis)).normalized()
            side=axis.cross(tangent)
            ring=[c+radii[j]*(tangent*math.cos(k*TAU/n)+side*math.sin(k*TAU/n)) for k in range(n)]
            base=self.points(ring,[(0,0)]*n)
            if j:
                for k in range(n):
                    a=base+k
                    b=base+(k+1)%n
                    self.face((a-n,b-n,b,a),material)

    def spray(self,center,az,tilt,span,tile,roll,material=1,lateral=False):
        if not self.far and material==1:
            twist=math.sin(az*17+center.z*7)
            if self.species==2:
                # The black pine grows low, cloudlike tiers, with the
                # occasional small vertical shoot above the long branches.
                tilt=tilt*.89+.31+.19*twist if not lateral else .34
                az+=.32*math.sin(center.x*11+center.y*8)
                roll+=.33*twist
            else:
                tilt+=.15+.15*twist
        up=radial(az,math.sin(tilt),math.cos(tilt))
        side=radial(az+math.pi/2,1)
        front=side.cross(up)
        side=side*math.cos(roll)+front*math.sin(roll)
        front=side.cross(up)
        root=center-up*(span*.48)
        if material==1:
            # The same tree species is used in both levels of detail.
            row=self.species
            self.occluders.append((center,span))
        else: row=0
        u=tile*.25
        v=1-row*.25
        hue=.5+.5*math.sin(71*center.x-23*center.y+7*center.z)
        flip=math.sin(az*42+center.x*19)<0
        if self.far:
            lowerLeft=root-side*span*.47
            upperRight=root+side*span*.5+up*span
            points=[lowerLeft,root+side*span*.47,upperRight,upperRight-side*span]
            tex=[(u,v-.25),(u+.25,v-.25),(u+.25,v),(u,v)]
            if flip: tex=[tex[1],tex[0],tex[3],tex[2]]
            idx=self.points(points,tex)
            self.face((idx,idx+1,idx+2,idx+3),material)
            for j in range(4):
                self.details[idx+j]=(.19 if j<2 else .94,hue)
            return

        # A bent midrib, twisted wings and drooping outer tips give each
        # shoot depth when seen from the side. Shorter shoots need fewer
        # lobes. All of these shapes share the same leaf/branch texture.
        swing=math.sin(az*17+center.y*7)
        bend=math.sin(center.x*23+center.z*11)
        large=span>1.48
        if material==4 or lateral:
            outline=[(.03,.05),(.97,.05),(.99,.97),(.01,.97)]
        elif large:
            outline=[(.125,.012),(.875,.012),(.998,.4),(.964,.887),
                     (.53,.998),(.081,.97),(.003,.63),(.005,.258)]
        else:
            outline=[(.17,.012),(.83,.012),(.999,.44),(.894,.989),
                     (.061,.983),(.005,.48)]
        hub=(.5+.073*swing,.53+.057*bend)
        pts=[]
        uv=[]
        for x,y in outline+[hub]:
            wing=x*2-1
            # Vary the width, camber and tip independently on each side.
            across=wing*(.31+.157*math.sin(2.53*y))+.094*swing*y*y
            along=y-.135*wing*wing*y+.079*bend*wing*y
            arch=.176*math.sin(3.38*y)-.201*wing*wing
            twist=wing*(y-.44)*(.41*swing+.087)
            back=arch+twist+.103*bend*y
            if material==1:
                if self.species==2: back=-.52*arch+.58*twist+.069*bend*y
                else: along=.07+.86*along
            pts.append(root+span*(side*across+up*along+front*back))
            uv.append((u+.25*(1-x if flip else x),v+.25*(y-1)))
        idx=self.points(pts,uv)
        n=len(outline)
        for k in range(n):
            self.face((idx+k,idx+(k+1)%n,idx+n),material)
        for k,(_,y) in enumerate(outline+[hub]):
            self.details[idx+k]=(.19+.75*y,hue)
        if material==1 and not lateral and (large and hue>.26 or span>1.22 and hue>.78):
            # Split off an irregular shoot at one shoulder. This shorter
            # tuft has its own midrib plane and grows across the main axis.
            sign=1 if bend>0 else -1
            bud=center+span*(up*.118+side*sign*.229+front*.043)
            self.spray(bud,az+sign*1.31,tilt*.81,span*(.38+.097*hue),(tile+1)%4,-roll,1,True)

    def bake_exposure(self):
        # Hemispherical occlusion from the leaf volumes above each vertex.
        # Store exposure and per-spray hue in the second UV set. This keeps
        # the real-time cost independent of tree complexity and lamp count.
        density=len(self.occluders)
        for i,v in enumerate(self.vertices):
            cover=0.
            for c,r in self.occluders:
                z=c.z-v.z
                if z<-.27*r: continue
                x=c.x-v.x
                y=c.y-v.y
                power=(x*x+y*y+.46*z*z)/(r*r)
                if power<1.8:
                    cover+=max(0,1-power*.56)**2*min(1.,.46+z/r)
            leaf,hue=self.details[i]
            clear=math.exp(-cover*(5.18/max(1,density)))
            exposure=.17+.83*clear
            if leaf: exposure*=.75+.25*leaf
            self.details[i]=(exposure,hue)

    def make(self,name):
        self.bake_exposure()
        mesh=bpy.data.meshes.new(name)
        mesh.from_pydata(self.vertices,[],self.faces)
        for material in (bark,leaves,steel,planter,shrubs):
            mesh.materials.append(material)
        layer=mesh.uv_layers.new(name='Spray atlas')
        for face,material in zip(mesh.polygons,self.mats):
            face.material_index=material
            face.use_smooth=material==0 or (material in (1,4) and not self.far)
            for loop in face.loop_indices:
                layer.data[loop].uv=self.uvs[mesh.loops[loop].vertex_index]
        shade=mesh.uv_layers.new(name='Exposure')
        for loop in mesh.loops:
            shade.data[loop.index].uv=self.details[loop.vertex_index]
        mesh.uv_layers.active_index=0
        mesh.update()
        obj=bpy.data.objects.new(name,mesh)
        bpy.context.collection.objects.link(obj)
        mesh.calc_loop_triangles()
        print(name,len(mesh.loop_triangles),'triangles')
        return obj


def build_tree(species):
    # The broad zelkova forms a vase, the ginkgo has a taller central leader.
    rnd=Random(240+species*803)
    rand=rnd.uniform
    near=Parts(False)
    far=Parts(True)
    near.species=far.species=species
    pine=species==2
    maple=species==3
    tall=species==1
    scale=1.31 if tall else 1
    drift=radial(rand(0,TAU),.12)
    stem=[Vector((0,0,-.1)),Vector((0,0,.065)),drift*.22+Vector((0,0,.39)),
          drift*.63+Vector((0,0,1.65)),drift+Vector((0,0,2.31)),
          drift*1.35+Vector((0,0,3.12)),drift*.95+Vector((0,0,4.22*scale)),
          drift*1.85+Vector((0,0,5.46*scale))]
    radius=[.222,.193,.146,.128,.113,.083,.057,.018]
    if pine:
        # A cloud-pruned black pine, asymmetric and wind-shaped, with short
        # secondary shoots rising from broad, nearly horizontal boughs.
        stem=[Vector(pt) for pt in [(0,0,-.1),(.024,0,.09),(.15,.02,.62),(.38,.06,1.44),
                                     (.08,.14,2.26),(-.21,.125,2.99),(.09,.08,3.68),(.46,.01,4.51)]]
        radius=[.27,.234,.182,.151,.137,.109,.082,.037]
    if maple:
        # Multiple crooked leaders emerging low from a single asymmetrical
        # trunk. Outer fans spread horizontally in separate, airy tiers.
        stem=[Vector(p) for p in [(0,0,-.1),(0,0,.11),(-.06,.01,.37),(.11,.09,1.13),
                                    (.02,.18,1.54),(-.18,.13,2.06),(-.06,.19,2.91),(.21,.12,3.52)]]
        radius=[.232,.178,.137,.109,.091,.076,.048,.016]
    near.branch(stem,radius,8)
    far.branch(stem[::2]+[stem[-1]],radius[::2]+[radius[-1]],5)
    # Small slotted iron grates anchor the trunk visually to the paving.
    for part in (near,far):
        n=16 if part==near else 8
        rings=[(-.08,.56),(.024,.56),(.027,.16)]
        if not part.far:
            # Rolled outside edge, raised annular lip and recessed grate.
            rings=[(-.08,.56),(.034,.56),(.056,.541),(.056,.5),(.023,.478),(.021,.16)]
        base=part.points([radial(TAU*k/n,r,z) for z,r in rings for k in range(n)],[(0,0)]*(len(rings)*n))
        for k in range(n):
            for j in range(len(rings)-1):
                a=base+n*j+k
                b=base+n*j+(k+1)%n
                part.face((a,b,b+n,a+n),2)

    if pine:
        for j in range(10):
            az=j*2.407+rand(-.27,.32)
            radius=rand(1.17,1.94)*(1-j*.042)
            if j==9: radius=.21
            start=stem[3+int(j*.47)]
            joint=start+radial(az+rand(-.28,.28),radius*.56,.24)
            tip=start+radial(az,radius,rand(.43,.78))
            near.branch([start,joint,tip],[.093,.068,.036],5)
            far.branch([start,tip],[.079,.037],4)
            for k in range(5):
                a=az+TAU*k/5
                pivot=tip+radial(a,rand(.16,.59),rand(.08,.34))
                if k%2==0:
                    near.branch([joint,pivot],[.043,.012],3)
                pivot.z+=.16
                tile=rnd.randrange(4)
                tilt=rand(.81,1.46)
                span=rand(1.07,1.83)*(.88 if j in (2,7) else 1.)
                roll=rand(-.41,.41)
                near.spray(pivot,a,tilt,span,tile,roll)
                cap=pivot+radial(a,.06,.16)
                near.spray(cap,a+.48,.51,span*.89,(tile+1)%4,roll)
                if k%2==0:
                    far.spray(pivot,a,tilt-.1,span*1.16,tile,roll)
                    near.spray(cap+radial(a,.16,.09),a-.58,.24,span*.58,tile,-roll)
                else:
                    far.spray(cap,a+.39,.45,span,(tile+1)%4,-roll)
    if maple:
        for j in range(7):
            az=j*2.397+rand(-.21,.23)
            start=stem[3+int(j*.48)]
            h=rand(.94,2.18)+(.34 if j==3 else 0)
            d=rand(1.15,2.29)*(1-.064*j)
            knee=start+radial(az+.36,.33*d,h*.49)
            joint=start+radial(az-.18,.73*d,h*.74)
            end=start+radial(az,d,h)
            near.branch([start,knee,joint,end],[.081,.056,.039,.019],5)
            far.branch([start,knee,end],[.071,.051,.017],4)
            for k in range(4):
                direction=az+(k-1.5)*1.057
                f=joint if k%2 else end
                tip=f+radial(direction,rand(.43,1.),rand(.36,.89))
                elbow=f+radial(direction+.28,.3,.212)
                near.branch([f,elbow,tip],[.032,.021,.006],3)
                if k==1: far.branch([f,tip],[.024,.007],3)
                center=tip+radial(direction,.15,.077)
                span=rand(.98,1.57) if k==1 else rand(1.17,1.74)
                for q in range(3):
                    theta=direction+2.1*q
                    point=center+radial(theta,.31,rand(-.145,.21))
                    tilt=rand(.86,1.56)
                    roll=rand(-.5,.5)
                    near.spray(point,theta,tilt,span,(j+k+q)%4,roll)
                    if q<2: far.spray(point,theta,tilt-.17,span*1.15,(j+k+q)%4,roll)
    limbs=0 if pine or maple else (12 if tall else 13)
    for j in range(limbs):
        ratio=j/(limbs-1)
        z=1.81+ratio*(3.99 if tall else 2.23)
        angle=2.4*j+rand(-.28,.28)
        spread=(1.31 if tall else 1.95)*rand(.58,1.26)*(1-ratio*(.67 if tall else .21))
        rise=rand(.99,2.02)*(1.21 if tall else 1.03)
        for a,b in zip(stem,stem[1:]):
            if a.z<=z<=b.z:
                start=a.lerp(b,(z-a.z)/(b.z-a.z))
                break
        knee=start+radial(angle+rand(-.41,.41),spread*.36,rise*rand(.19,.44))
        joint=start+radial(angle+rand(-.27,.27),spread*.73,rise*.72)
        tip=start+radial(angle,spread,rise)
        width=.073*(1.-.49*ratio)
        near.branch([start,knee,joint,tip],[width,width*.83,width*.52,.012],5)
        far.branch([start,knee,tip],[width,width*.75,.013],3)
        for fork in [-1,1]:
            origin=joint if fork==1 else knee
            theta=angle+fork*rand(.61,1.26)
            d=rand(.42,.86)
            end=origin+radial(theta,d,rand(.47,1.25))
            mid=origin+radial(theta-.21,d*.56,(end.z-origin.z)*.4)
            near.branch([origin,mid,end],[.038,.024,.01],3)
            if fork==-1 or j%2:
                # Exposed secondary forks are visible between the leaders.
                twig=mid+radial(theta+fork*.93,.25,.27)
                bud=twig+radial(theta+fork*.6,.091,.21)
                near.branch([mid,twig,bud],[.022,.014,.005],3)
            center=end+radial(theta,.11,.19)
            tilt=rand(.33,1.07)
            size=rand(1.08,1.78)*(1-ratio*.18 if tall else 1)
            tile=rnd.randrange(4)
            roll=rand(-.85,.85)
            near.spray(center,theta,tilt,size,tile,roll)
            far.spray(center,theta,tilt,size*1.12,tile,roll)
            # A few of the shorter fans grow from the inner fork instead
            # of forming identical pairs at the end of every branch.
            if fork==-1 and j%3!=1:
                near.spray(bud+radial(theta,.04,.08),theta-.79,tilt+.18,size*.59,(tile+1)%4,-roll)
            else:
                near.spray(center+radial(theta+1.2,.17,-.15),theta+1.23,tilt+.3,size*.88,(tile+1)%4,-roll)
        for u in range(2):
            az=angle+u*1.44
            center=tip+radial(az,.21,.26 if u else .045)
            tilt=rand(.25,.86)
            size=rand(1.24,1.96)
            tile=rnd.randrange(4)
            roll=rand(-.75,.75)
            near.spray(center,az,tilt,size,tile,roll)
            far.spray(center,az,tilt,size*1.09,tile,roll)
    if tall:
        # Fingers along the lower ginkgo leader soften the visual gap between
        # the first branches and the denser fan above the street light.
        for k in range(5):
            az=k*2.4+.35
            start=stem[4]+Vector((0,0,.24*k))
            tip=start+radial(az,.66,.75)
            near.branch([start,tip],[.022,.005],3)
            near.spray(tip,az,.61,1.32,1,.38)
            if k%2==0: far.spray(tip,az,.63,1.42,1,.42)
    for k in range(0 if pine else 4 if maple else 6):
        theta=k*TAU/6+rand(-.18,.18)
        center=stem[-1]+radial(theta,rand(.17,.66),rand(-.28,.53))
        size=rand(1.56,1.94)
        tile=rnd.randrange(4)
        tilt=rand(.18,.85)
        near.spray(center,theta,tilt,size,tile,0)
        far.spray(center,theta,tilt,size,tile,0)
        if tall:
            cap=center+radial(theta+.61,.08,.235)
            near.spray(cap,theta+1.37,.57,.92,(tile+1)%4,.51)
    # Waterfront planters. Keep the joint at paving level and the canopy's
    # root aligned, so independent instances can use a grate or the raised bed.
    for part in (near,far):
        rings=[(-.06,.89),(.33,.92),(.38,.97),(.44,.97),(.46,.92),(.42,.19)]
        n=16
        if part.far:
            n=8
            rings=[rings[0],rings[3],rings[-1]]
        idx=part.points([radial(TAU*k/n,r,z) for z,r in rings for k in range(n)],
                        [(0,0)]*(n*len(rings)))
        for row in range(len(rings)-1):
            for k in range(n):
                a=idx+row*n+k
                b=idx+row*n+(k+1)%n
                part.face((a,b,b+n,a+n),3)
    for i in range(15):
        az=i*TAU/15+rand(-.14,.14)
        base=radial(az,rand(.48,.69),rand(.61,.8))
        size=rand(.76,1.1)
        tilt=rand(.18,1.12)
        near.spray(base,az,tilt,size,i%4,rand(-.9,.9),4)
        near.spray(base,az+1.25,tilt*.83,size*.85,(i+1)%4,rand(-.9,.9),4)
        if i%2==0:
            far.spray(base,az,tilt,size*1.14,i%4,0,4)
    name=('Zelkova','Ginkgo','Matsu','Momiji')[species]
    return [near.make(name),far.make(name+'Far')]


objects=build_tree(0)+build_tree(1)+build_tree(2)+build_tree(3)
for i,obj in enumerate(objects):
    obj.location=((i//2)*7,(i%2)*7,0)
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'sources/trees.blend'),compress=True)
for obj in objects:
    obj.location=(0,0,0)
bpy.context.view_layer.update()
# The TypeScript foliage material loads the external atlas once for all trees.
leaves.node_tree.links.clear()
shrubs.node_tree.links.clear()
bpy.ops.export_scene.gltf(filepath=str(ROOT/'public/models/trees.glb'),export_format='GLB',
                          export_animations=False,export_cameras=False,export_lights=False,
                          export_texcoords=True,export_yup=True,export_materials='EXPORT')
