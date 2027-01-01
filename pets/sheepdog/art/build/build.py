# DOGWALK's dog "Chocomel" ((CC) Blender Foundation | studio.blender.org, CC BY 4.0) made ready for Pawge's 3D kit.
# Run: DOGWALK=<folder with the game's files> python3 build.py dog.glb && python3 pack.py dog.glb   (numpy, scipy, pillow)
# Changes: one mesh, fewer bones, smaller texture, chosen clips with fewer keys, some clips played backwards to get up or lie down.
import struct,io,sys,os
from load import *
from PIL import Image
from scipy.ndimage import distance_transform_edt
sk=J['skins'][0]['joints'];ib=model.read(J['skins'][0]['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1).astype(float)
# ---- one mesh
Ps,Ns,Us,Js,Ws,Is=[],[],[],[],[],[];o=0
for ni,n in enumerate(J['nodes']):
    if 'mesh' not in n or n['name']=='GEO-chocomel-eyes' and 0:continue
    for p in J['meshes'][n['mesh']]['primitives']:
        a=p['attributes'];v=model.read(a['POSITION']).astype(float);nn=model.read(a['NORMAL']).astype(float);c=len(v)
        if 'JOINTS_0' in a:j=np.array(sk)[model.read(a['JOINTS_0']).astype(int)];w=model.read(a['WEIGHTS_0']).astype(float)
        else:j=np.full((c,4),ni);w=np.tile([1.,0,0,0],(c,1))                       # the nose is a loose part that hangs on the snout: it becomes a bone of its own
        Ps.append(v);Ns.append(nn/np.linalg.norm(nn,axis=1,keepdims=True).clip(1e-9));Us.append(model.read(a['TEXCOORD_0']));Js.append(j);Ws.append(w/w.sum(1,keepdims=True));Is.append(model.read(p['indices'])[:,0]+o);o+=c
V,Nn,UV,Jn,Wt,Ix=map(np.concatenate,(Ps,Ns,Us,Js,Ws,Is));HEAD=IX['head'];Jn[Wt<1e-4]=HEAD;U=sorted({int(x) for x in np.unique(Jn[Wt>=1e-4])}|{HEAD},key=ORD.index);print(len(V),'points',len(Ix)//3,'triangles',len(U),'bones')
up={}
for i in U:
    p=PAR[i]
    while p>=0 and p not in U:p=PAR[p]
    c=[];q=i
    while q>=0:c.append(NAMES[q]);q=PAR[q]
    if p<0 and i!=HEAD and (i==IX['DEF-head'] or any(x in('head','head_master','ear_master.L','ear_master.R') for x in c)):p=HEAD    # everything on the head follows the head
    if i==IX['DEF-head']:p=HEAD
    up[i]=p
bone={i:k for k,i in enumerate(U)};IB=np.stack([ib[sk.index(i)] if i in sk else np.eye(4) for i in U]);U=[HEAD]+[i for i in U if i!=HEAD];bone={i:k for k,i in enumerate(U)};IB=np.stack([ib[sk.index(i)] if i in sk else np.eye(4) for i in U]);Jn=np.vectorize(lambda x:bone.get(int(x),0))(Jn)
# ---- clips: world matrices of the bones
def W(name):T,w=clip(name);return w[U]
idle0=W('LOOP-chocomel-idle')[:,0]
def place(w,at,target):
    """turns and shifts a whole clip on the floor so that frame `at` lies best on the target pose"""
    a=w[:,at,:3,3];b=target[:,:3,3];ac,bc=a.mean(0),b.mean(0);p,q=a-ac,b-bc;th=np.arctan2((p[:,2]*q[:,0]-p[:,0]*q[:,2]).sum(),(p[:,0]*q[:,0]+p[:,2]*q[:,2]).sum());c,s=np.cos(th),np.sin(th);R=np.eye(4);R[0,0]=c;R[0,2]=s;R[2,0]=-s;R[2,2]=c;t=bc-R[:3,:3]@ac;R[0,3],R[2,3]=t[0],t[2]
    r=R@w;print('   placed: turned',round(np.degrees(th)),'deg, rest distance',round(np.linalg.norm(r[:,at,:3,3]-b,axis=1).mean(),3));return r
CL={}
CL['idle']=W('LOOP-chocomel-idle');CL['walk']=W('LOOP-chocomel-walk');CL['trot']=W('LOOP-chocomel-trot');CL['bark']=W('ACTN-chocomel-bark');CL['dig']=W('LOOP-chocomel-dig');CL['lick']=W('SYNC-chocomel-superlick')
CL['sitdown']=W('ACTN-chocomel-sitting_down');CL['sit']=W('LOOP-chocomel-idle_sitting');CL['standup']=CL['sitdown'][:,::-1]
wk=place(W('ACTN-chocomel-wake_up'),-1,idle0);CL['wakeup']=wk;CL['sleep']=place(W('LOOP-chocomel-sleeping'),0,wk[:,0])
if __name__=='__main__' and len(sys.argv)>1:
    for k,w in CL.items():print(k,w.shape[1]/30)
# ---- size: standing pose, feet on the floor
def skin(w):M=w@IB;return np.einsum('vk,vkij,vj->vi',Wt,M[Jn],np.c_[V,np.ones(len(V))])[:,:3]
s0=skin(idle0);print('standing',s0.min(0).round(3),s0.max(0).round(3));H=float(s0[:,1].max())
STEP=int(os.environ.get('STEP','32'));TOL=float(os.environ.get('TOL','2.5'))
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'cut.py')).read())
# ---- write
def mq(m):
    q=np.zeros(m.shape[:-2]+(4,));K=np.zeros(m.shape[:-2]+(4,4));a=lambda i,j:m[...,i,j]
    K[...,0,0]=a(0,0)-a(1,1)-a(2,2);K[...,1,1]=a(1,1)-a(0,0)-a(2,2);K[...,2,2]=a(2,2)-a(0,0)-a(1,1);K[...,3,3]=a(0,0)+a(1,1)+a(2,2)
    K[...,0,1]=K[...,1,0]=a(1,0)+a(0,1);K[...,0,2]=K[...,2,0]=a(0,2)+a(2,0);K[...,1,2]=K[...,2,1]=a(2,1)+a(1,2);K[...,0,3]=K[...,3,0]=a(2,1)-a(1,2);K[...,1,3]=K[...,3,1]=a(0,2)-a(2,0);K[...,2,3]=K[...,3,2]=a(1,0)-a(0,1)
    return np.linalg.eigh(K)[1][...,:,3]
