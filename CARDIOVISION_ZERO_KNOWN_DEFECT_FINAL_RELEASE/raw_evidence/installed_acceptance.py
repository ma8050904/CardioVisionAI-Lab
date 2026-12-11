"""Run the signed CardioVision candidate with external network access denied."""
from pathlib import Path
import argparse
import base64
import hashlib
import io
import json
import os
import re
import signal
import socket
import subprocess
import tempfile
import threading
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, build_opener, ProxyHandler
import wave

ROOT = Path.cwd()
WORK = Path(__file__).resolve().parent
AUDIT = ROOT / 'CARDIOVISION_MEDICAL_REPORT_INTEGRITY_AUDIT'
CASES = [
    ROOT/'test_imgs/001.jpg', ROOT/'test_imgs/moderate_retina_1753_3.png',
    ROOT/'JISETF_SCIENTIFIC_EVIDENCE_PACKAGE/supporting_evidence/demo_inputs/NEI_EDA01_proliferative.jpg',
    ROOT/'JISETF_SCIENTIFIC_EVIDENCE_PACKAGE/supporting_evidence/demo_inputs/NEI_EDA06_normal.jpg',
    AUDIT/'datasets/hrf/01_h.jpg', AUDIT/'datasets/hrf/02_h.jpg',
    AUDIT/'datasets/hrf/01_dr.JPG', AUDIT/'datasets/hrf/06_dr.JPG', AUDIT/'datasets/hrf/01_g.jpg',
    ROOT/'artifacts/cardio-vision/public/media/retina_poster.jpg', AUDIT/'datasets/hrf/02_dr.JPG',
    ROOT/'artifacts/ml-service/tests/fixtures/golden_inputs/tight_crop_shadow_184x187.png',
    AUDIT/'datasets/hrf/03_h.jpg',
]
SANDBOX = '(version 1) (allow default) (deny network-outbound) (allow network-outbound (remote ip "localhost:*"))'
HTTP = build_opener(ProxyHandler({}))
ARABIC = re.compile('[\u0600-\u06ff]')
BASE = Path('/Applications/CardioVision Acceptance/Cardio Vision AI.app')

def ms(start):
    return round((time.monotonic() - start)*1000, 1)

def request(url, body=None, timeout=240):
    payload = None if body is None else json.dumps(body).encode()
    return HTTP.open(Request(url, payload, headers={'Content-Type':'application/json'}), timeout=timeout)

def sent(url, body=None):
    try:
        with request(url, body) as response:
            return response.status, json.load(response)
    except HTTPError as error:
        return error.code, error.read().decode()[:2000]

def ports():
    sockets=[socket.socket() for _ in range(3)]
    try:
        for s in sockets: s.bind(('127.0.0.1',0))
        return [s.getsockname()[1] for s in sockets]
    finally:
        for s in sockets: s.close()

def save(path, value):
    tmp=path.with_suffix('.tmp')
    tmp.write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n')
    tmp.replace(path)

def status(proc):
    return subprocess.run(['ps','-p',str(proc),'--no-heading','-o','pid='], capture_output=True).returncode == 0

