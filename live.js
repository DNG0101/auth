// Public, non-secret deployment setting. Never place credentials here.
const configUrl = new URL("../auth/deployment.json", location.href);
async function showLiveService() {
  const response = await fetch(configUrl, { cache: "no-cache" });
  if (!response.ok) return;
  const { origin } = await response.json();
  if (!origin) return;
  const base = new URL(origin);
  if (base.protocol !== "https:" || base.origin !== origin || base.hostname.endsWith(".github.io")) return;
  const isAuth = location.pathname.split("/").includes("auth");
  const target = new URL(isAuth ? "/auth/" : "/smart-print/", base);
  const params = new URLSearchParams(location.search);
  if (isAuth) {
    const account = params.get("account");
    if (["create", "existing", "login", "profile", "settings", "forgot-password", "resend"].includes(account))
      target.searchParams.set("account", account);
    const shop = params.get("shop");
    if (account === "login" && shop && /^[a-z0-9-]{1,90}$/.test(shop))
      target.searchParams.set("shop", shop);
  } else {
    for (const role of ["customer", "merchant"]) {
      const slug = params.get(role);
      if (slug && /^[a-z0-9-]{1,90}$/.test(slug)) {
        target.searchParams.set(role, slug);
        break;
      }
    }
  }
  const section = document.createElement("section");
  const title = document.createElement("h2");
  title.textContent = "Live Smart Print";
  const message = document.createElement("p");
  message.textContent = "Open the live service for real accounts, document uploads and printing. This page remains a sample-only walkthrough.";
  const link = document.createElement("a");
  link.className = "btn";
  link.href = target.href;
  link.textContent = "Open live application";
  section.append(title, message, link);
  document.querySelector("main").prepend(section);
}
showLiveService().catch(() => {});
