"""Offline atmosphere bake. Run python3 tools/build_sky.py with a C++17 compiler,
NumPy, SciPy and Pillow. No images or texture downloads are required."""
import math
import os
from pathlib import Path
from random import Random
from subprocess import run
from tempfile import TemporaryDirectory
import argparse

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import gaussian_filter, map_coordinates

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / 'public' / 'textures'
W, H = 6144, 1280
HORIZON = H / 1.029
AZ = ((np.arange(W,dtype='float32')+.5) / W-.5) * math.tau
ELEVATION = 1 - (np.arange(H,dtype='float32')+.5) / H * 1.029
EAST = np.exp((np.cos(AZ-1.6)-1)*1.6)
WEST = np.exp((np.cos(AZ+1.28)-1)*1.62)
RGB = np.float32

def smooth(lo, hi, x):
    t = np.clip((x-lo)/(hi-lo), 0., 1.)
    return t*t*(3.-2.*t)

def mix(a, b, k):
    return a + (b-a)*k

def colors(hexes):
    return np.array([list(bytes.fromhex(c)) for c in hexes.split()], np.float32)

def gradient(knots, values):
    return np.array([np.interp(ELEVATION, knots, channel) for channel in colors(values).T], np.float32).T

def sky(raw):
    """Screen-space radiances for the same palette used by the scene's shaders."""
    knots = [-.029, 0., .04, .078, .13, .185, .25, .315, .40, .55, .78, 1.]
    midday = gradient(knots,'6f6286 eb9998 e88596 c5679e 894a99 564494 323c84 223776 16275d 0e1940 080e2a 070c21')
    sunset = gradient(knots,'986782 fdc48c fda27b f47a71 cc5378 904387 4a3879 2e326a 182553 0f1a43 0b1130 070c21')
    shadow = gradient(knots,'5a6091 ae8fa5 a576a8 7d65ab 51579f 384e95 24407e 192f67 102453 0b173d 090e29 070c21')
    cloud = gradient(knots,'5c4a72 784666 723d69 5d3668 452d65 2c2455 1e2353 171e49 101937 0b1028 060b20 060921')
    result = np.empty((H,W,3), dtype=np.uint8)
    dx, dz = np.sin(AZ), -np.cos(AZ)
    # Process bands independently so generation also fits on small machines.
    for start in range(0,H,80):
        sl = slice(start,min(start+80,H))
        y = ELEVATION[sl,None]
        xy = np.sqrt(np.maximum(0.,1.-y*y))
        mx = dx * xy + .021
        my = y - .282
        mz = dz * xy + .959
        halo = np.exp(-(mx*mx+my*my+mz*mz)*19.)
        a, direct, ambient, ice = np.moveaxis(raw[sl].astype(np.float32)/255, 2, 0)
        # At dusk the western sky holds a warm scattering lobe beneath blue haze.
        base = mix(midday[sl,None,:],sunset[sl,None,:],WEST[:,None])
        base = mix(base,shadow[sl,None,:],EAST[:,None])
        warmth = (.31+.69*WEST)*smooth(.50,.04,y)
        cirrus = .66*ice * smooth(.043,.175,y)
        base += cirrus[:,:,None]*(RGB([21,24,48])+warmth[:,:,None]*RGB([27,8,0]))
        base += halo[:,:,None]*RGB([11,19,26])
        # The low shell is illuminated from below and the western horizon.
        coverage = a*smooth(.046,.089,y)
        distant = .85 * smooth(.265,.055,y)
        dark = cloud[sl,None,:] + (1.-EAST[:,None])*RGB([8,2,1])
        lit = direct/(.001+a)
        skyfill = ambient/(.001+a)
        shine = RGB([20,27,51]) + warmth[:,:,None] * RGB([148,62,37])
        shade = dark + (lit**.85)[:,:,None]*shine + skyfill[:,:,None]*RGB([40,26,62])
        shade += (lit*halo)[:,:,None]*RGB([49,74,112])
        shade += ((1.-a)*halo)[:,:,None]*RGB([63,78,108])
        shade = mix(shade,base,distant[:,:,None])
        out = mix(base,shade,coverage[:,:,None])
        out *= .87 + .13*smooth(.41,.094,y[:,:,None])
        result[sl] = np.clip(out+.5,0.,255.)
    return result

