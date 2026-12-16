"""NIGHTRUN • rain at closing time. Blender 5.x, metres, front -Y.
Run with blender -b --factory-startup --python-exit-code 1 --python tools/build_promenade.py
"""
from pathlib import Path
from math import pi, cos, sin
from mathutils import Vector as V
import bpy

ROOT = Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
colors = {
    'Coat': 0x3D627B, 'Facing': 0x284056, 'Trouser': 0x1E2334, 'Sneaker': 0x252536,
    'Sole': 0xB4BCC6, 'Dermis': 0xCD926B, 'Hair': 0x291E24, 'Stitch': 0xC8B28B,
    'Silk': 0xBB3038, 'Gore': 0x8D2531, 'Steel': 0x7F889D, 'Phone': 0x97DAFF,
    'Scarf': 0xB76B38, 'Bag': 0x403139, 'Contact': 0x181827, 'Cup': 0xEBD4A7,
}
materials = []
for name, color in colors.items():
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*[((color >> k & 255)/255)**2.2 for k in (16,8,0)], 1)
    materials.append(m)
tau = 2*pi
def strip(mat, rows, closed=True, smooth=True, caps=False):
    start = len(verts)
    n = len(rows[0])
    for row in rows:
        verts.extend(row)
    def add(ids, m, sm):
        faces.append(tuple(ids))
        attrs.append((list(colors).index(m), sm))
    for j in range(len(rows)-1):
        for i in range(n if closed else n-1):
            a = start+j*n+i
            b = start+j*n+(i+1)%n
            add((a,b,b+n,a+n), mat(i) if callable(mat) else mat, smooth)
    if caps:
        add(reversed(range(start,start+n)),mat,False)
        add(range(len(verts)-n,len(verts)),mat,False)

def loft(mat, profile, n=8):
    strip(mat,[[(x+w*cos(i*tau/n), y+d*sin(i*tau/n), z) for i in range(n)]
               for x,y,z,w,d in profile], caps=True)

def ball(mat,c,rx,ry,rz,n=7):
    x,y,z=c
    loft(mat,[(x,y,z+rz*sin(a),rx*cos(a),ry*cos(a)) for a in (-1.28,-.53,.46,1.29)],n)

def cord(mat, path, radii, n=6):
    path = list(map(V,path))
    rows=[]
    for i,p in enumerate(path):
        t = (path[min(i+1,len(path)-1)]-path[max(i-1,0)]).normalized()
        u = (V((1,0,0)) if abs(t.x)<.89 else V((0,1,0))) if i==0 else u
        u = (u-u.dot(t)*t).normalized()
        v = t.cross(u)
        r = radii[i] if isinstance(radii,list) else radii
        rows.append([p+r*(u*cos(j*tau/n)+v*sin(j*tau/n)) for j in range(n)])
    strip(mat,rows,caps=True)

