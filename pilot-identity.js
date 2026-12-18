// Educational browser-local identity. No real account credentials are accepted.
// Both GitHub Pages projects share one origin; other scripts on that origin are
// part of the trust boundary. Do not use real email addresses or passwords.
const enc=new TextEncoder(),hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,"0")).join("");
const bytes=h=>Uint8Array.from(h.match(/../g),x=>parseInt(x,16));
export const pilotSlug=/^pilot-[a-z0-9-]{2,35}-[a-f0-9]{32}$/;
const emailPattern=/^[a-z0-9._%+-]{1,64}@[a-z0-9.-]+\.invalid$/;
function open(){
 return new Promise((resolve,reject)=>{
  const r=indexedDB.open("smart-print:pilot-identity:v1",1);
  r.onupgradeneeded=()=>{r.result.createObjectStore("shops",{keyPath:"slug"});r.result.createObjectStore("sessions");};
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
 });
}
async function operate(store,mode,fn){
 const db=await open();
 try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction(store,mode),r=fn(tx.objectStore(store));
  tx.oncomplete=()=>resolve(r.result);tx.onabort=()=>reject(tx.error||Error("Identity storage aborted"));
 });}finally{db.close();}
}
export const listShops=()=>operate("shops","readonly",s=>s.getAll());
export const getShop=slug=>operate("shops","readonly",s=>s.get(slug));
async function fingerprint(raw){return hex(await crypto.subtle.digest("SHA-256",raw)).slice(0,32);}
export async function matchesShop(slug,publicKey){
 return pilotSlug.test(slug)&&typeof publicKey==="string"&&/^[a-f0-9]{130}$/.test(publicKey)&&publicKey.startsWith("04")&&slug.endsWith("-"+await fingerprint(bytes(publicKey)));
}
async function encryptionKey(pass,salt){
 if(typeof pass!=="string"||pass.length<12||pass.length>128)throw Error("Use a separate test passphrase of 12–128 characters.");
 const material=await crypto.subtle.importKey("raw",enc.encode(pass),"PBKDF2",false,["deriveKey"]);
 return crypto.subtle.deriveKey({name:"PBKDF2",hash:"SHA-256",iterations:600000,salt},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
const aad=slug=>enc.encode("smart-print-pilot-key-v1:"+slug);
export async function createShop(name,email,pass){
 name=String(name).trim();email=String(email).trim().toLowerCase();
 if(name.length<2||name.length>45||!emailPattern.test(email))throw Error("Use a fictional shop name and a test email ending in .invalid.");
 const base=name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,35).replace(/-$/,"");
 if(base.length<2)throw Error("Use at least two English letters or digits.");
 if((await listShops()).some(s=>s.email===email))throw Error("This test email already has a local account.");
 const pair=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
 const raw=await crypto.subtle.exportKey("raw",pair.publicKey);
 const slug="pilot-"+base+"-"+await fingerprint(raw);
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
 const key=await encryptionKey(pass,salt),privateBytes=await crypto.subtle.exportKey("pkcs8",pair.privateKey);
 const wrapped=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad(slug)},key,privateBytes);
 const row={slug,name,email,publicKey:hex(raw),salt:hex(salt),iv:hex(iv),wrapped:hex(wrapped),created:Date.now()};
 await operate("shops","readwrite",s=>s.add(row));
 return {slug,name,email};
}
export async function unlockShop(slug,email,pass,remember){
 const row=await getShop(slug);
 if(!row||row.email!==String(email).trim().toLowerCase())throw Error("Test account not found on this browser.");
 let key;
 try{
  const material=await encryptionKey(pass,bytes(row.salt));
  const clear=await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes(row.iv),additionalData:aad(slug)},material,bytes(row.wrapped));
  key=await crypto.subtle.importKey("pkcs8",clear,{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
 }catch{throw Error("Incorrect test email or passphrase.");}
 const session={key,expires:Date.now()+(remember?30*86400000:8*3600000)};
 if(remember)await operate("sessions","readwrite",s=>s.put(session,slug));
 else await logoutShop(slug);
 return {slug,name:row.name,publicKey:row.publicKey,key};
}
export async function savedShop(slug){
 const row=await getShop(slug),session=await operate("sessions","readonly",s=>s.get(slug));
 if(!row||!session||session.expires<=Date.now()){if(session)await logoutShop(slug);return null;}
 return {slug,name:row.name,publicKey:row.publicKey,key:session.key};
}
export async function logoutShop(slug){await operate("sessions","readwrite",s=>s.delete(slug));}
export async function signChallenge(identity,nonce){
 if(!/^[a-f0-9]{32}$/.test(nonce)||!pilotSlug.test(identity.slug))throw Error("Invalid challenge");
 return hex(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},identity.key,enc.encode(JSON.stringify(["smart-print-pilot-v1",identity.slug,nonce]))));
}
export async function verifyShop(slug,nonce,publicKey,signature){
 if(!/^[a-f0-9]{32}$/.test(nonce)||!await matchesShop(slug,publicKey)||typeof signature!=="string"||! /^[a-f0-9]{128}$/.test(signature))return false;
 try{
  const key=await crypto.subtle.importKey("raw",bytes(publicKey),{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
  return crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},key,bytes(signature),enc.encode(JSON.stringify(["smart-print-pilot-v1",slug,nonce])));
 }catch{return false;}
}

