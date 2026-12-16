"""Build the NIGHTRUN street fleet. Run with Blender --background --python tools/build_traffic.py.
Metres, +Y forward, Z up. Each piece is authored on the right then mirrored.
"""
from pathlib import Path
from math import sin, cos, pi, sqrt, copysign
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0

palette = dict(
    Enamel=0xB93D52, Glazing=0x142645, SideGlass=0x10192C, Trim=0x191F2C, Shadow=0x080D16,
    Brightwork=0x99ABBE, Tyre=0x10121C, Rotor=0x394153, Rim=0xBBC9DF,
    RedLens=0x800C20, TailLED=0xFF142A, StopLED=0xF9172A, DRL=0xDFF6FF,
    Projector=0xF4FCFF, Amber=0xFF8715, Plate=0xDBE2EB, Ink=0x213347,
    Sport=0x1F2534, SportLamp=0xEEF8FF, Touring=0x252C3B, Satin=0xAABACC, LightBar=0xFF142A,
    TourLamp=0xF4F5EE,
    FactoryPaint=0xb93d52, FactoryTrim=0x191f2c, FactoryVent=0x080d16, FactoryChrome=0x99abbe,
    SportVent=0x111424, TouringPanel=0xb93d52, SecondDoor=0x111425, SecondHandle=0x9aa7b9,
    Latch=0x16182a, Pull=0x95a7b7, Mullion=0x172339, SportRear=0xff1122, TailSpine=0xff253b,
    EstatePillar=0x17202e,
)
materials = {}
for name, color in palette.items():
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*[(((color >> i) & 255) / 255)**2.2 for i in (16, 8, 0)], 1)
    materials[name] = m

X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)


def mix(a, b, t):
    return a + (b - a) * t


def smooth(t):
    t = min(1., max(0., t))
    return t*t*(3-2*t)


def steps(n):
    return [i/n for i in range(n+1)]


class Mesh:
    def __init__(self):
        self.points, self.faces, self.surfaces = [], [], []

    def grid(self, rows, material, outward, smooth=True):
        """Loft rows of samples. Keep shared normals inside a panel, hard edges between panels."""
        first, stride = len(self.points), len(rows[0])
        for row in rows:
            assert len(row) == stride
            self.points.extend(Vector(p) for p in row)
        for i in range(len(rows)-1):
            for j in range(stride-1):
                k = first+i*stride+j
                ids = (k, k+1, k+stride+1, k+stride)
                a, b, c, d = [self.points[t] for t in ids]
                if (c-a).cross(d-b).dot(outward) < 0:
                    ids = ids[::-1]
                self.faces.append(ids)
                self.surfaces.append((material(i, j) if callable(material) else material, smooth))

    def box(self, mat, x, y, z, w, d, h):
        for axis, normal in enumerate((X, Y, Z)):
            for sign in (-1, 1):
                def corner(u, v):
                    factors = [sign, u, v]
                    return [c + span*.5*factors[(i-axis) % 3] for i, (c, span) in
                            enumerate(zip((x, y, z), (w, d, h)))]
                self.grid([[corner(u, v) for u in (-1, 1)] for v in (-1, 1)], mat, Vector(normal)*sign)

    def finish(self, name):
        mesh = bpy.data.meshes.new(name)
        # Share paint normals across matching shoulder, deck and bumper edges.
        # The other materials keep the hard boundaries of their bezels.
        if not self.far:
            shared = {}
            for i, (surface, smooth) in enumerate(self.surfaces):
                if surface != 'Enamel' or not smooth:
                    continue
                self.faces[i] = tuple(shared.setdefault(tuple(round(x, 6) for x in self.points[j]), j)
                                      for j in self.faces[i])
        mesh.from_pydata(self.points, [], self.faces)
        keys = list(dict.fromkeys(s for s, smooth in self.surfaces))
        for key in keys:
            mesh.materials.append(materials[key])
        for polygon, (s, smooth) in zip(mesh.polygons, self.surfaces):
            polygon.material_index = keys.index(s)
            polygon.use_smooth = smooth
        assert not mesh.validate()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        bpy.context.view_layer.objects.active = obj
        mirror = obj.modifiers.new('Centreline', 'MIRROR')
        mirror.merge_threshold = .0001
        bpy.ops.object.modifier_apply(modifier=mirror.name)
        obj.data.calc_loop_triangles()
        print(name, len(obj.data.loop_triangles), 'triangles')
        return obj


