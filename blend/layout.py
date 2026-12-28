import bpy, math, random, sys
import numpy as np
from scipy import ndimage
from mathutils import noise, Vector
sys.path.insert(0,__import__('os').path.dirname(__import__('os').path.abspath(__file__)))
import parts as P

rng=random.Random(11)

# ------------------------------------------------------------ materials palette
def G(t,**k): return P.glass(t,**k)
def mats():
    M={}
    M['clear']=[G((0.955,0.983,0.997),seed=10,ab=0.07),G((0.98,0.992,0.997),seed=11,ab=0.04),G((0.95,0.985,0.975),seed=12,ab=0.09)]
    M['ab']=[G((0.97,0.985,0.995),ab=a,seed=s) for a,s in ((0.34,13),(0.27,14),(0.42,15),(0.3,16))]
    M['aqua']=[G((0.80,0.935,0.975),seed=20,ab=0.08),G((0.87,0.955,0.985),seed=21,ab=0.18),G((0.68,0.87,0.945),seed=22,ab=0.06)]
    M['sky']=[G((0.48,0.81,0.93),seed=30,ab=0.03),G((0.60,0.87,0.96),seed=31,ab=0.1)]
    M['lemon']=[G((0.98,0.985,0.80),seed=40,ab=0.1),G((0.99,0.985,0.87),seed=41,ab=0.18),G((0.96,0.985,0.83),seed=42,ab=0.06)]
    M['pearlw']=[P.solid((0.86,0.88,0.90),rough=0.12,film=420,metal=0.15),P.solid((0.9,0.9,0.88),rough=0.2,film=330,trans=0.15)]
    M['pearlb']=[P.solid((0.36,0.62,0.86),rough=0.1,film=380,metal=0.22),P.solid((0.55,0.75,0.9),rough=0.15,film=450,metal=0.2)]
    M['teal']=[G((0.10,0.56,0.80),seed=50,ab=0.03),G((0.18,0.66,0.90),seed=51,ab=0.06)]
    M['rimpearl']=P.solid((0.82,0.91,0.95),rough=0.1,trans=0.45,film=420,sh=(.8,.82,.84))
    M['porc']=P.solid(P.hx('#f6f2ee'),rough=0.24,coat=0.55)
    M['r_clear']=P.cast((0.975,0.99,0.998),seed=60,ab=0.05); M['r_aqua']=P.cast((0.74,0.915,0.99),seed=61,ab=0.04)
    M['r_white']=P.cast((0.965,0.975,0.98),milk=0.35,seed=62,ab=0.07,glow=0.1); M['r_ab']=P.cast((0.97,0.985,0.997),seed=63,ab=0.22)
    M['r_sky']=P.cast((0.45,0.80,0.95),seed=64,glow=0.05)
    M['r_rim']=P.cast((0.99,0.995,1.0),seed=65,glow=0.22,rough=0.02)
    M['peri']=P.solid((0.47,0.50,0.82),rough=0.07,trans=0.6,coat=0.6,sh=(.62,.64,.86))
    M['yellow']=P.solid(P.hx('#eeaf20'),rough=0.25)
    return M

# ------------------------------------------------------------ card geometry
def rr_sdf(x,y,hw,hh,r):
    qx=np.abs(x)-hw+r; qy=np.abs(y)-hh+r
    return np.hypot(np.maximum(qx,0),np.maximum(qy,0))+np.minimum(np.maximum(qx,qy),0)-r

def rr_outline(hw,hh,r,n=12):
    out=[]
    for cx,cy,a0 in ((hw-r,hh-r,0),(-hw+r,hh-r,90),(-hw+r,-hh+r,180),(hw-r,-hh+r,270)):
        for i in range(n+1):
            a=math.radians(a0+90*i/n); out.append((cx+r*math.cos(a),cy+r*math.sin(a)))
    return out

