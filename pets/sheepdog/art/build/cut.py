# Which part of each clip is used, and how the pet plays it. 30 pictures a second.
from scipy.interpolate import PchipInterpolator as Pc
OR=[]
def _v(i):
    if i in OR:return
    if up[i]>=0:_v(up[i])
    OR.append(i)
for i in U:_v(i)
def local(w):return {i:(np.linalg.inv(w[bone[up[i]]])@w[bone[i]] if up[i]>=0 else w[bone[i]].copy()) for i in U}
def world(L):
    w=np.zeros((len(U),)+next(iter(L.values())).shape)
    for i in OR:w[bone[i]]=w[bone[up[i]]]@L[i] if up[i]>=0 else L[i]
    return w
def rot(ax,deg):
    a=np.radians(np.asarray(deg,float));c,s=np.cos(a),np.sin(a);M=np.zeros(a.shape+(4,4));M[...,[0,1,2,3],[0,1,2,3]]=1;i,j=[(1,2),(2,0),(0,1)]['xyz'.index(ax)];M[...,i,i]=c;M[...,j,j]=c;M[...,i,j]=-s;M[...,j,i]=s;return M
def turn(w,names,ax,deg):
    """turns bones (and what hangs on them) about the model's axis through their own joint; deg per frame"""
    for nm in names if isinstance(names,list) else [names]:
        i=IX[nm];sub=[bone[k] for k in U if k==i or i in anc(k)];p=w[bone[i]][...,:3,3].copy();R=rot(ax,np.broadcast_to(deg,p.shape[:-1]));T=np.tile(np.eye(4),p.shape[:-1]+(1,1));Ti=T.copy();T[...,:3,3]=p;Ti[...,:3,3]=-p;w[sub]=(T@R@Ti)@w[sub]
    return w
def anc(k):
    r=[]
    while up[k]>=0:k=up[k];r.append(k)
    return r
def remap(w,ts,src):
    """replays a clip at other speeds: at time ts[i] it shows the source second src[i]"""
    n=round(ts[-1]*30);t=np.arange(n+1)/30;x=Pc(ts,src)(t)*30;a=np.floor(x).astype(int).clip(0,w.shape[1]-2);f=(x-a)[None,:,None,None];return w[:,a]*(1-f)+w[:,a+1]*f
MOUTH=[i for i in U if NAMES[i].split('-')[0] in('tongue','beard','mustache') or NAMES[i]=='DEF-jaw']
treat=W('SYNC-chocomel-treat');SHUT={i:m[0] for i,m in local(treat[:,[118]]).items() if i in MOUTH}
def shut(w):
    L=local(w)
    for i in MOUTH:L[i]=np.tile(SHUT[i],(w.shape[1],1,1))
    return world(L)
def centre(w,span=9):
    """keeps the body over the spot where it stands: takes out where the clip walks or leaps to"""
    j=bone[IX['spine']];d=w[j][:,[0,2],3]-idle0[j][[0,2],3];w=w.copy();w[...,0,3]-=d[:,0];w[...,2,3]-=d[:,1];return w
def floor(w):
    """feet back on the ground line (the page moves the body, not the clip)"""
    w=w.copy()
    for f in range(w.shape[1]):w[:,f,1,3]-=skin(w[:,f])[:,1].min()
    return w
S_=lambda n,per,ph=0:np.sin(2*np.pi*(np.arange(n+1)/n*per+ph))
TAIL=['tail-1','tail-2','tail-3','tail-4','tail-5']
def wag(w,deg,times):
    n=w.shape[1]-1;env=np.ones(n+1)
    for k,b in enumerate(TAIL):w=turn(w,b,'y',S_(n,times,-.09*k)*deg*(.5+.16*k)*env)
    return w
run=W('LOOP-chocomel-run');snug=W('SYNC-chocomel-snuggle')
# standing quietly: slow breaths, the tail barely moving, mouth shut
n=108;calm=shut(np.repeat(idle0[:,None],n+1,1));calm=turn(calm,'chest','x',S_(n,1)*.7);calm=turn(calm,'head','x',S_(n,1,-.12)*1.1);calm=turn(calm,['ear-1-L','ear-1-R'],'x',S_(n,1,-.25)*1.4);calm=wag(calm,5,1)