class Car(Mesh):
    def __init__(self, kind, far):
        super().__init__()
        self.kind, self.far = kind, far
        # Half width, bumper station, sill, axle, tyre radius, belt height, roof height.
        self.w, self.end, self.sill, self.axle, self.r, self.belt, self.roof = [
            (.934, 1.902, .155, 1.375, .335, .922, 1.394),
            (.893, 1.841, .168, 1.337, .318, .946, 1.529),
            (.953, 1.923, .204, 1.452, .378, 1.113, 1.729),
        ][kind]
        self.back, self.top_back, self.top_front, self.front = [
            (-1.664, -.703, .202, 1.146),
            (-1.788, -1.295, .362, 1.236),
            (-1.894, -1.354, .483, 1.516),
        ][kind]
        self.lip = [.789, .823, 1.019][kind]
        self.glass_w = self.w - [.128, .098, .118][kind]
        self.roof_w = self.w - [.35, .291, .302][kind]
        self.ts = [0, .78, .941, 1] if far else [0, .373, .616, .694, .792, .87, .932, .978, 1]
        self.bumper = self.ts if far else [0, .292, .448, .562, .616, .694, .765, .838, .9, .944, .98, 1]
        self.flank()
        self.cabin()
        for s in [-1, 1]:
            self.wheel(s*self.axle)
            self.end_panel(s)
        self.lights()
        self.details()
        self.options()
        if kind == 2:
            self.crossover()
        else:
            self.bodykit()

    def crossover(self):
        """Upright, broad-cornered nose with stepped daylight bars. The
        lower valance is flush with the wheel cladding on every version."""
        if self.far:
            self.band('Trim',1,0,.842,.234,.112,.025)
            self.band('Shadow',1,0,.519,.386,.526,.029)
            self.band('DRL',1,.458,.867,.892,.054,.034,.019)
            self.band('DRL',1,.752,.833,.596,.313,.037)
            self.band('TailLED',-1,.526,.852,.859,.062,.029)
            self.band('TailLED',-1,.743,.852,.621,.25,.037)
            return
        # A wraparound shoulder and two stacked projectors in each corner.
        self.housing(1,[(.472,.873,.931),(.579,.834,.965),(.633,.586,.973),
                       (.706,.557,.977),(.825,.565,.977),(.884,.618,.948),(.909,.827,.938)])
        self.ribbon('DRL',1,[(.452,.902,.925),(.567,.916,.945),(.78,.921,.955),
                   (.829,.904,.945),(.856,.881,.921),(.87,.861,.898)],.041)
        self.ribbon('DRL',1,[(.769,.578,.608),(.804,.575,.618),(.825,.591,.873),
                   (.847,.659,.917),(.864,.834,.889)],.044)
        for z in (.684,.811):
            self.projector(.718,z,.061)
        self.band('Amber',1,.867,.929,.781,.023,.034,.041)
        self.band('Trim',1,0,.482,.892,.047,.02)
        self.band('TourLamp',1,0,.492,.902,.021,.033)
        # Three interchangeable upper grilles framed between the lamps.
        mouth=[(0,.403,.877),(.351,.409,.877),(.465,.435,.862),
               (.527,.51,.835),(.557,.591,.751)]
        self.bezel(1,mouth,[(.041,-.013,'FactoryPaint'),(.026,.016,'FactoryChrome'),
                    (.013,.031,'FactoryTrim'),(0,.006,None)],'FactoryVent')
        for i in range(6):
            x=.041+i*.083
            self.ribbon('FactoryTrim',1,[(x,.47,.851),(x+.049,.478,.853)],.018)
            self.band('FactoryChrome',1,x,x+.009,.493,.349,.029)
        self.ribbon('SportVent',1,[(0,.374,.879),(.427,.375,.881),
                      (.548,.399,.852),(.591,.492,.758)],.032)
        for z in (.419,.609,.707,.811):
            self.band('Sport',1,0,.535,z,.032,.042)
        self.ribbon('Touring',1,[(0,.565,.876),(.419,.571,.868),
                    (.512,.604,.815),(.56,.681,.781)],.029)
        for z in (.62,.686,.75,.818):
            self.band('Satin',1,.15,.453,z,.014,.041)
        self.ribbon('TouringPanel',1,[(0,.371,.581),(.327,.373,.577),(.492,.426,.562)],.041)
        # Integrated lower bash plate and air intakes close the bottom corners.
        self.ribbon('Trim',1,[(0,.211,.374),(.425,.217,.378),(.621,.235,.426),
                    (.716,.232,.48),(.825,.234,.512),(.911,.229,.462),(.948,.212,.339)],.025)
        self.ribbon('Brightwork',1,[(0,.224,.277),(.399,.231,.287),(.54,.244,.335),
                    (.621,.296,.357),(.666,.352,.379)],.045)
        self.band('Shadow',1,0,.443,.306,.061,.039)
        self.ribbon('SportLamp',1,[(.637,.367,.392),(.752,.382,.405),(.831,.437,.448)],.049)
        self.ribbon('Satin',1,[(.647,.33,.354),(.761,.341,.369),(.85,.407,.438)],.051)
        # Molded stone guards continue into both wheel arches.
        self.grid([[(self.w+dx,u,h+(.038 if abs(u)>.93 else 0.)) for u in (-1.043,-.81,.79,1.043)]
                  for dx,h in [(-.023,.393),(.014,.356),(.018,.289),(.003,.266)]],'Trim',X)
        self.band('SportRear',-1,.562,.835,.395,.019,.04,.022)
        self.band('TailSpine',-1,.765,.801,.467,.195,.061,.047)
        self.band('LightBar',-1,0,.581,.888,.022,.046)
        self.grid([[Vector(self.rail(t,u))+Vector((.008,0,0)) for u in (.257,.276)]
                   for t in (.061,.36,.705,.91)],'EstatePillar',X)


    def bodykit(self):
        """Interchangeable bumper skins, lamp housings and diffuser blades."""
        k = self.kind
        h = self.sill
        top = [.534, .556, .609][k]
        if self.far:
            self.ribbon('SportVent',1,[(0,h+.065,top),(.642,h+.072,top-.04),(.827,h+.093,top-.073)],.049)
            self.ribbon('TouringPanel',1,[(0,h+.176,top+.04),(.621,h+.183,top+.015)],.061)
            return
        # Sport bumper: trapezoidal mesh, two isolated brake ducts, a low
        # carbon chin and a body-width black insert behind the rear lamps.
        self.bezel(1,[(0,h+.076,top),(.282,h+.081,top),(.467,h+.078,top-.011),
                   (.521,h+.089,top-.042),(.578,h+.11,top-.167)],
                   [(.045,-.031,'Sport'),(.032,.031,'Sport'),(.018,.039,'Sport'),(0,.017,None)],'SportVent')
        self.ribbon('Sport',1,[(.589,h+.069,top-.127),(.63,h+.085,top+.011),
                    (.757,h+.097,top+.038),(.831,h+.129,top+.017)],.038)
        for edge in (1,-1):
            self.grid([[self.fascia(edge,x,h+z+.034*(x/self.w)**3,d) for x in
                    (0,.402,.628,.812,self.w-.024)]
                    for d,z in [(.006,.064),(.105,.024),(.116,-.017),(.018,-.044)]],
                    'Sport',(0,edge,.23),False)
        for j in (0,1):
            y = top-.173+.041*j
            self.ribbon('Sport',1,[(.625,y,y+.016),(.712,y+.007,y+.021),
                        (.783,y+.03,y+.045)],.063)
        self.ribbon('Sport',-1,[(0,.608,.738),(.29,.621,.751),(.362,.661,.742)],.021)
        self.band('SportRear',-1,.587,.826,h+.206,.018,.055,.031)
        # The touring nose has a seamless painted upper mask, wrapping light
        # band, twin vertical vents, and a narrow satin-edged lower grille.
        self.grid([[self.fascia(1,x,y,d) for x in (0,.27,.415,.516,.693,.818)] for y,d in
                  [(h+.097,-.027),(h+.156,.044),(top-.063,.046),(top+.012,.037),(top+.04,-.013)]],
                  'TouringPanel',Y)
        self.ribbon('Touring',1,[(0,h+.038,h+.157),(.406,h+.04,h+.162),
                    (.563,h+.097,h+.161),(.628,h+.126,h+.154)],.057)
        self.ribbon('Satin',1,[(0,h+.049,h+.067),(.406,h+.051,h+.075),
                    (.568,h+.106,h+.124),(.635,h+.133,h+.142)],.066)
        self.ribbon('Touring',1,[(.645,h+.164,h+.207),(.703,h+.15,top-.041),
                    (.75,h+.172,top+.009),(.797,h+.229,top+.011)],.067)
        self.band('TourLamp',1,.722,.756,h+.186,top-h-.231,.078,.026)
        self.ribbon('Touring',-1,[(.624,.428,.471),(.748,.427,.565),(.779,.431,.731),
                    (.839,.479,.727)],.036)
        self.ribbon('TailSpine',-1,[(.654,.447,.464),(.759,.451,.482),(.786,.457,.717),
                    (.815,.49,.722)],.054)
        self.ribbon('Satin',-1,[(0,h+.054,h+.103),(.393,h+.053,h+.104),
                     (.495,h+.126,h+.153),(.641,h+.146,h+.155)],.053)
        # Additional upright window post breaks up the long estate quarter.
        self.grid([[Vector(self.rail(t,u))+Vector((.009,0,0)) for u in (.271,.289)]
                   for t in (.061,.36,.705,.91)],'EstatePillar',X)
        for x in (.117,.337,.477):
            self.box('Sport',x,-self.end-.308,h+.041,.024,.16,.115)

    def options(self):
        """Factory options are selected per vehicle inside the same draw."""
        k = self.kind
        # Coupe boot spoiler on short pylons, or a kicked-up roof extension.
        if k == 0:
            w, y, z = .804, -1.977, 1.122
            if self.far:
                self.grid([[(x, -2.005, h) for x in (.502, .547)] for h in (.925, 1.104)], 'Sport', -Vector(Y))
            else:
                self.grid([[(x, u, h) for u, h in [(-2.034, .928), (-1.941, .898),
                           (-1.955, 1.113), (-2.059, 1.111)]] for x in (.502, .547)], 'Sport', -Vector(Y))
                for x, facing in ((.502, -1), (.547, 1)):
                    self.grid([[(x, u, h) for u in span] for h, span in
                               [(.924, (-2.035, -1.94)), (1.106, (-2.063, -1.957))]],
                              'Sport', (facing, 0, 0))
        else:
            w, y, z = self.roof_w+.061, self.top_back-.161, self.roof+.026
        section = [(.135, -.046), (-.148, .018), (-.149, -.043), (.09, -.089)]
        blade = [[(w*t, y+u+.087*t*t, z+h-.063*t*t) for t in steps(1 if self.far else 6)]
                 for u, h in (section[:3] if self.far else section)]
        self.grid(blade, 'Sport', (0, -1, .5), False)
        if not self.far:
            self.grid([[blade[i][-1] for i in pair] for pair in ((0, 1), (3, 2))], 'Sport', X)
        if k==2:return
        self.band('LightBar', -1, 0., .454, (.745,.727,.784)[k], .024 if not self.far else .041, .043, .008)
        self.band('TourLamp', 1, .081, .446, (.686,.693,.769)[k], .018 if not self.far else .031, .048, .012)
        if not self.far:
            bottom = [.281,.287,.344][k]
            self.ribbon('SportLamp', 1, [(.677,bottom+.054,bottom+.07),(.75,bottom+.061,bottom+.085),
                        (.778,bottom+.084,bottom+.179),(.791,bottom+.115,bottom+.185)], .051)
            self.grid([[(self.w+dx, u, self.sill+h) for u in (-.98, .938)] for dx,h in
                      [(-.058,.092),(.012,.035),(.017,.001),(-.047,-.027)]], 'Sport', X, False)
            # Taper the brushed rocker molding up towards the rear wheel.
            self.grid([[(self.w-.007,u,self.sill+h+dy) for u,h in
                         [(-.94,.168),(-.67,.112),(-.13,.094),(.84,.108)]]
                       for dy in (0,.017)], 'Satin', X)
        if k == 1:
            # Curved anodized roof bars for the tall city hatch.
            hoops = [(-1.237,1.403),(-1.097,1.518),(-.514,1.576),(.047,1.529),(.274,1.394)]
            if self.far:
                hoops = hoops[::2]
            for x, normal in ((.478,-1),(.531,1)):
                self.grid([[(x,u,h+v) for u,h in hoops] for v in (0,.035)], 'Touring',(normal,0,0))
            self.grid([[(x,u,h+.035) for u,h in hoops] for x in (.478,.531)], 'Satin', Z)
        elif not self.far:
            self.band('Satin',1,.179,.429,.482,.018,.043)
            self.band('Satin',1,.214,.418,.431,.014,.043)

    def profile(self):
        # Common section through the bumper returns and the doors.
        lo = self.sill
        if self.kind==2:
            rows=[(lo,-.035,-.041),(lo+.082,.002,-.006)]
            if not self.far:
                rows += [(.393,-.017,.012),(.491,-.022,.019),(.582,-.009,.015),
                         (.733,.002,.012),(.873,.008,.004),(.972,.004,-.003)]
            return rows+[(self.lip,0,-.017)]
        rows = [(lo, -.08, -.096), (lo+.085, -.014, -.018)]
        if not self.far:
            rows += [(.391, -.032, -.016), (.491, -.022, -.019), (.548, -.008, .003),
                     (.602, .001, .006), (self.lip-.111, .006, -.019), (self.lip-.044, .009, -.027)]
        return rows + [(self.lip, 0, -.038)]

    def side(self, y, z):
        # Return the door scallop to a full section at both wheel openings.
        profile = self.profile()
        for (a, ax, _), (b, bx, _) in zip(profile, profile[1:]):
            if z <= b:
                break
        f = min(1, max(0, (z-a)/(b-a)))
        gap = self.r+.042
        inside = smooth((abs(y)-(self.axle-gap-.24))/.24)
        outside = smooth((self.end-abs(y))/(self.end-self.axle-gap))
        flare = inside*outside
        u = (z-self.sill)/(self.lip-self.sill)
        return self.w+mix(mix(ax, bx, f), .014*sin(pi*u), flare)

    def eyebrow(self, arc):
        """Carry the door's contour rows over the fender so specular
        highlights cross the seam without a sudden change in curvature."""
        columns = []
        for y, h in arc:
            heights = [h]+[z for z, _, _ in self.profile() if z > h+.001]
            first = len(self.points)
            self.points.extend(Vector((self.side(y, z), y, z)) for z in heights)
            columns.append(list(range(first, first+len(heights))))
        for a, b in zip(columns, columns[1:]):
            # A contour that terminates at the opening creates one triangle.
            while len(a) > len(b):
                self.faces.append((a[0], b[0], a[1]))
                self.surfaces.append(('Enamel', True))
                a = a[1:]
            while len(b) > len(a):
                self.faces.append((a[0], b[0], b[1]))
                self.surfaces.append(('Enamel', True))
                b = b[1:]
            for i in range(1, len(a)):
                self.faces.append((a[i-1], b[i-1], b[i], a[i]))
                self.surfaces.append(('Enamel', True))

    def flank(self):
        w, r, a, lo = self.w, self.r, self.axle, self.sill
        skirt = 'Trim' if self.kind == 2 else 'Enamel'
        n = 5 if self.far else 18
        gap = r+.042
        ends = [-self.end, -a+gap, a+gap]
        for start, end in zip(ends, [-a-gap, a-gap, self.end]):
            if self.far:
                rows = [[(w+dx, y, z) for y in (start, end)] for z, dx, _ in self.profile()]
            else:
                stations = ([start, start+.124, start+.26, 0, end-.26, end-.124, end]
                            if start < 0 < end else [start, mix(start, end, .5), end])
                rows = [[(self.side(y, z), y, z) for y in stations] for z, _, _ in self.profile()]
            self.grid(rows, lambda i, j: skirt if i == 0 else 'Enamel', X)
            if not self.far and start < 0 < end:
                self.box('Trim', w-.016, 0, lo+.041, .043, 2*end, .058)
                self.box('Brightwork' if self.kind == 2 else 'Enamel', w+.004, 0, lo+.067, .015, 2*end, .018)
        # Wheel openings follow the crown of each tyre. Return the inner edge
        # to a recessed dark liner so the road never shows through the car.
        for y in (-a, a):
            if self.kind==2:
                arc = [(y-gap*copysign(abs(cos(pi*t))**.793,cos(pi*t)),
                        r+gap*sin(pi*t)**.79) for t in steps(n)]
            else:
                arc = [(y-gap*cos(pi*t), r+gap*sin(pi*t)) for t in steps(n)]
            if self.far:
                self.grid([[(w, u, z) for u, z in arc], [(w, u, self.lip) for u, z in arc]], 'Enamel', X)
            else:
                self.eyebrow(arc)
                edge = [(y-gap, lo), *arc, (y+gap, lo)]
                def ring(dx, dr):
                    row = []
                    for u, z in edge:
                        rad = dr*(.714 if self.kind != 2 else 1)*(.63+.37*smooth((z-lo)/.21))
                        q = y+(u-y)*(1+rad/gap)
                        h = z+max(z-r, 0)*rad/gap
                        row.append((self.side(q, h)+dx, q, h))
                    return row
                # Roll a smooth cladding return into the dark inner liner.
                self.grid([ring(-.004, .062), ring(.016, .032), ring(.018, .009), ring(.008, 0)], skirt, X)
                # Vertical returns are closed by the flat walls below.
                self.grid([ring(.008, 0)[1:-1], ring(-.275, 0)[1:-1]], 'Shadow', (0, 0, -1))
            for side in (-1, 1):
                u = y+gap*side
                if self.far:
                    wall = [(w-.08, lo), (w-.014, lo+.085), (w-.016, r)]
                else:
                    wall = [(self.side(u, z)+.008, z) for z in [lo, lo+.085, r]]
                self.grid([[(x, u, z), (w-(.25 if self.far else .268), u, z)] for x, z in wall],
                          'Shadow', (0, -side, 0))
            self.grid([[(w-.254, u, z) for u, z in arc],
                       [(w-.254, u, lo) for u, z in arc]], 'Shadow', X)
        self.grid([[(x, y, lo) for x in (0, w-.08)] for y in (-self.end, self.end)], 'Shadow', (0, 0, -1))

    def rail(self, t, u):
        # A raked waist, tumblehome and a continuous rolled roof edge. Both
        # screens, both decks and the roof terminate on this same surface.
        a = mix(self.back, self.top_back, t)-.046*sin(pi*t)
        b = mix(self.front, self.top_front, t)+.053*sin(pi*t)
        bow = sin(pi*u)
        w = mix(self.glass_w, self.roof_w, t) + .054*sin(pi*t) + .034*bow
        h = self.belt + .078*(1-u)**3 - .021*bow
        top = self.roof - .113 + .069*bow
        return (w, mix(a, b, u), mix(h, top, t)+.047*sin(pi*t))

    def screen(self, s, t, x):
        w, y, h = self.rail(t, (s+1)/2)
        bow = mix(.142, .094, t)
        return (w*x, y+s*bow*(1-x*x), h+mix(.039, .067, t)*(1-x*x))

    def shoulder(self, edge):
        w, y, h = edge
        bottom = (self.w, y, self.lip)
        if self.far:
            return [bottom, edge]
        return [bottom, (mix(self.w, w, .087), y, mix(self.lip, h, .52)),
                (mix(self.w, w, .37), y, mix(self.lip, h, .865)), edge]

    def cabin(self):
        black = 'Trim' if self.kind == 1 else 'Enamel'
        levels = [0, 1] if self.far else [0, .029, .073, .36, .705, .886, .925, 1]
        # Curve the window corners and lean the B-post forward at its base.
        def spans(t):
            if self.far:
                return [0, .136, .507, .565, .94, 1]
            corner = .038*(max(0, (t-.70)/.225)**2+max(0, 1-t/.32)**2)
            pillar = mix(.522, [.475, .55, .532][self.kind], t)
            d = .5/(self.rail(t, 1)[1]-self.rail(t, 0)[1])
            rear = [.191, .129, .15][self.kind] + .025*t + corner
            return [0, rear-.035, rear, pillar-.147*d, pillar-.089*d,
                    pillar+.089*d, pillar+.147*d, .95-corner, .971-corner, 1]
        for s in (-1, 1):
            def wind(i, j):
                if self.far:
                    return 'Glazing' if j < 2 else black
                if j >= 7:
                    return black
                return 'Trim' if j == 6 or i in (0, 6) else 'Glazing'
            self.grid([[self.screen(s, t, x) for x in self.ts] for t in levels], wind, (0, s, 1))

        def roof(u, x):
            w, y, h = self.rail(1, u)
            return (w*x, y+.094*(2*u-1)*(1-x*x), h+.067*(1-x*x))
        self.grid([[roof(u, x) for x in self.ts] for u in spans(1)], black, Z)

        def side(i, j):
            if self.far:
                return [black, 'SideGlass', 'Mullion', 'SideGlass', black][j]
            if j in (0, 8) or i == 6:
                return black
            if i == 0:
                return 'Brightwork' if self.kind != 1 else 'Trim'
            if 2 <= i <= 4 and 3 <= j <= 5: return 'Mullion'
            return 'SideGlass' if 2 <= i <= 4 and j in (2, 6) else 'Trim'
        self.grid([[self.rail(t, u) for u in spans(t)] for t in levels], side, X)
        self.grid([self.shoulder(self.rail(0, u)) for u in spans(0)], 'Enamel', X)

    def wheel(self, y):
        w, r = self.w, self.r
        n = 10 if self.far else 22
        # Each cross section turns from tread into rounded sidewall, machined
        # lip, recessed rotor and hub. Spokes spin in the instance shader.
        profile = [(-.203, .97), (-.014, 1), (.002, .646), (.004, .01)]
        mats = ['Tyre', 'Tyre', 'Rim']
        if not self.far:
            profile = [(-.205, 1), (-.039, 1), (-.009, .953), (.006, .779),
                       (-.001, .716), (.007, .705), (.006, .648),
                       (-.008, .624), (-.009, .144), (.002, .001)]
            mats = ['Tyre']*4 + ['Brightwork', 'Rim', 'Trim', 'Rotor', 'Brightwork']
        for i, mat in enumerate(mats):
            rows = [[(w+offset, y+r*scale*cos(t*2*pi), r+r*scale*sin(t*2*pi)) for t in steps(n)]
                    for offset, scale in profile[i:i+2]]
            # Angle first, then radial profile, to face out on both tread and rim.
            first = len(self.points)
            self.points.extend(Vector(p) for row in rows for p in row)
            for j in range(n):
                k = first+j
                self.faces.append((k, k+1, k+n+2, k+n+1))
                self.surfaces.append((mat, True))

    def fascia(self, s, x, z, offset=0, skin=False):
        # Quarter-round plan at each corner. Evaluate the same section for
        # the brightwork and lamps, including the return onto the fender.
        t = min(1, x/self.w)
        rows = self.profile()
        for (a, ax, ay), (b, bx, by) in zip(rows, rows[1:]):
            if z <= b:
                break
        f = min(1, max(0, (z-a)/(b-a)))
        if self.kind==2 and s>0:
            # Keep the chin ahead of the shoulder, including the outer return.
            reach=.265+.018*smooth((.96-z)/.43)-.018*smooth((.273-z)/.067)
            depth=reach*(.126*(1.-t*t)+.874*sqrt(max(0.,1.-t**11)))
            if skin:depth-=.019*(1.-smooth((x-.478)/.091))*smooth((z-.359)/.085)*(1.-smooth((z-.804)/.093))
            return ((self.w+mix(ax,bx,f))*t+offset*t**5,self.end+depth+offset,z)
        reach = (.311 if self.kind==2 else .338) + mix(ay, by, f)
        depth = reach*(.29*(1-t*t)+.71*(1-t**6)**.5)
        if not self.far:
            # Press the front quarters around the air curtains. The tailgate
            # drops to a license recess above a full-width impact beam.
            fade = smooth((self.lip-z)/.065)*smooth((1-t)/.132)
            if s > 0:
                depth += fade*(.022*smooth((t-.43)/.15)-.041*(1-smooth((z-self.sill)/.115)))
                if skin:
                    intake = (1-smooth((x-.393)/.112))*(1-smooth((z-(.732 if self.kind==2 else .476))/.082))
                    curtain = smooth((x-.516)/.094)*(1-smooth((x-.78)/.066))*(1-smooth((z-.501)/.09))
                    depth -= fade*.074*(intake+curtain)
            else:
                depth += fade*(.017-.053*(1-smooth((x-.254)/.167))*(1-smooth((abs(z-.483)-.068)/.091)))
        return ((self.w+mix(ax, bx, f))*t+offset*t**5, s*(self.end+depth+offset), z)

    def end_panel(self, s):
        def row(z):
            return [self.fascia(s, self.w*t, z, skin=True) for t in self.bumper]
        def lower(i, j):
            if i == 0:
                return 'Trim'
            return 'Enamel'
        rows = [row(z) for z, _, _ in self.profile()]
        self.grid(rows, lower, (0, s, .1))
        # Roll the hood over the lights. A pair of ridges run up the nose
        # before flattening into the curved base of the windscreen.
        decks = []
        shoulders = []
        for f in ([0, 1] if self.far else [0, .475, .803, .94, 1]):
            deck = []
            for t, (x, y, z) in zip(self.bumper, rows[-1]):
                front = s > 0
                ridge = .029*max(0, 1-abs(t-.694)*8)*sin(pi*f) if front else 0
                edge = self.screen(s, 0, t)
                if not self.far:
                    # Match the coarser base of the windscreen exactly.
                    for a, b in zip(self.ts, self.ts[1:]):
                        if t <= b:
                            edge = Vector(self.screen(s, 0, a)).lerp(Vector(self.screen(s, 0, b)), (t-a)/(b-a))
                            break
                roll = .032*(1-t*t) + .022 if front else .015
                deck.append((mix(edge[0], x, f*f), mix(edge[1], y, f),
                             mix(edge[2], z, f*f) + ridge + roll*sin(pi*f**3)))
            decks.append(deck)
            if f < 1:
                shoulders.append(self.shoulder(deck[-1]))
        self.grid(decks, 'Enamel', (0, s*.24, 1))
        if not self.far and s > 0:
            # Fine shut line just outboard of the power bulge.
            self.grid([[(row[6][0]+dx, row[6][1], row[6][2]+.004) for row in decks[:-1]]
                       for dx in (-.004, .004)], 'Trim', Z)
        self.grid(shoulders, 'Enamel', X)
        # Fan into a single point at the end of the shoulder.
        for a, b in zip(shoulders[-1], shoulders[-1][1:]):
            i = len(self.points)
            self.points.extend(map(Vector, (a, b, rows[-1][-1])))
            self.faces.append((i, i+1, i+2) if s == -1 else (i+2, i+1, i))
            self.surfaces.append(('Enamel', True))

    def ribbon(self, mat, s, path, offset=.011):
        """Strip of (lateral position, bottom, top) stations on a curved bumper."""
        self.grid([[self.fascia(s, x, heights[k], offset) for x, *heights in path]
                   for k in (0, 1)], mat, (0, s, 0))

    def band(self, mat, s, a, b, h, width, offset=.011, lift=0):
        n = max(1, round((b-a)*(6 if self.far else 11)))
        self.ribbon(mat, s, [(mix(a, b, t), h+lift*t, h+lift*t+width) for t in steps(n)], offset)

    def bezel(self, s, path, layers, face):
        # A tapered outline rolled into a real return. Outlines that meet the
        # centreline remain open there so they join the mirrored half cleanly.
        def ring(pad, depth):
            def point(i, top):
                x, a, b = path[i]
                if i == 0 and x:
                    x -= pad
                if i == len(path)-1:
                    x += pad
                return self.fascia(s, x, min(self.lip-.002, b+pad) if top else a-pad, depth)
            ids = range(len(path))
            row = [point(i, False) for i in ids]+[point(i, True) for i in reversed(ids)]
            return row + [row[0]] if path[0][0] else row
        self.grid([ring(w, d) for w, d, _ in layers], lambda i, j: layers[i][2], (0, s, 0))
        self.ribbon(face, s, path, layers[-1][1])

    def housing(self, s, path):
        # Satin knife edge, black inner well and a soft painted eyebrow.
        self.bezel(s, path, [(.022,-.012,'Enamel'),(.016,.019,'Enamel'),
                            (.011,.026,'Trim'),(0,.012,None)],
                   'Shadow' if s > 0 else 'Trim')

    def projector(self, x, z, r):
        # Annular reflector, dark iris and a small hot core. The aperture
        # is intentionally smaller than the bowl to maintain LED separation.
        def ring(scale, depth):
            return [self.fascia(1, x+r*scale*cos(t*2*pi), z+r*scale*sin(t*2*pi), depth)
                    for t in steps(10)]
        self.grid([ring(1.04,.015), ring(.95,.03), ring(.72,.028),
                   ring(.51,.024), ring(.01,.036)],
                  lambda i, j: ['Trim', 'Brightwork', 'Shadow', 'Projector'][i], Y)

    def intake(self):
        k = self.kind
        if k == 2:
            # The crossover uses a tall, chamfered cooling mouth and a satin
            # skid plate. The compact cars use a shorter, wider lower opening.
            path = [(0,.327,.768),(.248,.327,.768),(.354,.337,.756),
                    (.4,.356,.721),(.434,.407,.634),(.452,.503,.596)]
        else:
            path = [(0,.271,.539),(.286,.272,.538),(.366,.281,.528),
                    (.415,.296,.496),(.454,.322,.427),(.461,.346,.392)]
            self.ribbon('Trim', 1, [(0,.653,.746),(.237,.65,.719),(.38,.663,.697)], .022)
        self.bezel(1, path, [(.041,-.051,'Enamel'),(.033,.001,'Enamel'),
                             (.024,.018,'Trim'),(.013,.02,'Brightwork'),
                             (.007,.016,'Trim'),(0,-.011,None)], 'Shadow')
        for i in range(7 if k == 2 else 4):
            h = (.36 if k == 2 else .31)+i*.056
            span = (.435-.01*abs(i-3)) if k == 2 else (.433-.012*abs(i-1))
            self.band('Trim', 1, 0, span, h, .022, .015)
            if k == 2 and i >= 4:
                self.band('Brightwork', 1, .094, span-.018, h, .005, .018)
        if k == 2:
            self.ribbon('Brightwork', 1, [(0,.256,.296),(.302,.256,.296),
                        (.432,.264,.301),(.51,.302,.32),(.558,.326,.329)], .029)
        bottom = [.281,.287,.344][k]
        side = [(.571,bottom+.021,.475),(.594,bottom+.004,.502),(.71,bottom+.014,.539),
                (.773,bottom+.034,.541),(.804,bottom+.083,.518),(.814,bottom+.111,.489)]
        self.bezel(1, side, [(.037,-.047,'Enamel'),(.027,.008,'Enamel'),
                             (.018,.024,'Trim'),(.009,.021,'Trim'),(0,.003,None)], 'Shadow')
        for h in [.064, .101]:
            self.ribbon('Trim', 1, [(.58,bottom+h,bottom+h+.014),
                        (.704,bottom+h+.016,bottom+h+.03),(.795,bottom+h+.048,bottom+h+.061)], .025)
        self.ribbon('Brightwork', 1, [(.573,bottom+.022,bottom+.032),(.61,bottom+.016,bottom+.032),
                    (.73,bottom+.036,bottom+.054),(.773,bottom+.06,bottom+.077),
                    (.794,bottom+.099,bottom+.116)], .038)

    def tailgate(self):
        k = self.kind
        # A body-colour release ledge above the plate recess and a lower
        # valance with two rolled, deeply shaded corner vents.
        self.bezel(-1, [(0,.387,.573),(.201,.387,.573),(.237,.4,.57),(.26,.463,.557)],
                   [(.041,-.017,'Enamel'),(.022,.018,'Enamel'),
                    (0,.007,None)], 'Trim')
        self.band('Brightwork', -1, 0,.217,.571,.012,.026)
        self.band('Shadow', -1, 0,.106,.59,.015,.025)
        base = [.189, .206, .265][k]
        path = [(0,base,base+.119),(.318,base,base+.117),(.498,base+.004,base+.145),
                (.631,base+.008,base+.165),(.726,base+.015,base+.154),(.815,base+.04,base+.083)]
        self.bezel(-1, path, [(.027,-.013,'Enamel'),(.018,.018,'Trim'),(0,.011,None)], 'Shadow')
        self.band('Brightwork' if k else 'Trim', -1, 0, .416, base+.085, .018, .028)
        for v in (.092,.26,.404):
            self.band('Trim', -1, v,v+.023,base+.003,.084,.027)
        self.bezel(-1, [(.52,base+.044,base+.089),(.54,base+.035,base+.105),
                    (.657,base+.04,base+.123),(.701,base+.059,base+.109)],
                   [(.016,.022,'Brightwork'),(.01,.036,'Trim'),(0,.022,None)], 'Shadow')
        self.band('RedLens', -1, .568,.816,base+.185,.025,.02,.037)
        self.band('StopLED', -1, .627,.804,base+.187,.013,.026,.029)
        # Follow the shut line up into the quarter glass.
        edge = [(.302,.389),(.43,.395),(.514,.416),(.552,.451),(.561,.527),(.585,.618)]
        self.grid([[self.fascia(-1,x+dx,z,.008) for x,z in edge]
                   for dx in (-.004,.004)], 'Trim', (0,-1,0))

    def lights(self):
        k = self.kind
        # Three different optical signatures. Leave enough apparent area at
        # distance for multisampling and bloom to preserve the light clusters.
        if self.far:
            if k==2:
                self.band('Plate',-1,0,.183,.438,.149)
                return
            self.band('DRL', 1, .401, .802, .658, .092, .032, .04)
            self.band('TailLED', -1, .39, .813, .695, .104, .038, .028)
            if k == 0:
                self.band('TailLED', -1, 0, .392, .74, .042)
            self.band('Shadow', 1, 0, .495, .305, .23)
            self.band('Plate', -1, 0, .183, .438, .149)
            return
        if k == 0:
            self.band('Trim', -1, 0, .42, .648, .135)
            self.housing(-1, [(.32,.716,.756),(.418,.639,.766),(.649,.647,.772),
                              (.797,.672,.778),(.872,.721,.781)])
            self.band('TailLED', -1, 0, .843, .732, .022, .034, .011)
            self.ribbon('TailLED', -1, [(.366,.714,.72),(.442,.659,.7),
                        (.618,.669,.704),(.775,.697,.718),(.834,.735,.748)], .032)
            self.band('StopLED', -1, .462, .735, .709, .017, .029)
            self.housing(1, [(.294,.664,.696),(.428,.585,.704),(.63,.59,.734),
                             (.788,.623,.756),(.889,.687,.774)])
            self.band('DRL', 1, .335, .864, .663, .024, .034, .082)
            self.band('DRL', 1, .357, .459, .661, .021, .034, -.049)
            for x in (.535, .689):
                self.projector(x, .648+(x-.535)*.18, .04)
        elif k == 1:
            self.housing(-1, [(.291,.714,.744),(.327,.688,.755),(.418,.652,.768),(.611,.611,.791),
                              (.733,.607,.805),(.811,.647,.8),(.848,.705,.777)])
            self.ribbon('TailLED', -1, [(.32,.717,.735),(.48,.727,.75),(.672,.747,.768),
                        (.755,.748,.774),(.814,.735,.761)], .033)
            self.ribbon('TailLED', -1, [(.42,.676,.685),(.622,.635,.652),(.705,.633,.653),
                        (.777,.658,.695),(.812,.711,.752)], .034)
            for x in (.502,.584,.666):
                self.band('StopLED', -1, x, x+.047, .681, .019, .032, .022)
            self.band('Trim', -1, 0, .343, .691, .065, .02)
            self.band('RedLens', -1, 0, .377, .726, .012, .03)
            self.housing(1, [(.36,.653,.693),(.448,.586,.724),(.661,.587,.776),
                             (.756,.614,.799),(.842,.717,.789)])
            self.band('DRL', 1, .395, .773, .66, .032, .033, .11)
            self.ribbon('DRL', 1, [(.517,.615,.632),(.676,.61,.644),(.762,.646,.689),
                        (.816,.729,.775)], .034)
            self.projector(.606, .681, .048)
        else:
            self.band('Trim',-1,0,.538,.833,.103,.024)
            self.housing(-1,[(.371,.848,.903),(.463,.814,.939),(.633,.791,.94),
                        (.717,.625,.938),(.844,.618,.927),(.906,.729,.901)])
            self.band('TailLED',-1,.417,.847,.877,.038,.041,.006)
            self.ribbon('TailLED',-1,[(.679,.823,.84),(.738,.687,.838),
                        (.812,.663,.831),(.854,.677,.881)],.037)
            self.band('StopLED',-1,.47,.706,.828,.028,.047,.005)
        for s in (-1, 1):
            if k!=2 or s<0:
                self.band('Amber' if s > 0 else 'RedLens', s, self.w-.071, self.w-.008,
                          [.684,.706,.801][k], .026, .027, .028)
            # A small split diamond emblem.
            self.ribbon('Brightwork', s, [(0, .679, .75), (.071, .725, .733)], .036)
            self.ribbon('Ink', s, [(0, .701, .732), (.042, .723, .728)], .04)
        self.tailgate()
        start = len(self.surfaces)
        if k!=2:self.intake()
        codes = dict(Enamel='FactoryPaint',Trim='FactoryTrim',Shadow='FactoryVent',Brightwork='FactoryChrome')
        for i in range(start,len(self.surfaces)):
            material, smooth = self.surfaces[i]
            self.surfaces[i] = (codes[material],smooth)
        # Plates sit inside a dark mount, with the rear tucked into the hatch.
        for s in (-1, 1):
            depth = self.end+((.328 if s<0 else .346) if k==2 else (.347 if s < 0 else .389))
            def plate(mat, x, z, h, d):
                self.grid([[(t, s*(depth+d), u) for t in (0, x)] for u in (z, z+h)], mat, (0, s, 0))
            plate('Trim', .215, .396, .176, 0)
            plate('Plate', .198, .408, .152, .004)
            plate('Ink', .112, .522, .013, .007)
            self.grid([[(.215, s*(depth+d), h) for h in (.396,.572)] for d in (-.065, 0)], 'Trim', X)
            self.grid([[(x, s*(depth+d), .572) for x in (0,.215)] for d in (-.065, 0)], 'Trim', Z)

    def details(self):
        if self.far:
            return
        k, w = self.kind, self.w
        # Painted mirror caps, black stems and indicator slit.
        y, z = self.front-.327, self.belt+.062
        self.box('Trim', w-.057, y, z-.018, .19, .07, .041)
        self.box('Trim', w+.049, y, z, .201, .132, .082)
        self.grid([[(w+.048+u*.105, y+v*(1-.39*u*u), z+h-.034*u*u)
                    for u in (-1, -.67, 0, .67, 1)] for v, h in
                    [(-.067, .047), (-.051, .072), (.018, .078), (.066, .052), (.075, .011)]],
                  'Enamel', (0, 1, 1))
        self.box('Brightwork', w+.059, y-.069, z+.009, .148, .011, .069)
        self.box('Amber', w+.115, y+.069, z+.021, .054, .008, .012)
        # Panel shut lines follow the belt, door scallop and rocker.
        pillar = self.rail(0, .522)[1]
        for y, bend in [(-.876, -.276), (pillar+.048, -.048), (.894, .156)]:
            # Sample the actual contour rows of each body. A straight span
            # between rows can sink into the crossover's convex door skin.
            path = []
            start = self.sill+.082
            for z, _, _ in self.profile()[1:]:
                u = y+bend*smooth((z-start)/(self.lip-start))
                path.append((self.side(u, z)+.005, u, z))
            belt = self.rail(0, (y+bend-self.back)/(self.front-self.back))
            path.extend((x+.003, u, z+.002) for x, u, z in self.shoulder(belt)[1:])
            self.grid([[(x, u+t, z) for x, u, z in path] for t in (-.0047, .0047)],
                      'SecondDoor' if y<-.7 else ('Latch' if y<.6 else 'Trim'), X)
        for y in [-.879, pillar+.193]:
            self.box('SecondDoor' if y<-.7 else 'Latch', w+.004, y, self.lip-.061, .022, .182, .034)
            self.box('SecondHandle' if y<-.7 else 'Pull', w+.016, y, self.lip-.051, .022, .153, .024)
        if k == 0:
            blade = [[(.783*t, y+.092*t*t, self.belt+dz-.074*t*t) for t in steps(6)]
                     for y, dz in [(-1.874, .058), (-2.096, .094), (-2.108, .055), (-2.02, -.048)]]
            self.grid(blade, 'Enamel', (0, -1, .3))
            self.grid([[blade[i][-1] for i in pair] for pair in ((0, 1), (3, 2))], 'Enamel', X)
            self.box('StopLED', .146, -2.108, self.belt+.074, .292, .015, .026)
        else:
            blade = [[(self.roof_w*t, self.top_back+dy+.058*t*t, self.roof+dz-.067*t*t-.046)
                      for t in steps(6)] for dy, dz in [(.083, .016), (-.185, .028),
                      (-.195, -.028), (-.07, -.092), (.016, -.097)]]
            self.grid(blade, lambda i, j: 'Enamel' if i == 0 else 'Trim', (0, -1, .14))
            self.grid([[blade[i][-1] for i in pair] for pair in ((0, 1), (3, 2))], 'Trim', X)
            self.box('StopLED', .142, self.top_back-.195, self.roof-.052, .284, .016, .032)
            # Rear glass lip and recessed rubber molding.
            self.grid([[Vector(self.screen(-1,t,x))+Vector((0,-.006,.002)) for x in self.ts[:-1]]
                       for t in (.008,.052)], 'Trim', (0,-1,.3))
            self.box('Trim', .084, self.back-.158, self.belt+.12, .168, .044, .026)
        if k == 2:
            # Roof rails die into the curved roof above the door frames.
            rail = [(-1.259,1.597),(-1.101,1.683),(-.724,1.718),
                    (-.286,1.734),(.123,1.693),(.368,1.602)]
            for dx in (-.027, .027):
                self.grid([[(.595+dx, y, z+h) for y, z in rail] for h in (0, .031)],
                          'SecondDoor', (dx, 0, 0))
            self.grid([[(.595+dx, y, z+.031) for y, z in rail] for dx in (-.027, .027)],
                      'SecondHandle', Z)


