import { useMemo } from "react";
import type { Meeting } from "../../domain/model";
import { recordingSourceActivity, speakerSourceShares } from "../../domain/source-activity";
import { Button } from "../../components/controls";

/**
 * Where a speaker's voice came from in a microphone-plus-meeting-tab recording. Evidence only: the person decides
 * the name, and the existing save/confirm steps still apply.
 */
export function SourceEvidence({
  meeting,
  speakerId,
  locked,
  t,
  onUseMe,
}: {
  meeting: Meeting;
  speakerId: string;
  locked: boolean;
  t: (en: string, zh: string) => string;
  onUseMe: (name: string) => void;
}) {
  const shares = useMemo(() => {
    const activity = recordingSourceActivity(meeting.audio);
    return activity ? speakerSourceShares(activity, meeting.segments, speakerId) : undefined;
  }, [meeting.audio, meeting.segments, speakerId]);
  if (!shares) return null;
  const pct = (value: number) => `${Math.round(value * 100)}%`;
  const mostlyMine = shares.mic >= 0.6;
  return (
    <section className="speaker-source-evidence" aria-label={t("Where this voice came from", "声音来源")}>
      <h4>{t("Where this voice came from", "声音来源")}</h4>
      <div className="speaker-source-bar" role="img" aria-label={t(`Microphone ${pct(shares.mic)}, meeting tab ${pct(shares.tab)}, unclear ${pct(shares.unclear)}`, `麦克风 ${pct(shares.mic)}，会议标签页 ${pct(shares.tab)}，无法判断 ${pct(shares.unclear)}`)}>
        <span className="is-mic" style={{ width: pct(shares.mic) }} />
        <span className="is-tab" style={{ width: pct(shares.tab) }} />
        <span className="is-unclear" style={{ width: pct(shares.unclear) }} />
      </div>
      <ul className="speaker-source-legend">
        <li><i className="is-mic" />{t("This device's microphone", "本机麦克风（我这边）")} {pct(shares.mic)}</li>
        <li><i className="is-tab" />{t("Meeting tab (others)", "会议标签页（对方）")} {pct(shares.tab)}</li>
        <li><i className="is-unclear" />{t("Unclear", "无法判断")} {pct(shares.unclear)}</li>
      </ul>
      <p className="small muted">
        {t(
          "Measured from loudness while recording; echo or a shared room can blur it. Listen to a sample before naming.",
          "根据录音时两路声音的响度测得；回声或多人共用一个房间会让结果不准。命名前请先试听样本。",
        )}
      </p>
      {mostlyMine && (
        <Button className="button secondary compact" disabled={locked} onClick={() => onUseMe(t("Me", "我"))}>
          {t("Fill in “Me”", "填入“我”")}
        </Button>
      )}
    </section>
  );
}
