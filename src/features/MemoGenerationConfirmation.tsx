import { PomeloSignInPrompt } from "./settings/PomeloAccount";
import { visitorMessage } from "../pomelo/visitor-messages";
import { VisitorCreditMessage } from "../pomelo/VisitorCreditMessage";
import { useState } from "react";
import { blueprints, type MemoTemplate } from "../domain/memo-templates";
import { Button, Field } from "../components/controls";
import { Icon } from "../components/Icon";
import { CheckCircle2, CircleAlert, Settings2, ShieldCheck, Sparkles, Wallet } from "lucide-react";
import type { Meeting, MemoAgentPlan } from "../domain/model";
import type { MemoOutputLanguage } from "../domain/memo-language";
import { memoLanguageLabel, translateUi, type UiLanguage } from "../i18n";
import { getKey, type Selection } from "../providers/credentials";
import { needsMemoBillingReview, type MemoPipeline } from "../providers/memo-plan";
import { probeAgentRoute, type AgentProbeResult } from "../providers/memo-agent-probe";
import { hasSavedAgentFinal, supportsAgentMemo } from "../providers/memo-agent-plan";
import { translateMessage } from "../ui-messages";
import { agentRequestBytes, formatAgentRequestBytes, resolveAgentRoute, type AgentRoute } from "../domain/memo-agent-route";
import { MEMO_AGENT_MAX_REQUESTS } from "../domain/memo-agent-contract";
import { remainingAgentRequests, AGENT_REQUEST_LIMIT_MESSAGE } from "../domain/memo-agent-requests";
import "./memo-confirmation.css";

export type MemoConfirmation = {
  selection: Selection;
  template?: MemoTemplate;
  outputLanguage?: MemoOutputLanguage;
  plan?: MemoPipeline | null;
  planError?: string;
  agentPlan?: MemoAgentPlan;
  agentPlanError?: string;
  draftRoute?: AgentRoute;
};

function AgentConnectionCheck({ route, provider, t }: { route: AgentRoute; provider: Selection["provider"]; t: (en: string, zh: string) => string }) {
  const [probe, setProbe] = useState<AgentProbeResult | "running" | null>(null);
  return <div>
    <Button type="button" className="button secondary" disabled={probe === "running"} onClick={async () => {
      const key = getKey(provider);
      if (!key) return;
      setProbe("running");
      setProbe(await probeAgentRoute(route, key));
    }}>{t("Check browser connection (no charge)", "检查浏览器连接（不收费）")}</Button>
    {probe && probe !== "running" && <p className="memo-confirm-hint" role="status">{probe.kind === "ok" ? t("The browser reached the provider. This lists models only; account access to the review model is not verified.", "浏览器已连上服务商。此检查只列出模型，未验证账户能否使用复核模型。") : probe.kind === "rejected" ? t("The provider was reached but the keyed request was refused. This is most often an invalid, revoked or wrong-project API key (a 401 carries no CORS headers, so the browser hides the status). Check the key in Settings.", "已连上服务商，但带密钥的请求被拒绝。最常见原因是 API 密钥无效、已撤销或属于错误项目（401 响应不含跨域头，浏览器看不到状态码）。请到设置中检查密钥。") : probe.kind === "http" ? t(`The provider answered HTTP ${probe.status}. The browser connection works; check the key and account.`, `服务商返回 HTTP ${probe.status}。浏览器连接正常，请检查密钥和账户。`) : t("The browser could not reach the provider (blocked cross-origin or network request). A paid review would fail the same way.", "浏览器无法连上服务商（跨域或网络请求被拦截）。付费复核也会以同样方式失败。")}</p>}
  </div>;
}

