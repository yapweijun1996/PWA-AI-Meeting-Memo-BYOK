import { ChevronRight, MessageSquare, SendHorizontal, Square } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AgentEvent, AgentMessage } from "@earendil-works/pi-agent-core";
import { Button } from "../components/controls";
import { Icon } from "../components/Icon";
import type { Meeting, Segment } from "../domain/model";
import { applyAgentEvent, settleEntries, type ChatEntry } from "../jobs/meeting-chat-feed";
import { beginRequest, finishRequest, isProcessing } from "../jobs/runner";
import { getKey, getMemoOutputLanguage, getSelection } from "../providers/credentials";
import { supportsAgentMemo } from "../providers/memo-agent-plan";
import { translateUi } from "../i18n";
import { useUiLanguage } from "../ui-language";
import { AgentFeedEntry } from "./AgentFeedEntries";
import "./meeting-chat.css";

export interface MeetingChatProps {
  meeting: Meeting;
  onMeetingUpdate: (meeting: Meeting) => void;
  onOpenPassage: (segment: Segment) => void;
}

const SUGGESTIONS: [string, string][] = [
  ["What decisions were made?", "会议做出了哪些决定？"],
  ["Draft the meeting memo, focused on decisions and actions", "帮我生成会议纪要，重点放在决定和行动项"],
  ["Who owns which follow-up?", "各项跟进由谁负责？"],
];

