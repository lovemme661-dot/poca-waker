import sys, os, time, math, json
sys.path.insert(0,__import__('os').path.dirname(__import__('os').path.abspath(__file__)))
import bpy, numpy as np
import scene as S, layout as L, parts as P
os.environ['OPENCV_IO_ENABLE_OPENEXR']='1'
from scipy import ndimage
from PIL import Image
from comp import l2s
OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','bake')

def load(p,ch=3):
    im=bpy.data.images.load(p,check_existing=False); w,h=im.size
    a=np.empty(w*h*4,np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im)
    return a.reshape(h,w,4)[::-1,:,:ch].copy()

def build():
    S.reset()
    L.build()
    table=S.plane(-1.5,600,600,(0.8,0.8,0.8),'table')
    photo=S.plane(0.2,55,85,(0.8,0.8,0.8),'photo')
    return table,photo

def set_bg(objs,v):
    for o in objs:
        o.data.materials[0].node_tree.nodes['Diffuse BSDF'].inputs['Color'].default_value=(v,v,v,1)

def lin_load(p): return load(p)

def softclip(x,k=0.86):
    return np.where(x<k,x,k+(1-k)*np.tanh((x-k)/(1-k)))

def s2l_(s): return np.where(s<=0.04045,s/12.92,((s+0.055)/1.055)**2.4)
AO=[None]
DM=[None]
def grade(x):
    """deco grade: crevice occlusion (saturated deep aqua/olive), contrast, crisp whites. black stays black"""
    x0=x=np.clip(x,0,None)
    l=(x*np.array((0.2126,0.7152,0.0722),np.float32)).sum(-1,keepdims=True)
    x=np.clip(l+(x-l)*1.34,0,None)*np.array((1.004,0.99,1.026),np.float32)
    if AO[0] is not None:
        ao=resize(AO[0],x.shape[1],x.shape[0]).clip(0,1)[...,None]
        x=x*np.power(ao+1e-4,np.array((0.48,0.39,0.23),np.float32))
    s=l2s(x)
    s=np.clip(s,0,1)**0.76
    y=0.76+(s-0.76)*1.22                          # high key: lift, then contrast around a light tone
    y=np.where(y<0.14,0.14*np.exp((y-0.14)/0.14),y)*np.clip(s/0.08,0,1)   # soft toe
    y=np.where(y>0.9,0.9+0.1*np.tanh((y-0.9)/0.07),y)       # filmic shoulder only on top
    y=y+0.5*np.clip(s-0.9,0,None)                             # speculars clip to white
    lum=y.mean(-1); sm=ndimage.gaussian_filter(lum,x.shape[1]/420)
    gl=np.clip((lum-sm)*5.0,0,1)*np.clip((lum-0.68)/0.2,0,1)   # push small speculars to pure white
    y=y+(1-np.clip(y,0,1))*gl[...,None]
    out=s2l_(np.clip(y,0,1))
    if DM[0] is not None:                        # only the pieces are graded; the window keeps a faint sheen
        m=resize(DM[0],out.shape[1],out.shape[0]).clip(0,1)[...,None]
        out=out*m+x0*0.4*(1-m)
    return out.astype(np.float32)

REF_P=(1,5,25,50,75,95,99); REF_V=np.array((104,138,169,193,218,246,255))/255
def ring_mask(h,w):
    X=(np.arange(w)+0.5)*96/w-48; Y=60-(np.arange(h)+0.5)*120/h
    X,Y=np.meshgrid(X,Y)
    return (L.rr_sdf(X,Y,37,49,3)<0)&(L.rr_sdf(X,Y,24,34,14)>0)

