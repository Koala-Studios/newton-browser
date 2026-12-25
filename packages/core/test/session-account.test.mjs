import assert from "node:assert/strict";
import test from "node:test";
import { judgeAddress, parseSessionAccount, showsAccount } from "../src/session-account.ts";

const state = (url, ...accounts) => judgeAddress(url, parseSessionAccount(accounts)).state;

test("an address says whether a page is in the session's store", () => {
  const acme = "https://admin.example.com/store/acme";
  for (const url of [acme, `${acme}/`, `${acme}/products/12?x=1#top`, "https://ADMIN.example.com/store/Acme/orders", "https://admin.example.com/", "https://admin.example.com/store",
    "https://admin.example.com/login?next=/store/other", "https://admin.example.com/accounts/login", "https://admin.example.com/oauth/authorize", "https://admin.example.com/store/login",
    "https://accounts.example.com/lookup", "https://other-site.example/store/other", "about:blank", undefined, "chrome://newtab"]) assert.equal(state(url, acme), "free", String(url));
  for (const url of ["https://admin.example.com/store/other", "https://admin.example.com/store/acme-two/products", "https://admin.example.com/store/other/login", "https://admin.example.com/settings", "https://www.admin.example.com/store/other"]) assert.equal(state(url, acme), "elsewhere", url);
  // Whatever it looks like, a page whose address names another store is no sign-in page on the way.
  assert.deepEqual(["/store/other", "/welcome"].map(path => judgeAddress(`https://admin.example.com${path}`, parseSessionAccount(acme)).named), [true, false]);
  assert.equal(state("https://admin.example.com/store/other", acme, "https://admin.example.com/store/other"), "free", "either of two stores");
});

test("an account can be in the query or behind the hash of an address", () => {
  const ads = "https://ads.example.com/manage?act=12";
  assert.equal(state("https://ads.example.com/audiences?act=12&x=1", ads), "free");
  assert.equal(state("https://ads.example.com/audiences?act=13", ads), "elsewhere");
  assert.equal(state("https://ads.example.com/audiences", ads), "elsewhere", "a page that does not say");
  assert.equal(state("https://ads.example.com/login", ads), "free");
  const reports = "https://reports.example.com/web/#/a12p7";
  assert.equal(state("https://reports.example.com/web/#/a12p7/home?x=1", reports), "free");
  assert.equal(state("https://reports.example.com/web/#/a99p7/home", reports), "elsewhere");
});

test("a site without accounts in its addresses is asked, and what names no account is refused", () => {
  const target = { kind: "semantic", role: "button", name: "Account menu" };
  assert.equal(state("https://mail.example.com/campaigns", { url: "https://www.mail.example.com/", name: "Acme", target }), "ask");
  for (const [raw, why] of [["https://mail.example.com/", /names no account/u], [{ url: "https://mail.example.com/", name: "Acme" }, /go together/u], [{ url: "https://mail.example.com/", name: "Acme", target: { kind: "ref", ref: "e1" } }, /not a ref/u], [[], /1 to 8/u]])
    assert.throws(() => parseSessionAccount(raw), error => error.code === "invalid_arguments" && why.test(error.detail));
});

test("a control shows the account's name, and a longer or shorter one is another account", () => {
  const words = (lines, initials = [], labels = []) => ({ lines, initials, labels });
  for (const shown of [words(["Acme"]), words(["AC", "Acme"], ["AC"]), words(["ACAcme"], ["AC"]), words(["AC ACME"], ["AC"]), words(["Account: Acme"]), words([], [], ["Acme, Account menu"]), words([], [], ["Account menu: Acme"]), words(["Ac\u200bme "])])
    assert.equal(showsAccount(shown, "Acme", "Account menu"), true, JSON.stringify(shown));
  for (const shown of [words(["Acme | Canada"]), words(["UK Acme"]), words(["Acme Two"], ["AT"]), words(["Other"], ["OT"]), words([]), words([], [], ["Account menu"]), words(["MyAcme"])])
    assert.equal(showsAccount(shown, "Acme", "Account menu"), false, JSON.stringify(shown));
  assert.equal(showsAccount(words(["Sample Inc", "ID: Xy12"]), "Xy12"), true, "or its ID");
});
