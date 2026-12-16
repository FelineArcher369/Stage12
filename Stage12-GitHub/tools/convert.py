from PIL import Image,ImageOps
for tree in ['pine','oak']:
 im=Image.open('.assets/'+tree+'.png').convert('RGBA')
 im=im.crop(im.getbbox())
 print(tree,im.size)
 im.save('public/assets/'+tree+'.webp',quality=90)
for i in range(3):
 im=Image.open(f'.assets/ambient{i}.png').convert('L')
 print(i,im.getextrema())
 im=ImageOps.autocontrast(im,cutoff=1).point(lambda v:150+v*.41)
 im.save(f'public/assets/ambient{i}.webp',quality=90)