export function MemoGenerationConfirmation({
  meeting,
  confirmation,
  language,
  visitorCredit,
  costAcknowledged,
  reviewedRetry,
  onCostAcknowledged,
  onReviewedRetry,
  onToggleReview,
  onRouteChange,
  onReview,
  onClose,
  onGenerate,
}: {
  meeting: Meeting;
  confirmation: MemoConfirmation;
  language: UiLanguage;
  visitorCredit?: number;
  costAcknowledged: boolean;
  reviewedRetry: boolean;
  onCostAcknowledged: (value: boolean) => void;
  onReviewedRetry: (value: boolean) => void;
  onToggleReview: (value: boolean) => void;
  onRouteChange: (route: AgentRoute) => void;
  onReview: (target: "speakers" | "transcript" | "fields") => void;
  onClose: () => void;
  onGenerate: (action: "generate" | "recover") => void;
}) {
  const t = (en: string, zh: string) => translateUi(language, en, zh);
  const { selection, plan, agentPlan } = confirmation;
  const route = agentPlan ? resolveAgentRoute(agentPlan) : undefined;
  const routeLocked = Boolean(agentPlan && meeting.memoAgents?.some(saved => saved.id === agentPlan.id));
  const speakers = meeting.speakers.filter(speaker => !speaker.confirmed).length;
  const passages = meeting.segments.filter(segment => !segment.reviewed).length;
  const missingFields = meeting.segments.filter(segment => !segment.speakerIds.length || segment.start === null || segment.end === null).length;
  const previousAttempts = meeting.jobs.some(job => job.stage === "memo");
  const template = agentPlan ? agentPlan.template : confirmation.template;
  const savedFinal = Boolean(routeLocked && agentPlan && hasSavedAgentFinal(meeting, agentPlan));
  const requestLimitReached = Boolean(agentPlan && remainingAgentRequests(agentPlan) === 0);
  const visitor = visitorCredit !== undefined;
  const visitorExhausted = visitorCredit === 0;
  const visitorMemo = visitor && !agentPlan;
  const missingKey = !(savedFinal && requestLimitReached) && !visitorMemo && !getKey(selection.provider);
  const localRecovery = savedFinal && (requestLimitReached || missingKey);
  const needsRetryReview = !localRecovery && needsMemoBillingReview(meeting, confirmation);
  const planError = confirmation.agentPlanError ?? confirmation.planError;
  const requestLimit = route ? formatAgentRequestBytes(agentRequestBytes(route)) : "";
  const planBlocked = Boolean(planError && !agentPlan);
  const requestBlocked = requestLimitReached && !localRecovery;
  const canGenerate = !missingKey && !visitorExhausted && !planBlocked && !requestLimitReached && costAcknowledged && (!needsRetryReview || reviewedRetry);
  const recoveryDescription = t("Recover notes from the saved final response and frozen source evidence. Nothing is sent to a provider.", "根据已保存的最终回应和冻结的来源证据恢复笔记，不会向服务商发送任何内容。");
  const recoverButton = <Button type="button" className={localRecovery ? "button primary" : "button secondary"} onClick={() => onGenerate("recover")}>{t("Recover saved notes", "恢复已保存的笔记")}</Button>;
  const checks = [
    { count: speakers, description: t(`${speakers} unconfirmed speakers`, `${speakers} 位说话人未确认`), action: t("Review speakers", "查看说话人"), target: "speakers" as const },
    { count: passages, description: t(`${passages} unreviewed passages`, `${passages} 段转录未审阅`), action: t("Review transcript", "查看转录"), target: "transcript" as const },
    { count: missingFields, description: t(`${missingFields} passages missing speaker or time`, `${missingFields} 段缺少说话人或时间`), action: t("Review fields", "查看字段"), target: "fields" as const },
  ];

  return <>
    <div className="memo-confirm-scroll">
      <p className="memo-confirm-intro">{localRecovery ? recoveryDescription : t("Uses the existing transcript to generate notes; it does not make a new recording. Nothing is sent until you confirm.", "使用现有转录生成笔记，不会重新录音。确认之前不会发送任何内容。")}</p>

      <section className="memo-confirm-section" aria-labelledby="memo-settings-title">
        <h3 id="memo-settings-title"><Icon glyph={Settings2} size="control" />{t("Generation settings", "生成设置")}</h3>
        <dl className="memo-confirm-settings">
          <div><dt>{localRecovery ? t("Original provider", "原服务商") : t("Provider", "接收方")}</dt><dd>{visitorMemo ? "Pomelo AI Gateway" : selection.provider === "openai" ? t("Pomelo AI Gateway · OpenAI models", "Pomelo AI Gateway · OpenAI 模型") : t("Pomelo AI Gateway · OpenRouter models", "Pomelo AI Gateway · OpenRouter 模型")}</dd></div>
          <div><dt>{t("AI model", "AI 模型")}</dt><dd>{visitorMemo ? t("Selected by Pomelo", "由 Pomelo 选择") : selection.model}</dd></div>
          <div><dt>{t("Memo type","纪要类型")}</dt><dd>{template ? t(...blueprints[template].name) : t("Meeting notes", "会议笔记")}</dd></div>
          <div><dt>{t("Output language", "输出语言")}</dt><dd>{memoLanguageLabel(confirmation.outputLanguage ?? "meeting", language)}</dd></div>
          <div><dt>{t("Data source", "数据来源")}</dt><dd>{agentPlan ? t("Selected excerpts, speakers and context", "选取的片段、说话人和背景") : t("Transcript, speakers and context", "转录、说话人和背景")}</dd></div>
          <div><dt>{t("Transcript size", "转录规模")}</dt><dd>{t(`${meeting.segments.length.toLocaleString()} passages`, `${meeting.segments.length.toLocaleString()} 段`)}</dd></div>
          <div><dt>{t("Estimated cost", "预计费用")}</dt><dd>{localRecovery ? t("No new API charge", "无新增 API 费用") : visitorMemo ? t("Uses free AI points", "使用免费 AI 积分") : t("Unknown; provider may charge", "未知；服务商可能收费")}</dd></div>
        </dl>
        <details className="memo-confirm-details">
          <summary>{t("Technical details", "技术详情")}</summary>
          <p>{localRecovery ? t("Saved responses and source evidence are validated in this browser. No API key is needed.", "在此浏览器中校验已保存的回应和来源证据，不需要 API 密钥。") : agentPlan
            ? t("Selected transcript excerpts, speaker names and meeting context (title, date, timezone, languages, type and glossary) are sent. This is not a complete transcript review.", "会发送选取的转录片段、说话人姓名和会议背景（标题、日期、时区、语言、类型和术语）。这不代表完整审阅转录。")
            : t("Transcript, speaker names and meeting context (title, date, timezone, languages, type and glossary) are sent.", "会发送转录、说话人姓名和会议背景（标题、日期、时区、语言、类型和术语）。")}</p>
          {!localRecovery && !visitorMemo && selection.provider === "openrouter" && <p>{t("OpenRouter routes the request to a model provider.", "OpenRouter 会将请求转发给模型服务商。")}</p>}
          {!localRecovery && <p>{t("Review your provider's data retention policy for your account.", "请查看服务商对您账户的数据保留政策。")}</p>}
        </details>
      </section>

      <section className="memo-confirm-section" aria-labelledby="memo-checks-title">
        <h3 id="memo-checks-title"><Icon glyph={ShieldCheck} size="control" />{t("Pre-generation checks", "生成前检查")}</h3>
        <p className="memo-confirm-hint">{t("Review is recommended but does not block generation.", "建议先核对；这些事项不会阻止生成。")}</p>
        <ul className="memo-confirm-checks">{checks.map(check => <li key={check.target} className={check.count ? "needs-review" : undefined}>
          <Icon glyph={check.count ? CircleAlert : CheckCircle2} size="inline" aria-hidden="true" />
          <span>{check.description}</span>
          {check.count > 0 && <Button type="button" className="text-button" onClick={() => onReview(check.target)}>{check.action}</Button>}
        </li>)}</ul>
      </section>

      <section className="memo-confirm-section" aria-labelledby="memo-review-title">
        <h3 id="memo-review-title"><Icon glyph={Sparkles} size="control" />{t("Optional review", "可选复核")}</h3>
        {visitor && !agentPlan ? <p className="memo-confirm-hint">{t("Sign in with Pomelo to use Pi review.", "登录 Pomelo 后可使用 Pi 复核。")}</p> : supportsAgentMemo(selection) ? <>
          <label className="checkbox-label confirmation-consent memo-confirm-checkbox"><input type="checkbox" checked={!!agentPlan || !!confirmation.agentPlanError} onChange={event => {
            onCostAcknowledged(false);
            onReviewedRetry(false);
            onToggleReview(event.target.checked);
          }} /><span>{t("Use selective transcript review (Pi, optional)", "使用选择性转录复核（Pi，可选）")}</span></label>
          {agentPlan ? <>
            {route && <>
              <div className="memo-route-fields">
                <Field label={t("Reasoning effort", "推理强度")}><select disabled={routeLocked} value={route.reasoning} onChange={event => onRouteChange({ ...route, reasoning: event.target.value as AgentRoute["reasoning"] })}>
                  <option value="low">{t("Low", "低")}</option><option value="medium">{t("Medium", "中")}</option><option value="high">{t("High", "高")}</option>
                </select></Field>
              </div>
              {routeLocked && <p className="memo-confirm-hint">{t("Continuing the saved route and parameters. They cannot change during this review.", "将继续使用已保存的路线和参数；本轮复核中不可更换。")}</p>}
              {!routeLocked && !missingKey && <AgentConnectionCheck route={route} provider={selection.provider} t={t} />}
              <p className="memo-confirm-hint">{t("Manual route; live account compatibility and memo quality are not benchmark-verified. Higher reasoning effort does not guarantee better results.", "手动路线；真实账户兼容性及纪要质量尚未经基准验证。更高的推理强度不保证更好的结果。")}</p>
              {selection.provider === "openrouter" && <p className="memo-confirm-hint">{t("OpenRouter → OpenAI only. Automatic provider fallback is disabled; unavailable routes stop the review.", "仅使用 OpenRouter → OpenAI。已禁用服务商自动回退；路线不可用时会停止复核。")}</p>}
            </>}
            {!localRecovery && <p className="memo-confirm-hint">{t("Pi gathers evidence through multiple tool calls, up to 100 requests per review. Repeated lookups without progress pause the review. This is selective coverage; total cost is unknown.", "Pi 通过多轮工具调用收集证据，每轮复核最多 100 次请求；重复查询没有进展时会暂停。这仍是选择性覆盖，总费用未知。")}</p>}
            <p className="memo-confirm-hint">{t(`${agentPlan.jobIds.length} of ${MEMO_AGENT_MAX_REQUESTS} requests recorded; ${remainingAgentRequests(agentPlan)} remaining. Continuing or restoring a backup does not reset this count.`, `已记录 ${agentPlan.jobIds.length} / ${MEMO_AGENT_MAX_REQUESTS} 次请求；剩余 ${remainingAgentRequests(agentPlan)} 次。继续复核或恢复备份不会重置次数。`)}</p>
            <p className="memo-confirm-hint">{t("Space is checked before each request. If the meeting record fills, review pauses and saved responses remain.", "每次请求前都会检查空间；会议记录空间不足时复核会暂停，已保存的回应仍保留。")}</p>
            <details className="memo-confirm-details"><summary>{t("Review limits", "复核限制")}</summary><p>{t(`Request or save failure stops the run. Reload never resumes it automatically. Limits: ${requestLimit} per request (older history is compacted at 75% of the model window), 4 MiB per response, 8 KiB per lookup.`, `请求或保存失败即停止；重新加载不会自动恢复。限制：每次请求 ${requestLimit}（达到模型窗口 75% 时压缩较早历史）、每次回应 4 MiB、每次查询 8 KiB。`)}</p></details>
          </> : <p className="memo-confirm-hint">{confirmation.agentPlanError ? t("Clear this option to choose standard memo generation.", "取消勾选即可使用标准纪要生成。") : t("Standard memo generation is selected.", "已选择标准纪要生成。")}</p>}
        </> : <p className="memo-confirm-hint">{t("Pi review supports OpenAI gpt-6-luna or OpenRouter openai/gpt-6-luna. Select an explicit route in Settings.", "Pi 复核支持 OpenAI gpt-6-luna 或 OpenRouter openai/gpt-6-luna。请在设置中选择明确路线。")}</p>}
      </section>

      <section className="memo-confirm-section memo-confirm-cost" aria-labelledby="memo-cost-title">
        <h3 id="memo-cost-title"><Icon glyph={Wallet} size="control" />{t("Cost & processing", "费用与处理")}</h3>
        <p>{localRecovery ? t("Local recovery makes no API request and creates no new provider charge. Previous attempts may already have been charged.", "本地恢复不会发送 API 请求，也不会产生新的服务商费用。之前的请求可能已经收费。") : visitorMemo ? visitorMessage("shortRecording", language) : t("API requests may incur charges. Keep this page open; cancellation does not guarantee remote processing or billing stops. The app does not automatically retry.", "API 请求可能产生费用。请保持页面打开；取消不保证远端处理或计费停止。应用不会自动重试。")}</p>
        {plan && !agentPlan && <p role="status">{t(`Long memo: ${plan.chunks.length} extraction requests${plan.merges?.length ? `, ${plan.merges.length} merge requests` : ""} and one synthesis request. ${plan.results.filter(Boolean).length} extraction steps are already saved. Total cost is unknown; each request may be charged. This confirmation authorizes the remaining steps in order. Any error stops the plan; reloading never resumes requests automatically.`, `长纪要：${plan.chunks.length} 次提取${plan.merges?.length ? `、${plan.merges.length} 次归并` : ""}和 1 次合成。已保存 ${plan.results.filter(Boolean).length} 步提取。总费用未知，每次请求均可能收费。本次确认允许按顺序执行剩余步骤；出现错误即停止，重新加载不会自动恢复请求。`)}</p>}
        {!localRecovery && previousAttempts && <p>{visitorMemo
          ? t("Earlier attempts may have used free AI points. Confirming sends a new request.", "之前的尝试可能已使用免费 AI 积分。确认后会发送新请求。")
          : t("Previous memo attempts may already be charged. Check provider billing; this confirmation submits a new paid request, not a free retry.", "之前的纪要请求可能已经收费。请核对服务商账单；本次确认将提交新的付费请求，不是免费重试。")}</p>}
        {savedFinal && !localRecovery && <div>
          <p className="memo-confirm-hint">{recoveryDescription}</p>
          {recoverButton}
        </div>}
        {needsRetryReview && <label className="checkbox-label confirmation-consent memo-confirm-checkbox"><input type="checkbox" checked={reviewedRetry} onChange={event => onReviewedRetry(event.target.checked)} /><span>{visitorMemo
          ? t("I checked the previous request and authorize a new attempt using free AI points.", "我已查看之前的请求，并同意使用免费 AI 积分重新尝试。")
          : t("I reviewed the previous request outcome and billing. I authorize a new paid attempt for the unfinished step.", "我已核对之前请求的结果和账单，并允许为未完成步骤提交新的付费请求。")}</span></label>}
      </section>
    </div>
    <footer className="memo-confirm-footer">
      {!localRecovery && !visitorMemo && <p className="memo-confirm-safety">{t("API requests may incur charges; cancellation may not stop remote processing or billing.", "API 请求可能收费；取消可能无法停止远端处理或计费。")}{previousAttempts && ` ${t("Previous attempts may already be charged.", "之前的请求可能已经收费。")}`}</p>}
      {agentPlan?.focus?.length && !localRecovery && <p className="memo-confirm-safety">{t(`Gap-fill review: reads ${agentPlan.focus.length} unread passage range(s) first; the result is merged into a copy of the current version, which stays unchanged.`, `补读复核：优先读取 ${agentPlan.focus.length} 段未读范围；完成后会合并进当前版本的副本，原版本不变。`)}</p>}
      {agentPlan && !localRecovery && <p className="memo-confirm-safety">{t("Up to 100 requests per review; total cost is unknown.", "每轮复核最多 100 次请求；总费用未知。")}</p>}
      {plan && !agentPlan && <p className="memo-confirm-safety">{t(`${plan.chunks.length - plan.results.filter(Boolean).length} extraction steps${plan.merges?.length ? `, ${plan.merges.filter(value => !value).length} merge steps` : ""} and one synthesis request remain; total cost is unknown.`, `还剩 ${plan.chunks.length - plan.results.filter(Boolean).length} 次提取${plan.merges?.length ? `、${plan.merges.filter(value => !value).length} 次归并` : ""}和 1 次合成；总费用未知。`)}</p>}
      {needsRetryReview && !reviewedRetry && <p className="memo-confirm-blocker">{visitorMemo
        ? t("Review the previous request in Cost & processing before continuing.", "继续前请在“费用与处理”中查看之前的请求。")
        : t("Review the previous request and billing in Cost & processing before continuing.", "继续前请在“费用与处理”中核对之前的请求和账单。")}</p>}
      {requestBlocked && <p className="memo-confirm-blocker" role="alert">{translateMessage(AGENT_REQUEST_LIMIT_MESSAGE, language)}</p>}
      {localRecovery && <p className="memo-confirm-hint">{t("A final response is saved. Recovering validates it locally; no additional provider request is allowed.", "最终回应已保存。恢复时仅在本地校验，不会再发送服务商请求。")}</p>}
      {planBlocked && <p className="memo-confirm-blocker" role="alert"><VisitorCreditMessage message={translateMessage(planError!, language)} language={language} /></p>}
      {visitorMemo && visitorExhausted && <p className="memo-confirm-blocker" role="status"><VisitorCreditMessage message={visitorMessage("exhausted", language)} language={language} /></p>}
      {(missingKey || visitorExhausted) && !localRecovery && <div className="memo-confirm-blocker"><PomeloSignInPrompt t={t} onNavigate={onClose} visitor={visitor} /></div>}
      {!localRecovery && <label className="checkbox-label confirmation-consent memo-confirm-checkbox"><input type="checkbox" checked={costAcknowledged} onChange={event => onCostAcknowledged(event.target.checked)} /><span>{visitorMemo ? t("The transcript and meeting details will be sent to Pomelo AI using free points.", "转录和会议详情会发送给 Pomelo AI，并使用免费积分。") : t("I understand the selected data will be sent and may incur API charges.", "我了解所选数据将被发送，并可能产生 API 费用。")}</span></label>}
      <div className="modal-actions">
        <Button type="button" className="button secondary" onClick={onClose}>{t("Cancel", "取消")}</Button>
        {localRecovery ? recoverButton : <Button type="button" className="button primary" disabled={!canGenerate} onClick={() => onGenerate("generate")}>{t("Generate new notes", "生成新版笔记")}</Button>}
      </div>
    </footer>
  </>;
}