CURVE=[None]
def tone(x):
    """lift the ring to the reference's luminance distribution (hue kept, saturation softened)"""
    s=l2s(x); lum=(s*np.array((0.2126,0.7152,0.0722),np.float32)).sum(-1)
    m=ring_mask(*lum.shape)&(DMr(lum.shape)>0.5)
    if CURVE[0] is None:
        src=np.percentile(lum[m],REF_P)
        xs=np.concatenate(([0,0.04],np.maximum.accumulate(src)+np.arange(len(src))*1e-4,[1.02]))
        ys=np.concatenate(([0,0.05],REF_V,[1.0]))
        CURVE[0]=(xs,ys); print('curve',np.round(src*255),flush=True)
    new=np.interp(lum,*CURVE[0])
    chroma=s-lum[...,None]
    sat=(s.max(-1)-s.min(-1))
    k=np.where(sat>0.35,1.15,0.84)[...,None]          # calm the body, keep strong accents
    out=np.clip(new[...,None]+chroma*k,0,1)
    h,w=lum.shape
    X,Y=np.meshgrid((np.arange(w)+0.5)*96/w-48, 60-(np.arange(h)+0.5)*120/h)
    lem=np.zeros_like(lum)                          # pale lemon patches: right side and bottom
    for cx,cy,rx,ry in ((31,18,11,15),(33,-27,9,12),(-6,-45,13,8),(-31,-33,9,9),(18,45,8,6)):
        lem=np.maximum(lem,np.exp(-(((X-cx)/rx)**2+((Y-cy)/ry)**2)**1.5))
    lem=lem*np.clip(1-sat*2.5,0,1)
    out=out*(1-lem[...,None]*np.array((-0.01,0.004,0.09),np.float32))
    for cx,cy,rad in ((29.5,-11,6.6),(31,-22,4.0),(-30,27,3.2)):          # porcelain stays warm white, not green-grey
        w_=np.clip((rad-np.hypot(X-cx,Y-cy))/1.0,0,1)[...,None]
        l_=(out*np.array((0.2126,0.7152,0.0722),np.float32)).sum(-1,keepdims=True)
        out=out*(1-w_)+np.clip(l_*np.array((1.022,0.996,0.962),np.float32),0,1)*w_
    mm=DMr(lum.shape)[...,None]
    s=s*(1-mm)+out*mm
    return s2l_(s).astype(np.float32)

def DMr(shape): return resize(DM[0],shape[1],shape[0]).clip(0,1)

ZONE_V={'top':(136,180,202,222,245),'left':(146,177,194,215,240),'bottom':(111,159,184,206,234),'right':(136,178,200,220,244)}
LUMW=np.array((0.2126,0.7152,0.0722),np.float32)
def hexv(h): return np.array([int(h[i:i+2],16)/255 for i in (0,2,4)],np.float32)

