import json,sys
for l in open(sys.argv[1]):
    r=json.loads(l)
    print(f"{r['status']} {r['ms']:6} {r['max']:6} ms {r['kB']:5} kB data {r['dataKB']:4}  li {r['li']:4} sel [{r['selects']}] inp {r['inputs']:4} {'FAILED' if r['failed'] else ''} {r['role'][0]} {r['path']}")
