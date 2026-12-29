import { describe, expect, it } from "vitest";
import { translateVisitorMessage, visitorMessage } from "../src/pomelo/visitor-messages";
import { uiLanguageOptions } from "../src/ui-language-options";

const expected = {
  en: {
    exhausted: "Your free trial AI points are used up.",
    insufficient: "There aren't enough free trial AI points for this request.",
    signIn: "Email sign-up isn't open yet. If you already have a Pomelo account, you can sign in to continue.",
  },
  "zh-CN": {
    exhausted: "免费试用 AI 积分已用完。",
    insufficient: "剩余免费试用 AI 积分不足以处理此请求。",
    signIn: "邮箱注册尚未开放。已有 Pomelo 账号的用户可以登录后继续。",
  },
  ms: {
    exhausted: "Mata AI percubaan percuma anda telah habis.",
    insufficient: "Mata AI percubaan percuma anda tidak mencukupi untuk permintaan ini.",
    signIn: "Pendaftaran melalui e-mel belum dibuka. Jika anda sudah mempunyai akaun Pomelo, anda boleh log masuk untuk meneruskan.",
  },
};

describe.each(uiLanguageOptions.map(({ value }) => value))("visitor limits in %s", language => {
  it.each(["exhausted", "insufficient"] as const)("explains the %s limit and who can sign in", key => {
    const copy = expected[language];
    const localized = visitorMessage(key, language);
    expect(localized).toContain(copy[key]);
    expect(localized).toContain(copy.signIn);
    expect(translateVisitorMessage(visitorMessage(key), language)).toBe(localized);
  });
});
