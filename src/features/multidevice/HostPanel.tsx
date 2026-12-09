import { useEffect, useState } from "react";
import { Smartphone } from "lucide-react";
import { Icon } from "../../components/Icon";
import { translateUi } from "../../i18n";
import { useUiLanguage } from "../../ui-language";
import { getSessionApi, type HostSession, type RecordingSessionInfo } from "../../multidevice/session-api";
import { QrCode } from "./QrCode";
import "./multidevice.css";

/** Shown on the host's recorder while a multi-device session is open: how to join, and who has joined. */
export function HostPanel({ host }: { host: HostSession }) {
  const language = useUiLanguage();
  const t = (en: string, zh: string) => translateUi(language, en, zh);
  const [session, setSession] = useState<RecordingSessionInfo>(host.session);
  useEffect(() => {
    const api = getSessionApi();
    const poll = setInterval(() => void api.get(host.session.id, host.deviceId).then(setSession).catch(() => undefined), 2000);
    return () => clearInterval(poll);
  }, [host]);
  const guests = session.devices.filter((d) => d.role === "guest");
  const code = `${session.code.slice(0, 3)} ${session.code.slice(3)}`;
  return (
    <section className="multidevice-host" aria-label={t("Other devices", "其他设备")}>
      <div className="multidevice-join">
        <QrCode text={host.joinUrl} label={t("QR code to join this recording", "加入本次录音的二维码")} />
        <div>
          <p className="small muted">{t("Other phones scan the code, or open Meeting Memo and enter:", "其他手机扫码，或打开 Meeting Memo 输入：")}</p>
          <p className="multidevice-code" aria-label={t(`Join code ${session.code}`, `加入码 ${session.code}`)}>{code}</p>
          <p className="small muted">{t("Guests do not need an account. Only you are charged when you transcribe.", "加入者无需账号。转写时只扣你的积分。")}</p>
        </div>
      </div>
      <ul className="multidevice-devices">
        {guests.length === 0 && <li className="muted small">{t("No other device yet.", "还没有其他设备加入。")}</li>}
        {guests.map((device) => {
          const live = session.serverTime - device.lastSeen < 10_000;
          return (
            <li key={device.id}>
              <Icon glyph={Smartphone} size="status" />
              <span>{device.name}</span>
              <span className={`pill ${live ? "green" : "sand"}`}>{live ? t("Recording", "录音中") : t("No signal", "无信号")}</span>
              <span className="pill">{t(`${device.parts} part(s) received`, `已收到 ${device.parts} 段`)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
