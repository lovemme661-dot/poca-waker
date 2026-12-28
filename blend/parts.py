"""Part builders (mm). One function per part type. Every part is built with its base at z=0."""
import bpy, bmesh, math, random
from mathutils import Vector, noise

def lin(c):
    return tuple(x/12.92 if x<=0.04045 else ((x+0.055)/1.055)**2.4 for x in c)
def hx(h): return lin(tuple(int(h[i:i+2],16)/255 for i in (1,3,5)))

# ---------------------------------------------------------------- materials
_M = {}
def _nodes(name):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    return m, nt, nt.nodes.new('ShaderNodeOutputMaterial')

def _n(nt, t, **inp):
    n = nt.nodes.new(t)
    for k,v in inp.items():
        n.inputs[k.replace('_',' ')].default_value = v
    return n

def _shadow(nt, out, sh, col):
    """Transparent for shadow rays so the photo stays bright and shadows are tinted."""
    lp = nt.nodes.new('ShaderNodeLightPath')
    tr = nt.nodes.new('ShaderNodeBsdfTransparent'); tr.inputs['Color'].default_value = (*col,1)
    mx = nt.nodes.new('ShaderNodeMixShader')
    nt.links.new(lp.outputs['Is Shadow Ray'], mx.inputs[0])
    nt.links.new(sh, mx.inputs[1]); nt.links.new(tr.outputs[0], mx.inputs[2])
    nt.links.new(mx.outputs[0], out.inputs['Surface'])

def _ab(nt, sh, amount, seed):
    """aurora-borealis coat: patchy coloured mirror layer"""
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    add = nt.nodes.new('ShaderNodeVectorMath'); add.operation='ADD'
    nt.links.new(geo.outputs['Position'], add.inputs[0]); add.inputs[1].default_value=(seed*7.1,seed*3.3,seed)
    ad2 = nt.nodes.new('ShaderNodeVectorMath'); ad2.operation='MULTIPLY_ADD'
    nt.links.new(geo.outputs['Normal'], ad2.inputs[0]); ad2.inputs[1].default_value=(5,5,5)
    nt.links.new(add.outputs[0], ad2.inputs[2])
    nz = _n(nt,'ShaderNodeTexNoise', Scale=0.21, Detail=2.0)
    nt.links.new(ad2.outputs[0], nz.inputs['Vector'])
    rp = nt.nodes.new('ShaderNodeValToRGB'); r = rp.color_ramp
    cols = [(0.0,(.45,.75,1)),(0.36,(.5,.85,1)),(0.44,(.95,.95,.9)),(0.49,(1,.85,.45)),(0.54,(1,.6,.75)),(0.60,(.6,.75,1)),(0.68,(.3,.85,1)),(1,(.55,.95,1))]
    while len(r.elements)<len(cols): r.elements.new(0.5)
    for e,(p,c) in zip(r.elements,cols): e.position=p; e.color=(*c,1)
    nt.links.new(nz.outputs['Fac'], rp.inputs[0])
    gl = _n(nt,'ShaderNodeBsdfGlossy', Roughness=0.06)
    nt.links.new(rp.outputs[0], gl.inputs['Color'])
    lw = _n(nt,'ShaderNodeLayerWeight', Blend=0.35)
    mr = _n(nt,'ShaderNodeMapRange'); mr.inputs['From Min'].default_value=0; mr.inputs['From Max'].default_value=1
    mr.inputs['To Min'].default_value=amount*0.7; mr.inputs['To Max'].default_value=min(0.9,amount*2.6)
    nt.links.new(lw.outputs['Facing'], mr.inputs['Value'])
    mx = nt.nodes.new('ShaderNodeMixShader')
    nt.links.new(mr.outputs[0], mx.inputs[0]); nt.links.new(sh, mx.inputs[1]); nt.links.new(gl.outputs[0], mx.inputs[2])
    return mx.outputs[0]

def glass(tint, ab=0.0, rough=0.025, seed=0, absorb=0.0, coat=0.0, sh=None, bump=0.0):
    key = ('g',tint,ab,rough,seed,absorb,coat,bump)
    if key in _M: return _M[key]
    m,nt,out = _nodes('glass')
    p = _n(nt,'ShaderNodeBsdfPrincipled', Roughness=rough, IOR=1.49)
    p.inputs['Base Color'].default_value=(*tint,1)
    p.inputs['Transmission Weight'].default_value=1.0
    p.inputs['Coat Weight'].default_value=coat
    if ab>0:
        p.inputs['Thin Film Thickness'].default_value = 320+ (seed*53)%280
    if bump>0:
        tc = nt.nodes.new('ShaderNodeNewGeometry')
        nz = _n(nt,'ShaderNodeTexNoise', Scale=0.45, Detail=1.0); nt.links.new(tc.outputs['Position'], nz.inputs['Vector'])
        bp = _n(nt,'ShaderNodeBump', Strength=bump, Distance=0.8); nt.links.new(nz.outputs['Fac'], bp.inputs['Height'])
        nt.links.new(bp.outputs[0], p.inputs['Normal'])
    s = p.outputs[0]
    if ab>0: s = _ab(nt, s, ab, seed)
    g_=0.42+0.34*(sum(tint)/3); _shadow(nt,out,s,(g_*0.985,g_,g_*1.01))
    if absorb>0:
        va = _n(nt,'ShaderNodeVolumeAbsorption', Density=absorb)
        va.inputs['Color'].default_value=(*tint,1)
        nt.links.new(va.outputs[0], out.inputs['Volume'])
    _M[key]=m; return m

def solid(col, rough=0.3, trans=0.0, metal=0.0, coat=0.5, film=0.0, sh=None):
    key=('s',col,rough,trans,metal,coat,film)
    if key in _M: return _M[key]
    m,nt,out=_nodes('solid')
    p=_n(nt,'ShaderNodeBsdfPrincipled', Roughness=rough, Metallic=metal, IOR=1.49)
    p.inputs['Base Color'].default_value=(*col,1)
    p.inputs['Transmission Weight'].default_value=trans
    p.inputs['Coat Weight'].default_value=coat; p.inputs['Coat Roughness'].default_value=0.04
    if film: p.inputs['Thin Film Thickness'].default_value=film
    if sh: _shadow(nt,out,p.outputs[0],sh)
    else: nt.links.new(p.outputs[0], out.inputs['Surface'])
    _M[key]=m; return m

