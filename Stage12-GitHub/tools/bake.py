"""Bake tree impostors with Cycles and static ambient light for roadside strips."""
import bpy as b, math,os
from mathutils import Vector
def camera(loc,target,scale):
 b.ops.object.camera_add(location=loc)
 c=b.context.object;c.rotation_euler=(Vector(target)-c.location).to_track_quat('-Z','Y').to_euler()
 c.data.type='ORTHO'; c.data.ortho_scale=scale
 scene.camera=c
def start():
 b.ops.wm.read_factory_settings(use_empty=True)
 s=b.context.scene;s.render.engine='CYCLES';s.cycles.samples=10;s.cycles.max_bounces=3;s.cycles.transparent_max_bounces=24
 s.cycles.use_denoising=True;s.render.film_transparent=True
 s.render.resolution_x=s.render.resolution_y=1024;s.render.resolution_percentage=100
 s.world=b.data.worlds.new('Sky');s.world.color=(.65,.76,1.0)
 return s
def render(name):
 scene.render.filepath=os.path.abspath('.assets/'+name+'.png')
 b.ops.render.render(write_still=True)
def cube(x,y,z,w,d,h):
 b.ops.mesh.primitive_cube_add(size=1,location=(x,y,z))
 b.context.object.scale=(w,d,h)
for i,name in enumerate(['pine_tree_01','tree_small_02']):
 scene=start()
 b.ops.import_scene.gltf(filepath=os.path.abspath('.assets/'+name+('/single.gltf' if i==0 else '/tree.gltf')))
 pts=[o.matrix_world@Vector(v) for o in scene.objects if o.type=='MESH' for v in o.bound_box]
 if not pts: continue
 lo=Vector(list(map(min,zip(*pts))));hi=Vector(list(map(max,zip(*pts))))
 center=(lo+hi)*.5; size=max(hi-lo)*1.04
 print('bounds:',name,lo,hi)
 b.ops.object.light_add(type='SUN',rotation=(math.radians(38),math.radians(-22),-.1))
 b.context.object.data.energy=3.2
 camera(center+Vector((0,-size*2,0)),center,size)
 render('pine' if i==0 else 'oak')
for i in range(3):
 scene=start()
 scene.render.resolution_x=256;scene.render.resolution_y=512
 cube(0,0,-.15,60,120,.3)
 for x in [-1,1]:
  for j in range(-3,4):
   y=j*15
   if i==0:cube(x*18,y,6,12,13,12+4*math.sin(j))
   elif i==1:
    for k in range(3):
     b.ops.mesh.primitive_cone_add(vertices=12,radius1=4,depth=14,location=(x*(10+2*k),y+k*4,7))
   elif x<0:cube(-19,y,2,12,14,6+math.sin(j))
 # Overhead orthographic bake of the indirect light reaching the drivable strip.
 camera((0,0,60),(0,0,0),32)
 scene.camera.data.clip_start=59.8
 scene.view_settings.view_transform='Standard'
 render('ambient'+str(i))
