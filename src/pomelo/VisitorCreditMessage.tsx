import { useEffect, useState } from "react";
import { visitorMessage } from "./visitor-messages";

const configUrl = "https://chat.pomelostem.com/chat-config";
const signupUrl = "https://chat.pomelostem.com/chat-signup";
const languages = ["en", "zh-CN", "ms"];
const keys = ["exhausted", "insufficient"] as const;

export async function isSignupOpen(): Promise<boolean> {
  try {
    const response = await fetch(configUrl, { method: "GET", credentials: "omit", cache: "no-store" });
    return response.status === 200 && (await response.json())?.signup === true;
  } catch {
    return false;
  }
}

const openCopy = {
  en: {
    exhausted: "Your free trial AI points are used up. ",
    insufficient: "There aren't enough free trial AI points for this request. ",
    link: "Register a Pomelo account by email",
    rest: ", usable in all Pomelo apps. Eligible new accounts get 500 AI credits after verification, subject to daily and monthly limits. Then sign in here using the sign-in button. Your work is saved on this device.",
  },
  "zh-CN": {
    exhausted: "免费试用 AI 积分已用完。",
    insufficient: "剩余免费试用 AI 积分不足以处理此请求。",
    link: "通过邮箱注册 Pomelo 账号",
    rest: "，即可在所有 Pomelo 应用中使用。符合条件的新账号验证后可获得 500 AI 积分，受每日和每月限额限制。然后使用本应用的登录按钮登录。您的内容已保存在此设备上。",
  },
  ms: {
    exhausted: "Mata AI percubaan percuma anda telah habis. ",
    insufficient: "Mata AI percubaan percuma anda tidak mencukupi untuk permintaan ini. ",
    link: "Daftar akaun Pomelo melalui e-mel",
    rest: ", yang boleh digunakan dalam semua aplikasi Pomelo. Akaun baharu yang layak mendapat 500 kredit AI selepas pengesahan, tertakluk pada had harian dan bulanan. Kemudian log masuk di sini menggunakan butang log masuk. Kerja anda disimpan pada peranti ini.",
  },
} as const;

/** Preserve the original text until registration is confirmed open. */
export function VisitorCreditMessage({ message, language }: { message: string; language: string }) {
  const match = keys.flatMap(key => languages.map(lang => ({ key, text: visitorMessage(key, lang) })))
    .find(({ text }) => message.includes(text));
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!match) return;
    let active = true;
    setOpen(false);
    void isSignupOpen().then(value => { if (active) setOpen(value); });
    return () => { active = false; };
  }, [Boolean(match)]);
  if (!match || !open) return message;
  const copy = openCopy[language === "zh-CN" ? "zh-CN" : language === "ms" ? "ms" : "en"];
  const index = message.indexOf(match.text);
  return <>{message.slice(0, index)}{copy[match.key]}<a href={signupUrl} target="_blank" rel="noopener noreferrer">{copy.link}</a>{copy.rest}{message.slice(index + match.text.length)}</>;
}
