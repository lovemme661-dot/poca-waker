import bpy, math, sys, numpy as np
from mathutils import Vector
sys.path.insert(0,__import__('os').path.dirname(__import__('os').path.abspath(__file__)))
HERE=__import__('os').path.dirname(__import__('os').path.abspath(__file__))
import parts as P

KEYS={'rest':(0.33,0.37,0.87),'l':(-0.02,0.39,0.92),'r':(0.66,0.36,0.66),'u':(0.30,0.72,0.63),'d':(0.38,0.0,0.92)}
SUN=3.2; DOME=1.1

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    P._M.clear()
    sc=bpy.context.scene; sc.render.engine='CYCLES'
    c=sc.cycles; c.device='CPU'; c.max_bounces=12; c.transmission_bounces=8; c.glossy_bounces=4; c.diffuse_bounces=2; c.use_light_tree=False
    c.transparent_max_bounces=12; c.volume_bounces=0
    c.sample_clamp_indirect=10.0; c.sample_clamp_direct=0; c.blur_glossy=0.8
    c.caustics_reflective=False; c.caustics_refractive=False
    c.use_adaptive_sampling=True; c.adaptive_threshold=0.02; c.adaptive_min_samples=8
    c.use_denoising=True; c.denoiser='OPENIMAGEDENOISE'; c.denoising_input_passes='RGB_ALBEDO_NORMAL'; c.denoising_prefilter='ACCURATE'
    c.seed=7
    sc.render.threads_mode='FIXED'; sc.render.threads=2
    sc.view_settings.view_transform='Raw'
    sc.render.use_persistent_data=True
    world(); sun('rest')
    return sc

def world(strength=DOME):
    """the procedural dome is baked once to two equirect images (cheap lookup = ~2x faster paths)"""
    sc=bpy.context.scene
    w=sc.world or bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True
    nt=w.node_tree; nt.nodes.clear()
    out=nt.nodes.new('ShaderNodeOutputWorld'); bg=nt.nodes.new('ShaderNodeBackground')
    nt.links.new(bg.outputs[0],out.inputs['Surface'])
    if strength<=0:
        bg.inputs['Color'].default_value=(0,0,0,1); w.cycles.sampling_method='NONE'; return
    w.cycles.sampling_method='MANUAL'; w.cycles.sample_map_resolution=512
    lp=nt.nodes.new('ShaderNodeLightPath')
    vis=nt.nodes.new('ShaderNodeMath'); vis.operation='MAXIMUM'
    nt.links.new(lp.outputs['Is Glossy Ray'],vis.inputs[0]); nt.links.new(lp.outputs['Is Transmission Ray'],vis.inputs[1])
    mix=nt.nodes.new('ShaderNodeMix'); mix.data_type='RGBA'; nt.links.new(vis.outputs[0],mix.inputs[0])
    for k,n in enumerate(('a','b')):
        t=nt.nodes.new('ShaderNodeTexEnvironment'); t.image=bpy.data.images.load(f'{HERE}/world_{n}.exr',check_existing=True)
        nt.links.new(t.outputs[0],mix.inputs[6+k])
    nt.links.new(mix.outputs[2],bg.inputs['Color']); bg.inputs['Strength'].default_value=strength

def bake_world():
    for n,visv in (('a',0.0),('b',1.0)):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        sc=bpy.context.scene; sc.render.engine='CYCLES'; sc.cycles.samples=4; sc.cycles.use_denoising=False
        world_nodes(1.0,visv)
        cam=bpy.data.cameras.new('p'); cam.type='PANO'; cam.panorama_type='EQUIRECTANGULAR'
        o=bpy.data.objects.new('p',cam); sc.collection.objects.link(o); sc.camera=o; o.rotation_euler=(math.pi/2,0,-math.pi/2)
        sc.render.resolution_x=2048; sc.render.resolution_y=1024
        sc.view_settings.view_transform='Raw'
        sc.render.image_settings.file_format='OPEN_EXR'; sc.render.image_settings.color_depth='16'
        sc.render.filepath=f'{HERE}/world_{n}.exr'; bpy.ops.render.render(write_still=True)

