import { memoCoverage, agentCoverage, pipelineCoverage, coveragePercent, unreadRanges } from "../domain/coverage-ledger";
import { readAcousticContinuityDefault, saveAcousticContinuityDefault } from "../providers/acoustic-default";
import { ensureRestorableBackup } from "../domain/memo-review";
import { ClientCopy } from "./ClientCopy";
import { blueprints, factLabels, memoSpeakerLabel, MEMO_TEMPLATES, type MemoTemplate, type FactStatus } from "../domain/memo-templates";
import { Button, Tabs, Tab } from "../components/controls";
import { previewHistoryCleanup } from "../domain/history-cleanup";
import { Icon } from "../components/Icon";
import { usePlayerClearance } from "./usePlayerClearance";
import { translateUi } from "../i18n";
import { needsMemoBillingReview, planMemo, type MemoPipeline } from "../providers/memo-plan";
import { markInterruptedRequests } from "../jobs/memo-interruption";
import { resumablePipeline } from "../jobs/memo-pipeline";
import { remainingAgentRequests } from "../domain/memo-agent-requests";
import {hasSavedAgentFinal, planAgentMemo, resumableAgentMemo, supportsAgentMemo} from "../providers/memo-agent-plan";
import {pendingAgentReceipt} from "../jobs/agent-recovery";
import { AgentResponseRecovery } from "./AgentResponseRecovery";
import { speakerBackground } from "../components/speaker-appearance";
import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import {
  ArrowLeft,
  AudioLines,
  Check,
  ChevronDown,
  Download,
  FileText,
  Flag,
  History,
  LoaderCircle,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Plus,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Users,
} from "lucide-react";
import type { Meeting, MemoItem, Segment } from "../domain/model";
import type { ReferenceVideo as ReferenceVideoValue } from "../domain/reference-video";
import { groupTranscript, transcriptTextSeparator } from "../domain/transcript-groups";
import { detectedOverlap, matchingOverlapNeighbors, recordingOverlap, retainRecordingOverlap } from "../domain/overlap-evidence";
import { OverlapNotice } from "./OverlapNotice";
import { summarizeMeetingAccounting } from "../domain/accounting";
import { id, importTranscript } from "../domain/model";
import {
  assignSegments,
  clearSpeakerVoiceDecisions,
  editMeeting,
  editSegment,
  formatTime,
  markdown,
  markSpeakersDifferent,
  mergeSpeakerGroups,
  mergeSpeakers,
  replaceTranscript,
  reviewSegments,
  speakerName,
  splitSegment,
  undoEdit,
} from "../domain/operations";
import { getAudio, getMeeting, saveMeeting, trackMeetingOperation } from "../storage/repository";
import { backupMeeting, meetingBackupDocument, download, safeFilename } from "../storage/backup";
import { inspectAudio } from "../audio/files";
import { attachLongRecording, isLongRecordingCandidate } from "../audio/long-import";
import { getLongAudioManifest, type LongAudioManifest } from "../storage/long-audio-store";
import { ChunkedAudio, type PlayerLike } from "../audio/chunked-audio";
import { getKey, getSelection, getCredentialSnapshot, subscribeSettingsChanges, getMemoOutputLanguage } from "../providers/credentials";
import { beginRequest, cancelProcessing, finishRequest, runJob, isProcessingMeeting } from "../jobs/runner";
import { requireVoiceAnalysisLocks, withVoiceAnalysisLock } from "../jobs/voice-analysis-lock";
import { analyzeExistingMeetingAcoustics, readAcousticOutcome, exportVoiceEvaluation, listCurrentAcousticEmbeddings } from "../jobs/acoustic-continuity";
import { isValidExpectedSpeakerCount, MAX_EXPECTED_SPEAKERS, type AcousticEmbeddingRecord } from "../domain/acoustic-speaker";
import { analyzeSingleRecordingVoices, singleRecordingFormat } from "../jobs/single-recording-voices";
import { takeTranscribeAfterSave } from "./recording-handoff";
import { placeHighlights } from "../domain/highlights";
import { assertRetainedChunkResults, getChunkedProgress, runChunkedSpeech } from "../jobs/chunked-runner";
import { WavLmSpeakerEmbeddingProvider } from "../audio/speaker-embedding";
import { Empty, Modal, Pill } from "../components/ui";
import { CitedEvidence } from "./CitedEvidence";
import { EvidenceSources } from "./EvidenceSources";
import { EvidenceContext, formatEvidenceTime } from "./EvidenceContext";
import "./evidence-layout.css";
import "./memo-reading.css";
import { MemoReadingText } from "./MemoReadingText";
import { MemoEditorField } from "./MemoEditorField";
import { MemoDateField } from "./MemoDateField";
import { MemoGenerationConfirmation, type MemoConfirmation } from "./MemoGenerationConfirmation";
import { SimpleMemoEvidence } from "./SimpleMemoEvidence";
import { ContextualMemoAssistant } from "./ContextualMemoAssistant";
import { MeetingChat } from "./MeetingChat";
import { LiveAgentFeed } from "./LiveAgentFeed";
import { completeMemoReview, compareMemoVersions, editMemoItem, getMemoReviewCompletion, restoreMemoVersion, summarizeMemoReview, undoMemoEdit, type MemoItemEdit } from "../domain/memo-review";
import { SpeakerReview } from "./SpeakerReview";
import { speakerChoice } from "./speaker-review/speaker-labels";
import { ReferenceVideo } from "./ReferenceVideo";
import { usePlaybackClock } from "./usePlaybackClock";
import { useUiLanguage } from "../ui-language";
import { translateMessage } from "../ui-messages";
import { SpeakerModelNotice } from "./SpeakerModelNotice";
import { estimateSpeechPoints } from "../pomelo/pricing";
import { PomeloSignInPrompt, useVisitorCredit } from "./settings/PomeloAccount";
import { canUseVisitorAi, getVisitorRemaining } from "../pomelo/visitor-session";
import { visitorMessage } from "../pomelo/visitor-messages";
import { VisitorCreditMessage } from "../pomelo/VisitorCreditMessage";
type ExpectedSpeakerInput = { value: string; badInput: boolean };

function ExpectedSpeakerCount({ input, invalid, onChange }: {
  input: ExpectedSpeakerInput;
  invalid: boolean;
  onChange: (input: ExpectedSpeakerInput) => void;
}) {
  const language = useUiLanguage();
  const messageId = useId();
  return <>
    <label className="checkbox-label">
      <span>{translateUi(language, "How many people spoke? (optional)", "大概有几个人说话？（可选）")}</span>
      <input
        type="number"
        min={1}
        max={MAX_EXPECTED_SPEAKERS}
        inputMode="numeric"
        value={input.value}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? messageId : undefined}
        onChange={(event) => onChange({ value: event.currentTarget.value, badInput: event.currentTarget.validity.badInput })}
        style={{ width: "5em" }}
      />
    </label>
    {invalid && <p id={messageId} className="small danger-text" role="alert">
      {translateUi(language, `Enter a whole number from 1 to ${MAX_EXPECTED_SPEAKERS}, or leave it blank.`, `请输入 1 至 ${MAX_EXPECTED_SPEAKERS} 的整数，或留空。`)}
    </p>}
  </>;
}

const NO_HIGHLIGHTS: number[] = [];

