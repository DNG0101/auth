import {createShop,listShops,exportShopBackup,restoreShopBackup,exportPublicShop,publicShops} from "./pilot-identity.js";
import qrCode from "../smart-print/qr.js";
const route=new URLSearchParams(location.search).get("account");
if(["create","existing"].includes(route)){
 const section=document.createElement("section");
 section.id="pilot-panel";
 section.innerHTML='<span class="tag">TEST MODE</span><h1>'+(route==="create"?"Create shop":"My shops")+'</h1><p>'+(route==="create"?"Enter a fictional shop name, test email ending in .invalid and a separate test passphrase.":"Open your merchant page or share your customer link.")+'</p><p class="pilot-note">Use a private backup to move a shop between browsers. Test credentials only.</p><div id="pilot-accounts"></div><section id="shared-directory" hidden><h2>Shared shops</h2><div id="public-shops"></div></section>';
 document.querySelector("main").prepend(section);
 function saveFile(content,name){
  const url=URL.createObjectURL(new Blob([content],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
 }
 async function renderDirectory(){
  if(route!=="existing")return;
  section.querySelector("#shared-directory").hidden=false;
  const target=section.querySelector("#public-shops");target.replaceChildren();
  try{
   const shops=await publicShops();if(!shops.length){target.textContent="No published shops yet.";return;}
   for(const shop of shops){
    const card=document.createElement("article"),name=document.createElement("h3");name.textContent=shop.name;card.append(name);
    for(const role of ["customer","merchant"]){
     const a=document.createElement("a");a.className="btn";a.textContent=role==="customer"?"Customer":"Merchant";a.href="../smart-print/?"+role+"="+shop.slug;card.append(a);
    }target.append(card);
   }
  }catch(e){target.textContent=e.message;}
 }
 async function render(){
  const target=section.querySelector("#pilot-accounts");target.replaceChildren();
  for(const shop of await listShops()){
   const row=document.createElement("article"),heading=document.createElement("h3");
   heading.textContent=shop.name;row.append(heading);
   const url=new URL("../smart-print/?customer="+shop.slug,location.href);
   const qr=qrCode(0,"M");qr.addData(url.href);qr.make();
   const img=new Image();img.src=qr.createDataURL(5);img.alt="Pilot customer QR";img.width=180;
   const links=document.createElement("div");links.className="shop-links";row.append(links);
   const details=document.createElement("details");details.innerHTML="<summary>Share customer link and QR</summary>";details.append(img);
   for(const role of ["merchant","customer"]){
    const a=document.createElement("a");a.href="../smart-print/?"+role+"="+shop.slug;
    a.textContent=role==="customer"?"Open pilot customer":"Open pilot merchant";a.className="btn";links.append(a);
    const copy=document.createElement("button");copy.textContent="Copy "+role+" URL";copy.onclick=async()=>{try{await navigator.clipboard.writeText(a.href);copy.textContent="Copied";}catch{prompt("Copy URL",a.href);}};details.append(copy);
   }
   const download=document.createElement("a");download.download=shop.slug+".gif";download.href=img.src;download.textContent="Download customer QR";details.append(document.createElement("br"),download);row.append(details);
   const backup=document.createElement("details");
   backup.innerHTML='<summary>Use another browser</summary><p>Keep this backup private. Restore it on the other browser with the original test email and passphrase.</p><button type="button">Save private shop backup</button>';
   backup.querySelector("button").onclick=async()=>{try{saveFile(await exportShopBackup(shop.slug),shop.slug+".private.json");}catch(e){backup.querySelector("p").textContent=e.message;}};
   row.append(backup);
   const publish=document.createElement("details");
   publish.innerHTML='<summary>Publish shared shop</summary><p>Export a public registration for the repository owner to publish.</p><label>Test passphrase<input type="password" autocomplete="off"></label><button type="button">Export public registration</button><output aria-live="polite"></output>';
   publish.querySelector("button").onclick=async()=>{const input=publish.querySelector("input"),out=publish.querySelector("output");try{saveFile(JSON.stringify(await exportPublicShop(shop.slug,input.value)),shop.slug+".public.json");out.textContent="Public registration exported.";}catch(e){out.textContent=e.message;}finally{input.value="";}};
   row.append(publish);target.append(row);
  }
  if(!target.childElementCount)target.textContent="No shops yet.";
 }
 if(route==="create"){
  const form=document.createElement("form");
  form.innerHTML='<label>Fictional shop name<input name="pilotName" required minlength="2" maxlength="45"></label><label>Test email ID<input name="pilotEmail" type="email" placeholder="shop@example.invalid" required autocomplete="off"></label><label>New test passphrase<input name="pilotPass" type="password" required minlength="12" maxlength="128" autocomplete="new-password"></label><label>Confirm test passphrase<input name="pilotConfirm" type="password" required minlength="12" maxlength="128" autocomplete="new-password"></label><button class="primary" type="submit">Create local shop account</button><output aria-live="polite"></output>';
  section.querySelector("#pilot-accounts").before(form);
  form.onsubmit=async e=>{
   e.preventDefault();const btn=form.querySelector("button"),out=form.querySelector("output");
   btn.disabled=true;out.textContent="";
   try{const f=Object.fromEntries(new FormData(form));if(f.pilotPass!==f.pilotConfirm)throw Error("Passphrases do not match");await createShop(f.pilotName,f.pilotEmail,f.pilotPass);form.reset();await render();out.textContent="Local shop account created. Open pilot merchant to sign in.";}catch(e){out.textContent=e.message;}finally{btn.disabled=false;}
  };
 }
 if(route==="existing"){
  const restore=document.createElement("details");
  restore.innerHTML='<summary>Restore a shop</summary><form><label>Private shop backup<input type="file" name="backup" accept=".json" required></label><label>Test email ID<input type="email" name="email" required></label><label>Test passphrase<input type="password" name="password" required></label><button class="primary">Restore shop</button><output aria-live="polite"></output></form>';
  section.querySelector("#pilot-accounts").before(restore);
  const form=restore.querySelector("form");
  form.onsubmit=async e=>{e.preventDefault();const f=new FormData(form),out=form.querySelector("output"),btn=form.querySelector("button");btn.disabled=true;try{const file=f.get("backup");if(file.size>8192)throw Error("Invalid backup size.");await restoreShopBackup(await file.text(),f.get("email"),f.get("password"));form.reset();await render();out.textContent="Shop restored.";}catch(e){out.textContent=e.message;}finally{btn.disabled=false;}};
 }
 render().catch(e=>section.querySelector("#pilot-accounts").textContent=e.message);
 void renderDirectory();
}
