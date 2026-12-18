const main = document.querySelector("main"),
  params = new URLSearchParams(location.search),
  op = params.get("account") || "home",
  shop = params.get("shop") || "",
  code = location.hash.slice(1);
if (code) history.replaceState(null, "", location.search);
const esc = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");
async function api(action, data = {}) {
  const r = await fetch("/api/v1/auth/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const b = await r.json();
  if (!r.ok) throw Error(b.error);
  return b;
}
const portal = (s, r = "customer") =>
  location.origin + "/smart-print/?" + r + "=" + s;
function action(parent, label, fn) {
  const btn = document.createElement("button");
  btn.textContent = label;
  parent.append(btn);
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      await fn(btn);
    } catch (e) {
      alert(e.message);
    } finally {
      btn.disabled = false;
    }
  };
}
const date = (x) => (x ? new Date(x).toLocaleString() : "Never");
async function show() {
  if (params.size !== new Set(params.keys()).size)
    throw Error("Duplicate parameters");
  if (op === "home") {
    main.innerHTML = `<div class="hero"><span class="tag">FOR LOCAL PRINT SHOPS</span><h1>Send your files.<br>Skip the wait.</h1><p>Choose a nearby shop, check the price and collect your prints with a token.</p><div class="row"><a class="btn" href="?account=create">Create account →</a><a href="?account=login">Merchant login</a></div></div>
 <div class="grid"><section><strong>01 / Scan</strong><h2>One shop, one link</h2>Share a counter QR. Customers can start without signing up.</section><section><strong>02 / Choose</strong><h2>See the cost</h2>Set pages and copies before sending. Ten sides at ₹1 each cost ₹10.</section><section><strong>03 / Collect</strong><h2>Follow the queue</h2>Shops receive files in their browser and update customers as prints become ready.</section></div><details><summary>Where are files kept?</summary>Files stay in participating browsers. Encrypted transfers may pass through a relay. Order details are kept on the server. Ask the shop about local downloads.</details><details><summary>Can I close the page?</summary>Keep it open until your token arrives. If the shop is offline, reopen on this device to retry.</details>`;
    return;
  }
  if (op === "existing") {
    const shops = await api(op);
    main.innerHTML =
      '<h1>Find a print shop</h1><input aria-label="Search shops" placeholder="Search by shop name"><div class="grid"></div>';
    const input = main.querySelector("input");
    input.oninput = () =>
      (main.querySelector(".grid").innerHTML =
        shops
          .filter((s) =>
            s.name.toLowerCase().includes(input.value.toLowerCase()),
          )
          .map(
            (s) =>
              `<section><h2>${esc(s.name)}</h2>${esc(s.contact)} · ${esc(s.hours)}<p><a href="${portal(s.slug)}">${s.slug} →</a></p></section>`,
          )
          .join("") || "<p>No matching public shops. Ask for a shop link.</p>");
    input.oninput();
    return;
  }
  const titles = {
    create: "Create your shop",
    login: "Merchant login",
    "forgot-password": "Request password reset",
    "reset-password": "Set new password",
    "verify-email": "Verify email",
    resend: "Resend verification",
  };
  if (Object.hasOwn(titles, op)) {
    const pass = ["create", "login", "reset-password"].includes(op);
    main.innerHTML = `<section class="narrow"><h1>${titles[op]}</h1>${esc(shop)}<form>${op === "create" ? "<label>Shop name<input name=name required minlength=2 maxlength=80></label>" : ""}${!["verify-email", "reset-password"].includes(op) ? "<label>Email<input type=email name=email required></label>" : ""}${pass ? "<label>Password · 12–128 characters<input type=password name=password minlength=12 maxlength=128 required></label>" : ""}${op === "login" ? "<label><input type=checkbox name=remember checked> Remember me on this trusted device</label>" : ""}<button class=primary>${titles[op]}</button><output></output></form><p><a href="?account=login">Sign in</a> · <a href="?account=create">Register</a></p><a href="?account=forgot-password">Forgot password?</a> · <a href="?account=resend">Resend link</a></section>`;
    const form = main.querySelector("form");
    form.onsubmit = async (e) => {
      e.preventDefault();
      const btn = form.querySelector("button");
      btn.disabled = true;
      try {
        const r = await api(op, {
          ...Object.fromEntries(new FormData(form)),
          shop,
          code,
        });
        form.reset();
        if (op === "login")
          location.href = shop
            ? portal(r.slug, "merchant")
            : "?account=profile";
        else form.querySelector("output").textContent = r.message;
      } catch (e) {
        form.querySelector("output").textContent = e.message;
      } finally {
        btn.disabled = false;
      }
    };
    return;
  }
  if (!["admin", "profile", "settings"].includes(op))
    throw Error("Unknown account page");
  const u = await api("me");
  if (op === "admin") {
    main.innerHTML = "<h1>Account administration</h1>";
    for (const s of await api("admin")) {
      const el = document.createElement("section");
      main.append(el);
      el.textContent = `${s.name} · ${s.id} · ${s.email} · Joined ${date(s.created)} · Last login ${date(s.lastLogin)} · ${s.verified ? "Verified" : "Unverified"}`;
      if (s.id !== u.id)
        action(el, s.active ? "Suspend" : "Activate", async () => {
          if (confirm("Change account access?")) {
            await api("admin", { id: s.id, active: !s.active });
            location.reload();
          }
        });
    }
    return;
  }
  main.innerHTML = `<h1>${esc(u.name)}</h1>${esc(u.email)} · <small>${u.id}</small><div class=grid></div><section><h2>Public shop details</h2><label>Contact or address<input id=contact maxlength=140 value="${esc(u.contact)}"></label><label>Opening hours<input id=hours maxlength=140 value="${esc(u.hours)}"></label><label><input id=listed type=checkbox ${u.listed ? "checked" : ""}> Include in public directory</label></section><details><summary>Signed-in devices</summary></details>${u.admin ? '<a href="?account=admin">Admin</a>' : ""}`;
  action(main.querySelector("section"), "Save details", async (btn) => {
    await api("settings", {
      contact: document.querySelector("#contact").value,
      hours: document.querySelector("#hours").value,
      listed: document.querySelector("#listed").checked,
    });
    btn.textContent = "Saved";
  });
  for (const s of u.sessions) {
    const p = document.createElement("p");
    main.querySelector("details").append(p);
    p.textContent =
      (s.device === u.device
        ? "This device"
        : "Session " + s.device.slice(0, 6)) +
      " · " +
      date(s.start) +
      " to " +
      date(s.expires);
    action(p, "Revoke", async () => {
      await api("revoke", { device: s.device });
      location.reload();
    });
  }
  for (const role of ["customer", "merchant"]) {
    const link = portal(u.slug, role),
      el = document.createElement("section");
    main.querySelector(".grid").append(el);
    const { src } = await api("qr", { role });
    el.innerHTML = `<h2>${role === "customer" ? "Customer orders" : "Merchant dashboard"}</h2><a href="${link}">${link}</a><br><img alt="${role} QR" width=200 src="${src}"><br><a download="${role}.png" href="${src}">Download QR</a> `;
    action(el, "Copy link", async (btn) => {
      await navigator.clipboard.writeText(link);
      btn.textContent = "Copied";
    });
    if (navigator.share)
      action(el, "Share", () => navigator.share({ url: link }));
  }
  action(main, "Sign out", async () => {
    await api("logout");
    location.href = "?";
  });
  action(main, "Sign out everywhere", async () => {
    if (confirm("Revoke all sessions?")) {
      await api("revoke", { device: "all" });
      location.href = "?";
    }
  });
}
show().catch((e) => {
  main.textContent = e.message + " ";
  action(main, "Sign in", () => (location.href = "?account=login"));
});
