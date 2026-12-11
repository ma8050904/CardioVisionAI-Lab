"""Exercise the installed desktop's RetinaScope receiver using a local V2 fixture."""
import base64, hashlib, json, os, re, sys, time, uuid
from pathlib import Path
from urllib.request import Request, build_opener, ProxyHandler

work=Path(__file__).resolve().parent
profile=Path(sys.argv[1])
log_path=profile/'logs/cardiovision.log'
match=re.findall(r'Local frontend server running at (http://127.0.0.1:\d+)',log_path.read_text())[-1]
opener=build_opener(ProxyHandler({}))
def request(endpoint, body=None, key=None):
    headers={'Content-Type':'application/json'}
    if key: headers['x-retinascope-key']=key
    data=json.dumps(body).encode() if body is not None else None
    with opener.open(Request(match+'/api/retinascope/'+endpoint, data=data, headers=headers),timeout=20) as resp:
        return resp.status,json.load(resp)

key=(profile/'retinascope-pairing-key').read_text().strip()
status,device=request('client/ready',{},key)
print('V2 desktop ready:',device.get('desktop_ready'),flush=True)
assert status==200 and device.get('desktop_ready'),device
# Allow the existing desktop status badge to surface the ready state.
time.sleep(5)
img=Path('CARDIOVISION_MEDICAL_REPORT_INTEGRITY_AUDIT/datasets/hrf/01_h.jpg').read_bytes()
digest=hashlib.sha256(img).hexdigest()
capture_id='closure-gui-'+uuid.uuid4().hex[:10]
status,receipt=request('captures', {
  'protocol_version':2,'capture_id':capture_id,'image_sha256':digest,
  'image_mime':'image/jpeg','image_base64':base64.b64encode(img).decode(),
  'metadata':{'image_role':'camera-original','processing_profile':'fundus-original-v1'},
},key)
assert status==201 and receipt['image_sha256']==digest,(status,receipt)
seen=[]
for _ in range(100):
    _,snapshot=request('status',key=key)
    if not seen or snapshot['state']!=seen[-1]:
        seen.append(snapshot['state'])
        print(snapshot['state'],flush=True)
    if snapshot['state'] in ('completed','failed'): break
    time.sleep(1)
original=profile/'retinascope-captures'/capture_id/'original.jpg'
result={'profile':'isolated native GUI','capture_id':capture_id,'transport':'loopback fixture, V2 protocol',
 'receipt_status':status,'camera_original_sha256':digest,'preserved_original':original.read_bytes()==img,
 'observed_states':seen,'completed':seen[-1]=='completed'}
(work/'retinascope-gui-fixture.json').write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps(result),flush=True)
assert result['completed'] and result['preserved_original']
