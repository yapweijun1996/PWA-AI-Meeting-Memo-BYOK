import { useEffect, useRef, useSyncExternalStore } from "react";
import type { Segment } from "../domain/model";
import { liveAgentFeed } from "../jobs/agent-live-feed";
import { translateUi } from "../i18n";
import { useUiLanguage } from "../ui-language";
import { AgentFeedEntry } from "./AgentFeedEntries";

/** What Pi is doing during a selective review: reasoning summary, lookups and drafting progress. */
export function LiveAgentFeed({ meetingId }: { meetingId: string }) {
  const language = useUiLanguage();
  const entries = useSyncExternalStore(liveAgentFeed.subscribe, liveAgentFeed.entries);
  const owner = useSyncExternalStore(liveAgentFeed.subscribe, liveAgentFeed.meetingId);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [entries]);
  if (owner !== meetingId || !entries.length) return null;
  const none: readonly Segment[] = [];
  return <div className="live-agent-feed" ref={box} aria-label={translateUi(language, "Pi activity", "Pi 工作进展")}>
    {entries.map(entry => <AgentFeedEntry key={entry.id} entry={entry} segments={none} onOpen={() => undefined} assistantMode="memo" />)}
  </div>;
}
