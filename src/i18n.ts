import type { MemoOutputLanguage } from "./domain/memo-language";

export type UiLanguage = "en" | "zh-CN" | "ms";

/** UI labels only; provider instructions retain their separate English contract. */
export function memoLanguageLabel(value: MemoOutputLanguage, language: UiLanguage): string {
  const labels = {
    meeting: ["Meeting language", "会议语言"],
    en: ["English", "英语"],
    "zh-CN": ["Simplified Chinese", "简体中文"],
    ms: ["Malay", "马来语"],
  } as const;
  const [english, chinese] = labels[value];
  return translateUi(language, english, chinese);
}
// English is the explicit fallback for strings not translated to Malay yet.
const malay: Record<string, string> = {
  "Free AI points left": "Baki mata AI percuma",
  "free pts": "mata percuma",
  "Sign in / Sign up": "Log masuk / Daftar",
  "Sign in": "Log masuk",
  "Sign in with Pomelo": "Log masuk dengan Pomelo",
  " / Sign up": " / Daftar",
  "Sign up now and get 500 AI credit points": "Daftar sekarang untuk mendapat 500 mata kredit AI",
  "Sign in with Pomelo to invite other devices.": "Log masuk dengan Pomelo untuk menjemput peranti lain.",
  "Sign in with Pomelo to use Pi review.": "Log masuk dengan Pomelo untuk menggunakan semakan Pi.",
  "Sign in or sign up with Pomelo": "Log masuk atau daftar dengan Pomelo",
  "Your recording is sent to Pomelo AI using free points. Nothing is sent until you confirm.": "Rakaman anda dihantar kepada Pomelo AI menggunakan mata percuma. Penghantaran bermula selepas anda mengesahkannya.",
  "Uses free AI points": "Menggunakan mata AI percuma",
  "The transcript and meeting details will be sent to Pomelo AI using free points.": "Transkrip dan butiran mesyuarat akan dihantar kepada Pomelo AI menggunakan mata percuma.",
  "Free transcription provides text. Sign in to use a model with speaker labels and timestamps.": "Transkripsi percuma menyediakan teks. Log masuk untuk menggunakan model dengan label penutur dan cap masa.",
  "Pomelo selects the model for free transcription.": "Pomelo memilih model untuk transkripsi percuma.",
  "Selected by Pomelo": "Dipilih oleh Pomelo",
  "Pomelo sign-in is opening soon.": "Log masuk Pomelo akan tersedia tidak lama lagi.",
  "Earlier attempts may have used free AI points. Confirming sends a new request.": "Percubaan terdahulu mungkin telah menggunakan mata AI percuma. Pengesahan menghantar permintaan baharu.",
  "I checked the previous request and authorize a new attempt using free AI points.": "Saya telah menyemak permintaan terdahulu dan membenarkan percubaan baharu menggunakan mata AI percuma.",
  "Review the previous request in Cost & processing before continuing.": "Semak permintaan terdahulu dalam Kos dan pemprosesan sebelum meneruskan.",
  "Overlapping speech detected": "Pertuturan bertindih dikesan",
  "Both neighboring passages are {name}.": "Kedua-dua petikan bersebelahan dituturkan oleh {name}.",
  "Overlapping speech detected · words unattributed": "Pertuturan bertindih dikesan · penutur bagi kata-kata ini belum dikenal pasti",
  "Open navigation": "Buka navigasi", "Close navigation": "Tutup navigasi",
  "Standard memo generation is selected.": "Penjanaan memo standard dipilih.",
  "Clear this option to choose standard memo generation.": "Kosongkan pilihan ini untuk memilih penjanaan memo standard.",
  "Saved locally on this device": "Disimpan pada peranti ini",
  "Storage": "Storan", "About": "Perihal",
  "Dismiss notification": "Tutup pemberitahuan",
  "Dismiss notice for one week": "Tutup notis selama seminggu",
  "Display language": "Bahasa paparan",
  "Workspace": "Ruang kerja", "Your meetings": "Mesyuarat anda", "Needs review": "Perlu semakan",
  "New meeting": "Mesyuarat baharu", "Restore backup": "Pulihkan sandaran", "RECENT MEETINGS": "MESYUARAT TERKINI",
  "View all meetings": "Lihat semua mesyuarat", "View all": "Lihat semua",
  "WORKSPACE": "RUANG KERJA", "Settings & account": "Tetapan dan akaun", "How it works": "Cara penggunaan",
  "Saved on this device · Local storage": "Disimpan pada peranti ini", "All meetings": "Semua mesyuarat",
  "Transcript": "Transkrip", "Speakers": "Penutur", "Meeting notes": "Nota mesyuarat", "Saved locally": "Disimpan secara setempat",
  "Appearance": "Penampilan", "Font family": "Jenis fon", "Font size": "Saiz fon", "Normal": "Biasa", "Large": "Besar", "Extra large": "Sangat besar",
  "Save settings": "Simpan tetapan", "Cancel": "Batal", "Close dialog": "Tutup dialog", "Recording details": "Butiran rakaman",
  "Transcription finished. You can generate notes without confirming speaker names.": "Transkripsi selesai. Anda boleh menjana nota tanpa mengesahkan nama penutur.",
  "Source speaker labels are numbered separately in each recording part.": "Label penutur asal dinomborkan secara berasingan dalam setiap bahagian rakaman.",
  "Local voice matching is incomplete.": "Padanan suara setempat belum selesai.",
  "The original transcription had no speaker labels to group.": "Transkripsi asal tidak mempunyai label penutur untuk dikumpulkan.",
  "Some voices were too different to combine.": "Sesetengah suara terlalu berbeza untuk digabungkan.",
  "The local voice matching status is unavailable.": "Status padanan suara setempat tidak tersedia.",
  "This model returns text only. Choose a transcription model that returns speaker labels and timestamps to use automatic voice matching.": "Model ini hanya mengembalikan teks. Pilih model transkripsi yang mengembalikan label penutur dan cap masa untuk menggunakan padanan suara automatik.",
  "Reattach source": "Lampirkan semula sumber", "Attach audio": "Lampirkan audio", "Transcribe": "Transkripsi",
  "Playback mode": "Mod main balik", "Edit speakers": "Edit penutur", "Immersive playback": "Main balik imersif",
  "Speaker review": "Semakan penutur", "Speaker review queue": "Senarai semakan penutur", "Unconfirmed": "Belum disahkan",
  "Confirmed": "Disahkan", "All": "Semua", "Search speakers": "Cari penutur", "Search name or ID": "Cari nama atau ID",
  "Sort by": "Susun mengikut", "Fragment count": "Bilangan petikan", "Voice review": "Semakan suara", "Speaker identity": "Identiti penutur",
  "Display name": "Nama paparan", "Save name": "Simpan nama", "Confirm name": "Sahkan nama", "Compare with": "Bandingkan dengan",
  "Sample": "Sampel", "Related transcript": "Transkrip berkaitan", "Unknown speaker": "Penutur tidak diketahui",
  "Version": "Versi", "Check for updates": "Semak kemas kini", "Update now": "Kemas kini sekarang", "Confirm update": "Sahkan kemas kini",
  "Processing your request": "Sedang memproses permintaan", "Stop waiting": "Berhenti menunggu", "The conversation": "Perbualan",
};
export function translateUi(language: string, english: string, chinese: string): string {
  return language === "zh-CN" ? chinese : language === "ms" ? malay[english] ?? english : english;
}
