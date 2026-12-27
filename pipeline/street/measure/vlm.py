# second reader: a small open image model (Qwen3-VL-4B, Apache 2.0) on this machine through llama-server at 127.0.0.1:8077 -> ask(files, question, schema)
import atexit,base64,glob,json,os,subprocess,time,urllib.request
def up():
    try: return urllib.request.urlopen("http://127.0.0.1:8077/health",timeout=20).status==200
    except OSError: return False
def serve():  # started by the first question, stopped when the step ends: it lives inside the step's heavy.sh slot. One slot, short context, no prompt cache (llama-server keeps 8 GB of old prompts by default: it grew to 15 GB)
    if up(): return
    import cfg; m=glob.glob(str(cfg.MODELS/"qwen3-vl/*.gguf")); mm=next(f for f in m if "mmproj" in f); m=next(f for f in m if "mmproj" not in f)
    p=subprocess.Popen(["llama-server","-m",m,"--mmproj",mm,"--host","127.0.0.1","--port","8077","-np","1","-c","4096","-ngl","99","-t","4","-b","512","--image-max-tokens","1280","--cache-ram","0","--ctx-checkpoints","0","--no-cache-prompt"],stdout=subprocess.DEVNULL,stderr=open("check/llama.log","w")); atexit.register(p.terminate)
    for _ in range(120):
        if up(): return
        if p.poll() is not None: break
        time.sleep(1)
    raise SystemExit("image model did not start: see check/llama.log")
def ask(files,q,schema=None,n=500):
    if not ask.on: ask.on=True; serve()
    c=[dict(type="image_url",image_url=dict(url="data:image/jpeg;base64,"+base64.b64encode(open(f,"rb").read()).decode())) for f in files]+[dict(type="text",text=q)]
    b=dict(messages=[dict(role="user",content=c)],temperature=0,max_tokens=n,**({"response_format":dict(type="json_schema",json_schema=dict(name="a",schema=schema))} if schema else {}))
    r=json.loads(urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:8077/v1/chat/completions",data=json.dumps(b).encode(),headers={"Content-Type":"application/json"}),timeout=300).read())["choices"][0]["message"]["content"]
    try: return json.loads(r) if schema else r
    except ValueError: return None
ask.on=False