def prism(name,mat,pts,z0,z1,bev=0.3,hole=None):
    n=len(pts); V=[(x,y,z) for z in (z0,z1) for x,y in pts]
    F=[(i,(i+1)%n,n+(i+1)%n,n+i) for i in range(n)]
    if hole is None:
        F+=[tuple(range(n))[::-1], tuple(range(n,2*n))]
    else:
        V+=[(x,y,z) for z in (z0,z1) for x,y in hole]
        for i in range(n):
            j=(i+1)%n
            F+=[(2*n+i,3*n+i,3*n+j,2*n+j),(n+i,n+j,3*n+j,3*n+i),(i,2*n+i,2*n+j,j)]
    o=P.obj(name,V,F,mat,smooth=False)
    m=o.modifiers.new('bev','BEVEL'); m.width=bev; m.segments=3; m.limit_method='ANGLE'
    o.data.shade_smooth()
    return o

def loader():
    pv=P.glass((0.996,0.998,1.0),rough=0.008,seed=99)
    prism('front',pv,rr_outline(38.5,50.5,3.2),0.55,1.3,0.3)
    prism('back',pv,rr_outline(38.5,50.5,3.2),-1.3,-0.55,0.3)

# ------------------------------------------------------------ resin pool
def pool_field(x,y):
    nx=np.zeros_like(x); ny=np.zeros_like(x)
    def nz(f,s):
        return np.array([noise.noise(Vector((float(a)*f+s,float(b)*f-s,s*0.37))) for a,b in zip(x.ravel(),y.ravel())]).reshape(x.shape)
    outer=-(rr_sdf(x,y,36.3,48.3,4)+nz(0.22,3)*1.0)
    inner=rr_sdf(x,y,23.9,34.0,14)+np.clip(nz(0.17,9)*3.0+nz(0.45,5)*1.0,-2.0,2.2)
    return np.minimum(outer,inner), nz

LEMON=((32,14,11,22),(33,-22,10,18),(-4,-46,18,9),(-30,-42,11,9))
def lemon_weight(X,Y,nzf):
    w=np.zeros_like(X)
    for cx,cy,rx,ry in LEMON:
        w=np.maximum(w,np.exp(-(((X-cx)/rx)**2+((Y-cy)/ry)**2)**1.5))
    return w*np.clip(0.85+0.9*nzf(0.2,307),0,1)