def split(L):
    u,s,vt=np.linalg.svd(L[...,:3,:3]);R=u@vt;neg=np.linalg.det(R)<0;S=np.einsum('...ij,...ij->...j',R,L[...,:3,:3])
    if neg.any():raise SystemExit('mirrored bone')
    q=mq(R)
    for k in range(1,len(q)):
        if q[k]@q[k-1]<0:q[k]=-q[k]
    return L[...,:3,3],q,S
def thin(x,v,tol):
    """keeps only the keys that are needed to stay within tol"""
    keep={0,len(x)-1};st=[(0,len(x)-1)]
    while st:
        a,b=st.pop()
        if b-a<2:continue
        u=(x[a+1:b]-x[a])[:,None]/(x[b]-x[a]);e=np.abs(v[a]*(1-u)+v[b]*u-v[a+1:b]).max(1);k=int(e.argmax())
        if e[k]>tol:keep.add(a+1+k);st+=[(a,a+1+k),(a+1+k,b)]
    return sorted(keep)
out=bytearray();views=[];acc=[]
def put(d):
    while len(out)%4:out.append(0)
    views.append({'buffer':0,'byteOffset':len(out),'byteLength':len(d)});out.extend(d);return len(views)-1
KEYS=bytearray();keyed=[]
def add(a,t,ct=5126,_s=0,**k):
    if k.pop('key',0):                     # all keys of all clips share one stretch of the file
        while len(KEYS)%4:KEYS.append(0)
        d=dict(bufferView=-1,componentType=ct,type=t,count=len(a),**k)
        if len(KEYS):d['byteOffset']=len(KEYS)
        KEYS.extend(a.tobytes());acc.append(d);keyed.append(d);return len(acc)-1
    b=put(a.tobytes())
    if _s:views[b]['byteStride']=_s
    acc.append(dict(bufferView=b,componentType=ct,type=t,count=len(a),**k))
    return len(acc)-1
at=dict(POSITION=add(V.astype('<f4'),'VEC3',min=V.min(0).tolist(),max=V.max(0).tolist()),NORMAL=add(np.c_[(Nn*127).round(),np.zeros(len(Nn))].astype('i1'),'VEC3',5120,normalized=True,_s=4),TEXCOORD_0=add((UV.clip(0,1)*65535).round().astype('<u2'),'VEC2',5123,normalized=True),JOINTS_0=add(Jn.astype('u1'),'VEC4',5121),WEIGHTS_0=add((Wt*255).round().astype('u1'),'VEC4',5121,normalized=True));ix=add(Ix.astype('<u2').reshape(-1,1),'SCALAR',5123)
loc=lambda w,i:np.linalg.inv(w[bone[up[i]]])@w[bone[i]] if up[i]>=0 else w[bone[i]]
nodes=[]
for i in U:
    t,q,s=split(loc(idle0[:,None],i));nodes.append(dict(name=NAMES[i],translation=t[0].tolist(),rotation=q[0].tolist(),scale=s[0].tolist()))
for i in U:
    if up[i]>=0:nodes[bone[up[i]]].setdefault('children',[]).append(bone[i])
