"""Paint the in-world sign, glass and storefront atlases for NIGHTRUN.

Run with Python 3, Pillow and numpy on macOS. The output images are committed,
so neither Blender nor the image tools need to be installed to play.

Pass one or more of facades, signs, shops to paint a subset. Indexing starts
at upper left, in reading order. Each facade covers approximately 16x16 m
(4 columns, 4 rows), each storefront 16x4 m (2 columns, 8 rows). Blade signs
are 8:1 portrait on the left half (8 columns, 2 rows), square billboards on
the right (2 columns, 4 rows). The rightmost 1024px of shops.webp contains
the unglazed shop interiors above, and street object decals below. Opaque shops
6, 10 and 14 reserve their interior cells for parking and port signage. The extra
256px across the top hold 12 alternative fascia signs and a shutter. The alpha
channels in shops and facades distinguish windows from solid surfaces. Keep
the layout in sync with cityShader.ts.
"""
from functools import lru_cache
from io import BytesIO
from math import pi, sin, cos, sqrt
from pathlib import Path
from random import Random
import sys

import numpy as np
from PIL import Image, ImageColor, ImageFont, ImageDraw, ImageFilter, ImageChops

OUT = Path(__file__).resolve().parents[1] / 'public/textures'
OUT.mkdir(parents=True, exist_ok=True)
R = Random(58146)
N = np.random.default_rng(28113)
FONTS = Path('/System/Library/Fonts')
FONT_NAMES = {
    'heavy': (next(FONTS.glob('* W8.ttc')), 0),
    'black': (next(FONTS.glob('* W9.ttc')), 0),
    'medium': (next(FONTS.glob('* W5.ttc')), 0),
    'thin': (next(FONTS.glob('* W3.ttc')), 0),
    'mincho': (next(FONTS.glob('* ProN.ttc')), 0),
    'compact': (FONTS / 'Supplemental/DIN Condensed Bold.ttf', 0),
    'din': (FONTS / 'Supplemental/DIN Alternate Bold.ttf', 0),
    'bold': (FONTS / 'Supplemental/Arial Black.ttf', 0),
    'italic': (FONTS / 'Supplemental/Arial Bold Italic.ttf', 0),
    'type': (FONTS / 'Menlo.ttc', 1),
    'serif': (FONTS / 'Supplemental/Georgia.ttf', 0),
    'brush': (FONTS / 'Supplemental/Brush Script.ttf', 0),
}

def rgb(c):
    if isinstance(c,str):
        return ImageColor.getrgb('#'+c.lstrip('#'))
    return c

def sat(v):
    return max(0,min(255,round(v)))

def mix(a,b,t=.5):
    return tuple(sat(x*(1-t)+y*t) for x,y in zip(rgb(a),rgb(b)))

def mul(a,v):
    return tuple(sat(x*v) for x in rgb(a))

def cvar(a,low=.8,high=1.1):
    return mul(a,R.uniform(low,high))

def add(a,b):
    return tuple(sat(x+y) for x,y in zip(rgb(a),rgb(b)))

def coords(*values):
    return [round(v) for v in values]

def box(im,x,y,w,h,color):
    x,y,x1,y1=coords(x,y,x+w,y+h)
    if x<x1 and y<y1:
        ImageDraw.Draw(im).rectangle((x,y,x1-1,y1-1), fill=rgb(color))

def ln(im,xy,c,width=1):
    ImageDraw.Draw(im).line(coords(*xy),rgb(c),width=max(1,round(width)),joint='curve')

def poly(im,xy,c):
    ImageDraw.Draw(im).polygon(coords(*xy),rgb(c))

def rr(im,x,y,w,h,r,c,border=None,s=1):
    ImageDraw.Draw(im).rounded_rectangle(coords(x,y,x+w-1,y+h-1),round(r),rgb(c),rgb(border),s)

def circ(im,x,y,rx,c,ry=None,border=None,s=1):
    ry = rx if ry is None else ry
    ImageDraw.Draw(im).ellipse(coords(x-rx,y-ry,x+rx,y+ry),rgb(c),rgb(border),s)

def arc(im,x,y,rx,start,end,c,s,ry=None):
    ry = rx if ry is None else ry
    ImageDraw.Draw(im).arc(coords(x-rx,y-ry,x+rx,y+ry),start,end,rgb(c),width=s)

def grad(im,x,y,w,h,colors,horiz=False):
    x,y,x1,y1=coords(x,y,x+w,y+h)
    w,h=x1-x,y1-y
    if w<=0 or h<=0:
        return
    n=w if horiz else h
    vals=np.linspace(0,len(colors)-1,n)
    table=np.array(list(map(rgb,colors)))
    d = np.stack([np.interp(vals,np.arange(len(colors)),ch) for ch in table.T],1).astype(np.uint8)
    ramp = Image.fromarray(d.reshape((1,n,3) if horiz else (n,1,3)))
    im.paste(ramp.resize((w,h),Image.Resampling.NEAREST),(x,y))

@lru_cache(maxsize=128)
def radial(w,h):
    t,u=np.ogrid[-1:1:complex(h),-1:1:complex(w)]
    a=np.maximum(0,1-(t*t+u*u))**2
    return Image.fromarray((a*255).astype('uint8'))

def glow(im,x,y,rx,ry,c):
    w,h=max(2,round(rx*2)),max(2,round(ry*2))
    x,y=round(x-w/2),round(y-h/2)
    light = Image.new('RGB',(w,h))
    light.paste(rgb(c),(0,0,w,h),radial(w,h))
    im.paste(ImageChops.add(im.crop((x,y,x+w,y+h)),light),(x,y))

def bloom(im,threshold=130,strength=.65,layers=((2,.37),(7,.47),(21,.6))):
    bright=im.point([sat((i-threshold)*255/(255-threshold)) for i in range(256)]*3)
    for radius,a in layers:
        fog=bright.filter(ImageFilter.GaussianBlur(radius))
        im=ImageChops.add(im,fog,scale=1.0) if a*strength==1 else ImageChops.add(im,fog.point([sat(i*strength*a) for i in range(256)]*3))
    return im

def grain(im,noise=1.4,fx=0):
    w,h=im.size
    n=N.normal(0,noise,(h,w,1))
    n+=N.normal(0,noise*.35,(1,w,1))
    if fx:
        n[::3]-=fx
        n[:,::4]-=fx*.5
    return Image.fromarray(np.clip(np.asarray(im)+n,0,255).astype('uint8'))

@lru_cache(maxsize=32)
def tf(name):
    path,index=FONT_NAMES[name]
    return ImageFont.truetype(str(path),size=144,index=index)

@lru_cache(maxsize=512)
def stamp(text,face):
    font=tf(face)
    x0,y0,x1,y1=font.getbbox(text)
    mask=Image.new('L',(x1-x0+8,y1-y0+8))
    ImageDraw.Draw(mask).text((4-x0,4-y0),text,255,font=font)
    return mask.crop(mask.getbbox()) if mask.getbbox() else mask

def label(im,x,y,w,h,text,c,face='heavy',edge=None,stroke=1,fit=False):
    mask=stamp(text,face)
    if fit:
        scale=min(w/mask.width,h/mask.height)
        nw,nh=mask.width*scale,mask.height*scale
        x,y=x+(w-nw)/2,y+(h-nh)/2
        w,h=nw,nh
    w,h=max(1,round(w)),max(1,round(h))
    mask=mask.resize((w,h),Image.Resampling.LANCZOS)
    x,y=coords(x,y)
    if edge:
        expanded = Image.new('L',(w+stroke*2,h+stroke*2))
        expanded.paste(mask,(stroke,stroke))
        expanded=expanded.filter(ImageFilter.MaxFilter(stroke*2+1))
        im.paste(rgb(edge),(x-stroke,y-stroke,w+x+stroke,h+y+stroke),expanded)
    im.paste(rgb(c),(x,y,w+x,h+y),mask)

def vlabel(im,x,y,w,h,text,c,face='heavy',edge=None,stroke=1,gap=.12):
    step=h/len(text)
    for i,ch in enumerate(text):
        if ch!=' ':
            label(im,x,y+i*step+step*gap/2,w,step*(1-gap),ch,c,face,edge,stroke,True)

def save(im,name):
    # Don't leave a half-encoded image for the game to load during a rebuild.
    out=OUT / (name+'.webp')
    data=BytesIO()
    im.save(data,'WEBP',quality=93,method=6,exact=True)
    if out.exists() and out.read_bytes()==data.getvalue():
        print(name,'unchanged',flush=True)
        return
    temporary=out.with_suffix('.webp.tmp')
    temporary.write_bytes(data.getvalue())
    temporary.replace(out)
    print(name,'finished',flush=True)

# Curtain wall and masonry modules. Each row gets its own temperature,
# fixture spacing, floor plan and use, then independent groups go dark.
FACADE = (
    # window count, floor count, frame, glass, lamps, brightness, mode
    (9,4,'112238','12264a','a9ddff',.62,'steel'),
    (8,4,'1e2130','1b1c32','ffe5bd',.40,'fin'),
    (12,5,'142a47','142645','b1ceff',.47,'ribbon'),
    (7,4,'0e1527','131937','a7edff',.16,'mirror'),
    (10,4,'292939','29233c','ffe8bc',.64,'steel'),
    (8,5,'202e48','132a41','74e9ff',.58,'fin'),
    (8,4,'141d3b','272343','d4cdff',.48,'ribbon'),
    (12,4,'0e1324','10142c','fee8cd',.28,'mirror'),
    (5,5,'363447','1e1c30','ffc690',.46,'concrete'),
    (6,5,'21293c','181733','eaa0ff',.6,'tile'),
    (10,5,'353749','0f1941','d6efff',.55,'ribbon'),
    (4,4,'202635','141b2d','ffd0a4',.32,'industrial'),
    (4,5,'2d3041','151831','ffc291',.42,'balcony'),
    (7,5,'343247','191935','ffe4b8',.5,'hotel'),
    (5,5,'1b2333','181a35','f5d0a6',.65,'balcony'),
    (6,4,'1c1c29','10182a','ffba67',.7,'hotel'),
)

def condenser(im,x,y,w,h):
    a=cvar('777b84',.65,1)
    box(im,x+2,y+3,w,h,'0b0e1a')
    box(im,x,y,w,h,a)
    box(im,x,y,w,1,mul(a,1.25))
    box(im,x+w-6,y+1,5,h-1,mul(a,.8))
    circ(im,x+h*.5,y+h*.5,h*.42,'222537')
    for j in range(2,round(h*.44),2):
        circ(im,x+h*.5,y+h*.5,j,None,None,mul(a,.8))
    for i in range(1,4):
        box(im,x+w-5,y+h-i*2,4,1,mul(a,.4))
    ln(im,[x+w-2,y+h,x+w-2,y+h+2,x+w+5,y+h+2,x+w+5,y-6],mul(a,.65),2)

def foliage(im,x,y,h,c):
    box(im,x-h*.20,y-h*.28,h*.4,h*.28,mul(c,.52))
    for _ in range(7):
        xx=x+R.uniform(-.4,.4)*h
        yy=R.uniform(y-h,y-h*.28)
        ln(im,[x,y-h*.2,xx,yy],c)
        shade=cvar(c,.65,1.26)
        poly(im,[xx,yy-h*.16,xx+h*.065,yy-h*.04,xx+h*.027,yy+h*.12,xx-h*.038,yy+h*.04],shade)
        poly(im,[xx,yy+h*.064,xx-h*.12,yy-h*.024,xx-h*.19,yy-h*.025,xx-h*.086,yy+h*.04],shade)