def periodic(rng, count, n=W, order=3):
    samples = rng.uniform(-1,1,count)
    return map_coordinates(samples, [np.arange(n)*count/n], mode='grid-wrap', order=order).astype(np.float32)

def mountains(view):
    """Three separate watersheds, with an eroded volcanic cone to the northwest."""
    rng = np.random.default_rng(935)
    start = int(HORIZON-260)
    img = view[start:].astype(np.float32)
    h = ELEVATION[start:,None]
    row, col = np.indices(h.shape[:1]+(W,),dtype=np.float32)
    # Wind-cut slopes use a 2-D warped field projected down from each ridgeline.
    def rock(x,y,scale):
        grid=rng.uniform(-1.,1.,(int(178*scale),int(4900*scale))).astype(np.float32)
        return map_coordinates(grid,[y*(grid.shape[0]/row.shape[0]),x*(grid.shape[1]/W)],
                               mode='grid-wrap',order=1)
    broad=rock(col,row,.028)
    fine=rock(col+3*broad,row,.165)
    gravel=rock(col+5*fine,row,.81)
    for i, mean in enumerate([.087,.056,.03]):
        ridge = np.zeros(W,np.float32)+mean
        for level in range(9):
            ridge += .033*(.85**i)*(.682**level)*periodic(rng,(8+i*3)*2**level,order=1)
        rocky = (.47*periodic(rng,87)+.32*periodic(rng,218)+.21*periodic(rng,577))
        # Small gullies running down the folded faces catch the last reflected light.
        summit = np.zeros(W)
        if i == 0:
            radius = np.maximum(0.,np.abs(AZ+.91)-.015)
            summit = .174*np.exp(-radius*4.22) + .017 + .005*rocky + .0019*periodic(rng,1238)
            ridge = np.maximum(ridge,summit)
        drop = np.maximum(0.,ridge-h)
        cols = col - 816*drop*(.16*rocky+.68*periodic(rng,32)+.30*broad) + 2.6*fine
        flanks = .48*broad+.25*fine+.14*gravel
        flanks += .43*rock(cols,row+fine*3,.088)+.28*rock(cols,row,.345)
        flanks *= np.exp(-drop*16)
        low = [RGB([107,75,127]),RGB([77,62,114]),RGB([51,49,89])][i]
        warmth = RGB([43,7,-2])*WEST[:,None]-RGB([19,1,-12])*EAST[:,None]
        body = low+warmth*(1.-i*.25)+flanks[:,:,None]*RGB([17,13,16])
        body += smooth(0,.11,drop)[:,:,None]*RGB([27,13,19])
        if i==0:
            # Radial snow chutes break up the summit and broad lower shoulder.
            sweep=col-(AZ+.91)*np.clip(.187-h,0.,.14)*5250.+6*broad+2*fine+.76*gravel
            crags=.42*rock(sweep,row,.13)+.39*rock(sweep,row,.31)+.28*gravel+.38*flanks
            light = smooth(-.033,.07,-(AZ+.91)) + .4
            snow = smooth(.147,.163,h + .041*crags + .008*rocky)*smooth(.133,.156,summit)
            body += (snow*light)[:,:,None]*RGB([69,62,55])
            body += crags[:,:,None]*RGB([43,33,41])*smooth(.105,.175,summit)[:,None]
        img = mix(img,body,smooth(-.00065,.00065,ridge-h)[:,:,None])
    view[start:] = np.clip(img+.5,0.,255.)

