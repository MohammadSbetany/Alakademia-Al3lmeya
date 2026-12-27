#!/bin/bash
# A page is open while a new version is deployed: does its form and its next link still work?
cd /private/tmp/claude-501/s/129028838289/scratchpad/tmp-academics; . ./env.sh
ids() { node -e 'const m=require("./lab/.next/server/server-reference-manifest.json");console.log(Object.entries(m.node).map(([k,v])=>k+(v.exportedName??"")).sort().join())' | shasum | cut -c1-12; }
build() { (cd lab && NEXT_DEPLOYMENT_ID=$1 npx next build > ../build4.txt 2>&1); ids; }
start() { (cd lab && NEXT_DEPLOYMENT_ID=$1 exec node node_modules/next/dist/bin/next start -p 3138) > next.log 2>&1 & sleep 5; lsof -ti tcp:3138 -sTCP:LISTEN > next.pid; }
T=lab/src/lib/i18n/messages/ar.ts; cp $T ar.bak
for K in "" "$(openssl rand -base64 32)"; do
  [ -n "$K" ] && export NEXT_SERVER_ACTIONS_ENCRYPTION_KEY=$K; echo "== key constant: $([ -n "$K" ] && echo yes || echo no)"
  build one$RANDOM; start one; rm -f go; node skew.mjs & N=$!
  while [ ! -f go ]; do sleep 0.3; done
  kill $(cat next.pid); sed -i '' "s/login: 'تسجيل الدخول'/login: 'تسجيل الدخول الجديد'/" $T; rm -rf lab/.next/cache; build two$RANDOM; start two; rm go; wait $N; kill $(cat next.pid); cp ar.bak $T; sleep 1
done
rm ar.bak