def backing(X,Y,d,nzf,res):
    """opal film under the resin: ~91% opaque, 1.6mm clear feather at the inner rim"""
    ro=-(rr_sdf(X,Y,36.5,48.5,3.8))
    alpha=0.915*np.clip((d+0.2)/1.7,0,1)**0.8
    alpha=np.where(ro<1.6,np.maximum(alpha*np.clip(ro/0.9,0,1),0.55*np.clip(ro/0.6,0,1)),alpha)
    use=(d>-0.2)
    a=nzf(0.06,141)+0.55*(Y/50); b=nzf(0.07,177)-0.35*(Y/50)+0.3*(X/38)
    C=np.empty(X.shape+(3,)); C[:]=(0.988,0.987,0.993)
    for w_,col in ((np.clip(a*2.6,0,1),(0.60,0.83,0.95)),(np.clip(b*3.4+0.05,0,1),(0.985,0.955,0.76)),(np.clip(nzf(0.11,201)*3-0.5,0,1),(0.95,0.84,0.90)),(np.clip(nzf(0.13,231)*3-0.55,0,1),(0.82,0.93,0.93))):
        w3=w_[...,None]*0.55; C=C*(1-w3)+np.array(col)*w3
    lw_=lemon_weight(X,Y,nzf)[...,None]*0.8; aq_=np.clip(0.55+0.9*(Y/50)-0.9*(X/38),0,1)[...,None]*(1-lw_)*np.clip(0.9+0.9*nzf(0.12,341),0,1)[...,None]
    C=C*(1-aq_*0.85)+np.array((0.56,0.82,0.92))*aq_*0.85
    C=C*(1-lw_*0.95)+np.array((0.955,0.93,0.64))*lw_*0.95
    ids=-np.ones(X.shape,int); V=[]; att=[]
    for i,j in zip(*np.nonzero(use)):
        ids[i,j]=len(V); V.append((X[i,j],Y[i,j],1.33)); att.append((*C[i,j],alpha[i,j]))
    F=[]
    cell=use[:-1,:-1]&use[1:,:-1]&use[:-1,1:]&use[1:,1:]
    for i,j in zip(*np.nonzero(cell)): F.append((ids[i,j],ids[i,j+1],ids[i+1,j+1],ids[i+1,j]))
    me=bpy.data.meshes.new('back_film'); me.from_pydata(V,[],F)
    ca=me.color_attributes.new('bk','FLOAT_COLOR','POINT'); ca.data.foreach_set('color',np.array(att,np.float32).ravel())
    m,nt,out=P._nodes('backing')
    at=nt.nodes.new('ShaderNodeAttribute'); at.attribute_name='bk'
    p=P._n(nt,'ShaderNodeBsdfPrincipled',Roughness=0.16,IOR=1.5)
    p.inputs['Metallic'].default_value=0.0
    p.inputs['Thin Film Thickness'].default_value=460
    nt.links.new(at.outputs['Color'],p.inputs['Base Color'])
    geo=nt.nodes.new('ShaderNodeNewGeometry')
    vo=P._n(nt,'ShaderNodeTexVoronoi',Scale=0.8); nt.links.new(geo.outputs['Position'],vo.inputs['Vector'])
    bp=P._n(nt,'ShaderNodeBump',Strength=0.55,Distance=0.9); nt.links.new(vo.outputs['Distance'],bp.inputs['Height']); nt.links.new(bp.outputs[0],p.inputs['Normal'])
    tr=nt.nodes.new('ShaderNodeBsdfTransparent'); mx=nt.nodes.new('ShaderNodeMixShader')
    nt.links.new(at.outputs['Alpha'],mx.inputs[0]); nt.links.new(tr.outputs[0],mx.inputs[1]); nt.links.new(p.outputs[0],mx.inputs[2])
    nt.links.new(mx.outputs[0],out.inputs['Surface'])
    me.materials.append(m)
    o=bpy.data.objects.new('back_film',me); bpy.context.collection.objects.link(o)

