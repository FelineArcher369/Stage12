"""Download CC0 Poly Haven source files, verify and compress runtime maps."""
import hashlib,json,subprocess,concurrent.futures as cf
from pathlib import Path
from PIL import Image
out=Path('public/assets')
def get(url):
 return subprocess.check_output(['curl','--retry','2','-fsSL',url])
def save(d,p):
 p.parent.mkdir(exist_ok=True,parents=True)
 if not p.exists(): p.write_bytes(get(d['url']))
 assert hashlib.md5(p.read_bytes()).hexdigest()==d['md5'],p
 return p
def load(name):
 a=json.loads(get('https://api.polyhaven.com/files/'+name))
 root=Path('.assets')/name
 if 'hdri' in a:
  p=save(a['tonemapped'],root/'sky.jpg')
  Image.MAX_IMAGE_PIXELS=None
  im=Image.open(p); im.thumbnail((4096,2048));im.save(out/'sky.webp',quality=89)
 elif 'Diffuse' in a and not name.startswith('tree_'):
  for key,suffix in [('Diffuse',''),('nor_gl','-n')]:
   p=save(a[key]['1k']['jpg'],root/(key+'.jpg'))
   Image.open(p).save(out/(name+suffix+'.webp'),quality=85)
 else:
  model=a['gltf']['1k']['gltf']
  save(model,root/'tree.gltf')
  for path,d in model['include'].items(): save(d,root/path)
 print(name,flush=True)
with cf.ThreadPoolExecutor(max_workers=5) as pool:
 jobs=[pool.submit(load,n) for n in ['pine_tree_01','tree_small_02','worn_asphalt','coast_sand_03','gravelly_sand','forrest_ground_01','rocky_terrain_02','kloofendal_48d_partly_cloudy_puresky']]
 for j in cf.as_completed(jobs):
  if j.exception(): print(j.exception(),flush=True)
