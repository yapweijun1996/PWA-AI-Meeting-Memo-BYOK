import { flushSync } from "react-dom";
import { Button } from "./components/controls";
import { ThemeToggle } from "./components/ThemeToggle";
import { PaletteMenu } from "./components/ChoiceMenu";
import { LanguageMenu } from "./components/LanguageMenu";
import { Masonry } from "./components/Masonry";
import { Icon } from "./components/Icon";
import { translateUi } from "./i18n";
import { isMeetingCompleted, doesMeetingNeedReview, getMeetingWorkflow } from "./domain/workflow";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowUpRight,
  ArrowUp,
  AudioLines,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Clock,
  FolderOpen,
  HelpCircle,
  HardDrive,
  Leaf,
  Menu,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings as SettingsIcon,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import { sampleMeeting, type Meeting } from "./domain/model";
import {
  clearDeletedMeetingWriteFailure,
  listMeetings,
  getMeeting,
  saveMeeting,
  deleteMeeting,
  trackMeetingOperation,
} from "./storage/repository";
import { cleanupIncompleteLongAudio } from "./storage/long-audio-store";
import { readBackup } from "./storage/backup";
import { isLegacyPagesHost, NEW_HOME } from "./pwa/legacy-host";
import { restoreSpeakerAvatars, trackAvatarWrite } from "./storage/speaker-avatars";
import { Brand, Empty, Pill } from "./components/ui";
import { TooltipLayer } from "./components/TooltipLayer";
import { useBackToTopPosition } from "./components/useBackToTopPosition";
import { showToast, ToastLayer } from "./components/ToastLayer";
import { LoadingPlaceholder } from "./components/LoadingPlaceholder";
import { NewMeeting } from "./features/NewMeeting";
import { Recorder, RecordingRecovery } from "./features/Recorder";
import { JoinPage } from "./features/multidevice/JoinPage";
import { findUnfinishedRecordings, type RecordingSession } from "./audio/recorder";
import { MeetingWorkspace } from "./features/MeetingWorkspace";
import { AgentResponseRecovery } from "./features/AgentResponseRecovery";
import { Settings } from "./features/Settings";
import { TopbarAccount } from "./features/settings/TopbarAccount";
import { isProcessing } from "./jobs/runner";
import { hasPendingAgentReceipt, pendingAgentMeetingId, subscribeAgentRecovery } from "./jobs/agent-recovery";
import {
  getSettingsStorageError,
  saveUiLanguagePreference,
  isSettingsDirty,
} from "./providers/credentials";
import { PwaStatus } from "./pwa/status";
import { isPomeloOsEmbedded } from "./pomelo/embed";
import { canUseVisitorAi } from "./pomelo/visitor-session";
import { visitorMessage } from "./pomelo/visitor-messages";
import { getMemoOsBridge } from "./pomelo/os-bridge";
import { useSidebarCollapsed } from "./features/useSidebarCollapsed";
import { useUiLanguage } from "./ui-language";
import { HelpModal } from "./features/HelpModal";
import { translateMessage } from "./ui-messages";
import { VisitorCreditMessage } from "./pomelo/VisitorCreditMessage";
export const navigate = (route: string) => {
  location.hash = route;
};
export default function App() {
  const embedded = isPomeloOsEmbedded();
  const uiLanguage = useUiLanguage();
  const [sidebarCollapsed, toggleSidebar] = useSidebarCollapsed();
  const [languageSaving, setLanguageSaving] = useState(false);
  const navTip = (label: string) => (sidebarCollapsed ? label : undefined);
  const t = (en: string, zh: string) => translateUi(uiLanguage, en, zh);
  useEffect(() => { document.documentElement.lang = uiLanguage; }, [uiLanguage]);
  const [route, setRoute] = useState(location.hash.slice(1) || "/"),
    [meetings, setMeetings] = useState<Meeting[]>([]),
    [current, setCurrent] = useState<Meeting>(),
    [loading, setLoading] = useState(true);
  const recoveryMeetingId = useSyncExternalStore(subscribeAgentRecovery, pendingAgentMeetingId, () => undefined);
  const [unreadableRecoveryId, setUnreadableRecoveryId] = useState<string>();
  const recoveryMeetingAvailable = recoveryMeetingId !== unreadableRecoveryId &&
    meetings.some(meeting => meeting.id === recoveryMeetingId);
  const unavailableRecoveryId = recoveryMeetingAvailable ? undefined : recoveryMeetingId;
  const currentRoute = useRef(route);
  currentRoute.current = route;
  const meetingRouteId = route.match(/^\/meetings\/([^/]+)/)?.[1];
  const windowTitle = (current?.id === meetingRouteId && current?.title) || "Meeting Memo";
  useEffect(() => {
    if (!embedded) return;
    let active = true;
    void getMemoOsBridge().then((bridge) => {
      if (active) return bridge?.setWindow({ title: windowTitle });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [embedded, windowTitle]);
  const [deletedMeetingId, setDeletedMeetingId] = useState<string>();
  const deletedWorkspace = !!current && current.id === meetingRouteId && current.id === deletedMeetingId;
  const [error, setError] = useState(getSettingsStorageError()),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState("all"),
    [sortBy, setSortBy] = useState<"recent" | "date" | "title">("recent"),
    [newOpen, setNewOpen] = useState(false),
    [recorderOpen, setRecorderOpen] = useState(false),
    [unfinishedRecording, setUnfinishedRecording] = useState<RecordingSession>(),
    [continuingRecording, setContinuingRecording] = useState<RecordingSession>(),
    [mobileNav, setMobileNav] = useState(false),
    [help, setHelp] = useState(false);
  const mobileMenuButton = useRef<HTMLButtonElement>(null);
  const sidebarHome = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (!mobileNav) return;
    sidebarHome.current?.focus({ preventScroll: true });
    const phone = matchMedia("(max-width: 760px)");
    const onResize = () => { if (!phone.matches) setMobileNav(false); };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      setMobileNav(false);
    };
    phone.addEventListener("change", onResize);
    document.addEventListener("keydown", onEscape);
    return () => {
      phone.removeEventListener("change", onResize);
      document.removeEventListener("keydown", onEscape);
      if (phone.matches && !document.querySelector("dialog[open]")) mobileMenuButton.current?.focus({ preventScroll: true });
    };
  }, [mobileNav]);
  const hasMeetings = meetings.length > 0;
  const [online, setOnline] = useState(navigator.onLine);
  const [topHidden, setTopHidden] = useState(false),
    [showTop, setShowTop] = useState(false);
  const backToTopRef = useBackToTopPosition(showTop);
  useEffect(() => {
    let last = scrollY;
    const onScroll = () => {
      const y = scrollY;
      if (Math.abs(y - last) > 14) {
        setTopHidden(y > last && y > 100);
        last = y;
      }
      setShowTop(y > 700);
    };
    addEventListener("scroll", onScroll, { passive: true });
    return () => removeEventListener("scroll", onScroll);
  }, []);

  function reportError(message: string) {
    setError(message);
    window.dispatchEvent(
      new CustomEvent("memo-operation-error", { detail: message }),
    );
  }

  const refresh = useCallback(async () => {
    const saved = await listMeetings();
    setMeetings(saved);
    return saved;
  }, []);
  useEffect(() => {
    const fn = () => {
      const nextRoute = location.hash.slice(1) || "/";
      const pendingId = pendingAgentMeetingId();
      if ((pendingId && pendingId !== unavailableRecoveryId && nextRoute !== `/meetings/${pendingId}`) || document.querySelector('[data-unsaved-edit="true"]')) {
        history.pushState(null, "", `${location.pathname}${location.search}#${currentRoute.current}`);
        setError(uiLanguage === "zh-CN" ? "离开会议前请保存或处理未保存的笔记。" : "Save or resolve your unsaved note before leaving this meeting.");
        return;
      }
      setRoute(nextRoute);
      setMobileNav(false);
    };
    addEventListener("hashchange", fn);
    return () => removeEventListener("hashchange", fn);
  }, [uiLanguage, unavailableRecoveryId]);
  useEffect(() => {
    setLoading(true);
    void refresh()
      .then(async () => {
        try { await cleanupIncompleteLongAudio(); } catch { /* startup cleanup is best-effort */ }
      })
      .catch(() =>
        setError(
          "Local storage could not be opened. Check browser storage permissions; private mode may be temporary.",
        ),
      )
      .finally(() => setLoading(false));
  }, [refresh]);
  useEffect(() => {
    const failed = () => {
      if (location.hash !== "#/settings")
        setError(
          "Settings could not be saved. Return to Settings and enter them again.",
        );
    };
    addEventListener("memo-settings-save-failed", failed);
    return () => removeEventListener("memo-settings-save-failed", failed);
  }, []);
  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    addEventListener("online", on);
    addEventListener("offline", on);
    return () => {
      removeEventListener("online", on);
      removeEventListener("offline", on);
    };
  }, []);
  useEffect(() => {
    const fn = (event: Event) => {
      const id: unknown = event instanceof CustomEvent ? event.detail : undefined;
      void refresh().then(async (saved) => {
        if (typeof id !== "string" || saved.some(meeting => meeting.id === id)) return;
        if (currentRoute.current === `/meetings/${id}`) setDeletedMeetingId(id);
        await clearDeletedMeetingWriteFailure(id);
      }).catch(() => {
        setError("Local storage could not be refreshed. Check browser storage permissions.");
      });
    };
    addEventListener("memo-storage-changed", fn);
    return () => removeEventListener("memo-storage-changed", fn);
  }, [refresh]);
  useEffect(() => {
    if (!deletedWorkspace) return;
    const workspace = document.querySelector(".workspace");
    if (!workspace) return;
    let active = true;
    const releaseIfClean = () => {
      if (!active || workspace.querySelector('dialog[open], [data-unsaved-edit="true"]')) return;
      observer.disconnect();
      setCurrent(value => value?.id === deletedMeetingId ? undefined : value);
    };
    const observer = new MutationObserver(releaseIfClean);
    observer.observe(workspace, { subtree: true, childList: true, attributes: true, attributeFilter: ["open", "data-unsaved-edit"] });
    queueMicrotask(releaseIfClean);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [deletedWorkspace, deletedMeetingId]);
  useEffect(() => {
    let cancelled = false;
    const id = route.match(/^\/meetings\/([^/]+)/)?.[1];
    setCurrent(undefined);
    if (id) {
      setLoading(true);
      void getMeeting(id)
        .then((m) => {
          if (cancelled) return;
          if (!m) throw new Error("This meeting is no longer available.");
          setCurrent(m);
          setUnreadableRecoveryId(previous => previous === id ? undefined : previous);
        })
        .catch((e) => {
          if (!cancelled) {
            const pendingId = pendingAgentMeetingId();
            if (!pendingId || id === pendingId) setUnreadableRecoveryId(id);
            setError(e.message);
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [route]);
  useEffect(() => {
    const guard = (e: BeforeUnloadEvent) => {
      if (isProcessing() || hasPendingAgentReceipt() || isSettingsDirty() || document.querySelector('[data-unsaved-edit="true"]')) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    addEventListener("beforeunload", guard);
    return () => removeEventListener("beforeunload", guard);
  }, []);
  useEffect(() => {
    let live = true;
    findUnfinishedRecordings().then((found) => { if (live && found[0]) setUnfinishedRecording(found[0]); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  async function created(m: Meeting) {
    const pendingId = pendingAgentMeetingId();
    if (pendingId && pendingId !== unavailableRecoveryId) throw new Error("Save or export the unsaved review response before leaving this meeting.");
    await refresh();
    // An already-confirmed PWA update checks the open dialog as soon as this operation settles.
    flushSync(() => {
      setNewOpen(false);
      setRecorderOpen(false);
      setContinuingRecording(undefined);
      setLoading(true);
    });
    navigate(`/meetings/${m.id}`);
  }
  async function restore(file?: File) {
    if (!file) return;
    try {
      const result = await readBackup(file);
      if (
        !confirm(
          t(`Restore “${result.meeting.title}” as a new local copy? Existing meetings will stay intact.`, `将“${result.meeting.title}”恢复为新的本地副本吗？现有会议不会受影响。`),
        )
      )
        return;
      const restored = await saveMeeting(result.meeting, result.audio);
      if (result.avatars) {
        try { await trackAvatarWrite(restoreSpeakerAvatars(restored.id, result.avatars)); }
        catch { setError(t("Meeting restored, but some profile images could not be restored.", "\u4f1a\u8bae\u5df2\u6062\u590d\uff0c\u4f46\u90e8\u5206\u5934\u50cf\u672a\u80fd\u6062\u590d\u3002")); }
      }
      await created(restored);
      if (result.warning) reportError(result.warning);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not restore this file.");
    }
  }
  const workflow = (m: Meeting) => {
    const value = getMeetingWorkflow(m);
    return { ...value, badge: t(...value.badge), stage: t(...value.stage), cta: t(...value.cta) };
  };
  const needsReviewCount = meetings.filter(doesMeetingNeedReview).length;
  const completedCount = meetings.filter(isMeetingCompleted).length;
  const visible = meetings
    .filter(
      (m) =>
        m.title.toLowerCase().includes(search.toLowerCase()) &&
        (filter === "all" ||
          (filter === "notes" && m.memos.length > 0) ||
          (filter === "review" && doesMeetingNeedReview(m))),
    )
    .sort((a, b) => {
      if (sortBy === "title") return a.title.localeCompare(b.title);
      if (sortBy === "date") return b.date.localeCompare(a.date);
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  return (
    <div className={`app-shell ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}>
      <TooltipLayer />
      <ToastLayer />
      <a
        className="skip-link"
        inert={mobileNav}
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main-content")?.focus();
        }}
      >
        {t("Skip to content", "跳转到内容")}
      </a>
      {mobileNav && (
        <Button
          className="nav-scrim"
          onClick={() => setMobileNav(false)}
          aria-label={t("Close navigation", "关闭导航")}
        />
      )}
      <aside id="app-sidebar" className={`sidebar ${mobileNav ? "open" : ""}`}>
        <a ref={sidebarHome} className="brand-link" onClick={() => setMobileNav(false)} href="#/" aria-label={t("Meeting Memo home", "Meeting Memo 首页")}>
          <Brand />
        </a>
        <p className="nav-label">{t("WORKSPACE", "工作空间")}</p>
        <nav aria-label={t("Main navigation", "主导航")}>
          <a
            href="#/"
            aria-current={route === "/" && filter !== "review" ? "page" : undefined}
            data-tooltip={navTip(t("Your meetings", "您的会议"))}
            className={
              (route === "/" && filter !== "review") || route.startsWith("/meetings")
                ? "active"
                : ""
            }
            onClick={() => { setFilter("all"); setMobileNav(false); }}
          >
            <Icon glyph={FolderOpen} size="navigation" />
            <span className="nav-text">{t("Your meetings", "您的会议")}</span><span className="nav-count">{meetings.length}</span>
          </a>
          <Button
            data-tooltip={navTip(t("Needs review", "待审阅"))}
            className={route === "/" && filter === "review" ? "active" : ""}
            onClick={() => {
              setFilter("review");
              navigate("/");
              setMobileNav(false);
            }}
          >
            <Icon glyph={Clock} size="navigation" />
            <span className="nav-text">{t("Needs review", "待审阅")}</span>
            <span className="nav-count">{needsReviewCount}</span>
          </Button>
          <Button data-tooltip={navTip(t("New meeting", "新建会议"))} onClick={() => setNewOpen(true)}>
            <Icon glyph={Plus} size="navigation" />
            <span className="nav-text">{t("New meeting", "新建会议")}</span>
          </Button>
          <Button data-tooltip={navTip(t("Record meeting", "录音"))} onClick={() => { setRecorderOpen(true); setMobileNav(false); }}>
            <Icon glyph={Mic} size="navigation" />
            <span className="nav-text">{t("Record meeting", "录音")}</span>
          </Button>
          <label className="nav-file" data-tooltip={navTip(t("Restore backup", "恢复备份"))}>
            <Icon glyph={Upload} size="navigation" />
            <span className="nav-text">{t("Restore backup", "恢复备份")}</span>
            <input
              type="file"
              accept=".zip,.json"
              onChange={(e) => {
                void restore(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        </nav>
        <div className="sidebar-recent" role="region" aria-label={t("Recent meetings", "最近会议")}>
          <div className="sidebar-recent-heading">
            <p className="nav-label">{t("RECENT MEETINGS", "最近会议")}</p>
            {meetings.length > 4 && (
              <Button
                type="button"
                className="sidebar-recent-all"
                aria-label={t("View all meetings", "查看全部会议")}
                onClick={() => {
                  setFilter("all");
                  setSearch("");
                  setMobileNav(false);
                  navigate("/");
                }}
              >
                {t("View all", "查看全部")}
              </Button>
            )}
          </div>
          {meetings.length > 0 ? (
            <div className="sidebar-recent-list">
              {meetings.slice(0, 4).map((m) => {
                const status = workflow(m);
                return (
                  <a
                    key={m.id}
                    href={`#/meetings/${m.id}`}
                    className={current?.id === m.id ? "active" : ""}
                    aria-current={current?.id === m.id ? "page" : undefined}
                    data-tooltip={m.title}
                    onClick={() => setMobileNav(false)}
                  >
                    <span
                      className={`status-dot ${status.tone === "green" ? "is-ready" : status.tone === "sand" ? "is-warn" : ""}`}
                      aria-hidden="true"
                    />
                    <span className="sidebar-recent-content">
                      <span className="sidebar-recent-title">{m.title}</span>
                      <span className="sidebar-recent-status">{status.badge}</span>
                    </span>
                  </a>
                );
              })}
            </div>
          ) : (
            <p className="sidebar-empty-hint">
              {t("Created meetings appear here for quick switching.", "创建的会议将显示在此处，方便快速切换。")}
            </p>
          )}
        </div>
        <div className="sidebar-bottom">
          <a
            href="#/settings"
            onClick={() => setMobileNav(false)}
            aria-current={route === "/settings" ? "page" : undefined}
            data-tooltip={navTip(t("Settings & account", "设置与账户"))}
            className={route === "/settings" ? "active" : ""}
          >
            <Icon glyph={SettingsIcon} size="control" />
            <span className="nav-text">{t("Settings & account", "设置与账户")}</span>
          </a>
          <Button data-tooltip={navTip(t("How it works", "使用说明"))} onClick={() => setHelp(true)}>
            <Icon glyph={HelpCircle} size="control" />
            <span className="nav-text">{t("How it works", "使用说明")}</span>
          </Button>
          <div className="local-label" role="note" tabIndex={0} data-tooltip={t("Saved on this device · Local storage", "已保存在此设备 · 本地存储")}>
            <span className="status-dot" aria-hidden="true" />
            <Icon glyph={HardDrive} size="control" className="local-storage-icon" />
            <span className="nav-text">{t("Saved locally on this device", "已保存在此设备 · 本地存储")}</span>
          </div>
          {!embedded && <div id="pwa-sidebar-slot" />}
        </div>
      </aside>
      <div className="main-shell" inert={mobileNav}>
        <header className={`topbar ${topHidden ? "topbar-hidden" : ""}`}>
          <div className="breadcrumb">
            <Button
              ref={mobileMenuButton}
              className="icon-button mobile-menu"
              aria-controls="app-sidebar"
              aria-expanded={mobileNav}
              onClick={() => setMobileNav(true)}
              aria-label={t("Open navigation", "打开导航")}
            >
              <Icon glyph={Menu} size="heading" />
            </Button>
            <Button
              className="icon-button sidebar-toggle"
              onClick={toggleSidebar}
              aria-controls="app-sidebar"
              aria-expanded={!sidebarCollapsed}
              aria-label={
                sidebarCollapsed
                  ? t("Expand sidebar", "展开侧边栏")
                  : t("Collapse sidebar", "收起侧边栏")
              }
              data-tooltip={
                sidebarCollapsed
                  ? t("Expand sidebar", "展开侧边栏")
                  : t("Collapse sidebar", "收起侧边栏")
              }
            >
              {sidebarCollapsed ? <Icon glyph={PanelLeftOpen} size="transport" /> : <Icon glyph={PanelLeftClose} size="transport" />}
            </Button>
            <a className="breadcrumb-root" href="#/">
              {t("Workspace", "工作空间")}
            </a>
            <Icon glyph={ChevronRight} size="small" />
            <strong>
              {route === "/settings"
                ? t("Settings", "设置")
                : current?.title || t("Your meetings", "您的会议")}
            </strong>
            {route.startsWith("/meetings/") && current && (
              <Pill tone={workflow(current).tone}>
                {workflow(current).badge}
              </Pill>
            )}
          </div>
          <TopbarAccount t={t} />
          <ThemeToggle language={uiLanguage} />
          <PaletteMenu language={uiLanguage} onTabOnlyChange={showToast} />
          <LanguageMenu language={uiLanguage} label={t("Display language", "显示语言")} saving={languageSaving} onChange={language => {
            setLanguageSaving(true);
            void saveUiLanguagePreference(language).catch(() => setError(t("Wait for settings to finish saving, or check local storage.", "请等待设置保存完成，或检查本地存储。"))).finally(() => setLanguageSaving(false));
          }} />
          {!embedded && <span className="privacy-top" data-tooltip={t("Meetings are saved locally. AI requests use your selected provider.", "\u4f1a\u8bae\u4fdd\u5b58\u5728\u672c\u5730\u3002AI \u8bf7\u6c42\u4f7f\u7528\u60a8\u9009\u62e9\u7684\u670d\u52a1\u5546\u3002")}>
            <Icon glyph={ShieldCheck} size="compact" />
            {online
              ? t("Local data · Pomelo", "\u672c\u5730\u6570\u636e · Pomelo")
              : t("Browser reports offline · Local storage", "浏览器显示离线 · 本地存储")}
          </span>}
        </header>
        <main id="main-content" tabIndex={-1}>
          {error && (
            <div className="notice danger app-error" role="alert">
              <span><VisitorCreditMessage message={translateMessage(error, uiLanguage)} language={uiLanguage} /></span>
              <Button
                className="icon-button"
                onClick={() => setError("")}
                aria-label={t("Dismiss error", "关闭错误提示")}
              >
                <Icon glyph={X} size="status" />
              </Button>
            </div>
          )}
          {unavailableRecoveryId && (
            <AgentResponseRecovery key={unavailableRecoveryId} meetingId={unavailableRecoveryId} t={t} />
          )}
          {recoveryMeetingId && !unavailableRecoveryId && meetingRouteId !== recoveryMeetingId && (
            <div className="notice sand" role="alert">
              <a href={`#/meetings/${recoveryMeetingId}`}>
                {t("Unsaved review response", "\u5c1a\u672a\u4fdd\u5b58\u7684\u590d\u6838\u56de\u5e94")}
              </a>
            </div>
          )}
          <PwaStatus />
          {isLegacyPagesHost(location.hostname) && (
            <div className="notice sand" role="status">
              <span>
                {t("Meeting Memo has moved to memo.pomelostem.com and now uses Pomelo AI credit. Meetings saved here stay in this browser: open each meeting, export a meeting backup, then use Restore backup on the new site.", "Meeting Memo 已搬到 memo.pomelostem.com，并改用 Pomelo AI 积分。此处保存的会议仍在这个浏览器里：请打开每个会议导出会议备份，然后在新网站用“恢复备份”导入。")}
              </span>
              <a className="button secondary compact" href={NEW_HOME}>{t("Open the new site", "打开新网站")}</a>
            </div>
          )}
          {deletedWorkspace && (
            <div className="notice sand" role="status">
              <span>{t("This meeting was deleted in another tab. Copy any unsaved changes before leaving.", "此会议已在另一个标签页删除。离开前请复制未保存的更改。")}</span>
              <Button className="button secondary compact" onClick={() => {
                if (confirm(t("Discard the draft for this deleted meeting?", "放弃此已删除会议的草稿吗？"))) setCurrent(undefined);
              }}>
                {t("Discard draft", "放弃草稿")}
              </Button>
            </div>
          )}
          {route === "/settings" ? (
            <Settings />
          ) : route.startsWith("/join") ? (
            <JoinPage initialCode={route.match(/^\/join\/?(\d*)/)?.[1] ?? ""} onSaved={created} />
          ) : route.startsWith("/meetings/") ? (
            current && current.id === meetingRouteId ? (
              <MeetingWorkspace
                key={current.id}
                meeting={current}
                recoveryAtAppLevel={current.id === unavailableRecoveryId}
                deletedRemotely={deletedWorkspace}
                onUpdate={(m) => {
                  if (location.hash === `#/meetings/${m.id}`) setCurrent(m);
                  void refresh();
                }}
                onDelete={() => trackMeetingOperation(current.id, async () => {
                  if (hasPendingAgentReceipt()) throw new Error("Save or export the unsaved review response before deleting a meeting.");
                  if (isProcessing())
                    throw new Error("Finish processing first.");
                  await deleteMeeting(current.id);
                  await refresh();
                  navigate("/");
                })}
                onError={reportError}
              />
            ) : loading ? <LoadingPlaceholder kind="meeting" label={t("Opening your meeting...", "\u6b63\u5728\u6253\u5f00\u4f1a\u8bae...")} /> : (
              <div className="empty"><p>{t("Choose a meeting from your library.", "\u8bf7\u4ece\u4f1a\u8bae\u5e93\u4e2d\u9009\u62e9\u4f1a\u8bae\u3002")}</p><a href="#/">{t("Back to meetings", "\u8fd4\u56de\u4f1a\u8bae\u5217\u8868")}</a></div>
            )
          ) : (
            <>
              <section className="page-heading">
                <div>
                  <h1>
                    {t("Your meetings", "您的会议")}<span className="heading-dot">.</span>
                  </h1>
                  <p>{t("Manage recordings, transcripts and notes.", "管理录音、转录与会议笔记。")}</p>
                </div>
                <div className="page-heading-actions">
                  <Button className="button secondary" onClick={() => setRecorderOpen(true)}>
                    <Icon glyph={Mic} size="control" />
                    {t("Record meeting", "录音")}
                  </Button>
                  {hasMeetings && (
                    <Button
                      className="button primary"
                      onClick={() => setNewOpen(true)}
                    >
                      <Icon glyph={Plus} size="control" />
                      {t("New meeting", "新建会议")}
                    </Button>
                  )}
                </div>
              </section>
              {hasMeetings && (
              <section className="stats" aria-label={t("Library summary", "会议库摘要")}>
                <div>
                  <span className="stat-icon">
                    <Icon glyph={FolderOpen} size="navigation" />
                  </span>
                  <div>
                    <strong>
                      {meetings.length}
                    </strong>
                    <span>{t("Total meetings", "会议总数")}</span>
                  </div>
                </div>
                <div>
                  <span className="stat-icon sand">
                    <Icon glyph={BookOpen} size="navigation" />
                  </span>
                  <div>
                    <strong>{needsReviewCount}</strong>
                    <span>{t("Needs review", "待审阅")}</span>
                  </div>
                </div>
                <div>
                  <span className="stat-icon lavender">
                    <Icon glyph={CheckCircle2} size="navigation" />
                  </span>
                  <div>
                    <strong>{completedCount}</strong>
                    <span>{t("Completed notes", "已完成笔记")}</span>
                  </div>
                </div>
              </section>
              )}
              <section className="library">
                {hasMeetings && (
                <div className="section-title">
                  <h2>
                    {t("Meeting library", "会议库")} <span>{meetings.length}</span>
                  </h2>
                </div>
                )}
                {hasMeetings && (
                <div className="library-toolbar">
                  <div className="filter-row" role="group" aria-label={t("Filter meetings", "筛选会议")}>
                    {[
                      ["all", `${t("All", "全部")} (${meetings.length})`],
                      ["review", t("Needs review", "需要审阅")],
                      ["notes", t("With notes", "有笔记")],
                    ].map(([value, label]) => (
                      <Button
                        key={value}
                        className={filter === value ? "selected" : ""}
                        aria-pressed={filter === value}
                        onClick={() => setFilter(value)}
                      >
                        {label}
                      </Button>
                    ))}
                  </div>
                  <div className="library-controls">
                    <label className="search">
                      <Icon glyph={Search} size="inline" />
                      <input
                        aria-label={t("Search meetings", "搜索会议")}
                        placeholder={t("Search meetings", "搜索会议")}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                      />
                      {search && (
                        <Button
                          type="button"
                          className="icon-button search-clear"
                          aria-label={t("Clear search", "清除搜索")}
                          onClick={() => setSearch("")}
                        >
                          <Icon glyph={X} size="compact" />
                        </Button>
                      )}
                    </label>
                    <label className="sort-control">
                      <span>{t("Sort", "排序")}</span>
                      <select
                        aria-label={t("Sort meetings", "排序会议")}
                        value={sortBy}
                        onChange={(e) =>
                          setSortBy(e.target.value as "recent" | "date" | "title")
                        }
                      >
                        <option value="recent">{t("Recently updated", "最近更新")}</option>
                        <option value="date">{t("Meeting date", "会议日期")}</option>
                        <option value="title">{t("Title A–Z", "标题排序")}</option>
                      </select>
                    </label>
                  </div>
                </div>
                )}
                {loading ? (
                  <LoadingPlaceholder kind="library" label={t("Opening local library...", "\u6b63\u5728\u6253\u5f00\u672c\u5730\u4f1a\u8bae\u5e93...")} />
                ) : visible.length ? (
                  <Masonry className="meeting-grid">
                    {visible.map((m) => {
                      const status = workflow(m);
                      return (
                        <a
                          className="meeting-card"
                          href={`#/meetings/${m.id}`}
                          key={m.id}
                        >
                          <div className="card-top">
                            <span className="card-icon">
                              <Icon glyph={AudioLines} size="transport" />
                            </span>
                            <Pill tone={status.tone}>{status.badge}</Pill>
                          </div>
                          <h3>{m.title}</h3>
                          <p className="meeting-card-stage">
                            <strong>{status.stage}</strong>
                            {" · "}
                            {m.synthetic
                              ? t("Synthetic example · no recording", "模拟示例 · 无录音")
                              : `${m.date} · ${m.kind === "erp" ? t("ERP discovery", "ERP 需求讨论") : t("General meeting", "一般会议")}`}
                          </p>
                          <footer>
                            <span>
                              {m.segments.length} {t("passages", "段转录")} · {m.speakers.length} {t("speakers", "位说话人")}
                            </span>
                            <span className="card-cta">
                              {status.cta}
                              <Icon glyph={ArrowUpRight} size="compact" />
                            </span>
                          </footer>
                        </a>
                      );
                    })}
                  </Masonry>
                ) : (
                  <Empty
                    title={
                      search || filter !== "all"
                        ? t("No meetings match this view", "没有符合条件的会议")
                        : t("Your next good conversation starts here", "从这里开始您的下一次会议")
                    }
                  >
                    <p>
                      {search || filter !== "all"
                        ? t("Try another search or filter.", "请尝试其他搜索或筛选条件。")
                        : t("Import a recording or transcript to begin. Nothing is sent until you say so.", "导入录音或转录开始使用。未经您确认不会发送任何内容。")}
                    </p>
                    <Button
                      className="text-button"
                      onClick={() => setNewOpen(true)}
                    >
                      <Icon glyph={Plus} size="inline" />
                      {t("Create your first meeting", "创建第一个会议")}
                    </Button>
                  </Empty>
                )}
              </section>
              <section className="bottom-note">
                <div>
                  <span className="round-icon">
                    <Icon glyph={ShieldCheck} size="section" />
                  </span>
                  <div>
                    <strong>{t("A workspace that puts you in control.", "让您掌控自己的工作空间。")}</strong>
                    <p>
                      {canUseVisitorAi()
                        ? visitorMessage("shortRecording", uiLanguage)
                        : t("Saved locally. Sent to Pomelo AI only with your permission, billed to your company's AI credit.", "数据保存在本地，只在您同意后发送到 Pomelo AI，并从公司的 AI 积分扣费。")}
                    </p>
                  </div>
                </div>
                <Button className="text-button" onClick={() => setHelp(true)}>
                  {t("A quick tour", "快速了解")}
                  <Icon glyph={ArrowUpRight} size="inline" />
                </Button>
              </section>
              <footer className="page-footer">
                <span>{t("Made for more mindful meetings.", "让会议更加专注。")}</span>
                <span>
                  <Icon glyph={Leaf} size="tiny" />
                  {t("Less busywork. More clarity.", "减少繁琐工作，理清重点。")}
                </span>
              </footer>
            </>
          )}
        </main>
      </div>
      {showTop && !mobileNav && (
        <Button
          ref={backToTopRef}
          className="back-to-top"
          aria-label={t("Back to top", "返回顶部")}
          onClick={() =>
            scrollTo({
              top: 0,
              behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
                ? "auto"
                : "smooth",
            })
          }
        >
          <Icon glyph={ArrowUp} size="control" />
        </Button>
      )}
      {recorderOpen && (
        <Recorder
          onClose={() => {
            setRecorderOpen(false);
            setContinuingRecording(undefined);
          }}
          onSaved={created}
          continueSession={continuingRecording}
        />
      )}
      {!recorderOpen && unfinishedRecording && (
        <RecordingRecovery
          session={unfinishedRecording}
          onDone={() => setUnfinishedRecording(undefined)}
          onSaved={created}
          onContinue={() => {
            setContinuingRecording(unfinishedRecording);
            setUnfinishedRecording(undefined);
            setRecorderOpen(true);
          }}
        />
      )}
      {newOpen && (
        <NewMeeting
          onClose={() => setNewOpen(false)}
          onCreated={created}
          onError={reportError}
        />
      )}
      {help && (
        <HelpModal
          t={t}
          onClose={() => setHelp(false)}
          onExplore={async () => {
            try {
              await created(await saveMeeting(sampleMeeting()));
              setHelp(false);
            } catch {
              setError(t("Could not save the example.", "无法保存示例。"));
            }
          }}
        />
      )}
    </div>
  );
}