def join(a,b,k):
    """plays b after a; the last k pictures of a melt into the first k of b"""
    f=(np.arange(k)+.5)/k;f=(f*f*(3-2*f))[None,:,None,None];return np.concatenate([a[:,:-k],a[:,-k:]*(1-f)+b[:,:k]*f,b[:,k:]],1)
def slide(w,at,dz):
    """moves the whole dog along by dz[i] (x,z) at picture at[i], while its paws are off the ground anyway"""
    w=w.copy();x=np.arange(w.shape[1])
    for c,k in((0,0),(2,1)):w[...,c,3]+=Pc(at,[d[k] for d in dz])(x)[None] if len(at)>1 else dz[0][k]
    return w
off=lambda w,f:idle0[bone[IX['hips']]][[0,2],3]-w[bone[IX['hips']],f][[0,2],3]
# glad: mouth open, panting, tail wagging. Two pants and three wags; only the mouth and the tail (face layer)
pant=np.concatenate([CL['idle'][:,:-1],CL['idle']],1);n=pant.shape[1]-1;glad=wag(np.repeat(idle0[:,None],n+1,1),26,3)
L=local(glad);P=local(pant)
for i in MOUTH:L[i]=P[i]
glad=world(L);LAYER={'glad':set(MOUTH)}
OUT={'calm':calm,'glad':glad}
for k in('walk','trot','sit','sitdown','standup','sleep'):OUT[k]=shut(CL[k])
up0=off(wk,78);z0=np.zeros(2)
OUT['rest']=shut(remap(wk,[0,1.9,3.8],[.75,1.5,.75]))
OUT['liedown']=slide(shut(remap(wk,[0,.75,1.15,1.6],[2.45,1.8,1.1,.75])),[0,10,34,48],[up0,up0*.8,z0,z0])
OUT['drowse']=slide(shut(remap(wk,[0,.8,1.15,1.5,2.2],[2.45,1.8,1.1,.6,0])),[0,10,30,66],[up0,up0*.8,z0,z0])
OUT['getup']=slide(shut(remap(wk,[0,.2,.85,1.25],[1.3,1.8,2.35,2.6])),[0,12,30,38],[z0,z0,up0*.8,up0])
OUT['wake']=shut(wk[:,:174]);OUT['bow']=slide(shut(wk[:,78:174]),[0,12,24,95],[up0,up0*.4,z0,z0])
OUT['snuggle']=shut(snug)
wags=wag(np.repeat(idle0[:,None],45,1),28,5);OUT['hello']=join(shut(CL['bark']),shut(wags),8)
sp=centre(treat[:,24:58]);OUT['spin']=join(shut(sp),shut(wag(np.repeat(idle0[:,None],40,1),30,4)),10)
def pitch(w,deg):
    w=w.copy();p=idle0[bone[IX['spine']],:3,3];T=np.eye(4);T[:3,3]=p;Ti=np.eye(4);Ti[:3,3]=-p;return (T@rot('x',deg)@Ti)@w