def petal_mat(core, tip, R, trans=0.6, seed=0):
    key=('p',core,tip,R,trans)
    if key in _M: return _M[key]
    m,nt,out=_nodes('petal')
    tc=nt.nodes.new('ShaderNodeTexCoord')
    ln=nt.nodes.new('ShaderNodeVectorMath'); ln.operation='LENGTH'; nt.links.new(tc.outputs['Object'],ln.inputs[0])
    mr=_n(nt,'ShaderNodeMapRange'); mr.inputs['From Min'].default_value=R*0.45; mr.inputs['From Max'].default_value=R*1.02
    nt.links.new(ln.outputs['Value'],mr.inputs['Value'])
    mix=nt.nodes.new('ShaderNodeMix'); mix.data_type='RGBA'
    nt.links.new(mr.outputs[0],mix.inputs[0]); mix.inputs[6].default_value=(*core,1); mix.inputs[7].default_value=(*tip,1)
    p=_n(nt,'ShaderNodeBsdfPrincipled',Roughness=0.06,IOR=1.49)
    nt.links.new(mix.outputs[2],p.inputs['Base Color'])
    p.inputs['Transmission Weight'].default_value=trans; p.inputs['Coat Weight'].default_value=0.8; p.inputs['Coat Roughness'].default_value=0.03
    geo=nt.nodes.new('ShaderNodeNewGeometry')
    nz=_n(nt,'ShaderNodeTexNoise',Scale=0.7,Detail=2.0); nt.links.new(geo.outputs['Position'],nz.inputs['Vector'])
    bp=_n(nt,'ShaderNodeBump',Strength=0.18,Distance=0.8); nt.links.new(nz.outputs['Fac'],bp.inputs['Height']); nt.links.new(bp.outputs[0],p.inputs['Normal'])
    _shadow(nt,out,p.outputs[0],(0.62,0.63,0.72))
    _M[key]=m; return m

# ---------------------------------------------------------------- mesh helpers
def obj(name, verts, faces, mat, smooth=True):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    if smooth: me.shade_smooth()
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); return o

def empty(name='part'):
    e = bpy.data.objects.new(name,None); bpy.context.collection.objects.link(e); return e
def group(children, name='part'):
    e = empty(name)
    for c in children: c.parent = e
    return e

def spline(pts, n=8):
    """closed Catmull-Rom through control points"""
    out=[]; L=len(pts)
    for i in range(L):
        p0,p1,p2,p3=[Vector(pts[(i+k-1)%L]) for k in range(4)]
        for j in range(n):
            t=j/n
            out.append(0.5*((2*p1)+(-p0+p2)*t+(2*p0-5*p1+4*p2-p3)*t*t+(-p0+3*p1-3*p2+p3)*t**3))
    return out

def radial(poly, c):
    """r(theta) of a star-shaped polygon seen from c"""
    P=[(p[0]-c[0],p[1]-c[1]) for p in poly]
    def r(th):
        dx,dy=math.cos(th),math.sin(th); best=0.0
        for i in range(len(P)):
            ax,ay=P[i-1]; bx,by=P[i]; ex,ey=bx-ax,by-ay
            den=dx*ey-dy*ex
            if abs(den)<1e-9: continue
            t=(ax*ey-ay*ex)/den; u=(ax*dy-ay*dx)/den
            if t>0 and -1e-6<=u<=1+1e-6: best=max(best,t)
        return best
    return r

def slab(name, mat, rfun, H, c=(0,0), edge=0.35, p=2.4, extra=None, nt=96, nr=22, smooth=True, th0=0.0, under=0.0):
    """plump cast-resin solid from a radial outline: domed top, rounded rim, flat back."""
    V=[]; rows=[]
    R=[rfun(th0+2*math.pi*i/nt) for i in range(nt)]
    prof=[]  # (rho, kind, s)
    for k in range(1,nr+1): prof.append((math.sin(k/nr*math.pi/2),'t',0))
    for s in (0.3,0.65,0.9): prof.append((1.0,'s',s))
    for rho in (0.9,0.6,0.3): prof.append((rho,'b',0))
    def top(rho,th,x,y):
        z = H*edge + H*(1-edge)*max(0.0,1-rho**p)**(1.0/p*1.6)
        if extra: z += extra(rho,th,x,y)
        return z
    V.append((c[0],c[1],top(0,0,c[0],c[1])))
    for rho,kind,s in prof:
        row=[]
        for i in range(nt):
            th=th0+2*math.pi*i/nt; rr=R[i]*rho
            if kind=='s': rr=R[i]*(1+0.028*math.sin(s*math.pi))
            x=c[0]+rr*math.cos(th); y=c[1]+rr*math.sin(th)
            if kind=='t': z=top(rho,th,x,y)
            elif kind=='s': z=top(1.0,th,x,y)*(1-s)
            else: z=under
            row.append(len(V)); V.append((x,y,z))
        rows.append(row)
    bc=len(V); V.append((c[0],c[1],under))
    F=[(0,rows[0][i],rows[0][(i+1)%nt]) for i in range(nt)]
    for a,b in zip(rows,rows[1:]):
        for i in range(nt):
            F.append((a[i],b[i],b[(i+1)%nt],a[(i+1)%nt]))
    last=rows[-1]
    F+=[(bc,last[(i+1)%nt],last[i]) for i in range(nt)]
    return obj(name,V,F,mat,smooth)

def ball(mat, r, loc=(0,0,0), sz=1.0, sub=3):
    bm=bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    for v in bm.verts: v.co.z*=sz
    me=bpy.data.meshes.new('ball'); bm.to_mesh(me); bm.free(); me.shade_smooth(); me.materials.append(mat)
    o=bpy.data.objects.new('ball',me); bpy.context.collection.objects.link(o); o.location=loc; return o

def torus(mat,R,r,loc=(0,0,0),n=40,m=10,sq=1.0):
    V=[];F=[]
    for i in range(n):
        a=2*math.pi*i/n
        for j in range(m):
            b=2*math.pi*j/m; q=R+r*math.cos(b)
            V.append((loc[0]+q*math.cos(a),loc[1]+q*math.sin(a)*sq,loc[2]+r*math.sin(b)))
    for i in range(n):
        for j in range(m):
            F.append((i*m+j,((i+1)%n)*m+j,((i+1)%n)*m+(j+1)%m,i*m+(j+1)%m))
    return obj('torus',V,F,mat)

