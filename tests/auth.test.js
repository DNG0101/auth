import test from "node:test";
import assert from "node:assert/strict";
process.env.DB = ":memory:";
process.env.TEST_MAIL = "1";
const { start, serve, origin, outbox, run } = await import("../server.js");
test("Verification, slug ownership, reset and revocation", async (t) => {
  const server = start(serve());
  t.after(() => new Promise(resolve=>server.close(resolve)));
  const email = "private@example.invalid",
    password = crypto.randomUUID(),
    data = { name: "Test Shop", email, password, remember: true };
  let cookie = "";
  async function call(op, b = {}, status = 200, site = origin) {
    const r = await fetch(origin + "/api/v1/auth/" + op, {
      method: "POST",
      headers: { origin: site, cookie, "content-type": "application/json" },
      body: JSON.stringify(b),
    });
    assert.equal(r.status, status, op);
    if (r.headers.has("set-cookie")) {
      const value = r.headers.get("set-cookie");
      assert.match(value, /HttpOnly/);
      cookie = value.split(";")[0];
    }
    return r.json();
  }
  await call("create", data, 403, "https://invalid.example");
  await call("create", { ...data, password: "a" }, 400);
  await call("create", data);
  await call("existing-private", {}, 401);
  await call("login", data, 401);
  const code = outbox.get(email).split("#")[1];
  await call("verify-email", { code });
  await call("verify-email", { code }, 400);
  await call("login", { ...data, shop: "other" }, 401);
  await call("login", { ...data, password: crypto.randomUUID() }, 401);
  await call("login", data);
  const me = await call("me");
  assert.equal(me.slug, "test-shop");
  assert(!me.digest);
  const own = await call("existing-private");
  assert.equal(own.scope, "own");
  assert.equal(own.accounts.length, 1);
  assert.equal(own.accounts[0].email, email);
  for (const forbidden of ["password","digest","salt"]) assert(!Object.hasOwn(own.accounts[0], forbidden));
  const oldCookie = cookie;
  const nearExpiry = Date.now() + 60_000;
  run("update sessions set expires=? where device=?", nearExpiry, me.device);
  const renewed = await call("me");
  assert.equal(cookie, oldCookie, "renewal must not disconnect open sockets");
  assert.equal(renewed.device, me.device, "receiving device must stay stable");
  assert(renewed.sessions.find((s) => s.device === me.device).expires > nearExpiry);
  await call("me", [], 400);
  await call(
    "settings",
    { listed: true, hours: "9–5", contact: "", phone: "invalid" },
    400,
  );
  await call("settings", {
    listed: true,
    hours: "9–5",
    contact: "",
    name: "Test Shop Updated",
    phone: "910000000000",
  });
  const updated = await call("me");
  assert.equal(updated.slug, "test-shop");
  assert.equal(updated.name, "Test Shop Updated");
  assert.equal(updated.phone, "910000000000");
  assert(!JSON.stringify(await call("existing")).includes(email));
  await call("forgot-password", { email });
  const newPass = crypto.randomUUID();
  await call("reset-password", {
    code: outbox.get(email).split("#")[1],
    password: newPass,
  });
  await call("me", {}, 401);
  await call("login", data, 401);
  await call("login", { ...data, password: newPass });
  await call("revoke", { device: "all" });
  await call("me", {}, 401);
  await call("login", { ...data, password: newPass });
  run("update shops set active=0");
  await call("me", {}, 401);
});

test("Independent browsers, public registry, session boundaries and revocation", async (t)=>{
  const server=start(serve());t.after(()=>new Promise(resolve=>server.close(resolve)));
  const email="cross-browser@example.invalid",password=crypto.randomUUID(),data={name:"Cross Browser Shop",email,password,remember:true};
  let cookie="";
  async function call(op,b={},status=200){
    const r=await fetch(origin+"/api/v1/auth/"+op,{method:"POST",headers:{origin,cookie,"content-type":"application/json"},body:JSON.stringify(b)});
    assert.equal(r.status,status,op);
    const set=r.headers.get("set-cookie");if(set)cookie=set.split(";")[0];
    return r.json();
  }
  await call("create",data);
  await call("verify-email",{code:outbox.get(email).split("#")[1]});
  await call("login",data);
  const a=cookie,me=await call("me");
  await call("settings",{listed:true,hours:"9–5",contact:""});
  cookie="";
  const directory=await call("existing");
  const listed=directory.find(x=>x.slug===me.slug);assert(listed);
  assert.deepEqual(Object.keys(listed).sort(),["contact","hours","id","name","slug"]);
  await call("existing-private",{},401);
  await call("login",{...data,shop:me.slug});
  const b=cookie,other=await call("me");
  assert.notEqual(a,b);assert.notEqual(me.device,other.device);
  assert.equal(other.id,me.id);assert.equal(other.slug,me.slug);
  assert.equal(other.sessions.length,2);
  cookie=b+"; "+b;await call("me",{},401);
  cookie=b;await call("revoke",{device:me.device});
  cookie=a;await call("me",{},401);
  cookie=b;await call("me");
  run("update sessions set start=? where device=?",Date.now()-91*86400000,other.device);
  await call("me",{},401);
  cookie="";await call("login",data);const resetA=cookie;
  cookie="";await call("login",data);const resetB=cookie;
  await call("forgot-password",{email});
  await call("reset-password",{code:outbox.get(email).split("#")[1],password:crypto.randomUUID()});
  cookie=resetA;await call("me",{},401);
  cookie=resetB;await call("me",{},401);
});
