import { wavFile } from "./helpers/synthetic-recording";
import { nextKeyboardControl } from "./helpers/keyboard";
import {paletteChoices} from "./helpers/appearance";
import {changeTopbarLanguage} from "./helpers/language";
import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const base = "/PWA-AI-Meeting-Memo-BYOK/";
const speakerIds = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
];
const firstSegmentId = "10000000-0000-4000-8000-000000000001";

function fixtureMeeting() {
  const now = "2026-11-05T00:00:00.000Z";
  const segment = (
    id: string,
    start: number | null,
    end: number | null,
    speakerIdsForSegment: string[],
    text: string,
  ) => ({
    id,
    revision: 1,
    start,
    end,
    speakerIds: speakerIdsForSegment,
    originalText: text,
    text,
    reviewed: false,
    parents: [],
  });
  return {
    schemaVersion: 1,
    version: 0,
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    title: "Imported speaker review fixture",
    date: "2026-11-05",
    timezone: "UTC",
    languages: "English",
    attendees: [],
    glossary: "",
    kind: "general",
    createdAt: now,
    updatedAt: now,
    revision: 1,
    synthetic: true,
    referenceVideo: null,
    speakers: [
      { id: speakerIds[0], name: "Speaker 1", confirmed: false, sourceLabels: ["fixture"] },
      { id: speakerIds[1], name: "Speaker 2", confirmed: false, sourceLabels: ["fixture"] },
    ],
    segments: [
      segment(firstSegmentId, 0.1, 0.7, [speakerIds[0]], "The first speaker opens the review with a longer sentence."),
      segment("10000000-0000-4000-8000-000000000002", 0.7, 1.4, [speakerIds[0]], "The opening turn continues with useful context."),
      segment("10000000-0000-4000-8000-000000000003", 1.4, 1.9, [speakerIds[1]], "The second speaker answers the question."),
      segment("10000000-0000-4000-8000-000000000004", 1.9, 2.2, [speakerIds[0], speakerIds[1]], "The two attributed speakers overlap briefly."),
      segment("10000000-0000-4000-8000-000000000005", null, null, [speakerIds[0]], "This passage has no trustworthy timing."),
    ],
    history: [],
    undo: [],
    memos: [
      {
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        createdAt: now,
        sourceRevision: 1,
        model: "fixture-model",
        items: [
          {
            id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
            type: "summary",
            text: "Human reviewed summary",
            ownerId: null,
            dueDate: null,
            dueOriginal: null,
            sources: [{ id: firstSegmentId, revision: 1 }],
            review: "accepted",
            reviewedRevision: 1,
          },
        ],
        originalItems: [
          {
            id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
            type: "summary",
            text: "Original generated summary",
            ownerId: null,
            dueDate: null,
            dueOriginal: null,
            sources: [{ id: firstSegmentId, revision: 1 }],
            review: "accepted",
            reviewedRevision: 1,
          },
        ],
      },
    ],
    jobs: [],
    audio: null,
    runs: [],
  };
}