def skyline(view):
    """Bake windows, relay masts and dock lights at high resolution, then
    prefilter before export. A window narrower than one pixel still contributes."""
    rng = Random(425163)
    random = rng.random
    scale=3
    start=int(HORIZON)-154
    horizon=(HORIZON-start)*scale
    region=Image.fromarray(view[start:])
    size=(W*scale,region.height*scale)
    region=region.resize(size,Image.Resampling.BILINEAR)
    glow=Image.new('RGB',size)
    d,g=ImageDraw.Draw(region),ImageDraw.Draw(glow)
    def color(a):
        return tuple(np.clip(a,0,255).astype(int))
    lights=[(255,189,126),(253,170,96),(255,215,171),(181,225,255),(109,201,255)]
    hubs=np.zeros(W,np.float32)
    for az,spread,amount in [(-2.95,.07,.48),(-2.46,.17,.63),(-1.75,.09,.79),(-1.36,.12,.4),
                             (-.54,.059,.56),(-.04,.21,.74),(.60,.09,1.),(1.23,.145,.82),(1.64,.09,.36),
                             (2.23,.12,.73),(2.67,.056,.53)]:
        hubs+=amount*np.exp((np.cos(AZ-az)-1)/(spread**2))
    hubs+=periodic(np.random.default_rng(831),18)*.042+.078
    for layer in range(3):
        x=-9
        while x<W:
            brightness=random()
            index=max(0,round(x))%W
            hub=max(0,hubs[index])
            w=(3+random()*9)*(1+.23*layer)
            h=(3+hub*(46+96*random()**4))*(.89-.235*layer) + (3+1.2*layer)*random()
            h*=rng.uniform(.56,1.08)
            if w<4.6:h*=.56
            y0=horizon-h*scale
            x0=x*scale
            x1=(x+w)*scale
            fog=RGB([29,26,49])*(.88-.32*layer)+RGB([20,6,-5])*WEST[index]
            base=RGB([32,31,63])+fog+RGB([21,17,25])*brightness
            base+=RGB([6,7,10])*(1.-layer*.3)
            d.rectangle((x0,y0,x1,horizon+4),color(base))
            side=.11+.32*random()
            d.rectangle((x0,y0,x0+side*w*scale,horizon+4),color(base*1.19))
            if h>13:
                crown=rng.randint(2,8)
                d.rectangle((x0+1,y0-crown,x1-4,y0),color(base*.96))
                if random()<.65:
                    xcap=x0+random()*w*scale
                    cap=y0-random()*h*.45-crown
                    d.line((xcap,cap,xcap,y0),color(base),width=2)
                    d.ellipse((xcap-1,cap-1,xcap+2,cap+2),(255,79,74))
                    g.ellipse((xcap-4,cap-4,xcap+4,cap+4),(227,29,36))
                if random()<.28:
                    tint=rng.choice([(185,207,249),(91,195,240),(241,115,93),(237,160,199)])
                    d.line((x0+2,y0+3,x1-1,y0+3),tint,width=2)
                    g.line((x0+2,y0+3,x1-1,y0+3),tint,width=3)
            tint=rng.choice(lights)
            step=rng.randint(4,7)
            cols=rng.randint(3,6)
            colspacing=(x1-x0-4)/cols
            for row in range(int(y0+6),int(horizon),step):
                if random()<.5:continue
                value=rng.uniform(.43,1.)*(.64+.16*layer)
                c=color((np.array(tint)-base)*value+base)
                if random()<.24:
                    d.line((x0+2,row,x1-3,row),c,width=2)
                else:
                    for col in range(cols):
                        if random()<.59:continue
                        u=x0+2+col*colspacing
                        d.rectangle((u,row,u+max(1,colspacing*.45),row+2),c)
            x+=w*rng.uniform(.51,1.12)
    d.rectangle((0,horizon,W*scale,region.height),(29,31,57))
    for _ in range(2250):
        u=rng.randrange(W*scale)
        y=horizon-1-(random()**3)*16
        r=.68+2.88*random()**2
        col=rng.choice(lights)
        d.ellipse((u-r,y-r,u+r,y+r),col)
        g.ellipse((u-2*r,y-2*r,u+2*r,y+2*r),col)
    region=region.resize((W,H-start),Image.Resampling.LANCZOS)
    glow=glow.resize(region.size,Image.Resampling.BILINEAR)
    halo=np.array(glow.filter(ImageFilter.GaussianBlur(1.8)),np.float32)
    halo+=np.array(glow.filter(ImageFilter.GaussianBlur(8)),np.float32)
    view[start:]=np.clip(np.array(region,np.float32)+halo*.64,0.,255.)

