import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (path) => fs.readFileSync(path, "utf8");
const css = read("styles/main/08-auth-template.css");
const profileCss = read("styles/main/09-complete-profile.css");
const auth = read("scripts/app-main.js");
const captcha = read("scripts/core/auth-turnstile.js");
const index = read("index.html");
const privacy = read("privacy.html");

test("login sizing has distinct laptop, tablet, and phone rules with scroll-safe cards", () => {
  assert.match(css, /@media \(min-width: 521px\)/);
  assert.match(css, /@media \(max-width: 520px\)/);
  assert.match(css, /padding: 88px 20px 24px/);
  assert.match(css, /padding: 76px 10px 16px/);
  assert.match(css, /height: min\(760px, calc\(100dvh - 112px\)\)/);
  assert.match(css, /height: min\(700px, calc\(100dvh - 92px\)\)/);
  assert.match(css, /overflow-y: auto/);
});

test("forgot-password requests a CAPTCHA token and uses the recovery redirect", () => {
  const resetFlow = auth.slice(auth.indexOf('$("#jc-reset-password-request")'), auth.indexOf('wire("#password-recovery-form"'));
  assert.match(resetFlow, /getAuthCaptchaToken\("jc-login-turnstile"\)/);
  assert.match(resetFlow, /resetPasswordForEmail\(email/);
  assert.match(resetFlow, /redirectTo: JC_PUBLIC_ORIGIN \+ "\/login\?mode=recovery"/);
  assert.match(resetFlow, /captchaToken,/);
  assert.match(resetFlow, /resetAuthCaptcha\("jc-login-turnstile"\)/);
  assert.match(captcha, /Complete the security check before continuing/);
  assert.match(captcha, /callback: \(token\) => \{ state\.token = token; \}/);
});

test("recovery URL opens password update form after redirect", () => {
  assert.match(auth, /new URLSearchParams\(location\.search\)\.get\("mode"\) === "recovery"/);
  assert.match(auth, /new URLSearchParams\(location\.hash\.slice\(1\)\)\.get\("type"\) === "recovery"/);
  assert.match(auth, /if \(event === "PASSWORD_RECOVERY"\)/);
  assert.match(index, /id="password-recovery-form" style="display:none"/);
});

test("privacy policy explains how to request account and data deletion", () => {
  assert.match(privacy, /Request deletion of your data/);
  assert.match(privacy, /mailto:info@juriscraftpakistan\.com\?subject=JurisCraft%20data%20deletion%20request/);
  assert.match(privacy, /registered to your account/);
  assert.match(privacy, /delete or de-identify the account data we control/);
  assert.match(privacy, /payment-record obligations/);
});

test("OAuth profile completion uses live JurisCraft branding and responsive page styling", () => {
  assert.match(index, /href="\/styles\/main\/09-complete-profile\.css"/);
  assert.match(index, /id="cp-brand-logo"/);
  assert.match(index, /id="cp-brand-name"/);
  assert.match(index, /class="jc-dynamic-brand-logo"/);
  assert.doesNotMatch(index, /Scales of Justice/);
  assert.match(auth, /document\.querySelectorAll\("\.jc-dynamic-brand-logo"\)/);
  assert.match(auth, /document\.querySelectorAll\("\.jc-dynamic-brand-title"\)/);
  assert.match(profileCss, /@media \(max-width: 760px\)/);
  assert.match(profileCss, /@media \(max-width: 520px\)/);
  for (const id of ["cp-name", "cp-role", "cp-student-card-file", "cp-lawyer-block", "cp-btn"]) {
    assert.match(index, new RegExp(`id="${id}"`));
  }
});