def fresh(x):
    """final colour pass (deco only): per-side luminance targets, clean aqua / lemon shadows, no grey, warm porcelain"""
    s=l2s(x); h,w=s.shape[:2]
    X,Y=np.meshgrid((np.arange(w)+0.5)*96/w-48, 60-(np.arange(h)+0.5)*120/h)
    dm=DMr((h,w)); ring=ring_mask(h,w)&(dm>0.5)
    nx,ny=X/38.5,Y/50.5
    zw={'top':np.clip((ny-0.45)/0.3,0,1),'bottom':np.clip((-ny-0.45)/0.3,0,1),
        'left':np.clip((-nx-0.35)/0.35,0,1),'right':np.clip((nx-0.35)/0.35,0,1)}
    tot=sum(zw.values())+1e-3
    lum=(s*LUMW).sum(-1)
    new=np.zeros_like(lum)
    for k,v in ZONE_V.items():
        if k not in ZSRC: ZSRC[k]=np.percentile(lum[ring&(zw[k]>0.7)],(5,25,50,75,95))
        src=ZSRC[k]
        xs=np.concatenate(([0,0.05],np.maximum.accumulate(src)+np.arange(5)*1e-4,[1.02]))
        ys=np.concatenate(([0,0.08],np.array(v)/255,[1.0]))
        new+=np.interp(lum,xs,ys).astype(np.float32)*(zw[k]/tot)
    rest=np.clip(1-sum(zw.values()),0,1); new=new*(1-rest)+lum*rest
    chroma=(s-lum[...,None])
    sat=s.max(-1)-s.min(-1)
    pv=(chroma[...,0]>0.012)&(chroma[...,2]>0.0)                  # thin-film pink / violet: let it sing
    chroma=chroma*np.where(pv,1.5,1.0)[...,None]
    # zone colours: aqua at top/left, lemon at right/bottom
    lem=np.zeros_like(lum)
    for cx,cy,rx,ry in ((32,14,11,22),(33,-22,10,18),(-4,-46,19,9),(-30,-42,11,9),(30,-47,10,8)):
        lem=np.maximum(lem,np.exp(-(((X-cx)/rx)**2+((Y-cy)/ry)**2)**1.5))
    lem=lem*(1-0.85*np.clip((21-np.hypot(X-19.5,(Y+39)*1.1))/4,0,1))     # not on the aqua butterfly
    lem=lem[...,None].astype(np.float32)
    aqw=np.clip(0.75+0.45*ny-0.55*nx,0.35,1)[...,None].astype(np.float32)
    dark=np.clip((0.86-new)/0.24,0,1)[...,None]                  # 1 in the gaps between parts
    mid=np.clip((0.945-new)/0.2,0,1)[...,None]            # speculars and clear cores stay white
    def ch(hx): c=hexv(hx); return c-(c*LUMW).sum()
    aq=(ch('5fa9c4')*dark+ch('9fd3e6')*(1-dark))*aqw
    le=ch('e8dea2')*dark+ch('f3eab2')*(1-dark)
    rs=np.random.RandomState(9)
    def field(sig):
        n=ndimage.gaussian_filter(rs.rand(480,384).astype(np.float32),sig); n=(n-n.mean())/n.std()
        return resize(n+10,w,h)-10
    aq=aq*np.clip(1.0+0.35*field(4.0),0.45,1.35)[...,None]       # aqua side: patchy, not a flat overlay
    tint=(aq*(1-lem)+le*lem)*mid
    free=np.clip(1-sat*3.2,0,1)[...,None]                        # only where the pixel is greyish
    free*=np.where(pv,0.25,1.0)[...,None]
    chroma=chroma*(1-0.45*free*mid)+tint*free*(0.45+0.25*dark)
    # lemon zones: lift shadows and mids ~22 L and turn olive into pale lemon
    lw_=(lem[...,0]*np.clip((0.96-new)/0.2,0,1)*free[...,0]).astype(np.float32)
    olive=np.clip(lem*1.25,0,1)*np.clip(free+0.3,0,1)*mid*np.clip(1-(sat[...,None]-0.3)*4,0,1)
    chroma=chroma*(1-0.6*olive)+le*0.6*olive
    new=(new+0.088*lw_).astype(np.float32)
    wt=np.clip((9.2-np.hypot(X+30.5,Y+19))/1.2,0,1)[...,None].astype(np.float32)    # lilac flower
    petal=np.clip((chroma[...,2]-chroma[...,0]+0.05)*12,0,1)[...,None]*wt
    orig=(s-lum[...,None])
    petal=np.clip((orig[...,2]-orig[...,0])*14,0,1)[...,None]*wt
    chroma=chroma*(1-wt)+orig*wt
    chroma=chroma*(1-0.7*petal)+ch('c3c0e2')*0.95*petal
    out=np.clip(new[...,None]+chroma,0,1)
    # pink / violet / mint AB sheen on the ridges of bow, butterfly, left and top pieces
    px=w/96; hp=lum-ndimage.gaussian_filter(lum,0.6*px)
    where=field(5.0); hue=field(6.0)
    reg=np.zeros_like(lum)
    for cx,cy,r_,v in ((-22.5,40,17,1.0),(19.5,-39,19,1.0),(-31,12,17,1.3),(-31,-3,13,1.3),(-30,-32,10,0.9),(8,44,12,0.8),(31,30,12,0.7),(0,-44,10,0.6),(33,-24,8,0.6)):
        reg=np.maximum(reg,v*np.clip((r_-np.hypot(X-cx,Y-cy))/4,0,1))
    am=np.clip((where-0.15)*1.3,0,1)*reg*np.clip(hp*10+0.45,0,1)*np.clip((new-0.55)/0.2,0,1)*np.clip((0.95-new)/0.06,0,1)*dm*np.clip(1-sat*2.2,0,1)
    cols=np.where((hue>0.45)[...,None],ch('b4f0d8'),np.where((hue>-0.35)[...,None],ch('f4bfe4'),ch('cdbcfa')))
    out=np.clip(out+cols*(am*0.7)[...,None],0,1).astype(np.float32)
    # butterfly wing tips a touch more aqua
    rr=np.hypot(X-19.5,(Y+39)*1.15)
    bt=(np.clip((rr-8)/7,0,1)*np.clip((19-rr)/3,0,1))[...,None].astype(np.float32)
    out=np.clip(out+bt*ch('8fd4ee')*0.3*mid,0,1)
    # porcelain: warm white, lit areas around L 235
    for cx,cy,rad in ((29.5,-11,6.9),(31,-22,4.1),(-30,27,3.3)):
        wt=np.clip((rad-np.hypot(X-cx,Y-cy))/0.8,0,1).astype(np.float32)
        m=(wt>0.9)&(dm>0.5)
        if m.sum()<20: continue
        l=(out*LUMW).sum(-1)
        if (cx,cy) not in ZSRC: ZSRC[(cx,cy)]=np.percentile(l[m],(5,50,95))
        a,bb,c=ZSRC[(cx,cy)]
        nl=np.interp(l,[0,a,bb,c,1.01],[0,0.76,0.915,0.975,1.0]).astype(np.float32)
        warm=np.clip(nl[...,None]*np.array((1.018,0.997,0.966),np.float32),0,1)
        out=out*(1-wt[...,None])+warm*wt[...,None]
    mm=dm[...,None]
    return s2l_(np.clip(s*(1-mm)+out*mm,0,1)).astype(np.float32)
