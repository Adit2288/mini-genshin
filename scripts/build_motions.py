"""Bake the CC0 Quaternius Standard packs onto normalized VRM local axes.
Usage: python scripts/build_motions.py /path/to/UAL-glbs
Optional build dependencies: numpy scipy. The game needs neither Python nor Blender.
"""
import json,struct,sys,hashlib
from pathlib import Path
import numpy as np
from scipy.spatial.transform import Rotation,Slerp
source=Path(sys.argv[1]);out=Path(__file__).resolve().parents[1]/'src/motions.json'
identity=Rotation.identity();conversion=Rotation.from_euler('y',np.pi)
mapping={'pelvis':'hips','spine_01':'spine','spine_02':'chest','spine_03':'upperChest','neck_01':'neck','Head':'head'}
for suffix,side in [('l','left'),('r','right')]:
 for raw,h in [('clavicle','Shoulder'),('upperarm','UpperArm'),('lowerarm','LowerArm'),('hand','Hand'),('thigh','UpperLeg'),('calf','LowerLeg'),('foot','Foot'),('ball','Toes')]:mapping[f'{raw}_{suffix}']=side+h
 for f,h in [('thumb','Thumb'),('index','Index'),('middle','Middle'),('ring','Ring'),('pinky','Little')]:
  for i,seg in enumerate(['Metacarpal','Proximal','Distal'] if h=='Thumb' else ['Proximal','Intermediate','Distal'],1):mapping[f'{f}_{i:02}_{suffix}']=side+h+seg
select={1:{'Idle_Loop':'idle','Walk_Loop':'walk','Jog_Fwd_Loop':'run','Jump_Loop':'jump','Jump_Land':'land','Sword_Attack':'skillE','Spell_Simple_Shoot':'cast','Hit_Chest':'hurt','Death01':'death','Sword_Idle':'gripReference'},2:{'Sword_Dash':'dash','Sword_Regular_A':'combo1','Sword_Regular_B':'combo2','Sword_Regular_C':'combo3','OverhandThrow':'throw','Hit_Knockback':'stagger'}}
clips={};hashes={}
for index,selections in select.items():
 path=source/f'UAL{index}_Standard.glb';b=path.read_bytes();hashes[path.name]=hashlib.sha256(b).hexdigest();n=struct.unpack_from('<I',b,12)[0];d=json.loads(b[20:20+n]);blob=b[28+n:]
 def acc(i):
  a=d['accessors'][i];v=d['bufferViews'][a['bufferView']];w={'SCALAR':1,'VEC3':3,'VEC4':4}[a['type']]
  return np.frombuffer(blob,dtype='<f4',count=a['count']*w,offset=v.get('byteOffset',0)+a.get('byteOffset',0)).reshape(-1,w)
 parents={c:i for i,x in enumerate(d['nodes']) for c in x.get('children',[])}
 reference=next(a for a in d['animations'] if a['name']=='A_TPose');ref={}
 for c in reference['channels']:ref.setdefault(c['target']['node'],{})[c['target']['path']]=acc(reference['samplers'][c['sampler']]['output'])[0]
 cache={};mcache={}
 def restworld(i):
  if i not in cache:
   local=Rotation.from_quat(ref.get(i,{}).get('rotation',d['nodes'][i].get('rotation',[0,0,0,1])))
   cache[i]=(restworld(parents[i]) if i in parents else identity)*local
  return cache[i]
 def restmatrix(i):
  if i not in mcache:
   node=d['nodes'][i];r=ref.get(i,{});m=np.eye(4);m[:3,:3]=Rotation.from_quat(r.get('rotation',node.get('rotation',[0,0,0,1]))).as_matrix()@np.diag(node.get('scale',[1,1,1]));m[:3,3]=r.get('translation',node.get('translation',[0,0,0]));mcache[i]=(restmatrix(parents[i]) if i in parents else np.eye(4))@m
  return mcache[i]
 hip=next(i for i,x in enumerate(d['nodes']) if x.get('name')=='pelvis');hipheight=restmatrix(hip)[1,3]
 for clipname,key in selections.items():
  a=next(a for a in d['animations'] if a['name']==clipname);duration=max(float(acc(s['input'])[-1,0]) for s in a['samplers']);times=np.linspace(0,duration,round(duration*30)+1);tracks={};offsets=np.zeros(len(times))
  for c in a['channels']:
   i=c['target']['node'];bone=mapping.get(d['nodes'][i].get('name'));sampler=a['samplers'][c['sampler']]
   if not bone:continue
   t=acc(sampler['input']).ravel();values=acc(sampler['output']);pathkind=c['target']['path']
   if pathkind=='rotation':
    parent=restworld(parents[i]) if i in parents else identity
    q=(conversion*parent*Slerp(t,Rotation.from_quat(values))(np.clip(times,t[0],t[-1]))*restworld(i).inv()*conversion.inv()).as_quat()
    for j in range(1,len(q)):
     if np.dot(q[j],q[j-1])<0:q[j]*=-1
    tracks[bone]=np.round(q,6).tolist()
   elif bone=='hips' and pathkind=='translation':
    trans=np.array([np.interp(times,t,values[:,j]) for j in range(3)]).T
    base=ref.get(i,{}).get('translation',d['nodes'][i].get('translation',[0,0,0]));worlddelta=(restmatrix(parents[i])[:3,:3]@(trans-base).T).T
    offsets=worlddelta[:,1]/max(abs(hipheight),.001)
  # Throw from the free left hand; retain the sword in the right hand.
  if key=='throw':
   mirrored={}
   for bone,qs in tracks.items():
    other=('right'+bone[4:] if bone.startswith('left') else 'left'+bone[5:] if bone.startswith('right') else bone)
    mirrored[other]=[[x,-y,-z,w] for x,y,z,w in qs]
   tracks=mirrored
  clips[key]={'duration':round(duration,6),'times':np.round(times,6).tolist(),'rotations':tracks,'hipOffsets':np.round(offsets,6).tolist()}
reference=clips.pop('gripReference')['rotations'];grip={b:q[0] for b,q in reference.items() if b.startswith('right') and any(f in b for f in ['Thumb','Index','Middle','Ring','Little'])}
# Fix the sword hand during noncombat loops and the mirrored throw.
for key in ['idle','walk','run','jump','land','throw']:
 for bone,q in grip.items():clips[key]['rotations'][bone]=[q]*len(clips[key]['times'])
 if key=='throw':
  for bone in ['rightShoulder','rightUpperArm','rightLowerArm','rightHand']:
   clips[key]['rotations'][bone]=[reference[bone][0]]*len(clips[key]['times'])
  for bone,qs in clips[key]['rotations'].items():
   if bone.startswith('left') and any(f in bone for f in ['Thumb','Index','Middle','Ring','Little']):
    clips[key]['rotations'][bone]=[[0,0,0,1]]*len(qs)
result={'space':'vrm0-normalized-local','author':'Quaternius (CC0), normalized VRM adaptation','sourceSHA256':hashes,'grip':grip,'clips':clips}
out.write_text(json.dumps(result,separators=(',',':')))
print('Built',out.stat().st_size,'bytes; hip origin',hipheight)
print([(n,c['duration']) for n,c in clips.items()])
