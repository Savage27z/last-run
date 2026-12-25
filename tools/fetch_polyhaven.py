import json,subprocess,os,urllib.request
from concurrent.futures import ThreadPoolExecutor
def J(u): return json.load(urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'last-stop-build'})))
jobs=[]
for m in ['GreenChair_01','wine_bottles_01','vintage_pocket_watch','brass_candleholders','vintage_suitcase','mantel_clock_01','cigarette_case']:
    f=J('https://api.polyhaven.com/files/'+m)['gltf']['1k']['gltf'];d=f'ph/{m}/'
    jobs.append((f['url'],d+m+'.gltf'))
    for k,v in f['include'].items(): jobs.append((v['url'],d+k))
for t,r in dict(rosewood_veneer1='1k',wood_table_worn='2k',velour_velvet='1k',floral_jacquard='1k',dirty_carpet='1k',dark_wooden_planks='1k').items():
    f=J('https://api.polyhaven.com/files/'+t); print(t,[k for k in f if k not in('blend','gltf','mtlx')])
    for k in ['Diffuse','nor_gl','arm']:
        if k in f: jobs.append((f[k][r]['jpg']['url'],f'ph/tex/{t}_{k}.jpg'))
for h in ['warm_restaurant_night','satara_night_no_lamps']:
    f=J('https://api.polyhaven.com/files/'+h)['hdri']['1k']['hdr'];jobs.append((f['url'],f'ph/hdri/{h}_1k.hdr'))
def g(j):
    os.makedirs(os.path.dirname(j[1]),exist_ok=True);subprocess.run(['curl','-s','-A','last-stop-build','-o',j[1],j[0]])
list(ThreadPoolExecutor(8).map(g,jobs))
for m in ['GreenChair_01','wine_bottles_01','vintage_pocket_watch','brass_candleholders','vintage_suitcase','mantel_clock_01','cigarette_case']:
    g=json.load(open(f'ph/{m}/{m}.gltf'))
    print(m,[ (n['name'],[round(x,2) for x in n.get('translation',[])]) for n in g['nodes']], sum(g['accessors'][p['indices']]['count']//3 for me in g['meshes'] for p in me['primitives']), [m2['name'] for m2 in g['materials']])
