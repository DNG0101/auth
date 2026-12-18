import qrCode from "../smart-print/qr.js";
const route = new URLSearchParams(location.search).get("account");
const section = document.querySelector("#shops");
const grid = section.querySelector(".grid");
const storage = "smart-print:practice:v1";
const pattern = /^demo-[a-z0-9-]{2,45}-[a-f0-9]{12}$/;
function action(el, label, fn) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.onclick = async () => {
    try {
      await fn(button);
    } catch (e) {
      if (e.name !== "AbortError") alert(e.message);
    }
  };
  el.append(button);
}
function load() {
  return JSON.parse(localStorage.getItem(storage) || "[]").filter(
    (x) => pattern.test(x.slug) && typeof x.name === "string",
  );
}
function render(shop) {
  const card = document.createElement("article");
  const h = document.createElement("h3");
  h.textContent = shop.name;
  const caption = document.createElement("small");
  caption.textContent =
    "Practice shop · " + new Date(shop.date).toLocaleDateString();
  card.append(h, caption);
  const customer = new URL(
    "../smart-print/?customer=" + shop.slug,
    location.href,
  ).href;
  const code = qrCode(0, "M");
  code.addData(customer);
  code.make();
  const image = new Image();
  image.src = code.createDataURL(6);
  image.alt = "Practice customer QR for " + shop.name;
  card.append(document.createElement("br"), image);
  for (const role of ["customer", "merchant"]) {
    const link = document.createElement("a");
    link.href = "../smart-print/?" + role + "=" + shop.slug;
    link.textContent = role === "customer" ? "Customer link" : "Merchant link";
    card.append(
      document.createElement("br"),
      link,
      document.createTextNode(" "),
    );
    action(card, "Copy " + role, async (b) => {
      try {
        await navigator.clipboard.writeText(link.href);
        b.textContent = "Copied";
      } catch {
        prompt("Copy this demo link", link.href);
      }
    });
  }
  const save = document.createElement("a");
  save.download = shop.slug + ".gif";
  save.href = image.src;
  save.textContent = "Download QR";
  card.append(document.createElement("br"), save, document.createElement("br"));
  if (navigator.share)
    action(card, "Share demo", () =>
      navigator.share({ title: shop.name, url: customer }),
    );
  action(card, "Print poster", async () => {
    const poster = document.createElement("article");
    poster.append(
      h.cloneNode(true),
      document.createTextNode(
        "Scan to explore the sample calculator. No orders or uploads.",
      ),
      document.createElement("br"),
      image.cloneNode(),
      document.createElement("br"),
      document.createTextNode(customer),
    );
    poster.querySelector("img").style.breakAfter = "auto";
    await poster.querySelector("img").decode();
    const main = document.querySelector("main");
    document.body.append(poster);
    main.hidden = true;
    try {
      window.print();
    } finally {
      main.hidden = false;
      poster.remove();
    }
  });
  action(card, "Remove from this device", () => {
    if (
      !confirm("Remove this saved entry? Existing demo links will still open.")
    )
      return;
    localStorage.setItem(
      storage,
      JSON.stringify(load().filter((x) => x.slug !== shop.slug)),
    );
    card.remove();
  });
  grid.prepend(card);
}
if (route === "create" || route === "existing") {
  try {
    for (const shop of load()) render(shop);
  } catch {
    section.querySelector("p").textContent =
      "Allow local storage to keep practice shops on this device.";
  }
}
if (route === "create") {
  document.querySelector("#setup").open = false;
  document.querySelector("#intro").textContent =
    "Create a practice shop with its own links and printable QR. This saves a shortcut on this device only. Anyone with the link can open the simulation.";
  const form = document.createElement("form");
  form.innerHTML =
    '<section><label>Sample shop name<input required minlength="2" maxlength="45" placeholder="Example Print Studio" autocomplete="off"></label><p>Use a fictional name. It appears in the link. Do not enter personal details.</p><button class="primary">Create practice shop</button><output></output></section>';
  section.before(form);
  form.onsubmit = (e) => {
    e.preventDefault();
    const name = form.querySelector("input").value.trim();
    const out = form.querySelector("output");
    try {
      const base = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      if (base.length < 2)
        throw Error("Use at least two English letters or digits for the link.");
      const shop = {
        name,
        date: Date.now(),
        slug: "demo-" + base + "-" + crypto.randomUUID().slice(-12),
      };
      const shops = load();
      localStorage.setItem(storage, JSON.stringify([...shops, shop]));
      render(shop);
      form.reset();
      out.textContent = "Practice links created below.";
      grid.firstElementChild.scrollIntoView({ block: "center" });
    } catch (err) {
      out.textContent = err.message;
    }
  };
}
