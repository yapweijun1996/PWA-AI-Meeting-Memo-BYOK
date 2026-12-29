import { useEffect, useRef, useState } from "react";
import { Flag, Mic, MonitorSpeaker, Pause, Play, Square } from "lucide-react";
import { Button } from "../components/controls";
import { Icon } from "../components/Icon";
import { Modal } from "../components/ui";
import { translateUi } from "../i18n";
import { useUiLanguage } from "../ui-language";
import { translateMessage } from "../ui-messages";
import {
  LIVE_PART_MS,
  SILENCE_WARNING_MS,
  MeetingRecorder,
  deleteRecording,
  recorderSupported,
  tabCaptureSupported,
  type RecorderStatus,
  type RecordingSession,
} from "../audio/recorder";
import { saveRecordingAsMeeting } from "./recording-save";
import { LivePartTranscriber, type LiveSpeechStatus } from "../jobs/live-part-speech";
import { getKey, getSelection } from "../providers/credentials";
import { canUseVisitorAi } from "../pomelo/visitor-session";
import { visitorMessage } from "../pomelo/visitor-messages";
import { estimateSpeechPoints } from "../pomelo/pricing";
import { getSessionApi, multiDevicePreview, type HostSession } from "../multidevice/session-api";
import { HostPanel } from "./multidevice/HostPanel";
import type { Meeting } from "../domain/model";

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