def world_nodes(strength,visv):
    """high-key dome, a few soft boxes, dark cards so clear parts get edges"""
    sc=bpy.context.scene
    w=sc.world or bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True
    nt=w.node_tree; nt.nodes.clear()
    out=nt.nodes.new('ShaderNodeOutputWorld'); bg=nt.nodes.new('ShaderNodeBackground')
    tc=nt.nodes.new('ShaderNodeTexCoord')
    def const(v):
        n=nt.nodes.new('ShaderNodeValue'); n.outputs[0].default_value=v; return n.outputs[0]
    def math_(op,a,b):
        n=nt.nodes.new('ShaderNodeMath'); n.operation=op
        for i,x in enumerate((a,b)):
            if isinstance(x,(int,float)): n.inputs[i].default_value=x
            else: nt.links.new(x,n.inputs[i])
        return n.outputs[0]
    def spot(d,ang,soft):
        v=Vector(d).normalized()
        dt=nt.nodes.new('ShaderNodeVectorMath'); dt.operation='DOT_PRODUCT'
        nt.links.new(tc.outputs['Generated'],dt.inputs[0]); dt.inputs[1].default_value=v
        mr=nt.nodes.new('ShaderNodeMapRange'); mr.clamp=True; mr.interpolation_type='SMOOTHSTEP'
        mr.inputs['From Min'].default_value=math.cos(math.radians(ang+soft)); mr.inputs['From Max'].default_value=math.cos(math.radians(ang-soft))
        nt.links.new(dt.outputs['Value'],mr.inputs['Value'])
        return mr.outputs[0]
    val=const(1.0)
    for d,ang,soft,mul in (((-1,0.15,0.28),19,6,0.68),((1,-0.35,0.18),21,8,0.71),((0.1,-1,0.45),17,5,0.78),
                           ((-0.45,-0.55,0.7),11,4,0.66),((0,1,0.2),15,5,0.66),((0,0,1),24,12,0.75),((0.7,0.1,0.7),7,3,0.64)):
        val=math_('MULTIPLY',val,math_('SUBTRACT',1.0,math_('MULTIPLY',spot(d,ang,soft),1-mul)))
    vis=const(visv)
    for d,ang,soft,add in (((-0.55,0.6,0.58),12,2,2.4),((0.65,-0.45,0.62),7,1.5,1.8),((-0.75,-0.1,0.66),4,1,2.4),((0.2,0.45,0.87),4,1,1.8)):
        val=math_('ADD',val,math_('MULTIPLY',spot(d,ang,soft),add))
    # small emitters and a strip that only glossy / transmission rays see
    for d,ang,soft,add in (((-0.3,0.25,0.92),3.6,0.6,16),((0.42,0.1,0.9),2.8,0.5,18),((0.05,-0.4,0.92),2.8,0.5,13),((-0.42,-0.22,0.88),2.4,0.5,14),
                           ((0.1,0.72,0.69),4,0.8,9),((0.8,0.45,0.4),6,1.5,6),((-0.14,-0.12,0.98),2.0,0.4,10),((0.2,0.28,0.94),2.0,0.4,12)):
        val=math_('ADD',val,math_('MULTIPLY',math_('MULTIPLY',spot(d,ang,soft),add),vis))
    strip=math_('MULTIPLY',spot((-0.62,0.3,0.72),16,2),spot((-0.3,0.62,0.72),24,3))
    val=math_('ADD',val,math_('MULTIPLY',math_('MULTIPLY',strip,4.0),vis))
    bg.inputs['Color'].default_value=(0.985,0.99,1.0,1)
    nt.links.new(math_('MULTIPLY',val,strength),bg.inputs['Strength'])
    nt.links.new(bg.outputs[0],out.inputs['Surface'])

def sun(pos='rest',strength=SUN):
    o=bpy.data.objects.get('key')
    if not o:
        l=bpy.data.lights.new('key','SUN'); o=bpy.data.objects.new('key',l); bpy.context.collection.objects.link(o)
    o.data.energy=strength; o.data.angle=math.radians(6); o.data.color=(1.0,0.985,0.96)
    d=Vector(KEYS[pos]).normalized()
    o.rotation_euler=d.to_track_quat('Z','Y').to_euler()

def plane(z, sx, sy, col, name):
    m=bpy.data.materials.new(name); m.use_nodes=True
    nt=m.node_tree; nt.nodes.clear()
    out=nt.nodes.new('ShaderNodeOutputMaterial'); d=nt.nodes.new('ShaderNodeBsdfDiffuse'); d.inputs['Color'].default_value=(*col,1)
    nt.links.new(d.outputs[0],out.inputs['Surface'])
    V=[(-sx/2,-sy/2,z),(sx/2,-sy/2,z),(sx/2,sy/2,z),(-sx/2,sy/2,z)]
    return P.obj(name,V,[(0,1,2,3)],m,smooth=False)

def camera(cx,cy,w,h,px_w):
    sc=bpy.context.scene
    cam=bpy.data.cameras.new('cam'); cam.type='ORTHO'
    cam.ortho_scale=max(w,h); cam.clip_end=1000
    o=bpy.data.objects.new('cam',cam); bpy.context.collection.objects.link(o); o.location=(cx,cy,200); sc.camera=o
    sc.render.resolution_x=px_w; sc.render.resolution_y=round(px_w*h/w)
    return o

def render(path, spp, png=False, scale=1.0):
    sc=bpy.context.scene; sc.cycles.samples=spp
    r=sc.render
    if png:
        sc.view_settings.view_transform='Standard'
        r.image_settings.file_format='PNG'; r.image_settings.color_mode='RGB'
    else:
        sc.view_settings.view_transform='Raw'
        r.image_settings.file_format='OPEN_EXR'; r.image_settings.color_mode='RGBA'; r.image_settings.color_depth='16'
    sc.view_settings.exposure=math.log2(scale)
    r.filepath=path
    bpy.ops.render.render(write_still=True)
