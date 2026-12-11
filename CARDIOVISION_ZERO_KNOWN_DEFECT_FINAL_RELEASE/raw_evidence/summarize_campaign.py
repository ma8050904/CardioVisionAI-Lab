"""Normalize report comparison precision and summarize the completed signed-app campaign."""
import json, re, statistics
from pathlib import Path

WORK=Path(__file__).resolve().parent
ROOT=Path.cwd()
raw=ROOT/'CARDIOVISION_ZERO_KNOWN_DEFECT_FINAL_RELEASE/raw_evidence'
audit=ROOT/'CARDIOVISION_MEDICAL_REPORT_INTEGRITY_AUDIT/raw_evidence/phase4_13_real_image_runs.json'
parsed=json.loads(audit.read_text())
originals={p['case_id']:p['report'] for p in (parsed if isinstance(parsed,list) else parsed.get('cases',parsed.get('runs')))}
campaign=json.loads((WORK/'installed/installed-acceptance.json').read_text())
cases=campaign['cases']
report_modes={}
report_rows={}
council_rows={}
for case,row in cases.items():
    published=row['canonical_evidence']
    orig=originals[case]
    historical_avr=orig['vascular_biomarkers']['avr']
    avr=published['vascular_biomarkers']['avr']
    avr_rounded=round(historical_avr['avr'],3) if historical_avr.get('avr') is not None else None
    matches_avr=avr['status']==historical_avr['status'] and avr['avr']==avr_rounded
    checks={**row['checks'],'avrs_match_prior':matches_avr}
    if row['classification']=='fallback':
        checks.pop('selected_adapter_loaded')
        checks['fallback_labeled']=row['report']['is_local_synthesis'] and row['report']['report_provenance']['provider']=='deterministic_fallback'
    report_rows[case]={
        'mode':row['classification'],'grade':published['retinal_dr']['diagnosis'],
        'confidence_pct':published['retinal_dr']['confidence_pct'],
        'avr_status':avr['status'],'avr':avr['avr'],'checks':checks,
        'wall_ms':row['end_to_end_ms'],
    }
    report_modes[row['classification']]=report_modes.get(row['classification'],0)+1
    if 'council' not in row: continue
    council=row['council']
    if council['http'] != 200:
        council_rows[case]={'http':council['http'],'wall_ms':council['wall_ms'],'error':council['result']}
        continue
    audit=council['result']['validation_audit']
    stages={item['stage'].split('_attempt')[0] for item in audit['violations_caught']}
    first_pass=7-len(stages)
    shown={key: value for key,value in council['result'].items() if key not in ('case_evidence_summary','validation_audit')}
    checks={**council['checks'],'english':not bool(re.search('[\u0600-\u06ff]',json.dumps(shown,ensure_ascii=False)))}
    council_rows[case]={
      'http':council['http'],'wall_ms':council['wall_ms'],'accepted_first_pass':first_pass,
      'accepted_after_retry':audit['ai_passes_accepted']-first_pass,'fallbacks':audit['fallbacks_triggered'],
      'retries':audit['retries_triggered'],'checks':checks,
    }

def timing(values):
    values=sorted(values)
    if not values: return {}
    return {'n':len(values),'min':values[0],'median':round(statistics.median(values),1), 'mean':round(statistics.mean(values),1),'max':values[-1]}

digest={
    'reports':report_rows,'report_modes':report_modes,
    'councils':council_rows,'performance_ms':{
        'native':timing(row['native_ms'] for row in cases.values()),
        'medgemma_gateway':timing(row['report']['report_provenance']['report_generation_ms'] for row in cases.values()),
        'end_to_end':timing(row['end_to_end_ms'] for row in cases.values()),
        'council':timing(row['wall_ms'] for row in council_rows.values()),
    },
}
usages=[row['report']['report_provenance']['sidecar_usage'] for row in cases.values() if row['report']['report_provenance']['sidecar_usage']]
if usages:
    digest['peak_report_mlx_mib']=round(max(u['peak_mlx_memory_bytes'] for u in usages)/1024**2,1)
print(json.dumps(digest,indent=2))