export async function exportShopBackup(slug){
 const row=await getShop(slug);
 if(!row)throw Error("Shop not found.");
 return JSON.stringify({format:"smart-print-private-backup-v1",shop:row});
}
export async function restoreShopBackup(raw,email,pass,expectedSlug=null){
 if(typeof raw!=="string"||raw.length>8192)throw Error("Invalid shop backup.");
 let parsed;try{parsed=JSON.parse(raw);}catch{throw Error("Invalid shop backup.");}
 const r=parsed?.shop;
 if(parsed?.format!=="smart-print-private-backup-v1"||!r||!pilotSlug.test(r.slug)||(expectedSlug&&r.slug!==expectedSlug)||
 typeof r.name!=="string"||r.name.length<2||r.name.length>45||typeof r.email!=="string"||!emailPattern.test(r.email)||r.email!==String(email).trim().toLowerCase()||
 !/^[a-f0-9]{32}$/.test(r.salt)||! /^[a-f0-9]{24}$/.test(r.iv)||typeof r.wrapped!=="string"||! /^(?:[a-f0-9]{2}){80,512}$/.test(r.wrapped)||!await matchesShop(r.slug,r.publicKey))throw Error("Backup does not match this shop or test email.");
 try{
  const material=await encryptionKey(pass,bytes(r.salt));
  const clear=await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes(r.iv),additionalData:aad(r.slug)},material,bytes(r.wrapped));
  const key=await crypto.subtle.importKey("pkcs8",clear,{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
  const nonce=hex(crypto.getRandomValues(new Uint8Array(16)));
  if(!await verifyShop(r.slug,nonce,r.publicKey,await signChallenge({slug:r.slug,key},nonce)))throw Error("Key mismatch");
 }catch{throw Error("Incorrect backup passphrase or damaged backup.");}
 const row={slug:r.slug,name:r.name,email:r.email,publicKey:r.publicKey,salt:r.salt,iv:r.iv,wrapped:r.wrapped,created:Number.isFinite(r.created)?r.created:Date.now()};
 const old=await getShop(r.slug);
 if(old&&(old.publicKey!==r.publicKey||old.email!==r.email))throw Error("Conflicting local shop account.");
 await operate("shops","readwrite",s=>s.put(row));
 return {slug:row.slug,name:row.name};
}
const publicMessage=r=>enc.encode(JSON.stringify(["smart-print-public-shop-v1",r.slug,r.name,r.publicKey]));
export async function exportPublicShop(slug,pass){
 const row=await getShop(slug);if(!row)throw Error("Shop not found.");
 let key;
 try{
  const material=await encryptionKey(pass,bytes(row.salt));
  const clear=await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes(row.iv),additionalData:aad(slug)},material,bytes(row.wrapped));
  key=await crypto.subtle.importKey("pkcs8",clear,{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
 }catch{throw Error("Incorrect test passphrase.");}
 const data={slug:row.slug,name:row.name,publicKey:row.publicKey};
 return {...data,signature:hex(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},key,publicMessage(data)))};
}
export async function verifyPublicShop(r){
 if(!r||Object.keys(r).sort().join(",")!=="name,publicKey,signature,slug"||typeof r.name!=="string"||r.name.length<2||r.name.length>45||!await matchesShop(r.slug,r.publicKey)||typeof r.signature!=="string"||! /^[a-f0-9]{128}$/.test(r.signature))return false;
 try{
  const key=await crypto.subtle.importKey("raw",bytes(r.publicKey),{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
  return crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},key,bytes(r.signature),publicMessage(r));
 }catch{return false;}
}
export async function publicShops(){
 const response=await fetch(new URL("./registry.json",import.meta.url),{cache:"no-store"});
 if(!response.ok)throw Error("Shared directory unavailable.");
 const result=await response.json();
 if(result?.version!==1||!Array.isArray(result.shops)||result.shops.length>5000)throw Error("Invalid shared directory.");
 const rows=[];for(const r of result.shops)if(await verifyPublicShop(r))rows.push({slug:r.slug,name:r.name,publicKey:r.publicKey});
 return rows;
}