def tube(mat, pts, radii, m=10, closed=False):
    V=[];F=[];n=len(pts); P3=[Vector(p) for p in pts]
    for i in range(n):
        t=(P3[(i+1)%n if closed else min(n-1,i+1)]-P3[(i-1)%n if closed else max(0,i-1)]).normalized()
        u=t.orthogonal() if abs(t.z)>0.9 else t.cross(Vector((0,0,1))).normalized(); v=t.cross(u)
        for j in range(m):
            a=2*math.pi*j/m; V.append(tuple(P3[i]+(u*math.cos(a)+v*math.sin(a))*radii[i]))
    for i in range(n if closed else n-1):
        k=(i+1)%n
        for j in range(m): F.append((i*m+j,k*m+j,k*m+(j+1)%m,i*m+(j+1)%m))
    if not closed: F+= [tuple(range(m)), tuple(range((n-1)*m,n*m))]
    return obj('tube',V,F,mat)

# ---------------------------------------------------------------- flakes (holo foil)
FLAKE_COLS=[(.45,.95,1),(.6,1,.65),(1,.9,.5),(1,.6,.8),(.7,.65,1),(.95,.97,1)]
def flakes(n, sampler, size=(0.22,0.55), rng=None, tilt=0.55):
    """shredded foil: irregular thin angular shards, bright and dark, mirror-like"""
    rng=rng or random.Random(1)
    cols=FLAKE_COLS+[tuple(x*0.35 for x in c) for c in FLAKE_COLS[:4]]
    buckets=[([],[]) for _ in cols]
    for _ in range(n):
        p=sampler(rng)
        if p is None: continue
        b=rng.randrange(len(cols)); V,F=buckets[b]
        s=size[0]+(size[1]-size[0])*rng.random()**1.6
        N=Vector((rng.gauss(0,tilt),rng.gauss(0,tilt),1)).normalized(); U=N.orthogonal().normalized(); W=N.cross(U)
        a0=rng.random()*6.28; k=len(V); m=rng.choice((3,3,4,4,5)); el=rng.uniform(0.3,0.75)
        for i in range(m):
            a=2*math.pi*(i+rng.uniform(-.3,.3))/m; r=s*rng.uniform(.4,1.0)*0.75
            x,y=math.cos(a)*r,math.sin(a)*r*el
            V.append(tuple(Vector(p)+U*(x*math.cos(a0)-y*math.sin(a0))+W*(x*math.sin(a0)+y*math.cos(a0))))
        F.append(tuple(range(k,k+m)))
    out=[]
    for (V,F),c in zip(buckets,cols):
        if V:
            m=solid(tuple(x*0.95 for x in c),rough=0.1,metal=1.0,coat=0,sh=(0.9,0.9,0.9))
            [n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED'][0].inputs['Thin Film Thickness'].default_value=300+cols.index(c)*47
            if cols.index(c)<3:
                pb=[n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED'][0]
                pb.inputs['Emission Color'].default_value=(*c,1); pb.inputs['Emission Strength'].default_value=0.45
            me=bpy.data.meshes.new('flk'); me.from_pydata(V,[],F); me.materials.append(m)
            o=bpy.data.objects.new('flk',me); bpy.context.collection.objects.link(o); out.append(o)
    return out

def disc_flakes(n,R,z0,z1,rng,size=(0.2,0.5)):
    def s(r):
        a=r.random()*6.283; d=math.sqrt(r.random())*R
        return (d*math.cos(a), d*math.sin(a), r.uniform(z0,z1))
    return flakes(n,s,size,rng)

# ---------------------------------------------------------------- hero parts
def bow(mat, knotmat=None, size=27.0, seed=0):
    """puffy inflated clear bow, designed at 27mm wide"""
    rng=random.Random(seed); kids=[]
    for sx in (-1,1):
        pts=[(1.0,1.6),(5,5.2),(10,7.6),(13.2,6.0),(13.6,1.2),(12.6,-3.6),(9.4,-5.8),(4.6,-3.6),(1.0,-1.4)]
        pts=[(sx*x,y*(1.0 if sx<0 else 0.92)) for x,y in pts]
        c=(sx*7.8,0.6)
        def ex(rho,th,x,y,sx=sx):
            d=math.hypot((x-sx*8.0)/(4.6-0.25*(x*sx-8)), (y-0.6-0.12*(x*sx-8))/2.5)
            z=-3.9*math.exp(-d**4)                      # pinched hollow of the loop
            z+=0.8*math.exp(-((d-1.15)/0.28)**2)        # soft rolled lip
            a=math.atan2(y, abs(x)+0.3); dist=math.hypot(x,y)
            fold=max(0.0,math.cos((a-0.05)*9+sx))**4
            z-=1.7*fold*math.exp(-((dist-4.5)/4.5)**2)*(1-rho**8)
            z+=0.25*noise.noise(Vector((x*0.3,y*0.3,seed)))*(1-rho**4)
            return z
        kids.append(slab('loop',mat,radial(spline(pts),c),5.8,c,edge=0.3,p=2.1,extra=ex,nt=128,nr=34))
        rf=radial(spline(pts),c)
        rim=[(c[0]+rf(2*math.pi*i/90)*math.cos(2*math.pi*i/90),c[1]+rf(2*math.pi*i/90)*math.sin(2*math.pi*i/90),1.7) for i in range(90)]
        kids.append(tube(mat,rim,[0.33]*90,m=8,closed=True))
        cav=[(sx*8.0+3.9*math.cos(2*math.pi*i/60),0.7+2.0*math.sin(2*math.pi*i/60)+0.12*(3.9*math.cos(2*math.pi*i/60))*sx,3.55) for i in range(60)]
        kids.append(tube(mat,cav,[0.28]*60,m=8,closed=True))
        for ang,L in ((0.62,7.5),(0.08,5.0),(-0.5,6.8),(0.95,5.5)):
            dx,dy=sx*math.cos(ang),math.sin(ang)
            rod=[(dx*(2.2+L*i/10),dy*(2.2+L*i/10)+0.25*math.sin(i/10*3.14),4.3+0.9*math.sin(math.pi*i/10)) for i in range(11)]
            kids.append(tube(mat,rod,[0.62*(1-0.8*i/10)+0.08 for i in range(11)],m=8))
    for sx,ang,ln in ((-1,-1.93,12.5),(1,-1.12,13.5)):
        d=Vector((math.cos(ang),math.sin(ang))); n=Vector((-d.y,d.x))
        def q(t,w): v=d*t+n*w; return (v.x,v.y-0.8)
        pts=[q(0.5,1.5),q(ln*0.55,2.1),q(ln,3.0),q(ln*0.78,0.0),q(ln*0.98,-3.0),q(ln*0.5,-2.1),q(0.5,-1.5)]
        c=q(ln*0.48,0)
        def ex(rho,th,x,y,d=d,n=n):
            w=x*n.x+(y+0.8)*n.y
            return -0.55*math.cos(w*2.6)**8*(1-rho**5)
        kids.append(slab('tail',mat,radial(spline(pts),c),2.6,c,edge=0.4,extra=ex,nt=96,nr=18))
    kp=[(-2.6,2.6),(0,3.1),(2.6,2.6),(2.3,0),(2.7,-2.7),(0,-3.0),(-2.7,-2.7),(-2.3,0)]
    def kx(rho,th,x,y): return -0.7*max(0,math.cos(x*2.4))**6*(1-rho**4)*min(1,abs(y)/1.5+0.4)
    k=slab('knot',knotmat or mat,radial(spline(kp),(0,0)),4.6,(0,0),edge=0.35,p=3,extra=kx,nt=80,nr=18); k.location.z=1.6; kids.append(k)
    g=group(kids,'bow'); g.scale=(size/27.2,)*3; return g

def fluted_butterfly(mat, pearl, size=34.0, seed=0, beadm=None):
    rng=random.Random(seed); kids=[]
    up=[(0.3,1.6),(4.0,7.6),(9.0,13.0),(14.6,14.4),(18.0,11.6),(17.4,6.0),(14.0,1.6),(7.0,0.0),(0.4,-0.6)]
    lo=[(0.3,0.4),(7.0,0.6),(12.6,-1.4),(14.2,-6.2),(12.2,-10.8),(7.6,-12.4),(3.6,-9.6),(0.3,-3.0)]
    for sx in (-1,1):
        for pts,c,H,nfl,zo in ((up,(8.8,6.2),3.3,15,0.12),(lo,(6.4,-5.0),2.8,12,0.0)):
            pp=[(sx*x,y) for x,y in pts]; cc=(sx*c[0],c[1])
            r0=radial(spline(pp,10),cc)
            def rf(th,r0=r0,cc=cc):
                r=r0(th); x=cc[0]+r*math.cos(th); y=cc[1]+r*math.sin(th)
                if math.hypot(x,y)<6: return r
                return r*(1+0.05*abs(math.sin(math.atan2(y,abs(x))*11))-0.025)
            angs=[]
            for i in range(160):
                th=2*math.pi*i/160; r=rf(th); angs.append(math.atan2(cc[1]+r*math.sin(th),abs(cc[0]+r*math.cos(th))))
            a0,a1=min(angs),max(angs)
            def ex(rho,th,x,y,a0=a0,a1=a1,n=nfl,H=H):
                t=(math.atan2(y,abs(x)+0.2)-a0)/(a1-a0); dist=math.hypot(x,y)
                m=min(1,max(0,(dist-1.5)/4))*(1-rho**16)
                return (abs(math.sin(t*n*math.pi))**0.45-0.62)*1.5*m - H*0.3*math.exp(-((rho-0.5)/0.3)**2) - H*0.3*math.exp(-(dist/4)**2)
            w=slab('wing',mat,rf,H,cc,edge=0.3,p=4,extra=ex,nt=340,nr=40); w.location.z=zo; kids.append(w)
            rim=[(cc[0]+rf(2*math.pi*i/220)*0.975*math.cos(2*math.pi*i/220),cc[1]+rf(2*math.pi*i/220)*0.975*math.sin(2*math.pi*i/220),H*0.42+zo) for i in range(220)]
            kids.append(tube(mat,rim,[0.33]*220,m=8,closed=True))
            for k in range(nfl):
                a=a0+(a1-a0)*(k+0.5)/nfl; d=Vector((math.cos(a)*sx,math.sin(a))); far=0
                for j in range(20,500):
                    q=d*(j*0.05); th=math.atan2(q.y-cc[1],q.x-cc[0])
                    if math.hypot(q.x-cc[0],q.y-cc[1])<rf(th)*0.95: far=j*0.05
                if far>4:
                    rod=[(d.x*r,d.y*r, H*(0.66+0.2*math.sin(math.pi*i/11))+zo) for i,r in enumerate([1.6+(far-1.6)*i/11 for i in range(12)])]
                    kids.append(tube(mat,rod,[0.1+0.27*i/11 for i in range(12)],m=8))
            last=None
            for i in range(300):
                th=2*math.pi*i/300; r=rf(th)*0.875; q=(cc[0]+r*math.cos(th),cc[1]+r*math.sin(th))
                if math.hypot(*q)<8.5: continue
                if last is None or math.dist(q,last)>2.3:
                    kids.append(ball(beadm or pearl,rng.uniform(.6,.74),(q[0],q[1],H*0.5+0.35+zo),sz=0.8,sub=2)); last=q
    # slim ribbed body
    ys=[-8.2+12.6*i/60 for i in range(61)]
    rad=[max(0.25,1.25*math.sin(math.pi*(i+3)/66)**0.6)*(1+0.14*math.cos((y)*4.2)) for i,y in enumerate(ys)]
    kids.append(tube(mat,[(0,y,3.3) for y in ys],rad,m=16))
    kids.append(ball(mat,1.15,(0,5.0,3.4),sz=0.9))
    for sx in (-1,1):
        an=[(sx*(0.4+3.0*(i/9)**2),5.7+3.6*i/9,3.3-0.8*i/9) for i in range(10)]
        kids.append(tube(mat,an,[0.27]*10,m=8)); kids.append(ball(mat,0.55,an[-1],sub=2))
    def inwing(r):
        sx=r.choice((-1,1))
        if r.random()<0.6: return (sx*r.uniform(5,13),r.uniform(3,10),r.uniform(0.5,1.6))
        return (sx*r.uniform(3,10),r.uniform(-9,-2),r.uniform(0.5,1.4))
    kids+=flakes(130,inwing,(0.15,0.7),rng)
    g=group(kids,'fbutterfly'); g.scale=(size/36.0,)*3; return g

def petal_flower(mat, centre, ctr2=None, size=17.0, petals=5, notch=True, seed=0, H=3.0, ball_r=None, facet=False, veins=None, rim=None):
    rng=random.Random(seed); kids=[]; R=size/2
    for k in range(petals):
        a=2*math.pi*k/petals+rng.uniform(-.06,.06); L=R*rng.uniform(.94,1.04)
        W=R*(0.66 if petals==5 else 0.55)*rng.uniform(.95,1.05)
        if notch:
            pts=[(0.04,0.10),(.42,.46),(.80,.54),(1.0,.34),(.93,.14),(.99,0.0),(.93,-.14),(1.0,-.34),(.80,-.54),(.42,-.46),(0.04,-.10)]
        else:
            pts=[(0.04,0.10),(.40,.44),(.75,.54),(.97,.32),(1.02,0),(.97,-.32),(.75,-.54),(.40,-.44),(0.04,-.10)]
        pts=[(x*L,y*W*(1.0 if petals==5 else 1.05)) for x,y in pts]
        c=(0.6*L,0)
        def ex(rho,th,x,y,L=L,W=W):
            t=x/L
            z= (t-0.5)*H*0.42 - 0.30*H*math.exp(-((t-0.72)/0.24)**2-(y/(W*0.28))**2)
            for off in (-0.26,-0.1,0.1,0.26): z-=0.24*math.exp(-((y/W-off*t)/0.028)**2)*(1-rho**6)*min(1,t*2)
            return z
        pl=slab('petal',mat,radial(spline(pts),c),H,c,edge=0.42,p=2.6,extra=None if facet else ex,
                nt=14 if facet else 96,nr=3 if facet else 20,smooth=not facet)
        pl.rotation_euler=(rng.uniform(-.05,.05),rng.uniform(-.05,.05),a); pl.location.z=0.22*(k%2); kids.append(pl)
        rf=radial(spline(pts),c)
        def top(x,y):
            dx,dy=x-c[0],y-c[1]; th=math.atan2(dy,dx); rho=min(1,math.hypot(dx,dy)/max(1e-3,rf(th)))
            return H*0.42+H*0.58*max(0.0,1-rho**2.6)**(1.6/2.6)+ex(rho,th,x,y)
        def add(o): o.rotation_euler=pl.rotation_euler; o.location.z=pl.location.z; kids.append(o)
        if veins:                                       # thin fibrous veins fanning out from the heart
            for j in range(9):
                off=(j-4)/4*0.78+rng.uniform(-.05,.05); line=[]
                for q in range(12):
                    t=0.14+(0.82-0.12*abs(off))*q/11; x=t*L; y=off*W*math.sin(min(1,t)*math.pi*0.62)
                    dx,dy=x-c[0],y-c[1]; k_=math.hypot(dx,dy)/max(1e-3,rf(math.atan2(dy,dx)))
                    if k_>0.82 and t>0.3: x=c[0]+dx*0.82/k_; y=c[1]+dy*0.82/k_
                    line.append((x,y,top(x,y)-0.07))
                add(tube(veins,line,[0.035+0.035*math.sin(math.pi*q/11) for q in range(12)],m=6))
        if rim:
            pr=[]
            for i in range(70):
                th=2*math.pi*i/70; r=rf(th)*0.95; pr.append((c[0]+r*math.cos(th),c[1]+r*math.sin(th),top(c[0]+r*math.cos(th),c[1]+r*math.sin(th))-0.05))
            add(tube(rim,pr,[0.13]*70,m=6,closed=True))
    br=ball_r or R*0.30
    kids.append(ball(ctr2 or centre,br,(0,0,H*0.62),sz=0.55))
    if ctr2 is None and petals==5 and not facet:
        ga=2.39996
        for i in range(34):
            r=br*1.0*math.sqrt((i+.5)/34); t=i*ga
            kids.append(ball(centre,br*0.2,(r*math.cos(t),r*math.sin(t),H*0.62+br*0.55*math.sqrt(max(0,1-(r/br)**2*0.8))),sub=2))
    return group(kids,'flower')

def _petal_sheet(mat, a, r0, r1, z0, z1, width, thick, curl, seed):
    """cupped petal wrapping around the axis: angular span 'width', rises from (r0,z0) to (r1,z1)"""
    nu,nv=18,10; V=[]
    def P(u,v,off):
        ang=a+(u-0.5)*width
        sh=1-abs(2*u-1)**2.6                      # rounded top edge
        top=v*(0.55+0.45*sh)
        r=r0+(r1-r0)*(top**0.8)+curl*max(0,top-0.7)/0.3*sh+0.12*noise.noise(Vector((u*3,v*3,seed)))
        z=z0+(z1-z0)*math.sin(top*math.pi/2)-max(0,top-0.82)*curl*1.6*sh
        th=thick*(0.55+0.45*math.sin(min(1,v*1.02)*math.pi)**0.5)*(0.5+0.5*sh)
        rr=r+off*th/2
        return (rr*math.cos(ang),rr*math.sin(ang),z+(off*th*0.18))
    for off in (1,-1):
        for i in range(nu+1):
            for j in range(nv+1):
                V.append(P(i/nu,j/nv,off))
    n=(nu+1)*(nv+1); idx=lambda s,i,j:s*n+i*(nv+1)+j
    F=[]
    for s in (0,1):
        for i in range(nu):
            for j in range(nv):
                F.append((idx(s,i,j),idx(s,i+1,j),idx(s,i+1,j+1),idx(s,i,j+1)))
    for i in range(nu):
        for j in (0,nv): F.append((idx(0,i,j),idx(1,i,j),idx(1,i+1,j),idx(0,i+1,j)))
    for j in range(nv):
        for i in (0,nu): F.append((idx(0,i,j),idx(0,i,j+1),idx(1,i,j+1),idx(1,i,j)))
    o=obj('petal',V,F,mat)
    md=o.modifiers.new('sub','SUBSURF'); md.levels=1; md.render_levels=1
    return o

def rose(mat, size=13.0, seed=0, thick=1.0, rimm=None):
    """moulded rose: tight spiral bud and 3 rings of overlapping cupped petals on a domed back. built at R=6.5"""
    rng=random.Random(seed); kids=[]
    rings=[ # count, r_base, r_top, z_base, z_top, span, curl, thick
        (5,3.9,6.2,0.4,2.9,1.38,0.75,1.15),
        (4,2.9,4.8,0.8,4.2,1.85,0.55,1.0),
        (4,2.0,3.3,1.2,5.0,1.9,0.35,0.85),
        (3,1.1,2.1,1.6,5.6,2.4,0.2,0.75),
        (2,0.35,1.05,2.0,5.8,3.4,0.05,0.7)]
    a=rng.random()*6.28
    for cnt,r0,r1,z0,z1,span,curl,th in rings:
        a+=2.39996
        for k in range(cnt):
            aa=a+2*math.pi*k/cnt+rng.uniform(-.18,.18)
            grow=1+0.09*(k/cnt-0.5)             # spiral: each petal a little further out
            kids.append(_petal_sheet(mat,aa,r0*grow*rng.uniform(.96,1.04),r1*grow*rng.uniform(.93,1.07),z0+k*0.12,z1*rng.uniform(.9,1.08),span,th*thick,curl,rng.random()*9))
            if rimm:
                pl=kids[-1]; vs=pl.data.vertices
                top=sorted([v.co for v in vs if v.co.z>z0+(z1-z0)*0.62], key=lambda c:(math.atan2(c.y,c.x)-aa+math.pi)%(2*math.pi))
                pts=[]
                for q in range(14):
                    u=q/13; ang=aa+(u-0.5)*span*0.96; near=[c for c in top if abs(((math.atan2(c.y,c.x)-ang+math.pi)%(2*math.pi))-math.pi)<span/16]
                    if near: c=max(near,key=lambda c:c.z+math.hypot(c.x,c.y)*0.8); pts.append((c.x,c.y,c.z))
                if len(pts)>4: kids.append(tube(rimm,pts,[0.2]*len(pts),m=6))
    def base_ex(rho,th,x,y): return 0
    kids.append(slab('rbase',mat,lambda t:5.0*(1+0.03*math.sin(5*t)),2.2,edge=0.4,extra=None,nt=64,nr=12))
    kids.append(ball(mat,0.75,(0,0,3.6),sz=1.7,sub=2))
    g=group(kids,'rose'); g.scale=(size/13.4,size/13.4,size/13.4*0.95); return g

def small_butterfly(mat, body, size=14.0, seed=0):
    rng=random.Random(seed); kids=[]
    up=[(0.4,0.3),(2.0,4.2),(5.0,6.0),(7.0,5.0),(6.4,2.0),(4.2,0.4)]
    lo=[(0.4,-0.2),(3.6,-0.2),(5.4,-2.6),(4.4,-5.2),(2.2,-5.0),(0.6,-2.2)]
    for sx in (-1,1):
        for pts,c,H in ((up,(3.9,3.0),2.0),(lo,(2.9,-2.5),1.7)):
            pp=[(sx*x,y) for x,y in pts]; cc=(sx*c[0],c[1])
            def ex(rho,th,x,y):
                a=math.atan2(y, abs(x)+0.1)
                return (abs(math.sin(a*7))**0.45-0.65)*1.25*(1-rho**8)*min(1,math.hypot(x,y)/2) + 0.55*math.exp(-((rho-0.86)/0.08)**2)
            kids.append(slab('wing',mat,radial(spline(pp),cc),H,cc,edge=0.4,p=3,extra=ex,nt=128,nr=18))
            rf=radial(spline(pp),cc)
            for i in range(9):
                t=i/9*6.283; q=(cc[0]+rf(t)*0.62*math.cos(t),cc[1]+rf(t)*0.62*math.sin(t))
                if math.hypot(*q)>2: kids.append(ball(mat,0.36,(q[0],q[1],H*0.82),sub=2))
    for i,y in enumerate((1.8,0.4,-1.0,-2.3,-3.4)):
        kids.append(ball(body,0.85-0.09*i,(0,y,1.9),sub=2))
    kids.append(ball(body,0.8,(0,3.2,1.9),sub=2))
    for sx in (-1,1):
        for i in range(5): kids.append(ball(body,0.26+0.12*(i==4),(sx*(0.5+i*0.42),3.8+i*0.62,1.8),sub=1))
    kids+=disc_flakes(10,2.6,0.3,1.0,rng)
    g=group(kids,'sbutterfly'); g.scale=(size/14.0,)*3; return g

def shell(mat, size=8.0, seed=0):
    rng=random.Random(seed); R=size/2
    pts=[(-0.32,-1.0),(0.32,-1.0),(0.45,-0.7),(0.95,-0.2),(1.02,0.35),(0.72,0.82),(0.28,1.03),(-0.28,1.03),(-0.72,0.82),(-1.02,0.35),(-0.95,-0.2),(-0.45,-0.7)]
    pts=[(x*R,y*R) for x,y in pts]
    def ex(rho,th,x,y):
        a=math.atan2(x,y+R*1.15)
        return (abs(math.cos(a*8.6))**0.5-0.65)*R*0.28*(1-rho**8)*min(1,(y+R)/R+0.2)
    o=slab('shell',mat,radial(spline(pts),(0,0)),R*0.85,edge=0.3,p=2.2,extra=ex,nt=180,nr=20)
    return group([o]+disc_flakes(26,R*0.7,0.3,R*0.35,rng,(0.2,0.55)),'shell')

def heart(mat, size=8.0, seed=0, glitter=0, faceted=False):
    rng=random.Random(seed); R=size/2
    pts=[]
    for i in range(48):
        t=2*math.pi*i/48
        pts.append((R*math.sin(t)**3*1.02, R*(13*math.cos(t)-5*math.cos(2*t)-2*math.cos(3*t)-math.cos(4*t))/16+R*0.1))
    o=slab('heart',mat,radial(pts,(0,0)),R*0.95,edge=0.2,p=1.9,nt=20 if faceted else 96,nr=4 if faceted else 18,smooth=not faceted)
    return group([o]+(disc_flakes(glitter,R*0.65,0.3,R*0.55,rng,(0.25,0.7)) if glitter else []),'heart')

def gem(mat, size=6.0, seed=0, sides=8, kind='cone'):
    """faceted: cone rhinestone, bicone crystal bead, or round crystal bead"""
    R=size/2; V=[]; F=[]
    if kind=='bead':
        bm=bmesh.new(); bmesh.ops.create_icosphere(bm,subdivisions=2,radius=R)
        for v in bm.verts: v.co.z=(v.co.z+R)*0.85
        me=bpy.data.meshes.new('bead'); bm.to_mesh(me); bm.free(); me.materials.append(mat)
        o=bpy.data.objects.new('bead',me); bpy.context.collection.objects.link(o); return group([o],'gem')
    if kind=='cone': levels=[(0.75,0.0,0),(1.0,0.22*R,0),(0.62,0.62*R,0.5),(0.02,1.05*R,0)]
    else: levels=[(0.05,0,0),(0.72,0.28*R,0.5),(1.0,0.62*R,0),(0.72,0.96*R,0.5),(0.3,1.2*R,0)]
    for rr,z,off in levels:
        for i in range(sides):
            a=2*math.pi*(i+off)/sides; V.append((R*rr*math.cos(a),R*rr*math.sin(a),z))
    n=sides
    for l in range(len(levels)-1):
        for i in range(n):
            a,b,c,d=l*n+i,l*n+(i+1)%n,(l+1)*n+(i+1)%n,(l+1)*n+i
            F+=[(a,b,c),(a,c,d)]
    F.append(tuple(range(n))[::-1]); F.append(tuple(range((len(levels)-1)*n,len(levels)*n)))
    return group([obj('gem',V,F,mat,smooth=False)],'gem')

def star(mat, size=7.0, seed=0, arms=5, soft=0.0):
    rng=random.Random(seed); R=size/2
    pts=[]
    for i in range(arms*2):
        a=math.pi*i/arms; r=R*(1.08 if i%2==0 else 0.48+soft); pts.append((r*math.cos(a),r*math.sin(a)))
    pts=spline(pts,6)
    def ex(rho,th,x,y):
        return 0.45*max(0,math.cos(th*arms))**12*(1-rho**6)
    o=slab('star',mat,radial(pts,(0,0)),R*0.7,edge=0.25,p=1.7,extra=ex,nt=80,nr=14)
    kids=[o]
    if soft>0:  # starfish: bead spine along the arms
        for i in range(arms):
            a=2*math.pi*i/arms
            for k in range(1,4):
                r=R*0.24*k; kids.append(ball(mat,R*0.11*(1.15-k*0.15),(r*math.cos(a),r*math.sin(a),R*0.7*(1-0.18*k)+0.25),sub=2))
    return group(kids+disc_flakes(14,R*0.35,0.2,R*0.25,rng,(0.2,0.6)),'star')

def cabochon(mat, size=7.0, seed=0, foil=40, oval=1.0):
    rng=random.Random(seed); R=size/2
    o=slab('cab',mat,lambda t:R*(1+0.0*t),R*0.9,edge=0.12,p=2.0,nt=64,nr=18)
    g=group([o]+disc_flakes(foil,R*0.78,0.15,R*0.3,rng,(0.4,1.0)),'cab'); g.scale.y=oval; return g

def ring_cab(mat, bead, size=10.0, seed=0, n=16):
    R=size/2; g=cabochon(mat,size*0.68,seed,foil=28)
    for i in range(n):
        a=2*math.pi*i/n
        b=ball(bead,R*0.17,(R*0.82*math.cos(a),R*0.82*math.sin(a),R*0.2),sub=2); b.parent=g
    t=torus(bead,R*0.82,R*0.1,(0,0,0.25)); t.parent=g; return g

def pearl(mat, size=4.0, seed=0):
    return group([ball(mat,size/2,(0,0,size*0.42),sz=0.92)],'pearl')

def bubble(mat, size=3.5, seed=0):
    return group([ball(mat,size/2,(0,0,size*0.45))],'bubble')

# ---------------------------------------------------------------- v7 moulded rose (one closed cast piece)
def moulded_rose(mat, size=13.0, seed=0, heart=False, rimm=None, depth=1.0):
    """10-12 thick petals with rolled lips in an asymmetric spiral, one solid (no internal faces = clear resin stays clear).
    heart: heart-notched outer petals (porcelain). built at R=6.5"""
    rng=random.Random(seed)
    petals=[]  # (angle, half span, lip radius, lip height, floor height, notch, lip thickness)
    a=rng.random()*6.28
    # outer ring -> heart of the spiral
    for cnt,R,h,span,notch,ecc in ((5,6.35,2.6,0.74,0.11,0.0),(3,4.9,3.9,1.08,0.07,0.55),(2,3.45,4.8,1.45,0.0,0.7),(1,2.1,5.5,2.3,0.0,0.8)):
        a+=1.9
        for k in range(cnt):
            aa=a+2*math.pi*k/cnt+rng.uniform(-.2,.2)
            petals.append((aa,span*rng.uniform(.9,1.12),R*rng.uniform(.9,1.05)*(1+0.07*(k/cnt-.5)),h*(0.8+0.4*k/max(1,cnt-1) if cnt>1 else 1)*rng.uniform(.94,1.06),notch if heart else notch*0.3,ecc))
            if cnt==1: petals.append((aa+2.7,1.9,1.35,5.6,0,0.2))
    nr,nt=84,240
    def height(r,th):
        z=0.55+1.35*math.sqrt(max(0,1-(r/6.5)**2))          # domed base
        for i,(aa,half,R,h,notch,ecc) in enumerate(petals):
            d=((th-aa+math.pi)%(2*math.pi)-math.pi)/half
            if abs(d)>=1.0: continue
            win=max(0.0,1-abs(d)**6)**0.5
            Re=R*(1-0.22*abs(d)**3 - notch*math.exp(-(d/0.16)**2) + 0.035*math.sin(d*5+i)) *(1+ecc*0.12*d)
            u=r/Re
            if u<=1.0:
                floor=h*(0.16 if heart else 0.22)
                zz=floor+(h-floor)*u**2.6                       # cupped inner face
                zz+=0.42*math.exp(-((u-0.9)/0.085)**2)           # rolled lip
                zz-=0.14*math.exp(-((d*half*r-0.0)/0.22)**2)*u   # centre crease
            else:
                zz=(h+0.1)*max(0.0,1-((r-Re)/0.62)**2)**0.5      # round outer side of the lip
            zz*=0.35+0.65*win
            if r<=Re+0.62: z=max(z,zz)
        return z
    Rmax=[]
    for i in range(nt):
        th=2*math.pi*i/nt; best=5.6
        for (aa,half,R,h,notch,ecc) in petals[:5]:
            d=((th-aa+math.pi)%(2*math.pi)-math.pi)/half
            if abs(d)<1.0: best=max(best,R*(1-0.16*d*d-notch*math.exp(-(d/0.16)**2))*(1+ecc*0.12*d)+0.5)
        Rmax.append(best)
    V=[(0,0,height(0,0)*depth)]; rows=[]
    for k in range(1,nr+1):
        row=[]
        for i in range(nt):
            th=2*math.pi*i/nt; r=Rmax[i]*k/nr
            z=height(r,th)*depth
            if k==nr: z=0.4
            row.append(len(V)); V.append((r*math.cos(th),r*math.sin(th),z))
        rows.append(row)
    for rho,z in ((0.93,0.0),(0.5,0.0)):
        row=[]
        for i in range(nt):
            th=2*math.pi*i/nt; row.append(len(V)); V.append((Rmax[i]*rho*math.cos(th),Rmax[i]*rho*math.sin(th),z))
        rows.append(row)
    bc=len(V); V.append((0,0,0))
    F=[(0,rows[0][i],rows[0][(i+1)%nt]) for i in range(nt)]
    for p,q in zip(rows,rows[1:]):
        for i in range(nt): F.append((p[i],q[i],q[(i+1)%nt],p[(i+1)%nt]))
    F+=[(bc,rows[-1][(i+1)%nt],rows[-1][i]) for i in range(nt)]
    o=obj('mrose',V,F,mat)
    md=o.modifiers.new('cs','CORRECTIVE_SMOOTH'); md.factor=0.5; md.iterations=3; md.use_only_smooth=True
    kids=[o]
    if rimm:                                              # fine bright rim along each petal lip
        for (aa,half,R,h,notch,ecc) in petals:
            pts=[]
            for q in range(22):
                d=-0.8+1.6*q/21; th=aa+d*half
                Re=R*(1-0.16*d*d-notch*math.exp(-(d/0.16)**2)+0.035*math.sin(d*5))*(1+ecc*0.12*d)
                r=Re*0.93; pts.append((r*math.cos(th),r*math.sin(th),height(r,th)*depth-0.02))
            kids.append(tube(rimm,pts,[0.05+0.09*math.sin(math.pi*q/21) for q in range(22)],m=6))
    g=group(kids,'rose'); g.scale=(size/13.4,size/13.4,size/13.4*0.95); return g

def cast(tint, seed=0, milk=0.0, glow=0.09, ab=0.0, rough=0.035):
    """clear cast resin: glass + a faint inner glow (bright cores instead of grey), optional milkiness"""
    key=('c',tint,seed,milk,glow,ab,rough)
    if key in _M: return _M[key]
    m,nt,out=_nodes('cast')
    p=_n(nt,'ShaderNodeBsdfPrincipled',Roughness=rough,IOR=1.47)
    p.inputs['Base Color'].default_value=(*tint,1)
    p.inputs['Transmission Weight'].default_value=1.0-milk
    lw=_n(nt,'ShaderNodeLayerWeight',Blend=0.4)
    mr=_n(nt,'ShaderNodeMapRange'); mr.inputs['To Min'].default_value=glow*1.7; mr.inputs['To Max'].default_value=glow*0.25
    nt.links.new(lw.outputs['Facing'],mr.inputs['Value'])
    p.inputs['Emission Color'].default_value=(*[c*0.55+0.45 for c in tint],1)
    nt.links.new(mr.outputs[0],p.inputs['Emission Strength'])
    s=p.outputs[0]
    if ab>0:
        p.inputs['Thin Film Thickness'].default_value=330+(seed*53)%260
        s=_ab(nt,s,ab,seed)
    _shadow(nt,out,s,(0.8,0.82,0.83))
    _M[key]=m; return m

def rib_shell(size=9.0, seed=0, ribs=11):
    """clear shell whose ribs are tinted like the ref: pink / peach / lemon / mint / aqua"""
    cols=[(0.98,0.56,0.62),(0.99,0.76,0.52),(0.98,0.95,0.66),(0.62,0.93,0.80),(0.50,0.80,0.97),(0.78,0.66,0.96)]
    m,nt,out=_nodes('ribshell')
    at=nt.nodes.new('ShaderNodeAttribute'); at.attribute_name='rib'
    p=_n(nt,'ShaderNodeBsdfPrincipled',Roughness=0.04,IOR=1.49)
    p.inputs['Transmission Weight'].default_value=0.85; p.inputs['Thin Film Thickness'].default_value=420
    nt.links.new(at.outputs['Color'],p.inputs['Base Color']); nt.links.new(at.outputs['Color'],p.inputs['Emission Color'])
    p.inputs['Emission Strength'].default_value=0.12
    _shadow(nt,out,p.outputs[0],(0.8,0.8,0.82))
    g=shell(m,size,seed)
    R=size/2
    for o in g.children:
        if not o.name.startswith('shell'): continue
        ca=o.data.color_attributes.new('rib','FLOAT_COLOR','POINT')
        for k,v in enumerate(o.data.vertices):
            a=math.atan2(v.co.x,v.co.y+R*1.15); f=abs(math.cos(a*8.6)); band=int(math.floor((a*8.6)/math.pi+0.5))
            c=cols[band%len(cols)]; w=min(1,f**0.6*1.1)
            w=min(1,f**2.5*1.2)
            ca.data[k].color=(*[0.97+(x*x-0.97)*w for x in c],1)
    return g

def opal(size=8.0, seed=0):
    """opal dome: milky body with small patches of play-of-colour, pearl bead frame"""
    m,nt,out=_nodes('opal')
    geo=nt.nodes.new('ShaderNodeNewGeometry')
    vo=_n(nt,'ShaderNodeTexVoronoi',Scale=1.15); nt.links.new(geo.outputs['Position'],vo.inputs['Vector'])
    sep=nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(vo.outputs['Color'],sep.inputs[0])
    rp=nt.nodes.new('ShaderNodeValToRGB'); r=rp.color_ramp
    cols=[(0,(.55,.85,1)),(0.2,(.92,.95,.96)),(0.4,(.45,1,.72)),(0.55,(.93,.94,.95)),(0.7,(1,.62,.78)),(0.82,(.9,.93,.98)),(0.9,(1,.86,.45)),(1,(.6,.62,1))]
    while len(r.elements)<len(cols): r.elements.new(0.5)
    for e,(q,c) in zip(r.elements,cols): e.position=q; e.color=(*c,1)
    nt.links.new(sep.outputs[0],rp.inputs[0])
    p=_n(nt,'ShaderNodeBsdfPrincipled',Roughness=0.03,IOR=1.45)
    p.inputs['Transmission Weight'].default_value=0.35; p.inputs['Coat Weight'].default_value=1.0
    nt.links.new(rp.outputs[0],p.inputs['Base Color']); nt.links.new(rp.outputs[0],p.inputs['Emission Color'])
    p.inputs['Emission Strength'].default_value=0.16
    nt.links.new(p.outputs[0],out.inputs['Surface'])
    R=size/2
    o=slab('opal',m,lambda t:R*0.84,R*1.0,edge=0.12,p=2.0,nt=64,nr=20)
    bead=solid((0.86,0.89,0.92),rough=0.1,film=400,metal=0.3)
    kids=[o]+[ball(bead,R*0.14,(R*0.94*math.cos(i/22*6.283),R*0.94*math.sin(i/22*6.283),R*0.16),sub=2) for i in range(22)]
    return group(kids,'opalcab')