export function formatSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function defaultTitle(language: string) {
  const now = new Date();
  const stamp = new Intl.DateTimeFormat(language, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(now);
  return translateUi(language, `Recording ${stamp}`, `录音 ${stamp}`);
}

export function Recorder({
  onClose,
  onSaved,
  continueSession,
}: {
  onClose: () => void;
  onSaved: (m: Meeting) => void | Promise<void>;
  /** An unfinished recording to continue: new audio is added after what was saved. */
  continueSession?: RecordingSession;
}) {
  const language = useUiLanguage();
  const t = (en: string, zh: string) => translateUi(language, en, zh);
  const [title, setTitle] = useState(() => continueSession?.title ?? defaultTitle(language));
  const [includeTab, setIncludeTab] = useState(() => Boolean(continueSession?.sources.includes("tab") && tabCaptureSupported()));
  const [consent, setConsent] = useState(false);
  const signedIn = Boolean(getKey(getSelection("speech").provider));
  const [liveSpeech, setLiveSpeech] = useState(true);
  const pointsPerHour = estimateSpeechPoints(getSelection("speech").model, 3600);
  const [speechStatus, setSpeechStatus] = useState<LiveSpeechStatus>();
  const transcriber = useRef<LivePartTranscriber | null>(null);
  const multiDeviceAvailable = multiDevicePreview();
  const [inviteOthers, setInviteOthers] = useState(false);
  const [host, setHost] = useState<HostSession>();
  const [phase, setPhase] = useState<"setup" | "starting" | "live" | "saving">("setup");
  const [error, setError] = useState("");
  const [status, setStatus] = useState<RecorderStatus>();
  const recorder = useRef<MeetingRecorder | null>(null);
  const supported = recorderSupported();
  const tabSupported = tabCaptureSupported();

  useEffect(() => {
    if (phase !== "live") return;
    const tick = setInterval(() => recorder.current && setStatus(recorder.current.status()), 200);
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    addEventListener("beforeunload", warn);
    return () => {
      clearInterval(tick);
      removeEventListener("beforeunload", warn);
    };
  }, [phase]);

  async function start() {
    setError("");
    setPhase("starting");
    try {
      const transcribeWhileRecording = liveSpeech && signedIn;
      const options = {
        includeTab,
        onChange: () => recorder.current && setStatus(recorder.current.status()),
        ...(transcribeWhileRecording
          ? {
              partMs: LIVE_PART_MS,
              onPartFinished: (part: number) => transcriber.current?.enqueue(part),
            }
          : {}),
      };
      recorder.current = continueSession
        ? await MeetingRecorder.continue(continueSession, options)
        : await MeetingRecorder.start({ title, ...options });
      transcriber.current = transcribeWhileRecording
        ? new LivePartTranscriber(recorder.current.id, getSelection("speech"), () => transcriber.current && setSpeechStatus(transcriber.current.status()))
        : null;
      setSpeechStatus(transcriber.current?.status());
      if (inviteOthers && multiDeviceAvailable && signedIn) setHost(await getSessionApi().create(title));
      setStatus(recorder.current.status());
      setPhase("live");
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      setError(
        name === "NotAllowedError"
          ? t("Microphone or screen sharing was not allowed. Allow it in the browser and try again.", "未获得麦克风或屏幕共享权限。请在浏览器中允许后重试。")
          : name === "NotFoundError"
            ? t("No microphone was found on this device.", "此设备上没有找到麦克风。")
            : err instanceof Error ? err.message : t("Recording could not start.", "无法开始录音。"),
      );
      setPhase("setup");
    }
  }

  async function stop() {
    const active = recorder.current;
    if (!active) return;
    setPhase("saving");
    let session: RecordingSession | undefined;
    try {
      session = await active.stop();
      if (host) await getSessionApi().end(host.session.id).catch(() => undefined);
      if (!session.bytes) {
        await deleteRecording(session.id);
        throw new Error(t("Nothing was recorded.", "没有录到任何声音。"));
      }
      const meeting = await saveRecordingAsMeeting(session, defaultTitle(language), transcriber.current ?? undefined);
      await onSaved(meeting);
    } catch (err) {
      setError(
        (err instanceof Error ? err.message : t("The recording could not be saved.", "无法保存录音。")) +
          (session?.bytes ? " " + t("The audio is still on this device; reopen Meeting Memo to recover it.", "录音仍保存在本设备上，重新打开 Meeting Memo 即可恢复。") : ""),
      );
      recorder.current = null;
      transcriber.current = null;
      setPhase("setup");
    }
  }

  const live = phase === "live" || phase === "saving";
  const paused = status?.state === "paused";
  const interruptions = status?.events.filter((e) => e.kind === "hidden" || e.kind === "mic-lost").length ?? 0;
  const bars = Array.from({ length: 24 }, (_, i) => {
    const wobble = 0.55 + 0.45 * Math.abs(Math.sin((i + 1) * 1.7 + (status?.activeMs ?? 0) / 180));
    return Math.max(0.08, (status?.level ?? 0) * wobble);
  });

  return (
    <Modal
      className="recorder-dialog"
      title={continueSession ? t("Continue recording", "继续录音") : t("Record a meeting", "会议录音")}
      onClose={() => {
        if (!live && phase !== "starting") onClose();
      }}
    >
      <div className="modal-body recorder-body">
        {error && <div className="notice danger" role="alert">{translateMessage(error, language)}</div>}
        {!supported && (
          <div className="notice danger" role="alert">
            {t("This browser cannot record audio. Use a current Chrome, Edge or Safari.", "此浏览器无法录音。请使用最新版 Chrome、Edge 或 Safari。")}
          </div>
        )}
        {!live ? (
          <>
            <label>
              {t("Meeting title", "会议标题")}
              <input value={title} maxLength={160} disabled={Boolean(continueSession)} onChange={(e) => setTitle(e.target.value)} data-initial-focus />
            </label>
            {continueSession && (
              <p className="notice" role="status">
                {t(
                  `New audio is added after the ${formatDuration(continueSession.activeMs)} already saved, as one recording.`,
                  `新录音会接在已保存的 ${formatDuration(continueSession.activeMs)} 之后，合成一段录音。`,
                )}
              </p>
            )}
            <fieldset className="recorder-sources">
              <legend>{t("Record from", "录音来源")}</legend>
              <label className="recorder-choice">
                <input type="radio" name="recorder-source" checked={!includeTab} onChange={() => setIncludeTab(false)} />
                <Icon glyph={Mic} size="control" />
                <span>
                  <strong>{t("Microphone", "麦克风")}</strong>
                  <small>{t("A meeting in this room", "现场会议")}</small>
                </span>
              </label>
              <label className={`recorder-choice ${tabSupported ? "" : "is-disabled"}`}>
                <input type="radio" name="recorder-source" checked={includeTab} disabled={!tabSupported} onChange={() => setIncludeTab(true)} />
                <Icon glyph={MonitorSpeaker} size="control" />
                <span>
                  <strong>{t("Microphone + meeting tab", "麦克风 + 会议标签页")}</strong>
                  <small>
                    {tabSupported
                      ? t("Online meetings in Chrome or Edge: choose the tab and turn on \"Share tab audio\".", "Chrome / Edge 线上会议：选择会议标签页，并打开“分享标签页音频”。")
                      : t("Not available in this browser. Phones and Safari can record the microphone only.", "此浏览器不支持。手机与 Safari 只能录麦克风。")}
                  </small>
                </span>
              </label>
            </fieldset>
            <label className="recorder-consent">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              <span>{t("Everyone in this meeting knows it is being recorded.", "我已告知所有参会者本会议正在录音。")}</span>
            </label>
            <label className={`recorder-consent ${signedIn ? "" : "is-disabled"}`}>
              <input type="checkbox" checked={liveSpeech && signedIn} disabled={!signedIn} onChange={(e) => setLiveSpeech(e.target.checked)} />
              <span>
                {t("Transcribe while recording", "边录边转写")}
                <small className="muted">
                  {signedIn
                    ? t(
                        "Every 5 minutes the finished part is transcribed with your Pomelo AI credit, so the text is almost ready when you stop. Each part is charged once, at the same rate as transcribing afterwards.",
                        "每 5 分钟把录好的一段送去转写，使用你的 Pomelo AI 积分，停止时文字基本就绪。每段只扣一次，费用和会后转写相同。",
                      ) + (pointsPerHour !== null ? t(` About ${pointsPerHour} points per hour.`, `约每小时 ${pointsPerHour} 积分。`) : "")
                    : t("Sign in with Pomelo to transcribe while recording.", "登录 Pomelo 后可边录边转写。")}
                </small>
              </span>
            </label>
            {multiDeviceAvailable && !continueSession && (
              <label className="recorder-consent">
                <input type="checkbox" checked={inviteOthers && signedIn} disabled={!signedIn} onChange={(e) => setInviteOthers(e.target.checked)} />
                <span>
                  {t("Invite other phones to record too", "邀请其他手机一起录")} <span className="pill multidevice-preview">{t("Preview", "预览")}</span>
                  <small className="muted">
                    {signedIn
                      ? t("Show a QR code and a 6-digit code. Each phone records its own microphone and sends its parts to you.", "显示二维码和 6 位码。每部手机录自己的麦克风，并把录音分段发给你。")
                      : t("Sign in with Pomelo to invite other devices.", "登录 Pomelo 后可邀请其他设备。")}
                  </small>
                </span>
              </label>
            )}
            <p className="small muted">
              {canUseVisitorAi() && `${visitorMessage("shortRecording", language)} `}
              {t(
                "Audio is saved on this device every second. Nothing is sent to AI unless you transcribe. On iPhone and iPad keep Meeting Memo open with the screen on: the system stops web recording when the app is in the background.",
                "录音每秒保存到本设备；不转写就不会发送给 AI。iPhone / iPad 上请保持 Meeting Memo 在前台并保持屏幕亮着：App 切到后台时系统会中断网页录音。",
              )}
            </p>
            <div className="modal-actions">
              <Button className="button secondary" type="button" onClick={onClose} disabled={phase === "starting"}>
                {t("Cancel", "取消")}
              </Button>
              <Button className="button primary" type="button" disabled={!supported || !consent || phase === "starting"} onClick={() => void start()}>
                <Icon glyph={Mic} size="status" />
                {phase === "starting" ? t("Starting…", "正在启动…") : continueSession ? t("Continue recording", "继续录音") : t("Start recording", "开始录音")}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="recorder-state" role="status" aria-live="polite">
              <span className={`recorder-dot ${paused ? "is-paused" : ""}`} aria-hidden="true" />
              <strong>{phase === "saving" ? (speechStatus?.running != null ? t("Finishing transcription of the last full part…", "正在等待上一段转写完成…") : t("Saving…", "正在保存…")) : paused ? t("Paused", "已暂停") : t("Recording", "正在录音")}</strong>
              <span className="muted">· {title}</span>
            </div>
            <div className="recorder-timer">{formatDuration(status?.activeMs ?? 0)}</div>
            <div className="recorder-level" aria-hidden="true">
              {bars.map((v, i) => <span key={i} style={{ height: `${Math.round(v * 100)}%` }} />)}
            </div>
            <ul className="recorder-facts">
              <li>
                <span>{t("Saved on this device", "已保存到本设备")}</span>
                <span className="pill">{formatSize(status?.bytes ?? 0)}</span>
              </li>
              <li>
                <span>{t("Microphone", "麦克风")}</span>
                <span className={`pill ${status?.micLive ? "green" : "sand"}`}>{status?.micLive ? t("Live", "正常") : t("Interrupted", "已中断")}</span>
              </li>
              {status?.tabLive !== null && status?.tabLive !== undefined && (
                <li>
                  <span>{t("Meeting tab", "会议标签页")}</span>
                  <span className={`pill ${status.tabLive ? "green" : "sand"}`}>{status.tabLive ? t("Live", "正常") : t("Sharing stopped", "已停止分享")}</span>
                </li>
              )}
              <li>
                <span>{t("Screen stays on", "屏幕常亮")}</span>
                <span className={`pill ${status?.wakeLock === "on" ? "green" : ""}`}>
                  {status?.wakeLock === "on" ? t("On", "已开启") : status?.wakeLock === "unsupported" ? t("Not supported", "不支持") : t("Off", "未开启")}
                </span>
              </li>
              {speechStatus && (
                <li>
                  <span>{t("Transcribed so far", "已转写")}</span>
                  <span className={`pill ${speechStatus.problems ? "sand" : speechStatus.done ? "green" : ""}`}>
                    {speechStatus.running !== null
                      ? t(`${speechStatus.done} part(s), part ${speechStatus.running + 1} in progress`, `${speechStatus.done} 段，第 ${speechStatus.running + 1} 段进行中`)
                      : speechStatus.done
                        ? t(`${speechStatus.done} part(s)`, `${speechStatus.done} 段`)
                        : t("First part after 5 min", "5 分钟后开始第一段")}
                    {speechStatus.problems ? t(` · ${speechStatus.problems} to review`, ` · ${speechStatus.problems} 段待处理`) : ""}
                  </span>
                </li>
              )}
              {(status?.marks.length ?? 0) > 0 && (
                <li>
                  <span>{t("Highlights", "重点标记")}</span>
                  <span className="pill">{status?.marks.map(formatDuration).join(", ")}</span>
                </li>
              )}
            </ul>
            {host && <HostPanel host={host} />}
            {interruptions > 0 && (
              <div className="notice" role="status">
                {t(
                  `The recording was interrupted ${interruptions} time(s) when the app left the screen. Recording continued when it came back.`,
                  `App 离开屏幕时录音被中断 ${interruptions} 次，回到前台后已继续录音。`,
                )}
              </div>
            )}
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
                        {status?.writeError && <div className="notice danger" role="alert">{t("Saving on this device failed: ", "保存到本设备失败：")}{status.writeError}</div>}
            <div className="recorder-controls">
              <Button className="button secondary" type="button" disabled={phase === "saving"} onClick={() => recorder.current?.mark()}>
                <Icon glyph={Flag} size="status" />
                {t("Highlight", "标记")}
              </Button>
              <Button
                className="button secondary"
                type="button"
                disabled={phase === "saving"}
                onClick={() => (paused ? recorder.current?.resume() : recorder.current?.pause())}
              >
                <Icon glyph={paused ? Play : Pause} size="status" />
                {paused ? t("Resume", "继续") : t("Pause", "暂停")}
              </Button>
              <Button className="button primary recorder-stop" type="button" disabled={phase === "saving"} onClick={() => void stop()}>
                <Icon glyph={Square} size="status" />
                {t("Stop and save", "停止并保存")}
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

/** Offers to save a recording that a crash, reload or killed app left unfinished. */
export function RecordingRecovery({
  session,
  onDone,
  onSaved,
  onContinue,
}: {
  session: RecordingSession;
  onDone: () => void;
  onSaved: (m: Meeting) => void | Promise<void>;
  onContinue: () => void;
}) {
  const language = useUiLanguage();
  const t = (en: string, zh: string) => translateUi(language, en, zh);
  const [busy, setBusy] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [error, setError] = useState("");
  const lastWrite = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(new Date(session.lastWriteAt));
  async function save() {
    setBusy(true);
    setError("");
    try {
      await onSaved(await saveRecordingAsMeeting(session, defaultTitle(language)));
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("The recording could not be saved.", "无法保存录音。"));
    } finally {
      setBusy(false);
    }
  }
  async function discard() {
    setBusy(true);
    try {
      await deleteRecording(session.id);
      onDone();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal className="recorder-dialog" title={t("Unfinished recording found", "发现未完成的录音")} onClose={() => !busy && onDone()}>
      <div className="modal-body recorder-body">
        {error && <div className="notice danger" role="alert">{translateMessage(error, language)}</div>}
        <p>
          {t(
            "Meeting Memo closed while this recording was running. Everything saved up to the last write can be kept.",
            "录音进行中时 Meeting Memo 被关闭了。最后一次写入之前的录音都可以保留。",
          )}
        </p>
        <ul className="recorder-facts">
          <li><span>{t("Title", "标题")}</span><span className="pill">{session.title}</span></li>
          <li><span>{t("Recorded", "已录时长")}</span><span className="pill green">{formatDuration(session.activeMs)}</span></li>
          <li><span>{t("Last saved", "最后写入")}</span><span className="pill">{lastWrite}</span></li>
          <li><span>{t("Size", "大小")}</span><span className="pill">{formatSize(session.bytes)}</span></li>
        </ul>
        {confirmDiscard && (
          <div className="notice danger" role="alert">
            {t("Discarding deletes this audio from the device. This cannot be undone.", "放弃会从设备上删除这段录音，无法撤销。")}
          </div>
        )}
        <div className="modal-actions">
          <Button className="button secondary" type="button" disabled={busy} onClick={() => (confirmDiscard ? void discard() : setConfirmDiscard(true))}>
            {confirmDiscard ? t("Delete recording", "确认删除录音") : t("Discard", "放弃")}
          </Button>
          <Button className="button secondary" type="button" disabled={busy} onClick={onDone}>
            {t("Later", "稍后")}
          </Button>
          <Button className="button secondary" type="button" disabled={busy || !recorderSupported()} onClick={onContinue}>
            <Icon glyph={Mic} size="status" />
            {t("Continue recording", "继续录音")}
          </Button>
          <Button className="button primary" type="button" disabled={busy} onClick={() => void save()} data-initial-focus>
            {busy ? t("Saving…", "正在保存…") : t("Save as meeting", "保存为会议")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
