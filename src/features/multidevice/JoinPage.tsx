import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { Button } from "../../components/controls";
import { Icon } from "../../components/Icon";
import { translateUi } from "../../i18n";
import { useUiLanguage } from "../../ui-language";
import { translateMessage } from "../../ui-messages";
import { LIVE_PART_MS, SILENCE_WARNING_MS, MeetingRecorder, deleteRecording, recorderSupported, type RecorderStatus, type RecordingSession } from "../../audio/recorder";
import { GuestUploader } from "../../multidevice/guest-uploader";
import { getSessionApi, measureClockOffset, type GuestSession } from "../../multidevice/session-api";
import { saveRecordingAsMeeting } from "../recording-save";
import { formatDuration } from "../Recorder";
import type { Meeting } from "../../domain/model";
import "./multidevice.css";

/** A guest phone joins someone else's recording with a code, records its microphone and sends each part to the host. */
export function JoinPage({ initialCode, onSaved }: { initialCode: string; onSaved: (m: Meeting) => void | Promise<void> }) {
  const language = useUiLanguage();
  const t = (en: string, zh: string) => translateUi(language, en, zh);
  const api = getSessionApi();
  const [code, setCode] = useState(initialCode.replace(/\D/g, "").slice(0, 6));
  const [name, setName] = useState("");
  const [consent, setConsent] = useState(false);
  const [phase, setPhase] = useState<"form" | "joining" | "live" | "finishing" | "done">("form");
  const [error, setError] = useState("");
  const [guest, setGuest] = useState<GuestSession>();
  const [status, setStatus] = useState<RecorderStatus>();
  const [hostEnded, setHostEnded] = useState(false);
  const [, setTick] = useState(0);
  const recorder = useRef<MeetingRecorder | null>(null);
  const uploader = useRef<GuestUploader | null>(null);
  const finished = useRef<RecordingSession | null>(null);

  useEffect(() => {
    if (phase !== "live" || !guest) return;
    const tick = setInterval(() => recorder.current && setStatus(recorder.current.status()), 250);
    const poll = setInterval(() => {
      void api.get(guest.session.id, guest.deviceId).then((s) => {
        if (s.state === "ended") setHostEnded(true);
      }).catch(() => undefined);
    }, 3000);
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
      removeEventListener("beforeunload", warn);
    };
  }, [phase, guest, api]);

  useEffect(() => {
    if (hostEnded && phase === "live") void stop();
  }, [hostEnded, phase]);

  async function join() {
    setError("");
    setPhase("joining");
    try {
      const joined = await api.join(code, name, true);
      const { offsetMs } = await measureClockOffset(api, joined.session.id);
      const started = Date.now() + offsetMs;
      const holder: { uploader?: GuestUploader } = {};
      recorder.current = await MeetingRecorder.start({
        title: joined.session.title,
        includeTab: false,
        onChange: () => recorder.current && setStatus(recorder.current.status()),
        partMs: LIVE_PART_MS,
        onPartFinished: (part) => holder.uploader?.enqueue(part),
      });
      holder.uploader = new GuestUploader(api, joined.session.id, joined.deviceId, recorder.current.id, started, () => setTick((n) => n + 1));
      uploader.current = holder.uploader;
      setGuest(joined);
      setPhase("live");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Could not join.", "无法加入。"));
      setPhase("form");
    }
  }

  async function stop() {
    const active = recorder.current;
    if (!active) return;
    setPhase("finishing");
    const session = await active.stop();
    const last = session.parts?.[session.parts.length - 1];
    if (last && session.bytes) uploader.current?.enqueue(last.index);
    await uploader.current?.settled();
    finished.current = session;
    setPhase("done");
  }

  async function keepOnPhone() {
    if (!finished.current) return;
    try {
      await onSaved(await saveRecordingAsMeeting(finished.current, finished.current.title));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Could not save.", "无法保存。"));
    }
  }

  async function discard() {
    if (finished.current) await deleteRecording(finished.current.id);
    finished.current = null;
    setPhase("form");
    setGuest(undefined);
  }

  const sent = uploader.current?.uploaded ?? 0;
  const failed = uploader.current?.failed ?? 0;
  return (
    <section className="join-page">
      <div>
        <p className="eyebrow">{t("Join a recording", "加入录音")} <span className="pill multidevice-preview">{t("Preview", "预览")}</span></p>
        <h1>{guest ? guest.session.title : t("Record together", "一起录音")}</h1>
      </div>
      {error && <div className="notice danger" role="alert">{translateMessage(error, language)}</div>}
      {api.kind === "mock" && (
        <div className="notice" role="status">
          {t("Preview: sessions only work between tabs of this browser until the Pomelo service is ready. No audio leaves this device.", "预览：Pomelo 服务就绪前，只能在本浏览器的标签页之间加入，录音不会离开本设备。")}
        </div>
      )}
      {(phase === "form" || phase === "joining") && (
        <form className="join-card" onSubmit={(e) => { e.preventDefault(); void join(); }}>
          <label>
            {t("Join code", "加入码")}
            <input inputMode="numeric" autoComplete="one-time-code" value={code} maxLength={6} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
          </label>
          <label>
            {t("Your name", "你的名字")}
            <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="recorder-consent">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>{t("I know this meeting is being recorded, and my microphone audio goes to the host.", "我知道本会议正在录音，我的麦克风声音会发送给主持人。")}</span>
          </label>
          <Button className="button primary" type="submit" disabled={!recorderSupported() || code.length !== 6 || !consent || phase === "joining"}>
            <Icon glyph={Mic} size="status" />
            {phase === "joining" ? t("Joining…", "正在加入…") : t("Join and record", "加入并开始录音")}
          </Button>
        </form>
      )}
      {(phase === "live" || phase === "finishing") && (
        <div className="join-card">
          <div className="recorder-state" role="status" aria-live="polite">
            <span className="recorder-dot" aria-hidden="true" />
            <strong>{phase === "finishing" ? t("Sending the last part…", "正在发送最后一段…") : t("Recording", "正在录音")}</strong>
          </div>
          <div className="recorder-timer">{formatDuration(status?.activeMs ?? 0)}</div>
          <ul className="recorder-facts">
            <li>
              <span>{t("Sent to the host", "已发送给主持人")}</span>
              <span className={`pill ${failed ? "sand" : sent ? "green" : ""}`}>
                {t(`${sent} part(s)`, `${sent} 段`)}{failed ? t(` · ${failed} failed`, ` · ${failed} 段失败`) : ""}
              </span>
            </li>
            <li>
              <span>{t("Microphone", "麦克风")}</span>
              <span className={`pill ${status?.micLive ? "green" : "sand"}`}>{status?.micLive ? t("Live", "正常") : t("Interrupted", "已中断")}</span>
            </li>
          </ul>
{(status?.silentMs ?? 0) >= SILENCE_WARNING_MS && (
              <div className="notice danger recorder-silence" role="alert">
                <span>
                  {t(
                    `No sound has reached the recording for ${Math.floor((status?.silentMs ?? 0) / 1000)} s. Another app or a call may have taken the microphone.`,
                    `已经 ${Math.floor((status?.silentMs ?? 0) / 1000)} 秒没有录到声音，可能是其他 App 或来电占用了麦克风。`,
                  )}
                </span>
                <Button className="button secondary compact" type="button" onClick={() => void recorder.current?.reconnectMic()}>
                  {t("Reconnect microphone", "重新连接麦克风")}
                </Button>
              </div>
            )}
                      <p className="small muted">{t("Keep this page open with the screen on. A part is sent every 5 minutes.", "请保持本页面打开、屏幕常亮。每 5 分钟发送一段。")}</p>
          <Button className="button primary recorder-stop" type="button" disabled={phase === "finishing"} onClick={() => void stop()}>
            <Icon glyph={Square} size="status" />
            {t("Stop", "停止")}
          </Button>
        </div>
      )}
      {phase === "done" && (
        <div className="join-card">
          <p>
            {hostEnded ? t("The host ended the recording. ", "主持人已结束录音。") : ""}
            {t(`${sent} part(s) were sent to the host.`, `已向主持人发送 ${sent} 段。`)}
            {failed ? t(` ${failed} part(s) could not be sent.`, ` 有 ${failed} 段未能发送。`) : ""}
          </p>
          <div className="modal-actions">
            <Button className="button secondary" type="button" onClick={() => void discard()}>{t("Delete from this phone", "从本机删除")}</Button>
            <Button className="button primary" type="button" onClick={() => void keepOnPhone()}>{t("Keep a copy on this phone", "在本机保留一份")}</Button>
          </div>
        </div>
      )}
    </section>
  );
}