export function MeetingChat({ meeting, onMeetingUpdate, onOpenPassage }: MeetingChatProps) {
  const language = useUiLanguage();
  const t = (en: string, zh: string) => translateUi(language, en, zh);
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState(false);
  const [cheap, setCheap] = useState(true);
  const history = useRef<AgentMessage[]>([]);
  const turn = useRef(0);
  const sessionCost = useRef<number | null>(null);
  const controller = useRef<AbortController>(undefined);
  const log = useRef<HTMLDivElement>(null);
  const meetingRef = useRef(meeting);
  meetingRef.current = meeting;
  const selection = getSelection("memo");
  const supported = supportsAgentMemo(selection);
  const hasKey = !!getKey(selection.provider).trim();
  const segments = useMemo(() => meeting.segments, [meeting.segments]);

  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => { history.current = []; sessionCost.current = null; setEntries([]); }, [meeting.id]);
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [entries]);

  async function send(text: string) {
    const question = text.trim();
    if (!question || busy) return;
    setDraft("");
    setBusy(true);
    // A chat message is a running request: it blocks memo jobs and navigation guards like any paid call.
    let aborter: AbortController;
    try { aborter = beginRequest(meetingRef.current.id); }
    catch (cause) {
      setBusy(false);
      setEntries(previous => [...previous, { id: `notice:${crypto.randomUUID()}`, kind: "notice", tone: "error", text: cause instanceof Error ? cause.message : t("Finish the current request first.", "请先等当前请求结束。") }]);
      return;
    }
    controller.current = aborter;
    setEntries(previous => [...previous, { id: `user:${crypto.randomUUID()}`, kind: "user", text: question }]);
    try {
      const { runMeetingChat } = await import("../jobs/meeting-chat");
      const execute = () => runMeetingChat({
        meeting: meetingRef.current, history: history.current, question, selection, key: getKey(selection.provider),
        outputLanguage: getMemoOutputLanguage(), signal: aborter.signal,
        onEvent: (event: AgentEvent) => {
          if (event.type === "turn_start") turn.current += 1;
          setEntries(previous => applyAgentEvent(previous, event, turn.current));
        },
        onUsage: usage => {
          if (usage.costUsd !== null) sessionCost.current = (sessionCost.current ?? 0) + usage.costUsd;
          setEntries(previous => [...previous, { id: `usage:${crypto.randomUUID()}`, kind: "usage", usage, sessionCostUsd: sessionCost.current }]);
        },
        historyBudget: cheap ? "price-tier" : "window",
        onCompact: turns => setEntries(previous => [...previous, { id: `notice:${crypto.randomUUID()}`, kind: "notice", tone: "info", text: t(`${turns} earlier turn(s) were summarized locally to stay inside the model window.`, `为了不超出模型窗口，已在本地把更早的 ${turns} 轮对话压缩成摘要。`) }]),
        onMeetingSaved: saved => { meetingRef.current = saved; onMeetingUpdate(saved); },
        onMemoSaved: saved => { meetingRef.current = saved; onMeetingUpdate(saved); },
      });
      // Same cross-tab lock as memo jobs, so chat and a memo run in another tab never overlap.
      history.current = navigator.locks
        ? await navigator.locks.request(`meeting-memo-job:${meetingRef.current.id}`, { ifAvailable: true }, lock => {
            if (!lock) throw new Error(t("Another tab is processing this meeting.", "另一个标签页正在处理这场会议。"));
            return execute();
          })
        : await execute();
    } catch (cause) {
      const message = aborter.signal.aborted ? t("Stopped.", "已停止。") : cause instanceof Error ? cause.message : t("The chat request failed.", "聊天请求失败。");
      setEntries(previous => [...settleEntries(previous), { id: `notice:${crypto.randomUUID()}`, kind: "notice", tone: aborter.signal.aborted ? "info" : "error", text: message }]);
    } finally {
      setEntries(previous => settleEntries(previous));
      finishRequest(aborter);
      setBusy(false);
    }
  }

  const blocked = isProcessing();
  const canSend = supported && hasKey && consent && !busy && !blocked && draft.trim().length > 0;
  return <section className="meeting-chat" aria-label={t("Ask the meeting", "向会议提问")}>
    <Button type="button" className="meeting-chat-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Icon glyph={MessageSquare} size="compact" />
      <span>{t("Ask the meeting", "向会议提问")}</span>
      <small>{t("Chat with Pi to ask questions or shape the memo", "与 Pi 对话：提问，或指挥纪要的方向和格式")}</small>
      <Icon glyph={ChevronRight} size="compact" className="meeting-chat-chevron" />
    </Button>
    {open && <div className="meeting-chat-body">
      {!supported && <p className="notice danger" role="alert">{t("Choose a Pi-supported memo model in Settings to chat.", "请先在设置中选择支持 Pi 的纪要模型。")}</p>}
      {supported && !hasKey && <p className="notice danger" role="alert">{t("Sign in with Pomelo in Settings to chat.", "请先在设置中使用 Pomelo 登录。")}</p>}
      <div className="meeting-chat-log" ref={log} role="log" aria-live="polite" aria-busy={busy}>
        {!entries.length && <div className="meeting-chat-empty">
          <p>{t("Ask about the meeting, or tell Pi how the memo should look. Answers cite transcript passages you can open.", "可以询问会议内容，也可以告诉 Pi 纪要应该怎么写。回答会附上可点开的转录引用。")}</p>
          <div className="meeting-chat-suggestions">{SUGGESTIONS.map(([en, zh]) => <Button key={en} type="button" className="text-button" disabled={!supported || !hasKey || !consent || blocked} onClick={() => void send(t(en, zh))}>{t(en, zh)}</Button>)}</div>
        </div>}
        {entries.map(entry => <AgentFeedEntry key={entry.id} entry={entry} segments={segments} onOpen={onOpenPassage} />)}
      </div>
      <label className="meeting-chat-consent"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />
        {t(`Transcript passages Pi reads are sent through Pomelo to ${selection.provider === "openai" ? "OpenAI" : "OpenRouter"} and billed to your Pomelo AI credit; chat is not saved.`, `Pi 读取的转录段落会经由 Pomelo 发送给 ${selection.provider === "openai" ? "OpenAI" : "OpenRouter"}，可能产生费用；聊天记录不会保存。`)}</label>
      <label className="meeting-chat-consent"><input type="checkbox" checked={cheap} onChange={event => setCheap(event.target.checked)} />
        {t("Keep long chats under the provider's higher-price input tier (older turns are summarized sooner).", "让长对话保持在服务商涨价输入档之内（更早的对话会更早被压缩成摘要）。")}</label>
      <form className="meeting-chat-form" onSubmit={event => { event.preventDefault(); if (canSend) void send(draft); }}>
        <textarea value={draft} rows={2} placeholder={t("Ask a question, or say how the memo should look…", "提问，或说明纪要想要的重点和格式…")}
          aria-label={t("Message to Pi", "发给 Pi 的消息")} onChange={event => setDraft(event.target.value)}
          onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && window.matchMedia("(hover: hover)").matches) { event.preventDefault(); if (canSend) void send(draft); } }} />
        {busy
          ? <Button type="button" className="button secondary compact" onClick={() => controller.current?.abort()}><Icon glyph={Square} size="compact" />{t("Stop", "停止")}</Button>
          : <Button type="submit" className="button primary compact" disabled={!canSend}><Icon glyph={SendHorizontal} size="compact" />{t("Send", "发送")}</Button>}
      </form>
    </div>}
  </section>;
}