export function MeetingWorkspace({
  meeting: m,
  recoveryAtAppLevel = false,
  deletedRemotely = false,
  onUpdate,
  onDelete,
  onError,
}: {
  meeting: Meeting;
  recoveryAtAppLevel?: boolean;
  deletedRemotely?: boolean;
  onUpdate: (m: Meeting) => void;
  onDelete: () => Promise<void>;
  onError: (s: string) => void;
}) {
  const [tab, setTab] = useState("transcript"),
    [saving, setSaving] = useState(false),
    [processing, setProcessing] = useState(() => isProcessingMeeting(m.id)),
    [notice, setNotice] = useState(""),
    [importProgress, setImportProgress] = useState(""),
    [confirmStage, setConfirmStage] = useState<"speech" | "memo">(),
    [metadata, setMetadata] = useState(false),
    [addText, setAddText] = useState(false),
    [newText, setNewText] = useState("");
  const [selected, setSelected] = useState<string[]>([]),
    [assignment, setAssignment] = useState(""),
    [editing, setEditing] = useState<Segment>(),
    [splitting, setSplitting] = useState<Segment>(),
    [splitAt, setSplitAt] = useState(1),
    [merge, setMerge] = useState<string>(),
    [mergeSelection, setMergeSelection] = useState<string[]>([]),
    [highlight, setHighlight] = useState(""),
    [pendingOnly, setPendingOnly] = useState(false);
  const [speakerFilter, setSpeakerFilter] = useState("");
  const [historyCleanup, setHistoryCleanup] = useState<ReturnType<typeof previewHistoryCleanup>>();
  const [processingKind, setProcessingKind] = useState<"local" | "provider">("provider");
  const [transcriptPage, setTranscriptPage] = useState(0);
  const [expandedGroup, setExpandedGroup] = useState("");
  const [inspectedFragment, setInspectedFragment] = useState("");
  const [measuredAudio, setMeasuredAudio] = useState<{ hash: string; duration: number }>();
  /** The player's own length for the current single recording, once its metadata has loaded. */
  const [playerDuration, setPlayerDuration] = useState<{ hash: string; duration: number }>();
  const [url, setUrl] = useState(""),
    [audioMissing, setAudioMissing] = useState(false),
    [chunkManifest, setChunkManifest] = useState<LongAudioManifest>(),
    [chunkProgress, setChunkProgress] = useState<{ total: number; done: number; nextIndex: number; blockedIndex: number | null }>(),
    [chunkProgressText, setChunkProgressText] = useState(""),
    [acousticConsent, setAcousticConsent] = useState(readAcousticContinuityDefault),
    [sampleRange, setSampleRange] = useState<{ start: number; end: number } | null>(null),
    [audioStopToken, setAudioStopToken] = useState(0);
  const player = useRef<PlayerLike | null>(null),
    playbackIntent = useRef(0),
    playUntil = useRef<number | null>(null),
    // Ranges still to play after the current cue (voice comparison plays two samples in a row).
    cueQueue = useRef<{ start: number; end: number }[]>([]);
  const [voiceEvidence, setVoiceEvidence] = useState<AcousticEmbeddingRecord[]>([]);
  // Moves to the next queued range, or reports that the cue is finished. Uses refs only, so a
  // stale copy held by an event listener behaves the same.
  function continueCueQueue(audio: { currentTime: number }): boolean {
    const next = cueQueue.current.shift();
    if (!next) return false;
    playUntil.current = next.end;
    audio.currentTime = next.start;
    setSampleRange(next);
    return true;
  }
  const [chunkPlayer, setChunkPlayer] = useState<ChunkedAudio>();
  const canPlay = Boolean(url || chunkPlayer);
  const playback = usePlaybackClock(player, canPlay, chunkManifest?.totalSeconds ?? m.audio?.duration ?? 0),
    { playing, position, duration } = playback;
  // A save can disable the focused editor; guard only that item's blur until review commits.
  const reviewInteraction = useRef<
    { key: string; phase: "pending" | "committing" } | undefined
  >(undefined);
  const pendingMeetingWrite = useRef<Promise<Meeting> | undefined>(undefined);
  const reviewWriteInFlight = useRef(false);
  const latestLocallySaved = useRef(m);
  if (m.version >= latestLocallySaved.current.version) latestLocallySaved.current = m;
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewedRetry, setReviewedRetry] = useState(false);
  const [acknowledgedBilling, setAcknowledgedBilling] = useState<"visitor" | "account">();
  const [editingNotes, setEditingNotes] = useState<Set<string>>(() => new Set());
  const [memoMode, setMemoMode] = useState<"simple" | "review">("simple");
  const [priorityOnly, setPriorityOnly] = useState(false);
  const [miniPlayer, setMiniPlayer] = useState(true);
  const [dirtyMemoItems, setDirtyMemoItems] = useState<Set<string>>(() => new Set());
  const dirtyMemoItemsRef = useRef(new Set<string>());
  const memoWriteQueue = useRef<Promise<Meeting> | undefined>(undefined);
  const [completionStatus, setCompletionStatus] = useState<"none" | "current" | "stale">("none");
  const [compareVersion, setCompareVersion] = useState("");
  const [memoSelection, setMemoSelection] = useState<{ memoId: string; itemId: string; originalText: string; start: number; end: number }>();
  const [assistantSelection, setAssistantSelection] = useState<typeof memoSelection>();
  const [acousticConfirm, setAcousticConfirm] = useState(false);
  const [expectedSpeakerInput, setExpectedSpeakerInput] = useState<ExpectedSpeakerInput>({ value: "", badInput: false });
  const expectedVoices = expectedSpeakerInput.value.trim() ? Number(expectedSpeakerInput.value) : undefined;
  const invalidExpectedVoices = expectedSpeakerInput.badInput || (expectedVoices !== undefined && !isValidExpectedSpeakerCount(expectedVoices));
  const invalidLocalVoiceCount = Boolean(m.audio?.chunked && invalidExpectedVoices);
  const evidenceTrigger = useRef<HTMLElement | null>(null);
  const [evidence, setEvidence] = useState<Segment>();
  const [evidenceRefs, setEvidenceRefs] = useState<{ id: string; revision: number }[]>([]);
  const [template, setTemplate] = useState<MemoTemplate>("decision");
  const [confirmed, setConfirmed] = useState<MemoConfirmation>();
  const speechSelection = confirmed?.selection ?? getSelection("speech");
  const visitor = canUseVisitorAi();
  const billingMode = visitor ? "visitor" : "account";
  const costAcknowledged = acknowledgedBilling === billingMode;
  const setCostAcknowledged = (checked: boolean) => setAcknowledgedBilling(checked ? billingMode : undefined);
  useEffect(() => {
    setAcknowledgedBilling(undefined);
    setReviewedRetry(false);
  }, [billingMode]);
  const speechIsKnownTextOnly = visitor || (speechSelection.provider === "openai" && speechSelection.model === "gpt-transcribe");
  const analyzeVoicesAfterSpeech = acousticConsent && !speechIsKnownTextOnly;
  const invalidTranscriptionVoiceCount = analyzeVoicesAfterSpeech && invalidLocalVoiceCount;
  const uiLanguage = useUiLanguage();
  useSyncExternalStore(subscribeSettingsChanges, getCredentialSnapshot, getCredentialSnapshot);
  const visitorRemaining = useVisitorCredit();
  const visitorExhausted = visitor && visitorRemaining === 0;
  const t = (en: string, zh: string) => translateUi(uiLanguage, en, zh);
  const overlap = recordingOverlap(m.audio);
  function navigateTab(next: string) {
    if (document.querySelector('[data-unsaved-edit="true"]')) {
      onError(t("Wait for note changes to save before changing views.", "切换视图前请等待笔记更改保存。"));
      return false;
    }
    setTab(next);
    return true;
  }
  const chunkPlaybackError = t("This browser cannot play the recording. Check that the local parts are available and supported.", "此浏览器无法播放录音。请检查本地录音部分是否可用且受支持。");
  const updatePlaybackRange = useCallback(
    (range: { start: number; end: number } | null) => {
      setSampleRange((current) =>
        current?.start === range?.start && current?.end === range?.end
          ? current
          : range,
      );
    },
    [],
  );
  const [agentRecovery,setAgentRecovery]=useState(()=>!!pendingAgentReceipt(m.id));
  useEffect(()=>{
    const changed=()=>setAgentRecovery(!!pendingAgentReceipt(m.id));changed();
    window.addEventListener("memo-agent-recovery-changed",changed);
    return ()=>window.removeEventListener("memo-agent-recovery-changed",changed);
  },[m.id]);
  const locked = saving || processing || dirtyMemoItems.size > 0 || agentRecovery || deletedRemotely;
  const activeLocalWrites = useRef(0);
  // Decoder metadata can arrive while consent or a request holds the meeting version.
  useEffect(() => {
    if (!measuredAudio || confirmStage || locked) return;
    setMeasuredAudio(undefined);
    if (m.audio?.hash === measuredAudio.hash && !m.audio.chunked && m.audio.duration !== measuredAudio.duration)
      void persistQuietly({ ...m, audio: retainRecordingOverlap(m.audio, { ...m.audio, duration: measuredAudio.duration }) });
  }, [measuredAudio, confirmStage, locked, m]);

  // A recording saved from the in-app recorder opens the transcription confirmation by itself.
  useEffect(() => {
    if (locked || confirmStage || !m.audio || m.segments.length > 0) return;
    // Wait until the player's measured length is saved; a later save would change the meeting under the request.
    if (!m.audio.chunked && (playerDuration?.hash !== m.audio.hash || playerDuration.duration !== m.audio.duration || measuredAudio)) return;
    if (takeTranscribeAfterSave(m.id)) void prepareConfirmation("speech");
  }, [m.id, m.audio, m.segments.length, locked, confirmStage, playerDuration, measuredAudio]);

  useEffect(() => {
    const changed = () => setProcessing(isProcessingMeeting(m.id));
    addEventListener("memo-processing-changed", changed);
    return () => removeEventListener("memo-processing-changed", changed);
  }, [m.id]);
  useEffect(() => {
    playbackIntent.current += 1;
    let cancelled = false,
      object = "";
    if (m.audio?.chunked) {
      setUrl("");
      setChunkManifest(undefined);
      setChunkProgress(undefined);
      void getLongAudioManifest(m.id)
        .then(async (manifest) => {
          const progress = await getChunkedProgress(m);
          if (!cancelled) {
            setChunkManifest(manifest);
            setChunkProgress(progress);
            setAudioMissing(!manifest);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setChunkManifest(undefined);
            setAudioMissing(true);
          }
        });
      return () => { cancelled = true; };
    }
    setChunkManifest(undefined);
    setChunkProgress(undefined);
    void getAudio(m.id)
      .then((blob) => {
        if (cancelled) return;
        if (blob) {
          object = URL.createObjectURL(blob);
          setUrl(object);
          setAudioMissing(false);
        } else {
          setUrl("");
          setAudioMissing(!!m.audio);
        }
      })
      .catch(() => setAudioMissing(true));
    return () => {
      cancelled = true;
      if (object) URL.revokeObjectURL(object);
    };
  }, [m.id, m.audio?.hash, m.audio?.present, m.audio?.chunked]);
  useEffect(() => {
    if (!chunkManifest || chunkManifest.meetingId !== m.id || !m.audio?.chunked) {
      setChunkPlayer(undefined);
      if (player.current instanceof ChunkedAudio) player.current = null;
      return;
    }
    const audio = new ChunkedAudio(chunkManifest);
    player.current = audio;
    setChunkPlayer(audio);
    return () => {
      if (player.current === audio) player.current = null;
      audio.dispose();
    };
  }, [m.id, chunkManifest?.meetingId, chunkManifest?.manifestSha256]);
  useEffect(() => {
    // Saved voice vectors feed the speaker review hints. They change only when a local
    // analysis ends, so reload on entering the tab and after processing stops.
    if (tab !== "speakers" || processing) return;
    let cancelled = false;
    void listCurrentAcousticEmbeddings(m.id)
      .then((records) => { if (!cancelled) setVoiceEvidence(records); })
      .catch(() => { if (!cancelled) setVoiceEvidence([]); });
    return () => { cancelled = true; };
  }, [m.id, tab, processing]);
  useEffect(() => {
    if (!chunkPlayer) return;
    const stopAtCueEnd = () => {
      if (playUntil.current !== null && chunkPlayer.currentTime >= playUntil.current) {
        if (continueCueQueue(chunkPlayer)) return;
        chunkPlayer.pause();
        playUntil.current = null;
      }
    };
    const reportPlaybackError = () => setNotice(chunkPlaybackError);
    chunkPlayer.addEventListener("timeupdate", stopAtCueEnd);
    chunkPlayer.addEventListener("error", reportPlaybackError);
    return () => {
      chunkPlayer.removeEventListener("timeupdate", stopAtCueEnd);
      chunkPlayer.removeEventListener("error", reportPlaybackError);
    };
  }, [chunkPlayer, chunkPlaybackError]);
  async function persist(next: Meeting | (() => Promise<Meeting>), blob?: Blob) {
    activeLocalWrites.current += 1;
    setSaving(true);
    try {
      if (deletedRemotely) throw new Error(t("This meeting was deleted in another tab. Copy your draft before leaving.", "此会议已在另一个标签页删除。离开前请复制草稿。"));
      const write = typeof next === "function"
        ? trackMeetingOperation(m.id, async () => saveMeeting(await next(), blob))
        : saveMeeting(next, blob);
      pendingMeetingWrite.current = write;
      let saved: Meeting;
      try { saved = await write; }
      finally { if (pendingMeetingWrite.current === write) pendingMeetingWrite.current = undefined; }
      latestLocallySaved.current = saved;
      onUpdate(saved);
      return saved;
    } catch (e) {
      onError(
        e instanceof Error
          ? e.message
          : "Could not save locally. Export your work and check available storage.",
      );
      throw e;
    } finally {
      activeLocalWrites.current -= 1;
      setSaving(activeLocalWrites.current > 0);
    }
  }
  async function persistQuietly(next: Meeting) {
    try {
      await persist(next);
    } catch {
      /* preserve the last saved state and show feedback */
    }
  }
  function setMemoItemDirty(itemId: string, dirty: boolean) {
    const next = new Set(dirtyMemoItemsRef.current);
    if (dirty) next.add(itemId); else next.delete(itemId);
    dirtyMemoItemsRef.current = next;
    setDirtyMemoItems(next);
    window.dispatchEvent(new Event("memo-drafts-changed"));
  }
  function waitForMemoDrafts(): Promise<void> {
    if (!dirtyMemoItemsRef.current.size) return Promise.resolve();
    if (document.querySelector("[data-memo-save-error]")) return Promise.reject(new Error("draft-save-failed"));
    return new Promise((resolve, reject) => {
      const cleanup = () => { window.removeEventListener("memo-drafts-changed", changed); window.removeEventListener("memo-draft-failed", failed); };
      const changed = () => { if (!dirtyMemoItemsRef.current.size) { cleanup(); resolve(); } };
      const failed = (event: Event) => { cleanup(); reject((event as CustomEvent<unknown>).detail ?? new Error("draft-save-failed")); };
      window.addEventListener("memo-drafts-changed", changed);
      window.addEventListener("memo-draft-failed", failed);
      changed();
    });
  }
  async function saveMemoEdit(memoId: string, itemId: string, edit: MemoItemEdit) {
    return queueMemoEdit(base => editMemoItem(base, memoId, itemId, edit));
  }
  async function queueMemoEdit(apply: (meeting: Meeting) => Meeting) {
    const previous = memoWriteQueue.current ?? pendingMeetingWrite.current;
    const revision = m.revision;
    const task = trackMeetingOperation(m.id, async () => {
      const base = previous ? await previous : latestLocallySaved.current;
      if (base.revision !== revision) throw new Error(t("The transcript changed. Review the current source before saving this note.", "转录已更改。保存笔记前请检查当前来源。"));
      const updated = apply(base);
      return updated === base ? base : await persist(updated);
    });
    memoWriteQueue.current = task;
    try { await task; }
    catch (error) { onError(error instanceof Error ? error.message : t("Could not save the note.", "无法保存笔记。")); throw error; }
    finally { if (memoWriteQueue.current === task) memoWriteQueue.current = undefined; }
  }
  function reviewMemoItem(
    versionId: string,
    itemId: string,
    state: "accepted" | "pending" | "rejected",
    article: Element | null,
  ) {
    const interactionKey = `${versionId}:${itemId}`;
    const textControl = article?.querySelector("textarea");
    const text = textControl?.value;
    const ownerControl = (
      article?.querySelector(
        'select[data-action-owner]',
      ) as HTMLSelectElement | null
    );
    const owner = ownerControl?.value;
    const dueControl = (
      article?.querySelector(
        'input[data-action-due]',
      ) as HTMLInputElement | null
    );
    const due = dueControl?.value;
    // Disabled controlled fields may still show the pre-save DOM value. In that
    // case use the confirmed prior write's value instead of reapplying it.
    const textDisabled = textControl?.disabled ?? false;
    const ownerDisabled = ownerControl?.disabled ?? false;
    const dueDisabled = dueControl?.disabled ?? false;
    if (state !== "rejected" && !text?.trim()) {
      if (reviewInteraction.current?.key === interactionKey)
        reviewInteraction.current = undefined;
      onError("Add note text before accepting or reviewing it.");
      return;
    }
    if (reviewWriteInFlight.current) {
      if (reviewInteraction.current?.key === interactionKey && reviewInteraction.current.phase === "pending") reviewInteraction.current = undefined;
      onError(t("Wait for the current review to finish saving before reviewing another item.", "请等待当前审阅保存完成，再审阅其他项目。"));
      return;
    }
    const hadDirtyDrafts = dirtyMemoItemsRef.current.size > 0;
    const draftsSaved = waitForMemoDrafts();
    (document.activeElement as HTMLElement | null)?.blur();
    reviewWriteInFlight.current = true;
    setReviewBusy(true);
    reviewInteraction.current = { key: interactionKey, phase: "committing" };
    // Register the decision while queued, before a PWA update can drain the prior write.
    void trackMeetingOperation(m.id, async () => {
      await draftsSaved;
      const pendingWrite = memoWriteQueue.current ?? pendingMeetingWrite.current;
      // Apply this review only after our own earlier draft write succeeds. The
      // next CAS still rejects any intervening write from another tab.
      const base = pendingWrite ? await pendingWrite : latestLocallySaved.current;
      if (base.revision !== m.revision) {
        onError(t("The transcript changed while this review was waiting. Review the updated source before accepting or rejecting the note.", "等待保存时转录已更改。接受或拒绝笔记前，请先审阅更新后的来源。"));
        return;
      }
      await persistQuietly({
      ...base,
      memos: base.memos.map((v) =>
        v.id === versionId
          ? {
              ...v,
              items: v.items.map((x) =>
                x.id === itemId
                  ? {
                      ...x,
                      text: hadDirtyDrafts || (pendingWrite && textDisabled) ? x.text : text?.trim() || x.text,
                      ...(owner !== undefined && !hadDirtyDrafts && !(pendingWrite && ownerDisabled)
                        ? { ownerId: owner || null }
                        : {}),
                      ...(due !== undefined && !hadDirtyDrafts && !(pendingWrite && dueDisabled) ? { dueDate: due || null } : {}),
                      review: state,
                      reviewedRevision: base.revision,
                    }
                  : x,
              ),
            }
          : v,
      ),
      });
    }).catch((error: unknown) => { onError(`${t("The draft could not be saved, so the item was not reviewed. Your draft remains available.", "草稿保存失败，项目未被审阅。草稿仍保留。")}${error instanceof Error && error.message !== "draft-save-failed" ? ` ${error.message}` : ""}`); }).finally(() => {
      reviewWriteInFlight.current = false;
      setReviewBusy(false);
      if (
        reviewInteraction.current?.key === interactionKey &&
        reviewInteraction.current.phase === "committing"
      )
        reviewInteraction.current = undefined;
    });
  }
  async function change(fn: (m: Meeting) => Meeting) {
    try {
      await persist(fn(m));
    } catch {
      /* feedback is displayed without clearing the editor */
    }
  }
  async function startPlayback(message = "Playback could not start.") {
    const audio = player.current;
    if (!audio) return;
    const intent = ++playbackIntent.current;
    try {
      await audio.play();
    } catch (error) {
      if (intent !== playbackIntent.current || audio !== player.current) return;
      setNotice(message);
      throw error;
    }
    if (intent === playbackIntent.current && audio === player.current) {
      setNotice(current => current === "Playback could not start." || current === "Playback could not start. Check this browser supports the recording format." ? "" : current);
    }
  }
  function pausePlayback() {
    playbackIntent.current += 1;
    player.current?.pause();
  }
  async function togglePlayback() {
    const audio = player.current;
    if (!audio) return;
    if (!audio.paused && !audio.ended) pausePlayback();
    else {
      setAudioStopToken(value => value + 1);
      playUntil.current = null;
      await startPlayback();
    }
  }
  function cueRange(start: number, end: number | null) {
    if (!player.current) {
      setNotice("This source has no playable local audio range.");
      return;
    }
    cueQueue.current = [];
    setSampleRange({ start, end: end ?? Math.min(duration || start + 20, start + 20) });
    setAudioStopToken((value) => value + 1);
    playUntil.current = end;
    player.current.currentTime = start;
    playback.refresh();
    void startPlayback("Playback could not start. Check this browser supports the recording format.").catch(() => undefined);
  }
  /** Play several ranges one after another; any other cue or seek replaces the sequence. */
  function cueSequence(ranges: { start: number; end: number }[]) {
    const [first, ...rest] = ranges;
    if (!first) return;
    cueRange(first.start, first.end);
    if (player.current) cueQueue.current = rest;
  }
  function cue(s: Segment) {
    if (s.start === null) {
      setNotice("This source has no playable local audio range.");
      return;
    }
    cueRange(s.start, s.end);
  }
  function memoConfirmation(
    selection: MemoConfirmation["selection"],
    chosenTemplate: MemoTemplate | undefined,
    mode: "default" | "standard" | "pi",
    savedStandard?: MemoPipeline,
  ): MemoConfirmation {
    const outputLanguage = getMemoOutputLanguage();
    const confirmation: MemoConfirmation = { selection, template: chosenTemplate, outputLanguage };
    const previous = savedStandard ?? resumablePipeline(m, selection, true, chosenTemplate);
    const keepStandard = previous || needsMemoBillingReview(m, { selection });
    if (!visitor && supportsAgentMemo(selection) && (mode === "pi" || (mode === "default" && !keepStandard))) {
      try {
        const agentPlan = resumableAgentMemo(m, selection, chosenTemplate) ?? planAgentMemo(m, selection, outputLanguage, chosenTemplate);
        return { ...confirmation, agentPlan, outputLanguage: agentPlan.outputLanguage };
      } catch (error) {
        return { ...confirmation, agentPlanError: error instanceof Error ? error.message : "Could not prepare selective review." };
      }
    }
    try {
      const plan = previous ?? planMemo(m, selection.provider, selection.model, chosenTemplate);
      return { ...confirmation, plan, outputLanguage: plan ? plan.outputLanguage ?? "meeting" : outputLanguage };
    } catch (error) {
      return { ...confirmation, planError: error instanceof Error ? error.message : "The standard memo plan is unavailable." };
    }
  }
  async function prepareConfirmation(stage: "speech" | "memo", savedStandard?: MemoPipeline) {
    try {
      const selection = savedStandard ? { provider: savedStandard.provider, model: savedStandard.model } : { ...getSelection(stage) };
      setReviewedRetry(false);
      if (stage === "memo") setCostAcknowledged(false);
      if (stage === "speech") setAcousticConsent(readAcousticContinuityDefault());
      if (stage === "speech" && m.audio?.chunked) {
        const manifest = await getLongAudioManifest(m.id);
        if (!manifest) throw new Error("The chunk manifest is missing. Reattach or restore the long recording before transcription.");
        await assertRetainedChunkResults(m);
        const progress = await getChunkedProgress(m);
        setChunkManifest(manifest);
        setChunkProgress(progress);
      }
      setConfirmed(stage === "memo"
        ? memoConfirmation(selection, savedStandard ? savedStandard.template : template, savedStandard ? "standard" : "default", savedStandard)
        : { selection });
      setConfirmStage(stage);
    } catch(error) { onError(error instanceof Error ? error.message : "Could not prepare the memo plan."); }
  }
  function prepareSavedAgentConfirmation(planId: string) {
    const agentPlan = m.memoAgents?.find(plan => plan.id === planId);
    if (!agentPlan || agentPlan.state === "completed" || agentPlan.sourceRevision !== m.revision) {
      onError("The confirmed review changed. Open its confirmation again.");
      return;
    }
    setReviewedRetry(false);
    setCostAcknowledged(false);
    setConfirmed({
      selection: { provider: agentPlan.provider, model: agentPlan.model },
      plan: null,
      agentPlan,
      template: agentPlan.template,
      outputLanguage: agentPlan.outputLanguage,
    });
    setConfirmStage("memo");
  }
  /** Start a Pi review focused on passages an earlier run left unread; nothing is sent until confirmed. */
  function prepareGapFill(ranges: [number, number][]) {
    const selection = { ...getSelection("memo") };
    try {
      const outputLanguage = getMemoOutputLanguage();
      const agentPlan = planAgentMemo(m, selection, outputLanguage, memo?.template, ranges.slice(0, 128), memo?.id, memo?.items.map(item => ({ type: item.type, text: item.text })));
      setReviewedRetry(false);
      setCostAcknowledged(false);
      setConfirmed({ selection, plan: null, agentPlan, template: memo?.template, outputLanguage: agentPlan.outputLanguage });
      setConfirmStage("memo");
    } catch (error) { onError(error instanceof Error ? error.message : "Could not prepare the gap-fill review."); }
  }
  async function process(action: "generate" | "recover" = "generate") {
    if (!confirmStage || locked || (confirmStage === "speech" && invalidTranscriptionVoiceCount)) return;
    const localOnly = action === "recover";
    if (localOnly && (!confirmed?.agentPlan || confirmStage !== "memo" || !hasSavedAgentFinal(m, confirmed.agentPlan))) return;
    if (confirmStage === "memo") {
      if (isProcessingMeeting(m.id) || pendingAgentReceipt(m.id)) return;
      if (!localOnly && confirmed?.agentPlan && remainingAgentRequests(confirmed.agentPlan) === 0) return;
      if (!confirmed || confirmed.agentPlanError || (confirmed.planError && !confirmed.agentPlan)) return;
      const canGenerate = getKey(confirmed.selection.provider) || (visitor && !visitorExhausted && !confirmed.agentPlan);
      if (!localOnly && (!costAcknowledged || !canGenerate)) return;
      if (!localOnly && needsMemoBillingReview(m, confirmed) && !reviewedRetry) return;
    }
    if (confirmStage === "memo" && !navigateTab("memo")) return;
    const stage = confirmStage;
    setConfirmStage(undefined);
    setProcessing(true);
    setProcessingKind(localOnly ? "local" : "provider");
    setChunkProgressText("");
    setNotice("");
    let acousticProvider: WavLmSpeakerEmbeddingProvider | undefined;
    let acousticRequestController: AbortController | undefined;
    try {
      if (stage === "speech" && analyzeVoicesAfterSpeech) requireVoiceAnalysisLocks();
      if (stage === "speech" && m.audio?.chunked && analyzeVoicesAfterSpeech) {
        setProcessingKind("local");
        acousticRequestController = beginRequest(m.id);
        acousticProvider = new WavLmSpeakerEmbeddingProvider({ allowRemoteDownload: true });
        await acousticProvider.load({
          consent: true,
          signal: acousticRequestController.signal,
          onProgress: (progress) => {
            const detail = progress.total ? ` ${Math.round((progress.loaded ?? 0) / progress.total * 100)}%` : "";
            setChunkProgressText(t(`Preparing local speaker model${detail}`, `正在准备本地说话人模型${detail}`));
          },
        });
        setChunkProgressText(t("Local speaker model ready; continuing with bounded processing.", "本地说话人模型已就绪；继续进行受限分块处理。"));
      }
      const completed = stage === "speech" && m.audio?.chunked
        ? await runChunkedSpeech(m, {
            selection: confirmed!.selection,
            visitor,
            requestController: acousticRequestController,
            acoustic: acousticProvider ? {
              provider: acousticProvider,
              consent: true,
              expectedVoices,
              onProgress: (progress) => {
                setProcessingKind("local");
                if (progress.phase === "sample") setChunkProgressText(t(`Analyzing local voice sample in part ${ (progress.chunkIndex ?? 0) + 1 }`, `正在分析第 ${(progress.chunkIndex ?? 0) + 1} 部分的本地声音样本`));
                else if (progress.phase === "assignment") setChunkProgressText(t("Associating anonymous voices across parts", "正在跨部分关联匿名声音"));
              },
            } : undefined,
            reviewedChunks: chunkProgress?.blockedIndex != null && reviewedRetry ? [chunkProgress.blockedIndex] : undefined,
            onProgress: ({ done, total, index }) => {
              setProcessingKind("provider");
              setChunkProgressText(t(`Transcribing part ${index + 1} of ${total}`, `正在转录第 ${index + 1}/${total} 部分`));
              setChunkProgress({ total, done, nextIndex: index + 1, blockedIndex: null });
            },
          })
        : await runJob(m, stage, confirmed ? {...confirmed,reviewedRetry,localOnly,onCheckpoint:onUpdate} : undefined);
      onUpdate(completed);
      setViewVersion(undefined);
      let voiceNote = "";
      if (stage === "speech" && m.audio?.chunked && analyzeVoicesAfterSpeech) {
        voiceNote = ` ${await acousticSummaryText(m.id, expectedVoices).catch(() => t("The local voice matching status is unavailable.", "暂时无法读取本地声音匹配结果。"))}`;
      }
      if (stage === "speech" && !m.audio?.chunked && analyzeVoicesAfterSpeech) {
        // The transcript is already saved; a failed local check must not undo it.
        try {
          voiceNote = ` ${await checkSingleRecordingVoices(completed)}`;
        } catch (voiceError) {
          voiceNote = ` ${t("The local voice check did not finish; the transcript is saved.", "本地声音检查未完成；转录已保存。")} ${voiceError instanceof Error ? voiceError.message : ""}`;
        }
      }
      const completedNotice = stage === "speech"
        ? [
              t("Transcription finished. You can generate notes without confirming speaker names.", "转录已完成。无需确认说话人姓名即可生成笔记。"),
              !analyzeVoicesAfterSpeech && completed.speakers.length > 0 && (m.audio?.chunked?.chunkCount ?? 0) > 1
                ? t("Source speaker labels are numbered separately in each recording part.", "原始说话人标签在各录音分段中独立编号。")
                : "",
              voiceNote.trim(),
          ].filter(Boolean).join(" ")
        : t("New memo version ready for review.", "新版本笔记已就绪，请审阅。");
      setNotice(visitor && !localOnly && getVisitorRemaining() === 0
        ? `${completedNotice} ${visitorMessage("exhausted", uiLanguage)}`
        : completedNotice);
      navigateTab(
        stage === "speech"
          ? completed.speakers.length
            ? "speakers"
            : "transcript"
          : "memo",
      );
    } catch (e) {
      onError(e instanceof Error ? e.message : "Processing did not complete.");
      const latest = await getMeeting(m.id);
      if (latest) {
        onUpdate(latest);
        if (latest.audio?.chunked) setChunkProgress(await getChunkedProgress(latest));
      }
    } finally {
      acousticProvider?.dispose();
      if (acousticRequestController) finishRequest(acousticRequestController);
      setProcessing(false);
      setChunkProgressText("");
    }
  }
  async function exportVoiceEvaluationFile() {
    try {
      const data = await exportVoiceEvaluation(m.id);
      if (!data.samples.length) {
        setNotice(t("No saved voice samples to export. Run Auto-match voices first.", "没有可导出的声音样本。请先运行“自动关联声音”。"));
        return;
      }
      download(new Blob([JSON.stringify(data)], { type: "application/json" }), `${safeFilename(m.title)}-voice-evaluation.json`);
      const withReference = data.samples.filter((sample) => sample.reference !== null).length;
      setNotice(t(
        `Exported ${data.samples.length} voice samples; ${withReference} have a confirmed speaker as reference. The file holds voice-derived data and no transcript text or names: keep it private.`,
        `已导出 ${data.samples.length} 个声音样本，其中 ${withReference} 个有已确认的说话人作为参考答案。文件含有由声音计算出的数据，不含转录文字和姓名：请勿公开。`,
      ));
    } catch {
      onError("Could not export voice evaluation data.");
    }
  }
  function recoveredTurnText(before: Meeting, after: Meeting) {
    const unknown = new Set(before.segments.filter(s => !s.speakerIds.length).map(s => s.id));
    if (!unknown.size) return "";
    const matched = after.segments.filter(s => unknown.has(s.id) && s.speakerIds.length).length;
    const remaining = unknown.size - matched;
    return uiLanguage === "ms"
      ? ` ${matched} petikan yang sebelum ini tidak dikenal pasti kini dipadankan. ${remaining} masih belum dipadankan.`
      : t(` Previously unattributed passages (${matched} matched, ${remaining} still unassigned).`,
          ` 为 ${matched} 个先前未归属的段落匹配了声音，仍有 ${remaining} 个未归属。`);
  }
  async function acousticSummaryText(meetingId: string, expectedVoices?: number): Promise<string> {
    const result = await readAcousticOutcome(meetingId);
    if (result.checkpointState !== "completed") {
      return t("Local voice matching is incomplete.", "本地声音匹配尚未完成。") + (result.error ? ` ${result.error}` : "");
    }
    if (!result.labels) return t("The original transcription had no speaker labels to group.", "原始转录没有可归组的说话人标签。");
    const unresolved = result.labels - result.byState.matched - result.byState.new_identity;
    const counts = uiLanguage === "ms"
      ? `Kumpulan suara yang dikesan: ${result.voices}. Label sumber yang belum dipadankan: ${unresolved}.`
      : t(`Anonymous voice groups detected: ${result.voices}. Unassigned source labels: ${unresolved}.`,
          `自动检测到 ${result.voices} 个匿名声音组。仍有 ${unresolved} 个来源标签未归组。`);
    return expectedVoices !== undefined && result.voices > expectedVoices
      ? `${counts} ${t("Some voices were too different to combine.", "部分声音差异较大，已单独保留。")}`
      : counts;
  }
  /** Local voice check for one non-chunked recording; saves the result and returns a notice. */
  async function checkSingleRecordingVoices(source: Meeting): Promise<string> {
    return withVoiceAnalysisLock(source.id, async () => {
      setProcessingKind("local");
      const controller = beginRequest(source.id);
      const provider = new WavLmSpeakerEmbeddingProvider({ allowRemoteDownload: true });
      try {
        const latest = await getMeeting(source.id);
        if (!latest || latest.version !== source.version) throw new Error("This meeting changed. Reload before starting a request.");
        const single = await analyzeSingleRecordingVoices(source, {
          provider,
          consent: true,
          signal: controller.signal,
          onProgress: (progress) => {
            if (progress.phase === "model") {
              const detail = progress.total ? ` ${Math.round(progress.done / progress.total * 100)}%` : "";
              setChunkProgressText(t(`Preparing local speaker model${detail}`, `正在准备本地说话人模型${detail}`));
            } else if (progress.phase === "sample") {
              setChunkProgressText(t(`Analyzing local voice sample ${progress.done} of ${progress.total}`, `正在分析第 ${progress.done}/${progress.total} 个本地声音样本`));
            } else {
              setChunkProgressText(t("Grouping anonymous voices", "正在归并匿名声音"));
            }
          },
        });
        await persist(single.meeting);
        const { comparedLabels, mergedLabels, unresolvedLabels } = single.summary;
        return t(
          `Local voice check: ${comparedLabels} speaker labels compared, ${mergedLabels} merged by voice, ${unresolvedLabels} left unresolved. Undo restores the previous speakers.`,
          `本地声音检查：比较了 ${comparedLabels} 个说话人标签，按声音合并 ${mergedLabels} 个，${unresolvedLabels} 个保持未解决。撤销可恢复之前的说话人。`,
        ) + recoveredTurnText(source, single.meeting);
      } finally {
        provider.dispose();
        finishRequest(controller);
      }
    });
  }
  async function analyzeAcousticVoices() {
    if (invalidLocalVoiceCount) return;
    setAcousticConfirm(false);
    setProcessingKind("local");
    setProcessing(true);
    setChunkProgressText(t("Preparing local speaker model", "正在准备本地说话人模型"));
    let controller: AbortController | undefined;
    let acousticProvider: WavLmSpeakerEmbeddingProvider | undefined;
    try {
      // Single-recording analysis acquires this lock in checkSingleRecordingVoices.
      if (!m.audio?.chunked) {
        const latest = await getMeeting(m.id);
        if (!latest) throw new Error("This meeting is no longer available.");
        const text = await checkSingleRecordingVoices(latest);
        navigateTab("speakers");
        setNotice(text);
        return;
      }
      await withVoiceAnalysisLock(m.id, async () => {
        const latest = await getMeeting(m.id);
        if (!latest) throw new Error("This meeting is no longer available.");
        if (!latest.audio?.chunked) throw new Error("This meeting changed. Reload before starting a request.");
        const manifest = await getLongAudioManifest(latest.id);
        if (!manifest) throw new Error("The chunk manifest is missing. Reattach or restore the long recording before local analysis.");
        controller = beginRequest(latest.id);
        acousticProvider = new WavLmSpeakerEmbeddingProvider({ allowRemoteDownload: true });
        const analyzed = await analyzeExistingMeetingAcoustics(latest, {
          expectedVoices,
          manifest,
          provider: acousticProvider,
          consent: true,
          signal: controller.signal,
          onProgress: (progress) => {
            if (progress.phase === "model") {
              const detail = progress.model?.total ? ` ${Math.round((progress.model.loaded ?? 0) / progress.model.total * 100)}%` : "";
              setChunkProgressText(t(`Preparing local speaker model${detail}`, `正在准备本地说话人模型${detail}`));
            } else if (progress.phase === "sample") {
              setChunkProgressText(t(`Analyzing local voice sample in part ${(progress.chunkIndex ?? 0) + 1}`, `正在分析第 ${(progress.chunkIndex ?? 0) + 1} 部分的本地声音样本`));
            } else {
              setChunkProgressText(t("Associating anonymous voices across parts", "正在跨部分关联匿名声音"));
            }
          },
        });
        await persist(analyzed);
        navigateTab("speakers");
        setNotice(`${t("Anonymous voice continuity was updated locally. Ambiguous voices remain unresolved.", "匿名声音连续性已在本地更新。模糊声音保持未解决状态。")} ${await acousticSummaryText(latest.id, expectedVoices)}${recoveredTurnText(latest, analyzed)}`);
      });
    } catch (error) {
      onError(error instanceof Error ? error.message : "Local speaker analysis did not complete.");
    } finally {
      acousticProvider?.dispose();
      if (controller) finishRequest(controller);
      setProcessing(false);
      setChunkProgressText("");
    }
  }
  async function attach(file: File) {
    if (deletedRemotely) return;
    setSaving(true);
    try {
      if (isLongRecordingCandidate(file)) {
        if (m.audio && !m.audio.chunked)
          throw new Error("This meeting belongs to a different recording. Create a new meeting to preserve its source evidence.");
        if (!m.audio && m.segments.some((segment) => segment.start !== null) && !confirm(t("Confirm this is the original recording for the imported timestamps. Verify playback before relying on the evidence.", "请确认这是导入时间戳对应的原始录音。依赖此证据前请验证播放。"))) return;
        const result = await attachLongRecording(file, m, {
          onProgress: (progress) => setImportProgress(`${progress.phase}: ${progress.done}/${progress.total}`),
        });
        onUpdate(result.meeting);
        if (result.warnings.length) setNotice(result.warnings.join(" "));
      } else {
        const info = await inspectAudio(file);
        if (m.audio && m.audio.hash !== info.hash)
          throw new Error("This meeting belongs to a different recording. Create a new meeting to preserve its source evidence.");
        if (!m.audio && m.segments.some((s) => s.start !== null) && !confirm(t("Confirm this is the original recording for the imported timestamps. Verify playback before relying on the evidence.", "请确认这是导入时间戳对应的原始录音。依赖此证据前请验证播放。")))
          return;
        onUpdate(await saveMeeting({ ...m, audio: retainRecordingOverlap(m.audio, info) }, file));
      }
    } catch (e) {
      onError(e instanceof Error ? e.message : "Could not attach recording.");
    } finally {
      setImportProgress("");
      setSaving(false);
    }
  }
  async function exportFile(format: "md" | "txt" | "json" | "zip") {
    try {
      const blob =
        format === "zip"
          ? await backupMeeting(m)
          : new Blob(
              [
                format === "json"
                  ? JSON.stringify(
                      await meetingBackupDocument(m),
                      null,
                      2,
                    )
                  : markdown(m, viewVersion),
              ],
              { type: format === "json" ? "application/json" : "text/plain" },
            );
      download(blob, `${safeFilename(m.title)}.${format}`);
      if (m.audio?.chunked)
        setNotice(t("Long recordings are not included in backups. Keep the original file.", "备份不包含长录音。请保留原始文件。"));
    } catch {
      onError(
        "Could not create a backup. Check local audio access and available memory.",
      );
    }
  }
  async function markInterrupted() {
    if (locked || pendingAgentReceipt(m.id)) return;
    try {
      if (navigator.locks) {
        const locks = await navigator.locks.query();
        if (locks.held?.some((l) => l.name === `meeting-memo-job:${m.id}`))
          throw new Error("Another tab is still processing this meeting.");
      }
      if (
        !confirm(
          t("Mark the unfinished request as outcome unknown? This does not cancel remote processing or make a retry free. Check your provider account before submitting again.", "将未完成的请求标记为结果未知吗？这不会取消远端处理，也不保证重试免费。再次提交前请检查服务商账户。"),
        )
      )
        return;
      await persist(markInterruptedRequests(m));
    } catch (e) {
      onError(e instanceof Error ? e.message : "Could not resolve job state.");
    }
  }
  const [viewVersion, setViewVersion] = useState<string>();
  const memo = m.memos.find((v) => v.id === viewVersion) || m.memos.at(-1),
    unknown = m.speakers.filter((s) => !s.confirmed).length,
    pending = m.segments.filter((s) => !s.reviewed).length,
    accounting = summarizeMeetingAccounting(m.jobs);
  const memoLedger = useMemo(() => memo ? memoCoverage(m, memo.id) : undefined, [m, memo]);
  const reviewSummary = useMemo(() => memo ? summarizeMemoReview(m, memo.id) : undefined, [m, memo]);
  const sections = memo?.template ? blueprints[memo.template].sections : [];
  const fallbackTypes = ["summary", "discussion", "decision", "action", "question", "risk"] as const;
  const sectionTypes = [...new Set([...(memo?.template ? ["action" as const] : []), ...sections.map(section => section.type), ...fallbackTypes])];
  const sectionNames = {
    summary: t("Summary", "会议摘要"), discussion: t("Highlights", "讨论重点"), decision: t("Decisions", "决定"),
    action: t("Action items", "行动事项"), question: t("Open questions", "待确认"), risk: t("Risks", "风险"),
  };
  const priorityNames = {
    decision: t("Decision", "决定"), action: t("Action", "行动"), question: t("Question", "问题"), risk: t("Risk", "风险"),
    source_changed: t("Source changed", "来源已更改"), edited: t("Edited text needs checking", "修改内容待核对"),
    many_sources: t("Many citations", "引用较多"), missing_owner: t("Owner unspecified", "负责人未指定"), missing_due: t("Due date unspecified", "截止日期未指定"),
  };
  const priorityPending = memo && reviewSummary ? memo.items.filter(item => reviewSummary.priorityItemIds.includes(item.id) &&
    (item.review !== "accepted" && item.review !== "rejected" || memo.sourceRevision !== m.revision && item.reviewedRevision !== m.revision)).length : 0;
  useEffect(() => {
    let cancelled = false;
    if (!memo) { setCompletionStatus("none"); return; }
    void getMemoReviewCompletion(m, memo.id).then(status => { if (!cancelled) setCompletionStatus(status); }).catch(() => { if (!cancelled) setCompletionStatus("stale"); });
    return () => { cancelled = true; };
  }, [m, memo]);
  const segmentIndexById = useMemo(
    () => new Map(m.segments.map((seg, idx) => [seg.id, idx])),
    [m.segments],
  );
  const evidenceIndex = useMemo(() => {
    const result = new Map<string, Segment>();
    for (const segment of [...m.segments, ...m.history]) {
      const key = `${segment.id}:${segment.revision}`;
      if (!result.has(key)) result.set(key, segment);
    }
    return result;
  }, [m.segments, m.history]);
  const groups = useMemo(() => {
    const result: ReturnType<typeof groupTranscript> = [];
    let run: Segment[] = [];
    const flush = () => { result.push(...groupTranscript(run)); run = []; };
    for (const segment of m.segments) {
      if ((pendingOnly && segment.reviewed) || (speakerFilter === "unknown" ? segment.speakerIds.length !== 0 : Boolean(speakerFilter && !segment.speakerIds.includes(speakerFilter)))) flush();
      else run.push(segment);
    }
    flush();
    return result;
  }, [m.segments, pendingOnly, speakerFilter]);
  const pageSize = 40;
  const page = Math.min(transcriptPage, Math.max(0, Math.ceil(groups.length / pageSize) - 1));
  const visibleGroups = groups.slice(page * pageSize, (page + 1) * pageSize);
  const highlights = m.audio?.highlights ?? NO_HIGHLIGHTS;
  const highlightGroups = useMemo(
    () => placeHighlights(highlights, groups.map((g) => ({ start: g.segments[0].start, end: g.segments[g.segments.length - 1].end }))),
    [highlights, groups],
  );
  const groupOfHighlight = (at: number) => [...highlightGroups].find(([, marks]) => marks.includes(at))?.[0];
  function openHighlight(at: number) {
    const index = groupOfHighlight(at);
    if (index !== undefined) {
      setTranscriptPage(Math.floor(index / pageSize));
      const firstId = groups[index]!.segments[0].id;
      requestAnimationFrame(() => document.getElementById(`transcript-group-${firstId}`)?.scrollIntoView({ block: "center", behavior: "smooth" }));
    }
    if (canPlay) cueRange(at, null);
  }
  const evidenceHasTime = !!evidence && evidence.start !== null && evidence.end !== null && Number.isFinite(evidence.start) && Number.isFinite(evidence.end) && evidence.start >= 0 && evidence.end > evidence.start;
  const zipBackupLabel = m.audio?.chunked
    ? t("Meeting backup (long audio not included)", "会议备份（不含长录音）")
    : m.audio?.present && url && !audioMissing
      ? t("Full backup with audio", "完整备份（含录音）")
      : t("Meeting backup (no audio)", "会议备份（不含录音）");
  const { workspaceRef, playerBarRef } = usePlayerClearance(canPlay);
  return (
    <div ref={workspaceRef} data-unsaved-edit={deletedRemotely || undefined} className={`${canPlay ? "workspace has-player" : "workspace"}${tab === "memo" && miniPlayer ? " memo-mini-active" : ""}`}>
      {!recoveryAtAppLevel && <AgentResponseRecovery meetingId={m.id} localSave={{ title: m.title, onUpdate, onError }} t={t} />}
      <a href="#/" className="back-link">
        <Icon glyph={ArrowLeft} size="compact" />
        {t("All meetings", "所有会议")}
      </a>
      <section className="page-heading meeting-heading">
        <div>
          <div className="eyebrow">
            {m.kind === "erp" ? t("ERP DISCOVERY", "ERP 需求讨论") : t("MEETING WORKSPACE", "会议工作空间")}{" "}
            {m.synthetic && <Pill tone="sand">{t("Synthetic example", "模拟示例")}</Pill>}
          </div>
          <h1>{m.title}</h1>
          <p>
            {m.date} <span>·</span> {m.timezone} <span>·</span>{" "}
            {m.languages || t("Languages not specified", "未指定会议语言")}
          </p>
        </div>
        <div className="heading-actions">
          <Button
            className="icon-button"
            aria-label={t("Edit meeting details", "编辑会议资料")}
            data-tooltip={t("Edit meeting details", "编辑会议资料")}
            onClick={() => setMetadata(true)}
            disabled={locked}
          >
            <Icon glyph={Settings} size="navigation" />
          </Button>
          <details className="export-menu">
            <summary className="button secondary">
              <Icon glyph={Download} size="inline" />
              {memo?.template === "client" ? t("Internal export", "内部导出") : t("Export", "导出")}
              <Icon glyph={ChevronDown} size="small" />
            </summary>
            <div>
              {(["md", "txt", "json", "zip"] as const).map((f) => (
                <Button
                  key={f}
                  onClick={(e) => {
                    e.currentTarget.closest("details")?.removeAttribute("open");
                    void exportFile(f);
                  }}
                >
                  {f === "zip"
                    ? zipBackupLabel
                    : f === "json"
                      ? t("Meeting JSON (no audio)", "会议 JSON（不含录音）")
                      : `${f.toUpperCase()} ${t("notes", "笔记")}`}
                </Button>
              ))}
            </div>
          </details>
          <Button
            className="icon-button danger-text"
            aria-label={t("Delete meeting", "删除会议")}
            data-tooltip={t("Delete meeting and local recording", "删除会议及本地录音")}
            disabled={locked}
            onClick={async () => {
              if (
                confirm(
                  t(`Delete “${m.title}” and its local recording? Export a backup first if needed.`, `删除“${m.title}”及其本地录音吗？如有需要，请先导出备份。`),
                )
              ) {
                try {
                  await onDelete();
                } catch (e) {
                  onError(String(e));
                }
              }
            }}
          >
            <Icon glyph={Trash2} size="control" />
          </Button>
        </div>
      </section>
      <div className="workspace-toolbar">
        <div
          className="recording-info"
          role="group"
          aria-label={t("Recording details", "录音详情")}
        >
          <span className="round-icon">
            <Icon glyph={AudioLines} size="section" />
          </span>
          <div>
            <strong data-tooltip={m.audio?.name}>{m.audio?.name || t("No recording attached", "尚未附加录音")}</strong>
            <small>
              {m.audio
                ? `${(m.audio.size / 1024 / 1024).toFixed(1)} MB${duration ? ` · ${formatTime(duration)}` : ""}${audioMissing ? ` · ${t("audio missing on this device", "此设备缺少录音")}` : ""}`
                : t("Import audio to transcribe, or work from a transcript.", "导入录音进行转录，或使用已有转录。")}
            </small>
            {m.audio?.chunked && chunkManifest?.meetingId === m.id && (
              <div className="small muted">
                {t(`This recording plays from ${m.audio.chunked.chunkCount} local parts.`, `此录音由 ${m.audio.chunked.chunkCount} 个本地部分播放。`)}
              </div>
            )}
          </div>
        </div>
        <div className="toolbar-actions">
          <label className="button secondary compact">
            <Icon glyph={Upload} size="compact" />
            {m.audio ? t("Reattach source", "重新附加原录音") : t("Attach audio", "附加录音")}
            <input
              aria-label={t("Attach audio", "附加录音")}
              type="file"
              accept="audio/*,.m4a,.mp4,.webm,.flac"
              disabled={locked}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void trackMeetingOperation(m.id, () => attach(file));
              }}
            />
          </label>
          <Button
            className="button primary compact"
            data-tooltip={
              m.segments.length > 0
                ? t(
                    "Re-transcription keeps previous text, corrections and evidence in history.",
                    "重新转录会将之前的文字、修正和证据保留在历史记录中。",
                  )
                : undefined
            }
            onClick={() => void prepareConfirmation("speech")}
            disabled={locked || (m.audio?.chunked ? audioMissing || !chunkManifest : !url)}
          >
            <Icon glyph={AudioLines} size="compact" />
            {m.audio?.chunked && chunkProgress && chunkProgress.done > 0 && chunkProgress.done < chunkProgress.total
              ? t(`Resume transcription (${chunkProgress.done} of ${chunkProgress.total} parts done)`, `恢复转录（已完成 ${chunkProgress.done}/${chunkProgress.total} 部分）`)
              : t("Transcribe", "转录")}
          </Button>
          {m.audio?.present && m.segments.length > 0 && (
            <Button
              className="button secondary compact"
              onClick={() => setAcousticConfirm(true)}
              disabled={locked || audioMissing || (m.audio.chunked ? !chunkManifest : !url)}
            >
              {t("Auto-match voices", "自动关联声音")}
            </Button>
          )}
        </div>
      </div>
      {importProgress && <div className="notice" role="status">{t("Importing long recording", "正在导入长录音")} · {importProgress}</div>}
      {notice && !processing && (
        <div className="notice" role="status">
          <VisitorCreditMessage message={translateMessage(notice, uiLanguage)} language={uiLanguage} />
        </div>
      )}
      {m.jobs.some((j) => j.state === "in_flight") && !processing && (
        <div className="notice sand">
          <span>
            {t("An unfinished request is recorded. It may be active in another tab or already billable.", "存在未完成的请求。请求可能仍在其他标签页运行或已经产生费用。")}
          </span>
          <Button
            className="button secondary compact"
            disabled={locked}
            onClick={() => void markInterrupted()}
          >
            {t("Review interruption", "检查中断")}
          </Button>
          <Button
            className="text-button"
            onClick={async () => {
              const latest = await getMeeting(m.id);
              if (latest) onUpdate(latest);
            }}
          >
            {t("Reload state", "重新加载状态")}
          </Button>
        </div>
      )}
      {processing && (
        <section className="processing-card" aria-label={t("Processing request", "正在处理请求")}>
          <span className="processing-indicator" aria-hidden="true">
            <Icon glyph={LoaderCircle} size="heading" strokeWidth={2} />
          </span>
          <div className="processing-copy" role="status" aria-live="polite">
            <strong>{t("Processing your request", "正在处理请求")}</strong>
            {chunkProgressText && <span className="processing-current">{chunkProgressText}</span>}
            <span>
              {t("Keep this page open. Completed results are saved to this device.", "请保持此页面打开。完成的结果会保存在此设备。")}
            </span>
            <span className="processing-detail">
              {processingKind === "local" ? t("Running on this device; model download may need a connection.", "\u5728\u672c\u8bbe\u5907\u5904\u7406\uff1b\u4e0b\u8f7d\u6a21\u578b\u53ef\u80fd\u9700\u8981\u7f51\u7edc\u3002") : t("Sending or waiting for your provider · Time depends on the request", "正在发送或等待服务商 · 所需时间取决于请求")}
            </span>
          </div>
          <Button
            className="button secondary compact"
            onClick={cancelProcessing}
          >
            {t("Stop waiting", "停止等待")}
          </Button>
          <LiveAgentFeed meetingId={m.id} />
        </section>
      )}
      <Tabs className="workspace-tabs" label={t("Meeting views", "会议视图")} onValueChange={value => {
        if (dirtyMemoItems.size > 0) { onError(t("Wait for note changes to save before changing views.", "切换视图前请等待笔记更改保存。")); return false; }
        return navigateTab(value);
      }}>
        {[
          ["transcript", t("Transcript", "转录"), FileText, m.segments.length],
          ["speakers", t("Speakers", "说话人"), Users, m.speakers.length],
          ["memo", t("Meeting notes", "会议笔记"), Sparkles, memo?.items.length || 0],
        ].map(([value, label, SourceIcon, count]) => {
          const Glyph = SourceIcon as typeof FileText;
          const unit =
            value === "transcript"
              ? t("passages", "段落")
              : value === "speakers"
                ? t("speakers", "位说话人")
                : t("items", "项");
          const accessibleLabel = `${String(label)}, ${String(count)} ${unit}`;
          return (
            <Tab
              key={String(value)}
              value={String(value)}
              selected={tab === value}
              aria-label={accessibleLabel}
              data-tooltip={accessibleLabel}

            >
              <Icon glyph={Glyph} size="status" />
              {String(label)}
              <span aria-hidden="true">{String(count)}</span>
            </Tab>
          );
        })}
        <span className="save-state">
          <span className="status-dot" />
          {saving ? t("Saving…", "正在保存…") : dirtyMemoItems.size ? t("Unsaved changes", "更改尚未保存") : t("Saved locally", "已保存在本地")}
        </span>
      </Tabs>
      {tab === "transcript" && (
        <section className="workspace-panel transcript-panel">
          <header className="panel-toolbar">
            <div>
              <h2>{t("The conversation", "会议对话")}</h2>
              <p>
                {pending} {t(pending === 1 ? "source fragment to review" : "source fragments to review", "个来源片段待审阅")} ·{" "}
                {unknown} {t(unknown === 1 ? "unconfirmed speaker" : "unconfirmed speakers", "位说话人未确认")}
              </p>
            </div>
            <div className="toolbar-actions">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={pendingOnly}
                  onChange={(e) => { setPendingOnly(e.target.checked); setTranscriptPage(0); }}
                />
                {t("Needs review", "需要审阅")}
              </label>
              <select aria-label={t("Filter by speaker", "按说话人筛选")} value={speakerFilter}
                onChange={(e) => { setSpeakerFilter(e.target.value); setTranscriptPage(0); }}>
                <option value="">{t("All speakers", "所有说话人")}</option>
                <option value="unknown">{t("Unknown speaker", "未知说话人")}</option>
                {m.speakers.map((speaker) => <option key={speaker.id} value={speaker.id}>{speaker.name}</option>)}
              </select>
              <Button
                className="button secondary compact"
                disabled={locked || !m.undo.length}
                onClick={() => void change(undoEdit)}
              >
                <Icon glyph={Undo2} size="compact" />
                {t("Undo", "撤销")}
              </Button>
              <Button
                className="button secondary compact"
                onClick={() => setAddText(true)}
                disabled={locked}
              >
                <Icon glyph={Plus} size="compact" />
                {t("Add transcript", "添加转录")}
              </Button>
            </div>
          </header>
          {selected.length > 0 && (
            <div className="bulk-bar">
              <span>{selected.length} {t("passages selected", "段已选择")}</span>
              <select
                aria-label={t("Assign selected passages", "分配所选段落")}
                value={assignment}
                onChange={(e) => setAssignment(e.target.value)}
              >
                <option value="">{t("Choose speaker…", "选择说话人…")}</option>
                <option value="unknown">{t("Unknown speaker", "未知说话人")}</option>
                {m.speakers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <Button
                className="button primary compact"
                disabled={!assignment || locked}
                onClick={async () => {
                  if (
                    confirm(
                      t(`Reassign ${selected.length} selected passages to ${assignment === "unknown" ? "Unknown" : speakerName(m, [assignment])}? This invalidates associated notes and can be undone.`, `将选中的 ${selected.length} 个段落重新分配给${assignment === "unknown" ? "未知说话人" : speakerName(m, [assignment])}吗？相关笔记将需要重新审阅，此操作可以撤销。`),
                    )
                  ) {
                    await change((x) =>
                      assignSegments(
                        x,
                        selected,
                        assignment === "unknown" ? [] : [assignment],
                      ),
                    );
                    setSelected([]);
                  }
                }}
              >
                {t("Preview & assign", "预览并分配")}
              </Button>
              <Button className="text-button" onClick={() => setSelected([])}>
                {t("Clear", "清除")}
              </Button>
            </div>
          )}
          {groups.length ? (
            <div className="transcript-list">
              <p className="small muted">
                {groups.length} {t(groups.length === 1 ? "reading group" : "reading groups", "个阅读段落")} · {t("Original fragments remain available", "可查看原始片段")}
              </p>
              {highlights.length > 0 && (
                <div className="transcript-highlights" role="group" aria-label={t("Highlights from the recording", "录音时的重点标记")}>
                  <span className="transcript-highlights-label">
                    <Icon glyph={Flag} size="compact" />
                    {t("Highlights", "重点标记")}
                  </span>
                  {highlights.map((at) => (
                    <Button key={at} type="button" className="time-link" onClick={() => openHighlight(at)}>
                      {formatTime(at)}
                    </Button>
                  ))}
                </div>
              )}
              {visibleGroups.map((group, visibleIndex) => {
                const groupMarks = highlightGroups.get(page * pageSize + visibleIndex) ?? [];
                const first = group.segments[0];
                const last = group.segments[group.segments.length - 1];
                const reviewed = group.segments.filter((segment) => segment.reviewed).length;
                // Inspection is a view selection; it never rewrites or bulk-selects sources.
                const inspected = group.segments.find((segment) => segment.id === highlight)
                  ?? group.segments.find((segment) => segment.id === inspectedFragment) ?? first;
                const neighborName = overlap && matchingOverlapNeighbors(m, inspected, segmentIndexById.get(inspected.id) ?? -1);
                return <div key={first.id} id={`transcript-group-${first.id}`} className={`transcript-group${groupMarks.length ? " has-highlight" : ""}`}>
                  {groupMarks.length > 0 && <div className="transcript-mark">
                    <Icon glyph={Flag} size="compact" />
                    <span>{t("Highlighted while recording", "录音时标记的重点")} · {groupMarks.map(formatTime).join(", ")}</span>
                  </div>}
                  {group.segments.length > 1 && <div className="transcript-group-summary">
                    <div className="passage-meta">
                      <input type="checkbox" aria-label={t(`Select group of ${group.segments.length} source fragments`, `选择包含 ${group.segments.length} 个来源片段的段落`)}
                        checked={group.segments.every((segment) => selected.includes(segment.id))}
                        ref={(element) => { if (element) element.indeterminate = group.segments.some((segment) => selected.includes(segment.id)) && !group.segments.every((segment) => selected.includes(segment.id)); }}
                        disabled={locked}
                        onChange={(event) => {
                          const ids = new Set(group.segments.map((segment) => segment.id));
                          setSelected((current) => event.target.checked ? [...new Set([...current, ...ids])] : current.filter((id) => !ids.has(id)));
                        }} />
                      <strong>{first.speakerIds.length ? speakerName(m, first.speakerIds) : t("Unknown speaker", "未知说话人")}</strong>
                      {first.speakerIds.length > 1 && <Pill>{t("Overlap / multiple", "重叠／多人")}</Pill>}
                      {overlap && group.segments.some(s => detectedOverlap(overlap, s.start, s.end)) &&
                        <OverlapNotice evidence={overlap} unknown={!first.speakerIds.length} t={t} />}
                      {first.speakerIds.some((id) => !m.speakers.find((speaker) => speaker.id === id)?.confirmed) && <span className="small muted">{t("Unconfirmed", "未确认")}</span>}
                      <Button className="time-link" disabled={first.start === null || !canPlay}
                        onClick={() => first.start !== null && cueRange(first.start, last.end)}>
                        {first.start === null ? t("Time unknown", "时间未知") : `${formatTime(first.start)} – ${formatTime(last.end!)}`}
                      </Button>
                    </div>
                    <p>{group.text}</p>
                    <div className="passage-actions">
                      <span className="small muted">{group.segments.length} {t("source fragments", "个来源片段")} · {reviewed}/{group.segments.length} {t("reviewed", "已审阅")}</span>
                      <Button className="text-button" disabled={locked || reviewed === group.segments.length}
                        onClick={() => void change((meeting) => reviewSegments(meeting, group.segments.map((segment) => segment.id), true))}>
                        {t("Mark group reviewed", "标记整段已审阅")}
                      </Button>
                    </div>
                  </div>}
                  <details open={group.segments.length === 1 || expandedGroup === first.id || group.segments.some((segment) => segment.id === highlight)}
                    onToggle={(event) => { if (group.segments.length > 1) { setExpandedGroup(event.currentTarget.open ? first.id : ""); if (!event.currentTarget.open) setHighlight(""); } }}>
                    <summary className={group.segments.length === 1 ? "single-fragment-summary" : undefined}>{t("View source fragments", "查看来源片段")}</summary>
                    {group.segments.length > 1 && <div className="source-inspector" role="group" aria-label={t("Sentence source fragments", "句子来源片段")}>
                      <p className="small muted">{t("Select text to inspect or correct its original fragment.", "点击句中内容，查看或更正对应的原始片段。")}</p>
                      <p className="source-fragment-text">{group.segments.map((fragment, index) => <Fragment key={fragment.id}>
                        {index > 0 ? transcriptTextSeparator(group.segments[index - 1].text, fragment.text) : ""}
                        <Button type="button" className="source-fragment" aria-pressed={fragment.id === inspected.id}
                          aria-label={t(`Inspect source fragment ${index + 1}: ${fragment.text}`, `查看来源片段 ${index + 1}：${fragment.text}`)}
                          onClick={() => { setInspectedFragment(fragment.id); setHighlight(""); }}>
                          {fragment.text}
                        </Button>
                      </Fragment>)}</p>
                    </div>}
                    {[inspected].map((s) => (
                <article
                  id={`segment-${s.id}`}
                  key={`${s.id}:${s.revision}`}
                  className={`passage ${highlight === s.id ? "highlight" : ""}`}
                >
                  <div className="passage-select">
                    <input
                      type="checkbox"
                      aria-label={t(`Select passage ${(segmentIndexById.get(s.id) ?? 0) + 1}`, `选择第 ${(segmentIndexById.get(s.id) ?? 0) + 1} 段`)}
                      checked={selected.includes(s.id)}
                      disabled={locked}
                      onChange={(e) =>
                        setSelected(
                          e.target.checked
                            ? [...selected, s.id]
                            : selected.filter((x) => x !== s.id),
                        )
                      }
                    />
                  </div>
                  <div
                    className="speaker-avatar"
                    style={{
                      background: speakerBackground(Math.max(
                          0,
                          m.speakers.findIndex((p) =>
                            s.speakerIds.includes(p.id),
                          ),
                        )),
                    }}
                  >
                    {(s.speakerIds.length ? speakerName(m, s.speakerIds) : t("Unknown speaker", "未知说话人")).slice(0, 1)}
                  </div>
                  <div className="passage-content">
                    <div className="passage-meta">
                      <strong>{s.speakerIds.length ? speakerName(m, s.speakerIds) : t("Unknown speaker", "未知说话人")}</strong>
                      {overlap && detectedOverlap(overlap, s.start, s.end) &&
                        <OverlapNotice evidence={overlap} unknown={!s.speakerIds.length} t={t} />}
                      {s.speakerIds.length > 1 && (
                        <Pill>{t("Overlap / multiple", "重叠／多人")}</Pill>
                      )}
                      {s.speakerIds.some(
                        (id) =>
                          !m.speakers.find((sp) => sp.id === id)?.confirmed,
                      ) && <span className="small muted">{t("Unconfirmed", "未确认")}</span>}
                      <Button
                        className="time-link"
                        disabled={s.start === null || !canPlay}
                        onClick={() => cue(s)}
                      >
                        {s.start === null
                          ? t("Time unknown", "时间未知")
                          : `${formatTime(s.start)} – ${formatTime(s.end!)}`}
                      </Button>
                      {s.reviewed && <Icon glyph={Check} size="small" className="green-text" />}
                    </div>
                    <p>{s.text}</p>
                    {neighborName && <p className="small muted">{t("Both neighboring passages are {name}.", "前后两段均为 {name}。").replace("{name}", () => neighborName)}</p>}
                    {s.text !== s.originalText && (
                      <details className="original-text">
                        <summary>{t("Original text", "原始文字")}</summary>
                        <p>{s.originalText}</p>
                      </details>
                    )}
                    <div className="passage-actions">
                      <Button
                        className="text-button"
                        onClick={() => setEditing(s)}
                        disabled={locked}
                      >
                        {t("Edit passage", "编辑段落")}
                      </Button>
                      <Button
                        className="text-button"
                        onClick={() => {
                          setSplitAt(Math.max(1, Math.floor(s.text.length / 2)));
                          setSplitting(s);
                        }}
                        disabled={locked || s.text.length < 2}
                      >
                        {t("Split", "拆分")}
                      </Button>
                      <Button
                        className="text-button"
                        onClick={() =>
                          void change((x) =>
                            editSegment(x, s.id, { reviewed: !s.reviewed }),
                          )
                        }
                        disabled={locked}
                      >
                        {s.reviewed ? t("Mark unreviewed", "标记为未审阅") : t("Mark reviewed", "标记为已审阅")}
                      </Button>
                    </div>
                  </div>
                </article>
                    ))}
                  </details>
                </div>;
              })}
              {groups.length > pageSize && <nav className="transcript-paging" aria-label={t("Transcript pages", "转录分页")}>
                <Button className="button secondary compact" disabled={page === 0} onClick={() => { setTranscriptPage(page - 1); setExpandedGroup(""); }}>{t("Previous", "上一页")}</Button>
                <span>{page * pageSize + 1}–{Math.min((page + 1) * pageSize, groups.length)} / {groups.length}</span>
                <Button className="button secondary compact" disabled={(page + 1) * pageSize >= groups.length} onClick={() => { setTranscriptPage(page + 1); setExpandedGroup(""); }}>{t("Next", "下一页")}</Button>
              </nav>}
            </div>
          ) : (
            m.segments.length ? <Empty title={t("No matching fragments", "没有符合条件的片段")}>
              <p>{t("Change the filters to see other transcript fragments.", "更改筛选条件以查看其他转录片段。")}</p>
            </Empty> : <Empty title={t("The conversation belongs here", "会议对话将显示在这里")}>
              <p>
                {t("Transcribe a recording with your Pomelo AI credit, or add an existing transcript. Original results and your edits are kept separately.", "使用 Pomelo AI 积分转录录音，或添加已有转录。原始结果和您的修改会分别保存。")}
              </p>
              <Button
                className="button secondary"
                onClick={() => setAddText(true)}
              >
                <Icon glyph={Plus} size="inline" />
                {t("Add transcript", "添加转录")}
              </Button>
            </Empty>
          )}
        </section>
      )}
      {tab === "speakers" && (
        <section className="workspace-panel speaker-review-panel">
          <header className="panel-toolbar">
            <div>
              <h2>{t("Put a name to the voice", "为声音确认姓名")}</h2>
              <p>
                {t("Follow synchronized playback to spot voices, or switch to Edit speakers for samples, video comparison, and name confirmation.", "跟随同步播放定位声音，或切换到“编辑说话人”试听样本、对照参考视频并确认姓名。")}
              </p>
            </div>
            {m.speakers.length > 0 && (
              <Pill tone={m.speakers.every((s) => s.confirmed) ? "green" : "sand"}>
                {t(
                  `${m.speakers.filter((s) => s.confirmed).length} / ${m.speakers.length} confirmed`,
                  `已确认 ${m.speakers.filter((s) => s.confirmed).length} / ${m.speakers.length} 位`,
                )}
              </Pill>
            )}
          </header>
          <SpeakerReview
            meeting={m}
            audioAvailable={canPlay}
            duration={duration}
            position={position}
            clock={playback.store}
            energy={playback.energy}
            playing={playing}
            playbackStatus={playback.status}
            locked={locked}
            onSeek={(position) => {
              if (!player.current || !Number.isFinite(position)) return;
              playUntil.current = null;
              setSampleRange(null);
              setAudioStopToken((value) => value + 1);
              player.current.currentTime = Math.max(0, Math.min(position, duration || position));
              playback.refresh();
            }}
            onCue={cueRange}
            onCueSequence={cueSequence}
            voiceEvidence={voiceEvidence}
            onRegroupVoices={m.audio?.chunked && !audioMissing && chunkManifest ? () => setAcousticConfirm(true) : undefined}
            onExportVoiceEvaluation={() => void exportVoiceEvaluationFile()}
            onMarkDifferent={(first, second) => void persistQuietly(markSpeakersDifferent(m, first, second))}
            onClearDifferent={(speakerId) => void persistQuietly(clearSpeakerVoiceDecisions(m, speakerId))}
            onPause={pausePlayback}
            playbackRate={playback.rate}
            onChangeRate={(rate) => { if (player.current) player.current.playbackRate = rate; }}
            onTogglePlayback={togglePlayback}
            onChange={async (fn) => {
              // Speaker edits must propagate CAS/storage failures so the
              // editor can keep its draft and expose a retryable error.
              await persist(fn(m));
            }}
            onMerge={setMerge}
            onMergeGroups={async (groups) => {
              await persist(mergeSpeakerGroups(m, groups));
            }}
            onSelectMerge={setMergeSelection}
            onAdd={() => {
              const name = prompt(
                t(
                  "Name for the new speaker (unconfirmed):",
                  "新说话人的姓名（未确认）：",
                ),
              );
              if (name?.trim())
                void change((x) =>
                  editMeeting(x, (d) => {
                    d.speakers.push({
                      id: id(),
                      name: name.trim().slice(0, 80),
                      confirmed: false,
                      sourceLabels: ["manual"],
                    });
                  }),
                );
            }}
            t={t}
            onPlaybackRangeChange={updatePlaybackRange}
            referenceVideo={
              <ReferenceVideo
                value={m.referenceVideo}
                audioName={m.audio?.name}
                range={sampleRange}
                disabled={locked}
                stopToken={audioStopToken}
                onSave={async (value: ReferenceVideoValue | null) => {
                  await persist({ ...m, referenceVideo: value });
                }}
                onBeforeWatch={pausePlayback}
              />
            }
          />
        </section>
      )}
      {tab === "memo" && (
        <section className="workspace-panel memo-review-panel">
          <header className="panel-toolbar">
            <div>
              <h2>{t("Meeting notes", "会议笔记")}</h2>
              <p>
                {memo
                  ? t(`${reviewSummary?.pending ?? 0} items need confirmation`, `${reviewSummary?.pending ?? 0} 项待确认`)
                  : t("A first draft, grounded in your transcript.", "根据转录生成的初稿。")}
              </p>
            </div>
            <label>{t("Memo type", "纪要类型")}
              <select value={template} disabled={locked} onChange={event => setTemplate(event.target.value as MemoTemplate)}>
                {MEMO_TEMPLATES.map(key => <option key={key} value={key}>{t(...blueprints[key].name)}</option>)}
              </select>
            </label>
            <Button
              className={`button ${memo ? "secondary" : "primary"} compact`}
              title={t(
                "Creates a separate version; provider charges may apply.",
                "创建独立版本；服务商可能收取费用。",
              )}
              disabled={locked || !m.segments.length}
              onClick={() => prepareConfirmation("memo")}
            >
              <Icon glyph={Sparkles} size="compact" />
              {memo ? t("Generate new version", "生成新版本") : t("Generate meeting notes", "生成会议笔记")}
            </Button>
          </header>
          <MeetingChat meeting={m} onMeetingUpdate={saved => { latestLocallySaved.current = saved; onUpdate(saved); }} onOpenPassage={segment => { setEvidenceRefs([]); evidenceTrigger.current = document.activeElement as HTMLElement | null; setEvidence(segment); }} />
          {memo ? (
            <>
              <div className="memo-view-switch" role="group" aria-label={t("Notes view", "笔记视图")}>
                <Button type="button" aria-pressed={memoMode === "simple"} disabled={dirtyMemoItems.size > 0} onClick={() => setMemoMode("simple")}>{t("Simple Mode", "简洁模式")}</Button>
                <Button type="button" aria-pressed={memoMode === "review"} disabled={dirtyMemoItems.size > 0} onClick={() => setMemoMode("review")}>{t("Evidence Review", "证据审阅")}</Button>
              </div>
              <div className="memo-version">
                <Icon glyph={History} size="compact" />
                <label>
                  {t("Version", "版本")}
                  <select
                    aria-label={t("Memo version", "笔记版本")}
                    value={memo.id}
                    disabled={locked}
                    onChange={(e) => {
                      setViewVersion(e.target.value);
                    }}
                  >
                    {m.memos.map((v, i) => (
                      <option key={v.id} value={v.id}>
                        {i === m.memos.length - 1 ? t("Current version", "当前版本") : `${t("Historical version", "历史版本")} ${i + 1}`}{v.template && " · " + t(...blueprints[v.template].name)}
                      </option>
                    ))}
                  </select>
                </label>
                <span>{memo.model}</span>
                {memo.template && <strong>{t(...blueprints[memo.template].name)}</strong>}
              </div>
              {memo.template && <div className="memo-document-section memo-header">
                <h3>{m.title}</h3>
                <p>{m.date} · {[...new Set([...m.attendees, ...m.speakers.map(memoSpeakerLabel)])].join(", ")}</p>
                <strong className="memo-status-badge">{completionStatus === "current" && memo.reviewCompletion?.kind === "all" && reviewSummary?.pending === 0 ? t("Final reviewed version","最终确认版") : t("Draft for review","待审核草稿")}</strong>
              </div>}
              {memo.template === "client" && <ClientCopy key={memo.id} text={memo.externalCopy ?? ""} version={m.revision + ":" + memo.id}
                disabled={processing || memo.id !== m.memos.at(-1)?.id} locked={locked} t={t}
                dirty={dirty => setMemoItemDirty("external-copy", dirty)}
                save={text => queueMemoEdit(base => ensureRestorableBackup(base, {...base, memos: base.memos.map(version => version.id === memo.id ? {...version, externalCopy:text} : version)}))}
                download={() => download(new Blob([memo.externalCopy ?? ""], {type:"text/plain;charset=utf-8"}), safeFilename(m.title) + "-client.txt")} />}

              <div className="memo-progress" role="status">
                {t(`${reviewSummary?.reviewed ?? 0} of ${reviewSummary?.total ?? 0} individually reviewed · ${reviewSummary?.pending ?? 0} still need confirmation`, `逐条已确认 ${reviewSummary?.reviewed ?? 0} / ${reviewSummary?.total ?? 0} · ${reviewSummary?.pending ?? 0} 项仍待确认`)}
                {` · ${t(`${priorityPending} priority items need attention`, `${priorityPending} 项重点待核对`)}`}
                {dirtyMemoItems.size > 0 && ` · ${t("Unsaved note changes", "笔记更改尚未保存")}`}
                {completionStatus === "current" && ` · ${t("Review session completed", "已完成本次复核")}`}
                {completionStatus === "stale" && ` · ${t("Review session needs updating", "复核状态需要更新")}`}
              </div>
              {memo.id !== m.memos.at(-1)?.id && <p className="small muted">{t("Historical versions are read-only. Restore this version as a new version to edit it.", "历史版本为只读。请先恢复为新版本再编辑。")}</p>}
              <div className="memo-document-tools">
                {memoMode === "review" && <label className="checkbox-label"><input type="checkbox" checked={priorityOnly} disabled={dirtyMemoItems.size > 0} onChange={event => setPriorityOnly(event.target.checked)} /> {t("Priority items only", "只看重点项目")}</label>}
                <Button className="button secondary compact" disabled={locked || memo.id !== m.memos.at(-1)?.id || !(memo.editUndo?.length)} onClick={() => void (async () => {
                  try { await persist(undoMemoEdit(m, memo.id)); }
                  catch (error) { onError(error instanceof Error ? error.message : t("Could not undo the note edit.", "无法撤销笔记修改。")); }
                })()}>{t("Undo note edit", "撤销笔记修改")}</Button>
                <Button className="button secondary compact" disabled={locked || memo.id !== m.memos.at(-1)?.id || !reviewSummary?.total} onClick={() => void (async () => {
                  const scope = reviewSummary?.priorityItemIds.length && (!memo.template || priorityOnly) ? { kind: "priority" as const, itemIds: reviewSummary.priorityItemIds } : { kind: "all" as const, itemIds: memo.items.map(item => item.id) };
                  const text = t(`Finish this review session for ${scope.itemIds.length} ${scope.kind === "priority" ? "priority" : "total"} items? ${reviewSummary?.pending ?? 0} items still need individual confirmation. Their states will not change.`, `完成本次复核（${scope.itemIds.length} 项${scope.kind === "priority" ? "重点项目" : "全部项目"}）？仍有 ${reviewSummary?.pending ?? 0} 项待逐条确认，其状态不会改变。`);
                  if (!confirm(text)) return;
                  try { await persist(() => completeMemoReview(m, memo.id, scope)); }
                  catch (error) { onError(error instanceof Error ? error.message : t("Could not finish the review.", "无法完成复核。")); }
                })()}>{t("Finish review", "完成复核")}</Button>
                {memo.id !== m.memos.at(-1)?.id && <Button className="button secondary compact" disabled={locked || dirtyMemoItems.size > 0} onClick={() => void (async () => {
                  if (!confirm(t("Restore this version as a new version? Existing versions remain unchanged; the copy needs review.", "将此版本恢复为新版本？现有版本保持不变，新副本需要审阅。"))) return;
                  try { const saved = await persist(restoreMemoVersion(m, memo.id)); setViewVersion(saved.memos.at(-1)?.id); }
                  catch (error) { onError(error instanceof Error ? error.message : t("Could not restore this version.", "无法恢复此版本。")); }
                })()}>{t("Restore as new version", "恢复为新版本")}</Button>}
                {m.memos.length > 1 && <label>{t("Compare with", "比较版本")} <select value={compareVersion} onChange={event => setCompareVersion(event.target.value)} aria-label={t("Compare with version", "选择比较版本")}>
                  <option value="">{t("Choose a version", "选择版本")}</option>
                  {m.memos.filter(v => v.id !== memo.id).map((v) => <option key={v.id} value={v.id}>{t("Version", "版本")} {m.memos.findIndex(candidate => candidate.id === v.id) + 1}</option>)}
                </select></label>}
              </div>
              {compareVersion && compareVersion !== memo.id && m.memos.some(v => v.id === compareVersion) && <div className="memo-compare" role="region" aria-label={t("Version comparison", "版本比较")}>
                <p className="small muted">{t("Comparison matches only identical item IDs. Newly generated items are not assumed to be equivalent.", "比较仅匹配相同项目 ID，不会假定新生成项目等价。")}</p>
                {compareMemoVersions(m, compareVersion, memo.id).changes.map(row => <div className="memo-compare-row" key={row.id}>
                  <div><strong>{t("Earlier", "旧版本")}</strong><p>{row.left?.text ?? "—"}</p></div>
                  <div><strong>{t("Selected", "所选版本")}</strong><p>{row.right?.text ?? "—"}</p></div>
                </div>)}
              </div>}
              {memo.sourceRevision !== m.revision &&
                memo.items.some((i) => i.reviewedRevision !== m.revision) && (
                  <div className="notice sand stale-notes-warning" role="alert">
                    <span>
                      {t("Source details changed after these notes were generated. Review every item against the current transcript; accepted items from the old source remain stale.", "生成笔记后来源资料已改变。请对照当前转录重新审阅每一项；旧来源中已接受的项目仍标记为过期。")}
                    </span>
                    <div className="notice-actions">
                      <Button
                        className="text-button"
                        onClick={() => navigateTab("transcript")}
                      >
                        {t("View current transcript", "查看当前转录")}
                      </Button>
                      <Button
                        className="button secondary compact"
                        disabled={locked || !m.segments.length}
                        onClick={() => prepareConfirmation("memo")}
                      >
                        {t("Generate another version", "生成另一个版本")}
                      </Button>
                    </div>
                  </div>
                )}
              {memoLedger && <p className="small muted memo-coverage" role="status">
                {t(`Coverage: ${memoLedger.covered} of ${memoLedger.total} passages (${coveragePercent(memoLedger)}%) were read or extracted for this version; ${memoLedger.counts.cited} are cited. `, `覆盖率：此版本已读取或提取 ${memoLedger.covered} / ${memoLedger.total} 段（${coveragePercent(memoLedger)}%），其中 ${memoLedger.counts.cited} 段被引用。`)}
                {memoLedger.counts.unread > 0 && t(`${memoLedger.counts.unread} passages were not read, so an empty section only means nothing was found in the covered part.`, `另有 ${memoLedger.counts.unread} 段未读，因此空白段落只代表已覆盖部分没有内容。`)}
                {memoLedger.counts.unread > 0 && memo && memo.sourceRevision === m.revision && supportsAgentMemo(getSelection("memo")) &&
                  <> <Button className="text-button" disabled={locked || processing} onClick={() => prepareGapFill(unreadRanges(memoLedger, m.segments))}>{t("Review unread passages with Pi", "用 Pi 补读未读段落")}</Button></>}
              </p>}
              <div className={`memo-list ${memoMode === "simple" ? "memo-document" : ""}`}>
                {sectionTypes.map((sectionType) => {
                  const sectionItems = memo.items.filter(item => item.type === sectionType && (memoMode === "review" || item.review !== "rejected") && !(memoMode === "review" && priorityOnly && !reviewSummary?.priorityItemIds.includes(item.id)));
                  const section = sections.find(value => value.type === sectionType);
                  if (!sectionItems.length && (!section || priorityOnly && memoMode === "review")) return null;
                  return <section className="memo-document-section" key={sectionType}>
                    <h3>{section ? t(...section.name) : sectionNames[sectionType]}</h3>
                    {!sectionItems.length && section && <p className="memo-empty-state">{section.type === "decision" ? t("No decisions were recorded in this meeting.", "本次会议没有记录任何决定。") : section.type === "question" ? t("No open questions were recorded in this meeting.", "本次会议没有记录未决问题。") : t("Nothing recorded for this section.", "此部分没有记录内容。")}</p>}
                    {sectionItems.map((item) => (
                  <article
                    className={`memo-item ${memoMode === "review" ? "memo-review-item" : ""} ${item.review === "rejected" ? "rejected" : ""}`}
                    key={item.id}
                    data-note-type={item.type}
                  >
                    {memo.template && (memoMode === "review" ? <label>{t("Fact status","事实状态")}<select value={item.factStatus ?? "pending"} disabled={locked || memo.id !== m.memos.at(-1)?.id} onChange={e => void saveMemoEdit(memo.id,item.id,{factStatus:e.target.value as FactStatus}).catch(() => undefined)}>
                      {(Object.keys(factLabels) as FactStatus[]).map(status => <option key={status} value={status}>{t(...factLabels[status])}</option>)}</select></label> : <span className="small">{t(...factLabels[item.factStatus ?? "pending"])}</span>)}
                    <div className="memo-item-heading" hidden={memoMode === "simple"}>
                      <Pill
                        tone={
                          item.type === "action"
                            ? "green"
                            : item.type === "risk"
                              ? "sand"
                              : "neutral"
                        }
                      >
                        {uiLanguage === "zh-CN" ? ({ summary: "摘要", discussion: "讨论", decision: "决定", action: "行动", question: "问题", risk: "风险" } as const)[item.type] : item.type}
                      </Pill>
                      <span className="small muted">{uiLanguage === "zh-CN" ? ({ pending: "待审阅", accepted: "已接受", rejected: "已拒绝", edited: "已编辑" } as const)[item.review] : item.review}</span>
                    {memoMode === "review" && (reviewSummary?.priorityReasons[item.id]?.length ?? 0) > 0 && <span className="memo-priority small">{t("Suggested review", "建议核实")} · {reviewSummary!.priorityReasons[item.id].map(reason => priorityNames[reason]).join(" · ")} · {t("rule-based", "基于规则")}</span>}
                    </div>
                    {memoMode === "simple" && !editingNotes.has(`${memo.id}:${item.id}`) ? <MemoReadingText text={item.text} structured={item.type === "action"} /> : <MemoEditorField
                      key={`${memo.id}:${item.id}`}
                      label={uiLanguage === "zh-CN" ? `${({ summary: "摘要", discussion: "讨论", decision: "决定", action: "行动", question: "问题", risk: "风险" } as const)[item.type]}笔记` : `${item.type} note`}
                      value={item.text}
                      disabled={processing || reviewBusy || memo.id !== m.memos.at(-1)?.id}
                      showTools={memoMode === "simple"}
                      autoFocus={memoMode === "simple"}
                      headingText={t("Insert heading", "插入标题")}
                      bulletText={t("Insert bullet", "插入项目符号")}
                      failureText={t("Save failed. Your draft is still in this field.", "保存失败，草稿仍保留在此输入框。")}
                      onSave={(text) => saveMemoEdit(memo.id, item.id, { text })}
                      onDirtyChange={(dirty) => setMemoItemDirty(item.id, dirty)}
                      onSelectionChange={(start, end, originalText) => setMemoSelection({ memoId: memo.id, itemId: item.id, start, end, originalText })}
                    />}
                    {memoMode === "simple" && <div className="memo-inline-actions">
                      {memo.id === m.memos.at(-1)?.id && <Button type="button" className="text-button" disabled={processing || reviewBusy || (editingNotes.has(`${memo.id}:${item.id}`) && (dirtyMemoItems.has(item.id) || dirtyMemoItems.has(`${item.id}:due`)))} aria-label={`${editingNotes.has(`${memo.id}:${item.id}`) ? t("Finish editing", "完成编辑") : t("Edit note", "编辑笔记")} · ${item.text.slice(0, 35)}`} onClick={event => { event.currentTarget.focus(); const key = `${memo.id}:${item.id}`; setEditingNotes(previous => { const next = new Set(previous); if (next.has(key)) next.delete(key); else next.add(key); return next; }); setMemoSelection(undefined); }}>{editingNotes.has(`${memo.id}:${item.id}`) ? t("Done", "完成") : t("Edit", "编辑")}</Button>}
                      <SimpleMemoEvidence meeting={m} item={item} indexes={segmentIndexById} sourceIndex={evidenceIndex} disabled={dirtyMemoItems.size > 0} onSelect={(segment, refs) => { setEvidenceRefs(refs); evidenceTrigger.current = document.activeElement as HTMLElement | null; setEvidence(segment); }} onReview={() => setMemoMode("review")} />
                      {(reviewSummary?.priorityReasons[item.id]?.length ?? 0) > 0 && <details className="memo-review-reason"><summary>{t("Suggested review", "建议核实")}</summary><p>{reviewSummary!.priorityReasons[item.id].map(reason => priorityNames[reason]).join(" · ")}<br />{t("Review priorities are guidance, not verification.", "审核提示仅用于安排核对，不代表内容已验证。")}</p></details>}
                    </div>}
                    {memoSelection?.memoId === memo.id && memoSelection.itemId === item.id && memoSelection.end > memoSelection.start && <Button type="button" className="text-button small" disabled={locked || memo.id !== m.memos.at(-1)?.id || memoSelection.originalText !== item.text || memoSelection.end - memoSelection.start > 4000} onMouseDown={event => event.preventDefault()} onClick={() => setAssistantSelection(memoSelection)}>{t("Improve selected text with AI", "用 AI 优化所选文字")}</Button>}
                    {item.review === "edited" && <p className="memo-unverified small">{t("Edited text needs evidence review; previous citations have not verified it.", "内容已修改，原引用尚未验证此内容，请重新核对。")}</p>}
                    {item.type === "action" && memoMode === "simple" && !editingNotes.has(`${memo.id}:${item.id}`) && !/^\s*(Assignee|Owner|Deadline|Due|负责人|截止)/mi.test(item.text) && <p className="memo-action-summary">{t("Owner", "负责人")}: {m.speakers.find(speaker => speaker.id === item.ownerId)?.name || (memo?.template ? t("Pending confirmation", "待确认") : t("Unspecified", "未指定"))} · {t("Due date", "截止日期")}: {item.dueDate || (memo?.template ? t("Pending confirmation", "待确认") : t("Unspecified", "未指定"))}</p>}
                    {item.type === "action" && (memoMode === "review" || editingNotes.has(`${memo.id}:${item.id}`)) && (
                      <div className="action-fields">
                        <label>
                          {t("Owner", "负责人")}
                          <select
                            aria-label={t("Action owner", "行动负责人")}
                            data-action-owner="true"
                            value={item.ownerId || ""}
                            disabled={locked || memo.id !== m.memos.at(-1)?.id}
                            onChange={(e) => { void saveMemoEdit(memo.id, item.id, { ownerId: e.target.value || null }).catch(() => undefined); }}
                          >
                            <option value="">{t("Unspecified", "未指定")}</option>
                            {m.speakers.map((s) => (
                              <option value={s.id} key={s.id}>
                                {s.name}
                                {!s.confirmed ? t(" (unconfirmed)", "（未确认）") : ""}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          {t("Due date", "截止日期")}
                          <MemoDateField
                            label={t("Action due date", "行动截止日期")}
                            value={item.dueDate || ""}
                            disabled={processing || reviewBusy || memo.id !== m.memos.at(-1)?.id}
                            failureText={t("Save failed. Your date is still in this field.", "保存失败，日期仍保留在此输入框。")}
                            onDirtyChange={dirty => setMemoItemDirty(`${item.id}:due`, dirty)}
                            onSave={date => saveMemoEdit(memo.id, item.id, { dueDate: date || null })}
                          />
                        </label>
                        {!item.dueDate && <span className="small muted">{t("Unspecified", "未指定")}</span>}
                        {item.dueOriginal && (
                          <span className="small muted">
                            {t("Said", "原文")}: {item.dueOriginal}
                          </span>
                        )}
                      </div>
                    )}
                    <div className="memo-actions" hidden={memoMode !== "review"}>
                      {(["accepted", "pending", "rejected"] as const).map(
                        (state) => (
                          <Button
                            key={state}
                            className={`text-button ${item.review === state ? "selected" : ""}`}
                            disabled={processing || memo.id !== m.memos.at(-1)?.id}
                            data-review-button="true"
                            onPointerDown={(event) => {
                              const interactionKey = `${memo.id}:${item.id}`;
                              if (reviewWriteInFlight.current) return;
                              // Mouse needs focus preserved; WebKit touch needs its default click.
                              if (event.pointerType === "mouse")
                                event.preventDefault();
                              else
                                reviewInteraction.current = {
                                  key: interactionKey,
                                  phase: "pending",
                                };
                            }}
                            onPointerLeave={(event) => {
                              const interactionKey = `${memo.id}:${item.id}`;
                              // WebKit emits a null-target leave at touch release before compatibility click.
                              if (!event.relatedTarget || event.relatedTarget === window)
                                return;
                              if (
                                reviewInteraction.current?.key ===
                                  interactionKey &&
                                reviewInteraction.current.phase === "pending"
                              )
                                reviewInteraction.current = undefined;
                            }}
                            onPointerCancel={() => {
                              const interactionKey = `${memo.id}:${item.id}`;
                              if (
                                reviewInteraction.current?.key ===
                                  interactionKey &&
                                reviewInteraction.current.phase === "pending"
                              )
                                reviewInteraction.current = undefined;
                            }}
                            onClick={(event) =>
                              reviewMemoItem(
                                memo.id,
                                item.id,
                                state,
                                event.currentTarget.closest("article"),
                              )
                            }
                          >
                            {state === "accepted"
                              ? t("✓ Accept", "✓ 接受")
                              : state === "rejected"
                                ? t("Reject", "拒绝")
                                : t("Needs review", "需要审阅")}
                          </Button>
                        ),
                      )}
                    </div>
                    <div className="memo-support" hidden={memoMode !== "review"}>
                      <OriginalNote item={memo.originalItems?.find((x) => x.id === item.id)} meeting={m} />
                      <EvidenceSources meeting={m} item={item} indexes={segmentIndexById} sourceIndex={evidenceIndex} onSelect={(segment, refs) => { setEvidenceRefs(refs ?? []); evidenceTrigger.current = document.activeElement as HTMLElement | null; setEvidence(segment); }} />
                      <CitedEvidence meeting={m} item={item} sourceIndex={evidenceIndex} onSelect={(segment) => { setEvidenceRefs([]); evidenceTrigger.current = document.activeElement as HTMLElement | null; setEvidence(segment); }} />
                    </div>
                  </article>
                    ))}
                  </section>;
                })}
              </div>
            </>
          ) : (
            <Empty title={t("Your next steps, with context", "有据可查的下一步")}>
              <p>
                {t("Review the transcript, then generate a draft with your Pomelo AI credit. Decisions and actions link back to what was actually said.", "审阅转录后，使用 Pomelo AI 积分生成草稿。决定和行动会链接到实际发言。")}
              </p>
              {visitorExhausted && <p><VisitorCreditMessage message={visitorMessage("exhausted", uiLanguage)} language={uiLanguage} /></p>}
              {(visitorExhausted || (!visitor && !getKey(getSelection("memo").provider))) && (
                <a href="#/settings" className="text-button">
                  {t("Sign in with Pomelo", "使用 Pomelo 登录")}
                  <Icon glyph={ArrowLeft} size="compact" />
                </a>
              )}
            </Empty>
          )}
        </section>
      )}
      {(m.memoAgents ?? []).map(plan=>{
        // An unfinished review for an older revision is superseded once a current review has completed.
        const superseded = plan.state !== "completed" && plan.sourceRevision !== m.revision;
        const card = <section className={`notice memo-plan-progress${plan.state === "blocked" ? " sand" : ""}`} key={superseded ? undefined : plan.id} aria-label={t("Selective review progress","选择性复核进度")}>
        <strong role="status">{t("Selective review","选择性复核")} · {plan.jobIds.length} {t("requests recorded","次请求已记录")}</strong>
        <span>{(() => { const ledger = agentCoverage(m, plan); return t(`Coverage ${coveragePercent(ledger)}%: ${ledger.covered}/${ledger.total} passages read in local lookups, ${ledger.counts.unread} unread. This is not a quality score.`, `覆盖率 ${coveragePercent(ledger)}%：本地读取 ${ledger.covered}/${ledger.total} 段，${ledger.counts.unread} 段未读。这不是质量评分。`); })()}</span>
        <span>{t("State","状态")}: {uiLanguage === "zh-CN" ? ({ready:"待执行",running:"执行中",paused:"已暂停",blocked:"已停止，需核对",completed:"已完成"})[plan.state] : plan.state}</span>
        {plan.failure && <p><VisitorCreditMessage message={translateMessage(plan.failure.message,uiLanguage)} language={uiLanguage} /></p>}
        {!processing && plan.state!=="completed" && plan.sourceRevision===m.revision && <Button className="button secondary" disabled={locked} onClick={()=>prepareSavedAgentConfirmation(plan.id)}>{t("Review generation plan","查看生成计划")}</Button>}
        {!!plan.jobIds.length && <Button className="button secondary" onClick={()=>download(new Blob([JSON.stringify({format:"meeting-memo-agent-records",version:1,plan,jobs:m.jobs.filter(job=>job.agentId===plan.id)})],{type:"application/json"}),`${safeFilename(m.title)}-review-records.json`)}>{t("Export recorded responses","导出已记录回应")}</Button>}
      </section>;
        return superseded
          ? <details className="history-panel" key={plan.id}><summary>{t("Earlier unfinished review (superseded)","较早的未完成复核（已被取代）")} <span>{plan.jobIds.length} {t("requests","次请求")}</span></summary>{card}</details>
          : card;
      })}
      {(m.memoPipelines ?? []).map(p => {
        // An unfinished long memo for an older revision can no longer be continued; keep it, folded.
        const superseded = p.state !== "completed" && p.sourceRevision !== m.revision;
        const card = <section className={`notice memo-plan-progress${p.state === "blocked" ? " sand" : ""}`} key={superseded ? undefined : p.id} aria-label={t("Long memo progress", "长纪要进度")}>
          <strong role="status">{t("Long memo", "长纪要")} · {p.results.filter(Boolean).length}/{p.chunks.length} {t("extractions saved", "步提取已保存")}</strong>
          <span>{t("State", "状态")}: {uiLanguage === "zh-CN" ? ({ready:"待执行",running:"执行中",paused:"已暂停",blocked:"已停止，需核对",completed:"已完成"})[p.state] : p.state}</span>
          {(() => { try { const ledger = pipelineCoverage(m, p); return <span>{t(`Coverage ${coveragePercent(ledger)}%: ${ledger.covered}/${ledger.total} passages in saved extractions.`, `覆盖率 ${coveragePercent(ledger)}%：已保存提取涉及 ${ledger.covered}/${ledger.total} 段。`)}</span>; } catch { return null; } })()}
          {!processing && p.state !== "completed" && p.sourceRevision === m.revision && <Button className="button secondary" disabled={locked} onClick={() => prepareConfirmation("memo", p)}>{t("Review generation plan", "查看生成计划")}</Button>}
        </section>;
        return superseded
          ? <details className="history-panel" key={p.id}><summary>{t("Earlier unfinished long memo (superseded)", "较早的未完成长纪要（已被取代）")} <span>{p.results.filter(Boolean).length}/{p.chunks.length}</span></summary>{card}</details>
          : card;
      })}
      {(m.jobs.length > 0 || m.runs.length > 0) && (
        <details className="history-panel">
          <summary>
            <Icon glyph={History} size="inline" />
            {t("Processing history", "处理记录")} <span>{m.jobs.length} {t("requests", "次请求")}</span>
          </summary>
          <p className="small muted">
            {t("Provider-reported total", "服务商报告费用合计")} ({accounting.reportedAttempts} {t("reported attempts", "次已报告请求")}): {accounting.reportedUsd == null ? t("unknown", "未知") : `US$${accounting.reportedUsd.toFixed(6)}`}.
            {accounting.incomplete ? t(" Incomplete: some request costs are unknown, conflicting, or may still be charged.", " 合计不完整：部分请求费用未知、记录冲突或仍可能收费。") : ""} {t("This is not an invoice; restored copies are separate meetings.", "这不是账单；恢复的副本视为独立会议。")}
          </p>
          <p className="small muted">{t("Pre-request estimates, separately (not added to reported charges)", "发送前估算合计（与报告费用分开，不相加）")} ({accounting.estimatedAttempts} {t("estimated attempts", "次已估算请求")}): {accounting.estimateUsd == null ? t("unknown", "未知") : `US$${accounting.estimateUsd.toFixed(6)}`}. {t("Incomplete when estimates are missing; each submitted attempt is counted separately.", "缺少估算时合计不完整；每次提交分别计算。")}</p>
          {m.jobs
            .slice()
            .reverse()
            .map((j) => (
              <div className="job-entry" key={j.id}>
                <strong>
                  {j.stage === "speech" ? t("Transcription", "转录") : t("Memo", "笔记")} ·{" "}
                  {uiLanguage === "zh-CN" ? ({ in_flight: "进行中", completed: "已完成", outcome_unknown: "结果未知", failed_before_send: "发送前失败", failed: "失败" } as const)[j.state] : j.state.replaceAll("_", " ")}
                  {j.chunk && <> · {t(`Part ${j.chunk.index + 1}/${j.chunk.total}`, `第 ${j.chunk.index + 1}/${j.chunk.total} 部分`)}</>}
                </strong>
                <span>
                  {new Date(j.createdAt).toLocaleString()} · {t("billing", "计费状态")}: {" "}
                  {uiLanguage === "zh-CN" ? ({ not_submitted: "未提交", possibly_charged: "可能已收费", provider_reported: "服务商已报告", unknown: "未知" } as const)[j.billing] : j.billing.replaceAll("_", " ")}
                </span>
                <p><VisitorCreditMessage message={translateMessage(j.message, uiLanguage)} language={uiLanguage} /></p>
                <p className="small muted">{j.provider && j.model ? `${j.provider} · ${j.model}` : t("Provider and model not recorded", "未记录服务商和模型")} · {t("Provider-reported charge", "服务商报告费用")}: {j.reportedCostUsd == null ? t("unknown", "未知") : `US$${j.reportedCostUsd.toFixed(6)}`}</p>
                {j.usage && (
                  <p className="small muted">
                    {j.usage.inputTokens !== null
                      ? `${j.usage.inputTokens} ${t("input tokens", "输入词元")} · ${j.usage.outputTokens ?? t("unknown", "未知")} ${t("output tokens", "输出词元")}`
                      : j.usage.seconds !== null
                        ? `${j.usage.seconds.toFixed(1)} ${t("seconds reported", "秒（服务商报告）")}`
                        : t("Provider usage not reported", "服务商未报告用量")}
                    . {t("Usage is not an invoice.", "用量记录不是账单。")}
                    {j.usage.cachedInputTokens != null ? ` ${t("Cached input tokens (included in input)", "缓存输入词元（已计入输入）")}: ${j.usage.cachedInputTokens}.` : ""}
                    {j.usage.cacheWriteTokens != null ? ` ${t("Cache-write tokens", "缓存写入词元")}: ${j.usage.cacheWriteTokens}.` : ""}
                    {j.usage.totalTokens != null ? ` ${t("Total tokens reported", "报告的总词元")}: ${j.usage.totalTokens}.` : ""}
                  </p>
                )}
                <p className="small muted">
                  {t("Estimate", "估算")}: {" "}
                  {j.estimateUsd != null
                    ? `US$${j.estimateUsd.toFixed(3)}`
                    : t("unknown", "未知")}{" "}
                  · {j.createdAt.slice(0, 10)}
                  {j.estimateDetails ? ` · US$${j.estimateDetails.rate}/${t("minute", "分钟")} · ${j.estimateDetails.seconds.toFixed(1)} ${t("seconds", "秒")} · ${t("checked", "核对日期")} ${j.estimateDetails.date} · ${j.estimateDetails.source}` : ` · ${t("rate provenance unavailable", "无费率来源")}`}
                </p>
                {j.memoResponse !== undefined && (
                  <Button className="button secondary compact" onClick={() => download(
                    new Blob([j.memoResponse!], { type: "text/plain" }),
                    `${safeFilename(m.title)}-${j.id}-response.txt`,
                  )}>{t("Export recorded response", "\u5bfc\u51fa\u5df2\u8bb0\u5f55\u56de\u5e94")}</Button>
                )}
                {j.requestId && <code>{t("Provider request", "服务商请求编号")}: {j.requestId}</code>}
              </div>
            ))}
          {m.runs.map((run) => (
            <div className="job-entry" key={run.id}>
              <strong>
                {run.provider} · {run.model} · {t("saved original result", "已保存的原始结果")}
              </strong>
              <Button
                className="button secondary compact"
                disabled={locked}
                onClick={() => {
                  if (
                    confirm(
                      t("Apply this saved transcription? Current edits will remain in revision history; generated notes will need review.", "应用此保存的转录吗？当前编辑会保留在修订历史中；生成的笔记需要重新审阅。"),
                    )
                  )
                    void change((x) =>
                      editMeeting(x, (d) => {
                        d.speakers = structuredClone(run.speakers);
                        d.segments = structuredClone(run.originalSegments);
                      }),
                    );
                }}
              >
                {t("Use this transcription", "使用此转录")}
              </Button>
            </div>
          ))}
        </details>
      )}
      {(url || chunkPlayer) && (
        <div ref={playerBarRef} className={`audio-player${tab === "memo" ? " memo-player" : ""}${tab === "memo" && miniPlayer ? " memo-mini" : ""}`}>
          {url && (
            <audio
              ref={(element) => {
                player.current = element;
              }}
              src={url}
              preload="metadata"
              onLoadedMetadata={(e) => {
                const d = e.currentTarget.duration;
                if (Number.isFinite(d) && m.audio) setPlayerDuration({ hash: m.audio.hash, duration: d });
                if (Number.isFinite(d) && !m.audio?.chunked && m.audio && m.audio.duration !== d)
                  setMeasuredAudio({ hash: m.audio.hash, duration: d });
              }}
              onTimeUpdate={(e) => {
                if (playUntil.current !== null && e.currentTarget.currentTime >= playUntil.current) {
                  if (continueCueQueue(e.currentTarget)) return;
                  e.currentTarget.pause();
                  playUntil.current = null;
                }
              }}
              onError={() => setNotice("This browser cannot play the recording. The provider may still support it; verify before sending.")}
            />
          )}
          <Button type="button" className="player-skip player-skip-back" aria-label={t("Back 15 seconds", "\u540e\u9000 15 \u79d2")} data-tooltip={t("Back 15 seconds", "\u540e\u9000 15 \u79d2")} disabled={!duration} onClick={() => { if (player.current) { playUntil.current = null; player.current.currentTime = Math.max(0, player.current.currentTime - 15); playback.refresh(); } }}><Icon glyph={RotateCcw} size="inline" /><span>15</span></Button>
          <Button
            className="play-button"
            aria-label={playing ? t("Pause audio", "暂停录音") : t("Play audio", "播放录音")}
            onClick={() => {void togglePlayback().catch(() => undefined);}}
          >
            {playing ? <Icon glyph={Pause} size="control" /> : <Icon glyph={Play} size="control" />}
          </Button>
          <Button type="button" className="player-skip player-skip-forward" aria-label={t("Forward 15 seconds", "\u524d\u8fdb 15 \u79d2")} data-tooltip={t("Forward 15 seconds", "\u524d\u8fdb 15 \u79d2")} disabled={!duration} onClick={() => { if (player.current) { playUntil.current = null; player.current.currentTime = Math.min(duration, player.current.currentTime + 15); playback.refresh(); } }}><Icon glyph={RotateCw} size="inline" /><span>15</span></Button>
          <div className="player-title" data-tooltip={m.audio?.name}>
            <strong>{m.audio?.name}</strong>
            <span>{t("Original recording", "原始录音")}</span>
          </div>
          <span className="player-time player-position">{formatTime(position)}</span>
          <input
            className="player-progress"
            style={{ "--player-progress": `${duration > 0 ? Math.min(100, Math.max(0, position / duration * 100)) : 0}%` } as CSSProperties}
            aria-label={t("Playback position", "播放位置")}
            type="range"
            min="0"
            max={duration || 1}
            step="0.1"
            value={Math.min(position, duration || 1)}
            onChange={(e) => {
              if (player.current) {
                playUntil.current = null;
                player.current.currentTime = Number(e.target.value);
                playback.refresh();
              }
            }}
          />
          <span className="player-time player-duration">{formatTime(duration)}</span>
          <select
            className="player-speed"
            aria-label={t("Playback speed", "播放速度")}
            onChange={(e) => {
              if (player.current) player.current.playbackRate = Number(e.target.value);
            }}
            value={String(playback.rate)}
          >
            <option value="0.75">0.75×</option>
            <option value="1">1×</option>
            <option value="1.25">1.25×</option>
            <option value="1.5">1.5×</option>
            <option value="2">2×</option>
          </select>
          {tab === "memo" && <Button type="button" className="player-expand text-button" aria-expanded={!miniPlayer} onClick={() => setMiniPlayer(value => !value)}>{miniPlayer ? t("Expand", "展开") : t("Minimize", "收起")}</Button>}
        </div>
      )}
      {historyCleanup && <Modal title={t("Reduce local history", "精简本地历史")} onClose={() => setHistoryCleanup(undefined)}>
        <div className="modal-body">
          <p>{t(`Remove ${historyCleanup.undoCount} transcript/speaker undo snapshots and ${historyCleanup.redundantHistoryCount} redundant history entries?`, `清除 ${historyCleanup.undoCount} 个转录／说话人撤销快照和 ${historyCleanup.redundantHistoryCount} 个重复历史条目？`)}</p>
          <p>{t(`Meeting document: ${(historyCleanup.beforeBytes / 1048576).toFixed(2)} MiB → ${(historyCleanup.afterBytes / 1048576).toFixed(2)} MiB.`, `会议文档：${(historyCleanup.beforeBytes / 1048576).toFixed(2)} MiB → ${(historyCleanup.afterBytes / 1048576).toFixed(2)} MiB。`)}</p>
          <p>{t("Current edits, every distinct old revision, provider originals, notes, citations, saved plans and note-edit undo are retained. Clearing transcript/speaker undo cannot be undone. Export a backup first if you need those snapshots.", "保留当前修改、所有不同的旧修订、服务商原始输出、笔记、引用、已保存计划和笔记编辑撤销。清除转录／说话人撤销后无法恢复；如需这些快照，请先导出备份。")}</p>
        </div>
        <footer className="modal-actions">
          <Button type="button" className="button secondary" onClick={() => setHistoryCleanup(undefined)}>{t("Cancel", "取消")}</Button>
          <Button type="button" className="button primary" disabled={locked || (!historyCleanup.undoCount && !historyCleanup.redundantHistoryCount)} onClick={() => {
            if (m.version !== historyCleanup.version) { onError(t("The meeting changed. Close this preview and open it again.", "会议已更改，请关闭并重新打开预览。")); return; }
            void persistQuietly(historyCleanup.result).then(() => setHistoryCleanup(undefined)).catch(() => {});
          }}>{t("Confirm cleanup", "确认清理")}</Button>
        </footer>
      </Modal>}
      {acousticConfirm && (
        <Modal
          title={t("Automatically match anonymous voices?", "自动关联匿名声音吗？")}
          onClose={() => setAcousticConfirm(false)}
        >
          <div className="modal-body">
            <div className="notice">
              <Icon glyph={ShieldCheck} size="control" />
              <SpeakerModelNotice t={t} context="local-analysis" />
            </div>
            <p className="muted">
              {t("The model policy is uncalibrated. The app associates only sufficiently supported same-meeting voices; overlap, missing timing and conflicting evidence remain unresolved. Human names and edits are preserved and the operation can be undone as a new revision.", "模型策略尚未校准。应用只关联证据充分的同一会议声音；重叠、缺少时间或冲突证据保持未解决。人工姓名和编辑会保留，操作会作为新修订并可撤销。")}
            </p>
            {m.audio?.chunked && (
              <ExpectedSpeakerCount input={expectedSpeakerInput} onChange={setExpectedSpeakerInput} invalid={invalidLocalVoiceCount} />
            )}
            {m.audio?.chunked && (
              <p className="small muted">
                {t("If you know the number, similar voices that never appear together are grouped until that many remain. Leave empty to group only when the evidence is clear.", "如果你知道人数，会把从未同时出现的相似声音继续合并，直到剩下这么多个。留空则只在证据明确时才合并。")}
              </p>
            )}
            <div className="modal-actions">
              <Button className="button secondary" onClick={() => setAcousticConfirm(false)}>{t("Cancel", "取消")}</Button>
              <Button className="button primary" disabled={deletedRemotely || invalidLocalVoiceCount} onClick={() => void trackMeetingOperation(m.id, analyzeAcousticVoices)}>{t("Download and analyze locally", "下载并在本地分析")}</Button>
            </div>
          </div>
        </Modal>
      )}
      {confirmStage === "memo" && confirmed && (
        <Modal className="memo-confirm-dialog" title={t("Generate new meeting notes", "生成新版会议笔记")} onClose={() => setConfirmStage(undefined)}>
          <MemoGenerationConfirmation
            meeting={m}
            confirmation={confirmed}
            language={uiLanguage}
            visitorCredit={visitor ? visitorRemaining : undefined}
            costAcknowledged={costAcknowledged}
            reviewedRetry={reviewedRetry}
            onCostAcknowledged={setCostAcknowledged}
            onReviewedRetry={setReviewedRetry}
            onRouteChange={route => {
              if (!confirmed.agentPlan || m.memoAgents?.some(plan => plan.id === confirmed.agentPlan!.id)) return;
              setConfirmed({ ...confirmed, draftRoute: route, agentPlan: { ...confirmed.agentPlan, route } });
              setCostAcknowledged(false);
              setReviewedRetry(false);
            }}
            onToggleReview={enabled => {
              if (!enabled && confirmed.agentPlan && m.memoAgents?.some(plan => plan.id === confirmed.agentPlan!.id)) {
                // Leaving a saved Pi plan starts standard generation on the configured memo route.
                setConfirmed(memoConfirmation({ ...getSelection("memo") }, template, "standard"));
                return;
              }
              const next = memoConfirmation(confirmed.selection, confirmed.template, enabled ? "pi" : "standard");
              if (confirmed.draftRoute && next.agentPlan && !m.memoAgents?.some(plan => plan.id === next.agentPlan!.id)) {
                next.agentPlan = { ...next.agentPlan, route: confirmed.draftRoute };
              }
              setConfirmed({ ...next, draftRoute: confirmed.draftRoute });
            }}
            onReview={target => {
              const next = target === "speakers" ? "speakers" : "transcript";
              if (!navigateTab(next)) return;
              if (next === "transcript") {
                setPendingOnly(target === "transcript");
                setSpeakerFilter("");
                setTranscriptPage(0);
              }
              setConfirmStage(undefined);
              requestAnimationFrame(() => workspaceRef.current?.querySelector<HTMLElement>(`[role="tab"][data-tab-value="${next}"]`)?.focus({ preventScroll: true }));
            }}
            onClose={() => setConfirmStage(undefined)}
            onGenerate={action => void process(action)}
          />
        </Modal>
      )}
      {confirmStage === "speech" && (
        <Modal
          title={t("Transcribe this recording?", "转录此录音吗？")}
          onClose={() => setConfirmStage(undefined)}
        >
          <div className="modal-body">
            <p className="transcribe-lede">
              {visitor
                ? `${t("Your recording is sent to Pomelo AI using free points. Nothing is sent until you confirm.", "录音会发送到 Pomelo AI，使用免费积分。确认之前不会发送任何内容。")} ${visitorMessage("shortRecording", uiLanguage)}`
                : t("Your recording is sent to Pomelo AI for transcription. The cost comes out of your company's AI credit. Nothing is sent until you confirm.", "录音会发送到 Pomelo AI 转录，费用从您公司的 AI 积分扣除。确认之前不会发送任何内容。")}
            </p>
            <dl className="confirmation-list">
              <dt>{t("Sending", "发送内容")}</dt>
              <dd>
                {m.audio?.chunked
                  ? t(`${chunkManifest?.chunks.length ?? m.audio.chunked.chunkCount} recording parts`, `${chunkManifest?.chunks.length ?? m.audio.chunked.chunkCount} 个录音部分`)
                  : t(`Your complete recording (${((m.audio?.size || 0) / 1024 / 1024).toFixed(1)} MB)`, `完整录音（${((m.audio?.size || 0) / 1024 / 1024).toFixed(1)} MB）`)}
              </dd>
              <dt>{t("Estimated cost", "预计扣费")}</dt>
              <dd>
                {visitor ? t("Uses free AI points", "使用免费 AI 积分") : (() => {
                  const remaining = m.audio?.chunked
                    ? chunkManifest?.chunks.filter((part) => part.index >= (chunkProgress?.nextIndex ?? 0)) ?? []
                    : null;
                  const seconds = remaining
                    ? remaining.reduce((sum, part) => sum + part.ownDurationSeconds + part.leadInSeconds, 0)
                    : m.audio?.duration;
                  const points = remaining && !remaining.length ? 0 : estimateSpeechPoints(speechSelection.model, seconds);
                  const minutes = seconds ? Math.max(1, Math.round(seconds / 60)) : null;
                  const body = points === null
                    ? t("Charged by recording length", "按录音时长扣费")
                    : minutes
                      ? t(`About ${points.toLocaleString("en-US")} points (${minutes} min of audio)`, `约 ${points.toLocaleString("en-US")} 积分（录音约 ${minutes} 分钟）`)
                      : t(`About ${points.toLocaleString("en-US")} points`, `约 ${points.toLocaleString("en-US")} 积分`);
                  return remaining ? `${t("Total estimate", "总估算")}: ${body}` : body;
                })()}
              </dd>
            </dl>
            {m.audio?.chunked && chunkManifest && (
              <>
                <div className="notice sand">
                  {t(`These ${chunkManifest.chunks.length - (chunkProgress?.done ?? 0)} requests are sent one after another through Pomelo and billed to your Pomelo AI credit. If any request fails or its result is unknown, the run stops and nothing is retried automatically. Each completed part is saved before the next is sent.`, `这 ${chunkManifest.chunks.length - (chunkProgress?.done ?? 0)} 次请求将经由 Pomelo 依次发送，从 Pomelo AI 积分扣费。任何请求失败或结果未知时，流程都会停止，且不会自动重试。每个已完成部分都会在发送下一部分前保存。`)}
                </div>
                {chunkProgress?.blockedIndex !== null && chunkProgress?.blockedIndex !== undefined && (
                  <div className="notice sand">
                    <p>{t(`Part ${chunkProgress.blockedIndex + 1} has an unknown outcome. Check your provider account before deciding whether to submit it again.`, `第 ${chunkProgress.blockedIndex + 1} 部分的结果未知。决定是否重新提交前，请检查服务商账户。`)}</p>
                    <label className="checkbox-label confirmation-consent"><input type="checkbox" checked={reviewedRetry} onChange={(event) => setReviewedRetry(event.target.checked)} /><span>{t(`I checked my provider account for part ${chunkProgress.blockedIndex + 1} and want to send it again`, `我已检查服务商账户中第 ${chunkProgress.blockedIndex + 1} 部分的情况，并希望重新发送`)}</span></label>
                  </div>
                )}
              </>
            )}
            {speechIsKnownTextOnly ? (
              <p className="notice">
                {visitor
                  ? t("Free transcription provides text. Sign in to use a model with speaker labels and timestamps.", "免费转录提供文本。登录后可使用提供说话人标签和时间戳的模型。")
                  : t("This model returns text only. Choose a transcription model that returns speaker labels and timestamps to use automatic voice matching.", "此模型仅返回文本。要使用自动关联声音，请选择能返回说话人标签和时间戳的转录模型。")}
              </p>
            ) : m.audio && (m.audio.chunked || singleRecordingFormat(m.audio)) && (
              <div className="notice consent-notice" role="group" aria-label={t("Automatic speaker continuity", "自动说话人连续性")}>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={acousticConsent}
                    onChange={(event) => { setAcousticConsent(event.target.checked); saveAcousticContinuityDefault(event.target.checked); }}
                  />{" "}
                  {m.audio.chunked
                    ? t("Recognise the same voice across recording parts (recommended). The first time, this downloads a voice model of about 102 MB to this browser.", "跨录音部分自动识别相同的声音（推荐）。首次使用会下载约 102 MB 的声音模型到此浏览器。")
                    : t("Group the same voice into one speaker (recommended). The first time, this downloads a voice model of about 102 MB to this browser.", "自动把相同的声音归为同一说话人（推荐）。首次使用会下载约 102 MB 的声音模型到此浏览器。")}
                </label>
                {m.audio.chunked && (
                  <ExpectedSpeakerCount input={expectedSpeakerInput} onChange={setExpectedSpeakerInput} invalid={invalidTranscriptionVoiceCount} />
                )}
                <SpeakerModelNotice t={t} context="transcription" />
              </div>
            )}
            {!visitor && speechSelection.provider === "openai" &&
              speechSelection.model === "gpt-4o-transcribe-diarize" &&
              duration > 1400 && (
                <div className="notice sand">
                  <span>
                    {t("Some users have reported duration limits for this model. A shorter recording may help if this request fails.", "部分用户报告此模型存在时长限制。若请求失败，可尝试较短的录音。")}
                  </span>
                </div>
              )}
            <details className="transcribe-details">
              <summary>{t("Learn more", "了解更多")}</summary>
              <p>{visitor
                ? t("Pomelo selects the model for free transcription.", "Pomelo 会为免费转录选择模型。")
                : <>{t("Sent through the Pomelo AI Gateway (gateway.pomelostem.com) to the transcription model", "经 Pomelo AI Gateway（gateway.pomelostem.com）发送给转录模型")}: <span>{speechSelection.model}</span></>}</p>
              <p className="muted">
              {t("Keep this page open. Cancellation does not guarantee remote processing or billing stops. The app does not automatically retry. Review the provider's retention policy for your account.", "请保持此页面打开。取消不保证远端处理或计费停止。应用不会自动重试。请查看服务商对您账户的数据保留政策。")}
            </p>
            {!m.audio?.chunked && (
              <p className="small muted">
                {t("Audio uploads are limited to 25 MB. Speaker labels and timestamps depend on the chosen model and returned result; missing evidence stays unknown.", "录音上传上限为 25 MB。说话人标签和时间戳取决于所选模型及其返回结果；缺少的证据保持未知。")}
              </p>
            )}
            </details>
            {m.segments.length > 0 && (
              <div className="notice sand">
                {t("A new transcription replaces the current view only if its source has not changed. Previous text and edits remain in revision history.", "只有来源未改变时，新转录才会替换当前视图。之前的文字和编辑会保留在修订历史中。")}
              </div>
            )}
            {visitorExhausted && <p className="notice sand" role="status"><VisitorCreditMessage message={visitorMessage("exhausted", uiLanguage)} language={uiLanguage} /></p>}
            {(visitorExhausted || (!visitor && !getKey(speechSelection.provider))) && <PomeloSignInPrompt t={t} visitor={visitor} />}
            <div className="modal-actions">
              <Button
                className="button secondary"
                onClick={() => setConfirmStage(undefined)}
              >
                {t("Cancel", "取消")}
              </Button>
              <Button
                className="button primary"
                disabled={locked || invalidTranscriptionVoiceCount || visitorExhausted || (!visitor && !getKey(speechSelection.provider)) || (Boolean(m.audio?.chunked && chunkProgress?.blockedIndex !== null && chunkProgress?.blockedIndex !== undefined) && !reviewedRetry)}
                onClick={() => void process()}
              >
                {m.audio?.chunked
                  ? t(`Confirm and send ${Math.max(0, (chunkManifest?.chunks.length ?? 0) - (chunkProgress?.done ?? 0))} requests`, `确认并发送 ${Math.max(0, (chunkManifest?.chunks.length ?? 0) - (chunkProgress?.done ?? 0))} 次请求`)
                  : t("Confirm and send", "确认并发送")}
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {assistantSelection && <ContextualMemoAssistant meeting={m} selection={assistantSelection} onMeetingUpdate={saved => { latestLocallySaved.current = saved; onUpdate(saved); }} onClose={() => setAssistantSelection(undefined)} onOpenEvidence={() => {
        const selectedItem = m.memos.find(version => version.id === assistantSelection.memoId)?.items.find(item => item.id === assistantSelection.itemId);
        const ref = selectedItem?.sources.find(source => evidenceIndex.has(`${source.id}:${source.revision}`));
        const source = ref && evidenceIndex.get(`${ref.id}:${ref.revision}`);
        if (source && ref) { evidenceTrigger.current = Array.from(document.querySelectorAll<HTMLElement>(".contextual-memo button")).find(button => button.textContent?.trim() === t("Check original sources", "核实原话")) ?? null; setEvidenceRefs([ref]); setEvidence(source); }
        else onError(t("No saved cited passage is available for this note.", "此笔记没有可用的已保存引用段落。"));
      }} />}
      {evidence && (
        <Modal
          className="evidence-drawer"
          title={`${t("Source passage", "来源段落")} · r${evidence.revision}`}
          onClose={() => { setEvidence(undefined); requestAnimationFrame(() => evidenceTrigger.current?.focus()); }}
        >
          <div className="modal-body">
            <Pill>{t("Saved evidence revision", "已保存的证据版本")}</Pill>
            {evidenceRefs.length > 1 && <p className="small muted">{t("The cited group is highlighted below. The saved passage, time and audio controls refer to its first fragment; use individual source buttons to inspect other revisions.", "下方高亮显示引用组。已保存的段落、时间与试听仅对应首个片段；可使用单独的来源按钮检查其他版本。")}</p>}
            <p className="evidence-text"><mark>{evidence.text}</mark></p>
            <EvidenceContext meeting={m} evidence={evidence} citedRefs={evidenceRefs} />
            <p className="muted small">
              {!evidenceHasTime
                ? t("Audio time unknown", "录音时间未知")
                : `${formatEvidenceTime(evidence.start!)} – ${formatEvidenceTime(evidence.end!)}`}{" "}
              · {evidence.speakerIds.length ? speakerName(m, evidence.speakerIds) : t("Unknown speaker", "未知说话人")}
            </p>
            <p className="small muted">{!canPlay ? t("Local audio is unavailable for playback.", "本地录音不可播放。") : !evidenceHasTime ? t("Audio time is unavailable for this passage.", "此段落没有可用的录音时间。") : t("Audio playback includes up to 3 seconds before and after the cited time.", "试听包含引用时间前后最多 3 秒的录音。")}</p>
            <div className="toolbar-actions">
              <Button
                className="button secondary"
                disabled={!canPlay || !evidenceHasTime}
                onClick={() => cueRange(Math.max(0, evidence.start! - 3), Math.min(duration || evidence.end! + 3, evidence.end! + 3))}
              >
                <Icon glyph={Play} size="compact" />
                {t("Play source audio with context", "播放来源录音及上下文")}
              </Button>
              {m.segments.some((s) => s.id === evidence.id) && (
                <Button
                  className="button primary"
                  onClick={() => {
                    if (!navigateTab("transcript")) return;
                    const key = evidence.id;
                    setEvidence(undefined);
                    setPendingOnly(false);
                    setSpeakerFilter("");
                    const targetGroup = groupTranscript(m.segments).findIndex((group) => group.segments.some((segment) => segment.id === key));
                    setTranscriptPage(Math.max(0, Math.floor(targetGroup / pageSize)));
                    setHighlight(key);
                    setTimeout(
                      () =>
                        document
                          .getElementById(`segment-${key}`)
                          ?.scrollIntoView({ block: "center" }),
                      50,
                    );
                  }}
                >
                  {t("View current passage", "查看当前段落")}
                </Button>
              )}
            </div>
            <p className="small muted">
              {t("This is the exact revision cited by the note. Current transcript wording may differ.", "这是笔记引用的确切修订版本。当前转录内容可能不同。")}
            </p>
          </div>
        </Modal>
      )}
      {metadata && (
        <Modal title={t("Meeting details", "会议资料")} onClose={() => setMetadata(false)}>
          <form
            className="modal-body"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              try {
                await persist(
                  editMeeting(m, (d) => {
                    d.title = String(f.get("title")).trim();
                    d.date = String(f.get("date"));
                    d.timezone = String(f.get("timezone"));
                    d.languages = String(f.get("languages"));
                    d.glossary = String(f.get("glossary"));
                  }),
                );
                setMetadata(false);
              } catch {
                /* preserve draft */
              }
            }}
          >
            <label>
              {t("Title", "标题")}
              <input
                name="title"
                required
                maxLength={160}
                defaultValue={m.title}
              />
            </label>
            <div className="form-row">
              <label>
                {t("Date", "日期")}
                <input type="date" name="date" required defaultValue={m.date} />
              </label>
              <label>
                {t("Timezone", "时区")}
                <input name="timezone" required defaultValue={m.timezone} />
              </label>
            </div>
            <label>
              {t("Languages", "会议语言")}
              <input
                name="languages"
                maxLength={100}
                defaultValue={m.languages}
              />
            </label>
            <label>
              {t("Terms & context", "术语与背景")}
              <textarea
                name="glossary"
                maxLength={2000}
                defaultValue={m.glossary}
              />
            </label>
            <p className="small muted">
              {t("Changes mark generated notes for re-review.", "更改后，生成的笔记将标记为需要重新审阅。")}
            </p>
            <Button type="button" className="button secondary" disabled={locked || (!m.undo.length && !m.history.length)} onClick={(event) => {
              event.currentTarget.focus({preventScroll: true});
              try { setHistoryCleanup(previewHistoryCleanup(m)); }
              catch (error) { onError(error instanceof Error ? error.message : "Could not preview local history."); }
            }}>{t("Reduce local history", "精简本地历史")}</Button>
            <Button type="submit" className="button primary" disabled={locked}>
              {t("Save details", "保存资料")}
            </Button>
          </form>
        </Modal>
      )}
      {addText && (
        <Modal title={t("Add a transcript", "添加转录")} onClose={() => setAddText(false)}>
          <form
            className="modal-body"
            data-unsaved-edit={newText.length > 0 || undefined}
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const imported = importTranscript(newText);
                if (
                  m.segments.length &&
                  !confirm(
                    t("Replace the transcript view? Original and revised text stay in history.", "替换当前转录视图吗？原文及修改后的文字会保留在历史记录中。"),
                  )
                )
                  return;
                await persist(
                  replaceTranscript(
                    m,
                    imported.speakers,
                    imported.segments,
                    "Text import",
                    "manual / no timing",
                  ),
                );
                setAddText(false);
                setNewText("");
              } catch (e) {
                onError(
                  e instanceof Error ? e.message : "Could not import text.",
                );
              }
            }}
          >
            <p className="muted">
              {t("Paste plain text, optionally one speaker per line as “Name: words”. Names are unconfirmed and times remain unknown.", "粘贴纯文本，可按每行“姓名：内容”输入。姓名未确认，时间保持未知。")}
            </p>
            <label>
              {t("Transcript", "转录")}
              <textarea
                rows={9}
                required
                maxLength={2_000_000}
                value={newText}
                onChange={(e) => setNewText(e.target.value)}
              />
            </label>
            <Button type="submit" className="button primary" disabled={locked}>
              {t("Save transcript locally", "将转录保存在本地")}
            </Button>
          </form>
        </Modal>
      )}
      {editing && (
        <Modal title={t("Edit this passage", "编辑此段落")} onClose={() => setEditing(undefined)}>
          <form
            className="modal-body"
            onChange={event => { event.currentTarget.dataset.unsavedEdit = "true"; }}
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              try {
                await persist(
                  editSegment(m, editing.id, {
                    text: String(f.get("text")),
                    speakerIds: f.getAll("speaker").map(String),
                    reviewed: f.has("reviewed"),
                  }),
                );
                setEditing(undefined);
              } catch {
                /* keep form */
              }
            }}
          >
            <label>
              {t("Transcript text", "转录文字")}
              <textarea
                name="text"
                rows={6}
                defaultValue={editing.text}
                required
                maxLength={20000}
              />
            </label>
            <fieldset>
              <legend>
                {t("Speakers · leave empty for unknown; select multiple for overlap", "说话人 · 留空表示未知；声音重叠时可多选")}
              </legend>
              {m.speakers.map((s) => (
                <label className="checkbox-label" key={s.id}>
                  <input
                    type="checkbox"
                    name="speaker"
                    value={s.id}
                    defaultChecked={editing.speakerIds.includes(s.id)}
                  />
                  {s.name}
                </label>
              ))}
            </fieldset>
            <label className="checkbox-label">
              <input
                type="checkbox"
                name="reviewed"
                defaultChecked={editing.reviewed}
              />
              {t("I reviewed this passage", "我已审阅此段落")}
            </label>
            <details>
              <summary>{t("Original text", "原始文字")}</summary>
              <p>{editing.originalText}</p>
            </details>
            <Button className="button primary" disabled={locked}>
              {t("Save correction", "保存更正")}
            </Button>
          </form>
        </Modal>
      )}
      {splitting && (
        <Modal
          title={t("Split this passage", "拆分此段落")}
          onClose={() => setSplitting(undefined)}
        >
          <form
            className="modal-body"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget),
                boundary = String(f.get("time") ?? "");
              try {
                await persist(
                  splitSegment(
                    m,
                    splitting.id,
                    Number(f.get("at")),
                    boundary ? Number(boundary) : null,
                  ),
                );
                setSplitting(undefined);
              } catch (e) {
                onError(
                  e instanceof Error ? e.message : "Could not split passage.",
                );
              }
            }}
          >
            <p>{splitting.text}</p>
            <label>
              {t("Split after character", "在第几个字符之后拆分")}
              <input
                name="at"
                type="number"
                min={1}
                max={splitting.text.length - 1}
                required
                value={splitAt}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  if (Number.isFinite(next)) {
                    setSplitAt(
                      Math.min(
                        Math.max(1, Math.trunc(next)),
                        Math.max(1, splitting.text.length - 1),
                      ),
                    );
                  }
                }}
              />
            </label>
            <div className="split-preview" aria-live="polite">
              <div>
                <span className="small muted">{t("First part", "第一部分")}</span>
                <p>{splitting.text.slice(0, splitAt)}</p>
              </div>
              <div>
                <span className="small muted">{t("Second part", "第二部分")}</span>
                <p>{splitting.text.slice(splitAt)}</p>
              </div>
            </div>
            {splitting.start !== null && (
              <label>
                {t("Exact audio boundary in seconds · optional", "精确录音分界时间（秒）· 可选")}
                <input
                  name="time"
                  type="number"
                  step="0.01"
                  min={splitting.start + 0.01}
                  max={splitting.end! - 0.01}
                />
              </label>
            )}
            <p className="small muted">
              {t("Without a verified boundary, both new passages have unknown timing. The original timed source remains in history.", "若没有经过核实的分界点，新段落的时间均为未知。原始带时间的来源保留在历史记录中。")}
            </p>
            <Button className="button primary" disabled={locked}>
              {t("Split passage", "拆分段落")}
            </Button>
          </form>
        </Modal>
      )}
      {(merge || mergeSelection.length >= 2) && (
        <Modal
          title={merge ? t("Merge this voice into another", "将此声音合并到另一说话人") : t("Merge selected speakers", "合并所选说话人")}
          onClose={() => { setMerge(undefined); setMergeSelection([]); }}
        >
          <form className="modal-body" onSubmit={async (e) => {
            e.preventDefault();
            const target = String(new FormData(e.currentTarget).get("target"));
            try {
              if (merge) await persist(mergeSpeakers(m, merge, target));
              else {
                await persist(mergeSpeakerGroups(m, [[target, ...mergeSelection.filter((speakerId) => speakerId !== target)]]));
                setNotice(t("Speakers merged. Use Undo to restore them.", "说话人已合并。使用“撤销”可还原。"));
              }
              setMerge(undefined);
              setMergeSelection([]);
            } catch {
              /* feedback */
            }
          }}>
            <p>{merge
              ? t(`All passages assigned to ${speakerName(m, [merge])} will be reassigned. The combined identity needs confirmation again. You can undo this change.`, `分配给 ${speakerName(m, [merge])} 的所有段落都将重新分配。合并后的身份需要重新确认。您可以撤销此更改。`)
              : t("Choose which selected speaker's name to keep. Other selected speakers merge into it, remain unconfirmed, and can be restored with Undo.", "选择要保留姓名的说话人。其他所选说话人将合并到该说话人，身份保持未确认，可使用“撤销”还原。")}</p>
            <label>
              {t("Keep this speaker's name", "保留此说话人的姓名")}
              <select name="target">
                {m.speakers.filter((speaker) => merge ? speaker.id !== merge : mergeSelection.includes(speaker.id)).map((speaker) => (
                  <option value={speaker.id} key={speaker.id}>{speakerChoice(speaker, m.speakers).label}</option>
                ))}
              </select>
            </label>
            <Button className="button primary" disabled={locked}>{t("Confirm merge", "确认合并")}</Button>
          </form>
        </Modal>
      )}
    </div>
  );
}

function OriginalNote({
  item,
  meeting,
}: {
  item?: MemoItem;
  meeting: Meeting;
}) {
  const language = useUiLanguage();
  const t = (en: string, zh: string) => translateUi(language, en, zh);
  return (
    <details className="original-text">
      <summary>{t("Original generated item", "原始生成项目")}</summary>
      {item ? (
        <>
          <p>{item.text}</p>
          {item.factStatus && <p>{t(...factLabels[item.factStatus])}</p>}
          <p className="small muted">
            {t("Owner", "负责人")}: {" "}
            {item.ownerId ? speakerName(meeting, [item.ownerId]) : t("To confirm", "待确认")}
            {" · "}{t("Due", "截止日期")}: {item.dueDate || t("To confirm", "待确认")}
            {item.dueOriginal ? ` · ${t("Said", "原文")}: ${item.dueOriginal}` : ""}
          </p>
        </>
      ) : (
        <p>
          {t("This older memo version did not save a separate original. Its original cannot be reconstructed from human edits.", "此旧版笔记没有单独保存原始内容，无法从人工编辑中还原原文。")}
        </p>
      )}
    </details>
  );
}
