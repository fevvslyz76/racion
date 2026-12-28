const C='racion-6',F=['./','index.html','style.css','app.js','foods.js','manifest.webmanifest','icon-180.png','icon-512.png'];
self.oninstall=e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F)).then(()=>skipWaiting()));
self.onactivate=e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n!=C).map(n=>caches.delete(n)))).then(()=>clients.claim()));
self.onfetch=e=>{if(e.request.method!='GET'||new URL(e.request.url).origin!=location.origin)return;e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(c=>{let n=fetch(e.request).then(r=>{if(r.ok){let x=r.clone();caches.open(C).then(k=>k.put(e.request,x))}return r});return c?Promise.race([n,new Promise(r=>setTimeout(r,3000,c))]).catch(()=>c):n}))};
