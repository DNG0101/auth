// Local operator tool; PAT is read from the environment only.
import {readFile} from "node:fs/promises";
import {verifyPublicShop} from "../pilot-identity.js";
const path=process.argv[2],token=process.env.SHOP_REGISTRY_PAT;
if(!path||!token)throw Error("Provide public registration file and SHOP_REGISTRY_PAT.");
const input=await readFile(path,"utf8");if(input.length>4096)throw Error("Invalid registration size.");
const row=JSON.parse(input);if(!await verifyPublicShop(row))throw Error("Invalid public registration. Never submit a private backup.");
const endpoint="https://api.github.com/repos/DNG0101/auth/contents/registry.json";
const headers={Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json"};
for(let attempt=0;attempt<3;attempt++){
 const response=await fetch(endpoint+"?ref=main",{headers,redirect:"error"});
 if(!response.ok)throw Error("Registry read failed: "+response.status);
 const file=await response.json(),registry=JSON.parse(Buffer.from(file.content,"base64").toString("utf8"));
 if(registry.version!==1||!Array.isArray(registry.shops)||registry.shops.length>=5000)throw Error("Invalid or full registry.");
 for(const old of registry.shops)if(!await verifyPublicShop(old))throw Error("Invalid existing registry record.");
 const old=registry.shops.find(x=>x.slug===row.slug);
 if(old){if(old.name!==row.name||old.publicKey!==row.publicKey)throw Error("Conflicting record.");console.log("Already published.");break;}
 registry.shops.push(row);
 const update=await fetch(endpoint,{method:"PUT",headers,redirect:"error",body:JSON.stringify({message:"Publish verified public shop",sha:file.sha,branch:"main",content:Buffer.from(JSON.stringify(registry,null,2)+"\n").toString("base64")})});
 if(update.ok){console.log("Shop published. Pages updates after deployment.");break;}
 if(update.status!==409||attempt===2)throw Error("Registry update failed: "+update.status);
}