function longFixtureMeeting() {
  const baseMeeting = fixtureMeeting();
  const longSegments = Array.from({ length: 120 }, (_, index) => {
    const start = 4 + index * 0.27;
    return {
      id: `30000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
      revision: 1,
      start,
      end: start + 0.2,
      speakerIds: [speakerIds[index % 2]],
      originalText: `Long caption ${index + 1}`,
      text: `Long caption ${index + 1}`,
      reviewed: false,
      parents: [],
    };
  });
  return { ...baseMeeting, segments: [...baseMeeting.segments, ...longSegments] };
}


async function isolateSyntheticDecoderEvents(page: Page) {
  // Synthetic play/pause drivers do not establish native codec support. Keep
  // native WAV rejection from overriding the explicit state events in tests
  // that exercise projection/colors; real decoding is verified separately.
  await page.addInitScript(() => {
    // UI fixture attachment consent is outside playback projection acceptance.
    // These fixtures do not claim native confirmation or audio decoder acceptance.
    window.confirm = () => true;
    Object.defineProperty(HTMLMediaElement.prototype, "error", { configurable: true, get: () => null });
    for (const type of ["error", "playing", "canplay", "waiting", "pause", "ended"]) {
      document.addEventListener(type, event => {
        if (event.isTrusted && event.target instanceof HTMLMediaElement) event.stopImmediatePropagation();
      }, true);
    }
  });
}

async function createFixture(
  page: Page,
  audioName = "speaker-review.wav",
  meeting = fixtureMeeting(),
  nativeClock = false,
) {
  if (!nativeClock) await isolateSyntheticDecoderEvents(page);
  await page.addInitScript(() => {
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      Object.defineProperty(this, "paused", { configurable: true, value: false });
      Object.defineProperty(this, "ended", { configurable: true, value: false });
      this.dataset.testPlaying = "true";
      this.dataset.testPaused = "false";
      this.dispatchEvent(new Event("play"));
      return Promise.resolve();
    };
    HTMLMediaElement.prototype.pause = function (this: HTMLMediaElement) {
      Object.defineProperty(this, "paused", { configurable: true, value: true });
      this.dataset.testPlaying = "false";
      this.dataset.testPaused = "true";
      this.dispatchEvent(new Event("pause"));
    };
  });
  await page.goto(base);
  await page.locator("main").getByRole("button", { name: /^(New meeting|Create your first meeting)$/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Meeting title", { exact: true }).fill("Speaker UI fixture");
  await dialog.getByText("Start from a transcript instead").click();
  await dialog.getByLabel("Transcript", { exact: true }).fill(JSON.stringify(meeting));
  await dialog.getByRole("button", { name: "Create meeting", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Speaker UI fixture", exact: true })).toBeVisible();
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByLabel("Attach audio", { exact: true }).setInputFiles({
    name: audioName,
    mimeType: audioName.endsWith(".mp3") ? "audio/mpeg" : "audio/wav",
    buffer: wavFile(),
  });
  await expect(page.locator(".recording-info")).toContainText(audioName);
  await expect(page.locator("audio")).toHaveAttribute("src", /^blob:/);
  if (!nativeClock) await page.locator("audio").evaluate((element) => {
    // UI fixtures already synthesize play/pause. Keep their seek position owned
    // by the fixture too; native decoder events must not rewind synthetic state.
    let position = 0;
    Object.defineProperty(element, "currentTime", {configurable: true, get: () => position, set: value => {position = value;}});
  });
  await page.locator("audio").evaluate((element) => {
    try {
      Object.defineProperty(element, "duration", {
        configurable: true,
        value: 40,
      });
    } catch {
      // WebKit may expose a non-configurable media duration; the UI still gets
      // its real-time events below and the assertion remains bounded.
    }
    element.dispatchEvent(new Event("loadedmetadata", { bubbles: true }));
  });
  await page.getByRole("tab", { name: /Speakers/ }).click();
  await page.getByRole("button", { name: "Edit speakers", exact: true }).click();
  await expect(page.locator(".speaker-queue-item")).toHaveCount(meeting.speakers.filter((speaker) => !speaker.confirmed).length);
  await expect(page.locator(".speaker-review-card")).toHaveCount(1);
}

async function storedMeeting(page: Page) {
  return page.evaluate(
    () =>
      new Promise<unknown>((resolve, reject) => {
        const request = indexedDB.open("meeting-memo-byok-v1");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const read = db.transaction("meetings", "readonly").objectStore("meetings").getAll();
          read.onerror = () => reject(read.error);
          read.onsuccess = () => {
            db.close();
            resolve(read.result.at(-1));
          };
        };
      }),
  );
}

async function seedMemoFixture(page: Page, memo = fixtureMeeting().memos[0]) {
  await page.evaluate(
    (value) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("meeting-memo-byok-v1");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction("meetings", "readwrite");
          const store = tx.objectStore("meetings");
          const read = store.getAll();
          read.onerror = () => reject(read.error);
          read.onsuccess = () => {
            const meeting = read.result.at(-1);
            if (!meeting) {
              reject(new Error("fixture meeting was not saved"));
              return;
            }
            meeting.memos = [value];
            store.put(meeting);
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    memo,
  );
}

function sourceSnapshot(meeting: unknown) {
  const value = meeting as Record<string, unknown> | undefined;
  return JSON.stringify({
    speakers: value?.speakers,
    segments: value?.segments,
    history: value?.history,
    runs: value?.runs,
    memos: value?.memos,
  });
}

function parseRange(text: string | null) {
  const values = [...(text || "").matchAll(/(\d+):(\d{2})/g)].map((match) => Number(match[1]) * 60 + Number(match[2]));
  return { start: values[0] ?? 0, end: values[1] ?? 0 };
}

for (const viewport of [
  {name:"desktop",width:1440,height:900,language:"en"},
  {name:"portrait",width:390,height:844,language:"zh-CN"},
  {name:"landscape",width:844,height:390,language:"en"},
]) test(`large roster relevant labels preserve paused overlap and unknown attribution on ${viewport.name}`,async({page,context},info)=>{
  await context.route("https://**/*",route=>route.abort());
  await page.addInitScript(()=>{HTMLElement.prototype.requestFullscreen=()=>Promise.reject(new Error("Synthetic in-page view"));});
  const fixture=fixtureMeeting();
  fixture.speakers.push(...Array.from({length:98},(_,index)=>({id:crypto.randomUUID(),name:`Part ${index+3} label`,confirmed:index===96,sourceLabels:["synthetic-part-label"]})));
  fixture.segments[0]={...fixture.segments[0],start:0,end:10,speakerIds:[fixture.speakers[98].id]};
  fixture.segments[1]={...fixture.segments[1],start:0,end:10,speakerIds:[fixture.speakers[99].id]};
  fixture.segments[2]={...fixture.segments[2],start:2,end:8,speakerIds:[]};
  fixture.segments[3]={...fixture.segments[3],start:20,end:25,speakerIds:[]};
  await createFixture(page,"large-roster.wav",fixture);
  const before=sourceSnapshot(await storedMeeting(page));
  await page.setViewportSize(viewport);
  if(viewport.language==="zh-CN") await changeTopbarLanguage(page, "zh-CN");
  const zh=viewport.language==="zh-CN";
  const setPosition=async(position:number)=>page.locator("audio").evaluate((element,position)=>{(element as HTMLMediaElement).currentTime=position;element.dispatchEvent(new Event("seeked"));},position);
  await setPosition(3);
  await page.getByRole("button",{name:zh ? "沉浸式播放" : "Immersive playback",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:zh ? "沉浸式播放" : "Immersive playback"});
  // Narrow viewports now start with the transcript closed; close it only if it is open.
  const closeTranscript=dialog.getByRole("button",{name:zh ? "关闭转录" : "Close transcript",exact:true});
  if(viewport.width<600 && await closeTranscript.count()) await closeTranscript.click();
  await dialog.getByRole("button",{name:zh ? "查看标签" : "View labels",exact:true}).click();
  const relevant=dialog.getByRole("button",{name:zh ? "仅显示相关标签" : "Relevant labels only",exact:true});
  await expect(relevant).toBeVisible({timeout:3000});await relevant.focus();await page.keyboard.press("Space");
  await expect(relevant).toHaveAttribute("aria-pressed","true");await expect(relevant).toBeFocused();
  const roster=dialog.locator(".immersive-roster");const people=roster.locator(".immersive-person");
  await expect(people).toHaveCount(3);await expect(people.filter({hasText:fixture.speakers[98].name})).toContainText(zh ? "姓名已确认" : "Name confirmed");
  await expect(people.filter({hasText:fixture.speakers[99].name})).toContainText(zh ? "未确认" : "Unconfirmed");
  await expect(people.filter({hasText:zh ? "未知说话人" : "Unknown speaker"})).toHaveCount(1);
  for(const name of [fixture.speakers[98].name,fixture.speakers[99].name,zh ? "未知说话人" : "Unknown speaker"]) {
    const row=people.filter({hasText:name});await row.locator("strong").scrollIntoViewIfNeeded();await expect(row.locator("strong")).toBeInViewport();
  }
  await page.screenshot({path:info.outputPath("relevant-roster.png")});
  const captions=dialog.locator(".immersive-caption-content");await captions.scrollIntoViewIfNeeded();
  await expect(captions).toBeInViewport();expect(await captions.evaluate(element=>element.clientHeight)).toBeGreaterThan(0);
  await page.screenshot({path:info.outputPath("relevant-caption.png")});await relevant.focus();
  await expect(roster.locator('[data-active="true"]')).toHaveCount(0);await expect(roster.locator('[data-position="true"]')).toHaveCount(3);
  await page.locator("audio").evaluate(async element=>{await (element as HTMLMediaElement).play();element.dispatchEvent(new Event("playing"));});
  await expect(roster.locator('[data-active="true"]')).toHaveCount(3);
  await page.locator("audio").evaluate(element=>(element as HTMLMediaElement).pause());
  await expect(roster.locator('[data-active="true"]')).toHaveCount(0);await expect(relevant).toBeFocused();
  await relevant.click();await expect(people).toHaveCount(101);
  const scroll=await roster.evaluate(element=>{element.scrollTop=element.scrollHeight/2;return element.scrollTop;});
  await setPosition(4);expect(await roster.evaluate(element=>element.scrollTop)).toBeCloseTo(scroll,0);
  await relevant.click();await setPosition(12);
  await expect(people).toHaveCount(2);await expect(roster.locator('[data-context="true"]')).toHaveCount(2);await expect(roster.locator('[data-active="true"]')).toHaveCount(0);
  await expect(people.first()).toContainText(zh ? "当前没有归属发言" : "not current speech");
  await setPosition(22);await expect(people).toHaveCount(1);await expect(people).toContainText(zh ? "未知说话人" : "Unknown speaker");
  expect(await dialog.evaluate(element=>element.scrollWidth<=element.clientWidth+1)).toBe(true);
  await dialog.getByRole("button",{name:zh ? "退出沉浸模式" : "Exit immersive",exact:true}).click();
  expect(sourceSnapshot(await storedMeeting(page))).toEqual(before);
});

test("relevant roster never invents position attribution from untimed-only evidence",async({page})=>{
  await page.addInitScript(()=>{HTMLElement.prototype.requestFullscreen=()=>Promise.reject(new Error("Synthetic fallback"));});
  const fixture=fixtureMeeting();fixture.segments=fixture.segments.map(source=>({...source,start:null,end:null}));
  await createFixture(page,"untimed-roster.wav",fixture);
  await page.getByRole("button",{name:"Immersive playback",exact:true}).click();const dialog=page.getByRole("dialog",{name:"Immersive playback"});
  await dialog.getByRole("button",{name:"View labels",exact:true}).click();await dialog.getByRole("button",{name:"Relevant labels only",exact:true}).click();
  await expect(dialog.locator(".immersive-roster .immersive-person")).toHaveCount(0);
  await expect(dialog.locator(".immersive-roster")).toContainText("No attributed speech or retained context here.");
  await dialog.getByRole("button",{name:"Relevant labels only",exact:true}).click();await expect(dialog.locator(".immersive-roster .immersive-person")).toHaveCount(2);
});

test("speaker review offers long samples and explicit overlap/gap activity", async ({ page }) => {
  await createFixture(page);
  await expect(page.getByRole("button", { name: "Sample 1", exact: true }).first()).toBeEnabled();
  await expect(page.getByLabel("Sample length", { exact: true })).toHaveValue("20");
  const beforeListening = sourceSnapshot(await storedMeeting(page));
  const firstRange = parseRange(await page.locator(".speaker-sample-range").first().textContent());
  expect(firstRange.end - firstRange.start).toBeGreaterThanOrEqual(19);
  await page.getByLabel("Sample length", { exact: true }).selectOption("30");
  const longRange = parseRange(await page.locator(".speaker-sample-range").first().textContent());
  expect(longRange.end - longRange.start).toBeGreaterThanOrEqual(29);
  await expect(page.getByText(/Range includes surrounding context; it may contain other voices/).first()).toBeVisible();
  const audio = page.locator("audio");
  await page.getByRole("button", { name: "Sample 1", exact: true }).first().click();
  await expect(audio).toHaveAttribute("data-test-playing", "true");
  await audio.evaluate((element) => {
    const media = element as HTMLMediaElement;
    media.currentTime = 30.2;
    media.dispatchEvent(new Event("timeupdate", { bubbles: true }));
  });
  await expect(audio).toHaveAttribute("data-test-paused", "true");
  expect(sourceSnapshot(await storedMeeting(page))).toBe(beforeListening);
  await audio.evaluate((element) => {
    const media = element as HTMLMediaElement;
    media.currentTime = 2;
    media.dispatchEvent(new Event("timeupdate", { bubbles: true }));
  });
  await expect(page.locator('.speaker-stage-card[data-speaker-active="true"]')).toHaveCount(0);
  await expect(page.getByText("At playback position: Speaker 1 + Speaker 2", { exact: true })).toBeVisible();
  await audio.evaluate((element) => {
    const media = element as HTMLMediaElement;
    media.currentTime = 2.6;
    media.dispatchEvent(new Event("timeupdate", { bubbles: true }));
  });
  await expect(page.locator('.speaker-stage-card[data-speaker-active="true"]')).toHaveCount(0);
  await expect(page.getByText("No attributed speaker at this position", { exact: true })).toBeVisible();
  await expect(page.getByText(/Some passages have no time/)).toBeVisible();
});

test("playback mode keeps speaker, caption, and transcript state on one audio clock", async ({ page }, testInfo) => {
  await createFixture(page);
  await page.getByRole("button", { name: "Playback mode", exact: true }).click();
  const audio = page.locator("audio");
  const playback = page.locator(".playback-mode");
  await expect(playback).toBeVisible();
  const caption = playback.locator(".chat-text").first();
  const normalCaptionSize = await caption.evaluate((element) =>
    Number.parseFloat(getComputedStyle(element).fontSize),
  );
  await page.getByLabel("Caption size", { exact: true }).selectOption("large");
  await expect.poll(() => caption.evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThan(normalCaptionSize);
  const largeCaptionSize = await caption.evaluate((element) =>
    Number.parseFloat(getComputedStyle(element).fontSize),
  );
  await page.getByLabel("Caption size", { exact: true }).selectOption("xlarge");
  await expect.poll(() => caption.evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThan(largeCaptionSize);
  await page.getByLabel("Caption size", { exact: true }).selectOption("normal");
  const speed = page.getByLabel("Playback speed", { exact: true });
  await speed.selectOption("1.5");
  await expect(speed).toHaveValue("1.5");
  const seekControl = page.getByLabel("Playback position", { exact: true });
  await seekControl.press("Home");
  for (let index = 0; index < 16; index++) await seekControl.press("ArrowRight");
  await expect.poll(() => audio.evaluate((element) => (element as HTMLMediaElement).currentTime)).toBeCloseTo(1.6, 2);
  await audio.evaluate((element) => {
    const media = element as HTMLMediaElement;
    media.currentTime = 0.2;
    media.dispatchEvent(new Event("timeupdate", { bubbles: true }));
  });
  await expect(playback.locator('[data-speaker-hero="true"]')).toHaveCount(1);
  await expect(playback.locator('.playback-caption-row.is-active')).toHaveCount(1);
  await expect(playback.locator('[data-speaker-active="true"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Play audio", exact: true }).click();
  if (await audio.evaluate((element) => Boolean((element as HTMLMediaElement).error))) {
    testInfo.annotations.push({
      type: "unsupported",
      description: "WebKit on Windows rejected the synthetic WAV fixture; playback UI exposed the media error.",
    });
    await expect(page.getByText("This browser cannot play the recording. The provider may still support it; verify before sending.", { exact: true })).toBeVisible();
    return;
  }
  await expect(playback.locator('[data-playback-status="playing"]')).toBeVisible();
  await expect(playback.locator('[data-speaker-active="true"]')).toHaveCount(1);
  await expect(playback.getByText("Playing", { exact: true })).toBeVisible();
  await audio.evaluate((element) => {
    const media = element as HTMLMediaElement;
    media.currentTime = 2;
    media.dispatchEvent(new Event("timeupdate", { bubbles: true }));
  });
  await expect(playback.locator('[data-speaker-active="true"]')).toHaveCount(2);
  await expect(playback.locator('[data-speaker-hero="true"]')).toHaveCount(2);
  await audio.evaluate((element) => {
    const media = element as HTMLMediaElement;
    media.currentTime = 2.6;
    media.dispatchEvent(new Event("timeupdate", { bubbles: true }));
  });
  await expect(playback.locator('[data-speaker-active="true"]')).toHaveCount(0);
  await expect(playback.locator('[data-speaker-hero="true"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Pause audio", exact: true }).click();
  await expect(playback.getByText("Paused", { exact: true })).toBeVisible();
  await audio.evaluate((element) => {
    const media = element as HTMLMediaElement;
    media.currentTime = 1.5;
    media.dispatchEvent(new Event("timeupdate", { bubbles: true }));
  });
  await expect(playback.locator('[data-speaker-hero="true"]')).toHaveCount(1);
  await expect(playback.locator('[data-speaker-active="true"]')).toHaveCount(0);
});

test("group chat keeps a persistent speaker stage above chronological bubbles", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await createFixture(page);
  await page.getByRole("button", { name: "Playback mode", exact: true }).click();
  const playback = page.locator(".playback-mode");
  const stage = playback.locator(".playback-stage");
  const transcript = playback.locator(".playback-transcript-panel");
  await expect(stage).toBeVisible();
  await expect(transcript).toBeVisible();
  const desktopStage = await stage.boundingBox();
  const desktopTranscript = await transcript.boundingBox();
  expect(desktopStage).not.toBeNull();
  expect(desktopTranscript).not.toBeNull();
  expect(desktopTranscript!.y).toBeGreaterThanOrEqual(desktopStage!.y + desktopStage!.height);
  expect(Math.abs(desktopTranscript!.x - desktopStage!.x)).toBeLessThanOrEqual(1);
  const bubbles = playback.locator(".playback-caption-row");
  await expect(playback.locator(".playback-turn").first().locator(".chat-speaker-name")).toHaveText("Speaker 1");
  await expect(playback.locator(".playback-turn").first().locator(".chat-avatars")).toBeVisible();
  const leftEdges = await bubbles.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().left));
  expect(Math.max(...leftEdges) - Math.min(...leftEdges)).toBeLessThanOrEqual(1);
  await stage.evaluate((element) => element.scrollIntoView({ block: "start" }));
  await page.screenshot({ path: `test-results/group-chat-desktop-${test.info().project.name}.png` });

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const mobileStage = await stage.boundingBox();
    const mobileTranscript = await transcript.boundingBox();
    expect(mobileStage).not.toBeNull();
    expect(mobileTranscript).not.toBeNull();
    expect(mobileStage!.x + mobileStage!.width).toBeLessThanOrEqual(width);
    expect(mobileTranscript!.x + mobileTranscript!.width).toBeLessThanOrEqual(width);
    expect(mobileTranscript!.y).toBeGreaterThanOrEqual(mobileStage!.y + mobileStage!.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const headerLayout = await playback.locator(".playback-transcript-head").evaluate((header) => {
      const bounds = header.getBoundingClientRect();
      const children = [...header.children].map((element) => element.getBoundingClientRect());
      return {
        fits: header.scrollWidth <= header.clientWidth + 1 && children.every((box) => box.left >= bounds.left - 1 && box.right <= bounds.right + 1),
        separated: children.every((box, index) => children.slice(index + 1).every((other) => box.bottom <= other.top + 1 || other.bottom <= box.top + 1 || box.right <= other.left + 1 || other.right <= box.left + 1)),
      };
    });
    expect(headerLayout).toEqual({ fits: true, separated: true });
    await playback.locator(".playback-transcript-head").evaluate((element) => element.scrollIntoView({ block: "center" }));
    await playback.locator(".playback-transcript-head").screenshot({ path: `test-results/transcript-header-${width}-${test.info().project.name}.png` });
  }
  await page.screenshot({ path: `test-results/group-chat-mobile-${test.info().project.name}.png` });
});

test("current captions show timed attribution without inventing activity in pauses or gaps", async ({ page }) => {
  await isolateSyntheticDecoderEvents(page);
  const meeting = fixtureMeeting();
  const baseSegment = meeting.segments[0];
  meeting.segments = [
    { ...baseSegment, id: firstSegmentId, start: 0.1, end: 0.4, text: "世界", originalText: "世界" },
    { ...baseSegment, id: "90000000-0000-4000-8000-000000000002", start: 0.4, end: 0.7, text: "灾难", originalText: "灾难" },
    { ...baseSegment, id: "90000000-0000-4000-8000-000000000003", start: 0.7, end: 1, text: "。", originalText: "。" },
    { ...baseSegment, id: "90000000-0000-4000-8000-000000000004", start: 0.55, end: 0.65, speakerIds: [speakerIds[1]], text: "Other voice", originalText: "Other voice" },
    { ...baseSegment, id: "90000000-0000-4000-8000-000000000006", start: 0.57, end: 0.64, speakerIds: [], text: "Unknown voice", originalText: "Unknown voice" },
    { ...baseSegment, id: "90000000-0000-4000-8000-000000000005", start: null, end: null, text: "Untimed source", originalText: "Untimed source" },
  ];
  await createFixture(page, "speaker-review.wav", meeting);
  await page.getByRole("button", { name: "Playback mode", exact: true }).click();
  const stage = page.locator(".playback-stage");
  const audio = page.locator("audio");
  const setTime = (time: number) => audio.evaluate((element, next) => {
    const media = element as HTMLMediaElement;
    media.currentTime = next;
    media.dispatchEvent(new Event("seeked"));
  }, time);
  await setTime(0.6);
  await expect(stage.getByRole("region", { name: "Current captions" })).toContainText("世界灾难");
  await expect(stage.getByRole("region", { name: "Current captions" })).toContainText("Other voice");
  await expect(stage.getByRole("region", { name: "Attribution at playback position" })).toContainText("Unknown speaker");
  await expect(stage.locator('[data-speaker-hero="true"]')).toHaveCount(2);
  await expect(stage.locator('[data-speaker-active="true"]')).toHaveCount(0);
  await expect(stage.locator('[data-fragment-active="true"]')).toHaveCount(3);
  await audio.evaluate((element) => element.addEventListener("playing", (event) => {
    if (event.isTrusted) event.stopImmediatePropagation();
  }, true));
  await page.getByRole("button", { name: "Play audio", exact: true }).click();
  await expect(stage.locator('[data-speaker-active="true"]')).toHaveCount(2);
  await audio.dispatchEvent("waiting");
  await expect(stage.locator('[data-playback-status="buffering"]')).toBeVisible();
  await expect(stage.locator('[data-speaker-active="true"]')).toHaveCount(0);
  await audio.dispatchEvent("playing");
  await setTime(2);
  await expect(stage.getByText("No timed caption at this position.")).toBeVisible();
  await expect(stage.getByRole("region", { name: "Current captions" })).toBeEmpty();
  await page.locator(".playback-untimed summary").click();
  await expect(page.locator(".playback-untimed")).toContainText("Untimed source");
  const positions = await page.evaluate(() => [".playback-stage", ".playback-transcript-panel", ".playback-roster"].map(selector => document.querySelector(selector)!.getBoundingClientRect().top));
  expect(positions[0]).toBeLessThan(positions[1]);
  expect(positions[1]).toBeLessThan(positions[2]);
  await expect(page.getByLabel("Caption size")).toBeVisible();
});

test("group chat preserves all identities, untimed evidence and reduced motion", async ({ page }) => {
  const meeting = fixtureMeeting();
  for (let index = 3; index <= 6; index++) meeting.speakers.push({
    ...meeting.speakers[0], id: `00000000-0000-4000-8000-00000000000${index}`, name: `Speaker ${index}`,
  });
  meeting.segments.push({ ...meeting.segments[0], id: "00000000-0000-4000-8000-000000000009", start: null, end: null, text: "Untimed evidence stays available" });
  await createFixture(page, "group-chat.wav", meeting);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "Playback mode", exact: true }).click();
  await expect(page.locator(".playback-speaker")).toHaveCount(6);
  await expect(page.locator(".live-caption")).toHaveCount(0);
  await page.locator(".playback-untimed summary").click();
  await expect(page.locator(".playback-untimed")).toContainText("Untimed evidence stays available");
  await expect(page.locator(".playback-untimed [data-caption-id]")).toHaveCount(0);
  const bubble = page.locator(".playback-caption-row").first();
  expect(await bubble.evaluate((element) => getComputedStyle(element).transitionDuration)).toBe("0s");
  await bubble.click();
  await expect(page.locator(".playback-caption-row.is-active [data-fragment-active=true]")).not.toHaveCount(0);
  const list = page.locator(".playback-transcript-list");
  await list.hover();
  await page.mouse.wheel(0, 120);
  await expect(page.getByRole("button", { name: "Follow playback", exact: true })).toBeVisible();
});

test("speaker changes refresh without timeupdate and short word gaps retain inactive context", async ({ page }) => {
  const meeting = fixtureMeeting();
  meeting.segments[1].start = 0.85;
  await createFixture(page, "speaker-review.wav", meeting);
  await page.getByRole("button", { name: "Playback mode", exact: true }).click();
  const stage = page.locator(".playback-stage");
  const title = stage.locator("h3");
  await expect(title).toHaveText("Speaker & captions");
  // Remove event delivery and control only the media read value. This proves
  // the foreground sampler reads currentTime instead of predicting elapsed time.
  await page.locator("audio").evaluate((element) => {
    element.addEventListener("timeupdate", (event) => event.stopImmediatePropagation(), true);
    // This fixture already simulates play/pause. Isolate its clock contract
    // from Windows WebKit's unsupported WAV decoder; native audio is probed separately.
    Object.defineProperty(element, "error", { configurable: true, value: null });
    element.addEventListener("error", (event) => event.stopImmediatePropagation(), true);
    Object.defineProperty(element, "currentTime", { configurable: true, value: 0.2 });
  });
  await page.getByRole("button", { name: "Play audio", exact: true }).click();
  await expect(stage.locator('[data-speaker-hero="true"] strong')).toHaveText("Speaker 1");
  const setTime = async (value: number) => page.locator("audio").evaluate((element, position) => {
    Object.defineProperty(element, "currentTime", { configurable: true, value: position });
  }, value);
  const hero = stage.locator('[data-speaker-hero="true"]');
  await hero.evaluate((element) => element.setAttribute("data-retained-node", "yes"));
  for (const time of [0.7, 0.75, 0.84]) {
    await setTime(time);
    await expect(stage.locator('[data-fragment-active="true"]')).toHaveCount(0);
    await expect(hero).toHaveAttribute("data-retained-node", "yes");
    await expect(hero.locator("strong")).toHaveText("Speaker 1");
    await expect(hero.getByText("Speaking", { exact: true })).toBeHidden();
    await expect(stage.locator(".playback-gap")).toBeHidden();
    const contextHint = stage.locator(".playback-context-only");
    await expect(contextHint).toHaveText("Caption context during a word pause");
    expect(await contextHint.evaluate((element) => element.getBoundingClientRect().width)).toBe(1);
  }
  await expect(stage.locator(".playback-current-caption-name")).toHaveCount(0);
  await expect(stage.locator('[data-speaker-active="true"]')).toHaveCount(0);
  await expect(page.locator(".playback-caption-row.is-active")).toHaveCount(0);
  await expect(page.locator(".playback-roster .playback-speaker")).toHaveCount(2);

  await setTime(1.5);
  await expect(stage.locator('[data-speaker-hero="true"] strong')).toHaveText("Speaker 2");
  await expect(page.locator(".playback-caption-row.is-active .chat-text")).toContainText("The second speaker");
  await expect(page.locator(".playback-caption-row.is-active")).toHaveCount(1);
  await setTime(2);
  await expect(stage.locator('[data-speaker-hero="true"]')).toHaveCount(2);
  await setTime(3);
  await expect(stage.locator('[data-speaker-hero="true"]')).toHaveCount(0);
  await expect(title).toHaveText("Speaker & captions");
  await page.getByRole("button", { name: "Pause audio", exact: true }).click();
  await setTime(0.2);
  // No sampling while paused, and no stale clock extrapolation.
  await page.waitForTimeout(150);
  await expect(stage.locator('[data-speaker-hero="true"]')).toHaveCount(0);
  await page.locator("audio").dispatchEvent("seeked");
  await expect(stage.locator('[data-speaker-hero="true"] strong')).toHaveText("Speaker 1");
  await expect(stage.locator('[data-speaker-active="true"]')).toHaveCount(0);
  await expect(title).toHaveText("Speaker & captions");
  await page.getByRole("button", { name: "Play audio", exact: true }).click();
  await page.locator("audio").dispatchEvent("waiting");
  await setTime(1.5);
  await page.waitForTimeout(150);
  await expect(stage.locator('[data-playback-status="buffering"]')).toBeVisible();
  await expect(stage.locator('[data-speaker-active="true"]')).toHaveCount(0);
  await page.locator("audio").dispatchEvent("playing");
  await expect(stage.locator('[data-speaker-hero="true"] strong')).toHaveText("Speaker 2");
});

test("same-speaker avatar survives a short pause across a caption length boundary", async ({ page }) => {
  const meeting = fixtureMeeting();
  meeting.segments[0].text = "A complete thought can continue into the next caption without changing who is speaking. ".repeat(3).slice(0, 219);
  meeting.segments[0].originalText = meeting.segments[0].text;
  meeting.segments[1].start = 0.8;
  await createFixture(page, "speaker-review.wav", meeting);
  const before = sourceSnapshot(await storedMeeting(page));
  await page.getByRole("button", { name: "Playback mode", exact: true }).click();
  const stage = page.locator(".playback-stage");
  const hero = stage.locator('[data-speaker-hero="true"]');
  const seek = async (time: number) => page.locator("audio").evaluate((element, value) => {
    (element as HTMLMediaElement).currentTime = value;
    element.dispatchEvent(new Event("seeked"));
  }, time);
  await seek(0.6);
  await expect(hero.locator("strong")).toHaveText("Speaker 1");
  await hero.evaluate((element) => element.setAttribute("data-retained-node", "yes"));
  await seek(0.75);
  await expect(hero).toHaveAttribute("data-retained-node", "yes");
  await expect(hero.locator("strong")).toHaveText("Speaker 1");
  await expect(stage.locator('[data-fragment-active="true"]')).toHaveCount(0);
  await expect(stage.locator('[data-speaker-active="true"]')).toHaveCount(0);
  if (process.env.PLAYBACK_UX_SCREENSHOTS === "1") {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await stage.scrollIntoViewIfNeeded();
      await page.screenshot({ path: test.info().outputPath(`avatar-gap-${width}.png`) });
    }
  }
  await seek(0.9);
  await expect(hero).toHaveAttribute("data-retained-node", "yes");
  await seek(3);
  await expect(hero).toHaveCount(0);
  expect(sourceSnapshot(await storedMeeting(page))).toEqual(before);
});

test("caption identities stay distinct and readable with chunk labels and long confirmed names", async ({ page }) => {
  const meeting = fixtureMeeting();
  meeting.speakers[0].name = "Speaker 1 (part 1)";
  meeting.speakers[1].name = "Speaker 1 (part 2)";
  meeting.segments[1].start = 0.85;
  meeting.segments.push({ ...meeting.segments[0], id: "90000000-0000-4000-8000-000000000007", start: 3, end: 3.5, speakerIds: [], text: "Unattributed speech", originalText: "Unattributed speech" });
  await createFixture(page, "speaker-review.wav", meeting);
  await page.getByRole("button", { name: "Playback mode", exact: true }).click();
  const stage = page.locator(".playback-stage");
  const seek = async (time: number) => {
    await page.locator("audio").evaluate((element, value) => {
      (element as HTMLMediaElement).currentTime = value;
      element.dispatchEvent(new Event("seeked"));
    }, time);
  };
  await seek(0.2);
  await expect(stage.locator('[data-speaker-hero] strong')).toHaveText("Speaker 1 (part 1)");
  await seek(1.5);
  await expect(stage.locator('[data-speaker-hero] strong')).toHaveText("Speaker 1 (part 2)");
  await seek(2);
  await expect(stage.locator('[data-speaker-hero] strong')).toHaveText(["Speaker 1 (part 1)", "Speaker 1 (part 2)"]);
  await expect(stage.locator(".playback-current-caption-name")).toHaveText("Speaker 1 (part 1) + Speaker 1 (part 2)");
  await seek(3.2);
  await expect(stage.locator('[data-speaker-hero]')).toHaveCount(0);
  await expect(stage.getByRole("region", { name: "Attribution at playback position" })).toContainText("Unknown speaker");
  await expect(stage.getByRole("region", { name: "Current captions" })).toHaveText("Unattributed speech");
  await page.getByRole("button", { name: "Edit speakers", exact: true }).click();
  const longName = "A confirmed speaker with a deliberately long name for narrow screens";
  await page.getByLabel("Name for speaker 1", { exact: true }).fill(longName);
  await page.getByRole("button", { name: "Confirm name", exact: true }).click();
  await expect(page.getByLabel("Name for speaker 2", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Playback mode", exact: true }).click();
  await seek(0.75);
  await expect(stage.locator('[data-speaker-hero] strong')).toHaveText(longName);
  await expect(stage.getByText("Name confirmed", { exact: true })).toBeVisible();
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await stage.scrollIntoViewIfNeeded();
    const sizes = await stage.evaluate((element) => ({
      width: element.clientWidth, scrollWidth: element.scrollWidth,
      captionHeight: element.querySelector(".playback-current-content")!.clientHeight,
    }));
    expect(sizes.scrollWidth).toBeLessThanOrEqual(sizes.width + 1);
    expect(sizes.captionHeight).toBeGreaterThan(0);
    const identities = stage.getByRole("region", { name: "Attribution at playback position" });
    await identities.focus();
    await expect(identities).toBeFocused();
    const reachable = await identities.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
      const box = element.getBoundingClientRect();
      const name = element.querySelector("strong")!.getBoundingClientRect();
      return name.bottom <= box.bottom + 1;
    });
    expect(reachable).toBe(true);
    await stage.screenshot({ path: `test-results/stable-caption-${width}-${test.info().project.name}.png` });
  }
});

test("real playback colors follow every palette with readable semantic states", async ({ page, context, browserName }) => {
  test.setTimeout(120_000);
  await isolateSyntheticDecoderEvents(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await createFixture(page);
  await page.getByRole("button", { name: "Playback mode", exact: true }).click();
  const audio = page.locator("audio");
  const seek = async (time: number) => audio.evaluate((element, value) => {
    (element as HTMLMediaElement).currentTime = value;
    element.dispatchEvent(new Event("seeked"));
  }, time);
  await seek(0.2);
  const slider = page.getByRole("slider", { name: "Playback position" });
  await slider.focus();
  await slider.press("ArrowRight");
  await expect(slider).toHaveValue("0.3");
  await expect.poll(() => audio.evaluate(element => (element as HTMLMediaElement).currentTime)).toBeCloseTo(0.3, 1);
  await expect(slider).toHaveCSS("--player-progress", "0.75%");
  await seek(0.2);
  await expect(page.locator(".playback-caption-row.is-active")).toHaveCount(1);
  const settings = await context.newPage();
  await settings.goto(`${base}#/settings`);
  await settings.getByRole("tab", { name: "Appearance" }).click();
  for (const theme of ["light", "dark"]) {
    await settings.getByLabel("Theme", { exact: true }).selectOption(theme);
    let fixed: { avatar: string; review: string } | undefined;
    const accents = new Set<string>();
    const highlights = new Set<string>();
    for (const palette of paletteChoices) {
      await settings.getByLabel("Color palette", { exact: true }).selectOption(palette);
      await expect(page.locator("html")).toHaveAttribute("data-palette", palette);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await page.mouse.move(0, 0);
      await page.bringToFront();
      await page.locator(".player-skip-back").focus();
      await page.keyboard.press(nextKeyboardControl(browserName));
      await expect(page.locator(".audio-player .play-button")).toBeFocused();
      const colors = await page.evaluate(() => {
        const rgb = (value: string) => value.match(/[\d.]+/g)!.map(Number);
        const blend = (top: number[], bottom: number[]) => {
          const alpha = top[3] ?? 1;
          return top.slice(0, 3).map((value, index) => value * alpha + bottom[index] * (1 - alpha));
        };
        const background = (element: Element | null): number[] => element
          ? blend(rgb(getComputedStyle(element).backgroundColor), background(element.parentElement))
          : [255, 255, 255];
        const luminance = (color: number[]) => {
          const c = color.slice(0, 3).map(value => value / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
          return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
        };
        const contrast = (a: number[], b: number[]) => {
          const [hi, lo] = [luminance(a), luminance(b)].sort((a, b) => b - a);
          return (hi + 0.05) / (lo + 0.05);
        };
        const get = (selector: string) => document.querySelector(selector)!;
        const style = (selector: string) => getComputedStyle(get(selector));
        const selectors = [".speaker-mode-switch .button.primary", ".audio-player .play-button", ".playback-current-content", ".playback-identity-state", ".playback-caption-row.is-active .playback-caption-time", ".playback-current-caption [data-fragment-active=true]", ".playback-caption-row [data-fragment-active=true]", ".playback-follow-chip", ".playback-state", ".audio-player .player-speed", ".speaker-mode-switch .button.secondary", ".sidebar nav .active", ".sidebar-recent-list a.active"];
        const text = selectors.map(selector => ({ selector, ratio: contrast(rgb(style(selector).color), background(get(selector))) }));
        const play = style(".audio-player .play-button");
        const mode = style(".speaker-mode-switch .button.primary");
        const stage = style(".playback-stage");
        const row = style(".playback-caption-row.is-active");
        const fill = style(".player-progress").accentColor;
        const avatar = style(".playback-current-speaker .speaker-avatar").backgroundColor;
        const review = style(".breadcrumb .pill, .pill.sand");
        return {
          text, mode: mode.backgroundColor, play: play.backgroundColor, stage: stage.backgroundColor,
          row: row.backgroundColor, rowBorder: contrast(rgb(row.borderTopColor), background(get(".playback-caption-row.is-active"))),
          highlight: style(".playback-current-caption [data-fragment-active=true]").backgroundColor,
          focus: contrast(rgb(play.outlineColor), background(get(".audio-player"))),
          focusStyle: play.outlineStyle, focusWidth: parseFloat(play.outlineWidth),
          progress: contrast(rgb(fill), background(get(".audio-player"))),
          avatar, review: `${review.color}/${review.backgroundColor}`,
        };
      });
      expect(colors.play, `${theme}/${palette} play and mode`).toBe(colors.mode);
      for (const item of colors.text) expect(item.ratio, `${theme}/${palette} ${item.selector}`).toBeGreaterThanOrEqual(4.5);
      expect(colors.rowBorder, `${theme}/${palette} current row border`).toBeGreaterThanOrEqual(3);
      expect(colors.focus, `${theme}/${palette} keyboard focus`).toBeGreaterThanOrEqual(3);
      expect(colors.focusStyle).toBe("solid");
      expect(colors.focusWidth).toBeGreaterThanOrEqual(2);
      expect(colors.progress, `${theme}/${palette} native range accent`).toBeGreaterThanOrEqual(3);
      fixed ??= { avatar: colors.avatar, review: colors.review };
      expect(colors.avatar).toBe(fixed.avatar);
      expect(colors.review).toBe(fixed.review);
      await page.locator(".play-button").hover();
      const playHover = await page.locator(".play-button").evaluate(element => getComputedStyle(element).backgroundColor);
      await page.locator(".speaker-mode-switch .button.primary").hover();
      const modeHover = await page.locator(".speaker-mode-switch .button.primary").evaluate(element => getComputedStyle(element).backgroundColor);
      expect(playHover).toBe(modeHover);
      expect(playHover).not.toBe(colors.play);
      await page.mouse.move(0, 0);
      accents.add(colors.play);
      highlights.add(colors.highlight);
      if (palette === "violet") {
        for (const width of [1280, 390, 320]) {
          await page.setViewportSize({ width, height: 1000 });
          await page.locator(".playback-stage").scrollIntoViewIfNeeded();
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
          await page.screenshot({ path: `test-results/playback-tokens-${theme}-${width}-${test.info().project.name}.png` });
        }
        await page.setViewportSize({ width: 1280, height: 1000 });
      }
    }
    expect(accents.size).toBe(paletteChoices.length);
    expect(highlights.size).toBe(paletteChoices.length);
  }
  await settings.close();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).toHaveAttribute("data-palette", paletteChoices.at(-1)!);
  await page.getByRole("tab", { name: /Speakers/ }).click();
  await page.getByRole("button", { name: "Playback mode", exact: true }).click();
  await seek(0.2);
  const hero = page.locator('[data-speaker-hero=true]');
  await hero.evaluate(element => element.setAttribute("data-retained-color-node", "yes"));
  await page.getByRole("button", { name: "Play audio", exact: true }).click();
  await expect(page.locator('.playback-state[data-playback-status="playing"]')).toBeVisible();
  await expect(hero).toHaveAttribute("data-retained-color-node", "yes");
  await page.getByRole("button", { name: "Pause audio", exact: true }).click();
  await expect(page.locator('.playback-state[data-playback-status="paused"]')).toBeVisible();
});

test("transcript groups preserve fragment review, undo and filtering", async ({ page }) => {
  const fixture = fixtureMeeting();
  const template = fixture.segments[0];
  fixture.segments = ["Hello", ",", "world", "."].map((text, index) => ({
    ...template,
    id: `40000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    start: index * 0.2,
    end: (index + 1) * 0.2,
    text,
    originalText: text,
  }));
  fixture.memos = [];
  await createFixture(page, "speaker-review.wav", fixture);
  await page.getByRole("tab", { name: /Transcript/ }).click();
  await expect(page.locator(".transcript-group-summary")).toContainText("Hello, world.");
  await expect(page.locator(".transcript-group-summary")).toContainText("4 source fragments");
  await page.getByLabel("Select group of 4 source fragments").check();
  await expect(page.locator(".bulk-bar")).toContainText("4 passages selected");
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await page.getByText("View source fragments", { exact: true }).click();
  await expect(page.locator(".passage")).toHaveCount(1);
  await expect(page.locator(".source-fragment")).toHaveCount(4);
  await expect(page.locator(".source-fragment-text")).toHaveText("Hello, world.");
  await expect(page.getByText("world", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Mark group reviewed", exact: true }).click();
  await expect(page.locator(".transcript-group-summary")).toContainText("4/4 reviewed");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".transcript-group-summary")).toContainText("0/4 reviewed");
  await page.getByLabel("Filter by speaker").selectOption(speakerIds[1]);
  await expect(page.locator(".transcript-group-summary")).toHaveCount(0);
  await page.getByLabel("Filter by speaker").selectOption("");
  await page.reload();
  await expect(page.locator(".transcript-group-summary")).toContainText("Hello, world.");
});

test("sentence source inspector preserves exact edits, split, undo and citation targets", async ({ page }) => {
  const fixture = fixtureMeeting();
  fixture.segments = ["Hello", ",", "world", "."].map((text, index) => ({
    ...fixture.segments[0], id: `40000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    start: index * 0.2, end: (index + 1) * 0.2, text, originalText: text,
  }));
  fixture.memos[0].items[0].sources = [{ id: fixture.segments[2].id, revision: 1 }];
  fixture.memos[0].originalItems[0].sources = [{ id: fixture.segments[2].id, revision: 1 }];
  await createFixture(page, "speaker-review.wav", fixture);
  await seedMemoFixture(page, fixture.memos[0]);
  await page.reload();
  const before = sourceSnapshot(await storedMeeting(page));
  await page.getByRole("tab", { name: /Transcript/ }).click();
  await page.getByText("View source fragments", { exact: true }).click();
  const word = page.getByRole("button", { name: "Inspect source fragment 3: world", exact: true });
  await word.focus();
  await page.keyboard.press("Space");
  await expect(word).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".passage")).toHaveCount(1);
  await expect(page.locator(".passage")).toHaveAttribute("id", `segment-${fixture.segments[2].id}`);
  expect(sourceSnapshot(await storedMeeting(page))).toBe(before);
  await page.getByRole("button", { name: "Edit passage", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Transcript text", exact: true })).toHaveValue("world");
  await page.getByRole("textbox", { name: "Transcript text", exact: true }).fill("team");
  await page.getByRole("button", { name: "Save correction", exact: true }).click();
  await expect(page.locator(".transcript-group-summary")).toContainText("Hello, team.");
  await expect(page.locator(".passage .original-text")).toContainText("world");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".transcript-group-summary")).toContainText("Hello, world.");
  await expect(word).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Split", exact: true }).click();
  await page.getByRole("button", { name: "Split passage", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".transcript-group-summary")).toContainText("Hello, world.");
  await page.getByRole("tab", { name: /Meeting notes/ }).click();
  await page.getByRole("button", { name: "Evidence Review", exact: true }).click();
  await page.getByRole("button", { name: "Passage 3 · r1", exact: true }).click();
  await page.getByRole("button", { name: "View current passage", exact: true }).click();
  await expect(page.locator(".passage.highlight")).toHaveAttribute("id", `segment-${fixture.segments[2].id}`);
  await expect(page.locator(".passage.highlight > .passage-content > p")).toHaveText("world");
  if (process.env.PLAYBACK_UX_SCREENSHOTS === "1") {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.locator(width < 600 ? ".passage" : ".transcript-group").evaluate(element => element.scrollIntoView({ block: "center" }));
      await page.screenshot({ path: test.info().outputPath(`sentence-inspector-${width}.png`), animations: "disabled" });
    }
  }
});

