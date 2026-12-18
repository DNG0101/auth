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
    const accountSection = document.createElement("section");
    main.append(accountSection);
    try {
      const listing = await api("existing-private");
      const heading = document.createElement("h2");
      heading.textContent = listing.scope === "administrator" ? "Registered merchant accounts" : "Your registered merchant account";
      accountSection.append(heading);
      for (const account of listing.accounts) {
        const row = document.createElement("article");
        const title = document.createElement("h3");
        title.textContent = account.name;
        const details = document.createElement("p");
        details.textContent = account.email + " · " + (account.active ? "Active" : "Suspended") + " · " + (account.verified ? "Verified" : "Unverified");
        row.append(title,details);
        if (account.active && account.verified) {
          for (const role of ["customer","merchant"]) {
            const link = document.createElement("a");
            link.href = portal(account.slug,role);
            link.textContent = role === "customer" ? "Customer portal" : "Merchant dashboard";
            row.append(link,document.createTextNode(" · "));
          }
        }
        accountSection.append(row);
      }
      const profile = document.createElement("a");
      profile.href = listing.scope === "administrator" ? "?account=admin" : "?account=profile";
      profile.textContent = "Manage accounts";
      accountSection.append(profile);
    } catch {
      const link = document.createElement("a");
      link.href = "?account=login";
      link.textContent = "Sign in to view your registered account";
      accountSection.append(link);
    }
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
    if (form.elements.email) form.elements.email.autocomplete = "email";
    if (op === "login" && form.elements.password) form.elements.password.autocomplete = "current-password";
    if (op === "create" || op === "reset-password") {
      const label = document.createElement("label");
      label.innerHTML =
        "Confirm password<input type=password required autocomplete=new-password minlength=12 maxlength=128>";
      form.querySelector("button").before(label);
    }
    form.onsubmit = async (e) => {
      e.preventDefault();
      const btn = form.querySelector("button");
      btn.disabled = true;
      try {
        const confirmation = form.querySelector("[autocomplete=new-password]");
        if (confirmation && confirmation.value !== form.elements.password.value)
          throw Error("Passwords do not match");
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
        else {
          const output = form.querySelector("output");
          output.textContent = r.message;
          if (["create","verify-email","reset-password"].includes(op)) {
            const next = document.createElement("a");
            next.href = "?account=login";
            next.textContent = op === "create" ? "Sign in after verification" : "Continue to merchant login";
            output.append(document.createElement("br"),next);
          }
        }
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
  main.innerHTML = `<h1>${esc(u.name)}</h1>${esc(u.email)} · <small>${u.id}</small><div class=grid></div><section><h2>Public shop details</h2><label>Shop name<input id=shopname minlength=2 maxlength=80 value="${esc(u.name)}"></label><small>Changing the display name keeps your existing links and QR codes.</small><label>Public phone with country code<input type=tel id=phone placeholder="91…" value="${esc(u.phone)}"></label><label>Public WhatsApp number with country code<input type=tel id=whatsapp placeholder="91…" value="${esc(u.whatsapp)}"></label><label>Public shop logo · PNG or JPEG<input id=logo type=file accept="image/jpeg,image/png"></label><label><input id=removeLogo type=checkbox> Remove logo</label><label>Address<input id=contact maxlength=140 value="${esc(u.contact)}"></label><label>Opening hours<input id=hours maxlength=140 value="${esc(u.hours)}"></label><label><input id=listed type=checkbox ${u.listed ? "checked" : ""}> Include in public directory</label></section><details><summary>Signed-in devices</summary></details>${u.admin ? '<a href="?account=admin">Admin</a>' : ""}`;
  if (u.logo) {
    const logo = new Image();
    logo.alt = "Shop logo";
    logo.src = u.logo;
    main.prepend(logo);
  }
  action(main.querySelector("section"), "Save details", async (btn) => {
    let logo = document.querySelector("#removeLogo").checked
      ? ""
      : u.logo || "";
    const file = document.querySelector("#logo").files[0];
    if (file && !document.querySelector("#removeLogo").checked) {
      if (
        !["image/jpeg", "image/png"].includes(file.type) ||
        file.size > 4 * 1048576
      )
        throw Error("Select a PNG or JPEG under 4 MiB");
      const img = await createImageBitmap(file);
      const tile = document.createElement("canvas");
      tile.width = tile.height = 128;
      const scale = 128 / Math.max(img.width, img.height),
        w = img.width * scale,
        h = img.height * scale;
      const ctx = tile.getContext("2d");
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, 128, 128);
      ctx.drawImage(img, (128 - w) / 2, (128 - h) / 2, w, h);
      img.close();
      logo = tile.toDataURL("image/jpeg", 0.84);
    }
    await api("settings", {
      logo,
      phone: document.querySelector("#phone").value.trim(),
      whatsapp: document.querySelector("#whatsapp").value.trim(),
      name: document.querySelector("#shopname").value.trim(),
      contact: document.querySelector("#contact").value,
      hours: document.querySelector("#hours").value,
      listed: document.querySelector("#listed").checked,
    });
    location.reload();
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
    if (role === "customer") {
      const share = document.createElement("a");
      share.href =
        "https://wa.me/?text=" + encodeURIComponent(u.name + " " + link);
      share.textContent = "Share via WhatsApp";
      share.rel = "noopener noreferrer";
      share.target = "_blank";
      el.append(share);
      action(el, "Print shop poster", async () => {
        const poster = document.createElement("article");
        poster.innerHTML =
          "<h1>" +
          esc(u.name) +
          '</h1><h2>Scan to send your print job</h2><img alt="Customer QR" width="360" src="' +
          src +
          '"><p>' +
          esc(link) +
          "</p><p>" +
          esc(u.hours) +
          " " +
          esc(u.contact) +
          "</p>";
        poster.querySelector("img").style.breakAfter = "auto";
        await poster.querySelector("img").decode();
        document.body.append(poster);
        main.hidden = true;
        try {
          window.print();
        } finally {
          poster.remove();
          main.hidden = false;
        }
      });
    }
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