def pool(res=0.36):
    xs=np.arange(-39,39+res,res); ys=np.arange(-51,51+res,res)
    X,Y=np.meshgrid(xs,ys); d,nz=pool_field(X,Y)
    inside=d>0
    gy,gx=np.gradient(d,res)
    H=1.3+1.2*np.sqrt(np.clip(1-np.exp(-np.maximum(d,0)/0.9),0,1))*(1+0.28*nz(0.16,21))+0.42*nz(0.42,33)*np.clip(d/2,0,1)+0.18*nz(0.95,53)*np.clip(d,0,1)
    H=H+0.34*np.sin(X*1.15+Y*0.45+4.5*nz(0.11,61))*np.clip(nz(0.09,63)*2+0.6,0,1)*np.clip(d/1.5,0,1)   # wavy wet surface
    men=np.zeros_like(H)
    for px_,py_,pr in PLACED:
        if pr<1.5: continue
        men=np.maximum(men,np.exp(-((np.hypot(X-px_,Y-py_)-pr*0.95)/0.75)**2))
    H=H+0.85*men*np.clip(d/1.5,0,1)
    cell=inside[:-1,:-1]|inside[1:,:-1]|inside[:-1,1:]|inside[1:,1:]
    used=np.zeros_like(inside)
    for di,dj in ((0,0),(1,0),(0,1),(1,1)):
        used[di:di+cell.shape[0],dj:dj+cell.shape[1]]|=cell
    # snap outside vertices onto the d=0 contour
    g=np.hypot(gx,gy)+1e-6
    PX=np.where(inside,X,X-d*gx/g**2); PY=np.where(inside,Y,Y-d*gy/g**2)
    PZ=np.where(inside,H,1.33)
    # colour patches: aqua / clear / pale lemon
    a=nz(0.055,41)*0.8+0.5*(Y/50)-0.12*(X/38); b=nz(0.07,77)*0.8-0.32*(Y/50)+0.3*(X/38)-0.02
    C=np.empty(X.shape+(3,)); C[:]=(0.975,0.99,0.997)
    wa=np.clip((a-0.02)*3.2,0,1)[...,None]; C=C*(1-wa)+np.array((0.82,0.94,0.997))*wa
    wl=np.clip((b-0.02)*3.2,0,1)[...,None]; C=C*(1-wl)+np.array((0.985,0.99,0.89))*wl
    lw_=lemon_weight(X,Y,nz)[...,None]*0.85; aq_=np.clip(0.55+0.9*(Y/50)-0.9*(X/38),0,1)[...,None]*(1-lw_)
    C=C*(1-aq_*0.8)+np.array((0.78,0.935,0.985))*aq_*0.8
    C=C*(1-lw_)+np.array((0.975,0.965,0.70))*lw_
    idx=-np.ones(X.shape,int); bidx=-np.ones(X.shape,int)
    V=[];col=[]
    ys_,xs_=np.nonzero(used)
    for i,j in zip(ys_,xs_):
        idx[i,j]=len(V); V.append((PX[i,j],PY[i,j],PZ[i,j])); col.append(C[i,j])
    for i,j in zip(ys_,xs_):
        bidx[i,j]=len(V); V.append((PX[i,j],PY[i,j],1.31)); col.append(C[i,j])
    F=[]; edges={}
    for i,j in zip(*np.nonzero(cell)):
        q=[(i,j),(i,j+1),(i+1,j+1),(i+1,j)]
        F.append(tuple(idx[a] for a in q)); F.append(tuple(bidx[a] for a in q[::-1]))
        for k in range(4):
            e=(q[k],q[(k+1)%4]); r=(e[1],e[0])
            if r in edges: del edges[r]
            else: edges[e]=1
    for (a_,b_) in edges:
        F.append((idx[a_],bidx[a_],bidx[b_],idx[b_]))
    m,nt,out=P._nodes('pool')
    at=nt.nodes.new('ShaderNodeAttribute'); at.attribute_name='tint'
    p=P._n(nt,'ShaderNodeBsdfPrincipled',Roughness=0.025,IOR=1.49)
    p.inputs['Transmission Weight'].default_value=1
    p.inputs['Thin Film Thickness'].default_value=430
    nt.links.new(at.outputs['Color'],p.inputs['Base Color'])
    geo=nt.nodes.new('ShaderNodeNewGeometry')
    n1=P._n(nt,'ShaderNodeTexNoise',Scale=0.55,Detail=1.5); nt.links.new(geo.outputs['Position'],n1.inputs['Vector'])
    bp=P._n(nt,'ShaderNodeBump',Strength=0.85,Distance=1.4); nt.links.new(n1.outputs['Fac'],bp.inputs['Height']); nt.links.new(bp.outputs[0],p.inputs['Normal'])
    s=P._ab(nt,p.outputs[0],0.045,3)
    lp=nt.nodes.new('ShaderNodeLightPath'); tr=nt.nodes.new('ShaderNodeBsdfTransparent'); nt.links.new(at.outputs['Color'],tr.inputs['Color'])
    mx=nt.nodes.new('ShaderNodeMixShader'); nt.links.new(lp.outputs['Is Shadow Ray'],mx.inputs[0]); nt.links.new(s,mx.inputs[1]); nt.links.new(tr.outputs[0],mx.inputs[2])
    nt.links.new(mx.outputs[0],out.inputs['Surface'])
    o=P.obj('pool',V,F,m)
    # remove_doubles may reorder, so colour by position
    me=o.data; ca=me.color_attributes.new('tint','FLOAT_COLOR','POINT')
    lut={(round(v[0],3),round(v[1],3)):c for v,c in zip(V,col)}
    for k,v in enumerate(me.vertices):
        c=lut.get((round(v.co.x,3),round(v.co.y,3)),(0.95,0.97,0.99)); ca.data[k].color=(*c,1)
    backing(X,Y,d,nz,res)
    # holo flakes in the pool
    cand=np.argwhere(d>0.6)
    def samp(r):
        i,j=cand[r.randrange(len(cand))]
        return (X[i,j]+r.uniform(-.2,.2),Y[i,j]+r.uniform(-.2,.2),r.uniform(1.5,max(1.6,H[i,j]+0.05)))
    P.flakes(2600,samp,(0.2,1.25),random.Random(5),tilt=0.45)
    P.flakes(8000,samp,(0.07,0.18),random.Random(6),tilt=0.65)
    br=random.Random(8); bm_=P.glass((0.97,0.99,0.998),seed=97)
    for _ in range(340):
        x_,y_,z_=samp(br); P.ball(bm_,br.uniform(.18,.55)**1,(x_,y_,float(H[int((y_+51)/res),int((x_+39)/res)])-0.05),sub=2)