def stars(view,raw):
    rng=np.random.default_rng(1404)
    x=rng.integers(1,W-2,4900)
    y=rng.integers(2,round(HORIZON*.83),4900)
    mag=rng.uniform(.03,1,len(x))**2 * rng.uniform(.2,.86,len(x))
    mag*=smooth(.17,.42,ELEVATION[y]) * (1.-raw[y,x,0]/255.)
    strength=mag[:,None]*RGB([114,128,152])
    view[y,x]=np.clip(view[y,x]+strength,0,255)
    for i,j in [(1,0),(-1,0),(0,1),(0,-1)]:
        view[y+j,x+i]=np.clip(view[y+j,x+i]+.22*strength,0,255)

def moon():
    """Approximate near-side maria on a spherical disc, with eroded crater rims."""
    rng=np.random.default_rng(27)
    n=384
    y,x=(np.indices((n,n),np.float32)+.5)/n*2-1
    z=np.sqrt(np.maximum(0.,1.-x*x-y*y))
    def noise(scale):
        return gaussian_filter(rng.standard_normal((n,n)),scale)*scale*3.54
    rock=noise(1)*.5+noise(3)*.34+noise(7)*.23+noise(13)*.18
    wobble=noise(5)*.042+noise(1)*.011+noise(14)*.041
    sea=np.zeros_like(rock)
    for a,b,w,h in [
        (-.24,-.35,.33,.30),(-.49,-.27,.21,.27),(-.63,-.037,.19,.28),
        (-.73,-.18,.17,.27),(-.51,.28,.23,.16),(-.37,.16,.19,.14),(-.28,-.11,.17,.10),
        (.25,-.31,.20,.2),(.43,-.048,.235,.17),(.58,.19,.128,.11),(.77,-.16,.115,.142),
        (.24,.1,.13,.068),(.71,.05,.076,.125),(-.08,-.7,.43,.072)]:
        d=np.hypot((x-a)/w,(y-b)/h)
        sea=np.maximum(sea,smooth(1.16,.72,d+wobble*3.5))
    albedo=.87+.118*rock-.342*sea
    for i in range(480):
        a,b=rng.uniform(-1,1,2)
        r=.006+rng.random()**4*.044
        d=np.hypot(x-a,y-b)/r
        albedo+=.13*np.exp(-((d-.9)*6)**2)-.094*smooth(.85,.1,d)
    for a,b,r in [(-.15,.625,.054),(-.33,-.136,.05),(-.73,.026,.033)]:
        radius=np.hypot(x-a,y-b)
        angle=np.arctan2(y-b,x-a)
        pattern=np.sin(15*angle+np.cos(angle*27)*.8)
        rays=(np.maximum(0,pattern)**9)*np.exp(-radius*3.7)
        albedo+=.15*np.exp(-((radius/r-.94)*4)**2)+.24*rays
    light=np.maximum(.08,.92*z-.228*x-.15*y)
    surface=np.clip((.36+.64*light**.56)*albedo+.1,0,1)
    Image.fromarray(np.uint8(surface*255)).save(TARGET/'moon.webp',quality=96,method=5)

def bake(cache):
    if not cache.exists():
        with TemporaryDirectory() as tmp:
            app=Path(tmp)/'clouds'
            run([os.getenv('CXX','c++'),'-std=c++17','-O3','-ffast-math',str(ROOT/'tools/clouds.cpp'),'-o',str(app)],check=True)
            run([str(app),str(W),str(H),str(cache)],check=True)
    data=np.fromfile(cache,dtype=np.uint8).reshape((H,W,4))
    view=sky(data)
    mountains(view)
    skyline(view)
    stars(view,data)
    texture=Image.fromarray(view)
    texture.save(TARGET/'sky.webp',quality=95,method=5)
    moon()

if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('--cloud-cache',type=Path,help='Reuse a local raw cloud field for palette changes')
    with TemporaryDirectory() as tmp:
        bake(cli.parse_args().cloud_cache or Path(tmp)/'field.rgba')
