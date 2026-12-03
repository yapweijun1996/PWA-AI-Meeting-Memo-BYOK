import { useState } from "react";
import { Button } from "../../components/controls";
import type { Provider } from "../../providers/credentials";
import { checkProviderKey, type KeyCheckResult } from "../../providers/key-check";

/** Free connection test for the key currently typed in the field. The key is never displayed or stored here. */
export function KeyTestButton({ provider, value, disabled, t }: { provider: Provider; value: string; disabled: boolean; t: (en: string, zh: string) => string }) {
  const [state, setState] = useState<KeyCheckResult | "running" | null>(null);
  const key = value.trim();
  return <div className="key-test">
    <Button type="button" className="button secondary" disabled={disabled || !key || state === "running"} onClick={async () => {
      setState("running");
      setState(await checkProviderKey(provider, key));
    }}>{state === "running" ? t("Testing…", "测试中…") : t("Test connection (no charge)", "测试连接（不收费）")}</Button>
    {state && state !== "running" && <p className="small muted" role="status">{state.kind === "valid"
      ? t("Key accepted. This free check does not confirm access to a specific model.", "密钥有效。此免费检查不能确认是否有权使用特定模型。")
      : state.kind === "invalid"
        ? t("API key invalid, expired or for the wrong project. Nothing was charged.", "API 密钥无效、已过期或项目不对。未扣费。")
        : state.kind === "http"
          ? t(`The provider answered HTTP ${state.status}. The connection works; try again later or check the account.`, `服务商返回 HTTP ${state.status}。连接正常，请稍后重试或检查账户。`)
          : t("The browser could not reach the provider (network, extension or firewall block).", "浏览器无法连上服务商（网络、扩展或防火墙拦截）。")}</p>}
  </div>;
}
