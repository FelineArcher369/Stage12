"""Generate Stage 12's door mirror. Run Blender in background from the game root.
The mirror hinge is the origin. Dimensions are metres, X points away from the car.
"""
import bpy
import json
import math
from pathlib import Path

bpy.ops.wm.read_factory_settings(use_empty=True)
out = {}
parts = []
def power(x, exponent):
    return math.copysign(abs(x) ** exponent, x)

def loft(name, kind, rings, point, resolution=20, close=False, flip=False):
    verts = [point(row, j * math.tau / resolution) for row in rings for j in range(resolution)]
    faces = []
    for i in range(len(rings)-1):
        for j in range(resolution):
            a = i*resolution + j
            b = i*resolution + (j+1)%resolution
            faces.append((a,b,b+resolution,a+resolution))
    if close or name == 'Painted shell':
        faces.append(tuple(reversed(range(resolution))))
    if close or kind == 'glass':
        faces.append(tuple(range(len(verts)-resolution,len(verts))))
    # Map the game frame to Blender's upward Z axis.
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([(x,-z,y) for x,y,z in verts], [], [f[::-1] if flip else f for f in faces])
    mesh.validate()
    mesh.update()
    obj = bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    sub = obj.modifiers.new('Surface','SUBSURF')
    sub.levels = sub.render_levels = 1
    parts.append((obj,kind))

# Rounded trapezoid. The top is wider, with a slight sweep back at the tip.
def pod(row, t):
    scale, depth, dx, dy = row
    u = power(math.cos(t), .513)
    v = power(math.sin(t), .517)
    x = .139 * u * scale * (1+.034*v) + .011*v*scale + dx
    y = .077*v*scale*(1-.063*u)+.003*u*scale+dy
    return .249+.93*x, .084+y, .058+.368*x+depth

loft('Painted shell', 'paint', [
    (.04,-.161,-.033,-.007),(.37,-.155,-.033,-.006),(.71,-.128,-.025,-.005),
    (.92,-.088,-.013,-.002),(.997,-.043,-.002,0),(1,-.021,0,0),
    (1,-.017,0,0),(.981,-.014,0,0),(.945,-.016,0,0)],pod)
loft('Seal and recessed bezel','rubber',[
    (.963,-.025,0,0),(1.002,-.017,0,0),(1.002,-.013,0,0),
    (.999,.001,0,0),(.982,.007,0,0),(.918,.009,0,0),
    (.889,.007,0,0),(.882,-.007,0,0),(.81,-.009,0,0)],pod)
loft('Convex silvered glass','glass',[(.894,-.005,0,0),(.855,-.004,0,0),(.66,-.0006,0,0),
    (.34,.002,0,0),(.024,.003,0,0)],pod)
# A tapered triangular base and an airfoil stalk are separate from the painted cap.
def support(row,t):
    x,y,z,w,h = row
    return x, y+h*power(math.cos(t),.72), z+w*power(math.sin(t),.78)-.42*h*math.cos(t)
loft('Door foot','rubber',[(-.055,-.018,0,.089,.062),(-.01,-.017,0,.091,.066),
    (.02,-.017,0,.086,.064),(.036,-.016,0,.061,.048),(.038,-.015,0,.048,.043)],support,12,True)
loft('Breakaway stem','rubber',[(.015,-.009,0,.054,.034),(.035,-.009,0,.051,.032),
    (.058,-.005,-.008,.044,.022),(.107,-.003,-.028,.038,.019),(.143,.008,-.047,.035,.025),
    (.19,.034,-.059,.037,.032),(.202,.042,-.061,.037,.032)],support,12,True)
loft('Hinge collar','paint',[(.034,-.008,0,.055,.035),(.036,-.008,0,.055,.035),
    (.048,-.006,0,.051,.032),(.049,-.006,0,.05,.031)],support,12)
# Export evaluated subdivision geometry with smooth normals and glass coordinates.
bpy.context.view_layer.update()
deps = bpy.context.evaluated_depsgraph_get()
for distant in [False, True]:
    for obj,kind in parts:
        if distant:
            obj.modifiers['Surface'].show_viewport = False
            bpy.context.view_layer.update()
        evaluated = obj.evaluated_get(deps)
        mesh = evaluated.to_mesh()
        mesh.calc_loop_triangles()
        bucket = out.setdefault(kind+("Far" if distant else ""),dict(p=[],n=[],i=[],uv=[]))
        base=len(bucket['p'])//3
        for v in mesh.vertices:
            x,z,y=v.co
            nx,nz,ny=v.normal
            bucket['p'].extend(round(c*10000) for c in (x,y,-z))
            bucket['n'].extend(round(c*1000) for c in (nx,ny,-nz))
            if kind=='glass':
                bucket['uv'].extend((round(1000*(.5+(x-.249)/.254)), round(1000*(.5+(y-.084)/.143))))
        for tri in mesh.loop_triangles:
            bucket['i'].extend(base+i for i in tri.vertices)
        evaluated.to_mesh_clear()
Path('src/mirror.json').write_text(json.dumps(out,separators=(',',':')))
print('Mirror triangles',sum(len(a['i'])//3 for a in out.values()))