def umbrella():
    # An eight-gore canopy. Each pressed rib meets the hand grip at a
    # slight cant, giving it some asymmetry in profile.
    pole = [(-.174,-.24,1.15),(-.109,-.118,2.181)]
    cord('Steel',pole,.009)
    cord('Bag',[(-.172,-.236,1.14),(-.162,-.22,1.277)],.019)
    def tip(a,r,z):
        return (-.11+r*cos(a),-.118+r*sin(a),z-.072*r*cos(a)-.121*r*sin(a))
    cloth=[]
    for r,h in [(.01,2.14),(.268,2.09),(.466,2.006),(.564,1.897)]:
        cloth.append([tip(i*tau/16,r*(.95 if i%2 else 1),h+(.014 if i%2 else 0)) for i in range(16)])
    strip(lambda i:'Silk' if (i//2)%2==0 else 'Gore',cloth)
    for i in range(0,16,2):
        cord('Steel',[(p[0],p[1],p[2]-.004) for p in (row[i] for row in cloth)],.004,3)
        cord('Steel',[(-.119,-.137,1.979),cloth[1][i]],.004,3)
    ball('Steel',(-.11,-.118,2.15),.019,.019,.023,5)

def bind(start, joint, elbow=None, wrist=None):
    """Rigid tips and a smooth elbow bend, independent of cloth materials."""
    for i in range(start, len(verts)):
        flex = 1.
        if elbow is not None:
            axis = wrist-elbow
            flex = max(0., min(1., (V(verts[i])-elbow).dot(axis)/axis.length_squared))
        joints[i] = (joint, flex)

def figure(k):
    # Stagger the feet and shift the weight onto one hip. The normalised
    # garment patterns hang from the same shoulder and collar stations.
    hips = [.032,-.021,.02][k]
    strip('Contact',[[(-.62,.52,.005),(.62,.52,.005)],[(-.62,-.52,.005),(.62,-.52,.005)]],False)
    for s in (-1,1):
        x=s*[.123,.082,.154][k]
        y=s*[.086,-.061,-.052][k]
        loft('Sole',[(x,y-.04,.001,.058,.141),(x,y-.042,.033,.064,.147)])
        loft('Sneaker',[(x,y-.043,.031,.065,.148),(x,y-.04,.074,.064,.139),
                        (x,y,.116,.058,.085),(x,y,.149,.049,.066)])
        mid=s*.099+hips*.47
        loft('Trouser',[(x,y,.093,.068,.079),(x+.003,y,.155,.072,.078),
             (x,y,.18,.063,.073),(mid,y*.3-.04,.478,.082,.086),
             (mid,y*.28-.031,.533,.074,.08),(hips+s*.087,.015,.847,.106,.111),
             (hips+s*.078,.018,.967,.099,.118)])
    hem=[.605,.837,.766][k]
    width=[.217,.206,.233][k]
    loft('Coat',[(hips,0,hem,width+.018,.157),(hips,-.003,hem+.044,width+.014,.159),
         (hips,.005,.944,width,.145),(hips*.53,0,1.07,width-.035,.12),
         (.005,-.009,1.216,width-.014,.151),(0,-.006,1.36,width+.009,.137),
         (0,-.005,1.419,width-.041,.123),(0,-.02,1.471,.096,.089)],10)
    cord('Facing',[(hips,-.157,hem),(hips,-.144,.944),(hips*.53,-.124,1.07),
                   (0,-.159,1.22),(0,-.144,1.367),(0,-.096,1.455)],.008,4)
    loft('Dermis',[(0,-.022,1.427,.063,.066),(0,-.046,1.567,.061,.061)])
    for s in (-1,1):
        if k==0:
            elbow=(-.264,-.04,1.065) if s<0 else (.252,.043,1.053)
            wrist=(-.18,-.231,1.216) if s<0 else (.235,-.047,.812)
        elif k==1:
            elbow=(s*.247,-.041,1.091)
            wrist=(s*.061,-.264,1.252+.014*s)
        else:
            elbow=(-.242,.033,1.09) if s<0 else (.266,-.045,1.112)
            wrist=(-.135,-.089,.938) if s<0 else (.137,-.271,1.277)
        a=V((s*(width-.028),-.002,1.356)); b=V(elbow); c=V(wrist)
        arm=len(verts)
        cord('Coat',[a+V((0,0,.046)),a,a.lerp(b,.36),a.lerp(b,.94),b.lerp(c,.12),
                     b.lerp(c,.24),b.lerp(c,.91),c],[.048,.081,.082,.067,.071,.066,.061,.046],7)
        bind(arm, 2 if s<0 else 3, b, c)
        hand=len(verts)
        cord('Facing',[b.lerp(c,.906),c], [.061,.048])
        ball('Dermis',c,.038,.048,.054,6)
        if k==2 and s>0:
            for h in (1.268,1.282,1.296):
                cord('Dermis',[(.141,-.289,h),(.124,-.315,h),(.091,-.32,h)],.008,5)
        if k==1:
            cord('Dermis',[c,(s*.031,-.252,1.276),(s*.023,-.274,1.306)],.012,5)
        bind(hand, 2 if s<0 else 3)
    if k==0:
        shaft=len(verts)
        umbrella()
        bind(shaft,4)
        tote=len(verts)
        loft('Bag',[(.259,-.043,.451,.061,.161),(.26,-.041,.69,.073,.155)],6)
        cord('Bag',[(.257,.036,.68),(.237,-.036,.812),(.26,-.139,.682)],.009,4)
        bind(tote,5)
        loft('Scarf',[(0,-.027,1.397,.145,.132),(.008,-.033,1.457,.143,.141),
                      (-.009,-.043,1.517,.114,.107)])
    elif k==1:
        # A tilted handset; its upper face casts a faint blue light onto the chin.
        screen=len(verts)
        for m,w,d in [('Hair',.044,0),('Phone',.038,.007)]:
            strip(m,[[(-w,-.243+d,1.235),(w,-.243+d,1.235)],
                     [(-w,-.323+d,1.367),(w,-.323+d,1.367)]],False)
        bind(screen,6)
        ball('Facing',(0,.111,1.375),.169,.106,.113)
        for s in (-1,1):
            cord('Stitch',[(s*.058,-.099,1.437),(s*.051,-.156,1.331),(s*.049,-.162,1.291)],.005,4)
        pack=len(verts)
        ball('Bag',(0,.179,1.188),.177,.098,.234)
        for s in (-1,1):
            cord('Bag',[(s*.143,.152,1.291),(s*.128,.016,1.451),
                        (s*.127,-.105,1.376),(s*.164,-.099,1.18),(s*.184,.083,1.01)],.023,5)
        bind(pack,8)
    else:
        cup=len(verts)
        loft('Cup',[(.1,-.279,1.222,.033,.033),(.1,-.279,1.358,.048,.048)])
        loft('Hair',[(.1,-.279,1.358,.052,.052),(.1,-.279,1.376,.049,.049)])
        loft('Bag',[(.1,-.279,1.248,.038,.038),(.1,-.279,1.327,.047,.047)])
        bind(cup,7)
        loft('Facing',[(0,0,1.38,.152,.113),(0,.012,1.433,.148,.155),(0,-.012,1.477,.114,.112)])
    # Lapel piping, shoulder seams and the pale edge of the storm flap.
    if k==0:
        for s in (-1,1):
            cord('Facing',[(s*.092,-.113,1.435),(s*.131,-.122,1.343),
                           (s*.031,-.146,1.208)],.014,4)
        for z in (.765,.85,.935):
            ball('Steel',(hips-.043,-.146,z),.008,.006,.008,4)
    if k==2:
        for s in (-1,1):
            cord('Facing',[(s*.163,-.116,1.043),(s*.101,-.126,.926)],.009,4)
    # Ears, jaw, brow, nose and hairline are distinct silhouettes at street scale.
    start=len(verts)
    loft('Dermis',[(0,-.079,1.491,.047,.055),(0,-.057,1.544,.079,.091),
                   (0,-.051,1.61,.091,.101),(0,-.047,1.677,.089,.096),
                   (0,-.041,1.74,.052,.065)],12)
    for s in (-1,1):
        ball('Dermis',(s*.089,-.038,1.588),.017,.022,.031,5)
        cord('Hair',[(s*.016,-.15,1.628),(s*.053,-.134,1.634)],.003,4)
        ball('Hair',(s*.036,-.143,1.606),.01,.005,.0055,5)
    ball('Dermis',(0,-.147,1.582),.017,.024,.024,5)
    cord('Bag',[(-.021,-.15,1.545),(.021,-.15,1.545)],.002,4)
    loft('Hair',[(0,.018,1.541,.071,.048),(0,-.007,1.607,.1,.078),
                 (0,-.044,1.671,.107,.125),(.002,-.041,1.735,.092,.095),
                 (.006,-.032,1.765,.036,.042)],10)
    if k==0:
        ball('Hair',(0,.057,1.536),.105,.074,.142)
    elif k==1:
        ball('Hair',(-.012,.053,1.738),.076,.074,.077)
    else:
        loft('Scarf',[(0,-.041,1.648,.118,.136),(0,-.04,1.681,.122,.143),
                      (0,-.04,1.688,.114,.131),(0,-.04,1.709,.115,.129),
                      (0,-.033,1.776,.087,.103),(.014,-.019,1.801,.042,.051)])
    bind(start,1)
    turn=[.088,.096,-.259][k]
    pitch=[.011,.354,-.048][k]
    for i in range(start,len(verts)):
        x,y,z=verts[i]
        z-=1.5
        y,z=y*cos(pitch)-z*sin(pitch),y*sin(pitch)+z*cos(pitch)
        verts[i]=(x*cos(turn)-y*sin(turn),x*sin(turn)+y*cos(turn),1.5+z)

    # Offset the shoulder line slightly over the load-bearing leg.
    for i,(x,y,z) in enumerate(verts):
        t=min(1,max(0,(z-.812)/.94))
        verts[i]=(x+t*[-.033,.028,.052][k],y-t*[.016,.051,.019][k],z+t*x*.056)

for k,name in enumerate(('Parasol','Message','Coffee')):
    verts,faces,attrs,joints=[],[],[],{}
    figure(k)
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(verts,[],faces)
    # A single exact integer in a float accessor encodes joint and elbow
    # weight. The browser unpacks it to two bytes when combining submeshes.
    weights=[joint*256+round(255*flex) for joint,flex in
             (joints.get(i,(0,0)) for i in range(len(verts)))]
    mesh.attributes.new(name='_BIND',type='FLOAT',domain='POINT').data.foreach_set('value',weights)
    for m in materials: mesh.materials.append(m)
    for poly,(m,smooth) in zip(mesh.polygons,attrs):
        poly.material_index=m
        poly.use_smooth=smooth
    assert not mesh.validate()
    mesh.update()
    ob=bpy.data.objects.new(name,mesh)
    bpy.context.scene.collection.objects.link(ob)
    ob.location.x=(k-1)*1.8
    mesh.calc_loop_triangles()
    print(name,len(mesh.loop_triangles),'triangles')
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'sources/promenade.blend'),compress=True)
for ob in bpy.context.scene.objects: ob.location.x=0
bpy.context.view_layer.update()
bpy.ops.export_scene.gltf(filepath=str(ROOT/'public/models/promenade.glb'),export_format='GLB',
    export_yup=True,export_attributes=True,export_texcoords=False,export_lights=False,export_cameras=False,export_animations=False)