roots=[bone[i] for i in U if up[i]<0];nodes.append(dict(name='dog',mesh=0,skin=0));nodes.append(dict(name='root',children=roots));top=[len(nodes)-2,len(nodes)-1]
anims=[];worst=0
for k,(w,fps) in OUT.items():
    n=w.shape[1];x=np.arange(n)/fps;ch=[];sm=[];times={};rw=np.zeros_like(w)
    only=globals().get('LAYER',{}).get(k)
    for i in U:
        if only is not None and i not in only:rw[bone[i]]=w[bone[i]];continue
        t,q,s=split(loc(w,i));rw[bone[i]]=trs(t,q,s) if up[i]<0 else rw[bone[up[i]]]@trs(t,q,s)
        for path,v,tol in(('translation',t,.0012*TOL),('rotation',q,.0035*TOL),('scale',s,.006*TOL)):
            if n>1 and np.ptp(v,axis=0).max()>tol:kp=thin(x,v,tol)
            else:
                kp=[0]
                r=nodes[bone[i]][path]
                if np.abs(v[0]-r).max()<tol:continue
            key=tuple(kp)
            if key not in times:times[key]=add(x[kp].astype('<f4').reshape(-1,1),'SCALAR',key=1,min=[float(x[kp[0]])],max=[float(x[kp[-1]])])
            sm.append(dict(input=times[key],output=add(((v[kp]*32767/STEP).round()*STEP).clip(-32767,32767).astype('<i2'),'VEC4',5122,normalized=True,key=1) if path=='rotation' else add((v[kp]*4096).round().astype('<f4')/np.float32(4096),'VEC3',key=1)));ch.append(dict(sampler=len(sm)-1,target=dict(node=bone[i],path=path)))
    # the clip's full length must survive thinning
    key=(0,n-1)
    if n>1:
        times.setdefault(key,add(x[[0,n-1]].astype('<f4').reshape(-1,1),'SCALAR',min=[0.],max=[float(x[-1])]));sm.append(dict(input=times[key],output=add(np.zeros((2,3),'<f4'),'VEC3')));ch.append(dict(sampler=len(sm)-1,target=dict(node=top[1],path='translation')))
    e=max(np.abs(skin(rw[:,f])-skin(w[:,f])).max() for f in range(0,n,max(1,n//6)));worst=max(worst,e);anims.append(dict(name=k,channels=ch,samplers=sm));print(f'{k:9s}{n/fps:5.2f}s tracks {len(ch)} largest error {e:.4f}')
_b=put(bytes(KEYS))
for d in keyed:d['bufferView']=_b
im=Image.open(B+'assets/char/chocomel/textures/chocomel-albedo.png').convert('RGBA');a=np.array(im);al=np.array(Image.open(B+'assets/char/chocomel/textures/chocomel-albedo-chocomel-alpha.png'))[...,3]
TX=int(os.environ.get('TX','768'))
from scipy.ndimage import binary_erosion
ok=binary_erosion(np.minimum(al,a[...,3])>=250,iterations=3);ii=distance_transform_edt(~ok,return_distances=False,return_indices=True);rgb=a[...,:3][tuple(ii)]
fin=np.dstack([np.array(Image.fromarray(rgb).resize((TX,TX),Image.LANCZOS)),np.array(Image.fromarray(al).resize((TX,TX),Image.BOX))]);f=io.BytesIO();Image.fromarray(fin,'RGBA').quantize(256,method=Image.Quantize.FASTOCTREE,dither=Image.Dither.FLOYDSTEINBERG).save(f,'PNG',optimize=True);print('texture',len(f.getvalue())//1024,'KB')
g=dict(asset=dict(version='2.0',generator='Pawge 3D bench',copyright='(CC) Blender Foundation | studio.blender.org, CC BY 4.0; changed: merged, fewer bones, smaller texture, chosen clips'),scene=0,scenes=[dict(nodes=top)],nodes=nodes,meshes=[dict(name='dog',primitives=[dict(attributes=at,indices=ix,material=0)])],skins=[dict(joints=list(range(len(U))),inverseBindMatrices=add(IB.transpose(0,2,1).reshape(-1,16).astype('<f4'),'MAT4'))],materials=[dict(name='fur',doubleSided=True,alphaMode='MASK',alphaCutoff=.4,pbrMetallicRoughness=dict(baseColorTexture=dict(index=0),metallicFactor=0))],textures=[dict(source=0)],images=[dict(bufferView=put(f.getvalue()),mimeType='image/png')],animations=anims,accessors=acc,bufferViews=views,extensionsUsed=['KHR_mesh_quantization'],extensionsRequired=['KHR_mesh_quantization'])
g['extras']=dict(pawge=dict(version=1,heightUnits=round(H,3),clips=NOTE,outlineWidthPx=EDGE,outlineStyle='silhouette',bands='soft',turnSoftHz=1.5,view=dict(distance=5,above=.30),gaze=dict(node='head',maxYawRad=.02,maxPitchRad=.02,head=dict(node='head',maxYawRad=.62,maxPitchRad=.30)),expressions=FACES,**EXTRA))
g['buffers']=[dict(byteLength=len(out))];js=json.dumps(g,separators=(',',':')).encode();js+=b' '*(-len(js)%4);out+=b'\0'*(-len(out)%4);open(sys.argv[1],'wb').write(struct.pack('<4sII',b'glTF',2,28+len(js)+len(out))+struct.pack('<I4s',len(js),b'JSON')+js+struct.pack('<I4s',len(out),b'BIN\0')+out);print(sys.argv[1],(28+len(js)+len(out))//1024,'KB')