# ------------------------------------------------------------ parts
def place(o,x,y,z=2.1,rz=None,tilt=0.12,s=None):
    o.location=(x,y,z)
    o.rotation_euler=(rng.uniform(-tilt,tilt),rng.uniform(-tilt,tilt),rng.uniform(0,6.283) if rz is None else rz)
    if s: o.scale=(o.scale[0]*s,o.scale[1]*s,o.scale[2]*s)
    return o

def lemon_flower(M):
    body=P.cast((0.975,0.96,0.62),seed=70,glow=0.075,ab=0.09)
    vein=P.cast((0.99,0.985,0.85),seed=71,glow=0.16)
    return P.petal_flower(body,body,ctr2=P.cast((0.97,0.93,0.45),seed=72,glow=0.12,ab=0.1),size=14.5,notch=False,seed=9,H=3.0,veins=vein,rim=vein)

def accent_parts(M):
    return [P.heart(M['ab'][2],7.6,seed=401,faceted=True),P.heart(M['ab'][0],6.8,seed=402,glitter=45),P.rib_shell(9.6,seed=403),P.opal(8.4,seed=404),
            P.heart(M['ab'][3],6.2,seed=405,faceted=True)]

ACCENTS=((-31.2,-8.0,0.35),(17.5,44.0,-0.3),(-19.5,-43.0,0.35),(31.0,23.5,0.0),(31.5,-40.0,-0.4))

def accents(M):
    """swap a few packed fillers for accent pieces (layout otherwise untouched)"""
    keep={'bow','fbutterfly','flower','sbutterfly','cab'}
    for o,(x,y,rz) in zip(accent_parts(M),ACCENTS):
        mine={o,*o.children_recursive}
        hit=[q for q in bpy.data.objects if q not in mine and q.parent is None and q.name.split('.')[0] in ('rose','shell','heart','gem','star','pearl','bubble','cab') and math.hypot(q.location.x-x,q.location.y-y)<3.4]
        for c in [c for q in hit for c in [q,*q.children_recursive]]: bpy.data.objects.remove(c)
        place(o,x,y,3.6,rz,0.06)

def heroes(M):
    pw=M['pearlw'][0]
    place(P.bow(G((0.945,0.975,0.998),ab=0.24,seed=1,bump=0.10,absorb=0.006),size=34.5),-22.5,40.5,5.8,math.radians(15),0.03)
    place(P.fluted_butterfly(P.glass((0.74,0.915,0.998),ab=0.19,seed=2,absorb=0.018),M['clear'][1],42,beadm=M['clear'][1]),19.5,-39,5.6,math.radians(-9),0.02)
    place(P.petal_flower(P.petal_mat((0.50,0.48,0.74),(0.80,0.82,0.93),9.0,trans=0.68),M['yellow'],size=18,seed=3),-30.5,-19,4.2,0.45,0.08)
    place(P.moulded_rose(M['porc'],13.8,seed=8,heart=True,depth=1.2),29.5,-11,3.4,0.7,0.1)
    place(P.moulded_rose(P.cast((0.13,0.60,0.94),seed=33,glow=0.045),13,seed=5,rimm=G((0.82,0.95,0.99),seed=34,ab=0.1),depth=1.1),-7.5,-45.5,2.8,2.0,0.08)
    place(P.small_butterfly(G((0.95,0.98,0.98),ab=0.42,seed=4),M['clear'][1],15),30,42.5,4.4,math.radians(-28),0.08)
    place(lemon_flower(M),30.5,11.5,3.4,0.2,0.06)
    place(P.small_butterfly(G((0.52,0.84,0.97),ab=0.14,seed=44),M['aqua'][0],12),-31,5,3.3,math.radians(38),0.1)
    place(P.ring_cab(M['sky'][0],M['pearlb'][1],12.5,seed=7,n=20),-11.5,46.5,2.2)
    # blockers for packing: (x,y,r)
    return [(-33,39,11),(-15,43,11),(-23,39,12),(-22,30,7),
            (6,-32,11),(32,-32,11),(19,-40,13),(10,-49,10),(30,-48,10),(-30.5,-19,8),(29.5,-11,6.3),(-7.5,-45.5,6),(30,42.5,6),(30.5,11.5,6.3),(-31,5,5),(-11.5,46.5,6)]