def interior(w,h,on,night,light,kind,floor):
    im=Image.new('RGB',(w,h))
    hotel=kind in ['hotel','balcony']
    light=cvar(light,.78,1.04)
    if on:
        level=R.uniform(.52,1.08)
        shadow=mix(night,light,.18)
        plaster=mix(night,light,.62)
        grad(im,0,0,w,h,[mul(plaster,level*.74),mul(light,level*.83),mul(light,level*.53),mul(plaster,level*.8),mul(shadow,level)])
        # Back wall, soffit, pilasters and ceiling shadow reveal
        horizon=round(h*R.uniform(.24,.45))
        box(im,0,horizon-2,w,2,mul(plaster,.84))
        for _ in range(R.randint(0,3)):
            box(im,R.randrange(w),horizon,R.randint(2,max(2,w//8)),h-horizon,mul(plaster,level*R.uniform(.55,1.25)))
        if not hotel:
            if R.random()<.65:
                box(im,0,horizon-8,w,2,mul(plaster,.55))
                box(im,0,horizon-6,w,1,mul(light,.94))
            if R.random()<.92:
                left=R.randrange(-w//3,w//3)
                fw=w*R.uniform(.66,1.6)
                y=R.randint(3,max(4,horizon-5))
                poly(im,[left,y,left+fw,y,left+fw-4,y+3,left+4,y+3],mul(light,1.47))
                glow(im,left+fw/2,y,fw*.75,9,mul(light,.33))
            if R.random()<.32:
                box(im,0,horizon+1,w,h*.22,mul(plaster,.76))
                for x in range(0,w,9):
                    box(im,x,horizon,1,h*.22,mul(shadow,1.12))
        elif R.random()<.77:
            x=R.randrange(w)
            ln(im,[x,0,x,horizon-2],mul(light,.5))
            circ(im,x,horizon,4,mul(light,1.44),2)
            glow(im,x,horizon,18,21,mul(light,.56))
        # Near wall clutter in silhouette, including monitor bezels and books.
        for i in range(R.randint(1,6)):
            x=R.randrange(w)
            hh=R.uniform(.12,.46)*h
            col=mix(night,plaster,R.uniform(.04,.35))
            box(im,x,h-hh,R.uniform(4,w*.4),hh,col)
        if R.random()<.43:
            x=R.randint(0,w-5)
            box(im,x,h*.68,11,h*.1,mul(night,.8))
            box(im,x+5,h*.78,1,h*.09,mul(night,.8))
            box(im,x-8,h*.86,29,2,night)
            if R.random()<.52:
                box(im,x+1,h*.68+1,9,h*.1-2,'76a2b7')
        if R.random()<.21:
            foliage(im,R.randrange(w),h,h*.64,mul(night,.7))
        if hotel and R.random()<.72:
            # Pleats in translucent floor-length curtains
            ww=R.randint(w//3,w)
            for x in range(ww):
                amp=.44+.1*cos(2*pi*x/6)+.04*R.random()
                box(im,x,0,1,h,mul(light,amp*level))
        if R.random()<.42:
            hh=round(h*R.uniform(.25,.94))
            for y in range(0,hh,3):
                box(im,0,y,w,1,mul(light,.39*level))
                box(im,0,y+1,w,1,mul(light,.63*level))
            box(im,0,hh,w,2,shadow)
    else:
        color=cvar(night,.58,1.13)
        grad(im,0,0,w,h,[mul(color,1.15),color,mul(color,.65)])
        if R.random()<.45:
            box(im,R.randrange(w),0,3,h,mul(color,.72))
        if R.random()<.12:
            box(im,1,R.uniform(2,h/3),w-3,1,mix(night,light,.2))
    # Reflections tinted by neighboring towers
    tint=R.choice(['4169ff','416ace','9e45ac','8e58b0','84cefb'])
    if R.random()<.62:
        reflection=Image.new('RGB',(w,h))
        grad(reflection,0,0,w,h,[mul(tint,.18),mul(tint,.05),mul(tint,.04)],True)
        for i in range(R.randint(0,3)):
            xx=R.randint(0,w)
            box(reflection,xx,0,1,h,mul(tint,.13))
        im=ImageChops.add(im,reflection)
    # The top of a pane is shadowed by the transom.
    sh=Image.new('RGB',(w,h),'white')
    grad(sh,0,0,w,h*.12,['626781','daddeb','ffffff'])
    return ImageChops.multiply(im,sh)

def facade(idx):
    cols,rows,frame,night,lights,density,kind=FACADE[idx]
    t=Image.new('RGB',(512,512),rgb(frame))
    glazing=Image.new('L',t.size,255)
    for j in range(rows):
        y=round(512*j/rows)
        h=round(512*(j+1)/rows)-y
        grad(t,0,y,512,h,[mul(frame,.45),frame,mul(frame,1.15),mul(frame,.7)])
        if kind in ('concrete','tile','industrial','hotel'):
            for yy in range(y,y+h,5 if kind=='tile' else 15):
                box(t,0,yy,512,1,mul(frame,.58))
            for x in range(0,512,12 if kind=='tile' else 32):
                box(t,x,y,1,h,mul(frame,.73))
        top,bottom,side={
            'steel':(4,22,2),'fin':(10,20,3),'ribbon':(16,22,1),'mirror':(2,3,1),'concrete':(17,29,13),
            'tile':(17,27,8),'industrial':(25,31,16),'balcony':(17,17,16),'hotel':(13,21,12)
        }[kind]
        lamp=mix(lights,R.choice(['ffdba5','94dfff','c8d3fc']),R.uniform(0,.37))
        on=R.random()<density
        if kind=='balcony':
            box(t,0,y+4,512,h-8,mul(frame,.51))
            for x in range(30,512,120):
                if R.random()<.52:
                    box(t,x,y+7,13,2,mul(lamp,.84))
                    glow(t,x+6,y+10,36,25,mul(lamp,.36))
        for i in range(cols):
            if R.random()<(.89 if kind in ('hotel','balcony') else .55):
                on=R.random()<density
            x=round(i*512/cols)
            w=round((i+1)*512/cols)-x
            ww=w-side*2
            hh=h-top-bottom
            lx,ly=x+side,y+top
            box(t,lx-2,ly-2,ww+4,hh+5,mul(frame,.45))
            box(t,lx-1,ly-1,ww+1,hh+1,mul(frame,1.3))
            pane=interior(ww,hh,on,night,lamp,kind,j)
            t.paste(pane,(lx,ly))
            box(glazing,lx,ly,ww,hh,82 if kind!='balcony' else 174)
            if kind in ('hotel','tile','industrial','balcony','concrete'):
                for k in range(1,3 if kind in ('industrial','balcony') else 2):
                    dd=3 if kind in ('industrial','balcony') else 2
                    box(glazing,lx+ww*k/dd-2,ly,3,hh,255)
            if kind in ('steel','fin','concrete','tile','industrial'):
                box(glazing,lx,ly+hh*.25,ww,2,255)
            if kind=='balcony': box(glazing,lx,y+h-35,ww,35,255)

            box(t,lx,ly+hh,ww,2,mul(frame,.38))
            box(t,lx-1,ly+hh+2,ww+2,1,mul(frame,1.7))
            if kind in ('concrete','tile','industrial','balcony','hotel'):
                n=3 if kind in ('industrial','balcony') else 2
                for k in range(1,n):
                    box(t,lx+ww*k/n-2,ly,3,hh,mul(frame,.53))
                    box(t,lx+ww*k/n-2,ly,1,hh,mul(frame,1.4))
                if kind!='hotel':
                    box(t,lx,ly+hh*.26,ww,2,mul(frame,.47))
                if kind in ('concrete','tile','industrial') and R.random()<.49:
                    condenser(t,lx+R.randint(2,ww-26),ly+hh+4,22,15)
                if kind=='industrial' and R.random()<.48:
                    for z in range(ly,ly+hh,4):
                        box(t,lx,z,ww,2,mul(frame,.74))
                        box(t,lx,z+2,ww,1,mul(frame,1.55))
                if kind=='balcony':
                    if R.random()<.6:
                        condenser(t,lx+ww-20,y+h-24,25,17)
                    if R.random()<.7:
                        foliage(t,lx+6,y+h-9,38,'1f3034')
                    box(t,x,y+2,8,h-3,mul(frame,1.17))
                    box(t,x+8,y+2,4,h-3,mul(frame,.51))
            if kind in ('steel','fin'):
                box(t,x,y,1,h,mul(frame,2))
                box(t,x+1,y,1,h,mul(frame,.5))
                box(t,x+2,y+h-bottom+2,w-3,bottom-4,mul(night,.75))
                box(t,lx,ly+hh*.24,ww,2,mul(frame,.52))
            if kind=='fin':
                grad(t,x-2,y,6,h,[mul(frame,.6),mul(frame,2.08),mul(frame,.88),mul(frame,.3)],True)
            if idx==7 and i%3==1:
                box(t,x+1,y,2,h,'937459')
        if kind=='balcony':
            for x in range(1,512,5):
                box(t,x,y+h-33,2,27,'0d1422')
            box(t,0,y+h-35,512,4,mul(frame,.55))
            box(t,0,y+h-35,512,1,mul(frame,2.15))
            box(t,0,y+h-10,512,11,frame)
            box(t,0,y+h-10,512,1,mul(frame,1.7))
            box(t,0,y+h-2,512,2,mul(frame,.51))
        if kind=='ribbon':
            box(t,0,y+h-12,512,9,mul(frame,.56))
            box(t,0,y+h-12,512,1,mul(frame,1.8))
            if idx==6:
                box(t,0,y+h-7,512,2,'5548bc')
        if kind=='mirror':
            box(t,0,y+h-18,512,16,mul(night,.76))
            box(t,0,y+h-20,512,1,mul(frame,1.68))
    t=grain(bloom(t,148,.38),1.35)
    t.putalpha(glazing)
    return t

def facades():
    atlas=Image.new('RGBA',(2048,2048))
    for i in range(16):
        atlas.paste(facade(i),((i%4)*512,(i//4)*512))
    save(atlas,'facades')

# Blade signs, left half of signs.webp. Lighting formulas use colored tubes,
# edge-lit acrylic panels, spot lamps or frosted backlit faces.
VERT = (
    ('電光倶楽部','DENKO','ff1587','270820','medium','bolt','tube'),
    ('新都電器','SHINTO','06dfff','062380','medium','power','light'),
    ('居酒屋','たぬき','ff331c','97110f','mincho','lantern','light'),
    ('カラオケ','U T A','b950ff','20094e','medium','mic','tube'),
    ('焼肉牛玄','和牛','ffb229','211419','mincho','bull','gold'),
    ('ホテル汐音','S H I O N','00ffda','062537','thin','wave','tube'),
    ('遊戯場','J O Y','ff2673','760538','medium','play','light'),
    ('立体駐車場','24 H','207aff','051569','medium','P','light'),
    ('らぁめん','極 味','ff6a26','ffcf9f','mincho','bowl','paper'),
    ('星空劇場','C I N E','9040ff','220946','medium','star','tube'),
    ('青山書店','B O O K','58cfff','98d6ff','heavy','book','paper'),
    ('あおば薬局','くすり','00e982','00392a','medium','cross','light'),
    ('珈琲月光','C A F E','ffc167','221426','mincho','moon','gold'),
    ('本格寿司','江戸前','284eff','030f5d','mincho','fish','light'),
    ('花火横丁','屋 台','ff2358','380526','medium','fire','tube'),
    ('銀河無線','G I N G A','00f0ff','052446','medium','orbit','tube'),
)

def star_points(x,y,r,r2,n,angle=-pi/2):
    arr=[]
    for j in range(n*2):
        a=angle+j*pi/n
        radius=r2 if j%2 else r
        arr.extend([x+radius*cos(a),y+radius*sin(a)])
    return arr

def emblem(t,kind,c,bg,a):
    x=64
    y=95
    if kind=='bolt':
        circ(t,x,y,41,None,None,a,3)
        poly(t,[69,46,34,102,57,102,50,143,95,85,71,85,85,46],c)
    elif kind=='power':
        arc(t,x,y,39,-65,245,c,11)
        rr(t,58,43,12,53,5,c)
    elif kind=='lantern':
        rr(t,44,47,40,96,6,'381117')
        rr(t,29,54,70,81,25,'ffb760')
        for y1 in range(60,135,5):
            box(t,31,y1,66,1,'dc501c')
        label(t,42,70,44,54,'酒','5e1f0c','mincho')
    elif kind=='mic':
        circ(t,74,77,20,None,None,c,4)
        ln(t,[54,81,35,123,42,129,74,97],c,6)
        ln(t,[61,65,88,91],c,3)
        ln(t,[71,58,92,80],c,3)
        ln(t,[36,126,31,133,39,141,81,141,89,132,84,124,75,124],a,3)
    elif kind=='bull':
        poly(t,[20,61,25,83,43,94,50,124,78,124,85,94,103,83,108,61,94,77,81,79,71,73,57,73,47,79,34,77],c)
        ln(t,[45,88,56,94],bg,5)
        ln(t,[83,88,72,94],bg,5)
        rr(t,52,110,24,7,3,bg)
        label(t,39,42,50,22,'特選',c)
    elif kind=='wave':
        circ(t,64,88,34,None,None,c,3)
        for j in range(3):
            for i in range(19,108):
                box(t,i,93+j*9+sin(i*.092)*6,1,4,c)
    elif kind=='play':
        poly(t,star_points(64,91,43,25,5),c)
        poly(t,[55,74,55,108,80,91],bg)
    elif kind=='P':
        rr(t,21,46,86,91,11,c)
        label(t,41,58,52,67,'P',bg,'bold')
    elif kind=='bowl':
        arc(t,64,93,39,0,180,c,18,33)
        ln(t,[23,92,105,92],c,6)
        ln(t,[46,128,82,128],c,6)
        for x in [47,64,81]:
            ln(t,[x,52,x-3,61,x+2,72,x,80],a,3)
    elif kind=='star':
        pts=star_points(64,90,45,21,5)
        ln(t,pts+pts[:2],c,4)
        poly(t,star_points(64,90,22,10,5),a)
    elif kind=='book':
        for side in (-1,1):
            poly(t,[64,72,64+37*side,56,64+37*side,116,64,130],c)
            for j in range(4):
                ln(t,[64+8*side,82+j*10,64+28*side,74+j*10],bg,2)
        ln(t,[64,68,64,135],bg,3)
    elif kind=='cross':
        box(t,50,49,28,83,c)
        box(t,22,76,84,28,c)
    elif kind=='moon':
        circ(t,64,91,40,c)
        circ(t,80,79,32,bg)
        poly(t,star_points(79,78,15,5,4),c)
    elif kind=='fish':
        circ(t,64,92,40,None,None,c,3)
        poly(t,[26,109,34,92,50,82,72,84,81,88,94,74,96,104,82,95,63,103,47,107],c)
        circ(t,42,96,3,bg)
    elif kind=='fire':
        for n in range(18):
            u=n*pi/9
            ln(t,[x+cos(u)*14,y+sin(u)*14,x+cos(u)*36,y+sin(u)*36],c,3)
            circ(t,x+cos(u)*44,y+sin(u)*44,2,a)
    elif kind=='orbit':
        circ(t,x,y,28,None,None,c,4)
        arc(t,x,y,43,0,360,c,3,10)
        circ(t,x+40,y-3,7,c)

def vertical(i):
    word,sub,c,bg,face,symbol,kind=VERT[i]
    t=Image.new('RGB',(128,1024),'#090b19')
    light=mix(c,'ffffff',.67)
    if kind=='light':
        grad(t,5,5,118,1014,[mul(bg,.64),bg,mix(bg,c,.12),bg,mul(bg,.64)],True)
        for x in (6,119): box(t,x,10,3,1004,light)
        grad(t,12,16,104,145,[mul(bg,.76),mul(bg,.46)])
        glow(t,64,87,51,60,mul(c,.41))
        emblem(t,symbol,'fffbed',bg,c)
        if i==2:
            vlabel(t,24,180,80,135,'炭火','ffdc78','medium')
            vlabel(t,19,305,91,486,word,'fff4d1',face,'48110a',2)
            label(t,19,814,90,42,'刺身','ffcf75','medium')
        else:
            vlabel(t,18,190,92,663,word,'edf9ff',face,mul(bg,.31),2,gap=.17)
        rr(t,14,886,100,111,7,mul(bg,.55),mix(c,'ffffff',.5),2)
        label(t,21,908,86,65,sub,'ffe9c1','heavy' if i in (2,11,13) else 'din',fit=True)
    elif kind=='paper':
        grad(t,5,5,118,1014,[mul(bg,.52),mul(bg,.72),mul(mix(bg,'ffffff',.56),.78),mul(bg,.72),mul(bg,.52)],True)
        ink='83080a' if i==8 else '021343'
        for x in (10,114): box(t,x,10,4,1004,ink)
        emblem(t,symbol,ink,bg,ink)
        vlabel(t,22,196,84,655,word,'230f14' if i==8 else ink,face)
        rr(t,19,885,90,101,4,ink)
        label(t,24,904,80,63,sub,'fff3cd','mincho' if i==8 else 'compact',fit=True)
    elif kind=='gold':
        grad(t,5,5,118,1014,[mul(bg,.54),bg,mul(bg,1.8),bg,mul(bg,.54)],True)
        for k in (8,13):
            rr(t,k,k,128-2*k,1024-2*k,3,None,c,1)
        emblem(t,symbol,light,bg,c)
        glow(t,64,68,57,109,mul(c,.23))
        vlabel(t,21,180,86,666,word,light,face,c,1)
        rr(t,22,872,84,105,4,'a61b0b',c,1)
        label(t,28,880,72,89,sub,light,'mincho' if i==4 else 'din',fit=True)
    else:
        grad(t,4,4,120,1016,[mul(bg,.47),bg,mul(bg,1.13),bg,mul(bg,.47)],True)
        edge=mix(c,'ffffff',.37)
        if i in [0,5,14]:
            rr(t,8,9,112,1006,11,None,c,3)
            rr(t,9,10,110,1004,10,None,light,1)
        else:
            for x in (9,117): box(t,x,8,2,1006,c)
            for j in range(24,1010,24):
                circ(t,9,j,2,light)
                circ(t,118,j,2,light)
        glow(t,64,95,53,61,mul(c,.4))
        emblem(t,symbol,light,bg,c)
        for j,ch in enumerate(word):
            h=668/len(word)
            y=183+j*h
            glow(t,64,y+h*.5,58,h*.63,mul(c,.25))
            if i in (3,9):
                circ(t,64,y+h*.5,48,None,None,mul(c,.8),2)
                vlabel(t,24,y,80,h,ch,'ffd6fa',face)
            else:
                vlabel(t,20,y,88,h,ch,light,face,c,1 if i==15 else 2)
        box(t,23,873,82,2,c)
        label(t,21,906,86,49,sub,light,'heavy' if i in (14,) else 'din',fit=True)
        for j in range(3):
            ln(t,[40,957+j*10,64,974+j*10,88,957+j*10],c if j==1 else edge,3)
    for y in [5,1018]:
        box(t,0,y,128,2,'161322')
    for y in [14,1007]:
        for x in [15,113]:
            circ(t,x,y,2,'4c4a5c')
            box(t,x,y-1,1,1,'b7b3cb')
    return grain(bloom(t,114,.32 if kind=='tube' else .15),1.8)

# Billboards are designed around large silhouettes and light-dark contrast so
# they still read at the shallow approach angle of the chase camera.
def sunset():
    t=Image.new('RGB',(512,512))
    grad(t,0,0,512,512,['220e45','930c71','ff2177','ff9350','c51066','320c55'])
    glow(t,339,219,212,226,'75123b')
    sun=Image.new('L',t.size)
    circ(sun,344,196,142,255)
    for j in range(12):
        box(sun,0,197+j*14,512,1+j*.95,0)
    disc=Image.new('RGB',t.size)
    grad(disc,0,52,512,288,['ffecab','ffcc86','ff2973'])
    t.paste(disc,(0,0),sun)
    for n in range(24):
        y=R.randrange(86,272)
        x=R.randrange(512)
        box(t,x,y,R.randint(7,88),1,'ffaeaa')
    # Snow on the volcano catches the last of the afterglow.
    poly(t,[-20,342,98,310,143,278,184,263,234,205,257,190,276,194,292,190,346,245,387,282,421,300,540,347], '66114e')
    poly(t,[144,279,236,203,258,190,274,193,292,190,359,257,305,231,331,266,296,235,292,247,271,209,263,236,252,226,234,257,228,246,199,277,213,247],'ff97ab')
    for i in range(32):
        x=R.randint(214,328)
        y=190+abs(x-270)*.86
        poly(t,[x,y,x+4,y+5,270+(x-270)*R.uniform(1.4,2.8),R.randint(280,328)],R.choice(['8f1c61','cf1653','41145a']))
    for j in range(3):
        x=0
        while x<512:
            w=R.randint(8,34)
            y=R.randint(312+j*28,373+j*30)
            box(t,x,y,w,512-y,['88144a','541142','1a0b32'][j])
            if R.random()<.6:
                box(t,x+w*.5,y-8,2,9,'41133c')
            for yy in range(y+3,428,5):
                for xx in range(x+2,x+w-2,5):
                    if R.random()<.42:
                        box(t,xx,yy,3,1,R.choice(['ff4c84','ca1d6a','ffba87']))
            x+=w
    vlabel(t,26,28,127,266,'夜光','fff2cc','mincho','cf1058',2)
    label(t,23,303,150,21,'Y A K O U','ffe0af','din')
    label(t,21,423,469,62,'MIDNIGHT FM','ffdfb9','italic')
    label(t,355,12,137,15,'8 6 . 7   M H z','fff1d1','type')
    return t

def drink():
    t=Image.new('RGB',(512,512))
    grad(t,0,0,512,512,['012973','01a6ec','53ffef','02a3d9','103088'])
    for i in range(120):
        a=R.random()*pi*2
        d=R.randint(118,408)
        w=R.uniform(.003,.035)
        poly(t,[242+d*cos(a),322+d*sin(a),242+590*cos(a+w),322+590*sin(a+w),242+590*cos(a-w),322+590*sin(a-w)],R.choice(['2bf3ff','57deef','efffff','066ace']))
    label(t,23,31,464,107,'極　冷','075bb4','black','beffff',3)
    label(t,18,211,478,132,'SPLASH','d4ffff','italic','075ab2',6)
    can=Image.new('RGBA',(202,436))
    body=Image.new('RGB',can.size)
    mask=Image.new('L',can.size)
    poly(mask,[16,6,186,6,186,17,199,41,199,393,188,423,184,430,18,430,14,421,3,391,3,41,16,17],255)
    grad(body,0,0,202,436,['00438a','35f1fe','aefcff','4bdef3','01b4de','0085c9','01327a','3aaecd','034775'],True)
    for j in range(4):
        poly(body,[0,142+j*24,202,53+j*24,202,61+j*24,0,153+j*24],'e3fbff')
    for y in [10,409]:
        grad(body,0,y,202,16,['14367a','feffff','6682a2','dadde1','365077','f2ffff'],True)
    poly(body,[0,204,202,107,202,255,0,346],'062876')
    label(body,14,184,174,70,'SPLASH','f4ffed','italic','00589b',1)
    label(body,44,266,112,22,'強炭酸水','ffffff','heavy')
    label(body,61,373,80,12,'S O D A','d3fdff','din')
    for j in range(90):
        x,y=R.randint(5,199),R.randint(34,397)
        if 169<y<267: continue
        r=R.uniform(1,5)
        arc(body,x,y,r,23,132,'08416e',1)
        arc(body,x,y,r,196,303,'e6ffff',1)
    can.paste(body,(0,0),mask)
    can=can.rotate(-14,resample=Image.Resampling.BICUBIC,expand=True)
    t.paste(can,(118,14),can)
    label(t,11,477,230,19,'氷点下の爽快感。','f2ffff','heavy')
    for j in range(42):
        x,y=R.randint(3,507),R.randint(3,507)
        if 148<x<380: continue
        r=R.uniform(3,17)
        arc(t,x,y,r,7,134,'005fc0',2)
        arc(t,x,y,r,201,279,'e9ffff',2)
        circ(t,x-r*.4,y-r*.46,r*.11,'ffffff')
    return t

def ramen():
    t=Image.new('RGB',(512,512))
    grad(t,0,0,512,512,['350309','e31808','ff8010','d6170d','710309'])
    for j in range(26):
        a=j*pi/13
        poly(t,[314,283,314+610*cos(a),283+610*sin(a),314+610*cos(a+.09),283+610*sin(a+.09)],'ff6720')
    for i in range(3):
        rr(t,10+i*5,10+i*5,492-i*10,492-i*10,0,None,'ffd48f',2)
    circ(t,369,259,212,'590f12')
    circ(t,361,243,209,'ffd49b',border='fff1ba',s=6)
    circ(t,361,243,183,'8c2513',border='bf3718',s=4)
    for j in range(58):
        a=R.uniform(0,2*pi)
        s=R.randint(18,100)
        x,y=361+cos(a)*s,242+sin(a)*s
        arc(t,x,y,R.randint(15,67),R.randint(0,190),R.randint(193,360),R.choice(['fac44e','f18e27','ffd892']),4)
    # Pork spiral, egg halves, scallions, nori
    for x,y in [(303,140),(391,138),(465,187)]:
        circ(t,x,y,58,'ffb38d',border='a33a21',s=8)
        points=[]
        for j in range(90):
            d=j*.52
            points.extend([x+cos(j*.18)*d,y+sin(j*.18)*d])
        ln(t,points,'d36438',9)
    for x,y in [(403,349),(475,296)]:
        circ(t,x,y,47,'fff3c6',54,'e2853c',4)
        circ(t,x,y,29,'ff8719',31,'f95200',4)
        circ(t,x-9,y-14,6,'ffd069',3)
    for j in range(32):
        x=R.gauss(279,27)
        y=R.gauss(283,25)
        circ(t,x,y,9,'22752e',7,'b5ca44',3)
    poly(t,[353,262,512,371,512,388,350,266],'411516')
    poly(t,[332,283,512,422,512,440,329,288],'411516')
    vlabel(t,23,24,162,397,'濃厚','ffefbf','black','290e0e',6)
    label(t,18,394,467,91,'らーめん','ffdf94','heavy','790c0a',5)
    return t

def idol():
    # An original three-colour screen print for an electronic music venue.
    t=Image.new('RGB',(512,512))
    grad(t,0,0,512,512,['301398','932aff','fe50e9','160d76'])
    for j in range(36):
        ln(t,[0,j*25+31,512,j*25-253],'4521ca',3)
    circ(t,301,240,223,'44e5fe')
    dark='1b0e4f'
    hi='ff92d2'
    hair='4034ac'
    poly(t,[98,458,155,324,133,195,160,100,246,55,378,34,453,83,472,189,443,368,514,437,498,527,115,534],dark)
    poly(t,[289,71,230,147,181,226,176,251,137,283,172,303,187,354,216,368,273,361,295,445,405,426,366,311,394,164],hi)
    poly(t,[173,240,176,265,154,281,183,284,198,329,212,349,273,336,280,318,292,234,240,178], 'ffe4d0')
    poly(t,[185,241,204,229,244,238,219,257,197,255], 'fff8df')
    circ(t,205,242,13,'0c0d40')
    circ(t,204,247,8,'3156ac')
    circ(t,211,238,4,'f0ffff')
    poly(t,[168,218,203,229,235,228,258,241,213,234,186,234],dark)
    poly(t,[176,205,213,202,249,220,210,208],dark)
    ln(t,[172,308,203,309,211,305],'b52474',3)
    poly(t,[140,242,148,140,203,73,331,44,399,70,446,153,437,230,351,316,281,331,322,229,286,269,306,142,252,226,262,136,194,205,223,111],dark)
    poly(t,[144,206,181,109,235,72,203,132,242,93,220,156,283,95,280,147,310,111,295,217,340,135,337,253,410,146,365,79,303,58,231,71,180,98],hair)
    poly(t,[153,173,188,112,208,87,167,169,226,106,202,156,264,107,229,160,291,112,278,138,293,131,289,164,333,107,330,157,365,115,357,76,241,71,170,115], '775cff')
    poly(t,[365,332,426,251,458,186,438,331,492,417,442,397,411,334,419,375],hair)
    arc(t,288,176,141,219,370,dark,38)
    arc(t,288,176,141,219,370,'938bff',12)
    circ(t,385,229,76,dark,91)
    circ(t,385,228,62,'39309a',75,'77f8ff',7)
    circ(t,390,224,43,dark,58,'8f76f4',3)
    poly(t,[378,192,378,251,416,222],'b6feff')
    ln(t,[373,308,365,345,323,380,322,421],'241362',6)
    poly(t,[118,467,291,388,329,406,365,355,492,457,512,512,56,512],dark)
    label(t,19,48,106,33,'電子音楽','9afaff')
    label(t,15,386,479,109,'RE:PLAY','f0ecff','italic','711ded',3)
    for j in range(12):
        y=R.randrange(512)
        x=R.randrange(512)
        if 210<y<250: continue
        f=t.crop((x,y,x+R.randint(18,83),y+R.randint(2,9)))
        t.paste(f,(x-16,y))
    return t
def tire():
    t=Image.new('RGB',(512,512))
    grad(t,0,0,512,512,['0b111c','374627','0a0e17'])
    for j in range(5):
        poly(t,[0,147+j*96,512,-92+j*96,512,-30+j*96,0,209+j*96],'b4ef15')
    x,y=348,245
    circ(t,x+49,y+27,212,'0e0e13',229)
    for j in range(258):
        a=j*pi/129
        x0,y0=205*cos(a)+x,230*sin(a)+y
        if sin(a)>.29 or cos(a)>.25:
            ln(t,[x0,y0,x0+30,y0+6,x0+51,y0+23],R.choice(['161721','404354','41464b']),3)
    circ(t,x,y,199,'151824',229,'080a0a',7)
    for r,c,s in [(187,'363937',2),(182,'232534',5),(167,'404040',2),(147,'0e1014',7),(140,'696c74',4),(134,'dadadc',3),(131,'2d313c',9),(121,'070911',41),(109,'43404d',3)]:
        circ(t,x,y,r,None,r*1.15,c,s)
    for j in range(9):
        a=j*pi/4.5
        for side in (-1,1):
            xx,yy=x+128*cos(a+.19*side),y+147*sin(a+.19*side)
            ln(t,[x,y,x+64*cos(a),y+74*sin(a),xx,yy],'060711',23)
            ln(t,[x,y,x+64*cos(a),y+74*sin(a),xx,yy],'686c7c',13)
            ln(t,[x-1,y-1,x+64*cos(a)-1,y+74*sin(a)-2,xx,yy],'e7e7ed',3)
    circ(t,x,y,39,'1e2228',44,'9c9c9e',3)
    circ(t,x,y,25,'a2dc15',29,'020315',6)
    poly(t,[0,0,117,0,62,514,0,514],'111117')
    vlabel(t,14,17,76,347,'極限性能','efffe1','black','0d181b',3)
    label(t,35,417,445,72,'VELOCITA','ceff30','italic','14191a',5)
    label(t,260,21,214,25,'RACING  TIRES','efffe1','din','111117',2)
    return t

def chronos():
    t=Image.new('RGB',(512,512))
    grad(t,0,0,512,512,['2d0f16','fc5f00','ffc85d','ec400b','3a171a'],True)
    x,y=240,245
    poly(t,[230,-5,455,-5,283,522,52,522],'161018')
    for i in range(20):
        yy=i*31-71
        ln(t,[229-yy*.337,yy,433-yy*.327,yy+58],'4a3633',8)
    for i,col in enumerate(['191927','da571b','150e10','fcb55d','49242b','1d1318']):
        circ(t,x,y,184-i*6,col)
    for i in range(60):
        a=i*pi/30
        d=126 if i%5==0 else 136
        ln(t,[x+d*cos(a),y+d*sin(a),x+144*cos(a),y+144*sin(a)],'ffa650' if i%5==0 else '746158',7 if i%5==0 else 2)
    for i in (12,3,6,9):
        a=i*pi/6
        label(t,x+104*sin(a)-17,y-104*cos(a)-14,34,28,str(i),'ff9428','din',fit=True)
    label(t,x-43,y-65,86,15,'R A I J I N','ffd384','din')
    for xx,yy in [(x-60,y+20),(x+60,y+20),(x,y+63)]:
        circ(t,xx,yy,26,'26161a',None,'ff8a2c',2)
        ln(t,[xx,yy,xx+12,yy-12],'ff7f20',2)
    ln(t,[x-69,y-46,x,y,x+99,y-62],'fff2d0',8)
    ln(t,[x-24,y-36,x+62,y+113],'ff5516',4)
    circ(t,x,y,8,'ff9144')
    label(t,37,421,438,74,'R A I J I N','fff3dd','din','180d11',2)
    vlabel(t,438,16,52,224,'時を刻む','ffe7b2','mincho','451315',2)
    return t

def orbit():
    t=Image.new('RGB',(512,512))
    grad(t,0,0,512,512,['010731','10165d','0d6bc7','19c2ff','10147d','061057'])
    for i in range(460):
        x,y=R.randrange(512),R.randrange(512)
        circ(t,x,y,R.choice([0,0,0,1,2]),cvar('afffff',.36,1))
    globe=Image.new('L',(512,512))
    circ(globe,248,209,158,255)
    sphere=Image.new('RGB',(512,512))
    grad(sphere,0,42,512,328,['d6fefe','89ffff','047cfa','1346bf','152088','080f49','030a2a','131546'])
    for y in range(60,363):
        if y%4==1: continue
        dx=sqrt(max(0,158**2-(y-209)**2))
        x1,x2=248-dx,248+dx
        v=R.random()
        if v<.43:
            arc(sphere,248,y-29,dx,21,162,cvar('2578ea',.38,1.15),R.choice([1,1,3]),33)
    t.paste(sphere,(0,0),globe)
    circ(t,248,209,158,None,None,'9af7ff',3)
    for r,c,w in [(255,'8247ff',5),(247,'acf2ff',3),(232,'059fff',6),(217,'faffff',8),(192,'5f9bfa',2)]:
        pts=[]
        for i in range(-65,245):
            a=i*pi/180
            if 0<=i<=180 or abs(cos(a))*r>157:
                xx=248+cos(a)*r
                yy=205+sin(a)*.194*r
                pts.extend([xx,yy-.324*(xx-248)])
            elif pts:
                ln(t,pts,c,w)
                pts=[]
        if pts: ln(t,pts,c,w)
    for x,y in [(42,88),(419,64),(86,336),(451,260)]:
        poly(t,star_points(x,y,23,4,4),'f1ffff')
        glow(t,x,y,35,35,'3b74e4')
    label(t,20,360,472,104,'ORBIT','f8ffff','bold')
    label(t,92,478,330,22,'S O U N D   S Y S T E M','80faff','din')
    return t

def sakura():
    t=Image.new('RGB',(512,512))
    grad(t,0,0,512,512,['a6135a','fe8abe','ffd5e4','f9f2e4','ff92c1'])
    circ(t,244,270,201,'f32271')
    for j in range(7):
        start=(514,218-j*20)
        end=(R.randint(-90,502),R.randint(-80,130))
        points=[]
        for n in range(7):
            x=start[0]+(end[0]-start[0])*n/6
            y=start[1]+(end[1]-start[1])*n/6+R.uniform(-17,17)
            points.extend([x,y])
        ln(t,points,'480f37',6)
        for k in range(46):
            x0,y0=R.choice(list(zip(points[2::2],points[3::2])))
            x=x0+R.gauss(0,35)
            y=y0+R.gauss(0,33)
            r=R.uniform(3,13)
            for v in range(5):
                a=v*2*pi/5
                circ(t,x+r*cos(a)*.55,y+r*sin(a)*.55,r*.49,R.choice(['fffbec','ffd3dc','ffbabe','ff8eac']))
            circ(t,x,y,r*.18,'ff859f')
    for j in range(39):
        x,y=R.randint(0,511),R.randint(143,509)
        r=R.uniform(3,11)
        poly(t,[x-r,y,x-r*.3,y-r,x+r,y-r,x+r*.3,y],'ffe3d9')
    vlabel(t,134,65,169,346,'春風','fffbe0','mincho','990d45',3)
    vlabel(t,338,161,32,245,'さくらまつり','ffeddb','medium')
    label(t,80,449,352,43,'H A R U K A Z E','5c0b42','serif')
    return t

def signs():
    atlas=Image.new('RGB',(2048,2048))
    for i in range(16):
        atlas.paste(vertical(i),((i%8)*128,(i//8)*1024))
    for i,paint in enumerate([sunset,drink,ramen,idol,tire,chronos,orbit,sakura]):
        tile=paint()
        tile=grain(bloom(tile,184,.28),2.1,9)
        for j in [0,509]:
            box(tile,j,0,3,512,'19172a')
            box(tile,0,j,512,3,'19172a')
        atlas.paste(tile,(1024+(i%2)*512,(i//2)*512))
    save(atlas,'signs')

# Ground-floor retail. The five planes are fascia, mullions, glass reflections,
# foreground furniture and the shop interior seen beyond them.
STORE=(
    # Ambience, neon, structural finish, shop name, secondary sign
    ('a0ccec','31ffff','20304a','MINATO  MART','ミナトマート'),
    ('ff9141','ffc043','3d2123','焔らーめん','博多豚骨'),
    ('6131d7','e642ff','1f1148','PIXEL  PALACE','ゲームセンター'),
    ('6b96bf','b3f2ff','2c3a4c','A O I   T O W E R','青井ビル'),
    ('ee6837','ff4719','311a1a','炭火焼  国吉屋','地酒と逸品'),
    ('416bc5','168aff','152351','オリオン電機','ORION  ELECTRIC'),
    ('375072','7e9db7','283143','配送センター','関係者以外立入禁止'),
    ('c27543','ffbb66','301b1c','琥珀珈琲','K O H A K U  C O F F E E'),
    ('85256a','ff268f','380f35','うた広場','K A R A O K E'),
    ('b0dbd1','01f281','17433f','あおば薬局','処方せん受付'),
    ('3f5368','6786ae','1c2230','N 7    A U T O','タイヤ交換'),
    ('7382aa','dff5ff','1d2235','N  O  C  T  I  S','限定コレクション'),
    ('de813b','ff5835','301816','鮨 甚兵衛','江戸前寿司'),
    ('cb8547','ffd38a','362322','東雲書房','S H I N O N O M E   B O O K S'),
    ('7792b0','158aff','1a2441','海浜駅','KAIHIN STATION'),
    ('547591','00d9cd','142737','H O T E L    S H I O N','ホテル汐音'),
)
MISC=['cf3542','ec9164','fff4cd','fee09a','d4be97','d18535','368eb3','6eb878','8fa9a7','cf997e','f7dbca','fbf4dc','ae452a']

def beam(t,x,y,w,h,c):
    grad(t,x,y,w,h,[mul(c,.3),mul(c,1.38),c,mul(c,.78),mul(c,.42)],True)
    if w>4:
        box(t,x,y,1,h,mul(c,1.75))
        box(t,x+w-1,y,1,h,mul(c,.2))

def vending(t,x,y,col):
    box(t,x+3,y+5,73,125,'080b13')
    grad(t,x,y,72,126,[mul(col,.7),col,mul(col,.69)],True)
    box(t,x+2,y,68,1,mix(col,'ffffff'))
    rr(t,x+3,y+4,66,60,3,'101e38')
    grad(t,x+6,y+6,60,55,['547c93','9fbccb','48627a'])
    for j in range(3):
        for k in range(9):
            xx=x+7+k*6.5
            yy=y+6+j*18
            c=mul(R.choice(MISC),.74)
            box(t,xx,yy+4,5,10,c)
            box(t,xx+1,yy+1,3,4,'ddebfb')
            box(t,xx+1,yy+7,3,2,'bfd3e8')
            box(t,xx,yy+15,5,2,'284083')
            box(t,xx+1,yy+15,2,1,'91faff')
    rr(t,x+7,y+99,58,16,3,'171926',mix(col,'ffffff',.38))
    box(t,x+6,y+72,31,19,'feede0')
    label(t,x+9,y+75,26,12,'冷たい','173593')
    box(t,x+45,y+67,19,25,'1b293a')
    box(t,x+47,y+72,11,4,'d8392f')
    circ(t,x+56,y+85,3,'00deb9')
    for k in [6,58]: box(t,x+k,y+124,9,5,'14151c')
    glow(t,x+34,y+23,52,45,'0b151e')

def merchandise(t,x,y,w,h,kind='retail',dim=.84):
    cols=round(w/84)
    shelves=round(h/(16 if kind=='books' else 21))
    sec=w/cols
    sh=h/shelves
    grad(t,x,y,w,h,[mul('353340',dim),mul('1f1725',dim)])
    for i in range(cols):
        xx=round(x+sec*i)
        for j in range(shelves):
            yy=round(y+j*sh)
            place=xx+3
            while place<xx+sec-7:
                pw=R.randint(3,6) if kind=='books' else R.randint(4,12)
                ph=round(sh*R.uniform(.52,.86))
                c=cvar(R.choice(MISC),.55*dim,dim)
                if kind=='sake':
                    pw=7; ph=round(sh*.55)
                    c=R.choice(['532e18','303127','283b2c','28242c'])
                    box(t,place+2,yy+1,3,sh*.47,c)
                    box(t,place+2,yy+1,3,2,'a79172')
                box(t,place,yy+sh-ph-1,pw-1,ph,c)
                box(t,place,yy+sh-ph-1,1,ph,mul(c,.7))
                box(t,place+1,yy+sh-ph+2,pw-2,max(1,.35*ph),mix(c,'ebe3c5',.4 if kind!='sake' else .78))
                if kind=='books':
                    box(t,place,yy+sh-4,pw-1,1,mul(c,1.38))
                place+=pw
            box(t,xx,yy+sh-1,sec,2,mul('848793',dim*.66))
            box(t,xx+4,yy+sh-1,sec-9,1,mul('f7e2cf',dim))
            if kind=='retail':
                for k in range(4):
                    box(t,xx+4+17*k,yy+sh-1,9,2,mul('ffed9a',dim))
                    box(t,xx+4+17*k,yy+sh-1,3,2,mul('f63619',dim))
        beam(t,xx,y,4,h,'654642' if kind in ('books','sake') else '838394')

def poster(t,x,y,w,h,fg,bg,words):
    box(t,x+2,y+2,w,h,'192138')
    box(t,x,y,w,h,bg)
    box(t,x,y,w,3,fg)
    label(t,x+3,y+6,w-6,round(h*.28),words,fg)
    for k in range(3):
        for j in range(2):
            box(t,x+4+j*w*.45,y+round(h*.47)+k*4,w*.32,2,fg)
    box(t,x+3,y+h-7,w-6,4,fg)
    box(t,x+4,y+h-6,w*.52,1,bg)

def lantern(t,x,y,scale,light):
    h=42*scale
    w=25*scale
    box(t,x-1,y-43,2,46,'140d19')
    box(t,x-w*.37,y-3,w*.74,h+6,'271621')
    rr(t,x-w/2,y,w,h,9,light)
    glow(t,x,y+h*.44,w*.44,h*.6,mix(light,'ffffff',.28))
    for yy in range(y+3,round(y+h-3),3):
        box(t,x-w/2+1,yy,w-2,1,mul(light,.74))
    vlabel(t,x-w*.28,y+3,w*.56,h-6,R.choice(['名物','地酒','宴会','生麦酒']),'371419','mincho')
    glow(t,x,y+h*.55,w*1.42,h,mul(light,.29))

def enter(t,x,w,steel,accent,automatic=True):
    beam(t,x-5,67,11,179,steel)
    beam(t,x+w-5,67,11,179,steel)
    beam(t,x+w/2-4,93,8,151,steel)
    box(t,x,88,w,6,mul(steel,1.15))
    box(t,x,94,w,2,mul(steel,.36))
    box(t,x,241,w,5,mul(steel,1.3))
    for i in range(2):
        xx=x+i*w/2
        col=mix(steel,accent,.45)
        if automatic:
            box(t,xx+5,167,w/2-10,4,col)
            box(t,xx+5,171,w/2-10,1,mix(col,'ffffff'))
            box(t,xx+14,190,w/2-28,11,mix(col,'ffffff'))
            label(t,xx+19,192,w/2-38,7,'自動ドア',mul(steel,.63),'medium',fit=True)
        else:
            beam(t,xx+(w/2-18 if not i else 11),140,4,49,mix(col,'ffffff'))
    rr(t,x+w*.5-9,86,18,6,3,'17131c')
    circ(t,x+w*.5,89,1,'fb7235')

def shop_sign(t,idx):
    ambient,accent,frame,title,sub=STORE[idx]
    white=mix(accent,'ffffff',.84)
    box(t,0,0,1024,71,'101021')
    grad(t,0,2,1024,61,[mul(frame,.57),mul(frame,1.2),frame,mul(frame,.58)])
    if idx==0:
        box(t,10,4,1004,57,'144db5')
        box(t,10,7,1004,11,'1ed3ff')
        box(t,10,20,1004,21,'82aebc')
        box(t,10,43,1004,6,'96ed75')
        rr(t,265,4,494,57,2,'95b2c4')
        for j in range(3):
            poly(t,[287+j*14,51,301+j*14,13,314+j*14,13,300+j*14,51],['137ccf','10c8bf','7bc948'][j])
        label(t,350,14,358,35,title,'032971','bold')
        label(t,64,24,153,11,sub,'09305a','heavy')
        label(t,828,24,140,11,'OPEN  24  HOURS','09305a','din')
    elif idx in (1,4,7,12,13):
        for x in range(8,1018,17):
            grad(t,x,7,16,49,[mul(frame,1.5),mul(frame,.86),frame],True)
            box(t,x,9,1,44,mul(accent,.32))
        if idx==1:
            box(t,18,7,988,49,'ca2b12')
            box(t,20,12,984,38,'d6971d')
            label(t,284,11,460,41,title,'110c16','medium')
            for x,word in ((53,sub),(831,'自家製麺')):
                rr(t,x,15,142,31,2,'a7260b')
                label(t,x+8,20,126,20,word,'ffedb0','heavy')
        elif idx==4:
            label(t,318,12,391,38,title,'ffdc95','mincho','431618',2)
            for x,word in [(53,'新鮮魚介'),(816,sub)]:
                label(t,x,21,157,19,word,'ffa856','medium')
            for x in (264,754):
                circ(t,x,32,23,'b21d10',border='e47b39',s=2)
                label(t,x-14,17,28,31,'酒','ffdeb4','mincho')
        elif idx==7:
            label(t,369,11,284,32,title,'ffdb9e','mincho')
            label(t,390,48,242,9,sub,'ffb66d','serif')
            for x in [310,710]:
                circ(t,x,32,20,None,None,'f4ad62',2)
                arc(t,x,27,11,0,180,'ffd097',5)
                box(t,x-10,40,20,1,'efb682')
        elif idx==12:
            box(t,324,5,368,54,'b79a69')
            label(t,383,10,260,43,title,'21141e','medium')
            rr(t,650,20,23,25,1,'b4361a')
            label(t,653,22,17,18,'鮨','ffdab6','mincho')
            label(t,80,21,166,20,sub,'ffcc93','mincho')
            label(t,787,21,168,20,'季節の味','ffcc93','mincho')
        else:
            box(t,32,7,962,49,'baa888')
            label(t,351,11,296,39,title,'251421','medium')
            label(t,59,23,203,18,'文庫  雑誌  文具','621d12')
            label(t,746,24,207,15,sub,'621d12','din')
    elif idx in (2,8):
        for i in range(4,1020,9):
            box(t,i,4,3,54,mul(ambient,.4))
        for i in range(2):
            box(t,12,6+i*51,1000,2,accent)
            for k in range(3):
                a=28+k*26 if i==0 else 996-k*26
                s=1 if i==0 else -1
                ln(t,[a,14,a+16*s,32,a,50],white,5)
        if idx==2:
            label(t,230,12,561,39,title,'ffdffa','italic','ec28ff',2)
            label(t,802,20,113,24,sub,'39f8ff')
            label(t,108,19,101,24,'24 H','55f6ff','din')
        else:
            label(t,298,10,423,41,title,'ffc9f0','black','ff2580',2)
            for x in [117,759]:
                label(t,x,21,144,20,sub,'fff3df','din')
    elif idx in (3,11,15):
        box(t,8,4,1008,47,mul(frame,.61))
        box(t,9,50,1006,1,mul(ambient,.86))
        label(t,281,15,462,25,title,white,'serif' if idx!=3 else 'din')
        if idx!=11:
            label(t,804,18,141,19,sub,mix(ambient,'ffffff',.4),'thin')
        if idx==15:
            for j in range(3):
                pts=[]
                for x in range(135,242):
                    pts.extend([x,21+6*j+sin(.081*x)*5])
                ln(t,pts,'6cdecd',2)
        elif idx==3:
            for j in range(3): box(t,183+12*j,11+4*j,8,33-4*j,'94caee')
    elif idx in (5,9,14):
        bg=['0634b0','9dbda8','92a6c1'][(5,9,14).index(idx)]
        box(t,12,4,1000,56,bg)
        box(t,12,49,1000,6,accent)
        if idx==5:
            box(t,13,6,998,5,'f41318')
            label(t,281,14,469,33,title,'ffdc13','black','ab1808',1)
            label(t,41,19,179,23,'家電  パソコン','f7fcff')
            label(t,784,20,191,20,sub,'f7fcff','din')
        elif idx==9:
            for x in [83,223]:
                box(t,x,10,13,35,'027748')
                box(t,x-11,21,35,13,'027748')
            label(t,114,18,87,22,'くすり','056643')
            label(t,326,10,363,35,title,'002e23')
            label(t,767,16,205,25,sub,'034930')
        else:
            box(t,66,9,94,36,'0f59b3')
            label(t,80,16,66,23,'KS','f7fdff','italic')
            label(t,187,12,203,33,title,'0d1c3a')
            label(t,416,12,346,32,sub,'04102c','din')
            label(t,842,18,104,19,'南  口','1d376f')
    else:
        box(t,8,7,1008,5,'0f101d')
        box(t,8,48,1008,2,'656377')
        if idx==10:
            for x in (226,254,282):
                poly(t,[x,45,x+11,10,x+31,10,x+20,45],'c9213e')
            label(t,340,13,310,30,title,'ecf9ff','italic')
            label(t,704,16,161,23,sub,'e2bda6','medium')
        else:
            label(t,338,14,337,27,title,'a0aabe','medium')
            label(t,722,18,201,17,sub,'acaa98','medium')
    for i in range(52,1024,101):
        box(t,i-11,64,22,2,mix('ffffff',ambient,.4))
        glow(t,i,66,50,20,mul(ambient,.38))

def foodshop(t,idx,ambient,accent,frame):
    merchandise(t,34,111,958,63,'sake',.86)
    for i in range(89,991,126):
        beam(t,i,93,9,118,frame)
        if i not in (467,593):
            box(t,i+24,105,44,40,'ecd5a3')
            for k in range(4):
                vlabel(t,i+27+k*10,108,7,34,R.choice(['天ぷら','焼き魚','うどん','刺身','生ビール']),'421723','mincho')
    for i in range(15,1000,54):
        if R.random()<.52:
            box(t,i,166,16,11,mul(frame,.74))
            for k in range(4):
                box(t,i+k*3,157,1,10,mul(ambient,.72))
        else:
            rr(t,i,169,18,8,4,'dbbea5')
        box(t,i+21,163,7,14,'512925')
        box(t,i+21,165,7,5,'a13010')
    for x in [9,605]:
        grad(t,x,177,410,50,[mul(ambient,.82),mul(ambient,.61),mul(frame,1.1),mul(frame,.45)])
        box(t,x,180,410,2,'341921')
        for k in range(x,x+411,17):
            box(t,k,191,1,34,mul(frame,.86))
        for k in range(x+28,x+395,48):
            box(t,k,194,4,37,'281821')
            box(t,k+20,194,4,37,'2f1b25')
            box(t,k-2,211,27,3,'261620')
            rr(t,k-5,191,34,6,2,'713126' if idx==12 else '541722')
            if idx==7:
                box(t,k,158,4,37,'1f1418')
                box(t,k+20,158,4,37,'1f1418')
                rr(t,k-2,159,27,21,4,'301c1b')
    if idx==7:
        for x in range(64,1002,93):
            ln(t,[x,62,x,117],'321919',2)
            poly(t,[x-7,109,x+7,109,x+16,124,x-16,124],'432120')
            box(t,x-12,124,24,3,'ffeb8b')
            glow(t,x,128,41,42,'91491c')
    else:
        for x in [25,188,351,642,805,968]:
            lantern(t,x,94,1.28,accent)

def sushi(t):
    # Sand-coloured shoji with a hand-inked salmon crest at each end.
    for x in [27,629]:
        grad(t,x,83,370,148,['854524','cca372','d7ad72','9b6b3c'])
        for xx in range(x,x+370,21):
            box(t,xx,83,2,149,'885127')
        for yy in range(83,232,21):
            box(t,x,yy,370,2,'78421e')
        for xx in (x+24,x+312):
            box(t,xx,104,42,110,'b09b7e')
            vlabel(t,xx+6,107,30,97,'おまかせ','592021','mincho')
        cx=x+188
        circ(t,cx,161,60,'211824',border='663326',s=4)
        circ(t,cx,161,54,None,None,'e8ae65',2)
        poly(t,[cx-40,179,cx-33,159,cx-23,149,cx-11,146,cx+13,131,
                cx+10,143,cx+25,148,cx+43,132,cx+40,152,cx+46,166,
                cx+24,156,cx+2,169,cx-10,184,cx-13,173,cx-34,175],'f3c27c')
        circ(t,cx-27,161,2,'481b1d')
        arc(t,cx-26,164,10,-77,56,'481b1d',2)
        for j in range(3):
            ln(t,[cx-7+j*7,150,cx-12+j*7,166],'481b1d',2)
        for j in range(3):
            pts=[]
            for k in range(-23,23):
                pts.extend([cx+k,188+j*4+sin(k*.28)*2])
            ln(t,pts,'d0995e')
    for x in (446,529):
        beam(t,x,110,5,118,'692f1e')
        grad(t,x+6,140,77,44,['b16735','e6ae6c','612d23'])
    for x in (40,289,742,965):
        box(t,x-7,76,14,3,'ffebb6')
        glow(t,x,79,34,52,'643710')

def shopping(t,idx,ambient,accent,frame):
    kind='books' if idx==13 else 'retail'
    if idx==13: merchandise(t,14,97,995,125,kind,.9)
    else: merchandise(t,14,121,995,78,kind,.7)
    for x in [16,610]:
        merchandise(t,x,151 if idx!=13 else 134,399,91 if idx!=13 else 109,kind,.91)
        for k in [x+32,x+191,x+357]:
            box(t,k,103,1,17,frame)
            box(t,k-25,112,51,18,mul(frame,.78))
            box(t,k-24,113,49,15,mul(accent,.58))
            label(t,k-17,116,35,9,R.choice(['人気商品','お得','新発売','おすすめ']),'fff2bc','medium')
    for x in [411,577]:
        grad(t,x,122,43,95,[mul('68798e',.57),mul('62757b',.82)],True)
        for j in range(5):
            box(t,x,130+j*19,43,2,mul('adc6d4',.58))

def entertainment(t,idx,ambient,accent,frame):
    if idx==2:
        for x in range(21,985,76):
            c=R.choice(['e47cff','0bcff6','effff0','ff2378'])
            box(t,x,103,73,123,'1c0f3b')
            box(t,x+3,106,67,17,c)
            label(t,x+6,108,62,12,'CATCH!','461558','italic')
            grad(t,x+6,125,61,58,[mul(c,.89),mul(c,.24),mul(c,.68)])
            ln(t,[x+42,125,x+42,143,x+37,151],'453e69',2)
            ln(t,[x+42,142,x+47,151],'453e69',2)
            for j in range(11):
                xx=x+R.randint(11,59)
                yy=R.randint(159,181)
                circ(t,xx,yy,7,R.choice(['ffecec','bc8f4d','f58ca5','9eb7f6']))
                for i in (-2,2): circ(t,xx+i,yy-1,1,'3b2439')
            box(t,x+5,185,62,4,c)
            box(t,x+7,201,21,16,mul(c,.34))
            circ(t,x+54,202,4,c)
            box(t,x+3,189,2,38,c)
            box(t,x+68,189,2,38,c)
    elif idx==5:
        # A wall of televisions with three different demos and a computer
        # counter. Change the sizes and prices with the actual products.
        for j,(x,y,w,h) in enumerate([(18,91,184,107),(206,99,98,58),(307,99,98,58),
                (612,94,163,92),(782,101,103,61),(891,101,112,61)]):
            rr(t,x-2,y-2,w+4,h+5,3,'060d1e','536589')
            sky=['ca6b94','426ae2','11b0cd','f4936c','5051c3','e77921'][j]
            grad(t,x,y,w,h,['152653',sky,'272457'])
            if j%3==0:
                circ(t,x+w*.65,y+h*.38,.186*h,mix(sky,'ffffff',.72))
                poly(t,[x,y+.69*h,x+.27*w,y+.48*h,x+.46*w,y+.61*h,x+.68*w,y+.44*h,x+w,y+.77*h,
                    x+w,y+h,x,y+h],'16193c')
                for n in range(9):
                    box(t,x+w*.56+n%3*13,y+h*.79+n*1.7,17-n,1,mix(sky,'ffffff',.11))
            elif j%3==1:
                for n in range(5):
                    arc(t,x+7+n*10,y+18+n*6,22,-61,121,mix(sky,'fb61eb',n*.16),3)
                label(t,x+w*.62,y+h*.24,w*.3,h*.37,'4K','edf5ff','italic')
            else:
                for n in range(6):
                    ln(t,[x+n*7,y+7,x+w*.71,y+h*.5,x+n*7,y+h-6],mul(sky,1.31),2)
                box(t,x+w*.73,y+8,w*.22,h-16,mix('ffffff',sky,.49))
            box(t,x+3,y+h-10,36,8,'efdc8b')
            label(t,x+5,y+h-9,29,6,['¥69,800','¥32,800','¥38,500','¥49,800','¥22,600','¥29,990'][j],'bc210c','din')
        for x in (211,794):
            for n in range(3):
                xx=x+n*66
                rr(t,xx,170,61,37,2,'0c1830','a8b3cb')
                grad(t,xx+3,173,55,29,['111b37','1a4183','46aafa'])
                ln(t,[xx+5,199,xx+26,181,xx+47,187,xx+57,178],'3ff1ed',1)
                poly(t,[xx,207,xx+61,207,xx+65,213,xx-3,213],'a2bbd9')
            box(t,x-8,213,211,11,'13284e')
            box(t,x-8,213,211,2,'72b1ff')
        for x in (32,615):
            for j in range(5):
                box(t,x+j*27,207,24,19,'9cb3c9' if j%2 else '193160')
                box(t,x+j*27+3,213,15,4,'3b88af')
    else:
        # Lit stairway up to the karaoke rooms.
        for x in [31,668]:
            for i in range(18):
                y=95+i*7
                box(t,x-i*3+63,y,170+6*i,7,mul(frame,1.4))
                box(t,x-i*3+63,y,170+6*i,2,mul(accent,.9))
            for i in [0,1]:
                xx=x+60+172*i
                xx2=xx+(2*i-1)*54
                ln(t,[xx,72,xx2,191],'ffd1ea',2)
                ln(t,[xx2,191,xx2,214],frame,3)
        for i in [354,559]:
            box(t,i,110,109,97,'43143b')
            beam(t,i,119,64,79,'611859')
            box(t,i+4,123,56,41,'f283c0')
            label(t,i+6,126,52,36,'受付','440a3f')
            rr(t,i+12,176,41,9,1,'210d1c')
            box(t,i+16,178,33,1,'65c8fa')
        box(t,367,190,297,34,'7b255c')
        box(t,366,189,300,3,'fa7ee2')
    for x in [250,780]:
        glow(t,x,115,124,70,mul(accent,.38))

def lobby(t,idx,ambient,accent,frame):
    for x in range(13,986,54):
        grad(t,x,101,53,104,[mul(frame,1.04),mul(ambient,.52),mul(frame,.8)])
        box(t,x,103,1,102,mul(frame,.78))
    if idx in [3,15]:
        for x in [25,729]:
            if idx==15:
                grad(t,x-5,102,278,69,['132b37','124b50','226969','11353f'])
                for xx in range(x,x+268,9):
                    box(t,xx,102,1,64,'255859')
                for i in range(3):
                    pts=[]
                    for k in range(-32,40):
                        pts.extend([x+134+k,149+i*3+sin(k*.148)*4])
                    ln(t,pts,'6bdfce')
                box(t,x,101,268,2,'9fffdc')
                glow(t,x+134,102,190,54,'0b5c4e')
            grad(t,x,167,268,51,[mul(ambient,.84),mul(ambient,.32),mul(frame,.75)])
            box(t,x,173,268,2,mul(frame,.52))
            label(t,x+52,121,173,21,'S H I O N' if idx==15 else 'A O I',mix(ambient,'ffffff',.86),'serif')
            for j in (x+43,x+168):
                box(t,j,147,33,17,'0e1924')
                box(t,j+15,160,3,7,'19263b')
            for j in (x+11,x+254):
                box(t,j,111,5,45,mix('ffe699',accent,.4))
                glow(t,j,132,47,58,'7e6a36')
        for x in [350,672]:
            beam(t,x,83,37,143,'6f7278' if idx==3 else '16474d')
            foliage(t,x+4,224,79,'203c43')
            rr(t,x-13,203,33,26,7,'171d28')
        if idx==15:
            for xx in [66,299,692,917]:
                for j in (0,9,18):
                    h=R.randint(16,35)
                    box(t,xx+j,71,1,h,'654c32')
                    circ(t,xx+j,75+h,4,'ffe78d',8)
                    glow(t,xx+j,75+h,16,17,'70421c')
            for i in (39,145,280,675,846,938):
                box(t,i,192,25,6,'142025')
                box(t,i,196,25,2,'b18757')
    elif idx==11:
        for x in [37,229,614,801]:
            grad(t,x,98,188,124,['3c4c69','7c86a6','2a354a'])
            for j in range(2):
                xx=x+47+j*85
                y=R.randint(108,119)
                hue=R.choice(['0b1120','141120','918678','5d343b','8a756a'])
                circ(t,xx,y,9,'685f62',12)
                box(t,xx-4,y+7,8,10,'ac9f94')
                for side in (1,-1):
                    ln(t,[xx+side*14,y+19,xx+side*25,y+53],'d3cfc7',5)
                    ln(t,[xx+side*8,y+50,xx+side*9,y+68,xx+side*12,y+95],'cec8c9',7)
                    ln(t,[xx+side*8,y+50,xx+side*9,y+70],hue,13)
                    ln(t,[xx+side*10,y+96,xx+side*17,y+97],hue,6)
                poly(t,[xx-9,y+12,xx+9,y+12,xx+24,y+20,xx+18,y+37,xx+15,y+31,xx+16,y+57,xx-16,y+57,xx-15,y+27,xx-21,y+34,xx-26,y+23],hue)
                ln(t,[xx-7,y+12,xx,y+18,xx+7,y+12],mix(hue,'ffffff',.45),2)
                glow(t,xx,99,43,33,'342c2e')
                box(t,xx-12,95,24,3,'fffbe9')
            box(t,x,220,188,16,'222537')
    elif idx==14:
        for i in range(15,982,164):
            box(t,i,100,156,53,'163964')
            box(t,i+4,103,148,46,'8297a8')
            for j in range(3):
                xx=i+R.randint(4,48)
                yy=116+j*10
                ln(t,[xx,yy,xx+46,yy,xx+56,yy-9,i+134,yy-9],R.choice(['035458','961405','032877']),3)
                for k in range(6): circ(t,xx+8*k,yy,2,'f3f5e8')
            if i%3:
                box(t,i+13,156,127,26,'0d1e2b')
                label(t,i+22,161,105,12,R.choice(['普通 新星行','快速 港方面','中央線 のりば']),'f8ae3f','medium')
        for i in range(41,1014,93):
            rr(t,i,164,29,63,3,'3f5260')
            box(t,i+3,167,23,8,'36ffbf')
            box(t,i+3,177,23,43,'163d82')
            label(t,i+7,184,14,13,'↑','dafffa','heavy')
            beam(t,i,187,4,38,'8a9dad')
            beam(t,i+26,187,4,38,'8a9dad')
        for i in [200,822]: beam(t,i,76,27,156,'607185')

def shutters(t,idx,ambient,accent,frame):
    for i,x in enumerate([18,348,678]):
        top=73
        height=165
        if idx==10 and i==1:
            height=31
            box(t,x,75,323,169,'17182a')
            merchandise(t,x+27,107,246,63,'retail',.33)
            for xx in [x+18,x+62,x+119,x+265]:
                for k in range(R.randint(3,6)):
                    pos=227-k*13
                    rr(t,xx,pos,43,13,3,'080b13')
                    for n in range(2,42,4):
                        ln(t,[xx+n,pos+2,xx+n-2,pos+6,xx+n,pos+10],'222536',1)
                    box(t,xx+3,pos+1,37,1,'383d4a')
            for xx in [x+45,x+213]:
                box(t,xx,106,71,3,'aedbf9')
                glow(t,xx+36,109,92,65,'263e73')
        for yy in range(top,top+height,6):
            col=mul(ambient,max(.32,1.17-(yy-62)*.0046))
            grad(t,x,yy,320,6,[mul(col,.36),mul(col,.65),mul(col,.81),mul(col,.62),mul(col,.31)])
        for j in range(25):
            xx=R.randrange(x,x+310)
            box(t,xx,top,1,height,mul(frame,R.uniform(.5,1.5)))
        beam(t,x-6,70,14,176,frame)
        beam(t,x+313,70,14,176,frame)
        if height>60:
            if idx==6:
                label(t,x+113,103,81,53,f'0{i+1}','868b9a','compact')
                poster(t,x+210,158,54,30,'8f131a','cbccc4','駐車禁止')
            else:
                label(t,x+71,117,183,33,'N7 AUTO','576182','italic')
                box(t,x+72,157,181,3,'732a45')
    if idx==6:
        condenser(t,11,107,59,41)
        condenser(t,11,152,59,41)
        vending(t,929,116,'822f2c')

def streetshop(idx):
    ambient,accent,frame,title,sub=STORE[idx]
    t=Image.new('RGB',(1024,256))
    grad(t,0,0,1024,256,[frame,mul(frame,.7),mul(ambient,.76),mul(ambient,.45),mul(frame,.36)])
    # Floor reflection and receding ceiling panels
    grad(t,0,201,1024,55,[mul(ambient,.39),mul(ambient,.64),mul(ambient,.38)])
    for i in range(-300,1420,62):
        x=512+(i-512)*.63
        ln(t,[i,249,x,202],mul(frame,1.1))
        ln(t,[i,69,x,113],mul(frame,1.12))
    if idx not in (6,10):
        for i in range(9,1024,106):
            box(t,i,79,77,4,mix(ambient,'ffffff',.68))
            glow(t,i+38,82,84,28,mul(ambient,.53))
            box(t,i+22,99,46,2,mix(ambient,'ffffff',.57))
    if idx in (1,4,7): foodshop(t,idx,ambient,accent,frame)
    if idx==12: sushi(t)
    if idx in (0,9,13): shopping(t,idx,ambient,accent,frame)
    if idx in (2,5,8): entertainment(t,idx,ambient,accent,frame)
    if idx in (3,11,14,15): lobby(t,idx,ambient,accent,frame)
    if idx in (6,10): shutters(t,idx,ambient,accent,frame)
    backdrop=t.copy()
    uncovered=t.copy()
    if idx not in (6,10,14):
        # Indirect exterior reflections and highlights on the glass.
        reflection=Image.new('RGB',t.size)
        for i in range(38):
            x=R.randrange(1024)
            col=mul(R.choice(['7756d9','508bca','4d8de6','e461c1']),R.uniform(.03,.24))
            poly(reflection,[x,67,x+R.randint(3,68),67,x+R.randint(-19,36),236,x-20,236],col)
            if i%2:
                box(reflection,x,R.randrange(75,200),R.randint(11,54),2,mul(col,1.55))
        t=ImageChops.add(t,reflection.point([int(x*.35) for x in range(256)]*3))
        uncovered=t.copy()
        for i in [12,113,214,315,709,810,911,1012]:
            beam(t,i,70,8,177,frame)
            box(t,i,71,1,162,mix(frame,ambient))
        for x in [14,612]:
            box(t,x,228,398,18,frame)
            box(t,x,229,398,1,mul(frame,1.8))
            box(t,x,107,398,6,frame)
            box(t,x,108,398,1,mul(frame,1.95))
            if idx==4:
                for i in range(x,x+398,13):
                    box(t,i,110,4,123,mul(frame,.76))
                    box(t,i+1,110,1,123,mul(ambient,.35))
        enter(t,418,188,mul(frame,1.35),accent,idx not in (1,4,7,11,12,13))
        if idx==5:
            poster(t,329,117,55,64,'a10c22','ffe356','特価')
            rr(t,912,161,64,62,2,'e2e9f0','a30012',2)
            box(t,914,163,60,10,'ac1f1d')
            label(t,919,165,50,6,'モバイル通信','fff3c9','medium')
            label(t,918,176,51,23,'5G','173b82','italic')
            label(t,918,204,51,11,'受付中','221534')
            label(t,29,114,78,17,'有機EL','edeff1','medium')
        if idx in (0,9,13):
            words={0:['お弁当','新発売','お買い得'],9:['処方せん','花粉対策','健康相談'],13:['新刊','フェア','話題作']}[idx]
            for j,i in enumerate([145,330,840]):
                poster(t,i,123+j*8,51+j*5,51-j*8,['ad2035','1744b8','163673'][j],['eadfb4','f5bb38','a2cbd1'][j],words[j])
        if idx in (1,4,12):
            color={1:'85181a',4:'11223b',12:'a28565'}[idx]
            for i in range(6):
                x=410+34*i
                box(t,x,90,32,59,color)
                box(t,x,96,31,1,mul(color,.72))
                box(t,x,145,32,1,mul(color,.72))
            label(t,435,113,154,24,'営業中' if idx==1 else 'いらっしゃい','e4c990' if idx!=12 else '321422','mincho')
            poster(t,359,128,44,71,'472a1d','e4bd7a','御品書')
            lantern(t,650,109,1.53,'ff5616')
        if idx in (2,8):
            for x in [121,829]:
                poster(t,x,114,88,92,'ffe7ec','db1075','半額' if idx==8 else '新登場')
            for x in (44,381,638,979):
                box(t,x,82,5,157,mix(accent,'ffffff',.47))
                glow(t,x,157,35,110,mul(accent,.48))
        if idx in (3,7,15):
            for xx in (120,877):
                foliage(t,xx,239,106,'192f31')
                rr(t,xx-22,200,44,41,5,'28202b')
                beam(t,xx-22,203,44,35,'353140')
    if idx in (0,2,14):
        vending(t,32,118,'184eae' if idx==14 else 'b32536')
        if idx==14: vending(t,112,118,'d5e6dc')
    if idx==4: vending(t,912,118,'84261d')
    shop_sign(t,idx)
    for i in [0,1006]:
        beam(t,i,0,18,254,mul(frame,1.4))
        box(t,i+2,24,13,1,mul(frame,2))
        box(t,i+2,201,13,1,mul(frame,.6))
        box(t,i+2,209,13,19,'204278')
        label(t,i+4,212,9,11,str(10+idx),'bac7df','din')
    box(t,0,246,1024,10,'151824')
    box(t,0,246,1024,2,mul(frame,1.61))
    box(t,0,250,1024,1,'313546')
    # Keep the silhouettes of foreground metalwork, letterboxes, pasted flyers,
    # curtains and potted plants fixed while the camera looks through the panes.
    glass=Image.new('L',t.size,255)
    if idx not in (6,10,14):
        box(glass,17,72,990,167,82)
        delta=np.max(np.abs(np.asarray(t,dtype='int16')-np.asarray(uncovered)),axis=2)
        glass.paste(255,(0,0,1024,256),Image.fromarray(np.clip((delta-3)*38,0,255).astype('uint8')))
    t=grain(bloom(t,153,.19 if idx in (0,2,5,9,13,14) else .35),2.1)
    t.putalpha(glass)
    backdrop=bloom(backdrop,157,.22).resize((512,128),Image.Resampling.LANCZOS)
    return t,backdrop

def drinks_machine(i,t):
    hue=['1343aa','bc131e'][i]
    grad(t,0,0,256,256,[mul(hue,.74),hue,mul(hue,.9),mul(hue,.64)],True)
    box(t,3,1,249,2,mix('ffffff',hue))
    rr(t,7,6,242,136,5,'303742','9aa5b4',2)
    grad(t,13,10,230,126,['8da7b7','aac6d2','608699'])
    names=['海風','SODA','水','生茶','冷','KAFE','緑茶','珈琲','ゆず','ゼロ','電']
    drinks=['f5fcf8','1456d0','69ccc5','cda351','99342d','ce220f','e16624','31764a','c9e461','1c4563','efe8d5']
    for row in range(3):
        y=11+row*41
        for k in range(11):
            x=16+20.5*k
            a=(k+3*row+int(5*i))%11
            c=drinks[a]
            ink='fff4d5' if max(rgb(c))<215 else '09234d'
            if k%4==0 or k%4==3:
                rr(t,x+4,y,8,4,2,'2c6da4')
                rr(t,x+3,y+2,11,7,2,mix('d8f2ff',c))
                yy=y+7
            else:
                box(t,x+1,y+3,15,1,'e9f7f9')
                yy=y+4
            rr(t,x,yy,17,y+27-yy,2,'284566')
            grad(t,x+1,yy,15,y+26-yy,[mul(c,.65),mix(c,'ffffff',.45),c,mul(c,.61)],True)
            label(t,x+3,y+10,11,9,names[a],ink,'heavy' if not names[a].isascii() else 'compact',fit=True)
            box(t,x+3,y+21,11,1,ink)
            box(t,x,y+28,16,4,'dfdfd2')
            label(t,x+3,y+28,10,4,str(R.choice([150,130,120,100])),'062f45','din')
            rr(t,x+2,y+34,13,5,2,'092854','69bde6',1)
            box(t,x+5,y+35,7,1,'54e5ff' if row<2 else 'ff3424')
    rr(t,13,147,136,41,2,'d5dee4')
    label(t,21,152,120,17,'UMIKA' if i==0 else 'N A M I',mul(hue,.85),'italic')
    label(t,26,174,108,8,'街角のオアシス',hue,'medium')
    rr(t,162,145,73,63,3,'2c3448','838b90',1)
    rr(t,166,148,42,16,2,'17222d')
    label(t,169,151,29,9,'120','ff562a','type')
    circ(t,219,156,6,'dad8cd')
    box(t,217,153,2,6,'1f2331')
    rr(t,167,168,60,16,3,'63777e')
    box(t,172,173,51,4,'0e2221')
    box(t,176,178,43,1,'20f461')
    rr(t,180,188,46,13,3,'161c26')
    box(t,184,190,37,3,'c4c5b8')
    label(t,183,194,35,5,'おつり','e3e8e7')
    rr(t,10,207,225,35,4,'141723','6a7b89',2)
    grad(t,16,212,214,25,['3d4754','111820','1e2732','0c141d'])
    label(t,65,220,118,8,'お取り忘れにご注意','768482','medium')
    for k in range(9):
        box(t,8+k*26,249,20,2,mul(hue,.36))

def menu_card(i,t):
    red=i==2
    bg='c8ab76' if red else '1c1b28'
    ink='431910' if red else 'fff0b4'
    contrast='a41616' if red else 'f14824'
    box(t,0,0,256,256,bg)
    rr(t,5,4,246,248,3,None,ink,2)
    label(t,31,15,194,34,'今夜の逸品' if red else '本日のお品書き',ink,'mincho' if red else 'medium')
    box(t,17,53,222,2,ink)
    for k in range(3):
        x=22+k*75
        circ(t,x+30,82,33,ink,22)
        circ(t,x+30,81,29,'6a2821',19)
        for n in range(24):
            xx,yy=R.uniform(-21,21),R.uniform(-11,11)
            circ(t,x+30+xx,81+yy,5,R.choice(['ffcd85','7bca68','b04232','cf7b3d','dfb56a']),3)
        vlabel(t,x+14,111,36,93,['焼き鳥','極上丼','天ぷら'][k] if red else ['お刺身','うに丼','上寿司'][k],ink,'heavy')
        label(t,x+4,212,53,21,['¥480','¥990','¥680'][k] if red else ['¥980','¥1500','¥2100'][k],contrast,'din')
    box(t,22,239,211,3,contrast)

def street_decal(i):
    t=Image.new('RGB',(256,256),'#132335')
    if i in (0,1):
        drinks_machine(i,t)
    elif i in (2,3):
        menu_card(i,t)
    elif i==4: # city directory backlit with transit lines
        box(t,0,0,256,256,'153150')
        label(t,10,10,230,25,'市 街 案 内','def2ff','heavy')
        label(t,28,42,200,11,'N E I G H B O R H O O D','57d7ef','din')
        box(t,5,63,246,162,'8bafc1')
        for k in range(7):
            for j in range(6):
                box(t,9+k*35,66+j*26,32,23,R.choice(['60798b','4d6984','758571','4c6883']))
                for d in range(2):
                    box(t,11+k*35,68+j*26+9*d,24,7,'8da5a3')
        ln(t,[8,138,76,138,95,118,204,118,216,130,250,130],'d03051',4)
        ln(t,[42,64,42,116,76,148,76,168,108,199,108,224],'0b3db8',4)
        for x in (68,115,206):
            circ(t,x,119 if x>80 else 138,5,'fff2cc',border='263146')
        label(t,60,231,132,13,'現在地','f6daac','medium')
    elif i==5:
        poster=drink()
        t=poster.resize(t.size,Image.Resampling.LANCZOS)
    elif i==6:
        box(t,0,0,256,256,'093b53')
        box(t,6,6,244,244,'f3c83d')
        label(t,17,13,111,80,'P','132851','bold')
        rr(t,145,12,94,85,8,'0b5944')
        label(t,157,25,68,57,'空','9dffa9')
        box(t,4,103,248,54,'122d48')
        label(t,13,111,227,35,'24 H O U R S','f1deac','din')
        label(t,13,168,227,29,'最大料金','181a21','heavy')
        label(t,42,205,171,34,'¥ 1200','c63722','bold')
    elif i==7:
        box(t,0,0,256,256,'101818')
        rr(t,7,5,242,246,4,None,'bebe98',2)
        label(t,21,11,212,51,'Coffee','e0d0ab','brush')
        arc(t,123,102,55,0,180,'d9c8a7',6,40)
        arc(t,179,116,27,-100,84,'d9c8a7',5,15)
        ln(t,[56,101,181,101],'d9c8a7',6)
        ln(t,[66,149,182,149],'d9c8a7',4)
        for k in (91,118,145):
            ln(t,[k,67,k-6,75,k+4,81,k,93],'c8be9e',4)
        label(t,30,167,195,19,'F R E S H   B R E W','ecaf53','din')
        label(t,13,200,226,30,'¥480','ded8c0','serif')
    elif i in (8,9):
        paper='ee4c19' if i==8 else 'ffd195'
        grad(t,0,0,256,256,[mul(paper,.48),paper,mix(paper,'ffda92',.53),paper,mul(paper,.48)],True)
        for y in range(0,256,6):
            box(t,0,y,256,1,mul(paper,.53))
            box(t,0,y+1,256,1,mul(paper,1.04))
        vlabel(t,60,25,136,206,'酒場' if i==8 else '営業中','2b1012','mincho')
    elif i in (10,11):
        circ(t,128,128,127,'b4bbc5')
        circ(t,128,128,123,'be1021')
        circ(t,128,128,99,'cddae2' if i==10 else '0a3b86')
        if i==10:
            label(t,44,74,168,104,'50','0c2549','din')
        else:
            ln(t,[51,51,205,205],'bd1322',22)
    elif i==12:
        box(t,0,0,256,256,'074484')
        label(t,17,18,222,62,'地下鉄','e6f8fe','heavy')
        label(t,43,88,170,25,'SUBWAY','99e0ff','din')
        box(t,0,122,256,12,'32edb1')
        label(t,49,156,158,75,'M','fffbe5','bold')
    elif i==13:
        box(t,0,0,256,256,'241e30')
        for y in (25,85,145):
            ln(t,[47,y,128,y+46,209,y],'fa4621',22)
        label(t,35,208,186,30,'入 口','fff9fe')
    elif i==14:
        # A blue and white Japanese pedestrian crossing sign.
        rr(t,2,2,252,252,24,'0843a2','c5d9e9',9)
        circ(t,136,50,19,'d7e4e7')
        ln(t,[128,71,111,113,101,150,65,161],'d7e4e7',18)
        ln(t,[106,108,143,136,165,176],'d7e4e7',17)
        ln(t,[78,107,100,75,128,77,142,102,169,115],'d7e4e7',12)
        for k in range(5):
            x=34+k*44
            poly(t,[x+9,184,x+30,184,x+15,224,x-11,224],'d7e4e7')
    elif i==15:
        # Long precast slabs. The UV repeats every 4.8 m, with iron stains
        # and fastener shadows that remain coherent at grazing angles.
        def noise(w,h,sigma):
            source=np.asarray(N.normal(0,sigma,(h,w)),dtype=np.float32)
            return np.asarray(Image.fromarray(source).resize((256,256),Image.Resampling.BICUBIC))
        y,x=np.mgrid[0:256,0:256]
        age=noise(8,5,5)+noise(26,8,6)+noise(54,28,5)+noise(156,110,9)+noise(256,256,12)
        streaks=noise(164,3,9)*np.exp(-y/125)+noise(84,4,5)
        oxide=np.zeros_like(streaks)
        bolts=np.zeros_like(streaks)
        for center in (23,125,232):
            for row in (59,195):
                r=((x-center)*6.2)**2+(y-row)**2
                bolts+=(-57*np.exp(-r/85)+12*np.exp(-(r-160)**2/3500))
                oxide+=np.where(y>row,np.exp(-(x-center)**2/16-(y-row)/53),0)
        shade=92.+age+streaks+bolts-29.*oxide-20.*(y/256)**4
        rough=np.stack([shade+19*oxide,shade+1.,shade+2.-10*oxide],axis=2)
        t=Image.fromarray(np.clip(rough,7,165).astype('uint8'))
    return grain(bloom(t,187,.13),1.7)


def second_fascia(i):
    # Horizontal retail and tenant signs. Recessed lettering, backlit acrylic,
    # cedar louvers, enamel and the continuous three-band convenience fascia.
    t=Image.new('RGB',(768,64),'#121720')
    paint,ink,name,secondary,face=[
        ('036c5b','e8fff3','MORI  express','もりマート','italic'),
        ('302024','f4d793','麺処　暁','自家製中華そば','mincho'),
        ('08255c','51eeff','COSMO    ARCADE','コスモゲーム','italic'),
        ('8d1626','f2dca2','大衆酒場　小春','炭火串焼','medium'),
        ('193d83','f6f8ff','K I T A   V I S I O N','キタ視聴覚館','din'),
        ('384963','d2dfe6','東港倉庫','HIGASHI   LOGISTICS','medium'),
        ('243931','edc991','Café  Moegi','自家焙煎珈琲','serif'),
        ('3b163c','ffb2cb','歌の森','カラオケルーム','black'),
        ('b6c8af','053a5a','新星ドラッグ','くすり・日用品','heavy'),
        ('282429','eed2cc','É  C  L  A  T','エクラ  ・  洋品店','serif'),
        ('1f2942','ede3c9','鮨　潮路','おまかせ','mincho'),
        ('543329','f6d2ad','千鳥堂書店','BOOKS  &  STATIONERY','mincho')
    ][i]
    grad(t,7,3,754,57,[mul(paint,.75),mul(paint,1.25),paint,mul(paint,.69)])
    if i in (1,3,6,10,11):
        for x in range(9,763,8):
            box(t,x,5,1,55,mul(paint,.5))
            box(t,x+1,5,1,55,mul(paint,1.34))
        for x in (22,743):
            for y in (8,53): circ(t,x,y,2,mul(ink,.45))
    if i==0:
        for y,c in ((7,'dba51a'),(17,'dbe9d1'),(31,'45c766'),(44,'00c7c7')):
            box(t,7,y,754,9,c)
        rr(t,231,4,310,56,2,paint)
        label(t,268,14,231,31,name,ink,face)
        label(t,45,19,113,10,secondary,'163848')
        label(t,623,19,78,10,'OPEN  24h','163848','bold')
    elif i in (1,3,10):
        feature={1:'濃厚魚介',3:'地酒・一品',10:'旬の魚介'}[i]
        for x,word in ((49,secondary),(572,feature)):
            label(t,x,20,141,20,word,ink,'mincho')
        for x in (218,536):
            circ(t,x,31,19,None,border=ink,s=1)
            label(t,x-11,18,22,25,{1:'麺',3:'酒',10:'鮨'}[i],ink,'mincho')
        label(t,254,11,247,40,name,ink,face,mul(paint,.5),2)
        if i==10:
            rr(t,482,32,15,16,2,'be3923')
            label(t,484,34,11,12,'潮','f6cfa8','mincho')
    elif i in (2,4,7,8):
        hue={2:'6019c1',4:'dc2d1d',7:'fc3695',8:'19a795'}[i]
        for y in (6,53): box(t,8,y,752,4,hue)
        if i==2:
            for j in range(3):
                arc(t,173,32,14+j*5,-120,174,('fe61b4','74eaff','8150ff')[j],3,8+j*4)
            label(t,199,17,327,29,name,ink,face,'364dd0',2)
        elif i==7:
            for x in (241,517):
                for j in range(-3,4):
                    h=30/(1+abs(j)*.6)
                    box(t,x+6*j,32-h/2,3,h,ink)
            label(t,291,11,182,41,name,ink,face,hue,2)
            label(t,51,25,124,13,'SING  ALL  NIGHT','feeded','din')
        elif i==8:
            for x in (52,153):
                box(t,x,15,8,30,hue)
                box(t,x-11,26,30,8,hue)
            label(t,214,15,293,34,name,ink,face)
        else:
            poly(t,[133,48,146,14,184,14,169,48],hue)
            label(t,144,20,24,23,'K',ink,'italic')
            label(t,211,18,316,29,name,ink,face)
        label(t,569,23,150,18,secondary,ink,'medium')
    else:
        for y in (7,55): box(t,106,y,562,1,mul(ink,.74))
        for x in (166,601):
            if i==6:
                arc(t,x,28,16,0,180,ink,3)
                box(t,x-17,45,35,2,ink)
                for j in (-6,0,6): ln(t,[x+j,17,x+j-1,21,x+j+2,25],ink,1)
            elif i==11:
                ln(t,[x-14,21,x,26,x+14,21,x+14,40,x,45,x-14,40,x-14,21],ink,2)
                ln(t,[x,26,x,45],ink,1)
            else:
                ln(t,[x,13,x+16,31,x,49,x-16,31,x,13],ink,2)
                circ(t,x,31,5,ink)
        label(t,255,11,258,27,name,ink,face)
        label(t,311,43,146,9,secondary,ink,'din' if i in (5,11) else 'medium')
    return grain(bloom(t,159,.22),1.73)

def night_shutter():
    t=Image.new('RGB',(768,256),'#101520')
    # Rolling doors sit behind the glazing and metal skeleton of a shopfront.
    for x,w in ((10,298),(313,142),(460,298)):
        for y in range(1,255,8):
            c=mul('556173',.48+.31*(1-y/256)+R.random()*.08)
            grad(t,x,y,w,8,[mul(c,.39),mul(c,1.16),mul(c,1.06),c,mul(c,.86),mul(c,.46)])
        for j in range(w//7):
            xx=x+R.randint(0,w-1)
            box(t,xx,4,1,R.randint(44,252),R.choice(['303643','2e313f','47526a']))
        for xx in (x,x+w-6): beam(t,xx,1,6,253,'34405a')
        for xx in range(x+7,x+w-8,6):
            rr(t,xx,25,4,5,2,'151824')
            rr(t,xx,33,4,5,2,'151824')
        for xx in (x+26,x+w-47):
            rr(t,xx,211,22,7,2,'222739','6a7182')
        box(t,x,237,w,13,'161e2d')
        box(t,x,240,w,2,'465066')
        glow(t,x+w/2,11,w*.65,133,'2a303f')
    rr(t,405,95,34,51,1,'8e928a','273850')
    label(t,408,100,27,8,'営業時間','732731','medium')
    for j in range(4): box(t,410,114+j*6,24-j*3,2,'474652')
    rr(t,543,171,72,28,1,'adada0','252638')
    label(t,547,175,64,11,'駐輪禁止','831e2a','heavy')
    box(t,553,191,51,2,'651d24')
    for x in (108,537,669):
        glow(t,x,4,89,44,'2f2418')
    return grain(t,3.8)

def parking_ramp():
    # The garage, warehouse and station are opaque, so their otherwise hidden
    # recessed shop windows are available for this portal and the pier signs.
    t=Image.new('RGB',(1024,256),'#151d2e')
    grad(t,4,61,1016,195,['191f30','0b1020','23354d','121829'])
    # Two sunken ramps, ticket barriers and an illuminated headroom strip.
    for j,x in enumerate((40,534)):
        grad(t,x,72,446,175,['172438','091122','0a1020','32405a'])
        flip=-1 if j else 1
        poly(t,[x,69,x+446,69,x+355,129,x+91,129],'243142')
        for i in range(6):
            y=72+round(56*(1-.645**i))
            w=round(69*.69**i)
            for side in (-1,1):
                xx=x+223+side*(90-7*i)
                box(t,xx-w/2,y,w,max(2,5-i),'9cd6f1')
                glow(t,xx,y,w,18,'375693')
        poly(t,[x,69,x+91,129,x+91,178,x,247],'283446')
        poly(t,[x+446,69,x+355,129,x+355,178,x+446,247],'344358')
        poly(t,[x,247,x+91,178,x+355,178,x+446,247],'222d41')
        for i in range(4):
            y=194+i*14
            box(t,x+112+i*31,y,19,3,'bfc5c0')
        for side in (-1,1):
            xx=x+(446 if side==1 else 0)
            ln(t,[xx,156,xx-side*88,152],'e08d36',5)
            ln(t,[xx,191,xx-side*88,163],'071124',4)
            for k in range(4):
                u=xx-side*(6+21*k)
                box(t,u,92+9*k,5,139-k*24,'0e1528')
                box(t,u,113+7*k,3,15,'9de5ff')
        # A green arrow announces open entry, a red disc marks the exit.
        box(t,x+147,77,152,25,'060e16')
        label(t,x+176,81,76,16,'入  口' if j==0 else '出  口','faffde','medium')
        if j==0:
            ln(t,[x+161,80,x+161,96],'5affb2',4)
            ln(t,[x+154,88,x+161,96,x+168,88],'5affb2',4)
        else:
            circ(t,x+161,89,9,'ff322f')
            box(t,x+155,87,12,3,'ffd9a9')
        glow(t,x+161,89,27,29,'0a743c' if j==0 else '7e1311')
        xx=x+79 if j==0 else x+322
        rr(t,xx,149,42,83,3,'d19328','332429',2)
        box(t,xx+3,154,36,26,'142136')
        box(t,xx+8,160,26,10,'87e3e7')
        box(t,xx+12,191,18,4,'2c2832')
        box(t,xx,217,42,9,'2c2832')
        for i in range(14):
            box(t,xx+20+i*16*flip,180,16,5,'df3927' if i%2 else 'ecdfc2')
        for i in range(6):
            box(t,x+7+i*77,66,59,2,'8ec8e5')
    for x in (11,490,982):
        beam(t,x,61,31,188,'535e73')
        for y in range(165,237,18):
            poly(t,[x,y,x+30,y-9,x+30,y,x,y+9],'ecad34')
    box(t,8,4,1008,55,'101c2c')
    box(t,8,53,1008,5,'00848e')
    for x in (25,972):
        rr(t,x,8,32,39,2,'115eb6','faf4df')
        label(t,x+6,13,20,29,'P','faf9e1','bold')
    label(t,79,17,150,22,'24H   OPEN','77f3e6','din')
    label(t,279,11,318,33,'湾岸パーキング','ecfaff','heavy')
    rr(t,629,11,65,34,2,'035540','47e9a2')
    label(t,646,16,31,23,'空','6ffbb9')
    label(t,768,15,175,25,'高さ制限   2.1m','fadc83','medium')
    return grain(bloom(t,137,.36),1.5).resize((512,128),Image.Resampling.LANCZOS)

def harbor_boards(terminal):
    t=Image.new('RGB',(512,128),'#101624')
    labels=[('H O T E L    S H I O N','汐音ベイ','183439','d9ecdb','65f0ea'),
            ('K A I H I N    P I E R','海浜桟橋','102f52','cceafa','7ddfee'),
            ('東 港 物 流','HIGASHI  LOGISTICS','193353','e2e8ea','41aedb'),
            ('湾 岸 貨 物','BAYSIDE  CARGO','361d24','f8ecd4','f39147')]
    for i in range(2):
        y=i*64
        name,jp,bg,ink,hue=labels[i+(2 if terminal else 0)]
        grad(t,3,y+3,506,58,[mul(bg,.65),mul(bg,1.12),bg,mul(bg,.63)])
        for dy in (5,57): box(t,9,y+dy,494,2,hue)
        if terminal:
            for j in range(3):
                x=21+12*j
                poly(t,[x,y+46,x+13,y+17,x+23,y+17,x+10,y+46],hue)
            label(t,94,y+16,183,29,name,ink,'heavy')
            label(t,299,y+22,184,18,jp,hue,'din')
        else:
            for j in range(3):
                pts=[]
                for x in range(23,83): pts.extend([x,y+25+j*7+sin(.145*x)*3])
                ln(t,pts,hue,2)
            label(t,112,y+18,258,24,name,ink,'serif' if i==0 else 'din')
            label(t,399,y+23,91,16,jp,hue,'medium')
    return grain(bloom(t,165,.17),1.37)

def shops():
    atlas=Image.new('RGBA',(3072,2304))
    for i in range(16):
        front,back=streetshop(i)
        atlas.paste(front,((i%2)*1024,256+(i//2)*256))
        atlas.paste(back,(2048+(i%2)*512,256+(i//2)*128))
    for i in range(16):
        atlas.paste(street_decal(i),(2048+(i%4)*256,1280+(i//4)*256))
    for i in range(12):
        atlas.paste(second_fascia(i),((i%3)*768,(i//3)*64))
    atlas.paste(night_shutter(),(2304,0))
    for i,art in ((6,parking_ramp()),(10,harbor_boards(False)),(14,harbor_boards(True))):
        atlas.paste(art,(2048+(i%2)*512,256+(i//2)*128))
    save(atlas,'shops')

if __name__=='__main__':
    for name,paint in (('facades',facades),('signs',signs),('shops',shops)):
        if len(sys.argv)==1 or name in sys.argv[1:]:
            R.seed(58146)
            N=np.random.default_rng(28113)
            paint()
