from pathlib import Path
from PIL import Image
d=Path(r'C:/Users/Administrator/wave-mocks/ideas-round-3/canvas/favoritas-esquecidas/')
for lang in ['pt-BR','en']:
 for theme in ['light','dark']:
  for size in ['1.3','1']:
   k=f'{lang}_{theme}_{size}'
   files=sorted(d.glob(k+'_*.png'))
   print(k,len(files))
   if files:
    out=Image.new('RGB',(3*288,3*624))
    for i,f in enumerate(files):out.paste(Image.open(f).resize((288,624)),(i%3*288,i//3*624))
    out.save(d/(k+'.jpg'), quality=91)