ZSRC={}

def aurora(x):
    """pink / violet / gold / mint streaks riding the glossy ridges and highlights of the pieces"""
    s=l2s(x); h,w=s.shape[:2]; px=w/96
    lum=s.mean(-1)
    hp=lum-ndimage.gaussian_filter(lum,0.45*px)
    wt=np.clip(hp*9,0,1)*np.clip((lum-0.55)/0.2,0,1)
    rs=np.random.RandomState(5)
    def field(scale,sig):
        n=ndimage.gaussian_filter(rs.rand(int(120*scale),int(96*scale)).astype(np.float32),sig)
        n=(n-n.mean())/n.std()
        return resize(n+10,w,h)-10
    hue=field(4,4.5); where=field(4,6.0)
    cols=np.array([(1.0,0.70,0.86),(0.80,0.72,1.0),(1.0,0.88,0.58),(0.66,1.0,0.86),(0.62,0.90,1.0)],np.float32)
    idx=np.clip(((hue+1.6)/3.2*5).astype(int),0,4)
    tint=ndimage.gaussian_filter(cols[idx],(0.25*px,0.25*px,0))
    patch=np.clip((where-0.1)*1.4,0,1)
    a=(np.clip(wt*1.4+0.28*np.clip((lum-0.62)/0.25,0,1),0,1)*patch*DMr(lum.shape))
    X,Y=np.meshgrid((np.arange(w)+0.5)*96/w-48, 60-(np.arange(h)+0.5)*120/h)
    for cx,cy,rad in ((-30.5,-19,9.0),(29.5,-11,7.0),(31,-22,4.5)):     # solid resin flower / porcelain stay their own colour
        a=a*(0.15+0.85*np.clip((np.hypot(X-cx,Y-cy)-rad)/2,0,1))
    a=(a*0.45)[...,None].astype(np.float32)          # geometry (thin film, foil) carries the AB now
    s=s*(1-a)+np.clip(s*tint*1.07+0.02,0,1)*a
    return s2l_(np.clip(s,0,1)).astype(np.float32)