def processes(app_pid):
    snapshot=subprocess.check_output(['ps','-axo','pid=,ppid=,rss=,comm='],text=True)
    rows=[line.strip().split(None,3) for line in snapshot.splitlines() if line.strip()]
    tracked={app_pid}
    active=[]
    while True:
        found={int(x[0]) for x in rows if int(x[1]) in tracked}-tracked
        if not found: break
        tracked |= found
    for row in rows:
        if int(row[0]) in tracked:
            active.append((int(row[0]),int(row[1]),int(row[2]),Path(row[3]).name))
    return active

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--app',type=Path,default=BASE)
    parser.add_argument('--output',type=Path,default=WORK/'installed')
    parser.add_argument('--smoke',action='store_true')
    args=parser.parse_args()
    output=args.output
    output.mkdir(mode=0o700,parents=True,exist_ok=True)
    assert all(x.is_file() for x in CASES), [str(x) for x in CASES if not x.is_file()]
    orig=json.loads((AUDIT/'raw_evidence/phase4_13_real_image_runs.json').read_text())
    orig=orig if isinstance(orig,list) else orig.get('cases',orig.get('runs'))
    original={c['case_id']:c['report'] for c in orig}
    app=args.app/'Contents/MacOS/cardio-vision-tauri'
    evidence={'sandbox_policy':SANDBOX,'app':str(args.app),'cases':{},'tts':{},'lifecycle':{}}
    app_pid_set=set()
    peak={'combined_rss_mib':0.0,'model_worker_rss_mib':0.0,'ml_process_rss_mib':0.0}
    stop_monitor=threading.Event()
    env_file=WORK/'candidate.env'
    with tempfile.TemporaryDirectory(prefix='cardiovision-acceptance-') as d:
        profile=Path(d)
        env={**{k:os.environ[k] for k in ('HOME','PATH','LANG','TMPDIR','USER') if k in os.environ},
             'CARDIO_USER_ENV_PATH':str(env_file),'CARDIO_ENABLE_LAN':'0',
             'CARDIO_HEADLESS_EXIT_ON_FAIL':'1','HF_HUB_OFFLINE':'1','TRANSFORMERS_OFFLINE':'1'}
        api_port, ml_port, frontend_port=ports()
        env.update(PORT=str(api_port),ML_PORT=str(ml_port),FRONTEND_PORT=str(frontend_port))
        ui, native=f'http://127.0.0.1:{frontend_port}',f'http://127.0.0.1:{ml_port}'
        print('Candidate port:',frontend_port,flush=True)
        def start(logfile):
            start_time=time.monotonic()
            with (output/logfile).open('wb') as log:
                proc=subprocess.Popen(['/usr/bin/sandbox-exec','-p',SANDBOX,str(app),'--user-data-dir',str(profile)],env=env,stdout=log,stderr=log)
            try:
                for _ in range(300):
                    if proc.poll() is not None: raise RuntimeError(f'App exited with RC {proc.returncode}')
                    try:
                        nc,n=sent(native+'/health')
                        gc,g=sent(ui+'/api/health/ping')
                        if nc==gc==200 and n.get('model_loaded') and n.get('runtime_id') and n.get('runtime_id')==g.get('runtime_id'):
                            with request(ui+'/') as resp:
                                html=resp.read()
                            assert b'<html' in html
                            return proc, {'milliseconds':ms(start_time),'native':n,'gateway':g,'renderer_html_sha256':hashlib.sha256(html).hexdigest(),'html_english':bool(re.search(rb'<html[^>]*\blang="en"',html))}
                    except (URLError,ConnectionError,TimeoutError):
                        pass
                    time.sleep(0.2)
                raise RuntimeError('Timed out waiting for signed app to serve all three lanes')
            except BaseException:
                end(proc)
                raise
        def monitor(proc):
            while not stop_monitor.is_set():
                ps=processes(proc.pid)
                app_pid_set.update(p[0] for p in ps)
                peak['combined_rss_mib']=max(peak['combined_rss_mib'],round(sum(p[2] for p in ps)/1024,1))
                peak['model_worker_rss_mib']=max(peak['model_worker_rss_mib'],round(max([p[2] for p in ps if p[3].lower().startswith('python')]+[0])/1024,1))
                peak['ml_process_rss_mib']=max(peak['ml_process_rss_mib'],round(max([p[2] for p in ps if p[3]=='cardiovision-server']+[0])/1024,1))
                stop_monitor.wait(0.5)
        def end(proc):
            if proc.poll() is None:
                proc.send_signal(signal.SIGTERM)
                proc.wait(timeout=15)
            time.sleep(0.8)
            return {'app_rc':proc.returncode,'residual_observed_pids':sorted(p for p in app_pid_set if status(p))}
        tokens={}
        def retrieve(report_id,token):
            return sent(ui+'/api/cardio/report/'+report_id+'?'+urlencode({'token':token}))
        def analyze(i):
            case=f'C{i:02d}'
            path=CASES[i-1]
            raw=path.read_bytes()
            body={'image_base64':base64.b64encode(raw).decode(),'lang':'en'}
            if i==13: body.update(age=54,sex='female')
            native_start=time.monotonic()
            code, immediate=sent(native+'/inference',body)
            native_ms=ms(native_start)
            start_time=time.monotonic()
            frames={}
            timings={}
            with request(ui+'/api/cardio/analyze',body) as response:
                for line in response:
                    frame=json.loads(line)
                    frames[frame['type']]=frame
                    timings[frame['type']]=ms(start_time)
            row={'image':str(path.relative_to(ROOT)),'image_sha256':hashlib.sha256(raw).hexdigest(),
                 'native_http':code,'native_ms':native_ms,'end_to_end_ms':ms(start_time),'frames_ms':timings}
            if not {'local','insights','done'} <= set(frames):
                row['error']=frames.get('error',{'error':'report stream incomplete'})
                evidence['cases'][case]=row
                save(output/'installed-acceptance.json',evidence)
                return
            local,report=frames['local'],frames['insights']
            token=frames['done']['reportToken']
            report_id=local['report_id']
            tokens[case]=(report_id,token)
            canon=local['canonical_evidence']
            p=report['report_provenance']
            usage=p.get('sidecar_usage') or {}
            past=original[case]
            old_avr=(past.get('vascular_biomarkers') or {}).get('avr') or {}
            avr=canon['vascular_biomarkers']['avr']
            access,persisted=retrieve(report_id,token)
            row.update(report_id=report_id,canonical_evidence=canon,report={
                k:report[k] for k in ('explanation','cardio_link','advice','is_local_synthesis','llm_error','report_provenance')},
                classification='fallback' if p['fallback_used'] else 'accepted_retry' if usage.get('retry_attempted') else 'accepted_first_pass',
                checks={
                 'risk_null':local['risk_percent'] is None and canon['invariants']['risk_percent'] is None,
                 'same_session':canon['session_id']==report_id and report['report_id']==report_id and report['canonical_evidence']==canon and p['canonical_hash']==canon['canonical_hash'],
                 'native_matches':code==200 and immediate['diagnosis']==local['diagnosis'] and immediate['confidence']==local['confidence'] and immediate['cvd_experimental']==local['cvd_experimental'],
                 'saved_matches':access==200 and persisted['canonical_evidence']==canon and persisted['explanation']==report['explanation'] and persisted['created_at']==local['created_at'],
                 'avrs_match_prior':avr['status']==old_avr.get('status') and avr.get('avr')==old_avr.get('avr'),
                 'grade_matches_prior':local['diagnosis']==past['diagnosis'],
                 'essential_evidence_under_budget':p['fallback_used'] or usage.get('compaction_level')==0,
                 'reports_english':not ARABIC.search(' '.join(report[k] for k in ('explanation','cardio_link','advice'))),
                 'c05_exclusion_absent':'absence of acute ocular pathology' not in report['explanation'].lower(),
                 'selected_adapter_loaded':usage.get('adapter_loaded') is True,
                })
            if i==1:
                path_on_disk=profile/'reports'/f'{report_id}.json'
                row['checks']['encryption_at_rest']=bool(re.fullmatch('[a-f0-9]{32}:[a-f0-9]{32}:[a-f0-9]+',path_on_disk.read_text()))
                row['checks']['missing_token_denied']=sent(ui+'/api/cardio/report/'+report_id)[0]==401
            evidence['cases'][case]=row
            save(output/'installed-acceptance.json',evidence)
            print(case,'REPORT',row['classification'],row['end_to_end_ms'],[k for k,v in row['checks'].items() if not v],flush=True)
        def council(case):
            report_id,token=tokens[case]
            row=evidence['cases'][case]
            start_time=time.monotonic()
            code,body=sent(ui+'/api/cardio/medical-council/deliberate',{'report_id':report_id,'token':token},)
            row['council']={'http':code,'wall_ms':ms(start_time),'result':body}
            if code==200:
                audit=body['validation_audit']
                row['council']['checks']={
                    'four_rounds':body['execution_telemetry']['rounds_executed']==4,
                    'seven_stages':audit['ai_passes_accepted']+audit['fallbacks_triggered']==7,
                    'five_simulated_roles':len(body['participating_agents'])==5 and body['is_simulated_ai_council'],
                    'session_and_evidence_exact':body['report_id']==report_id and body['case_evidence_summary']==row['canonical_evidence'],
                    'local_mlx':body['provider_called']=='local.mlx',
                    'english':not ARABIC.search(json.dumps(body,ensure_ascii=False)),
                }
                print(case,'COUNCIL',audit['ai_passes_accepted'],audit['retries_triggered'],audit['fallbacks_triggered'],row['council']['wall_ms'],flush=True)
            else:
                print(case,'COUNCIL HTTP',code,body,flush=True)
            save(output/'installed-acceptance.json',evidence)
        proc,evidence['lifecycle']['initial_startup']=start('first-launch.log')
        thread=threading.Thread(target=monitor,args=(proc,),daemon=True)
        thread.start()
        try:
            tts_start=time.monotonic()
            phrase='This offline Cardio Vision audio test uses the native English voice.'
            code,tts=sent(ui+'/api/cardio/tts',{'text':phrase,'lang':'en','voice':'siri'})
            evidence['tts']={'http':code,'milliseconds':ms(tts_start)}
            if code==200:
                wav=base64.b64decode(tts['audio_base64'])
                with wave.open(io.BytesIO(wav)) as samples:
                    evidence['tts'].update(channels=samples.getnchannels(),sample_rate=samples.getframerate(),frames=samples.getnframes(),sha256=hashlib.sha256(wav).hexdigest())
                (output/'offline-tts-sample.wav').write_bytes(wav)
            else:
                evidence['tts']['error']=tts
            print('TTS',evidence['tts'],flush=True)
            analyze(1)
            if 'C01' in tokens: council('C01')
            if not args.smoke:
                for index in range(2,14): analyze(index)
                for case in sorted(tokens.keys()-{'C01'}): council(case)
                if len(tokens)>1:
                    rid,token=tokens['C01']
                    wrong_token=tokens['C02'][1]
                    evidence['lifecycle']['cross_report_access_denied'] = retrieve(rid,wrong_token)[0]==403
                    for endpoint in ['deliberate','ask']:
                        status_code,_=sent(ui+'/api/cardio/medical-council/'+endpoint,{'report_id':rid,'token':wrong_token,'question':'Which vessel observations were measured?'})
                        evidence['lifecycle'][f'cross_report_{endpoint}_denied']=status_code==403
                    status_code,answer=sent(ui+'/api/cardio/medical-council/ask',{'report_id':rid,'token':token,'question':'Which eye vessel observations were measured?'})
                    evidence['followup']={'http':status_code,'result':answer}
        finally:
            stop_monitor.set()
            thread.join(2)
            evidence['peak_sampled_process_rss']=peak
            evidence['lifecycle']['initial_shutdown']=end(proc)
            save(output/'installed-acceptance.json',evidence)
        if 'C01' in tokens:
            app_pid_set.clear()
            proc,evidence['lifecycle']['restart_startup']=start('restart.log')
            try:
                rid,token=tokens['C01']
                code,persisted=retrieve(rid,token)
                evidence['lifecycle']['report_persists_across_restart']=code==200 and persisted['canonical_evidence']==evidence['cases']['C01']['canonical_evidence']
                app_pid_set.update(p[0] for p in processes(proc.pid))
            finally:
                evidence['lifecycle']['restart_shutdown']=end(proc)
                save(output/'installed-acceptance.json',evidence)
    print('Evidence:',output/'installed-acceptance.json',flush=True)

if __name__=='__main__':
    main()