def bake_contacts(mesh):
    """Cosine-weighted, short-range ambient visibility for the near cars."""
    # Hidden optional pieces must never cast a permanent shadow onto stock paint.
    optional = {'Sport','SportLamp','Touring','Satin','LightBar','TourLamp','SportVent','TouringPanel',
                'EstatePillar','SportRear','TailSpine','SecondDoor','SecondHandle','Latch','Pull'}
    tree = BVHTree.FromPolygons([v.co for v in mesh.vertices],
        [f.vertices[:] for f in mesh.polygons if mesh.materials[f.material_index].name not in optional])
    samples = []
    for i in range(32):
        r = sqrt((i+.5)/32)
        angle = i*2.39996323
        samples.append(Vector((r*cos(angle), r*sin(angle), sqrt(1-r*r))))
    values = []
    radius = .218
    for v in mesh.vertices:
        if v.normal.length < .1:
            values.append(1.)
            continue
        rot = v.normal.to_track_quat('Z', 'Y')
        p = v.co+v.normal*.002
        occluded = 0.
        for sample in samples:
            distance = tree.ray_cast(p, rot @ sample, radius)[3]
            if distance is not None:
                occluded += 1-distance/radius
        values.append(max(.15, 1-1.16*occluded/len(samples)))
    # Limit filtering to neighbouring features. A long quad on the door
    # must not drag the dark opening of the wheel well over the panel.
    sums, weights = [3*a for a in values], [3.]*len(values)
    for edge in mesh.edges:
        i, j = edge.vertices
        w = 1-smooth((mesh.vertices[i].co-mesh.vertices[j].co).length/.185)
        sums[i] += values[j]*w
        sums[j] += values[i]*w
        weights[i] += w
        weights[j] += w
    values = [total/weight for total, weight in zip(sums, weights)]
    mesh.attributes.new(name='_AO', type='FLOAT', domain='POINT').data.foreach_set('value', values)
    mesh.update()


for lod in (False, True):
    for kind, label in enumerate(('Fastback', 'Hatch', 'Cross')):
        ob = Car(kind, lod).finish(label + ('Far' if lod else ''))
        if not lod:
            bake_contacts(ob.data)
        ob.location = ((kind-1)*3.4, 6 if lod else 0, 0)
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'sources/traffic.blend'), compress=True)
for ob in bpy.context.scene.objects:
    ob.location = (0, 0, 0)
bpy.context.view_layer.update()
bpy.ops.export_scene.gltf(filepath=str(ROOT/'public/models/traffic.glb'), export_format='GLB',
    export_animations=False, export_yup=True, export_cameras=False, export_lights=False,
    export_attributes=True, export_texcoords=False)
