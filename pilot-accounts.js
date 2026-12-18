import {createShop,listShops} from "./pilot-identity.js";
import qrCode from "../smart-print/qr.js";
const route=new URLSearchParams(location.search).get("account");
if(["create","existing"].includes(route)){
 const section=document.createElement("section");
 section.id="pilot-panel";
 section.innerHTML='<span class="tag">TEST MODE</span><h1>'+(route==="create"?"Create shop":"My shops")+'</h1><p>'+(route==="create"?"Enter a fictional shop name, test email ending in .invalid and a separate test passphrase.":"Open your merchant page or share your customer link.")+'</p><p class="pilot-note">Saved only on this browser. No real credentials or personal data.</p><div id="pilot-accounts"></div>';
 document.querySelector("main").prepend(section);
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
   target.append(row);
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
 render().catch(e=>section.querySelector("#pilot-accounts").textContent=e.message);
}