def edges(env,T,a,dm):
    """toploader edge: thin darker rim + bright inner line, and a soft neutral drop shadow on the table"""
    h,w=T.shape[:2]; mm=w/96
    X=(np.arange(w)+0.5)/mm-48; Y=60-(np.arange(h)+0.5)/mm
    X,Y=np.meshgrid(X,Y)
    d=L.rr_sdf(X,Y,38.5,50.5,3.2)
    al=resize(a,w,h).clip(0,1)
    keep=np.clip((al-0.15)/0.7,0,1)[...,None]
    env=env*keep; T=T*keep+(1-keep)               # table is clean: no halos, ghosts or stray specks
    pvc=(1-resize(dm,w,h).clip(0,1))[...,None]*keep          # bare PVC: all but invisible
    env=env*(1-0.8*pvc); T=T+(np.maximum(T,0.975)-T)*0.75*pvc
    line=np.exp(-((d+0.12)/0.13)**2); inner=np.exp(-((d+1.25)/0.11)**2)
    T=T*(1-0.30*line-0.13*inner)[...,None]
    hl=np.exp(-((d+0.45)/0.11)**2)*(0.30+0.45*np.clip((Y-X)/90+0.3,0,1))+0.22*np.exp(-((d+1.5)/0.1)**2)*np.clip((X-Y)/70,0,1)
    for gx_,gy_,gr,gv in ((-37.2,48.6,0.55,1.0),(-36.2,49.9,0.3,0.9),(37.4,48.2,0.35,0.8),(37.3,-48.9,0.5,0.95),(36.2,-49.9,0.28,0.8),(-37.5,-48.0,0.32,0.7),(38.0,8.0,0.22,0.8),(-38.0,-14.0,0.2,0.7)):
        hl=hl+gv*np.exp(-(((X-gx_)/gr)**2+((Y-gy_)/(gr*1.8))**2))
    env=env+hl[...,None]*np.array((0.97,0.99,1.0))*keep
    sh=ndimage.gaussian_filter(ndimage.shift(al,(2.6*mm,-2.4*mm),order=1),1.6*mm)
    sh2=ndimage.gaussian_filter(ndimage.shift(al,(0.6*mm,-0.55*mm),order=1),0.45*mm)
    s=(0.23*sh+0.17*sh2)*(1-al)
    T=T*(1-s[...,None]*np.array((1.02,1.0,0.95)))
    return env.astype(np.float32),T.astype(np.float32)

def resize(a,w,h):
    if a.ndim==2: return np.asarray(Image.fromarray(a.astype(np.float32),'F').resize((w,h),Image.LANCZOS)).clip(0,None)
    return np.stack([resize(a[...,i],w,h) for i in range(a.shape[2])],-1)

def crisp(a,amt,sig=1.3):
    """unsharp mask on the sRGB encoded image"""
    return np.clip(a+amt*(a-ndimage.gaussian_filter(a,(sig,sig,0))),0,1)

def save(a_lin,name,w,h,q,amt):
    e=l2s(resize(a_lin,w,h)); e=crisp(e,amt,1.1*w/1536)
    Image.fromarray((e*255+.5).astype(np.uint8)).save(os.path.join(OUT,name),quality=q,method=6)

SZ=(1536,1920); HI=(2400,3000)

