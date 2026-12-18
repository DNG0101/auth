import http from "node:http";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import {
  randomUUID,
  randomBytes,
  createHash,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { isMainThread } from "node:worker_threads";
import mail from "nodemailer";
import QR from "qrcode";
process.umask(0o077);
const env = process.env,
  prod =
    env.NODE_ENV === "production" ||
    Boolean(env.ORIGIN?.startsWith("https://"));
export const origin = env.ORIGIN || "http://127.0.0.1:3100";
const secure = origin.startsWith("https://");
if (
  new URL(origin).origin !== origin ||
  (!secure && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) ||
  ((prod || secure) &&
    (!secure || (!env.SMTP_URL && !env.RESEND_API_KEY) || !env.MAIL_FROM))
)
  throw Error("Check ORIGIN and mail configuration");
const smtp = env.SMTP_URL ? mail.createTransport(env.SMTP_URL) : null;
const localSignup =
  !prod && !smtp && !env.RESEND_API_KEY && env.TEST_MAIL !== "1";
if (
  env.BIND_PUBLIC === "1" &&
  (!prod || !secure || !env.DB || env.DB === ":memory:")
)
  throw Error(
    "Public binding requires persistent storage and production HTTPS",
  );
export const db = new DatabaseSync(env.DB || "private.sqlite");
db.exec(`pragma journal_mode=WAL;
create table if not exists shops(id text primary key, slug text unique, name text, email text unique, salt text, digest blob, verified integer, active integer default 1, created integer, lastLogin integer, contact text default '', hours text default '', listed integer default 0);
create table if not exists sessions(key text primary key, id text, device text unique, start integer, expires integer, trusted integer);
create table if not exists branding(id text primary key,phone text,whatsapp text,logo text);
create table if not exists codes(key text primary key,id text, purpose text, expires integer, unique(id,purpose));`);
export const one = (q, ...a) => db.prepare(q).get(...a),
  all = (q, ...a) => db.prepare(q).all(...a),
  run = (q, ...a) => db.prepare(q).run(...a);
export function check(v, msg = "Invalid request", status = 400) {
  if (!v) throw Object.assign(Error(msg), { status });
}
export const hash = (x) => createHash("sha256").update(x).digest("hex");
const secret = () => randomBytes(32).toString("hex"),
  hour = 3600000,
  day = 24 * hour,
  cookie = secure ? "__Host-print" : "localPrint";
const idle = Number(env.IDLE_DAYS || 30) * day,
  absolute = Number(env.MAX_DAYS || 90) * day;
check(idle > 0 && absolute >= idle && Number.isFinite(absolute));
const sessionToken = (req) => {
  const values=(req.headers.cookie || "").split(";").map(part=>part.trim())
    .filter(part=>part.startsWith(cookie+"="));
  const token=values.length===1?values[0].slice(cookie.length+1):"";
  return /^[a-f0-9]{64}$/.test(token)?token:"";
};
const key = (req) => hash(sessionToken(req));
export function session(req, slug) {
  const now=Date.now();
  const user = one(
    "select shops.*,device,start,trusted,expires from sessions join shops using(id) where key=? and expires>? and start<=? and start>? and (trusted=1 or start>?) and verified and active",
    key(req),now,now,now-absolute,now-8*hour,
  );
  check(
    user && (!slug || user.slug === slug),
    "Sign in with the correct shop account",
    401,
  );
  return user;
}
function issue(res, id, trusted, start = Date.now()) {
  const token = secret(),
    expires = Math.min(
      start + absolute,
      Date.now() + (trusted ? idle : 8 * hour),
    );
  run(
    "insert into sessions values(?,?,?,?,?,?)",
    hash(token),
    id,
    randomUUID(),
    start,
    expires,
    +trusted,
  );
  setCookie(
    res,
    token,
    trusted ? Math.floor((expires - Date.now()) / 1000) : null,
  );
}
// Extend a trusted session without invalidating its existing WebSockets or
// changing the receiving device identifier. Login still creates a new secret.
export function renewSession(req, res, user) {
  const now = Date.now();
  if (!user.trusted || user.expires - now >= idle / 2) return;
  const expires = Math.min(user.start + absolute, now + idle);
  if (expires <= user.expires) return;
  const updated = run(
    "update sessions set expires=? where key=? and expires>? and device=?",
    expires,
    key(req),
    now,
    user.device,
  );
  if (updated.changes)
    setCookie(res, sessionToken(req), Math.floor((expires - now) / 1000));
}
function setCookie(res, value, age) {
  res.setHeader(
    "Set-Cookie",
    cookie +
      "=" +
      value +
      "; Path=/; HttpOnly; SameSite=Lax" +
      (secure ? "; Secure" : "") +
      (age === null ? "" : "; Max-Age=" + age),
  );
}
const buckets = new Map();
export function limit(k, n, ms = 60000) {
  let b = buckets.get(k);
  if (!b || b.end < Date.now())
    buckets.set(k, (b = { count: 0, end: Date.now() + ms }));
  check(++b.count <= n, "Please wait before trying again", 429);
}
setInterval(() => {
  for (const [k, b] of buckets) if (b.end < Date.now()) buckets.delete(k);
  for (const t of ["codes", "sessions"])
    run("delete from " + t + " where expires<=?", Date.now());
}, 60000).unref();
let pending = 0;
async function derive(p, salt) {
  check(
    typeof p === "string" && p.length >= 12 && p.length <= 128,
    "Use 12–128 characters",
  );
  check(pending < 2, "Server busy, retry shortly", 503);
  pending++;
  try {
    return await promisify(scrypt)(p, salt, 64, {
      N: 131072,
      r: 8,
      p: 1,
      maxmem: 192 * 1024 * 1024,
    });
  } finally {
    pending--;
  }
}
async function dispatch(user, purpose) {
  const token = secret();
  run(
    "insert or replace into codes values(?,?,?,?)",
    hash(token),
    user.id,
    purpose,
    Date.now() + hour,
  );
  const text = origin + "/auth/?account=" + purpose + "#" + token;
  if (smtp)
    await smtp.sendMail({
      from: env.MAIL_FROM,
      to: user.email,
      subject: "Smart Print • " + purpose,
      text,
    });
  else if (env.RESEND_API_KEY) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + env.RESEND_API_KEY,
      },
      body: JSON.stringify({
        from: env.MAIL_FROM,
        to: [user.email],
        subject: "Smart Print • " + purpose,
        text,
      }),
    });
    check(
      response.ok,
      "Email delivery unavailable. Please try again later.",
      503,
    );
  } else if (env.TEST_MAIL === "1" && !prod) outbox.set(user.email, text);
}
export const outbox = new Map();
export const publicFields = "id,name,slug,hours,contact";
export function shop(slug) {
  const s = one(
    "select " +
      publicFields +
      " from shops where slug=? and verified and active",
    slug,
  );
  check(s, "Shop unavailable", 404);
  return {
    ...s,
    ...one("select phone,whatsapp,logo from branding where id=?", s.id),
  };
}
async function auth(op, b, req, res) {
  const email = String(b.email || "")
      .trim()
      .toLowerCase(),
    now = Date.now(),
    salt = secret();
  if (op === "existing")
    return all(
      "select " +
        publicFields +
        " from shops where verified and active and listed order by name limit 500",
    );
  if (op === "existing-private") {
    const u = session(req);
    const fields = "id,slug,name,email,verified,active,created,lastLogin,listed";
    const isAdmin = u.email === env.ADMIN_EMAIL && now - u.start < 900000;
    return {
      scope: isAdmin ? "administrator" : "own",
      accounts: isAdmin
        ? all("select " + fields + " from shops order by created desc limit 500")
        : all("select " + fields + " from shops where id=?", u.id),
    };
  }
  if (["create", "login", "forgot-password", "resend"].includes(op)) {
    limit(req.client + "identity", 25, 900000);
    limit(hash(email) + op, 8, 900000);
    check(
      email.length <= 254 &&
        /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email),
      "Invalid email",
    );
    const u = one("select * from shops where email=?", email);
    if (op === "login") {
      const digest = await derive(b.password, u?.salt || salt);
      check(
        u &&
          timingSafeEqual(digest, u.digest) &&
          u.active &&
          u.verified &&
          (!b.shop || u.slug === b.shop) &&
          one(
            "select id from shops where id=? and digest=? and active and verified",
            u.id,
            digest,
          ),
        "Check credentials, shop and verification",
        401,
      );
      run("delete from sessions where key=?", key(req));
      issue(res, u.id, !!b.remember);
      run("update shops set lastLogin=? where id=?", now, u.id);
      return { slug: u.slug };
    }
    const response = {
      message: "If eligible, check your email for a link valid for one hour. If it does not arrive, use Resend verification or Forgot password.",
    };
    if (op === "create") {
      const name = String(b.name || "").trim();
      check(name.length >= 2 && name.length <= 80, "Check shop name");
      const digest = await derive(b.password, salt);
      if (u || one("select id from shops where email=?", email))
        return response;
      const base =
        name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "") || "shop";
      let slug = base,
        i = 1;
      while (one("select id from shops where slug=?", slug))
        slug = base + "-" + ++i;
      const id = randomUUID();
      run(
        "insert into shops(id,slug,name,email,salt,digest,verified,created) values(?,?,?,?,?,?,?,?)",
        id,
        slug,
        name,
        email,
        salt,
        digest,
        +localSignup,
        now,
      );
      if (localSignup) return { message: "Local mode • You can sign in now." };
      await dispatch({ id, email }, "verify-email");
    } else if (
      u &&
      u.active &&
      Boolean(u.verified) === (op === "forgot-password")
    )
      await dispatch(u, u.verified ? "reset-password" : "verify-email");
    return response;
  }
  if (["verify-email", "reset-password"].includes(op)) {
    const k = hash(String(b.code)),
      c = one(
        "select * from codes where key=? and purpose=? and expires>?",
        k,
        op,
        now,
      );
    check(c, "Link invalid or expired");
    const d = op === "reset-password" ? await derive(b.password, salt) : null;
    db.exec("begin immediate");
    try {
      check(
        run("delete from codes where key=? and id=? and purpose=? and expires>?", k,c.id,op,Date.now()).changes,
        "Link invalid or expired",
      );
      check(one("select id from shops where id=? and active",c.id),"Account unavailable",403);
      if (d) {
        run("delete from sessions where id=?", c.id);
        run("update shops set salt=?,digest=? where id=?", salt, d, c.id);
      } else run("update shops set verified=1 where id=?", c.id);
      db.exec("commit");
    } catch (e) {
      db.exec("rollback");
      throw e;
    }
    return { message: "Success. Sign in to continue." };
  }
  if (op === "logout") {
    run("delete from sessions where key=?", key(req));
    setCookie(res, "", 0);
    return {};
  }
  const u = session(req),
    admin = u.email === env.ADMIN_EMAIL;
  if (op === "me") {
    renewSession(req, res, u);
    return {
      ...shop(u.slug),
      email: u.email,
      listed: u.listed,
      admin,
      device: u.device,
      sessions: all(
        "select device,start,expires from sessions where id=? and expires>?",
        u.id,
        now,
      ),
    };
  }
  if (op === "settings") {
    const name = b.name ?? u.name;
    const previous = one("select * from branding where id=?", u.id);
    const phone = b.phone ?? previous?.phone ?? "",
      whatsapp = b.whatsapp ?? previous?.whatsapp ?? "",
      logo = b.logo ?? previous?.logo ?? "";
    check(
      [phone, whatsapp].every(
        (x) => typeof x === "string" && (!x || /^[1-9][0-9]{7,14}$/.test(x)),
      ),
      "Enter phone numbers with country code and digits only",
    );
    check(
      typeof logo === "string" &&
        (!logo ||
          (logo.length < 42000 &&
            /^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/.test(logo))),
      "Invalid shop logo",
    );
    check(
      typeof name === "string" && name.trim().length >= 2 && name.length <= 80,
      "Check shop name",
    );
    check(
      [b.contact, b.hours].every(
        (s) => typeof s === "string" && s.length <= 140,
      ),
    );
    run(
      "update shops set name=?,contact=?,hours=?,listed=? where id=?",
      name,
      b.contact,
      b.hours,
      +!!b.listed,
      u.id,
    );
    run(
      "insert or replace into branding values(?,?,?,?)",
      u.id,
      phone,
      whatsapp,
      logo,
    );
    return {};
  }
  if (op === "revoke") {
    check(b.device==="all" || (typeof b.device==="string"&&/^[a-f0-9-]{36}$/.test(b.device)),"Invalid device");
    if (b.device === "all") run("delete from sessions where id=?", u.id);
    else run("delete from sessions where id=? and device=?", u.id, b.device);
    if(b.device==="all"||b.device===u.device)setCookie(res,"",0);
    return {};
  }
  if (op === "qr") {
    check(["customer", "merchant"].includes(b.role));
    return {
      src: await QR.toDataURL(
        origin + "/smart-print/?" + b.role + "=" + u.slug,
        { width: 320 },
      ),
    };
  }
  check(
    op === "admin" && admin && now - u.start < 900000,
    "Administrator must sign in again",
    403,
  );
  if (b.id) {
    check(b.id !== u.id && typeof b.active === "boolean");
    db.exec("begin immediate");
    try{
      run("update shops set active=? where id=?", +b.active, b.id);
      run("delete from sessions where id=?", b.id);
      run("delete from codes where id=?", b.id);
      db.exec("commit");
    }catch(e){db.exec("rollback");throw e;}
  }
  return all(
    "select name,id,email,slug,created,verified,active,lastLogin from shops",
  );
}
export function serve(print, assets = {}) {
  const files = {
    "/auth/": "./public/index.html",
    "/auth/app.js": "./public/app.js",
    "/auth/style.css": "./public/style.css",
    ...assets,
  };
  return http.createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; img-src 'self' data: blob:; worker-src 'self' blob:; connect-src 'self' " +
        origin.replace(/^http/, "ws") +
        "; style-src 'self' 'unsafe-inline'",
    );
    try {
      if (req.url === "/healthz" && req.method === "GET") {
        one("select 1");
        res.end("ok");
        return;
      }
      check(req.headers.host === new URL(origin).host);
      const path = new URL(req.url, origin).pathname;
      if (req.method === "GET") {
        if (["/", "/auth", "/smart-print"].includes(path)) {
          res.writeHead(302, {
            Location:
              path === "/" ? "/auth/" : req.url.replace(path, path + "/"),
          });
          return res.end();
        }
        check(Object.hasOwn(files, path), "Page missing", 404);
        res.setHeader(
          "Content-Type",
          path.endsWith("/")
            ? "text/html; charset=utf-8"
            : path.endsWith(".css")
              ? "text/css"
              : path.endsWith(".webmanifest")
                ? "application/manifest+json"
                : path.endsWith(".svg")
                  ? "image/svg+xml"
                  : "text/javascript",
        );
        return res.end(readFileSync(new URL(files[path], import.meta.url)));
      }
      check(
        req.method === "POST" &&
          req.headers.origin === origin &&
          req.headers["content-type"] === "application/json",
        "Origin or method rejected",
        403,
      );
      req.client = prod
        ? req.headers["x-real-ip"] || req.socket.remoteAddress
        : req.socket.remoteAddress;
      limit(req.client, 900);
      let body = "";
      req.setEncoding("utf8");
      for await (const part of req) {
        body += part;
        check(body.length <= 65536);
      }
      const b = JSON.parse(body);
      check(b && typeof b === "object" && !Array.isArray(b));
      const [, api, v, group, op, ...tail] = path.split("/");
      check(api === "api" && v === "v1" && !tail.length);
      const handler =
        group === "auth" ? auth : group === "print" ? print : null;
      check(handler, "Unknown API", 404);
      const result = await handler(op, b, req, res);
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(result));
    } catch (e) {
      res.statusCode = e.status || (e instanceof SyntaxError ? 400 : 500);
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(
        JSON.stringify({
          error: e.status ? e.message : "Request failed",
          reference: randomUUID(),
        }),
      );
    }
  });
}
export function start(server) {
  return server.listen(
    Number(env.PORT || 3100),
    env.BIND_PUBLIC === "1" ? "0.0.0.0" : "127.0.0.1",
  );
}
if (import.meta.main && isMainThread) start(serve());