def make_filler(kind,size,M):
    s=rng.randrange(1000); ch=rng.choice
    if kind in ('gem','bubble') and rng.random()<0.07: m=ch(M['sky']+M['aqua'][2:]); return (P.gem(m,size,seed=s,sides=8,kind='bead') if kind=='gem' else P.bubble(m,size,seed=s)),0.2
    if kind=='rose':
        m=ch([M['r_ab'],M['r_clear'],M['r_white'],M['r_aqua'],M['r_aqua'],M['porc'] if size<7.2 else M['r_clear'],M['r_sky']])
        por=m is M['porc']
        return P.moulded_rose(m,size,seed=s,heart=por,depth=1.15 if por else 1.0,rimm=None if por or size<6 else M['r_rim']),0.3
    if kind=='heart': return P.heart(ch(M['ab']+M['aqua'][:2]+M['lemon'][:1]),size,seed=s,faceted=rng.random()<0.45,glitter=ch([0,30,55])),0.2
    if kind=='shell': return P.shell(ch(M['ab']+M['aqua'][1:2]+M['lemon'][1:2]),size,seed=s),0.2
    if kind=='gem':
        k=ch(['cone','bicone','bead','cone']); 
        return P.gem(ch(M['ab']+M['clear']+M['aqua']+M['lemon']),size,seed=s,sides=ch([7,8,10]),kind=k),0.25
    if kind=='cab': return P.cabochon(ch(M['clear']+M['ab'][:2]+M['aqua'][:1]),size,seed=s,foil=ch([30,55,80]),oval=rng.uniform(.82,1.0)),0.12
    if kind=='ring': return P.ring_cab(ch(M['aqua']+M['clear']),ch([M['ab'][0],M['aqua'][1],M['pearlw'][0]]),size,seed=s,n=ch([12,14,16])),0.12
    if kind=='pflower': return P.petal_flower(ch([M['ab'][1],M['clear'][0],M['aqua'][1]]),M['pearlw'][0],ctr2=M['ab'][2],size=size,notch=False,seed=s,H=2.4),0.15
    if kind=='bfly': return P.small_butterfly(ch(M['ab']+M['aqua'][:1]),ch(M['clear']),size,seed=s),0.15
    if kind=='pearl': return P.pearl(ch(M['pearlw']+M['pearlb']+M['ab']+M['aqua']),size,seed=s),0.0
    if kind=='bubble': return P.bubble(ch(M['clear']+M['aqua']+M['lemon'][:2]+M['ab'][:1]),size,seed=s),0.0

