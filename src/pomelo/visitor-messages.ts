const copy = {
  shortRecording: [
    "Your 100 free AI points cover only a short recording and its notes. Your recording stays on this device.",
    "100 点免费 AI 积分仅够处理短录音及其纪要。录音会保存在此设备上。",
    "100 mata AI percuma anda hanya mencukupi untuk rakaman pendek dan notanya. Rakaman anda kekal pada peranti ini.",
  ],
  exhausted: [
    "Your free trial AI points are used up. Email sign-up isn't open yet. If you already have a Pomelo account, you can sign in to continue. Your work is saved on this device.",
    "免费试用 AI 积分已用完。邮箱注册尚未开放。已有 Pomelo 账号的用户可以登录后继续。您的内容已保存在此设备上。",
    "Mata AI percubaan percuma anda telah habis. Pendaftaran melalui e-mel belum dibuka. Jika anda sudah mempunyai akaun Pomelo, anda boleh log masuk untuk meneruskan. Kerja anda disimpan pada peranti ini.",
  ],
  insufficient: [
    "There aren't enough free trial AI points for this request. Email sign-up isn't open yet. If you already have a Pomelo account, you can sign in to continue. Your work is saved on this device.",
    "剩余免费试用 AI 积分不足以处理此请求。邮箱注册尚未开放。已有 Pomelo 账号的用户可以登录后继续。您的内容已保存在此设备上。",
    "Mata AI percubaan percuma anda tidak mencukupi untuk permintaan ini. Pendaftaran melalui e-mel belum dibuka. Jika anda sudah mempunyai akaun Pomelo, anda boleh log masuk untuk meneruskan. Kerja anda disimpan pada peranti ini.",
  ],
  tooLarge: [
    "This request is too large for free AI. Try a shorter recording or sign in with Pomelo. Your recording is saved on this device.",
    "请求超出免费 AI 的大小限制。请试用较短的录音，或登录 Pomelo。录音已保存在此设备上。",
    "Permintaan ini terlalu besar untuk AI percuma. Cuba rakaman yang lebih pendek atau log masuk dengan Pomelo. Rakaman anda disimpan pada peranti ini.",
  ],
  audioDecodeFailed: [
    "This browser can't read this audio file. Try a different audio file or browser. Your original is saved on this device.",
    "此浏览器无法读取这个音频文件。请换一个音频文件或浏览器再试。原文件已保存在此设备上。",
    "Pelayar ini tidak dapat membaca fail audio ini. Cuba fail audio atau pelayar lain. Fail asal disimpan pada peranti ini.",
  ],
  audioUnsupported: [
    "Free transcription couldn't accept this recording. Your original is saved on this device.",
    "免费转录无法接收这段录音。原文件已保存在此设备上。",
    "Transkripsi percuma tidak dapat menerima rakaman ini. Fail asal disimpan pada peranti ini.",
  ],
  unknown: [
    "Free AI did not return a confirmed result. Points may have been used. Your work is saved on this device.",
    "免费 AI 未返回可确认的结果，可能已使用积分。您的内容已保存在此设备上。",
    "AI percuma tidak mengembalikan hasil yang disahkan. Mata mungkin telah digunakan. Kerja anda disimpan pada peranti ini.",
  ],
  unavailable: [
    "Free AI is unavailable right now. Sign in with Pomelo to continue. Your work is saved on this device.",
    "免费 AI 暂时不可用。请登录 Pomelo 继续，您的内容已保存在此设备上。",
    "AI percuma tidak tersedia buat masa ini. Log masuk dengan Pomelo untuk meneruskan. Kerja anda disimpan pada peranti ini.",
  ],
  busy: [
    "Free AI is busy. Wait a moment before trying again. Your work is saved on this device.",
    "免费 AI 正忙。请稍等片刻再试，您的内容已保存在此设备上。",
    "AI percuma sedang sibuk. Tunggu sebentar sebelum mencuba lagi. Kerja anda disimpan pada peranti ini.",
  ],
  expired: [
    "Your free AI session expired. Confirm again to reconnect. Your work is saved on this device.",
    "免费 AI 会话已过期。请重新确认以连接，您的内容已保存在此设备上。",
    "Sesi AI percuma anda telah tamat. Sahkan sekali lagi untuk menyambung semula. Kerja anda disimpan pada peranti ini.",
  ],
} as const;

export const visitorMessage = (key: keyof typeof copy, language = "en") =>
  copy[key][language === "zh-CN" ? 1 : language === "ms" ? 2 : 0];

export function translateVisitorMessage(message: string, language: string) {
  const match = Object.values(copy).find(([english]) => english === message);
  return match?.[language === "zh-CN" ? 1 : language === "ms" ? 2 : 0];
}
