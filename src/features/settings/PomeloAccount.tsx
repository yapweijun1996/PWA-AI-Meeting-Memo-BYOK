import { useEffect, useState, useSyncExternalStore } from "react";
import { ExternalLink, LogIn, LogOut } from "lucide-react";
import { Button } from "../../components/controls";
import { Icon } from "../../components/Icon";
import { NEW_HOME } from "../../pwa/legacy-host";
import { POMELO_SIGNIN_OPEN } from "../../pomelo/config";
import { canUseVisitorAi, getVisitorRemaining, subscribeVisitorCredit } from "../../pomelo/visitor-session";
import { visitorMessage } from "../../pomelo/visitor-messages";
import { VisitorCreditMessage } from "../../pomelo/VisitorCreditMessage";
import { useUiLanguage } from "../../ui-language";
import {
  beginPomeloSignIn,
  getPomeloAccount,
  getPomeloSignInError,
  isPomeloSignedIn,
  pomeloTopUpUrl,
  refreshPomeloAccount,
  signOutPomelo,
} from "../../pomelo/session";

type T = (en: string, zh: string) => string;

/** Re-renders when the Pomelo session or account changes. */
export function usePomeloSession() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const changed = () => setTick((n) => n + 1);
    window.addEventListener("pomelo-session-changed", changed);
    return () => window.removeEventListener("pomelo-session-changed", changed);
  }, []);
  return { signedIn: isPomeloSignedIn(), account: getPomeloAccount() };
}

const points = (value: number) => value.toLocaleString("en-US");

export const useVisitorCredit = () => useSyncExternalStore(subscribeVisitorCredit, getVisitorRemaining, getVisitorRemaining);

/** Pomelo sign-in and AI credit. Replaces the former bring-your-own-key fields. */
export function PomeloAccount({ t, disabled }: { t: T; disabled?: boolean }) {
  const { signedIn, account } = usePomeloSession();
  const language = useUiLanguage();
  const remaining = useVisitorCredit();
  const visitor = canUseVisitorAi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(getPomeloSignInError());
  const [popupBlocked, setPopupBlocked] = useState(false);
  useEffect(() => { if (signedIn) void refreshPomeloAccount(); }, [signedIn]);
  return <div className="connection pomelo-account">
    <div className="connection-heading">
      <span className="provider-icon mint" aria-hidden="true">P</span>
      <div>
        <h3>{t("Pomelo AI credit", "Pomelo AI 积分")}</h3>
        <p>{visitor ? visitorMessage("shortRecording", language) : t("Transcription and notes are billed to your company's Pomelo AI credit. No API keys are needed.", "转录和笔记从您公司的 Pomelo AI 积分扣费，无需 API 密钥。")}</p>
      </div>
    </div>
    {visitor && <dl className="confirmation-list pomelo-account-facts">
      <dt>{t("Free AI points left", "剩余免费 AI 积分")}</dt>
      <dd>{points(remaining)}</dd>
    </dl>}
    {visitor && remaining === 0 && <p className="notice" role="status"><VisitorCreditMessage message={visitorMessage("exhausted", language)} language={language} /></p>}
    {signedIn ? <>
      <dl className="confirmation-list pomelo-account-facts">
        <dt>{t("Company", "公司")}</dt>
        <dd>{account?.company_name ?? t("Loading…", "加载中…")}</dd>
        <dt>{t("AI credit", "AI 积分")}</dt>
        <dd>{typeof account?.credit?.balance_points === "number"
          ? t(`${points(account.credit.balance_points)} points`, `${points(account.credit.balance_points)} 点`)
          : t("Not available yet", "暂不可用")}</dd>
      </dl>
      <div className="pomelo-account-actions">
        <a className="button secondary" href={pomeloTopUpUrl()} target="_blank" rel="noreferrer">
          {t("Top up in Pomelo", "去 Pomelo 充值")} <Icon glyph={ExternalLink} size="inline" />
        </a>
        <Button type="button" className="button secondary" disabled={disabled || busy} pending={busy} onClick={async () => {
          setBusy(true);
          try { await signOutPomelo(); } finally { setBusy(false); }
        }}><Icon glyph={LogOut} size="control" /> {t("Sign out", "退出登录")}</Button>
      </div>
    </> : !POMELO_SIGNIN_OPEN ? <>
      <p className="notice" role="status">{visitor
        ? t("Pomelo sign-in is opening soon.", "Pomelo 登录即将开通。")
        : t("Pomelo sign-in is opening soon. Transcription and notes will work once you can sign in with your Pomelo STEM account.", "Pomelo 登录即将开通。开通后使用 Pomelo STEM 账户登录，即可转录和生成笔记。")}</p>
    </> : <>
      <Button type="button" className="button primary" disabled={disabled || busy} pending={busy} onClick={async () => {
        setBusy(true);
        setError("");
        try { setPopupBlocked(await beginPomeloSignIn() === "popup-blocked"); }
        catch (e) { setError(e instanceof Error ? e.message : t("Pomelo sign-in failed.", "Pomelo 登录失败。")); }
        finally { setBusy(false); }
      }}><Icon glyph={LogIn} size="control" /> {t("Sign in with Pomelo", "使用 Pomelo 登录")}</Button>
      {popupBlocked && <p role="status">
        <a href={`${NEW_HOME}#/settings`} target="_blank" rel="noopener noreferrer" className="text-button">
          {t("Open sign-in in a new window", "在新窗口登录")} <Icon glyph={ExternalLink} size="inline" />
        </a>
      </p>}
      <p className="small muted">{t("Sign in with your Pomelo STEM account. Your company must have Meeting Memo enabled.", "使用 Pomelo STEM 账户登录。您的公司需要已启用 Meeting Memo。")}</p>
    </>}
    {error && <p className="notice danger" role="alert">{error}</p>}
  </div>;
}

/** Inline sign-in / sign-up used where a cloud step needs a Pomelo session, so nobody is sent to Settings. */
export function PomeloSignInPrompt({ t, onNavigate, visitor = false }: { t: T; onNavigate?: () => void; visitor?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!POMELO_SIGNIN_OPEN) return <a href="#/settings" className="text-button" onClick={onNavigate}>{t("Pomelo sign-in is opening soon", "Pomelo 登录即将开通")}</a>;
  return <div className="pomelo-signin-inline">
    <Button type="button" className="button primary compact" pending={busy} disabled={busy} onClick={async () => {
      setBusy(true);
      setError("");
      try {
        if (await beginPomeloSignIn() === "popup-blocked") {
          onNavigate?.();
          location.hash = "#/settings";
        }
      } catch (e) { setError(e instanceof Error ? e.message : t("Pomelo sign-in failed.", "Pomelo 登录失败。")); }
      finally { setBusy(false); }
    }}><Icon glyph={LogIn} size="control" /> {visitor ? t("Sign in with Pomelo", "使用 Pomelo 登录") : t("Sign in or sign up with Pomelo", "使用 Pomelo 登录 / 注册")}</Button>
    {!visitor && <span className="small muted">{t("New accounts get 500 free AI credit points.", "立即注册领取 500 积分。")}</span>}
    {error && <span className="small danger-text" role="alert">{error}</span>}
  </div>;
}
