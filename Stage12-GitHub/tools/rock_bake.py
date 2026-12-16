"""Original weathered stone meshes with per-vertex sky occlusion.
Run from the project root with Blender --background --factory-startup --python tools/rock_bake.py.
"""
import bpy, bmesh, json, math, random
from pathlib import Path
from mathutils import Vector, noise
from mathutils.bvhtree import BVHTree

rng = random.Random(167)
noise.seed_set(721)
bpy.ops.wm.read_factory_settings(use_empty=True)
pack=[]
for index in range(5):
    bm=bmesh.new()
    bmesh.ops.create_icosphere(bm,subdivisions=4 if index>=3 else 3,radius=1.0)
    seed=Vector((index*8.,21.36,45.92))
    for v in bm.verts:
        p=v.co.normalized()
        q=p+seed
        # Rounded planes cut through by beds of harder rock, with rougher broken flanks.
        direction=Vector((q.x*1.24,q.y*1.16,q.z*3.8-q.x*.65))
        a=noise.fractal(q*1.9,.81,2.1,4)
        b=noise.fractal(direction,.9,2.,4)
        f=1+.17*a+.094*b
        v.co=Vector([math.copysign(abs(n)**(.72 if index<3 else .55),n) for n in p])*f
        v.co.z+=.21*v.co.x-.095*v.co.y+.056*math.sin(v.co.z*14+v.co.x*3.2)
        v.co.x+=.14*v.co.z
    bm.normal_update()
    bm.verts.ensure_lookup_table()
    tree=BVHTree.FromBMesh(bm)
    ps=[];ns=[];color=[];tris=[]
    for v in bm.verts:
        count=0
        for j in range(38):
            d=Vector((rng.uniform(-1,1),rng.uniform(-1,1),rng.uniform(-1,1))).normalized()
            if d.dot(v.normal)<0:d=-d
            if tree.ray_cast(v.co+v.normal*.003,d,1.6)[0] is None: count+=1
        tint=(.25+.75*count/38)*(.83+.09*v.co.z+.23*noise.noise(v.co*1.6+seed))
        color.append(round(tint*255))
        for source,out in [(v.co,ps),(v.normal,ns)]:
            out.extend(round(x*1000) for x in (source.x,source.z,-source.y))
    for f in bm.faces:tris.extend(v.index for v in f.verts)
    pack.append(dict(p=ps,n=ns,c=color,i=tris))
    mesh=bpy.data.meshes.new('Scree '+str(index))
    bm.to_mesh(mesh)
    rock=bpy.data.objects.new(mesh.name,mesh)
    bpy.context.collection.objects.link(rock)
    rock.location.x=index*2.85
    bm.free()
Path('.artifacts').mkdir(exist_ok=True)
Path('src/stone.json').write_text(json.dumps(pack,separators=(',',':')))
bpy.ops.wm.save_as_mainfile(filepath=str(Path('.artifacts/stones.blend').absolute()))
print('Baked',len(pack),'rock variations')
