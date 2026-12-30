import { useEffect, useState } from "react";
import { Coins, Infinity as InfinityIcon, LogIn } from "lucide-react";
import { Button } from "../../components/controls";
import { Icon } from "../../components/Icon";
import { showToast } from "../../components/ToastLayer";
import { POMELO_SIGNIN_OPEN } from "../../pomelo/config";
import { canUseVisitorAi, refreshVisitorBalance } from "../../pomelo/visitor-session";
import { beginPomeloSignIn, pomeloTopUpUrl, refreshPomeloAccount, type PomeloAccount } from "../../pomelo/session";
import { usePomeloSession, useVisitorCredit } from "./PomeloAccount";

type T = (en: string, zh: string) => string;

const SUPERADMIN_ROLES = new Set(["superadmin", "super_admin", "platform_superadmin"]);
/** Superadmin AI use is never blocked on balance (usage is still recorded by Pomelo). */
export const hasUnlimitedCredit = (account: PomeloAccount | null) =>
  !!account && (SUPERADMIN_ROLES.has(String(account.role).toLowerCase()) || (account.credit as { unlimited?: boolean } | null | undefined)?.unlimited === true);

const compactPoints = (value: number) =>
  value >= 100_000 ? `${Math.round(value / 1000).toLocaleString("en-US")}k` : value.toLocaleString("en-US");

/** Always-visible AI credit balance, or a sign-in / sign-up entry when signed out. */
export function TopbarAccount({ t }: { t: T }) {
  const { signedIn, account } = usePomeloSession();
  const visitor = canUseVisitorAi();
  const remaining = useVisitorCredit();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!signedIn) return;
    void refreshPomeloAccount();
    const onFocus = () => void refreshPomeloAccount();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [signedIn]);
  useEffect(() => {
    if (!visitor) return;
    const refresh = () => void refreshVisitorBalance();
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [visitor]);

  if (signedIn) {
    const unlimited = hasUnlimitedCredit(account);
    const balance = account?.credit?.balance_points;
    const label = unlimited
      ? t("Unlimited", "无限")
      : typeof balance === "number" ? compactPoints(balance) : "…";
    const company = account?.company_name || t("your company", "您的公司");
    const tip = unlimited
      ? t("Superadmin: AI credit is unlimited. Usage is still recorded.", "超级管理员：AI 积分无限，用量仍会记录。")
      : typeof balance === "number"
        ? t(`${balance.toLocaleString("en-US")} AI credit points for ${company}. Click to top up in Pomelo.`, `${company} 剩余 ${balance.toLocaleString("en-US")} AI 积分。点击去 Pomelo 充值。`)
        : t("Loading your AI credit…", "正在读取 AI 积分…");
    return <a
      className="topbar-credit"
      href={pomeloTopUpUrl()}
      target="_blank"
      rel="noreferrer"
      data-tooltip={tip}
      aria-label={tip}
    >
      <Icon glyph={unlimited ? InfinityIcon : Coins} size="compact" />
      <span className="topbar-credit-label">{t("AI credit", "AI 积分")}</span>
      <strong>{label}</strong>
    </a>;
  }

  const visitorLabel = `${t("Free AI points left", "剩余免费 AI 积分")} ${compactPoints(remaining)}`;
  if (!POMELO_SIGNIN_OPEN) return visitor ? <span className="topbar-credit" role="status" aria-label={visitorLabel} data-tooltip={visitorLabel}>
    <Icon glyph={Coins} size="compact" />
    <span className="topbar-credit-label">{t("Free AI points left", "剩余免费 AI 积分")}</span>
    <strong className="topbar-visitor-points">{compactPoints(remaining)}</strong>
  </span> : null;
  const signUp = t("Sign up now and get 500 AI credit points", "立即注册领取 500 积分");
  const cta = visitor ? visitorLabel : signUp;
  return <Button
    type="button"
    className="button primary compact topbar-signin"
    pending={busy}
    disabled={busy}
    data-tooltip={cta}
    aria-label={`${visitor ? t("Sign in", "登录") : t("Sign in / Sign up", "登录 / 注册")}. ${cta}`}
    onClick={async () => {
      setBusy(true);
      try {
        if (await beginPomeloSignIn() === "popup-blocked") {
          location.hash = "#/settings";
          showToast(t("Your browser blocked the sign-in window. Use Settings to sign in.", "浏览器拦截了登录窗口，请在设置中登录。"));
        }
      } catch (e) {
        showToast(e instanceof Error ? e.message : t("Pomelo sign-in failed.", "Pomelo 登录失败。"));
      } finally {
        setBusy(false);
      }
    }}
  >
    <Icon glyph={LogIn} size="control" />
    <span className="topbar-signin-text">{t("Sign in", "登录")}{!visitor && <span className="topbar-signin-up">{t(" / Sign up", " / 注册")}</span>}</span>
    <span className={visitor ? "topbar-signin-gift topbar-visitor-points" : "topbar-signin-gift"}>{visitor ? `${compactPoints(remaining)} ${t("free pts", "免费积分")}` : t("+500 pts", "送 500 积分")}</span>
  </Button>;
}
