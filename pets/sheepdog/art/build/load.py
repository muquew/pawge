# Reads the DOGWALK dog (Blender Studio, CC BY 4.0) and its separate clip files into plain arrays.
import json,glob,os,numpy as np
from scipy.interpolate import PchipInterpolator
B=os.environ['DOGWALK'].rstrip('/')+'/'      # a folder with the game's assets/char/chocomel and animations/world
CT={5120:'i1',5121:'u1',5122:'<i2',5123:'<u2',5125:'<u4',5126:'<f4'};N={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16};NM={5121:255.,5123:65535.}
class G:
    def __init__(s,f):
        s.j=json.load(open(f));s.b=open(os.path.join(os.path.dirname(f),s.j['buffers'][0]['uri']),'rb').read()
    def read(s,i):
        a=s.j['accessors'][i];v=s.j['bufferViews'][a['bufferView']];d=np.dtype(CT[a['componentType']]);c=N[a['type']];o=v.get('byteOffset',0)+a.get('byteOffset',0);st=v.get('byteStride',0) or d.itemsize*c
        r=np.ndarray((a['count'],c),d,s.b,o,(st,d.itemsize)).copy();return r.astype('f4')/NM[a['componentType']] if a.get('normalized') else r
model=G(B+'assets/char/chocomel/Chocomel.gltf');J=model.j;NAMES=[n.get('name') for n in J['nodes']];IX={n:i for i,n in enumerate(NAMES)}
PAR=[-1]*len(NAMES)
for i,n in enumerate(J['nodes']):
    for c in n.get('children',[]):PAR[c]=i
ORD=[];
def _w(i):
    ORD.append(i)
    for c in J['nodes'][i].get('children',[]):_w(c)
for i in range(len(NAMES)):
    if PAR[i]<0:_w(i)
def qm(q):
    q=q/np.linalg.norm(q,axis=-1,keepdims=True);x,y,z,w=np.moveaxis(q,-1,0);return np.stack([1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w),2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w),2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)],-1).reshape(q.shape[:-1]+(3,3))
def trs(t,r,s):
    M=np.zeros(t.shape[:-1]+(4,4));M[...,:3,:3]=qm(r)*s[...,None,:];M[...,:3,3]=t;M[...,3,3]=1;return M
REST=[(np.array(n.get('translation',(0,0,0)),float),np.array(n.get('rotation',(0,0,0,1)),float),np.array(n.get('scale',(1,1,1)),float)) for n in J['nodes']]
FILES={os.path.basename(f)[:-5]:f for f in glob.glob(B+'animations/**/*chocomel*.gltf',recursive=True)}
FPS=24          # the clips are drawn like puppet film: a new pose every second picture, held until the next one
# where a clip snaps from one pose to a quite different one: the poses between these pictures are left out, so it gets there in that time
SNAPS={'ACTN-chocomel-wake_up':[(46,55)]}
def between(f,v,tt,period):
    """a smooth way from pose to pose (f: pictures on which a new one begins) instead of holding each; round and round if it is a loop"""
    if len(f)<2:return np.tile(v[0],(len(tt),1))
    if period:f=np.r_[f[-3:]-period,f,f[:3]+period];v=np.r_[v[-3:],v,v[:3]]
    f,k=np.unique(f,return_index=True);return PchipInterpolator(f,v[k])(tt.clip(f[0],f[-1]))
def clip(name,fps=30):
    """world matrices of every node, per picture; the last picture of a loop is its first again"""
    g=G(FILES[name]);a=g.j['animations'][0];T=max(g.read(s['input']).max() for s in a['samplers']);N=int(round(T*FPS));raw={}
    for c in a['channels']:
        i=IX.get(g.j['nodes'][c['target']['node']]['name'])
        if i is None:continue
        s=a['samplers'][c['sampler']];x=np.round(g.read(s['input'])[:,0]*FPS).astype(int);v=g.read(s['output']).astype(float);assert s['interpolation']=='STEP'
        raw[i,c['target']['path']]=v[(np.searchsorted(x,np.arange(N+1),'right')-1).clip(0)]
    every=np.concatenate(list(raw.values()),1);step=np.abs(np.diff(every,axis=0)).sum(1).mean() if N else 0
    period=0 if not name.startswith('LOOP') else N if np.abs(every[N]-every[0]).sum()<.02*step else N+1
    end=period or N;n=int(round(end/FPS*fps));tt=np.linspace(0,end,n+1);ch={};gone=[k for a,b in SNAPS.get(name,()) for k in range(a+1,b)]
    for (i,path),v in raw.items():
        # its own new poses. One held longer than four pictures is meant to be held: it only starts moving two pictures before the next
        move=np.abs(np.diff(v,axis=0)).sum(1);new=[0]+[k+1 for k in range(N) if move[k]>1e-5 and k+1<end];f=[]
        for k,nx in zip(new,new[1:]+[end]):f+=[k]+([nx-2] if nx-k>4 else [])
        f=np.array([k for k in f if k not in gone]+[k for ab in SNAPS.get(name,()) for k in ab]+[end]*(not period));f=np.unique(f)
        if path=='rotation':
            v=v.copy()
            for k in range(1,len(v)):
                if v[k]@v[k-1]<0:v[k]=-v[k]
            if period and v[f[-1]]@v[0]<0:raise SystemExit(f'{name}: {NAMES[i]} turns all the way round')
        ch[i,path]=between(f,v[f],tt,period)
    W=np.zeros((len(NAMES),n+1,4,4))
    for i in ORD:
        t,r,s=REST[i];L=trs(ch.get((i,'translation'),np.tile(t,(n+1,1))),ch.get((i,'rotation'),np.tile(r,(n+1,1))),ch.get((i,'scale'),np.tile(s,(n+1,1))));W[i]=L if PAR[i]<0 else W[PAR[i]]@L
    return n/fps,W
