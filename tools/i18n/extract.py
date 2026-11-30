"""Extract user-facing English strings from web/data/*.json (patterns below); skipped: ids, codes, place names, per-item text."""
import json,glob,os,re
import pathlib; ROOT = pathlib.Path(__file__).resolve().parents[2]; D = str(ROOT / 'web' / 'data')
# Not listed: regions.json, wildlife.json and transit.json carry their own vi/en pairs (or Vietnamese names) and the UI
# shows those fields directly, never through t(); tests/test_data.py test_builtin_vi_en checks the pairs are complete.
INCLUDE={
 'citizens.json':[r'\.cities\.\*\.migration\.unit',r'\.national\.migration\.unit',r'\.groups\.\w+\[\]\.(label|lines)',r'\.note',r'\.rows\.\w+',r'\.rule\.text',r'\.vintage'],
 'counties.json':[r'\.fields\[\]\.(description|label|unit)',r'\.vintage'],
 'disasters.json':[r'\.typhoons\.rule',r'\.vintage'],
 'districts.json':[r'\.catalog\[\]\.(badge\.label|description|name)',r'\.cities\.\*\.badge\.label',r'\.rule\.text',r'\.vintage'],
 'infrastructure.json':[r'\.hubs\.\w+',r'\.port_classes\[\]\.name',r'\.rail_tiers\[\]\.name',r'\.road_classes\[\]\.name',r'\.rules\.\w+',r'\.vintage\.\w+'],
 'lenses.json':[r'\.groups\[\]\.name',r'\.lenses\[\]\.(description|name|note|unit|nature_note|timeless)',r'\.vintage'],
 'merger.json':[r'\.rules\.\w+'],
 'motion_routes.json':[r'\.rules\.\w+'],
 'night_lights.json':[r'\.rules\.\w+'],
 'storm_tracks.json':[r'\.rules\.\w+'],
 'military.json':[r'\.caveats',r'\.components\[\]\.name',r'\.rule',r'\.rules\.\w+',r'\.vintage\.\w+'],
 'nation.json':[r'\.currency\.note',r'\.gdp_vintage',r'\.industries\.\w+',r'\.jobs_source',r'\.vintage',r'\.yields\[\]\.(description|label)'],
 'flora.json':[r'\.rules\.\w+',r'\.notes\.\w+'],
 'livelihood.json':[r'\.rules\.\w+'],
 'livelihood_fishing.json':[r'\.rules\.\w+',r'\.caveats\[\]',r'\.license_label'],
 'sacred.json':[r'\.rules\.\w+',r'\.vintage'],
 'sacred_quotes.json':[r'\.rules\.\w+',r'\.vintage'],
 'sacred_relics.json':[r'\.rules\.\w+',r'\.vintage'],
 'sacred_rivers.json':[r'\.rules\.\w+',r'\.vintage'],
 'sacred_rivers_canal.json':[r'\.rules\.\w+',r'\.vintage'],
 'sacred_rivers_stream.json':[r'\.rules\.\w+',r'\.vintage'],
 'nature_air.json':[r'\.rules\.\w+'],
 'nature_fires.json':[r'\.rule',r'\.credit'],
 'nature_lights.json':[r'\.rules\.\w+'],
 'nature_quakes.json':[r'\.rules\.\w+'],
 'nature_reefs.json':[r'\.rules\.\w+'],
 'resources.json':[r'\.summary\.note',r'\.types\[\]\.(description|name)'],
 'sources.json':[r'\[\]\.(description|license|publisher|title|vintage)',r'\[\]\.used_for\[\]',r'\[\]\.files\[\]\.note'],
 'states.json':[r'\[\]\.energy\.note'],
 'indicators.json':[r'\.indicators\.\w+\.note',r'\.regions\.\w+\.name',r'\.rules\.regions'],
 'trade.json':[r'\.modes\[\]\.name',r'\.path_note',r'\.rule',r'\.units\.\w+',r'\.vintage',r'\.international\.rule',r'\.international\.foreign\.\*\.city'],
 'wonders.json':[r'\.rules\[\]\.text',r'\.vintage\.\w+'],
 'world.json':[r'\.tables\.(cover|relief|water)\[\]\.(name|rule)',r'\.tables\.notes\.\w+'],
}
def candidates(only=None):
    out=[]
    for f in sorted(glob.glob(D+'/*.json')):
        b=os.path.basename(f)
        if only is not None and b not in only: continue
        pats=[re.compile(p+'$') for p in INCLUDE.get(b,[])]
        def walk(x,p):
            if isinstance(x,dict):
                for k,v in x.items(): walk(v,p+'.'+k)
            elif isinstance(x,list):
                for v in x: walk(v,p+'[]')
            elif isinstance(x,str) and re.search('[A-Za-z]{2}',x):
                q=re.sub(r'\.(\d+|[A-Z0-9_-]{2,})(?=\.|\[|$)','.*',p)
                if any(r.match(q) for r in pats) and x not in out: out.append(x)
        walk(json.load(open(f)),'')
    return out
if __name__=='__main__':
    c=candidates(); json.dump(c,open('cands.json','w'),ensure_ascii=False,indent=0); print(len(c))