def encode(tmp,wref):
    K=load(f'{tmp}/K.exr'); W=load(f'{tmp}/W.exr')
    ao=load(f'{tmp}/ao.exr',4); AO[0]=ndimage.gaussian_filter((ao[...,0]*ao[...,3]+(1-ao[...,3])).astype(np.float32),0.6)
    dp=load(f'{tmp}/depth.exr',4)
    DM[0]=ndimage.gaussian_filter(np.clip((dp[...,0]*12-1.36)/0.2,0,1).astype(np.float32),0.7)
    CURVE[0]=None
    ZSRC.clear()
    g_full=grade(K/wref)
    import natural as NT
    tn=tone(g_full); fr=fresh(aurora(tn)); m_=resize(DM[0],fr.shape[1],fr.shape[0]).clip(0,1)[...,None]
    Kn=(s2l_(NT.natural(tn,fr))*m_+fr*(1-m_)).astype(np.float32)   # 칠한 색은 줄이고 파츠 고유의 색 결을 살린다
    Kw=K if W.shape==K.shape else resize(K,W.shape[1],W.shape[0])
    T=np.clip((W-Kw)/wref,0,1.0); T=T**0.9
    if T.shape!=K.shape: T=resize(T,K.shape[1],K.shape[0]).clip(0,1)
    g1=grade(load(f'{tmp}/k1.exr')/wref)
    k1=np.minimum(g1,resize(Kn,*wh(f'{tmp}/k1.exr')))
    k1up=resize(k1,K.shape[1],K.shape[0])
    env=np.clip(Kn-k1up,0,None)
    a=np.clip(load(f'{tmp}/alpha.exr',4)[...,3],0,1)
    env,T=edges(env,T,a,DM[0])
    save(env,'k_env.webp',*SZ,92,0.45)
    save(k1,'k1.webp',*SZ,90,0.35)
    for i in range(2,6): save(np.clip(np.maximum(k1+grade(load(f'{tmp}/k{i}.exr')/wref)-g1,k1*0.65),0,1),f'k{i}.webp',*SZ,90,0.35)
    save(T,'t.webp',*SZ,92,0.45)
    Kn=np.clip(env+resize(k1,T.shape[1],T.shape[0]),0,1)
    save(Kn,'hi_k.webp',*HI,92,0.6)
    save(T,'hi_t.webp',*HI,92,0.6)
    Image.fromarray((resize(np.clip(a,0,1),*SZ).clip(0,1)*255+.5).astype(np.uint8),'L').save(f'{OUT}/a.webp',quality=92,method=6)
    d=load(f'{tmp}/depth.exr',4)
    z=np.clip(d[...,0],0,1)*d[...,3]     # premultiplied height/12mm
    z=ndimage.gaussian_filter(z,2.5)
    Image.fromarray((resize(z,*SZ).clip(0,1)*255+.5).astype(np.uint8),'L').save(f'{OUT}/d.webp',quality=90,method=6)
    meta={"frame_mm":[96,120],"screen_px":list(SZ),"hi_px":list(HI),
      "decode":"linear = srgb_to_linear(pixel/255) * scale",
      "scale":{"k_env":1.0,"k":1.0,"t":1.0},
      "composite":"out_linear = k_env + sum_i(w_i*k_i) + t*P_linear ; then linear_to_srgb, clip. P = photo inside 55x85mm centred, table colour elsewhere. sum w_i = 1",
      "keys":{"k1":"rest","k2":"left","k3":"right","k4":"up","k5":"down"},
      "key_dirs_to_light_xyz":{f"k{i+1}":list(S.KEYS[n]) for i,n in enumerate(['rest','l','r','u','d'])},
      "hi":"hi_k = k_env+k1 (complete rest lighting), hi_t = t",
      "Wref_scene_linear":[float(v) for v in wref],"a":"grey: card (loader+deco) coverage","d":"grey: height above card centre, 0..255 = 0..12mm"}
    json.dump(meta,open(f'{OUT}/meta.json','w'),indent=1)
    print('encoded; total bytes',sum(os.path.getsize(os.path.join(OUT,f)) for f in os.listdir(OUT)))

def wh(p):
    im=bpy.data.images.load(p,check_existing=False); s=tuple(im.size); bpy.data.images.remove(im); return s

