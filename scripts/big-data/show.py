import json,sys
print("%-62s %3s %6s %4s %3s %6s %8s %6s %7s %6s %5s %4s %s" % ("page","st","ms","load","q","sqlms","read","ret","blocks","temp","kB","li","selects/seq"))
for l in open(sys.argv[1]):
    r=json.loads(l)
    print("%-62s %3d %6d %4d %3d %6d %8d %6d %7d %6d %5d %4d %s %s %s" % ((r["role"][0]+" "+r["path"])[:62],r["status"],r["ms"],r["load"],r["queries"],r["sqlMs"],r["read"],r["returned"],r["blocks"],r["temp"],r["kB"],r["li"],r["selects"],",".join(r["seq"]),"FAILED" if r["failed"] else ""))
    if len(sys.argv)>2:
        for w in r["worst"]: print("      ",w["ms"],"ms read",w["read"],"ret",w["returned"],"blocks",w["blocks"],w["text"][:100])
