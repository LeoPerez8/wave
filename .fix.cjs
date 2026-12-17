const fs=require("fs");function edit(file,fn){fs.writeFileSync(file,fn(fs.readFileSync(file,"utf8")))}
edit('packages/core/src/qrCode.ts',s=>s.replace('result[i] ^=','result[i] = result[i]! ^'))
edit('packages/core/src/itemActions.test.ts',s=>s.replaceAll('"sleepTimer",','"sleepTimer", "partyRequests",').replace(/slice\(0, 2\)(?=.{0,4}\s*\["sleepTimer")/g,'slice(0, 3)'))