PLACED=[]
def pack(M,blockers):
    rng2=random.Random(77)
    placed=[(x,y,r) for x,y,r in blockers]
    count=0
    def ok(x,y,r,f):
        if rr_sdf(np.float64(x),np.float64(y),38.5,50.5,3.5) > -r*1.0: return False
        if rr_sdf(np.float64(x),np.float64(y),24,34,14) + 2.2*noise.noise(Vector((x*0.2,y*0.2,4))) < r*0.42: return False
        return all((x-a)**2+(y-b)**2 >= (f*(r+c))**2 for a,b,c in placed)
    def run(specs,f,tries,z):
        nonlocal count
        for kind,size,n in specs:
            got=0
            for _ in range(tries):
                if got>=n: break
                x=rng.uniform(-38,38); y=rng.uniform(-50,50); s=size*rng.uniform(.88,1.12); r=s/2
                if not ok(x,y,r,f): continue
                o,tl=make_filler(kind,s,M)
                if kind in ('gem','bubble','cab','pearl') and s>3.6 and rng2.random()<0.42:
                    for q in [o,*o.children_recursive]: bpy.data.objects.remove(q)
                    mm=rng2.choice(M['ab']+M['ab']+M['aqua']+M['lemon'][:2]+M['clear'][:1]); k=rng2.choice(['star','starfish','heart','shell','minibow','gemcut','ring','heart'])
                    sd=rng2.randrange(999)
                    if k=='star': o=P.star(mm,s*1.12,seed=sd)
                    elif k=='starfish': o=P.star(mm,s*1.22,seed=sd,soft=0.08)
                    elif k=='heart': o=P.heart(mm,s,seed=sd,faceted=rng2.random()<0.5,glitter=rng2.choice([0,25]))
                    elif k=='shell': o=P.shell(mm,s*1.05,seed=sd)
                    elif k=='minibow' and s>5: o=P.bow(mm,size=s*1.45,seed=sd)
                    elif k=='ring': o=P.ring_cab(mm,M['ab'][1],s*1.1,seed=sd,n=12)
                    else: o=P.gem(mm,s,seed=sd,sides=rng2.choice([6,8,12]),kind='cone')
                    tl=0.18
                place(o,x,y,z+rng.uniform(-.3,.5),tilt=tl)
                placed.append((x,y,r)); got+=1; count+=1
    run([('bfly',10.5,2),('rose',9.6,7),('shell',9.2,5),('ring',9.4,4),('cab',8.8,3),('pflower',9.2,2),('heart',8.6,6)],0.90,6000,2.2)
    run([('rose',7.8,8),('cab',7.2,8),('heart',7,9),('gem',7,12),('shell',6.6,4),('rose',6.4,6)],0.80,7000,2.1)
    run([('gem',5.2,14),('cab',5,9),('heart',4.8,8),('pearl',4.6,6),('rose',4.8,5),('bubble',4.4,6)],0.76,7000,2.2)
    run([('bubble',3.6,12),('pearl',3.2,8),('gem',3.6,18)],0.70,8000,2.3)
    run([('gem',2.8,20),('bubble',2.4,8),('pearl',2.0,8)],0.62,9000,2.6)
    for x,y,s_,k in ((-13,-38,7,'teal'),(32,27,6.5,'teal'),(-33,-35,6,'teal'),(12,42,5.5,'teal'),(-32,18,4.5,'teal')):
        place(P.gem(M['teal'][count%2],s_,seed=count,sides=9,kind='cone' if s_>5 else 'bead'),x,y,3.3,tilt=0.15); count+=1
    place(P.moulded_rose(M['porc'],8.2,seed=77,heart=True,depth=1.2),31,-22,3.2,1.1,0.12); place(P.moulded_rose(M['porc'],6.6,seed=78,heart=True,depth=1.2),-30,27,3.4,0.3,0.12); count+=2
    for x,y,k,s_ in ((0.5,-42,'shell',8.5),(-1,-48.5,'heart',5.5),(2,-35.5,'star',6.5),(-6,-36.5,'gemcut',5.5),(5.5,-46,'ring',6)):
        mm=M['ab'][count%4] if k!='gemcut' else M['aqua'][1]
        o=P.shell(mm,s_,seed=count) if k=='shell' else P.heart(mm,s_,seed=count,glitter=30) if k=='heart' else P.star(mm,s_,seed=count,soft=0.08) if k=='star' else P.gem(mm,s_,seed=count,sides=10,kind='cone') if k=='gemcut' else P.ring_cab(mm,M['ab'][1],s_,seed=count,n=12)
        place(o,x,y,2.6,tilt=0.15); placed.append((x,y,s_/2)); count+=1
    for x,y,k,s_ in ((30,-31,'shell',7),(31.5,-46,'heart',6),(10,-46,'gemcut',6),(27,-44,'gemcut',4.5),(12,-31,'star',5.5),(33,-37.5,'gemcut',4)):
        mm=M['ab'][count%4]
        o=P.shell(mm,s_,seed=count) if k=='shell' else P.heart(mm,s_,seed=count,glitter=40) if k=='heart' else P.star(mm,s_,seed=count) if k=='star' else P.gem(mm,s_,seed=count,sides=9,kind='cone')
        place(o,x,y,1.7,tilt=0.1); o.scale=(o.scale[0],o.scale[1],o.scale[2]*0.6); count+=1
    PLACED[:]=placed
    for cx,cy,n,rad in ((8,45,10,6),(-32,22,3,3),(-24,-43,3,3)):
        for i in range(n):
            a=rng.random()*6.28; d=math.sqrt(rng.random())*rad; s_=rng.uniform(2.6,4.2)
            o,_=make_filler('bubble' if rng.random()<0.7 else 'pearl',s_,M)
            place(o,cx+d*math.cos(a)*1.4,cy+d*math.sin(a)*0.8,3.2+rng.uniform(-.3,1.0),tilt=0.1); count+=1
    return count+fill(M,placed[len(blockers):])

