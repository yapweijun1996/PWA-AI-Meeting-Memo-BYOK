import { BookOpen, ChevronRight, FileText, Search } from "lucide-react";
import { Icon } from "../components/Icon";
import { formatTime } from "../domain/operations";
import type { Segment } from "../domain/model";
import type { ChatEntry } from "../jobs/meeting-chat-feed";
import { translateUi } from "../i18n";
import { useUiLanguage } from "../ui-language";
import "./meeting-chat.css";

/** Render answer text with [S12] markers as buttons that open the cited passage. */
export function AnswerText({ text, segments, onOpen }: { text: string; segments: readonly Segment[]; onOpen: (segment: Segment) => void }) {
  const parts = text.split(/(\[S\d{1,6}\])/g);
  return <p className="chat-answer">{parts.map((part, index) => {
    const match = /^\[S(\d{1,6})\]$/.exec(part);
    if (!match) return <span key={index}>{part}</span>;
    const segment = segments[Number(match[1])];
    if (!segment) return <span key={index} className="chat-cite chat-cite-missing">{part}</span>;
    return <button key={index} type="button" className="chat-cite" title={segment.text.slice(0, 160)} onClick={() => onOpen(segment)}>
      {segment.start === null ? `#${match[1]}` : formatTime(segment.start)}
    </button>;
  })}</p>;
}

type Props = {
  entry: ChatEntry;
  segments: readonly Segment[];
  onOpen: (segment: Segment) => void;
  /** "memo" hides raw JSON output and shows progress instead. */
  assistantMode?: "answer" | "memo";
};

/** Streaming reasoning, tool and answer entries shared by the live review feed and the chat. */
export function AgentFeedEntry({ entry, segments, onOpen, assistantMode = "answer" }: Props) {
  const language = useUiLanguage();
  const t = (en: string, zh: string) => translateUi(language, en, zh);
  if (entry.kind === "usage") {
    const { usage } = entry;
    const money = (value: number) => `$${value < 0.01 ? value.toFixed(4) : value.toFixed(2)}`;
    const count = (value: number) => value.toLocaleString(language);
    return <p className="chat-usage" role="status">
      {t("This message", "本条消息")}: {count(usage.requests)} {t("requests", "次请求")} · {t("input", "输入")} {count(usage.inputTokens)}
      {usage.cachedInputTokens ? ` (${t("cached", "缓存")} ${count(usage.cachedInputTokens)})` : ""} · {t("output", "输出")} {count(usage.outputTokens)}
      {usage.costUsd !== null ? ` · ${usage.costFromProvider ? t("cost", "费用") : t("est. cost", "估算费用")} ${money(usage.costUsd)}` : ` · ${t("cost not reported", "未返回费用")}`}
      {entry.sessionCostUsd !== null && entry.sessionCostUsd !== usage.costUsd ? ` · ${t("chat total", "本次聊天合计")} ${money(entry.sessionCostUsd)}` : ""}
    </p>;
  }
  if (entry.kind === "user") return <div className="chat-row chat-user"><p>{entry.text}</p></div>;
  if (entry.kind === "reasoning" && entry.done && !entry.text.trim()) return null;
  if (entry.kind === "reasoning") return <details className="chat-reasoning">
    <summary><Icon glyph={ChevronRight} size="compact" className="meeting-chat-chevron" /> {t("Reasoning", "推理")}{!entry.done && <span className="chat-progress">{t("Thinking", "思考中")}…</span>}
      <span className="chat-preview">{entry.text.replace(/\s+/g, " ").slice(-140)}</span></summary>
    <p>{entry.text}</p>
  </details>;
  if (entry.kind === "tool") {
    const args = entry.args as { query?: unknown; startIndex?: unknown } | undefined;
    const label = entry.name === "search_transcript" ? t("Searching the transcript", "搜索转录")
      : entry.name === "read_known_notes" ? t("Checking existing notes", "核对已有笔记")
      : entry.name === "read_transcript_range" ? t("Reading passages", "阅读段落") : t("Saving memo draft", "保存纪要草稿");
    return <div className="chat-tool" data-status={entry.status}>
      <Icon glyph={entry.name === "search_transcript" ? Search : entry.name === "propose_memo" ? FileText : BookOpen} size="compact" />
      <strong>{label}</strong>
      <code>{typeof args?.query === "string" ? `“${args.query}”` : typeof args?.startIndex === "number" ? `#${args.startIndex}` : ""}</code>
      <span className="chat-tool-status">{entry.status === "running" ? t("Running", "进行中") : entry.summary}</span>
    </div>;
  }
  if (entry.kind === "assistant") {
    if (assistantMode === "memo") return <div className="chat-tool" data-status={entry.done ? "done" : "running"}>
      <Icon glyph={FileText} size="compact" /><strong>{t("Drafting notes", "撰写笔记")}</strong>
      <span className="chat-tool-status">{entry.text.length.toLocaleString(language)} {t("characters", "字符")}</span>
    </div>;
    return <div className="chat-row chat-assistant" data-streaming={!entry.done}>
      <AnswerText text={entry.text} segments={segments} onOpen={onOpen} />
    </div>;
  }
  return <p className={`notice ${entry.tone === "error" ? "danger" : ""}`} role={entry.tone === "error" ? "alert" : "status"}>{entry.text}</p>;
}