def renders(tmp,bg,main_px,main_spp,key_px,key_spp,aux_px,t0,skip_main=False,w_px=None,w_spp=None):
    sc=bpy.context.scene
    cam=S.camera(0,0,96,120,main_px); sc.cycles.adaptive_min_samples=8
    def res(px): sc.render.resolution_x=px; sc.render.resolution_y=px*5//4
    if not skip_main:
        for v,n,px,spp in ((0.0,'K',main_px,main_spp),(1.0,'W',w_px or main_px,w_spp or main_spp)):
            set_bg(bg,v); res(px); S.render(f'{tmp}/{n}.exr',spp); print(n,px,spp,time.time()-t0,flush=True)
    # key only
    set_bg(bg,0.0); res(key_px); S.world(0.0)
    for i,n in enumerate(['rest','l','r','u','d']):
        S.sun(n); S.render(f'{tmp}/k{i+1}.exr',key_spp); print('k',i+1,time.time()-t0,flush=True)
    # coverage and height
    S.world(); S.sun('rest')
    for o in bg: o.hide_render=True
    sc.render.film_transparent=True; res(aux_px[0]); sc.cycles.use_denoising=False
    S.render(f'{tmp}/alpha.exr',4)
    m=bpy.data.materials.new('h'); m.use_nodes=True; nt=m.node_tree; nt.nodes.clear()
    out=nt.nodes.new('ShaderNodeOutputMaterial'); em=nt.nodes.new('ShaderNodeEmission'); geo=nt.nodes.new('ShaderNodeNewGeometry')
    sep=nt.nodes.new('ShaderNodeSeparateXYZ'); div=nt.nodes.new('ShaderNodeMath'); div.operation='DIVIDE'; div.inputs[1].default_value=12.0
    nt.links.new(geo.outputs['Position'],sep.inputs[0]); nt.links.new(sep.outputs['Z'],div.inputs[0])
    nt.links.new(div.outputs[0],em.inputs['Color']); nt.links.new(em.outputs[0],out.inputs['Surface'])
    bpy.context.view_layer.material_override=m; res(aux_px[1])
    S.render(f'{tmp}/depth.exr',4)
    nt.nodes.clear(); out=nt.nodes.new('ShaderNodeOutputMaterial'); em=nt.nodes.new('ShaderNodeEmission')
    an=nt.nodes.new('ShaderNodeAmbientOcclusion'); an.inputs['Distance'].default_value=3.2; an.samples=8
    nt.links.new(an.outputs['AO'],em.inputs['Color']); nt.links.new(em.outputs[0],out.inputs['Surface'])
    res(1000); S.render(f'{tmp}/ao.exr',8); print('aux',time.time()-t0,flush=True)

def wref_of(tmp):
    W=load(f'{tmp}/W.exr'); n=W.shape[1]//100
    return W[n:8*n,n:8*n].reshape(-1,3).mean(0)

if __name__=='__main__':
    mode=sys.argv[1]
    t0=time.time()
    if mode=='encode': encode(sys.argv[2],wref_of(sys.argv[2])); sys.exit()
    bg=build(); print('built',time.time()-t0,flush=True)
    if mode=='preview':
        px=int(sys.argv[2]); spp=int(sys.argv[3])
        S.camera(0,0,96,120,px)
        for v,n in ((0.0,'K'),(1.0,'W')):
            set_bg(bg,v); S.render(f'/tmp/pv_{n}.exr',spp); print(n,time.time()-t0,flush=True)
    elif mode=='draft':
        tmp='/tmp/draft'; os.makedirs(tmp,exist_ok=True)
        import shutil
        for n in 'KW': shutil.copy(f'/tmp/pv_{n}.exr',f'{tmp}/{n}.exr')
        renders(tmp,bg,640,8,320,8,(640,384),t0,skip_main=True)
        encode(tmp,wref_of(tmp))
    elif mode=='final':
        tmp='/tmp/final'; os.makedirs(tmp,exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath='/tmp/scene.blend',compress=True)
        renders(tmp,bg,int(sys.argv[2]),int(sys.argv[3]),int(sys.argv[4]),int(sys.argv[5]),(1536,768),t0,w_px=int(sys.argv[6]),w_spp=int(sys.argv[7]))
        encode(tmp,wref_of(tmp))