FILL=((-33,45,6,6,14),(-21,48,10,3,12),(-33,29,4,8,9),(-31,-30,6,7,14),(-24,-45,13,5,22),(3,-44,10,7,18),(33,0,4,16,14),(33,25,4,12,10),
      (31,-44,7,6,9),(14,45,10,4,8),(-33,8,4,14,8))
def fill(M,placed):
    """second layer of tiny varied pieces in the pale spots (also peeking from under the big heroes)"""
    r=random.Random(123); got=0; mine=[]
    for cx,cy,rx,ry,n in FILL:
        k_=0
        for _ in range(500):
            if k_>=n: break
            x=cx+r.uniform(-rx,rx); y=cy+r.uniform(-ry,ry); s=r.uniform(2.2,4.8); rr=s/2
            if rr_sdf(np.float64(x),np.float64(y),38.3,50.3,3.4)>-rr or rr_sdf(np.float64(x),np.float64(y),24,34,14)<rr*0.6: continue
            if any(math.hypot(x-a,y-b)<0.55*(rr+c) for a,b,c in placed) or any(math.hypot(x-a,y-b)<0.9*(rr+c) for a,b,c in mine): continue
            m=r.choice(M['ab']+M['ab']+M['aqua']+M['lemon'][:2]+M['clear'][:1]); sd=r.randrange(999)
            k=r.choice(['shell','star','heart','gem','gem','pearl','bubble','cab','starfish'])
            if k=='shell': o=P.shell(m,s*1.15,seed=sd)
            elif k=='star': o=P.star(m,s*1.2,seed=sd)
            elif k=='starfish': o=P.star(m,s*1.25,seed=sd,soft=0.08)
            elif k=='heart': o=P.heart(m,s,seed=sd,faceted=r.random()<0.6)
            elif k=='gem': o=P.gem(m,s,seed=sd,sides=r.choice([6,8,10]),kind=r.choice(['cone','bicone','bead']))
            elif k=='pearl': o=P.pearl(r.choice(M['pearlw']+M['pearlb']),s*0.75,seed=sd)
            elif k=='bubble': o=P.bubble(m,s,seed=sd)
            else: o=P.cabochon(m,s*1.1,seed=sd,foil=18)
            place(o,x,y,2.0+r.uniform(-.3,.5),r.uniform(0,6.28),0.0)
            o.rotation_euler.x=r.uniform(-.25,.25); o.rotation_euler.y=r.uniform(-.25,.25)
            mine.append((x,y,rr)); k_+=1; got+=1
    PLACED.extend(mine)
    return got

def build():
    rng.seed(11)
    M=mats(); loader()
    b=heroes(M); n=pack(M,b); accents(M); pool()
    print('parts:',n+9,'objects:',len(bpy.data.objects),flush=True)