OUT['jump']=floor(shut(pitch(run[:,2:7],-13)));OUT['fall']=floor(shut(pitch(run[:,7:11],9)));OUT['land']=centre(shut(treat[:,111:137]))
# picked up: hanging by the scruff, legs loose, swaying a little
n=60;h=np.repeat(treat[:,[100]],n+1,1);h=centre(shut(h));h=floor(h);h=turn(h,['DEF_hind_thigh-L','DEF_hind_thigh-R'],'x',S_(n,1)*5);h=turn(h,['DEF_fore_thigh-L','DEF_fore_thigh-R'],'x',S_(n,1,-.2)*6);OUT['dangle']=wag(turn(h,'head','x',S_(n,1,.1)*3),10,1)
n=48;z=np.repeat(calm[:,[0]],n+1,1);z=turn(z,'chest','z',S_(n,1)*3);z=turn(z,'head','y',S_(n,1)*16);OUT['woozy']=turn(z,'head','z',S_(n,1,.25)*12)
for k in('rest','sleep','liedown','drowse','getup','wake','bow','snuggle'):OUT[k]=floor(OUT[k])
OUT={k:(v,30) for k,v in OUT.items()}
loop=('calm','rest','sit','sleep','walk','trot','dangle','woozy')
def C(a,**k):return dict(animation=a,loop=a in loop,**k)
OFFSEAT=['idle','look','walk','run','wave','cheer','stretch','interrupted','dizzy','x-snuggle']
LIE=dict(enter=dict(animation='drowse',after=OFFSEAT),leave=dict(animation='getup',before=OFFSEAT),look=0,mixSec=.45)
SIT=dict(enter=dict(animation='sitdown',after=OFFSEAT),leave=dict(animation='standup',before=OFFSEAT),mixSec=.35)
NOTE={'idle':C('calm',mixSec=.28),'look':C('calm',mixSec=.28),'peek':C('calm',mixSec=.28),'walk':C('walk',drive='gait',look=.6,mixSec=.22),'run':C('trot',drive='gait',look=.4,mixSec=.2),
 'jump':C('jump',look=.3),'fall':C('fall',look=.3,mixSec=.16),'land':C('land',look=.2),'sit':C('sit',**SIT),'x-rest':C('rest',mixSec=.4,enter=dict(animation='liedown',after=OFFSEAT),leave=dict(animation='getup',before=OFFSEAT)),
 'lie':C('sleep',**LIE),'sleep':C('sleep',**LIE),'coverEyes':C('sleep',**LIE),'turnAway':C('sleep',**LIE),
 'stretch':C('bow',look=0,mixSec=.25),'x-wake':C('wake',look=0,mixSec=.25),'wave':C('hello',look=.5,mixSec=.2),'cheer':C('spin',look=.3,mixSec=.2),'x-snuggle':C('snuggle',look=.1,mixSec=.25),
 'dragged':C('dangle',look=.5,mixSec=.18),'thrown':C('dangle',look=0),'dizzy':C('woozy',look=.3,mixSec=.3),'interrupted':C('calm',mixSec=.15)}
E=lambda p,y=0,r=0:{'ear-1-L':[p,y,r],'ear-1-R':[p,-y,-r]}
WAG=lambda d,hz:dict(hz=hz,bones={'tail-1':[0,d*.5,0],'tail-2':[0,d*.4,0],'tail-3':[0,d*.45,0],'tail-4':[0,d*.5,0]})
FACES={'happy':dict(animation='glad',sway=WAG(30,2.6),bones={'head':[-4,0,0],**E(0,0,4)}),'joy':dict(animation='glad',sway=WAG(40,3.6),bones={'head':[-10,0,0],**E(-6,0,12)}),'love':dict(animation='glad',sway=WAG(26,2),bones={'head':[-6,0,10],**E(6,0,-2)}),
 'curious':dict(bones={'head':[-3,6,23],**E(-14,0,14)}),'focused':dict(bones={'head':[9,0,0],**E(-10,0,6)}),
 'surprised':dict(bones={'head':[-12,0,0],**E(-10,0,34),'hair_lock_right-1':[-22,0,0],'hair_lock_left-1':[-22,0,0]}),
 'shy':dict(bones={'head':[24,-14,-10],**E(16,0,-4),'tail-1':[-16,0,0]}),'sad':dict(bones={'head':[33,0,-5],**E(14,0,-8),'tail-1':[-20,0,0]}),
 'annoyed':dict(bones={'head':[9,-16,-4],**E(28,0,0),'tail-1':[-8,0,0]}),'sleepy':dict(bones={'head':[30,0,5],**E(2,0,-3)}),'dizzy':dict(bones={**E(4,0,10)})}
EXTRA=dict(outlineColor='#ffffff');EDGE=1.6