test("long CJK source sentences remain readable and selectable on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const fixture = fixtureMeeting();
  fixture.segments = Array.from({ length: 80 }, (_, index) => ({
    ...fixture.segments[0], id: `40000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    start: index * 0.2, end: (index + 1) * 0.2,
    text: index % 2 ? "文" : "中", originalText: index % 2 ? "文" : "中",
  }));
  fixture.memos = [];
  await createFixture(page, "speaker-review.wav", fixture);
  const before = sourceSnapshot(await storedMeeting(page));
  await page.getByRole("tab", { name: /Transcript/ }).click();
  await page.getByText("View source fragments", { exact: true }).click();
  await expect(page.locator(".source-fragment-text")).toHaveText("中文".repeat(40));
  await expect(page.locator(".source-fragment")).toHaveCount(80);
  await page.locator(".source-fragment").last().focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".source-fragment").last()).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".passage")).toHaveCount(1);
  await expect(page.getByLabel("Select passage 80", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit passage", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Transcript text", exact: true })).toHaveValue("文");
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  expect(await page.locator(".transcript-panel").evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect(sourceSnapshot(await storedMeeting(page))).toBe(before);
  expect((await new AxeBuilder({ page }).include(".transcript-panel").withTags(["wcag2a", "wcag2aa"]).analyze()).violations).toEqual([]);
});

test("long transcript pages and note citations reach the exact source", async ({ page }) => {
  const fixture = longFixtureMeeting();
  fixture.memos[0].items[0].sources = [{ id: fixture.segments[124].id, revision: 1 }];
  await createFixture(page, "speaker-review.wav", fixture);
  await seedMemoFixture(page, fixture.memos[0]);
  await page.reload();
  await page.getByRole("tab", { name: /Transcript/ }).click();
  await expect(page.getByRole("navigation", { name: "Transcript pages" })).toContainText("1–40 / 125");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Transcript pages" })).toContainText("41–80 / 125");
  await page.getByRole("tab", { name: /Meeting notes/ }).click();
  await page.getByRole("button", { name: "Evidence Review", exact: true }).click();
  await page.getByRole("button", { name: "Passage 125 · r1" }).click();
  await page.getByRole("button", { name: "View current passage" }).click();
  await expect(page.locator(".passage.highlight")).toContainText("Long caption 120");
  await expect(page.getByRole("navigation", { name: "Transcript pages" })).toContainText("121–125 / 125");
});

test("immersive fallback preserves the player and restores focus", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable"));
  });
  await createFixture(page);
  const before = sourceSnapshot(await storedMeeting(page));
  const player = page.locator("audio");
  await player.evaluate((element) => { (element as HTMLMediaElement).currentTime = 1.5; element.dispatchEvent(new Event("seeked")); });
  await page.getByLabel("Playback speed", { exact: true }).selectOption("1.5");
  await page.getByRole("button", { name: "Play audio", exact: true }).click();
  const opener = page.getByRole("button", { name: "Immersive playback", exact: true });
  await opener.click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  await expect(dialog).toBeVisible();
  const editMeeting = page.getByRole("button", { name: "Edit meeting details", exact: true });
  await editMeeting.evaluate(element => element.focus());
  await expect(editMeeting).not.toBeFocused();
  await expect(dialog.getByRole("status")).toContainText("in-page view");
  await expect(dialog.getByRole("button", { name: "Exit immersive" })).toBeFocused();
  await expect(page.locator("audio")).toHaveCount(1);
  await expect(dialog.getByRole("button", { name: "Pause audio" })).toBeVisible();
  await expect(dialog.getByLabel("Playback speed")).toHaveValue("1.5");
  await expect.poll(() => player.evaluate((element) => (element as HTMLMediaElement).currentTime)).toBe(1.5);
  await expect(dialog.locator(".immersive-captions")).toContainText("The second speaker");
  await dialog.getByRole("button", { name: "Close transcript" }).click();
  await expect(dialog.getByRole("button", { name: "Reading", exact: true })).toBeFocused();
  await dialog.getByRole("button", { name: "Reading", exact: true }).click();
  await dialog.getByRole("button", { name: "Back 15 seconds" }).click();
  await expect.poll(() => player.evaluate((element) => (element as HTMLMediaElement).currentTime)).toBe(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await expect(editMeeting).toBeVisible();
  await expect(page.locator("audio")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Pause audio", exact: true })).toBeVisible();
  await expect(page.getByLabel("Playback speed", { exact: true })).toHaveValue("1.5");
  expect(sourceSnapshot(await storedMeeting(page))).toBe(before);
});

test("immersive view tracks browser-initiated fullscreen exit", async ({ page }) => {
  await page.addInitScript(() => {
    let active: Element | null = null;
    Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => active });
    HTMLElement.prototype.requestFullscreen = function () { active = document.querySelector(".immersive"); document.dispatchEvent(new Event("fullscreenchange")); return Promise.resolve(); };
    document.exitFullscreen = () => { active = null; document.dispatchEvent(new Event("fullscreenchange")); return Promise.resolve(); };
  });
  await createFixture(page);
  const opener = page.getByRole("button", { name: "Immersive playback", exact: true });
  await opener.click();
  await expect(page.getByRole("dialog", { name: "Immersive playback" })).toBeVisible();
  await page.evaluate(() => document.exitFullscreen());
  await expect(page.getByRole("dialog", { name: "Immersive playback" })).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("immersive view enters and exits native Chromium fullscreen", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Native fullscreen support is browser dependent.");
  await createFixture(page);
  await page.locator("audio").evaluate((element) => { (element as HTMLMediaElement).currentTime = 1.5; element.dispatchEvent(new Event("seeked")); });
  await page.getByLabel("Playback speed", { exact: true }).selectOption("1.5");
  await page.getByRole("button", { name: "Play audio", exact: true }).click();
  const opener = page.getByRole("button", { name: "Immersive playback", exact: true });
  await opener.click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.classList.contains("immersive") ?? false)).toBe(true);
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  await expect(dialog.getByRole("button", { name: "Pause audio" })).toBeVisible();
  await expect(dialog.getByLabel("Playback speed")).toHaveValue("1.5");
  await page.getByRole("button", { name: "Exit immersive" }).click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  await expect(opener).toBeFocused();
  await expect(page.getByRole("button", { name: "Pause audio", exact: true })).toBeVisible();
  await expect.poll(() => page.locator("audio").evaluate((element) => (element as HTMLMediaElement).currentTime)).toBe(1.5);
});

test("immersive transcript keeps following playback across a long transcript without user input", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(() => { HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable")); });
  await createFixture(page, "speaker-review.wav", longFixtureMeeting());
  await page.getByRole("button", { name: "Play audio", exact: true }).click();
  await page.locator("audio").dispatchEvent("playing");
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  await dialog.getByRole("button", { name: "Reading", exact: true }).click();
  const list = dialog.locator(".immersive-transcript-list");
  const failures: string[] = [];
  // 120 long captions start at 4 s, 0.27 s apart. No wheel, pointer, touch or key event is sent.
  for (let time = 4.1; time < 36.2; time += 0.54) {
    await page.locator("audio").evaluate((element, value) => {
      (element as HTMLMediaElement).currentTime = value;
      element.dispatchEvent(new Event("timeupdate"));
    }, time);
    await page.waitForTimeout(60);
    const state = await dialog.evaluate((element) => {
      const box = element.querySelector(".immersive-transcript-list")!.getBoundingClientRect();
      const row = element.querySelector<HTMLElement>(".immersive-transcript-list .is-current");
      const rowBox = row?.getBoundingClientRect();
      return {
        status: element.querySelector(".immersive-follow-status")?.textContent ?? "",
        current: row?.textContent?.slice(0, 40) ?? null,
        visible: !!rowBox && rowBox.bottom > box.top && rowBox.top < box.bottom,
        range: element.querySelector(".immersive-paging span")?.textContent ?? "",
      };
    });
    if (state.status !== "Following playback" || !state.visible) failures.push(`${time.toFixed(2)}s ${JSON.stringify(state)}`);
  }
  expect(failures).toEqual([]);
  await expect(list).toBeVisible();
});

test("immersive transcript keeps following the real media clock without user input", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "This native audio clock probe uses Chromium's WAV decoder.");
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(() => {
    (window as Window & { nativeFixturePlay?: typeof HTMLMediaElement.prototype.play }).nativeFixturePlay = HTMLMediaElement.prototype.play;
    HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable"));
  });
  await createFixture(page, "speaker-review.wav", longFixtureMeeting(), true);
  await page.locator("audio").evaluate((element) => {
    const media = element as HTMLMediaElement;
    const nativePlay = (window as Window & { nativeFixturePlay?: typeof media.play }).nativeFixturePlay;
    if (!nativePlay) throw new Error("Native audio play method is unavailable.");
    media.play = nativePlay;
    media.currentTime = 0;
    media.dispatchEvent(new Event("seeked"));
  });
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  await dialog.getByRole("button", { name: "Reading", exact: true }).click();
  await dialog.getByRole("button", { name: "Play audio" }).click();
  const samples: string[] = [];
  const failures: string[] = [];
  let lastTime = 0;
  // No wheel, pointer, touch or key event is sent while the native clock advances past the first 40 captions.
  for (let index = 0; index < 120; index += 1) {
    await page.waitForTimeout(250);
    const state = await dialog.evaluate((element) => {
      const media = document.querySelector("audio") as HTMLMediaElement;
      const box = element.querySelector(".immersive-transcript-list")!.getBoundingClientRect();
      const row = element.querySelector<HTMLElement>(".immersive-transcript-list .is-current");
      const rowBox = row?.getBoundingClientRect();
      return {
        t: Math.round(media.currentTime * 100) / 100,
        status: element.querySelector(".immersive-follow-status")?.textContent ?? "",
        current: !!row,
        visible: !!rowBox && rowBox.bottom > box.top && rowBox.top < box.bottom,
        range: element.querySelector(".immersive-paging span")?.textContent ?? "",
      };
    });
    lastTime = state.t;
    if (index % 8 === 0) samples.push(JSON.stringify(state));
    if (state.t > 36.2) break;
    if (state.status !== "Following playback" || (state.current && !state.visible)) failures.push(JSON.stringify(state));
  }
  console.log(samples.join("\n"));
  expect(lastTime, "the native audio clock must advance past the first 40 captions").toBeGreaterThan(30);
  expect(failures.slice(0, 5)).toEqual([]);
});

test("immersive playback shows overlap and remains accessible on a narrow viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable"));
  });
  await createFixture(page);
  await page.locator("audio").evaluate((element) => {
    Object.defineProperty(element, "error", { configurable: true, get: () => null });
    (element as HTMLMediaElement).currentTime = 2;
    element.dispatchEvent(new Event("seeked"));
  });
  await page.getByRole("button", { name: "Play audio", exact: true }).click();
  await page.locator("audio").dispatchEvent("playing");
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  await dialog.getByRole("button", { name: "Reading", exact: true }).click();
  await expect(dialog.locator('.immersive-person[data-active="true"]')).toHaveCount(2);
  await expect(dialog.locator(".immersive-captions")).toContainText("overlap briefly");
  await expect(dialog.getByText("Timing unavailable", { exact: true })).toBeVisible();
  await dialog.locator(".immersive-transcript-list").dispatchEvent("wheel");
  await expect(dialog.getByText("Follow paused")).toBeVisible();
  await dialog.getByRole("button", { name: "Jump to current" }).click();
  await expect(dialog.getByText("Following playback")).toBeVisible();
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect((await new AxeBuilder({ page }).include(".immersive").withTags(["wcag2a", "wcag2aa"]).analyze()).violations).toEqual([]);
});

test("immersive speaker glow follows playback and respects reduced motion", async ({ page }) => {
  await page.addInitScript(() => { HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable")); });
  await createFixture(page);
  await page.locator("audio").evaluate((element) => {
    Object.defineProperty(element, "error", { configurable: true, get: () => null });
    (element as HTMLMediaElement).currentTime = 2;
    element.dispatchEvent(new Event("seeked"));
  });
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  await dialog.getByRole("button", { name: "Single", exact: true }).click();
  const avatar = dialog.locator(".immersive-current-speaker .immersive-avatar").first();
  await expect(avatar).toHaveCSS("animation-name", "none");
  await dialog.getByRole("button", { name: "Play audio" }).click();
  await expect(avatar).toHaveCSS("animation-name", "immersive-speaker-glow");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(avatar).toHaveCSS("animation-name", "none");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await dialog.getByRole("button", { name: "Pause audio" }).click();
  await expect(avatar).toHaveCSS("animation-name", "none");
});

test("immersive caption fade does not restart within a group and respects reduced motion", async ({ page }) => {
  await page.addInitScript(() => { HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable")); });
  await createFixture(page);
  const audio = page.locator("audio");
  const seek = async (position: number) => audio.evaluate((element, value) => {
    Object.defineProperty(element, "error", { configurable: true, get: () => null });
    (element as HTMLMediaElement).currentTime = value;
    element.dispatchEvent(new Event("seeked"));
  }, position);
  await seek(0.2);
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const caption = page.locator(".immersive-caption-content p").first();
  await expect(caption).toHaveCSS("animation-name", "immersive-caption-enter");
  await caption.evaluate((element) => { element.dataset.testRetained = "yes"; });
  await seek(0.8);
  await expect(caption).toHaveAttribute("data-test-retained", "yes");
  await seek(1.5);
  await expect(caption).toContainText("The second speaker");
  await expect(caption).not.toHaveAttribute("data-test-retained", "yes");
  await expect(caption).toHaveCSS("animation-name", "immersive-caption-enter");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(caption).toHaveCSS("animation-name", "none");
});

test("immersive table keeps speaker positions stable and follows source attribution", async ({ page }) => {
  await page.addInitScript(() => { HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable")); });
  const fixture = fixtureMeeting();
  fixture.segments.push({ ...fixture.segments[2], id: "10000000-0000-4000-8000-000000000006", start: 2.3, end: 2.7, speakerIds: [], text: "An unknown speaker." });
  await createFixture(page, "speaker-review.wav", fixture);
  const before = sourceSnapshot(await storedMeeting(page));
  const audio = page.locator("audio");
  const seek = async (position: number) => audio.evaluate((element, value) => {
    Object.defineProperty(element, "error", { configurable: true, get: () => null });
    (element as HTMLMediaElement).currentTime = value;
    element.dispatchEvent(new Event("seeked"));
  }, position);
  await seek(1.5);
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  const table = dialog.getByRole("group", { name: "Meeting speaker labels", exact: true });
  const cards = dialog.locator(".immersive-table-speaker");
  await expect(cards).toHaveCount(2);
  await expect(cards.filter({ hasText: "Speaker 2" })).toHaveAttribute("data-position", "true");
  await expect(dialog.locator(".immersive-caption-meta")).toContainText("Speaker 2");
  await expect(dialog.locator(".immersive-caption-meta")).toContainText("At this position");
  await expect(dialog.locator('.immersive-table-speaker[data-active="true"]')).toHaveCount(0);
  const positions = await cards.evaluateAll((elements) => elements.map((element) => { const box = element.getBoundingClientRect(); return [box.x, box.y]; }));
  await dialog.getByRole("button", { name: "Play audio" }).click();
  await expect(dialog.locator('.immersive-table-speaker[data-active="true"]')).toHaveCount(1);
  await expect(table).toHaveAttribute("data-glow-seat", "1");
  await expect(table).toHaveCSS("--table-glow-x", "50%");
  await expect(table).toHaveCSS("--table-glow-y", "100%");
  const speakingAvatar = dialog.locator('.immersive-table-speaker[data-active="true"] .immersive-avatar');
  await expect.poll(() => speakingAvatar.evaluate((element) => getComputedStyle(element, "::after").animationName)).toBe("immersive-speaker-ring");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(() => speakingAvatar.evaluate((element) => getComputedStyle(element, "::after").animationName)).toBe("none");
  await expect.poll(() => dialog.locator(".immersive-stage").evaluate((element) => getComputedStyle(element, "::before").animationName)).toBe("none");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await seek(2);
  await expect(dialog.locator('.immersive-table-speaker[data-active="true"]')).toHaveCount(2);
  await expect(table).not.toHaveAttribute("data-glow-seat");
  await expect(dialog.locator(".immersive-caption-meta")).toContainText("Speaker 1");
  await expect(dialog.locator(".immersive-caption-meta")).toContainText("Speaker 2");
  expect(await cards.evaluateAll((elements) => elements.map((element) => { const box = element.getBoundingClientRect(); return [box.x, box.y]; }))).toEqual(positions);
  await seek(2.4);
  await expect(dialog.getByText("Unknown speaker at this position")).toBeVisible();
  await expect(dialog.locator(".immersive-caption-meta")).toContainText("Unknown speaker");
  await expect(dialog.locator('.immersive-table-speaker[data-active="true"]')).toHaveCount(0);
  await dialog.getByRole("button", { name: "Pause audio" }).click();
  await expect(dialog.locator('.immersive-table-speaker[data-active="true"]')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await dialog.getByRole("button", { name: "Close transcript" }).click();
  await dialog.getByRole("button", { name: "Single", exact: true }).click();
  await expect(dialog.locator(".immersive-current-speakers")).toBeVisible();
  expect(sourceSnapshot(await storedMeeting(page))).toBe(before);
});

for (const count of [2, 3, 4, 5]) {
  test(`immersive defaults to the shared table with ${count} seats`, async ({ page, browserName }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => { HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable")); });
    const fixture = fixtureMeeting();
    for (let number = 3; number <= count; number++) {
      fixture.speakers.push({ ...fixture.speakers[0], id: `20000000-0000-4000-8000-00000000000${number}`, name: `Speaker ${number}` });
    }
    await createFixture(page, "speaker-review.wav", fixture);
    await page.locator("audio").evaluate((element) => {
      (element as HTMLMediaElement).currentTime = 0.2;
      element.dispatchEvent(new Event("seeked"));
    });
    await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Immersive playback" });
    const tableButton = dialog.getByRole("button", { name: "Table", exact: true });
    const singleButton = dialog.getByRole("button", { name: "Single", exact: true });
    const table = dialog.getByRole("group", { name: "Meeting speaker labels", exact: true });
    await expect(tableButton).toHaveAttribute("aria-pressed", "true");
    await expect(singleButton).toHaveAttribute("aria-pressed", "false");
    await expect(table.locator("strong")).toHaveText(fixture.speakers.map(speaker => speaker.name));
    for (const { width, height } of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      await page.setViewportSize({ width, height });
      await expect(table).toHaveCSS("display", "grid");
      const { surface, matchesTokens, rows, tableCenter } = await table.evaluate((element) => {
        const surface = getComputedStyle(element, "::before");
        const reference = document.createElement("span");
        reference.style.cssText = "border-radius:var(--radius-immersive-table);background:var(--immersive-table-wood);box-shadow:var(--shadow-immersive-table-rim)";
        element.append(reference);
        const tokens = getComputedStyle(reference);
        const matchesTokens = surface.borderTopLeftRadius === tokens.borderTopLeftRadius &&
          surface.backgroundColor === tokens.backgroundColor && surface.boxShadow === tokens.boxShadow;
        reference.remove();
        const bounds = element.getBoundingClientRect();
        const rows = [...element.querySelectorAll(".immersive-table-speaker")].map((seat) => {
          const { x, y, width } = seat.getBoundingClientRect();
          return { x, y, width };
        });
        return { surface: surface.backgroundImage, matchesTokens, rows, tableCenter: bounds.x + bounds.width / 2 };
      });
      expect(matchesTokens).toBe(true);
      expect(surface).toContain("repeating-linear-gradient");
      const top = rows.filter(seat => seat.y === rows[0].y);
      const bottom = rows.filter(seat => seat.y === rows.at(-1)!.y);
      expect(top).toHaveLength(Math.ceil(count / 2));
      expect(bottom).toHaveLength(Math.floor(count / 2));
      expect(bottom[0].y).toBeGreaterThan(top[0].y);
      for (const row of [top, bottom]) {
        const last = row.at(-1)!;
        expect(Math.abs((row[0].x + last.x + last.width) / 2 - tableCenter)).toBeLessThan(1);
      }
      expect(bottom[0].width).toBeCloseTo(top[0].width, 0);
      if (browserName === "chromium" && process.env.PLAYBACK_UX_SCREENSHOTS === "1") {
        await page.screenshot({ path: `test-results/immersive-table/${count}-speakers-${width}.png`, animations: "disabled" });
      }
    }
    await tableButton.focus();
    await page.keyboard.press("Tab");
    await expect(table).toBeFocused();
    await singleButton.click();
    await expect(singleButton).toHaveAttribute("aria-pressed", "true");
    await expect(tableButton).toHaveAttribute("aria-pressed", "false");
    await expect(table).toHaveCount(0);
    await expect(dialog.getByRole("group", { name: "Speaker attribution and context" })).toContainText("Speaker 1");
  });
}

test("immersive falls back to Single with one speaker", async ({ page }) => {
  await page.addInitScript(() => { HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable")); });
  const fixture = fixtureMeeting();
  fixture.speakers = fixture.speakers.slice(0, 1);
  fixture.segments.forEach(segment => { segment.speakerIds = segment.speakerIds.filter(id => id === speakerIds[0]); });
  await createFixture(page, "speaker-review.wav", fixture);
  await page.locator("audio").evaluate((element) => {
    (element as HTMLMediaElement).currentTime = 0.2;
    element.dispatchEvent(new Event("seeked"));
  });
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  await expect(dialog.getByRole("group", { name: "Speaker layout" })).toHaveCount(0);
  await expect(dialog.getByRole("group", { name: "Meeting speaker labels" })).toHaveCount(0);
  await expect(dialog.getByRole("group", { name: "Speaker attribution and context" })).toContainText("Speaker 1");
});

for (const width of [1440, 768, 390]) for (const theme of ["light", "dark"]) {
  test(`playback hierarchy stays readable at ${width}px in ${theme} mode`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => { HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable")); });
    await page.goto(`${base}#/settings`);
    await page.getByRole("tab", { name: "Appearance", exact: true }).click();
    await page.getByLabel("Theme", { exact: true }).selectOption(theme);
    const fixture = fixtureMeeting();
    for (let index = 3; index <= 4; index++) fixture.speakers.push({ ...fixture.speakers[0], id: `20000000-0000-4000-8000-00000000000${index}`, name: `Speaker ${index}` });
    fixture.speakers.forEach(speaker => { speaker.name += " (part 1)"; });
    await createFixture(page, "speaker-review.wav", fixture);
    const before = sourceSnapshot(await storedMeeting(page));
    await changeTopbarLanguage(page, "zh-CN");
    await page.getByRole("button", { name: "播放模式", exact: true }).click();
    await page.locator("audio").evaluate(element => {
      (element as HTMLMediaElement).currentTime = 0.2;
      element.dispatchEvent(new Event("seeked"));
    });
    const hero = page.locator('[data-speaker-hero="true"]');
    await expect(hero).toBeVisible();
    expect((await hero.locator(".speaker-avatar").boundingBox())!.width).toBeGreaterThanOrEqual(44);
    expect(await hero.locator("strong").evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(14);
    if (process.env.PLAYBACK_UX_SCREENSHOTS === "1") {
      await page.locator(".playback-stage").evaluate(el => el.scrollIntoView({ block: "center" }));
      await page.screenshot({ path: test.info().outputPath(`playback-header-${theme}-${width}.png`), animations: "disabled" });
    }
    await page.getByRole("button", { name: "沉浸式播放", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "沉浸式播放", exact: true });
    await dialog.getByRole("button", { name: "会议桌", exact: true }).click();
    await expect(dialog.locator(".immersive-table-speaker")).toHaveCount(4);
    const activity = dialog.locator(".immersive-table-activity").first();
    const badge = await activity.evaluate(el => ({ height: el.getBoundingClientRect().height, line: parseFloat(getComputedStyle(el).lineHeight), fits: el.scrollWidth <= el.clientWidth + 1 }));
    expect(badge.fits).toBe(true);
    expect(badge.height).toBeLessThanOrEqual(badge.line + 6);
    if (width <= 1000) await expect(dialog.locator(".immersive-panel-width")).toBeHidden();
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    if (width > 1000) expect((await dialog.locator(".immersive-table-captions").boundingBox())!.height).toBeLessThanOrEqual(240);
    for (const button of [dialog.locator(".immersive-exit-button"), dialog.getByRole("button", { name: "会议桌", exact: true })]) {
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    if (process.env.PLAYBACK_UX_SCREENSHOTS === "1") await page.screenshot({ path: test.info().outputPath(`meeting-table-${theme}-${width}.png`), animations: "disabled" });
    expect((await new AxeBuilder({ page }).include(".immersive").withTags(["wcag2a", "wcag2aa"]).analyze()).violations).toEqual([]);
    if (width < 600) {
      await dialog.getByRole("button", { name: "阅读", exact: true }).click();
      await expect(dialog.locator(".immersive-paging")).toBeInViewport();
      if (process.env.PLAYBACK_UX_SCREENSHOTS === "1") await page.screenshot({ path: test.info().outputPath(`reading-panel-${theme}-${width}.png`), animations: "disabled" });
      await dialog.getByRole("button", { name: "关闭转录", exact: true }).click();
    }
    await dialog.getByRole("button", { name: "退出沉浸模式", exact: true }).click();
    expect(sourceSnapshot(await storedMeeting(page))).toBe(before);
  });
}

test("immersive table keeps four labels in fixed positions around the table", async ({ page }) => {
  await page.addInitScript(() => { HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable")); });
  const fixture = fixtureMeeting();
  for (let index = 3; index <= 4; index++) fixture.speakers.push({ ...fixture.speakers[0], id: `20000000-0000-4000-8000-00000000000${index}`, name: `Speaker ${index}` });
  await createFixture(page, "speaker-review.wav", fixture);
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  const cards = dialog.locator(".immersive-table-speaker");
  await expect(cards).toHaveCount(4);
  const seats = await cards.evaluateAll((elements) => elements.map((element) => { const box = element.getBoundingClientRect(); return { x: box.x, y: box.y }; }));
  expect(seats[0].y).toBe(seats[1].y);
  expect(seats[2].y).toBe(seats[3].y);
  expect(seats[2].y).toBeGreaterThan(seats[0].y);
  expect(seats[2].x).toBe(seats[0].x);
  expect(seats[3].x).toBe(seats[1].x);
  expect(seats[1].x).toBeGreaterThan(seats[0].x);
  await page.locator("audio").evaluate((element) => {
    Object.defineProperty(element, "error", { configurable: true, get: () => null });
    (element as HTMLMediaElement).currentTime = 1.5;
    element.dispatchEvent(new Event("seeked"));
  });
  await dialog.getByRole("button", { name: "Play audio" }).click();
  await expect(dialog.locator(".immersive-table-speakers")).toHaveAttribute("data-glow-seat", "1");
  await expect(dialog.locator(".immersive-table-speakers")).toHaveCSS("--table-glow-x", "75%");
  await expect(dialog.locator(".immersive-table-speakers")).toHaveCSS("--table-glow-y", "0%");
  await expect(dialog.locator(".immersive-caption-meta")).toContainText("Speaker 2");
  expect(await cards.evaluateAll((elements) => elements.map((element) => { const box = element.getBoundingClientRect(); return { x: box.x, y: box.y }; }))).toEqual(seats);
  await page.locator("audio").evaluate((element) => { (element as HTMLMediaElement).currentTime = 2; element.dispatchEvent(new Event("seeked")); });
  await expect(dialog.locator('.immersive-table-speaker[data-active="true"]')).toHaveCount(2);
  await expect(dialog.locator(".immersive-table-speakers")).not.toHaveAttribute("data-glow-seat");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test("immersive table supports five labels and ten fixed seats on desktop and phone", async ({ page }) => {
  await page.addInitScript(() => { HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable")); });
  const fixture = fixtureMeeting();
  for (let index = 3; index <= 5; index++) fixture.speakers.push({ ...fixture.speakers[0], id: `20000000-0000-4000-8000-00000000000${index}`, name: `Speaker ${index}` });
  const longName = "A speaker with a long name that occupies more than two lines at this table";
  fixture.speakers[4].name = longName;
  await createFixture(page, "speaker-review.wav", fixture);
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  await expect(dialog.locator(".immersive-table-speaker")).toHaveCount(5);
  await page.setViewportSize({ width: 924, height: 728 });
  const content = dialog.locator(".immersive-content");
  expect(await content.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  const longLabel = dialog.locator(".immersive-table-speaker strong").filter({ hasText: longName });
  await expect(longLabel).toHaveAttribute("title", longName);
  await expect(longLabel).toHaveCSS("-webkit-line-clamp", "2");
  expect(await longLabel.evaluate(element => {
    const style = getComputedStyle(element);
    const chrome = ["paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth"].reduce((sum, key) => sum + parseFloat(style[key as "paddingTop"]), 0);
    return element.getBoundingClientRect().height - chrome <= 2 * parseFloat(style.lineHeight) + 1;
  })).toBe(true);
  expect((await new AxeBuilder({ page }).include(".immersive").withTags(["wcag2a", "wcag2aa"]).analyze()).violations).toEqual([]);
  await dialog.getByRole("button", { name: "Exit immersive" }).click();
  for (let index = 6; index <= 10; index++) fixture.speakers.push({ ...fixture.speakers[0], id: crypto.randomUUID(), name: `Speaker ${index}` });
  await createFixture(page, "speaker-review.wav", fixture);
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const cards = dialog.locator(".long-table .immersive-table-speaker");
  await expect(cards).toHaveCount(10);
  const positions = () => cards.evaluateAll(elements => elements.map(element => {
    const {x,y} = element.getBoundingClientRect();
    return [element.getAttribute("data-speaker-id"), x, y] as const;
  }));
  for (const width of [390, 1280]) {
    await page.setViewportSize({width,height:844});
    const before = await positions();
    const [, left, middle] = before[8];
    const [, right, otherMiddle] = before[9];
    expect(left).toBeLessThan(before[0][1]);
    expect(right).toBeGreaterThan(before[3][1]);
    expect(middle).toBe(otherMiddle);
    expect(middle).toBeGreaterThan(before[0][2]);
    expect(middle).toBeLessThan(before[4][2]);
    await page.locator("audio").evaluate(element => {
      (element as HTMLMediaElement).currentTime = 2;
      element.dispatchEvent(new Event("seeked"));
    });
    await expect(cards.locator('xpath=self::*[@data-position="true"]')).toHaveCount(2);
    await dialog.getByRole("button",{name:"Play audio"}).click();
    await expect(dialog.locator('.long-table [data-active="true"]')).toHaveCount(2);
    expect(await positions()).toEqual(before);
    await dialog.getByRole("button",{name:"Pause audio"}).click();
    expect(await positions()).toEqual(before);
    expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
});

test("immersive fullscreen hides controls while playing and restores them on interaction", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 850 });
  await page.addInitScript(() => {
    let active: Element | null = null;
    Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => active });
    HTMLElement.prototype.requestFullscreen = function () { active = document.querySelector(".immersive"); document.dispatchEvent(new Event("fullscreenchange")); return Promise.resolve(); };
    document.exitFullscreen = () => { active = null; document.dispatchEvent(new Event("fullscreenchange")); return Promise.resolve(); };
  });
  await createFixture(page);
  await page.locator("audio").evaluate((element) => { Object.defineProperty(element, "error", { configurable: true, get: () => null }); });
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  await dialog.getByRole("button", { name: "Focus", exact: true }).click();
  await dialog.getByRole("button", { name: "Play audio" }).click();
  await page.locator("audio").dispatchEvent("playing");
  await dialog.locator(".immersive-stage").focus();
  const header = dialog.locator(".immersive-header");
  const dock = dialog.locator(".immersive-controls");
  const rosterBar = dialog.locator(".immersive-roster-bar");
  await expect(header).toBeHidden({ timeout: 6000 });
  await expect(dock).toBeHidden();
  await expect(rosterBar).toBeHidden();
  const stage = dialog.locator(".immersive-stage");
  await expect(stage).toHaveAttribute("data-cinematic", "true");
  const layout = await stage.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const speakers = element.querySelector(".immersive-table-speakers")!.getBoundingClientRect();
    const captions = element.querySelector(".immersive-captions")!.getBoundingClientRect();
    return { topSpace: speakers.top - bounds.top, bottomSpace: bounds.bottom - captions.bottom };
  });
  expect(layout.topSpace).toBeGreaterThan(30);
  expect(layout.bottomSpace).toBeGreaterThan(30);
  const beforeSpeakerChange = await dialog.locator(".immersive-table-speakers").boundingBox();
  await page.locator("audio").evaluate((element) => {
    (element as HTMLMediaElement).currentTime = 1.5;
    element.dispatchEvent(new Event("seeked"));
  });
  await expect(dialog.locator('.immersive-table-speaker[data-position="true"]')).toContainText("Speaker 2");
  const afterSpeakerChange = await dialog.locator(".immersive-table-speakers").boundingBox();
  expect(afterSpeakerChange).toEqual(beforeSpeakerChange);
  await page.mouse.move(100, 100);
  await expect(header).toBeVisible();
  await expect(dock).toBeVisible();
  await expect(rosterBar).toBeVisible();
  await page.keyboard.press("Tab");
  await dialog.getByRole("button", { name: "Pause audio" }).focus();
  await page.waitForTimeout(3200);
  await expect(dock).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Pause audio" })).toBeFocused();
  await dialog.getByRole("button", { name: "Pause audio" }).click();
  await page.waitForTimeout(3200);
  await expect(header).toBeVisible();
  await expect(dock).toBeVisible();
});

test("immersive position shows overlapping attribution while paused and keeps labels accessible", async ({ page }) => {
  await page.addInitScript(() => { HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable")); });
  await createFixture(page);
  await page.locator("audio").evaluate((element) => {
    Object.defineProperty(element, "error", { configurable: true, get: () => null });
    (element as HTMLMediaElement).currentTime = 2;
    element.dispatchEvent(new Event("seeked"));
  });
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  await dialog.getByRole("button", { name: "Single", exact: true }).click();
  const current = dialog.locator(".immersive-current-speaker");
  await expect(current).toHaveCount(2);
  await expect(dialog.getByText("Paused at this position")).toHaveClass(/immersive-sr-only/);
  await expect(dialog.locator('.immersive-current-speaker[data-active="true"]')).toHaveCount(0);
  await expect(dialog.locator('.immersive-captions [data-current="true"]').first()).toBeVisible();
  await dialog.getByRole("button", { name: "View labels" }).click();
  await expect(dialog.locator(".immersive-roster")).toBeVisible();
  await expect(dialog.locator('.immersive-person[data-position="true"]')).toHaveCount(2);
  await dialog.getByText("Timing unavailable", { exact: true }).click();
  await expect(dialog.locator(".immersive-untimed p").first()).toBeVisible();
  await page.setViewportSize({ width: 320, height: 568 });
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(await dialog.locator(".immersive-current-speakers").evaluate((element) => element.getBoundingClientRect().right <= window.innerWidth)).toBe(true);
});

test("immersive transcript pages through long recordings and returns to playback", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable"));
  });
  await createFixture(page, "speaker-review.wav", longFixtureMeeting());
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  const later = dialog.getByRole("button", { name: "Later", exact: true });
  while (await later.isEnabled()) await later.click();
  await expect(dialog.getByText("Long caption 120", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Follow paused")).toBeVisible();
  await dialog.getByRole("button", { name: "Jump to current" }).click();
  await expect(dialog.getByText("Following playback")).toBeVisible();
  await expect(dialog.getByText("Long caption 120", { exact: true })).toHaveCount(0);
});

test("immersive transcript resizes, searches the full meeting and returns to playback", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(() => { HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable")); });
  const fixture = longFixtureMeeting();
  fixture.segments.push(
    { ...fixture.segments[0], id: "60000000-0000-4000-8000-000000000001", start: 37.1, end: 37.3, speakerIds: [speakerIds[0]], text: "库存", originalText: "库存" },
    { ...fixture.segments[0], id: "60000000-0000-4000-8000-000000000002", start: 37.3, end: 37.5, speakerIds: [speakerIds[0]], text: "流程", originalText: "流程" },
  );
  await createFixture(page, "speaker-review.wav", fixture);
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  const panel = dialog.getByRole("complementary", { name: "Transcript" });
  const width = panel.getByRole("slider", { name: "Transcript panel width" });
  const original = await panel.evaluate((element) => element.getBoundingClientRect().width);
  await width.focus();
  await width.press("End");
  await expect(width).toHaveValue("45");
  expect(await panel.evaluate((element) => element.getBoundingClientRect().width)).toBeGreaterThan(original);
  await width.press("Home");
  await expect(width).toHaveValue("25");
  const search = panel.getByLabel("Search transcript");
  await search.fill("Long caption 120");
  await expect(panel.getByText("Search results · follow paused")).toBeVisible();
  await expect(panel.getByText("Caption groups 1–1 of 1")).toBeVisible();
  await panel.getByRole("button", { name: /Long caption 120/ }).click();
  await expect.poll(() => page.locator("audio").evaluate((element) => (element as HTMLMediaElement).currentTime)).toBeCloseTo(36.13, 2);
  await expect(dialog.getByRole("button", { name: "Play audio" })).toBeVisible();
  await search.fill("库存流程");
  await expect(panel.getByRole("button", { name: /库存流程/ })).toBeVisible();
  await search.fill("no trustworthy timing");
  await expect(panel.locator(".immersive-untimed p")).toContainText("no trustworthy timing");
  await expect(panel.getByText("Caption groups 0–0 of 0")).toBeVisible();
  const jump = panel.getByRole("button", { name: "Jump to current" });
  await jump.focus();
  await jump.press("Enter");
  await expect(search).toHaveValue("");
  await expect(panel.getByText("Following playback")).toBeVisible();
  await expect(jump).toBeFocused();
});

test("immersive responsive modes and stage shortcuts preserve playback", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => { HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable")); });
  await createFixture(page);
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  const stage = dialog.getByRole("region", { name: "Speaker and captions" });
  await expect(dialog.getByRole("button", { name: "Focus", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByRole("complementary", { name: "Transcript" })).toHaveCount(0);
  await stage.focus();
  await stage.press("Space");
  await expect(dialog.getByRole("button", { name: "Pause audio" })).toBeVisible();
  await stage.press("ArrowRight");
  await expect.poll(() => page.locator("audio").evaluate((element) => (element as HTMLMediaElement).currentTime)).toBeCloseTo(5, 1);
  await dialog.getByRole("button", { name: "Reading", exact: true }).click();
  const transcriptPanel = dialog.getByRole("complementary", { name: "Transcript" });
  await expect(transcriptPanel).toBeVisible();
  expect(await transcriptPanel.evaluate((element) => getComputedStyle(element).position)).toBe("absolute");
  await expect(transcriptPanel.getByLabel("Transcript panel width")).toBeHidden();
  expect(await transcriptPanel.getByLabel("Search transcript").evaluate((element) => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16);
  expect(await dialog.getByLabel("Playback speed").evaluate((element) => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16);
  expect(await transcriptPanel.locator(".immersive-transcript-list").evaluate((element) => element.clientHeight)).toBeGreaterThan(80);
  expect(await dialog.locator(".immersive-controls").evaluate((element) => element.getBoundingClientRect().bottom <= window.innerHeight + 1)).toBe(true);
  expect(await dialog.locator(".immersive-controls").evaluate((element) => element.getBoundingClientRect().height)).toBeLessThan(200);
  await expect(dialog.getByRole("button", { name: "Pause audio" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("immersive-mobile.png") });
  await dialog.getByRole("button", { name: "Focus", exact: true }).click();
  await expect(transcriptPanel).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Pause audio" })).toBeVisible();
  await page.setViewportSize({ width: 800, height: 900 });
  await dialog.getByRole("button", { name: "Reading", exact: true }).click();
  const layout = await dialog.evaluate((element) => {
    const stageBox = element.querySelector(".immersive-stage")!.getBoundingClientRect();
    const transcriptBox = element.querySelector(".immersive-transcript")!.getBoundingClientRect();
    return { stageBottom: stageBox.bottom, transcriptTop: transcriptBox.top };
  });
  expect(layout.transcriptTop).toBeGreaterThanOrEqual(layout.stageBottom - 1);
  await page.setViewportSize({ width: 1280, height: 900 });
  // Table is the default layout: the caption must sit below the table and stay inside the stage.
  await expect(dialog.getByRole("button", { name: "Table", exact: true })).toHaveAttribute("aria-pressed", "true");
  const tableLayout = await dialog.evaluate((element) => {
    const stageBox = element.querySelector(".immersive-stage")!.getBoundingClientRect();
    const tableBox = element.querySelector(".immersive-table-speakers")!.getBoundingClientRect();
    const captionBox = element.querySelector(".immersive-caption-content")!.getBoundingClientRect();
    return { stageBottom: stageBox.bottom, tableBottom: tableBox.bottom, captionTop: captionBox.top, captionBottom: captionBox.bottom };
  });
  expect(tableLayout.captionTop).toBeGreaterThanOrEqual(tableLayout.tableBottom - 1);
  expect(tableLayout.captionBottom).toBeLessThanOrEqual(tableLayout.stageBottom + 1);
  // The original caption-placement contract applies to the single-speaker view.
  await dialog.getByRole("button", { name: "Single", exact: true }).click();
  const desktop = await dialog.evaluate((element) => {
    const stageBox = element.querySelector(".immersive-stage")!.getBoundingClientRect();
    const transcriptBox = element.querySelector(".immersive-transcript")!.getBoundingClientRect();
    const caption = element.querySelector<HTMLElement>(".immersive-caption-content")!;
    const captionBox = caption.getBoundingClientRect();
    return { stageRight: stageBox.right, transcriptLeft: transcriptBox.left, captionTop: captionBox.top, stageCenter: stageBox.top + stageBox.height / 2, stageHeight: stageBox.height, captionHeight: caption.clientHeight, lineHeight: parseFloat(getComputedStyle(caption).lineHeight), captionWidth: caption.clientWidth, captionScrollWidth: caption.scrollWidth };
  });
  expect(desktop.stageRight).toBeLessThanOrEqual(desktop.transcriptLeft + 1);
  expect(desktop.captionTop).toBeLessThan(desktop.stageCenter + desktop.stageHeight * 0.2);
  expect(desktop.captionHeight).toBeLessThanOrEqual(desktop.lineHeight * 3 + 1);
  expect(desktop.captionScrollWidth).toBeLessThanOrEqual(desktop.captionWidth);
  await page.screenshot({ path: testInfo.outputPath("immersive-desktop.png") });
});

test("immersive speaker labels open the existing editor without restarting audio", async ({ page }) => {
  await page.addInitScript(() => { HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable")); });
  await createFixture(page);
  await page.getByRole("button", { name: "Playback mode", exact: true }).click();
  const audio = page.locator("audio");
  await audio.evaluate((element) => {
    Object.defineProperty(element, "error", { configurable: true, get: () => null });
    (element as HTMLMediaElement).currentTime = 1.5;
    element.dispatchEvent(new Event("seeked"));
  });
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  await dialog.getByRole("button", { name: "View labels" }).click();
  await dialog.getByRole("button", { name: "Edit speakers", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit speakers", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => audio.evaluate((element) => (element as HTMLMediaElement).currentTime)).toBeCloseTo(1.5, 2);
});

test("immersive follow keeps a whole top row and leaves manual scrolling alone", async ({ page }) => {
  await page.addInitScript(() => { HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable")); });
  await createFixture(page, "speaker-review.wav", longFixtureMeeting());
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  const audio = page.locator("audio");
  // Phones start in Focus mode with the transcript closed; this case is about the transcript list.
  if (await dialog.getByRole("button", { name: "Reading", exact: true }).getAttribute("aria-pressed") !== "true") await dialog.getByRole("button", { name: "Reading", exact: true }).click();
  const list = dialog.locator(".immersive-transcript-list");
  const seek = async (time: number) => audio.evaluate((element, value) => {
    Object.defineProperty(element, "error", { configurable: true, get: () => null });
    (element as HTMLMediaElement).currentTime = value;
    element.dispatchEvent(new Event("seeked"));
  }, time);
  await seek(12.15);
  const geometry = () => list.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const rows = [...element.querySelectorAll<HTMLElement>("[data-immersive-caption]")];
    const first = rows.find((row) => row.getBoundingClientRect().bottom > bounds.top + 1);
    const active = element.querySelector<HTMLElement>(".is-current");
    return { firstTop: first?.getBoundingClientRect().top ?? 0, top: bounds.top, activeBottom: active?.getBoundingClientRect().bottom ?? Infinity, bottom: bounds.bottom };
  });
  await expect.poll(async () => {
    const box = await geometry();
    return box.firstTop >= box.top - 1 && box.activeBottom <= box.bottom + 1;
  }).toBe(true);
  await list.dispatchEvent("wheel");
  await list.evaluate((element) => { element.scrollTop = 30; });
  const manualPosition = await list.evaluate((element) => element.scrollTop);
  await seek(12.42);
  await expect(dialog.getByText("Follow paused")).toBeVisible();
  expect(await list.evaluate((element) => element.scrollTop)).toBe(manualPosition);
  await dialog.getByRole("button", { name: "Jump to current" }).click();
  await expect.poll(async () => {
    const box = await geometry();
    return box.firstTop >= box.top - 1 && box.activeBottom <= box.bottom + 1;
  }).toBe(true);
});

test("immersive playback reports a failed play request", async ({ page }) => {
  await page.addInitScript(() => { HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable")); });
  await createFixture(page);
  await page.locator("audio").evaluate((element) => { (element as HTMLMediaElement).play = () => Promise.reject(new Error("blocked")); });
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  await dialog.getByRole("button", { name: "Play audio", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Playback could not start.");
});

test("immersive playback labels between-word context while paused", async ({ page }) => {
  await page.addInitScript(() => { HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable")); });
  const fixture = fixtureMeeting();
  fixture.segments[1].start = 0.8;
  await createFixture(page, "speaker-review.wav", fixture);
  await page.locator("audio").evaluate((element) => { (element as HTMLMediaElement).currentTime = 0.75; element.dispatchEvent(new Event("seeked")); });
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  await dialog.getByRole("button", { name: "Single", exact: true }).click();
  await expect(dialog.getByText("Between words · context only", { exact: true })).toHaveClass(/immersive-sr-only/);
  await expect(dialog.locator('.immersive-person[data-active="true"]')).toHaveCount(0);
  await expect(dialog.locator('.immersive-current-speaker[data-context="true"]')).toContainText("Speaker 1");
  await expect(dialog.locator('.immersive-current-speaker[data-active="true"]')).toHaveCount(0);
});

test("immersive retains only inactive speaker context through a short same-speaker gap", async ({ page }) => {
  await page.addInitScript(() => { HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable")); });
  const fixture = fixtureMeeting();
  fixture.segments[1].start = 0.8;
  fixture.segments[2].start = 1.6;
  await createFixture(page, "speaker-review.wav", fixture);
  const before = sourceSnapshot(await storedMeeting(page));
  const audio = page.locator("audio");
  const seek = async (time: number) => audio.evaluate((element, value) => {
    Object.defineProperty(element, "error", { configurable: true, get: () => null });
    (element as HTMLMediaElement).currentTime = value;
    element.dispatchEvent(new Event("seeked"));
  }, time);
  await seek(0.5);
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  await dialog.getByRole("button", { name: "Single", exact: true }).click();
  await dialog.getByRole("button", { name: "Play audio" }).click();
  await expect(dialog.locator('.immersive-current-speaker[data-active="true"]')).toContainText("Speaker 1");
  const activeHeight = await dialog.locator(".immersive-current-speaker").evaluate((element) => element.getBoundingClientRect().height);
  await seek(0.75);
  const card = dialog.locator('.immersive-current-speaker[data-context="true"]');
  await expect(card).toContainText("Speaker 1");
  await expect(card).toContainText("Context only");
  await expect(dialog.getByText("Between words · context only", { exact: true })).toHaveClass(/immersive-sr-only/);
  await expect(card.locator(".immersive-sr-only")).toHaveText("Context only");
  expect(await card.evaluate((element) => element.getBoundingClientRect().height)).toBe(activeHeight);
  await expect(dialog.locator('.immersive-current-speaker[data-active="true"]')).toHaveCount(0);
  await expect(dialog.locator('.immersive-captions [data-current="true"]')).toHaveCount(0);
  await seek(1.0);
  await expect(dialog.locator('.immersive-current-speaker[data-active="true"]')).toContainText("Speaker 1");
  await seek(1.5);
  await expect(dialog.locator('.immersive-current-speaker[data-context="true"]')).toContainText("Last caption · not current speech");
  await expect(dialog.locator(".immersive-captions")).toContainText("The opening turn continues");
  await expect(dialog.locator('.immersive-current-speaker[data-active="true"]')).toHaveCount(0);
  await expect(dialog.locator('.immersive-captions [data-current="true"]')).toHaveCount(0);
  await seek(1.7);
  await expect(dialog.locator('.immersive-current-speaker[data-active="true"]')).toContainText("Speaker 2");
  await seek(2.0);
  await expect(dialog.locator('.immersive-current-speaker[data-active="true"]')).toHaveCount(2);
  await seek(3.0);
  await expect(dialog.locator('.immersive-current-speaker[data-context="true"]')).toHaveCount(2);
  await expect(dialog.locator(".immersive-captions")).toContainText("overlap briefly");
  await dialog.getByRole("button", { name: "Pause audio" }).click();
  await expect(dialog.getByText("Paused at this position")).toHaveClass(/immersive-sr-only/);
  await seek(0);
  await expect(dialog.locator(".immersive-current-speaker")).toHaveCount(0);
  await expect(dialog.locator(".immersive-captions p")).toHaveCount(0);
  expect(sourceSnapshot(await storedMeeting(page))).toBe(before);
});

test("immersive highlights follow the real media clock without timeupdate", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "This native audio clock probe uses Chromium's WAV decoder.");
  await page.addInitScript(() => {
    (window as Window & { nativeFixturePlay?: typeof HTMLMediaElement.prototype.play }).nativeFixturePlay = HTMLMediaElement.prototype.play;
    HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable"));
  });
  const fixture = fixtureMeeting();
  fixture.segments = Array.from({ length: 16 }, (_, index) => ({
    ...fixture.segments[0],
    id: index === 0 ? firstSegmentId : `50000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    start: 0.2 + index * 0.2,
    end: 0.2 + (index + 1) * 0.2,
    text: `word${index}`,
    originalText: `word${index}`,
  }));
  await createFixture(page, "clock-fixture.wav", fixture, true);
  const audio = page.locator("audio");
  await audio.evaluate((element) => {
    const media = element as HTMLMediaElement;
    const nativePlay = (window as Window & { nativeFixturePlay?: typeof media.play }).nativeFixturePlay;
    if (!nativePlay) throw new Error("Native audio play method is unavailable.");
    media.play = nativePlay;
    media.addEventListener("timeupdate", (event) => event.stopImmediatePropagation(), true);
    media.currentTime = 0.2;
    media.dispatchEvent(new Event("seeked"));
  });
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  await dialog.getByRole("button", { name: "Play audio" }).click();
  const sample = await page.evaluate(async () => {
    const media = document.querySelector<HTMLAudioElement>("audio")!;
    const samples: number[] = [];
    let frames = 0;
    let maxObservationDelayMs = 0;
    const deadline = performance.now() + 7000;
    await new Promise<void>((resolve, reject) => {
      // Observe the completed rendering turn, after the application's clock rAF
      // and React commit. Two independent rAF callbacks have no fixed order.
      const tick = (frameTime: number) => {
        let laterFrame = false;
        const guard = requestAnimationFrame(() => { laterFrame = true; });
        setTimeout(() => {
          cancelAnimationFrame(guard);
          const time = media.currentTime;
          const index = Math.floor((time - 0.2) / 0.2);
          if (laterFrame && index >= 1 && index < 14) {
            reject(new Error(`Caption observation crossed into a later rendering frame at ${time}s.`));
            return;
          }
          maxObservationDelayMs = Math.max(maxObservationDelayMs, performance.now() - frameTime);
          const marked = document.querySelector<HTMLElement>('.immersive-captions [data-current="true"]')?.textContent?.trim();
          if (index >= 1 && index < 14) {
            frames += 1;
            if (marked !== `word${index}`) samples.push(time - (0.2 + index * 0.2));
          }
          if (time >= 3) resolve();
          else if (performance.now() > deadline) reject(new Error("Native audio did not advance."));
          else requestAnimationFrame(tick);
        }, 0);
      };
      requestAnimationFrame(tick);
    });
    media.pause();
    return { frames, mismatches: samples.length, maxSeconds: Math.max(0, ...samples), maxObservationDelayMs };
  });
  console.log(`Native synthetic highlight clock: ${JSON.stringify(sample)}`);
  expect(sample.frames).toBeGreaterThan(20);
  expect(sample.mismatches).toBeLessThan(sample.frames / 2);
  expect(sample.maxSeconds).toBeLessThan(0.12);
});

test("immersive view remains usable offline with a mocked local player", async ({ page, context }) => {
  await page.addInitScript(() => { HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable")); });
  await createFixture(page);
  await context.setOffline(true);
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Play audio", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Pause audio", exact: true })).toBeVisible();
  await expect(page.locator("audio")).toHaveCount(1);
});

test("immersive playback stops an explicitly loaded reference video before audio", async ({ page }) => {
  await page.addInitScript(() => { HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable")); });
  await createFixture(page, "The State of Startups [yslXlV2BP_Y].mp3");
  await page.getByRole("button", { name: "Playback mode", exact: true }).click();
  await page.locator(".playback-reference summary").click();
  await page.getByRole("button", { name: "Use filename suggestion", exact: true }).click();
  await page.getByRole("button", { name: "Save reference", exact: true }).click();
  await page.route("https://www.youtube-nocookie.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "fixture" }));
  await page.getByRole("button", { name: "Watch this sample", exact: true }).click();
  await expect(page.locator('iframe[title="Reference video"]')).toHaveCount(1);
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  await page.getByRole("dialog", { name: "Immersive playback" }).getByRole("button", { name: "Play audio", exact: true }).click();
  await expect(page.locator('iframe[title="Reference video"]')).toHaveCount(0);
});

test("immersive controls are available in Simplified Chinese", async ({ page }) => {
  await page.addInitScript(() => { HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable")); });
  await createFixture(page);
  const meetingHash = new URL(page.url()).hash;
  await page.getByRole("link", { name: "Settings & API keys" }).click();
  await page.getByRole("tab", { name: "Appearance", exact: true }).click();
  await page.getByLabel("Display language / 显示语言").selectOption("zh-CN");
  await page.getByRole("button", { name: "保存设置", exact: true }).click();
  await expect(page.getByRole("button", { name: "已保存在此设备", exact: true })).toBeVisible();
  await page.evaluate((hash) => { location.hash = hash; }, meetingHash);
  await page.getByRole("tab", { name: /说话人/ }).click();
  await page.getByRole("button", { name: "沉浸式播放", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "沉浸式播放" });
  await expect(dialog.getByRole("button", { name: "退出沉浸模式" })).toBeVisible();
  await expect(dialog.getByLabel("播放速度")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "阅读", exact: true })).toBeVisible();
  await expect(dialog.getByLabel("搜索转录")).toBeVisible();
});

test("unsaved speaker drafts stay guarded across playback mode", async ({ page }) => {
  await createFixture(page);
  const name = page.getByLabel("Name for speaker 1", { exact: true });
  await name.fill("Draft speaker");
  await expect(page.locator('.speaker-review-dirty-sentinel[data-unsaved-edit="true"]')).toHaveCount(1);
  await page.getByRole("button", { name: "Playback mode", exact: true }).click();
  await expect(page.locator('.speaker-review-dirty-sentinel[data-unsaved-edit="true"]')).toHaveCount(1);
  await page.getByRole("button", { name: "Edit speakers", exact: true }).click();
  await expect(name).toHaveValue("Draft speaker");
  await page.getByRole("button", { name: "Save name", exact: true }).first().click();
  await expect(page.locator('.speaker-review-dirty-sentinel[data-unsaved-edit="true"]')).toHaveCount(0);
});

test("unsaved reference drafts stay guarded across playback mode", async ({ page }) => {
  const youtubeRequests: string[] = [];
  page.on("request", (request) => {
    if (/youtube(?:-nocookie)?\.com|youtu\.be/i.test(request.url())) youtubeRequests.push(request.url());
  });
  await createFixture(page);
  const playbackMode = page.getByRole("button", { name: "Playback mode", exact: true });
  const namingMode = page.getByRole("button", { name: "Edit speakers", exact: true });
  await expect(page.getByText("See the people in the source video", { exact: true })).toHaveCount(0);
  await playbackMode.click();
  await page.locator(".playback-reference summary").click();
  const url = page.getByLabel("YouTube URL", { exact: true });
  const referenceModeNotice = page.locator('.speaker-review-panel > p.notice.sand[role="alert"]');
  await url.fill("https://www.youtube.com/watch?v=yslXlV2BP_Y");
  await expect(page.locator('.reference-video[data-unsaved-edit="true"]')).toHaveCount(1);
  await namingMode.click();
  await expect(namingMode).toHaveAttribute("aria-pressed", "false");
  await expect(playbackMode).toHaveAttribute("aria-pressed", "true");
  await expect(url).toHaveValue("https://www.youtube.com/watch?v=yslXlV2BP_Y");
  await expect(referenceModeNotice).toContainText(
    "Save or reset your video reference draft before switching modes.",
  );
  expect(youtubeRequests).toEqual([]);

  await url.fill("");
  await expect(page.locator('.reference-video[data-unsaved-edit="true"]')).toHaveCount(0);
  await namingMode.click();
  await expect(namingMode).toHaveAttribute("aria-pressed", "true");
  await expect(referenceModeNotice).toHaveCount(0);
  expect(youtubeRequests).toEqual([]);

  await playbackMode.click();
  await page.locator(".playback-reference summary").click();
  await expect(url).toHaveValue("");
  await expect(referenceModeNotice).toHaveCount(0);
});

test("sample playback and name confirmation keep the identity review explicit", async ({ page }) => {
  await createFixture(page);
  await seedMemoFixture(page);
  await page.reload();
  await page.getByRole("tab", { name: /Speakers/ }).click();
  await page.getByRole("button", { name: "Edit speakers", exact: true }).click();
  const name = page.getByLabel("Name for speaker 1", { exact: true });
  const revisionBeforeWhitespace = (await storedMeeting(page) as { revision: number }).revision;
  await name.fill(" Speaker 1 ");
  const saveName = page.getByRole("button", { name: "Save name", exact: true }).first();
  await expect(saveName).toBeEnabled();
  await saveName.click();
  await expect(name).toHaveValue("Speaker 1");
  await expect(name).toHaveAttribute("data-unsaved-edit", "false");
  expect((await storedMeeting(page) as { revision: number }).revision).toBe(revisionBeforeWhitespace);
  const sample = page.getByRole("button", { name: "Sample 1", exact: true }).first();
  await expect(sample).toBeEnabled();
  await sample.click();
  await expect(page.locator(".speaker-queue-item")).toHaveCount(2);
  await name.fill(" Alex ");
  await page.getByRole("button", { name: "Confirm name", exact: true }).first().click();
  await expect(page.locator(".speaker-queue-item")).toHaveCount(1);
  await expect(page.getByLabel("Name for speaker 2", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Confirmed", exact: true }).click();
  await expect(name).toHaveValue("Alex");
  await page.getByRole("tab", { name: /Meeting notes/ }).click();
  await expect(page.getByText("Source details changed after these notes were generated.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "View current transcript", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Generate another version", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "View current transcript", exact: true }).click();
  await expect(page.getByRole("tab", { name: /Transcript/ })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: /Meeting notes/ }).click();
  await page.getByRole("button", { name: "Evidence Review", exact: true }).click();
  await page.locator(".original-text").first().locator("summary").click();
  await expect(page.getByText("Original generated summary", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: /Transcript/ }).click();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.getByRole("tab", { name: /Speakers/ }).click();
  await page.getByRole("button", { name: "Edit speakers", exact: true }).click();
  await expect(page.getByLabel("Name for speaker 1", { exact: true })).toHaveValue("Speaker 1");
  await expect(page.locator(".speaker-queue-item")).toHaveCount(2);
  await page.reload();
  await page.getByRole("tab", { name: /Speakers/ }).click();
  await page.getByRole("button", { name: "Edit speakers", exact: true }).click();
  await expect(page.getByLabel("Name for speaker 1", { exact: true })).toHaveValue("Speaker 1");
});

test("long playback lists keep manual paging and nearest gap/end anchors", async ({ page }) => {
  await createFixture(page, "long-fixture.wav", longFixtureMeeting());
  await page.getByRole("button", { name: "Playback mode", exact: true }).click();
  const playback = page.locator(".playback-mode");
  const list = playback.locator(".playback-transcript-list");
  await expect(list.locator("button")).toHaveCount(80);
  await page.getByRole("button", { name: "Load later", exact: true }).click();
  const pagedFirst = await list.locator("button").first().textContent();
  expect(pagedFirst).toContain("Long caption");
  await list.evaluate((element) => {
    element.dispatchEvent(new WheelEvent("wheel", { deltaY: 300, bubbles: true }));
    element.scrollTop = element.scrollHeight;
    element.dispatchEvent(new Event("scroll", { bubbles: true }));
  });
  await expect(page.getByRole("button", { name: "Follow playback", exact: true })).toBeVisible();
  await expect(list.locator("button").first()).toHaveText(pagedFirst!);
  // WebKit may adjust the scroll anchor after the caption window changes.
  // This layout-driven scroll is not a new user gesture and must not cancel follow.
  await list.evaluate(element => {
    const chip = document.querySelector(".playback-follow-chip")!;
    const observer = new MutationObserver(() => {
      if (!chip.classList.contains("is-following")) return;
      observer.disconnect();
      element.scrollTop = 200;
      element.dispatchEvent(new Event("scroll", {bubbles: true}));
    });
    observer.observe(chip, {attributes: true, attributeFilter: ["class"]});
  });
  await page.getByRole("button", { name: "Follow playback", exact: true }).click();
  await expect(playback.locator(".playback-follow-chip")).toHaveText("Following playback");
  await expect(list.locator("button").first()).toContainText("The first speaker");
  const audio = page.locator("audio");
  await audio.evaluate((element) => {
    const media = element as HTMLMediaElement;
    media.currentTime = 20.435;
    media.dispatchEvent(new Event("timeupdate", { bubbles: true }));
  });
  await expect(list.locator(".is-active")).toHaveCount(0);
  // The window keeps its place until the playhead is well away from it, but must still contain the nearest caption.
  await expect(list.locator("button").filter({ hasText: "Long caption" })).not.toHaveCount(0);
  await audio.evaluate((element) => {
    const media = element as HTMLMediaElement;
    media.currentTime = 39;
    media.dispatchEvent(new Event("timeupdate", { bubbles: true }));
  });
  await expect(list.locator(".is-active")).toHaveCount(0);
  await expect(list.locator("button").last()).toContainText("Long caption 120");
  await list.hover();
  await expect(playback.locator(".playback-follow-chip")).toHaveText("Following playback");
  await page.mouse.wheel(0, 160);
  await expect(playback.locator(".playback-follow-chip")).toHaveText("Follow paused");
});

test("workspace actions and count labels explain their units", async ({ page }) => {
  await createFixture(page);
  await expect(page.getByRole("button", { name: "Edit meeting details", exact: true })).toHaveAttribute(
    "data-tooltip",
    "Edit meeting details",
  );
  await expect(page.getByRole("button", { name: "Delete meeting", exact: true })).toHaveAttribute(
    "data-tooltip",
    "Delete meeting and local recording",
  );
  await expect(page.getByRole("group", { name: "Recording details", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Transcript, \d+ passages/ })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Speakers, \d+ speakers/ })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Meeting notes, \d+ items/ })).toBeVisible();
  await page.getByRole("tab", { name: /Meeting notes/ }).click();
  await expect(page.getByRole("button", { name: "Generate meeting notes", exact: true })).toHaveAttribute(
    "title",
    "Creates a separate version; provider charges may apply.",
  );
});

test("filename video suggestion does not load YouTube until the user watches", async ({ page }) => {
  const youtubeRequests: string[] = [];
  page.on("request", (request) => {
    if (/youtube(?:-nocookie)?\.com|youtu\.be/i.test(request.url())) youtubeRequests.push(request.url());
  });
  await createFixture(page, "The State of Startups in 2026 [yslXlV2BP_Y].mp3");
  await page.getByRole("button", { name: "Sample 1", exact: true }).first().click();
  await page.getByRole("button", { name: "Playback mode", exact: true }).click();
  await page.locator(".playback-reference summary").click();
  await expect(page.getByRole("button", { name: "Use filename suggestion", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Use filename suggestion", exact: true }).click();
  await expect(page.getByLabel("YouTube URL", { exact: true })).toHaveValue(/yslXlV2BP_Y/);
  expect(youtubeRequests).toEqual([]);
  await page.getByLabel("Audio-to-video offset (seconds)", { exact: true }).fill("5");
  await page.getByRole("button", { name: "Save reference", exact: true }).click();
  await expect(page.getByRole("button", { name: "Watch this sample", exact: true })).toBeEnabled();
  await page.route("https://www.youtube-nocookie.com/**", async (route) => {
    await route.fulfill({ status: 200, contentType: "text/html", body: "<title>fixture</title>" });
  });
  await page.getByRole("button", { name: "Watch this sample", exact: true }).click();
  await expect(page.locator('iframe[title="Reference video"]')).toHaveAttribute("src", /youtube-nocookie\.com\/embed\/yslXlV2BP_Y/);
  await expect(page.locator('iframe[title="Reference video"]')).toHaveAttribute("src", /start=5/);
  await expect(page.locator('iframe[title="Reference video"]')).toHaveAttribute("src", /end=\d+/);
  await expect(page.getByText("Reference video loaded", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Play audio", exact: true }).click();
  await expect(page.locator('iframe[title="Reference video"]')).toHaveCount(0);
  await page.getByText("Export", { exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Meeting JSON (no audio)", exact: true }).click();
  const exported = await download;
  const exportedText = await exported.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of exportedText!) chunks.push(Buffer.from(chunk));
  const exportedMeeting = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  expect(exportedMeeting.referenceVideo).toEqual({
    youtubeId: "yslXlV2BP_Y",
    offsetSeconds: 5,
  });
  await page.reload();
  await page.getByRole("tab", { name: /Speakers/ }).click();
  await page.getByRole("button", { name: "Playback mode", exact: true }).click();
  await page.locator(".playback-reference summary").click();
  await expect(page.getByLabel("Audio-to-video offset (seconds)", { exact: true })).toHaveValue("5");
});

test("speaker review stays usable on a narrow viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await createFixture(page);
  const stage = page.locator(".speaker-review-workspace");
  const box = await stage.boundingBox();
  expect(box?.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  const violationDetails = result.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    help: violation.help,
    nodes: violation.nodes.map((node) => ({
      target: node.target,
      html: node.html,
      summary: node.failureSummary,
    })),
  }));
  expect(result.violations.map((violation) => violation.id), JSON.stringify(violationDetails)).toEqual([]);
  const transcript = page.getByRole("region", { name: "Related transcript", exact: true });
  await transcript.focus();
  await expect(transcript).toBeFocused();
  await page.getByLabel("Name for speaker 1", { exact: true }).focus();
  await expect(page.getByLabel("Name for speaker 1", { exact: true })).toBeFocused();
});

test("speaker mode buttons retain readable contrast throughout a mode switch", async ({ page }) => {
  await createFixture(page);
  const result = await page.locator(".speaker-mode-switch").evaluate(async (group) => {
    await Promise.all(group.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => undefined)));
    const luminance = (values: number[]) => values.reduce((sum, value, index) => {
      const s = value / 255;
      return sum + (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][index];
    }, 0);
    const rgb = (color: string) => color.match(/[\d.]+/g)!.map(Number);
    const observed: number[] = [];
    const transitions: string[] = [];
    const animations: string[] = [];
    const buttons = [...group.querySelectorAll("button")];
    const sample = () => {
      for (const button of buttons) {
        const style = getComputedStyle(button);
        transitions.push(style.transitionProperty);
        animations.push(style.animationName);
        const foreground = luminance(rgb(style.color).slice(0, 3));
        const background = rgb(style.backgroundColor);
        const alpha = background[3] ?? 1;
        const behind = rgb(getComputedStyle(group).backgroundColor);
        const blended = background.slice(0, 3).map((value, index) => value * alpha + behind[index] * (1 - alpha));
        const back = luminance(blended);
        observed.push((Math.max(foreground, back) + 0.05) / (Math.min(foreground, back) + 0.05));
      }
    };
    sample();
    buttons[0].click();
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    sample();
    await Promise.all(group.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => undefined)));
    sample();
    return { observed, transitions, animations };
  });
  // Foreground/background change immediately; if animated colors are introduced,
  // explicitly sample those animations rather than silently losing transition coverage.
  expect(result.transitions.flatMap((value) => value.split(",").map((property) => property.trim()))).not.toEqual(expect.arrayContaining(["all"]));
  expect(result.transitions.flatMap((value) => value.split(",").map((property) => property.trim()))).not.toEqual(expect.arrayContaining(["color"]));
  expect(result.transitions.flatMap((value) => value.split(",").map((property) => property.trim()))).not.toEqual(expect.arrayContaining(["background"]));
  expect(result.transitions.flatMap((value) => value.split(",").map((property) => property.trim()))).not.toEqual(expect.arrayContaining(["background-color"]));
  expect(result.animations.every((value) => value === "none")).toBe(true);
  expect(result.observed).toHaveLength(6);
  expect(Math.min(...result.observed)).toBeGreaterThanOrEqual(4.5);
});

test("playback mode exposes gap jump, direct speaker rename focus, video badge, and WCAG AA compliance", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await createFixture(page, "The State of Startups in 2026 [yslXlV2BP_Y].mp3");
  await expect(page.getByText("0 / 2 confirmed", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Playback mode", exact: true }).click();
  const playback = page.locator(".playback-mode");
  await expect(playback).toBeVisible();
  await expect(playback.locator(".playback-reference-badge")).toHaveText("Video ID suggested");

  // Silent gap at 0.0s offers a quick-jump action to the next speech at 0.1s
  const nextSpeech = playback.getByRole("button", { name: /Next speech/ });
  await expect(nextSpeech).toBeVisible();
  await nextSpeech.click();
  await expect.poll(() => page.locator("audio").evaluate((el) => (el as HTMLMediaElement).paused)).toBe(true);
  await expect
    .poll(() => page.locator("audio").evaluate((el) => (el as HTMLMediaElement).currentTime))
    .toBeGreaterThanOrEqual(0.1);

  await playback.locator(".playback-caption-row").last().click();
  await expect.poll(() => page.locator("audio").evaluate((el) => (el as HTMLMediaElement).paused)).toBe(true);
  await expect(playback.locator('[data-fragment-active="true"]')).not.toHaveCount(0);

  // Verify WCAG 2.1 AA compliance inside Playback mode
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(axe.violations.map((v) => v.id), JSON.stringify(axe.violations)).toEqual([]);

  // Clicking Speaker 2 card switches to Edit speakers and focuses Speaker 2 input
  await playback.locator(".playback-speaker").nth(1).click();
  await expect(page.getByRole("button", { name: "Edit speakers", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByLabel("Name for speaker 2", { exact: true })).toBeFocused();
});

test("following playback does not reflow rows or swap the caption window on every caption", async ({ page }) => {
  test.setTimeout(120_000);
  await createFixture(page, "long-fixture.wav", longFixtureMeeting());
  await page.getByRole("button", { name: "Playback mode", exact: true }).click();
  const list = page.locator(".playback-mode .playback-transcript-list");
  await expect(list.locator("button")).toHaveCount(80);
  await expect(page.getByText("Following playback", { exact: true })).toBeVisible();
  const audio = page.locator("audio");
  const heights = new Map<string, number>();
  let heightChanges = 0;
  let windowSwaps = 0;
  let scrollMoves = 0;
  let previousFirst = "";
  let previousTop = -1;
  for (let time = 0.3; time < 38; time += 0.25) {
    await audio.evaluate((element, value) => {
      const media = element as HTMLMediaElement;
      media.currentTime = value;
      media.dispatchEvent(new Event("timeupdate", { bubbles: true }));
    }, time);
    const sample = await list.evaluate((element) => ({
      top: element.scrollTop,
      first: element.querySelector("button")?.getAttribute("data-caption-id") ?? "",
      rows: [...element.querySelectorAll("button")].map((row) => [row.getAttribute("data-caption-id") ?? "", row.getBoundingClientRect().height] as const),
    }));
    if (previousFirst && sample.first !== previousFirst) windowSwaps += 1;
    if (previousTop >= 0 && Math.abs(sample.top - previousTop) > 0.5) scrollMoves += 1;
    previousFirst = sample.first;
    previousTop = sample.top;
    for (const [id, height] of sample.rows) {
      const known = heights.get(id);
      if (known !== undefined && Math.abs(known - height) > 0.5) heightChanges += 1;
      heights.set(id, height);
    }
  }
  console.log(JSON.stringify({ heightChanges, windowSwaps, scrollMoves }));
  expect(heightChanges).toBe(0);
  expect(windowSwaps).toBeLessThanOrEqual(6);
});

test("nothing around the captions moves or resizes while people talk, pause and switch speakers", async ({ page }) => {
  test.setTimeout(120_000);
  await createFixture(page, "long-fixture.wav", longFixtureMeeting());
  await page.getByRole("button", { name: "Playback mode", exact: true }).click();
  const selectors = [
    ".playback-stage", ".playback-stage-heading", ".playback-state", ".playback-gap", ".playback-current-content", ".live-caption-head",
    ".playback-roster", ".playback-stage-footer", ".playback-transcript-panel", ".playback-transcript-head",
    ".playback-transcript-list", ".playback-transcript-paging", ".audio-player", ".audio-player input[type=range]",
    ".audio-player .play-button", ".audio-player select",
  ];
  const speakerCount = await page.locator(".playback-speaker").count();
  const audio = page.locator("audio");
  const baseline = new Map<string, string>();
  const moved: string[] = [];
  const snapshot = () => page.evaluate(({ selectors: list }) => {
    const out: Record<string, string> = { scrollY: String(Math.round(window.scrollY)) };
    for (const selector of list) {
      document.querySelectorAll(selector).forEach((element, index) => {
        const box = element.getBoundingClientRect();
        out[`${selector}#${index}`] = [box.x, box.y, box.width, box.height].map((value) => Math.round(value * 10) / 10).join(",");
      });
    }
    document.querySelectorAll(".playback-speaker").forEach((element, index) => {
      const box = element.getBoundingClientRect();
      out[`.playback-speaker#${index}`] = [box.x, box.y, box.width, box.height].map((value) => Math.round(value * 10) / 10).join(",");
    });
    return out;
  }, { selectors });
  let step = 0;
  for (let time = 0.1; time < 39; time += 0.2) {
    await audio.evaluate((element, value) => {
      const media = element as HTMLMediaElement;
      media.currentTime = value;
      media.dispatchEvent(new Event("timeupdate", { bubbles: true }));
    }, time);
    if (step % 9 === 0) await audio.evaluate((element) => void (element as HTMLMediaElement).play());
    if (step % 9 === 5) await audio.evaluate((element) => (element as HTMLMediaElement).pause());
    step += 1;
    const sample = await snapshot();
    for (const [key, value] of Object.entries(sample)) {
      if (!baseline.has(key)) baseline.set(key, value);
      else if (baseline.get(key) !== value) moved.push(`${key}: ${baseline.get(key)} -> ${value} at ${time.toFixed(1)}s`);
    }
  }
  expect(speakerCount).toBeGreaterThan(0);
  expect(moved.slice(0, 12)).toEqual([]);
});

// A meeting shaped like a long chunked recording: 19 per-part speakers and captions from 2 to 30 words.
function immersiveLayoutMeeting() {
  const base = fixtureMeeting();
  const parts = [4, 5, 3, 4, 3];
  const ids: string[] = [];
  const speakers = parts.flatMap((count, part) => Array.from({ length: count }, (_, i) => {
    const index = ids.length;
    const id = index < 2 ? speakerIds[index] : `33333333-3333-4333-8333-${String(index + 1).padStart(12, "0")}`;
    ids.push(id);
    return { id, name: `Speaker ${i + 1} (part ${part + 1})`, confirmed: false, sourceLabels: ["fixture"] };
  }));
  const words = ["I", "think", "we're", "seeing", "companies", "try", "many", "different", "things", "during", "the", "batch", "happening?", "Absolutely", "historically", "direction"];
  const order = [0, 7, 13, 18, 2, 9, 16, 5, 11, 1, 14, 6, 17, 3];
  const counts = [4, 22, 7, 30, 3, 16, 9, 26, 5, 18, 2, 12, 28, 6];
  const segments = [...base.segments];
  let time = 3;
  let n = 0;
  order.forEach((speakerIndex, captionIndex) => {
    for (let word = 0; word < counts[captionIndex]; word++) {
      const text = words[(n + word) % words.length];
      segments.push({ id: `40000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, revision: 1, start: time, end: time + 0.14, speakerIds: [ids[speakerIndex]], originalText: text, text, reviewed: false, parents: [] });
      time += 0.14;
    }
    time += 0.4;
  });
  return { meeting: { ...base, speakers, segments }, end: time };
}

test("immersive view keeps its layout while speakers, captions and highlights change", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1550, height: 890 });
  await page.addInitScript(() => {
    let active: Element | null = null;
    Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => active });
    HTMLElement.prototype.requestFullscreen = function () { active = document.querySelector(".immersive"); document.dispatchEvent(new Event("fullscreenchange")); return Promise.resolve(); };
    document.exitFullscreen = () => { active = null; document.dispatchEvent(new Event("fullscreenchange")); return Promise.resolve(); };
  });
  const { meeting, end } = immersiveLayoutMeeting();
  await createFixture(page, "long-fixture.wav", meeting);
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".immersive-person")).toHaveCount(19);
  await expect(dialog.getByRole("group", { name: "Speaker layout" })).toHaveCount(0);
  await expect(dialog.getByRole("group", { name: "Speaker attribution and context" })).toBeVisible();
  const audio = page.locator("audio");
  const measure = () => page.evaluate(() => {
    const box = (selector: string) => document.querySelector(selector)?.getBoundingClientRect();
    const row = document.querySelector(".immersive-transcript-list button.is-current");
    const fragments = row?.querySelector("span:nth-child(2)")?.children;
    const last = fragments?.[fragments.length - 1];
    const captions = document.querySelector(".immersive-captions");
    const word = captions?.querySelector('[data-current="true"]');
    const area = captions?.getBoundingClientRect();
    const spot = word?.getBoundingClientRect();
    return {
      layout: [box(".immersive-roster-bar")?.top, box(".immersive-current-speakers")?.top, box(".immersive-current-speakers")?.height, box(".immersive-status")?.top, box(".immersive-status")?.height, box(".immersive-captions")?.top, box(".immersive-captions")?.height, box(".immersive-controls")?.top],
      rowId: row?.getAttribute("data-immersive-caption") ?? null,
      lastWordLeft: last && row ? last.getBoundingClientRect().left - row.getBoundingClientRect().left : null,
      wordInCaptionArea: area && spot ? spot.bottom <= area.bottom + 1 && spot.top >= area.top - 1 : null,
    };
  });
  const sweep = async () => {
    const first = (await measure()).layout;
    let layoutMoves = 0;
    let wordJitter = 0;
    let withWord = 0;
    let wordHidden = 0;
    let previous: Awaited<ReturnType<typeof measure>> | null = null;
    for (let time = 3; time < end; time += 0.5) {
      await audio.evaluate((element, value) => { const media = element as HTMLMediaElement; media.currentTime = value; media.dispatchEvent(new Event("timeupdate")); }, time);
      const now = await measure();
      if (now.layout.some((value, index) => Math.abs((value ?? 0) - (first[index] ?? 0)) > 0.5)) layoutMoves++;
      if (previous && now.rowId && previous.rowId === now.rowId && now.lastWordLeft !== null && previous.lastWordLeft !== null && Math.abs(now.lastWordLeft - previous.lastWordLeft) > 0.5) wordJitter++;
      if (now.wordInCaptionArea !== null) { withWord++; if (!now.wordInCaptionArea) wordHidden++; }
      previous = now;
    }
    return { layoutMoves, wordJitter, withWord, wordHidden };
  };
  // The roster, status lines, captions area and controls must stay exactly where they were at the start, whichever
  // speaker is active and however long the caption is; the highlight must not move the words after it; and the word
  // being spoken must stay inside the captions area, which scrolls on its own.
  await dialog.getByRole("button", { name: "Play audio" }).click();
  // Keep the controls visible while this sweep isolates layout changes caused by captions and speaker changes.
  await page.keyboard.press("Tab");
  await dialog.getByRole("button", { name: "Pause audio" }).focus();
  const playing = await sweep();
  expect(playing).toMatchObject({ layoutMoves: 0, wordJitter: 0, wordHidden: 0 });
  expect(playing.withWord).toBeGreaterThan(50);
  await dialog.getByRole("button", { name: "Pause audio" }).click();
  const paused = await sweep();
  expect(paused).toMatchObject({ layoutMoves: 0, wordJitter: 0, wordHidden: 0 });
});

test("speaker queue filters, compares samples, and preserves separate name confirmation", async ({ page }) => {
  await createFixture(page);
  const queue = page.getByRole("region", { name: "Speaker review queue" });
  await expect(queue.locator(".speaker-queue-item")).toHaveCount(2);
  await expect(page.locator(".speaker-review-card")).toHaveCount(1);
  await page.getByLabel("Search speakers").fill(speakerIds[1]);
  await expect(queue.locator(".speaker-queue-item")).toHaveCount(1);
  await queue.locator(".speaker-queue-select").click();
  await expect(page.getByLabel("Name for speaker 2", { exact: true })).toBeVisible();
  await page.getByLabel("Search speakers").fill("");
  await page.getByLabel("Compare with speaker").selectOption(speakerIds[0]);
  await expect(page.locator(".speaker-comparison")).toContainText(speakerIds[0]);
  await expect(page.locator(".speaker-comparison").getByRole("button", { name: "Sample 1" })).toBeEnabled();
  await page.getByLabel("Name for speaker 2", { exact: true }).fill("Casey");
  await page.getByRole("button", { name: "Save name", exact: true }).click();
  await expect(page.locator(".speaker-identity")).toContainText("Unconfirmed");
  await page.getByRole("button", { name: "Confirm name", exact: true }).click();
  await expect(page.getByLabel("Name for speaker 1", { exact: true })).toBeVisible();
  await expect(queue.locator(".speaker-queue-item")).toHaveCount(1);
  await page.getByRole("button", { name: "Confirmed", exact: true }).click();
  await expect(queue.locator(".speaker-queue-item")).toContainText("Casey");
});

test("speaker review columns reflow without horizontal overflow on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await createFixture(page);
  const workspace = page.locator(".speaker-review-workspace");
  const queue = workspace.locator(".speaker-review-queue");
  const voice = workspace.locator(".speaker-voice-review");
  const identity = workspace.locator(".speaker-identity");
  const [a, b, c] = await Promise.all([queue.boundingBox(), voice.boundingBox(), identity.boundingBox()]);
  expect(a && b && c).toBeTruthy();
  expect(b!.y).toBeGreaterThan(a!.y);
  expect(c!.y).toBeGreaterThan(b!.y);
  expect(await workspace.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBeTruthy();
  await expect(page.getByLabel("Search speakers")).toBeVisible();
});

test("persistent audio player aligns with workspace at desktop and mobile widths", async ({ page }) => {
  await createFixture(page);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    // The shell and player animate their offsets after a resize, so wait for the layout to settle first.
    await expect.poll(async () => {
      const panel = await page.locator(".speaker-review-panel").boundingBox();
      const player = await page.locator(".audio-player").boundingBox();
      if (!panel || !player) return Infinity;
      return Math.max(Math.abs(panel.x - player.x), Math.abs(panel.x + panel.width - player.x - player.width));
    }).toBeLessThanOrEqual(1);
  }
  await page.getByRole("tab", { name: /Meeting notes/ }).click();
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    for (const expanded of [false, true]) {
      if (expanded) await page.getByRole("button", { name: "Expand", exact: true }).click();
      await expect.poll(() => page.locator(".workspace").evaluate(element => {
        const bar = document.querySelector(".audio-player")!.getBoundingClientRect();
        return parseFloat(getComputedStyle(element).paddingBottom) - (window.innerHeight - bar.top);
      })).toBeGreaterThanOrEqual(23);
      if (expanded) await page.getByRole("button", { name: "Minimize", exact: true }).click();
    }
  }
});

test("immersive table caption card keeps long source text readable on desktop and mobile", async ({ page }) => {
  await page.addInitScript(() => { HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable")); });
  const meeting = fixtureMeeting();
  const text = "If you could, you would because it is that powerful. People will say I need this, and then continue with the next point.";
  meeting.segments[0].text = text;
  meeting.segments[0].originalText = text;
  for (let index = 3; index <= 4; index++) meeting.speakers.push({ ...meeting.speakers[0], id: `20000000-0000-4000-8000-00000000000${index}`, name: `Speaker ${index}` });
  await createFixture(page, "speaker-review.wav", meeting);
  await page.getByRole("button", { name: "Immersive playback" }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  await dialog.getByRole("button", { name: "Table", exact: true }).click();
  await dialog.getByLabel("Playback position").fill("0.2");
  const caption = dialog.locator(".immersive-caption-content");
  await expect(caption).toContainText(text);
  await expect(dialog.locator(".immersive-caption-meta")).toContainText("Speaker 1");
  await expect.poll(() => caption.evaluate((element) => element.scrollHeight <= element.clientHeight + 1)).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await dialog.getByRole("button", { name: "Close transcript" }).click();
  await expect(caption).toContainText(text);
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(await caption.evaluate((element) => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16);
});

test("immersive captions fit the stage when transcript width and viewport change", async ({ page }) => {
  const meeting = fixtureMeeting();
  const text = "If you could, you would because it is that powerful. People will say I need this, and then continue with the next point.";
  meeting.segments[0].text = text;
  meeting.segments[0].originalText = text;
  await page.addInitScript(() => { HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable")); });
  await createFixture(page, "speaker-review.wav", meeting);
  await page.getByRole("button", { name: "Immersive playback" }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  await dialog.getByRole("button", { name: "Single", exact: true }).click();
  await dialog.getByLabel("Playback position").fill("0.2");
  const caption = dialog.locator(".immersive-caption-content");
  await expect(caption).toContainText("If you could");
  await dialog.getByLabel("Transcript panel width").fill("45");
  await expect.poll(() => caption.evaluate((element) => element.scrollHeight <= element.clientHeight + 1)).toBe(true);
  const exitFullscreen = dialog.getByRole("button", { name: "Exit full screen" });
  if (await exitFullscreen.count()) await exitFullscreen.click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => caption.evaluate((element) => element.scrollHeight <= element.clientHeight + 1)).toBe(true);
  expect(await caption.evaluate((element) => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16);
});

for (const fontSize of ["normal", "xxlarge"] as const) {
  test(`immersive tablet stage keeps four-speaker layout and transcript reachable at ${fontSize} text size`, async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.addInitScript((size) => localStorage.setItem("meeting-memo:font-size", size), fontSize);
    await page.addInitScript(() => {
      HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable"));
    });
    const meeting = fixtureMeeting();
    meeting.speakers.push(...[3, 4].map((number) => ({
      id: `${String(number).repeat(8)}-${String(number).repeat(4)}-4${String(number).repeat(3)}-8${String(number).repeat(3)}-${String(number).repeat(12)}`,
      name: `Speaker ${number}`,
      confirmed: false,
      sourceLabels: ["fixture"],
    })));
    await createFixture(page, "immersive-tablet.wav", meeting);
    await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Immersive playback", exact: true });
    await dialog.getByRole("button", { name: "Table", exact: true }).click();
    await dialog.getByLabel("Playback position", { exact: true }).fill("0.2");
    if (fontSize === "xxlarge") {
      await expect(dialog.getByLabel("Caption size", { exact: true })).toHaveValue("normal");
      await dialog.getByLabel("Caption size", { exact: true }).selectOption("xlarge");
    }
    await dialog.getByRole("button", { name: "Reading", exact: true }).click();

    const layout = await dialog.evaluate((element) => {
      const rect = (selector: string) => {
        const box = element.querySelector<HTMLElement>(selector)!.getBoundingClientRect();
        return { top: box.top, bottom: box.bottom, left: box.left, right: box.right };
      };
      const stage = element.querySelector<HTMLElement>(".immersive-stage")!;
      const stageBox = stage.getBoundingClientRect();
      const transcriptBox = element.querySelector<HTMLElement>(".immersive-transcript")!.getBoundingClientRect();
      const tableBox = element.querySelector<HTMLElement>(".immersive-table-speakers")!.getBoundingClientRect();
      const labels = [...element.querySelectorAll<HTMLElement>(".immersive-table-speaker")].map((label) => {
        const box = label.getBoundingClientRect();
        return { top: box.top, bottom: box.bottom, withinStage: stage.contains(label) && box.top >= stageBox.top && box.bottom <= stageBox.bottom };
      });
      const captions = element.querySelector<HTMLElement>(".immersive-captions")!.getBoundingClientRect();
      return {
        fontSize: document.documentElement.dataset.fontSize,
        stage: rect(".immersive-stage"),
        transcript: { top: transcriptBox.top, bottom: transcriptBox.bottom },
        tableWithinStage: stage.contains(element.querySelector(".immersive-table-speakers"))
          && tableBox.top >= stageBox.top && tableBox.bottom <= stageBox.bottom,
        captionsWithinStage: stage.contains(element.querySelector(".immersive-captions"))
          && captions.top >= stageBox.top && captions.bottom <= stageBox.bottom,
        labels,
        contentScrollHeight: element.querySelector<HTMLElement>(".immersive-content")!.scrollHeight,
        contentClientHeight: element.querySelector<HTMLElement>(".immersive-content")!.clientHeight,
      };
    });
    expect(layout.fontSize).toBe(fontSize);
    expect(layout.tableWithinStage).toBe(true);
    expect(layout.captionsWithinStage).toBe(true);
    expect(layout.labels).toHaveLength(4);
    expect(layout.labels.every((label) => label.withinStage)).toBe(true);
    expect(layout.stage.bottom).toBeLessThanOrEqual(layout.transcript.top + 1);
    expect(layout.contentScrollHeight).toBeGreaterThan(layout.contentClientHeight);
    for (let number = 1; number <= 4; number++) {
      await expect(dialog.locator(".immersive-table-speakers").getByText(`Speaker ${number}`, { exact: true })).toBeVisible();
    }

    await dialog.getByRole("button", { name: "Close transcript", exact: true }).click();
    await expect(dialog.locator(".immersive-transcript")).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Reading", exact: true })).toBeFocused();

    await dialog.getByRole("button", { name: "Single", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Single", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(dialog.locator(".immersive-current-speakers")).toBeVisible();
    await dialog.getByRole("button", { name: "Reading", exact: true }).click();
    const singleLayout = await dialog.evaluate((element) => {
      const stage = element.querySelector<HTMLElement>(".immersive-stage")!;
      const stageBox = stage.getBoundingClientRect();
      const transcript = element.querySelector<HTMLElement>(".immersive-transcript")!.getBoundingClientRect();
      const speakers = element.querySelector<HTMLElement>(".immersive-current-speakers")!;
      const speakerBox = speakers.getBoundingClientRect();
      const captions = element.querySelector<HTMLElement>(".immersive-captions")!.getBoundingClientRect();
      return {
        speakersWithinStage: stage.contains(speakers) && speakerBox.top >= stageBox.top && speakerBox.bottom <= stageBox.bottom,
        speakerCount: speakers.querySelectorAll(".immersive-current-speaker").length,
        captionsWithinStage: stage.contains(element.querySelector(".immersive-captions")) && captions.top >= stageBox.top && captions.bottom <= stageBox.bottom,
        stageBottom: stageBox.bottom,
        transcriptTop: transcript.top,
      };
    });
    expect(singleLayout.speakersWithinStage).toBe(true);
    expect(singleLayout.speakerCount).toBeGreaterThan(0);
    expect(singleLayout.captionsWithinStage).toBe(true);
    expect(singleLayout.stageBottom).toBeLessThanOrEqual(singleLayout.transcriptTop + 1);

    const content = dialog.locator(".immersive-content");
    expect(await content.evaluate((element) => element.scrollHeight)).toBeGreaterThan(await content.evaluate((element) => element.clientHeight));
    await content.hover({ position: { x: 4, y: 40 } });
    await page.mouse.wheel(0, 320);
    await expect.poll(() => content.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    const search = dialog.getByLabel("Search transcript", { exact: true });
    await search.click();
    await expect(search).toBeFocused();
    await search.fill("second speaker");
    await expect(dialog.locator(".immersive-transcript-list")).toContainText("The second speaker answers the question.");
    await dialog.getByRole("button", { name: "Close transcript", exact: true }).click();
    await expect(dialog.locator(".immersive-transcript")).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Reading", exact: true })).toBeFocused();

    await dialog.getByRole("button", { name: "Table", exact: true }).click();
    await expect(dialog.locator(".immersive-table-speakers .immersive-table-speaker")).toHaveCount(4);
  });
}

test("immersive tablet stage sizing stays within the 601–1000px breakpoint", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("unavailable"));
  });
  const meeting = fixtureMeeting();
  meeting.speakers.push(...[3, 4].map((number) => ({
    id: `${String(number).repeat(8)}-${String(number).repeat(4)}-4${String(number).repeat(3)}-8${String(number).repeat(3)}-${String(number).repeat(12)}`,
    name: `Speaker ${number}`,
    confirmed: false,
    sourceLabels: ["fixture"],
  })));
  await createFixture(page, "immersive-breakpoints.wav", meeting);
  await page.getByRole("button", { name: "Immersive playback", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback", exact: true });
  await dialog.getByRole("button", { name: "Table", exact: true }).click();
  await dialog.getByRole("button", { name: "Reading", exact: true }).click();

  for (const width of [601, 768, 1000, 600, 1001, 390, 1440]) {
    await page.setViewportSize({ width, height: width <= 600 ? 844 : 1024 });
    const layout = await dialog.evaluate((element) => {
      const content = element.querySelector<HTMLElement>(".immersive-content")!;
      const stage = element.querySelector<HTMLElement>(".immersive-stage")!;
      const transcript = element.querySelector<HTMLElement>(".immersive-transcript")!;
      const stageBox = stage.getBoundingClientRect();
      const transcriptBox = transcript.getBoundingClientRect();
      const style = getComputedStyle(stage);
      return {
        width: innerWidth,
        stageFlex: style.flex,
        contentDirection: getComputedStyle(content).flexDirection,
        transcriptPosition: getComputedStyle(transcript).position,
        stage: { left: stageBox.left, right: stageBox.right, top: stageBox.top, bottom: stageBox.bottom },
        transcript: { left: transcriptBox.left, right: transcriptBox.right, top: transcriptBox.top, bottom: transcriptBox.bottom },
        contentOverflow: getComputedStyle(content).overflow,
      };
    });
    if (width >= 601 && width <= 1000) {
      expect(layout.stageFlex, `tablet stage flex at ${width}px`).toBe("0 0 auto");
      expect(layout.contentDirection, `tablet flow at ${width}px`).toBe("column");
      expect(layout.transcriptPosition, `tablet transcript flow at ${width}px`).toBe("static");
      expect(layout.stage.bottom, `tablet stage ends before transcript at ${width}px`).toBeLessThanOrEqual(layout.transcript.top + 1);
    } else if (width <= 600) {
      expect(layout.stageFlex, `mobile stage flex at ${width}px`).toBe("1 1 0%");
      expect(layout.transcriptPosition, `mobile transcript overlay at ${width}px`).toBe("absolute");
      expect(layout.contentOverflow, `mobile canvas remains clipped at ${width}px`).toBe("hidden");
    } else {
      expect(layout.stageFlex, `desktop stage flex at ${width}px`).toBe("1 1 0%");
      expect(layout.contentDirection, `desktop row at ${width}px`).toBe("row");
      expect(layout.transcriptPosition, `desktop transcript flow at ${width}px`).toBe("static");
      expect(layout.stage.right).toBeLessThanOrEqual(layout.transcript.left + 1);
    }
  }
});

test("immersive fullscreen control returns to the player without stopping playback", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Native fullscreen is verified in Chromium; WebKit falls back when unsupported.");
  await createFixture(page);
  await page.getByRole("button", { name: "Immersive playback" }).click();
  const dialog = page.getByRole("dialog", { name: "Immersive playback" });
  await expect(dialog.getByRole("button", { name: "Exit full screen" })).toBeVisible();
  await dialog.getByRole("button", { name: "Exit full screen" }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Enter full screen" })).toBeVisible();
  await dialog.getByRole("button", { name: "Enter full screen" }).click();
  await expect(dialog.getByRole("button", { name: "Exit full screen" })).toBeVisible();
});

test("speaker avatar is local, survives reload and full backup restore", async ({ page }, info) => {
  await createFixture(page);
  const identity = page.getByRole("region", { name: "Speaker identity" });
  await expect(identity.locator(".speaker-avatar svg")).toBeVisible();
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas"); canvas.width = 20; canvas.height = 20;
    const context = canvas.getContext("2d")!; context.fillStyle = "#397a50"; context.fillRect(0, 0, 20, 20);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.getByLabel("Upload speaker avatar").setInputFiles({ name: "avatar.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await expect(identity.locator(".speaker-avatar img")).toHaveAttribute("src", /^data:image\/jpeg;base64,/);
  await expect(page.locator(".toast-layer")).toContainText("Speaker avatar saved locally.");
  await page.getByRole("button", { name: "Dismiss notification" }).click();
  await expect(page.locator(".toast-layer")).toHaveCount(0);
  await page.reload();
  await page.getByRole("tab", { name: /Speakers/ }).click();
  await page.getByRole("button", { name: "Edit speakers", exact: true }).click();
  await expect(identity.locator(".speaker-avatar img")).toBeVisible();
  await page.getByText("Export", { exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Full backup with audio" }).click();
  const file = await download; const path = info.outputPath("avatar-backup.zip"); await file.saveAs(path);
  page.once("dialog", (dialog) => void dialog.accept());
  await page.locator(".nav-file input").setInputFiles(path);
  await expect(page.getByRole("heading", { name: "Speaker UI fixture (restored)" })).toBeVisible();
  await page.getByRole("tab", { name: /Speakers/ }).click();
  await page.getByRole("button", { name: "Edit speakers", exact: true }).click();
  await expect(page.getByRole("region", { name: "Speaker identity" }).locator(".speaker-avatar img")).toBeVisible();
});

test("dark speaker workspace preserves readable controls and content", async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem("meeting-memo:theme", "dark"); localStorage.setItem("meeting-memo:palette", "forest"); });
  await createFixture(page);
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(axe.violations).toEqual([]);
});

test("persistent player skips without changing the playback state", async ({ page }) => {
  await createFixture(page);
  const player = page.locator(".audio-player");
  const audio = page.locator("audio");
  await player.getByRole("button", { name: "Forward 15 seconds" }).click();
  await expect.poll(() => audio.evaluate((element) => (element as HTMLMediaElement).currentTime)).toBe(15);
  await player.getByRole("button", { name: "Back 15 seconds" }).click();
  await expect.poll(() => audio.evaluate((element) => (element as HTMLMediaElement).currentTime)).toBe(0);
  await expect(player.getByRole("button", { name: "Play audio" })).toBeVisible();
});

test("Chinese transcript filter keeps its checkbox and label on one line", async ({ page }) => {
  await createFixture(page);
  await changeTopbarLanguage(page, "zh-CN");
  await page.getByRole("tab", { name: /转录/ }).click();
  const filter = page.getByRole("checkbox", { name: "需要审阅" });
  await expect(filter).toBeVisible();
  const label = filter.locator("..");
  const dimensions = await label.evaluate((element) => ({ height: element.getBoundingClientRect().height, style: getComputedStyle(element).whiteSpace }));
  expect(dimensions.style).toBe("nowrap");
  expect(dimensions.height).toBeLessThan(50);
});

for (const width of [390, 768, 1440])
  test(`Single and rare immersive states bind semantic roles at ${width}px`, async ({page}, info) => {
    await page.emulateMedia({reducedMotion: "reduce"});
    await isolateSyntheticDecoderEvents(page);
    await page.addInitScript(() => {
      window.confirm = () => true; // Fixture attachment consent, outside the style acceptance scope.
      HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("synthetic fallback"));
    });
    const meeting = fixtureMeeting();
    meeting.speakers[0].confirmed = true;
    meeting.segments.push({...meeting.segments[0], id: crypto.randomUUID(), start: 2.3, end: 2.6, speakerIds: [], text: "Unknown attribution", originalText: "Unknown attribution"});
    await createFixture(page, "semantic-single.wav", meeting);
    const before = await storedMeeting(page);
    await page.setViewportSize({width, height: 1000});
    await page.locator("audio").evaluate(element => {
      Object.defineProperty(element, "error", {configurable: true, get: () => null});
      (element as HTMLMediaElement).currentTime = 2;
      element.dispatchEvent(new Event("seeked"));
    });
    await page.getByRole("button", {name: "Immersive playback", exact: true}).click();
    const dialog = page.getByRole("dialog", {name: "Immersive playback"});
    await dialog.getByRole("button", {name: "Single", exact: true}).click();
    await expect(dialog.locator(".immersive-current-speaker")).toHaveCount(2);
    await expect(dialog.locator(".immersive-current-speakers")).toContainText("Name confirmed");
    await expect(dialog.locator(".immersive-current-speakers")).toContainText("Unconfirmed");
    for (const theme of ["light", "dark"])
      for (const palette of paletteChoices)
        for (const size of ["normal", "xxlarge"]) {
          await page.evaluate(({theme, palette, size}) => {
            for (const [key, value] of [["meeting-memo:theme", theme], ["meeting-memo:palette", palette], ["meeting-memo:font-size", size]]) {
              localStorage.setItem(key, value);
              window.dispatchEvent(new StorageEvent("storage", {key}));
            }
          }, {theme, palette, size});
          await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
          await expect(page.locator("html")).toHaveAttribute("data-palette", palette);
          await expect(page.locator("html")).toHaveAttribute("data-font-size", size);
          const checks = await dialog.evaluate(element => {
            const contracts = [
              [".immersive-fallback", "background-color", "--immersive-fallback-bg"],
              [".immersive-current-speaker", "border-top-left-radius", "--radius-immersive-current-speaker"],
              [".immersive-confirmation", "font-size", "--font-size-immersive-label"],
              [".immersive-control-row button", "border-top-left-radius", "--radius-immersive-control"],
              [".immersive-caption-content [data-current='true']", "color", "--immersive-caption-current-text"],
              [".immersive-caption-content [data-current='true']", "background-color", "--immersive-caption-current-bg"],
              [".immersive-caption-content [data-current='true']", "border-top-left-radius", "--radius-immersive-caption-fragment"],
            ];
            return contracts.map(([selector, property, token]) => {
              const target = element.querySelector(selector);
              if (!target) throw new Error(`Missing native state: ${selector}`);
              if (!getComputedStyle(target).getPropertyValue(token).trim()) throw new Error(`Missing token: ${token}`);
              const reference = document.createElement("span");
              reference.style.setProperty(property, `var(${token})`);
              element.append(reference);
              const result = {selector, property, actual: getComputedStyle(target).getPropertyValue(property), expected: getComputedStyle(reference).getPropertyValue(property)};
              reference.remove();
              return result;
            });
          });
          for (const check of checks) expect(check.actual, `${theme}/${palette}/${size}: ${check.selector} ${check.property}`).toBe(check.expected);
          expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
        }
    await page.screenshot({path: info.outputPath(`single-dark-${width}.png`)});
    await page.locator("audio").evaluate(element => {
      Object.defineProperty(element, "paused", {configurable: true, value: false});
      element.dispatchEvent(new Event("play"));
      element.dispatchEvent(new Event("playing"));
    });
    const active = dialog.locator('.immersive-current-speaker[data-active="true"]');
    await expect(active).toHaveCount(2);
    const activeRoles = await active.first().evaluate(element => {
      const probe = document.createElement("span");
      probe.style.cssText = "background:var(--immersive-speaker-active-bg);box-shadow:var(--shadow-immersive-speaker-active)";
      element.append(probe);
      const expected = getComputedStyle(probe);
      const avatar = getComputedStyle(element.querySelector(".immersive-avatar")!);
      const result = {actual: [getComputedStyle(element).backgroundColor, avatar.boxShadow], expected: [expected.backgroundColor, expected.boxShadow], animation: avatar.animationName};
      probe.remove();
      return result;
    });
    expect(activeRoles.actual).toEqual(activeRoles.expected);
    expect(activeRoles.animation).toBe("none");
    await page.locator("audio").evaluate(element => (element as HTMLMediaElement).pause());
    await expect(active).toHaveCount(0);
    await page.locator("audio").evaluate(element => {
      (element as HTMLMediaElement).currentTime = 2.4;
      element.dispatchEvent(new Event("seeked"));
    });
    await expect(dialog.locator(".immersive-current-speakers")).toContainText("Unknown speaker");
    await dialog.getByRole("button", {name: "Reading", exact: true}).click();
    await dialog.getByLabel("Search transcript", {exact: true}).fill("no-matching-source-unique");
    await expect(dialog.locator(".immersive-empty")).toHaveText("No transcript matches.");
    const emptyColors = await dialog.locator(".immersive-empty").evaluate(element => {
      const reference = document.createElement("span");
      reference.style.color = "var(--immersive-transcript-muted)";
      element.append(reference);
      const result = [getComputedStyle(element).color, getComputedStyle(reference).color];
      reference.remove();
      return result;
    });
    expect(emptyColors[0]).toBe(emptyColors[1]);
    await dialog.getByLabel("Search transcript", {exact: true}).fill("trustworthy timing");
    await expect(dialog.locator(".immersive-untimed")).toBeVisible();
    expect(await storedMeeting(page)).toEqual(before);
  });

type AsyncPlaybackFixtureWindow = Window & {
  rejectObsoletePlayback?: () => void;
  finishDelayedFullscreenExit?: () => Promise<void>;
  fixtureFullscreen?: {count: () => number; settle: (index: number, fail: boolean) => void};
};

async function settleFixtureFrames(page: Page) {
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

async function installDeferredFullscreen(page: Page) {
  await page.evaluate(() => {
    let active: HTMLElement | null = null;
    const requests: {element: HTMLElement; resolve: () => void; reject: (error: Error) => void}[] = [];
    Object.defineProperty(document, "fullscreenElement", {configurable: true, get: () => active});
    HTMLElement.prototype.requestFullscreen = function() {
      return new Promise<void>((resolve, reject) => requests.push({element: this, resolve, reject}));
    };
    document.exitFullscreen = async () => {active = null; document.dispatchEvent(new Event("fullscreenchange"));};
    (window as AsyncPlaybackFixtureWindow).fixtureFullscreen = {
      count: () => requests.length,
      settle(index, fail) {
        const request = requests[index];
        if (!request) throw new Error("Missing deferred fullscreen request.");
        if (fail) request.reject(new Error("Obsolete fullscreen rejection"));
        else {active = request.element; document.dispatchEvent(new Event("fullscreenchange")); request.resolve();}
      },
    };
  });
}

for (const method of ["button", "keyboard"] as const)
  test(`immersive ignores an obsolete playback rejection after a newer ${method} success`, async ({page}) => {
    await createFixture(page);
    const before = await storedMeeting(page);
    await page.evaluate(() => {HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("Synthetic fallback"));});
    await page.locator("audio").evaluate(element => {
      const audio = element as HTMLMediaElement;
      const play = audio.play.bind(audio);
      let attempt = 0;
      audio.play = () => ++attempt === 1 ? new Promise<void>((_resolve, reject) => {
        (window as AsyncPlaybackFixtureWindow).rejectObsoletePlayback = () => reject(new Error("Obsolete play rejection"));
      }) : play();
    });
    await page.getByRole("button", {name: "Immersive playback", exact: true}).click();
    const dialog = page.getByRole("dialog", {name: "Immersive playback"});
    if (method === "button") {
      await dialog.getByRole("button", {name: "Play audio", exact: true}).click();
      await dialog.getByRole("button", {name: "Play audio", exact: true}).click();
    } else {
      await dialog.locator(".immersive-stage").focus();
      await page.keyboard.press("Space");
      await page.keyboard.press("Space");
    }
    await expect(dialog.getByRole("button", {name: "Pause audio", exact: true})).toBeVisible();
    await page.evaluate(() => (window as AsyncPlaybackFixtureWindow).rejectObsoletePlayback!());
    await settleFixtureFrames(page);
    await expect(dialog.getByRole("alert")).toHaveCount(0);
    await expect(page.getByText("Playback could not start.", {exact: true})).toHaveCount(0);
    await expect(dialog.getByRole("button", {name: "Pause audio", exact: true})).toBeVisible();
    expect(await storedMeeting(page)).toEqual(before);
  });

test("a late fullscreen rejection cannot replace a newer immersive session", async ({page}) => {
  await createFixture(page);
  await installDeferredFullscreen(page);
  const opener = page.getByRole("button", {name: "Immersive playback", exact: true});
  await opener.click();
  const dialog = page.getByRole("dialog", {name: "Immersive playback"});
  await dialog.getByRole("button", {name: "Exit immersive", exact: true}).click();
  await expect(opener).toBeFocused();
  await opener.click();
  expect(await page.evaluate(() => (window as AsyncPlaybackFixtureWindow).fixtureFullscreen!.count())).toBe(2);
  await page.evaluate(() => (window as AsyncPlaybackFixtureWindow).fixtureFullscreen!.settle(1, false));
  await expect(dialog.getByRole("button", {name: "Exit full screen", exact: true})).toBeVisible();
  await page.evaluate(() => (window as AsyncPlaybackFixtureWindow).fixtureFullscreen!.settle(0, true));
  await settleFixtureFrames(page);
  await expect(dialog.getByText("Full screen is unavailable; using the in-page view.", {exact: true})).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", {name: "Exit full screen", exact: true})).toBeVisible();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe("hidden");
});

test("a late fullscreen fulfillment after closing restores the player and page", async ({page}) => {
  await createFixture(page);
  await installDeferredFullscreen(page);
  const opener = page.getByRole("button", {name: "Immersive playback", exact: true});
  await opener.scrollIntoViewIfNeeded();
  const scroll = await page.evaluate(() => ({x: scrollX, y: scrollY, overflow: document.body.style.overflow}));
  await opener.click();
  const dialog = page.getByRole("dialog", {name: "Immersive playback"});
  await dialog.getByRole("button", {name: "Exit immersive", exact: true}).click();
  await expect(opener).toBeFocused();
  await page.evaluate(() => (window as AsyncPlaybackFixtureWindow).fixtureFullscreen!.settle(0, false));
  await settleFixtureFrames(page);
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  await expect(opener).toBeFocused();
  expect(await page.evaluate(() => ({x: scrollX, y: scrollY, overflow: document.body.style.overflow}))).toEqual(scroll);
});

test("a failed fullscreen exit keeps actual state and permits a successful retry", async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await createFixture(page);
  await installDeferredFullscreen(page);
  await page.getByRole("button", {name: "Immersive playback", exact: true}).click();
  await page.evaluate(() => (window as AsyncPlaybackFixtureWindow).fixtureFullscreen!.settle(0, false));
  const dialog = page.getByRole("dialog", {name: "Immersive playback"});
  await expect(dialog.getByRole("button", {name: "Exit full screen", exact: true})).toBeVisible();
  await page.evaluate(() => {
    const exit = document.exitFullscreen.bind(document);
    let attempt = 0;
    document.exitFullscreen = () => ++attempt === 1 ? Promise.reject(new Error("Synthetic exit failure")) : exit();
  });
  await dialog.getByRole("button", {name: "Exit full screen", exact: true}).click();
  await expect(dialog.getByRole("alert")).toHaveText("Full screen could not change. Try again or use your browser controls.");
  await expect(dialog.getByText("Full screen is unavailable; using the in-page view.", {exact: true})).toHaveCount(0);
  await expect(dialog.getByRole("button", {name: "Exit full screen", exact: true})).toBeVisible();
  await dialog.getByRole("button", {name: "Exit full screen", exact: true}).click();
  await expect(dialog.getByRole("button", {name: "Enter full screen", exact: true})).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test("a delayed fullscreen exit restores focus and scroll after native focus movement", async ({page}) => {
  await createFixture(page);
  await installDeferredFullscreen(page);
  await page.locator(".audio-player").getByRole("button", {name: "Play audio", exact: true}).click();
  const opener = page.getByRole("button", {name: "Immersive playback", exact: true});
  await opener.scrollIntoViewIfNeeded();
  const scroll = await page.evaluate(() => ({x: scrollX, y: scrollY}));
  await opener.click();
  await page.getByRole("dialog", {name: "Immersive playback"}).getByRole("button", {name: "Exit immersive", exact: true}).click();
  await expect(opener).toBeFocused();
  await page.evaluate(() => {
    const exit = document.exitFullscreen.bind(document);
    document.exitFullscreen = () => new Promise<void>(resolve => {
      (window as AsyncPlaybackFixtureWindow).finishDelayedFullscreenExit = async () => {await exit(); resolve();};
    });
    (window as AsyncPlaybackFixtureWindow).fixtureFullscreen!.settle(0, false);
  });
  await page.waitForFunction(() => Boolean((window as AsyncPlaybackFixtureWindow).finishDelayedFullscreenExit));
  await page.evaluate(({y}) => {
    document.body.tabIndex = -1;
    document.body.focus();
    window.scrollTo(0, y === 0 ? 100 : 0);
  }, scroll);
  await page.evaluate(() => (window as AsyncPlaybackFixtureWindow).finishDelayedFullscreenExit!());
  await settleFixtureFrames(page);
  await expect(opener).toBeFocused();
  expect(await page.evaluate(() => ({x: scrollX, y: scrollY}))).toEqual(scroll);
  expect(await page.locator("audio").evaluate(element => (element as HTMLMediaElement).paused)).toBe(false);
});

test("a rejected immersive close retains visible fullscreen controls for recovery", async ({page}) => {
  await createFixture(page);
  await installDeferredFullscreen(page);
  await page.getByRole("button", {name: "Immersive playback", exact: true}).click();
  await page.evaluate(() => (window as AsyncPlaybackFixtureWindow).fixtureFullscreen!.settle(0, false));
  const dialog = page.getByRole("dialog", {name: "Immersive playback"});
  await page.evaluate(() => {document.exitFullscreen = () => Promise.reject(new Error("Synthetic close failure"));});
  await dialog.getByRole("button", {name: "Exit immersive", exact: true}).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveText("Full screen could not change. Try again or use your browser controls.");
  await expect(dialog.getByRole("button", {name: "Exit full screen", exact: true})).toBeVisible();
  await expect(dialog.getByRole("button", {name: "Exit immersive", exact: true})).toBeFocused();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe("hidden");
});

test("a delayed fullscreen exit preserves a newly focused speaker draft", async ({page}) => {
  await createFixture(page);
  await installDeferredFullscreen(page);
  await page.getByRole("button", {name: "Immersive playback", exact: true}).click();
  await page.evaluate(() => (window as AsyncPlaybackFixtureWindow).fixtureFullscreen!.settle(0, false));
  await page.evaluate(() => {
    const exit = document.exitFullscreen.bind(document);
    document.exitFullscreen = () => new Promise<void>(resolve => {
      (window as AsyncPlaybackFixtureWindow).finishDelayedFullscreenExit = async () => {await exit(); resolve();};
    });
  });
  await page.getByRole("dialog", {name: "Immersive playback"}).getByRole("button", {name: "Exit immersive", exact: true}).click();
  const input = page.getByRole("textbox", {name: "Name for speaker 1", exact: true});
  await input.fill("A retained local draft");
  const scroll = await page.evaluate(() => ({x: scrollX, y: scrollY}));
  await page.evaluate(() => (window as AsyncPlaybackFixtureWindow).finishDelayedFullscreenExit!());
  await settleFixtureFrames(page);
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("A retained local draft");
  expect(await page.evaluate(() => ({x: scrollX, y: scrollY}))).toEqual(scroll);
});


test("speaker toolbar aligns controls and keeps technical IDs discoverable", async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await createFixture(page);
  const toolbar = page.locator(".speaker-review-toolbar");
  await toolbar.scrollIntoViewIfNeeded();
  const sample = page.getByRole("combobox", {name: "Sample length", exact: true});
  const add = toolbar.getByRole("button", {name: "Add speaker", exact: true});
  const [sampleBox, addBox] = await Promise.all([sample.boundingBox(), add.boundingBox()]);
  expect(sampleBox && addBox).toBeTruthy();
  expect(Math.abs(sampleBox!.y + sampleBox!.height / 2 - addBox!.y - addBox!.height / 2)).toBeLessThanOrEqual(1);
  expect(sampleBox!.height).toBeGreaterThanOrEqual(44);
  expect(addBox!.height).toBeGreaterThanOrEqual(44);
  for (const label of ["Sort speakers", "Compare with speaker"]) {
    const box = await page.getByRole("combobox", {name: label, exact: true}).boundingBox();
    expect(box!.height, `${label} must keep a 44px target in both engines`).toBeGreaterThanOrEqual(44);
  }
  const queue = page.getByRole("region", { name: "Speaker review queue" });
  await expect(queue).not.toContainText(speakerIds[0]);
  const identity = page.getByRole("region", {name: "Speaker identity"});
  const details = identity.locator("details");
  await details.locator("summary").click();
  await expect(details).toContainText(speakerIds[0]);
  await expect(details).toContainText("fixture");
  await page.getByRole("textbox", {name: "Search speakers"}).fill(speakerIds[1]);
  await expect(queue.locator(".speaker-queue-item")).toHaveCount(1);
  await queue.locator(".speaker-queue-select").click();
  await expect(page.getByRole("textbox", {name: "Name for speaker 2", exact: true})).toBeVisible();
  await page.getByRole("textbox", {name: "Search speakers"}).fill("");
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({width, height: 1000});
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await toolbar.scrollIntoViewIfNeeded();
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await page.screenshot({path: `private-fixtures/speaker-review-${info.project.name}-${width}.png`});
    if (width === 390) expect((await new AxeBuilder({page}).withTags(["wcag2a", "wcag2aa"]).analyze()).violations).toEqual([]);
  }
  await changeTopbarLanguage(page, "zh-CN");
  await page.evaluate(() => { document.documentElement.dataset.fontSize = "xxlarge"; });
  await expect(page.getByRole("combobox", {name: "样本长度", exact: true})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const name = page.getByRole("textbox", {name: "第 2 位说话人的姓名", exact: true});
  await name.focus();
  await expect(name).toBeFocused();
  const [nameBox, playerBox] = await Promise.all([name.boundingBox(), page.locator(".audio-player").boundingBox()]);
  expect(nameBox!.y + nameBox!.height).toBeLessThanOrEqual(playerBox!.y);
});

test("same-name speakers with identical ID prefixes remain distinct in review and merge choices", async ({page}) => {
  const firstId = "11111111-1111-4111-8111-111111111111";
  const secondId = "11111111-1111-4111-8111-111111111112";
  const meeting = fixtureMeeting();
  meeting.speakers = [
    {...meeting.speakers[0], id: firstId, name: "Alex Lee"},
    {...meeting.speakers[1], id: secondId, name: "Alex  Lee "},
  ];
  meeting.segments = [
    {...meeting.segments[0], start: 1, end: 2, speakerIds: [firstId]},
    {...meeting.segments[1], start: 1, end: 2, speakerIds: [secondId]},
  ];
  await createFixture(page, "duplicate-labels.wav", meeting);
  const before = sourceSnapshot(await storedMeeting(page));
  const queue = page.getByRole("region", {name: "Speaker review queue"});
  const first = queue.getByRole("button", {name: `Review Alex Lee · ID: ${firstId}`, exact: true});
  const second = queue.getByRole("button", {name: `Review Alex Lee · ID: ${secondId}`, exact: true});
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
  await expect(first).toContainText(firstId);
  await expect(second).toContainText(secondId);
  await second.focus();
  await page.keyboard.press("Space");
  await expect(second).toHaveAttribute("aria-pressed", "true");
  const identity = page.getByRole("region", {name: "Speaker identity"});
  await identity.locator("summary").click();
  await expect(identity.locator("details")).toContainText(secondId);
  await page.getByLabel("Search speakers").fill(secondId);
  await expect(queue.locator(".speaker-queue-item")).toHaveCount(1);
  await expect(second).toBeVisible();
  await page.getByLabel("Search speakers").fill("");
  await queue.getByRole("checkbox", {name: `Select Alex Lee · ID: ${firstId}`, exact: true}).check();
  await queue.getByRole("checkbox", {name: `Select Alex Lee · ID: ${secondId}`, exact: true}).check();
  await queue.getByRole("button", {name: "Merge selected (2)", exact: true}).click();
  const dialog = page.getByRole("dialog", {name: "Merge selected speakers"});
  const target = dialog.getByRole("combobox", {name: "Keep this speaker's name"});
  await expect(target.locator(`option[value="${firstId}"]`)).toContainText(firstId);
  await expect(target.locator(`option[value="${secondId}"]`)).toContainText(secondId);
  await target.selectOption(secondId);
  await expect(target).toHaveValue(secondId);
  await dialog.getByRole("button", {name: "Close dialog"}).click();
  expect(sourceSnapshot(await storedMeeting(page))).toEqual(before);
});
