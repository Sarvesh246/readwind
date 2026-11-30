"use client";
import { useReadingPace } from "@/lib/readwind/useReadingPace";
import { isReading, useLastInput, useWakeLock, useWarmHour } from "@/lib/readwind/reader-care";
import { StablePositions, shouldPromptContinue } from "@/lib/readwind/position";
import {isContentsSection} from '@/lib/readwind/reading-layout';
import { findPrintedPage } from "@/lib/readwind/chapters";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
  useDeferredValue,
} from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import type { Book, Anchor, Annotation, Color } from "@/lib/readwind/types";
import { themes } from "@/lib/readwind/types";
import { geometry, paginate, pageIndex } from "@/lib/readwind/pagination";
import type { ScreenPage } from "@/lib/readwind/pagination";
import { compare, labelAt, wordProgress, start, sectionStart, bookDensity } from "@/lib/readwind/anchors";
import type { Library } from "@/lib/readwind/useLibrary";
import { ScrollReader } from "./ScrollReader";
import { Page } from "./Page";
import { Icon } from "./Icon";
import { Modal } from "./Modal";
import { OriginalPdfPreview } from "./OriginalPdfPreview";
import { SelectionToolbar } from "./SelectionToolbar";
import type { SelectionAnchor } from "@/lib/readwind/selection-placement";
import { Comfort } from "./Comfort";
import { ReaderHeader } from "./ReaderHeader";
import { ChapterNavigation } from "./ChapterNavigation";
import { BookEditor } from "./CoverPicker";
import { Highlighter } from "lucide-react";
import { hasReadableContent } from '@/lib/readwind/content';
import { searchBook } from '@/lib/readwind/search';
import { useAudiobook, useSpokenWord, ReaderPlayer } from "./Audiobook";
import { anchorOf, chunkAt } from "@/lib/readwind/speech";
import { rangesFor, paintHighlight, clearHighlight, offsetAtPoint } from "@/lib/readwind/speech-highlight";
import { todayGoal, unitLabel } from "@/lib/readwind/goals";
import { Headphones } from "lucide-react";
type Turn = { dir: number; p: number; kind: "page" | "open" | "close" };
export function Reader({
  book,
  library: l,
  navigate,
}: {
  book: Book;
  library: Library;
  navigate: (url: string) => void;
}) {
  const s = l.settings,
    t = themes[s.paper];
  const root = useRef<HTMLDivElement>(null),
    shell = useRef<HTMLDivElement>(null),
    box = useRef<HTMLDivElement>(null),
    leaf = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1000, h: 700 }),
    [phone, setPhone] = useState(false),
    [compact, setCompact] = useState(false),
    [fill, setFill] = useState(false),
    [closed, setClosed] = useState(false),
    [chrome, setChrome] = useState(true),
    [full, setFull] = useState(false);
  const navigated = useRef(false);
  const saved = l.progress.find((p) => p.bookId === book.id);
  const [anchor, setAnchor] = useState<Anchor>(saved?.at || start),
    anchorRef = useRef(anchor),
    [pages, setPages] = useState<ScreenPage[]>([]),
    [busy, setBusy] = useState(true);
  const [panel, setPanel] = useState<
      "comfort" | "contents" | "search" | "original" | "cover" | null
    >(null),
    [search, setSearch] = useState(""),
    [goPage, setGoPage] = useState(""),
    [message, setMessage] = useState("");
  const [turn, setTurn] = useState<Turn | null>(null),
    turnRef = useRef<Turn | null>(null),
    anim = useRef(0),
    effects = useRef<Animation[]>([]),
    pendingTurn = useRef<number | null>(null),
    [reduced, setReduced] = useState(false);
  const [selection, setSelection] = useState<{
      start: Anchor;
      end: Anchor;
      quote: string;
    } | null>(null),
    [editing, setEditing] = useState<Annotation | null>(null),
    [note, setNote] = useState("");
  const [selectionPoint, setSelectionPoint] = useState<SelectionAnchor | null>(null);
  const [selectMode, setSelectMode] = useState(false),
    [navIdle, setNavIdle] = useState(false),
    navTimer = useRef(0),
    [originalUrl, setOriginalUrl] = useState("");
  const [originalBlob, setOriginalBlob] = useState<Blob | null>(null);
  const [originalPageIndex,setOriginalPageIndex]=useState<number|null>(null);
  const drag = useRef<{
    x: number;
    y: number;
    dx: number;
    started: boolean;
    dir: number;
    pointerId: number;
    t: number;
    touch: boolean;
    text: boolean;
  } | null>(null);
  const spread = !phone && s.wideLayout === "spread" && s.turn !== "Scroll";
  const immersive = full && fill && s.turn !== "Scroll";
  const controlsHidden = immersive && navIdle && !selectMode && !closed && !panel;
  const g = useMemo(
    () => geometry(size.w, size.h, { size: s.size, spacing: s.spacing }, fill, spread, false, immersive),
    [size, s.size, s.spacing, fill, spread, immersive],
  );
  const annotations = l.annotations.filter((a) => a.bookId === book.id);
  const index = pageIndex(pages, anchor, spread),
    first = pages[index]?.blank ? pages[index + 1] : pages[index];
  const last = spread ? pages[index + 1] || first : first;
  const a = s.turn === "Scroll" ? labelAt(book, anchor) : first ? labelAt(book, first.chapterStart?{section:first.start.section,block:0,offset:0}:first.start) : labelAt(book, anchor),
    b = s.turn === "Scroll" ? a : last
      ? labelAt(book, { ...last.end, offset: Math.max(0, last.end.offset - 1) })
      : a;
  // A chapter jump may land on the right of a spread beside the previous chapter.
  const visibleAnchor = anchor;
  const info = wordProgress(book, visibleAnchor, l.speedFor(book));
  const audio = useAudiobook();
  const listening = !!audio && audio.book?.id === book.id;
  // Listening has its own credit (and must not teach the reader's pace the voice's speed).
  const listeningNow = listening && !!audio?.playing;
  useReadingPace(`${l.paceOwner}:${book.id}`, info.before, !listeningNow && !busy && !closed && !panel && !selection && !editing && !l.conflict && !isContentsSection(book,visibleAnchor.section), l.recordReading, l.recordActivity, l.speedFor(book), { bookId: book.id, density: bookDensity(book), calibrate: l.recordCalibration });
  const wpm = l.speedFor(book);
  const lastInput = useLastInput();
  const warm = useWarmHour(s.warmLight);
  useWakeLock(!busy && !closed && !panel, lastInput, wpm);
  const bookmarked = annotations.find(a => a.kind === 'bookmark' && first &&
    compare(a.range.start, first.start) >= 0 && compare(a.range.start, first.end) < 0);
  const { saveProgress, loadBlob } = l;
  // A page move by the reader (never by the voice) stops the page following the voice.
  const stopFollowing = useRef<() => void>(() => {});
  const commitAnchor = useCallback(
    (at: Anchor) => {
      navigated.current = true;
      stopFollowing.current();
      anchorRef.current = at;
      setAnchor(at);
      void saveProgress(book.id, at, wordProgress(book, at).before);
    },
    [book, saveProgress],
  );
  useLayoutEffect(() => {
    const media = () => {
      const p =
        window.innerWidth < 640 && window.innerHeight > window.innerWidth;
      setPhone(p);
      setCompact(window.innerWidth < 900 || window.innerHeight < 550);
      setFill(window.innerWidth < 900 || window.innerHeight < 500);
      return p;
    };
    // Measured after mount so server and client markup match on hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setClosed(media());
    // One update per frame, and none when the box did not really change:
    // a fresh object each time would re-render (and re-paginate) the reader.
    let frame = 0;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() =>
        setSize((old) => (old.w === r.width && old.h === r.height ? old : { w: r.width, h: r.height })),
      );
    });
    if (root.current) ro.observe(root.current);
    window.addEventListener("resize", media);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      window.removeEventListener("resize", media);
    };
  }, []);
  useEffect(() => {
    const m = matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduced(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- show the busy state while re-paginating
    setBusy(true);
    paginate(book, g, { font: s.font }, controller.signal)
      .then((p) => {
        if (!controller.signal.aborted) {
          setPages(p);
          setBusy(false);
        }
      })
      .catch((e) => {
        if (e.name !== "AbortError") {
          setMessage("Could not lay out this book. Try a smaller type size.");
          setBusy(false);
        }
      });
    return () => controller.abort();
  }, [book, g, s.font]);
  // Only a new saved revision should pull the reader, not every re-render.
  const savedRef = useRef(saved);
  useEffect(() => {
    savedRef.current = saved;
  });
  const [offer, setOffer] = useState<{ at: Anchor; label: string } | null>(null);
  useEffect(() => {
    const latest = savedRef.current;
    if (!latest || l.conflict) return;
    if (!navigated.current) {
      // Opening the book: resume the saved spot.
      setAnchor(latest.at);
      anchorRef.current = latest.at;
      return;
    }
    if (latest.deviceId === localStorage.getItem("folio-device")) return;
    // Another device moved while this one is being read: never yank the page. A small lead is adopted
    // quietly, a big one is offered, and a position behind this one is ignored.
    const here = wordProgress(book, anchorRef.current).before,
      there = wordProgress(book, latest.at).before;
    if (there <= here) return;
    if (shouldPromptContinue({ wordsRead: here, updatedAt: 0, deviceId: "here" }, { wordsRead: there, updatedAt: latest.updatedAt, deviceId: latest.deviceId }, l.speedFor(book)))
      setOffer({ at: latest.at, label: labelAt(book, latest.at) });
    else {
      setAnchor(latest.at);
      anchorRef.current = latest.at;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new saved revision should react
  }, [saved?.updatedAt, saved?.revision, l.conflict]);
  // A deliberate stop (a few seconds on one spot) is remembered, so after a big jump through the
  // contents or progress bar the reader can return to where they were.
  const stable = useRef(new StablePositions(4000, 5)),
    spots = useRef(new Map<string, Anchor>());
  const [returnSpot, setReturnSpot] = useState<{ at: Anchor; label: string } | null>(null);
  useEffect(() => {
    const key = `${anchor.section}:${anchor.block}:${anchor.offset}`;
    spots.current.set(key, anchor);
    stable.current.observe(key, performance.now());
    const timer = setTimeout(() => {
      if (!stable.current.observe(key, performance.now())) return;
      const prev = stable.current.previous(),
        was = prev && spots.current.get(prev.key);
      if (!was) return;
      const gap = Math.abs(wordProgress(book, anchor).before - wordProgress(book, was).before);
      setReturnSpot(gap > 1500 ? { at: was, label: labelAt(book, was) } : null);
    }, 4100);
    return () => clearTimeout(timer);
  }, [anchor, book]);
  useEffect(() => {
    const fs = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", fs);
    return () => document.removeEventListener("fullscreenchange", fs);
  }, []);
  useEffect(() => {
    if (!full) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.fullscreenElement) setFull(false);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [full]);
  useEffect(() => () => {
    cancelAnimationFrame(anim.current);
    effects.current.forEach(effect => effect.cancel());
  }, []);
  useEffect(() => {
    if (!s.restNudge) return;
    let active = 0,
      last = Date.now(),
      shown = 0;
    const id = setInterval(() => {
      const now = Date.now();
      if (!closed && !panel && isReading(performance.now() - lastInput.current, wpm)) {
        active += now - last;
        if (active >= 20 * 60 * 1000) {
          setMessage("Rest your eyes. Look about 20 ft away for 20 seconds.");
          active = 0;
          shown = now;
        }
      }
      if (shown && now - shown > 20000) {
        setMessage("");
        shown = 0;
      }
      last = now;
    }, 1000);
    return () => clearInterval(id);
  }, [s.restNudge, closed, panel, wpm, lastInput]);
  useEffect(() => {
    const find = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "f" || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      // Pages outside the current view are not in the DOM, so the browser's find would miss most of the book.
      event.preventDefault();
      setPanel("search");
    };
    window.addEventListener("keydown", find);
    return () => window.removeEventListener("keydown", find);
  }, []);
  // Read aloud: the page follows the voice until the reader turns away, then offers "Back to voice".
  const [following, setFollowing] = useState(true);
  useEffect(() => {
    stopFollowing.current = () => {
      if (listeningNow) setFollowing(false);
    };
  }, [listeningNow]);
  const spoken = listening ? audio!.chunk : null;
  useEffect(() => {
    if (!spoken || !following || busy || s.turn === "Scroll" || spoken.kind === "caption") return;
    const at = anchorOf(spoken);
    const end = last?.end;
    if (first && end && compare(at, first.start) >= 0 && compare(at, end) < 0) return;
    anchorRef.current = at;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the page follows the speech engine
    setAnchor(at);
  }, [spoken, following, busy, s.turn, first, last]);
  // Arriving from the player ("Show text") opens the book straight to the voice's page.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- runs once the phone layout has closed the cover
    if (listening) setClosed(false);
  }, [listening, phone]);
  const currentWord = useSpokenWord();
  const spokenWord = listening && audio!.settings.highlight === "word" ? currentWord : null;
  useEffect(() => {
    const el = root.current;
    if (!el || !spoken || spoken.kind !== "text" || busy) {
      clearHighlight("rw-speech");
      clearHighlight("rw-speech-word");
      return;
    }
    const id = requestAnimationFrame(() => {
      const sentence = rangesFor(el, spoken.section, spoken.block, spoken.start, spoken.end);
      paintHighlight("rw-speech", sentence);
      paintHighlight("rw-speech-word", spokenWord ? rangesFor(el, spoken.section, spoken.block, spokenWord.start, spokenWord.end) : []);
      // In scroll view keep the spoken sentence in the upper part of the screen.
      if (s.turn === "Scroll" && following && sentence[0]) {
        const r = sentence[0].getBoundingClientRect();
        if (r.top < 60 || r.bottom > window.innerHeight * 0.66)
          (sentence[0].startContainer.parentElement as HTMLElement | null)?.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
      }
    });
    return () => cancelAnimationFrame(id);
  }, [spoken, spokenWord, busy, index, pages, s.turn, following, reduced]);
  useEffect(() => () => {
    clearHighlight("rw-speech");
    clearHighlight("rw-speech-word");
  }, []);
  const listen = () => {
    if (!audio) return;
    if (listening) audio.toggle();
    else audio.play(book, s.turn === "Scroll" || closed ? anchor : first?.start || anchor);
    setFollowing(true);
  };
  // Tapping a sentence while listening reads from there.
  const readFromHere = (e: React.MouseEvent) => {
    if (!listeningNow || !audio?.script || (e.target as HTMLElement).closest("[data-highlight],button,a")) return;
    if (!document.getSelection()?.isCollapsed) return;
    const at = offsetAtPoint(e.clientX, e.clientY);
    if (!at) return;
    setFollowing(true);
    audio.seek(chunkAt(audio.script, at));
  };
  // Goals: an optional "minutes to goal" line, and a quiet toast at the next page turn once met.
  const goal = todayGoal(s.goals, l.readingLog);
  const goalMet = useRef<boolean | null>(null),
    [celebrate, setCelebrate] = useState(false);
  useEffect(() => {
    if (!goal) return;
    if (goalMet.current === false && goal.met && s.goals?.celebrate !== false) setCelebrate(true);
    goalMet.current = goal.met;
  }, [goal?.met, goal, s.goals?.celebrate]);
  useEffect(() => {
    if (!celebrate || immersive || !goal) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the celebration waits for a page turn
    setCelebrate(false);
    const text = `Today’s ${unitLabel(goal.unit, goal.target)}, done.`;
    setMessage(text);
    const t = setTimeout(() => setMessage(m => (m === text ? "" : m)), 4000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shown on the next page turn, never mid-page
  }, [index]);
  const goalLeft = goal && s.goals?.showInReader && !goal.met ? Math.max(1, Math.ceil(goal.target - goal.value)) : 0;
  const canTurn = (dir: number) =>
    dir > 0 ? index + (spread ? 2 : 1) < pages.length : index > 0;
  // Toasts clear themselves so a hint never lingers over the page controls.
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(
      () => setMessage(""),
      message.startsWith("Rest your eyes") ? 20000 : 4500,
    );
    return () => clearTimeout(t);
  }, [message]);
  const updateTurn = (value: Turn | null) => {
    turnRef.current = value;
    setTurn(value);
  };
  useLayoutEffect(() => {
    // Rotation changes the page mesh. Cancel the old leaf before laying out
    // the same reading anchor at its new size.
    cancelAnimationFrame(anim.current);
    effects.current.forEach(effect => effect.cancel());
    effects.current = [];
    anim.current = 0;
    pendingTurn.current = null;
    drag.current = null;
    turnRef.current = null;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- discard a leaf with stale dimensions
    setTurn(null);
  }, [g]);
  // Keep pointer and animation frames out of React. Only mounting and completing
  // a leaf changes state; all intermediate frames update compositor properties.
  const paintTurn = (next: Turn) => {
    // Animate only the leaf transform; page text stays memoized. Opacity
    // goes on the front face, never the 3D leaf: opacity on the leaf forces
    // transform-style to flat and shows its mirrored backface.
    if (leaf.current) {
      const q = spread ? next.p : next.dir === 1 ? next.p : 1 - next.p;
      leaf.current.style.transform =
        s.turn === "Slide"
          ? `translateX(${-next.dir * next.p * 100}%)`
          : `rotateY(${(spread && next.dir === -1 ? 180 : -180) * q}deg)`;
      const frontFace = leaf.current.firstElementChild as HTMLElement | null;
      if (frontFace)
        frontFace.style.opacity = String(
          reduced
            ? 1 - next.p
            : next.kind === "page" &&
                s.turn !== "Slide" &&
                !spread &&
                !fill &&
                q > 0.55
              ? Math.max(0, 1 - (q - 0.55) / 0.45)
              : 1,
        );
    }
    if (next.kind !== "page" && box.current && spread)
      box.current.style.transform = `translateX(${(-g.pw / 2) * (1 - next.p)}px)`;
  };
  useLayoutEffect(() => {
    if (turnRef.current) paintTurn(turnRef.current);
  });
  const animate = (
    value: Turn,
    to: number,
    duration: number,
    done: () => void,
  ) => {
    cancelAnimationFrame(anim.current);
    effects.current.forEach(effect => effect.cancel());
    effects.current = [];
    const from = value.p;
    const D = reduced ? 120 : Math.max(100, duration * Math.abs(to - from));
    updateTurn(value);
    // Mount the leaf first, then let the browser compositor run the motion.
    // Frame updates stay independent of React renders and JavaScript timers.
    anim.current = requestAnimationFrame(() => {
      const el = leaf.current;
      if (!el) { anim.current = 0; updateTurn(null); return; }
      const frames: Keyframe[] = [], opacity: Keyframe[] = [], shifts: Keyframe[] = [];
      for (let i = 0; i <= 30; i++) {
        const p = from + (to - from) * (i / 30);
        const q = spread ? p : value.dir === 1 ? p : 1 - p;
        frames.push({transform: s.turn === "Slide"
          ? `translateX(${-value.dir * p * 100}%)`
          : `rotateY(${(spread && value.dir === -1 ? 180 : -180) * q}deg)`});
        opacity.push({opacity: reduced ? 1 - p : value.kind === "page" && s.turn !== "Slide" && !spread && !fill && q > 0.55
          ? Math.max(0, 1 - (q - 0.55) / 0.45) : 1});
        shifts.push({transform: `translateX(${(-g.pw / 2) * (1 - p)}px)`});
      }
      const timing: KeyframeAnimationOptions = {duration: D, easing: "cubic-bezier(0.215, 0.61, 0.355, 1)", fill: "forwards"};
      const motion = el.animate(frames, timing);
      const active = [motion];
      if (el.firstElementChild) active.push(el.firstElementChild.animate(opacity, timing));
      if (value.kind !== "page" && box.current && spread) active.push(box.current.animate(shifts, timing));
      effects.current = active;
      void motion.finished.then(() => {
        // Commit the end pose before releasing the compositor animations.
        paintTurn({...value, p: to});
        active.forEach(effect => effect.cancel());
        effects.current = [];
        anim.current = 0;
        done();
        updateTurn(null);
      }, () => {});
    });
  };
  const finish = (value: Turn) => {
    if (value.kind === "open") {
      setClosed(false);
      return;
    }
    if (value.kind === "close") {
      setClosed(true);
      return;
    }
    let n = index + value.dir * (spread ? 2 : 1);
    if (pages[n]?.blank) n++;
    if (pages[n]) commitAnchor(pages[n].start);
  };
  const turnPage = (dir: number) => {
    if (busy || selection || editing) return;
    if (anim.current || turnRef.current) {
      if (turnRef.current?.kind === "page" && anim.current) {
        pendingTurn.current = dir;
        effects.current.forEach(effect => { effect.playbackRate = 2; });
      }
      return;
    }
    if (closed) {
      if (dir > 0) openClose();
      return;
    }
    if (!canTurn(dir)) return;
    const value: Turn = { dir, p: 0, kind: "page" };
    animate(value, 1, 420, () => finish(value));
  };
  const openClose = () => {
    if (anim.current || busy) return;
    const value: Turn = {
      dir: 1,
      p: closed ? 0 : 1,
      kind: closed ? "open" : "close",
    };
    animate(value, closed ? 1 : 0, closed ? 1100 : 950, () => finish(value));
  };
  // Coalesce repeated presses into the latest direction, then use the newly
  // committed anchor. A press during a turn must never silently disappear.
  useEffect(() => {
    if (!turn && !anim.current && pendingTurn.current !== null) {
      const dir = pendingTurn.current;
      pendingTurn.current = null;
      turnPage(dir);
    }
  });
  function down(e: ReactPointerEvent) {
    if (!e.isPrimary) {
      cancelDrag(e);
      return;
    }
    if (
      e.button !== 0 ||
      selectMode ||
      s.turn === "Scroll" ||
      anim.current ||
      turnRef.current ||
      selection ||
      editing ||
      (e.target as HTMLElement).closest("button,a,[data-highlight]")
    )
      return;
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      dx: 0,
      started: false,
      dir: 1,
      pointerId: e.pointerId,
      t: e.timeStamp,
      touch: e.pointerType !== "mouse",
      text: e.pointerType === "mouse" && !!(e.target as HTMLElement).closest(".page-text"),
    };
    // Capture after a horizontal drag begins, preserving taps on highlights.
  }
  function move(e: ReactPointerEvent) {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    // Let long presses and native selection handles keep ownership of the text.
    if (!d.started && (e.timeStamp - d.t > 350 || window.getSelection()?.toString().trim())) {
      drag.current = null;
      return;
    }
    d.dx = e.clientX - d.x;
    if (d.text && Math.hypot(d.dx, e.clientY - d.y) > 4) {
      drag.current = null;
      return;
    }
    if (
      !d.started &&
      Math.abs(e.clientY - d.y) > Math.abs(d.dx) &&
      Math.abs(e.clientY - d.y) > 8
    ) {
      drag.current = null;
      return;
    }
    if (!d.started && Math.abs(d.dx) > (d.touch ? 24 : 8) && Math.abs(d.dx) > Math.abs(e.clientY - d.y) * 1.5 && !closed) {
      d.dir = d.dx < 0 ? 1 : -1;
      if (!canTurn(d.dir)) return;
      d.started = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    if (d.started) {
      const p = Math.max(0, Math.min(1, (-d.dx * d.dir) / (g.pw * 1.05)));
      const value: Turn = { kind: "page", dir: d.dir, p };
      if (!turnRef.current) updateTurn(value);
      else turnRef.current = value;
      paintTurn(value);
    }
  }
  function cancelDrag(e: ReactPointerEvent) {
    // Touch begins with implicit capture on the touched child. Its loss bubbles
    // when we transfer capture to the book; the gesture still belongs to us.
    if (e.type === "lostpointercapture" && e.target !== e.currentTarget) return;
    const d = drag.current;
    drag.current = null;
    if (d?.started && turnRef.current && !anim.current) {
      animate(turnRef.current, 0, 240, () => {});
    }
  }
  function up(e: ReactPointerEvent) {
    const d = drag.current;
    if (d && d.pointerId !== e.pointerId) return;
    drag.current = null;
    if (!d) return;
    if (d.started) {
      const value = turnRef.current!;
      const distance = Math.max(0, -d.dx * d.dir);
      const speed = distance / Math.max(1, e.timeStamp - d.t);
      const commit = distance >= Math.max(48, Math.min(96, g.pw * 0.16)) ||
        (distance >= 48 && speed > 0.35);
      animate(value, commit ? 1 : 0, commit ? 360 : 240, () => {
        if (commit) finish(value);
      });
      return;
    }
    if (Math.abs(d.dx) > 8) return;
    // A press-and-hold is a word selection, never a page turn.
    if (e.timeStamp - d.t > 450 || window.getSelection()?.toString().trim()) return;
    if (closed) {
      openClose();
      return;
    }
    // Taps only operate chrome. Page turns have explicit buttons and swipes,
    // so reaching for a word or waking controls cannot lose the passage.
    if (immersive) {
      if (navIdle) wakeNav();
      else { window.clearTimeout(navTimer.current); setNavIdle(true); }
    } else {
      setChrome(true);
      wakeNav();
    }
  }
  function onSelect() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return;
    const r = sel.getRangeAt(0);
    if (!root.current?.contains(r.commonAncestorContainer)) return;
    const get = (node: Node, offset: number): Anchor | null => {
      const el = (
        node.nodeType === 3 ? node.parentElement : (node as HTMLElement)
      )?.closest<HTMLElement>("[data-offset]");
      if (!el) return null;
      const range = document.createRange();
      range.setStart(el, 0);
      try {
        range.setEnd(node, offset);
      } catch {
        return null;
      }
      return {
        section: Number(el.dataset.section),
        block: Number(el.dataset.block),
        offset: Number(el.dataset.offset) + range.toString().length,
      };
    };
    const sa = get(r.startContainer, r.startOffset),
      ea = get(r.endContainer, r.endOffset);
    if (sa && ea && sel.toString().trim()) {
      const bounds = r.getBoundingClientRect();
      setSelectionPoint({
        x: bounds.left + bounds.width / 2,
        y: Math.max(70, Math.min(window.innerHeight - 170, bounds.bottom + 12)),
        top: bounds.top,
        bottom: bounds.bottom,
      });
      setSelection({ start: sa, end: ea, quote: sel.toString().trim() });
      setNote("");
    }
  }
  const openNotebook = () => {
    try {
      sessionStorage.setItem("rw-notebook-from", book.id);
    } catch {}
    navigate(`/book/${book.id}/notebook`);
  };
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  });
  // Long-press word selection on touch fires no mouseup, so follow the selection itself.
  useEffect(() => {
    let timer = 0;
    const change = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed) onSelectRef.current();
      }, 320);
    };
    document.addEventListener("selectionchange", change);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("selectionchange", change);
    };
  }, []);
  // Tapping anywhere outside the selection toolbar dismisses it without turning the page.
  useEffect(() => {
    if (!selection) return;
    const away = (e: PointerEvent) => {
      if ((e.target as HTMLElement | null)?.closest(".selection-ui")) return;
      setSelection(null);
      window.getSelection()?.removeAllRanges();
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [selection]);
  const wakeNav = useCallback(() => {
    setNavIdle(false);
    window.clearTimeout(navTimer.current);
    navTimer.current = window.setTimeout(() => {
      // Keyboard users keep their controls until focus returns to the book.
      if (document.activeElement?.matches(':focus-visible') && document.activeElement.closest('.reader-controls,.exit-full')) return;
      setNavIdle(true);
    }, 2600);
  }, []);
  useEffect(() => {
    // Reveal controls on entry; page turns leave the immersive page undisturbed.
    wakeNav();
    return () => window.clearTimeout(navTimer.current);
  }, [wakeNav, full]);
  const saveHighlight = async (color: Color) => {
    if (!selection) return;
    await l.saveAnnotation({
      id: crypto.randomUUID(),
      bookId: book.id,
      kind: "highlight",
      range: { start: selection.start, end: selection.end },
      quote: selection.quote,
      color,
      note,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      review: { due: Date.now() + 86400000, interval: 1 },
    });
    setSelection(null);
    setNote("");
    window.getSelection()?.removeAllRanges();
  };
  const bookmark = () => {
    const existing = bookmarked;
    void l.saveAnnotation(
      existing
        ? { ...existing, deleted: true }
        : {
            id: crypto.randomUUID(),
            bookId: book.id,
            kind: "bookmark",
            range: { start: first?.start || anchor, end: first?.start || anchor },
            quote: `Page ${a}`,
            color: "pink",
            note: "",
            createdAt: Date.now(),
            updatedAt: Date.now(),
          },
    );
  };
  const jump = (at: Anchor) => {
    if(!book.sections[at.section]?.blocks.some(hasReadableContent) && book.sourcePdfBlobId){
      setOriginalPageIndex(book.pageMarks.find(m=>m.at.section===at.section)?.index || 0);
      setPanel('original');return;
    }
    commitAnchor(at);
    setClosed(false);
    setPanel(null);
  };
  const fullscreen = async () => {
    if (full) {
      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen();
        } catch {
          // The browser may already have left full screen.
        }
      }
      setFull(false);
      return;
    }
    // Fill the reading page itself, not the whole document. Phones without the
    // Fullscreen API fall back to the same fixed, chrome-free reading view.
    try {
      if (shell.current?.requestFullscreen) {
        await shell.current.requestFullscreen();
      }
      setFull(true);
    } catch {
      setFull(true);
    }
  };
  const deferredSearch = useDeferredValue(search);
  const found = useMemo(() => searchBook(book, deferredSearch, 60), [deferredSearch, book]);
  const results = found.hits;
  useEffect(() => {
    if (panel !== "original" || !book.sourcePdfBlobId) return;
    let alive = true,
      url = "";
    loadBlob(book.sourcePdfBlobId)
      .then(async (blob) => {
        if (blob && alive) {
          if (blob.type !== "application/pdf" || (await blob.slice(0,5).text()) !== "%PDF-") throw new Error("Original file is not a PDF.");
          url = URL.createObjectURL(blob);
          setOriginalBlob(blob);
          setOriginalUrl(url);
        }
      })
      .catch((e) => setMessage(e.message));
    return () => {
      alive = false;
      URL.revokeObjectURL(url);
      setOriginalUrl("");
      setOriginalBlob(null);
    };
  }, [panel, book.sourcePdfBlobId, loadBlob]);
  const P = (n: number) => pages[n] || null;
  let ul: ScreenPage | null = null,
    ur: ScreenPage | null = null,
    front: ScreenPage | null = null,
    back: ScreenPage | null = null,
    frontCover = false,
    urCover = false,
    backInside = false,
    hasLeaf = false;
  let shift = closed && spread ? -g.pw / 2 : 0;
  const forward = turn?.dir !== -1;
  if (turn && turn.kind !== "page") {
    ur = spread ? P(index + 1) : P(index);
    frontCover = true;
    back = spread ? P(index) : null;
    backInside = !spread;
    hasLeaf = true;
    shift = spread ? (-g.pw / 2) * (1 - turn.p) : 0;
  } else if (closed) {
    urCover = true;
  } else if (turn) {
    hasLeaf = true;
    if (spread) {
      if (forward) {
        ul = P(index);
        ur = P(index + 3);
        front = P(index + 1);
        back = P(index + 2);
      } else {
        ul = P(index - 2);
        ur = P(index + 1);
        front = P(index);
        back = P(index - 1);
      }
    } else {
      const outgoing = forward || s.turn === "Slide" || reduced;
      ur = outgoing ? P(index + (forward ? 1 : -1)) : P(index);
      front = outgoing ? P(index) : P(index - 1);
    }
  } else {
    ul = spread ? P(index) : null;
    ur = spread ? P(index + 1) : P(index);
  }
  const q = turn ? (spread ? turn.p : forward ? turn.p : 1 - turn.p) : 0,
    qs = Math.sin(q * Math.PI),
    frontOpacity = !turn
      ? 1
      : reduced
        ? 1 - turn.p
        : turn.kind === "page" &&
            s.turn !== "Slide" &&
            !spread &&
            !fill &&
            q > 0.55
          ? Math.max(0, 1 - (q - 0.55) / 0.45)
          : 1;
  const stacks = (n: number, dir: number) =>
    Array.from(
      { length: n },
      (_, i) =>
        `${dir * (i + 1) * 1.6}px ${(i + 1) * 0.6}px 0 ${i % 2 ? t.page : t.edge}`,
    );
  const stack = [
    ...(spread && !closed ? stacks(1 + Math.round(info.pct * 6), -1) : []),
    ...stacks(1 + Math.round((1 - info.pct) * 6), 1),
    "0 1px 2px rgba(40,28,14,.08)",
    "0 8px 18px rgba(40,28,14,.08)",
    "0 26px 56px rgba(40,28,14,.12)",
  ].join(",");
  const foldW = Math.round(Math.max(40, Math.min(84, g.pw * 0.12))),
    [k, hi] = {
      Auto: ["var(--paper-fold)", "var(--paper-glint)"],
      Paper: [0.55, 0.2],
      Sepia: [0.58, 0.16],
      Dusk: [0.85, 0.04],
      Night: [0.95, 0.025],
    }[s.paper];
  const foldShade = (opacity: number) => `rgb(0 0 0 / calc(${opacity} * ${k}))`;
  const foldBg = `linear-gradient(to right, transparent, ${foldShade(.035)} 22%, ${foldShade(.1)} 38%, ${foldShade(.22)} 46%, ${foldShade(.34)} 49.2%, ${foldShade(.34)} 50.8%, ${foldShade(.2)} 54%, ${foldShade(.08)} 63%, ${foldShade(.025)} 80%, transparent)`;
  const renderPage = (
    page: ScreenPage | null,
    side: "left" | "right" | "single",
    extra: Partial<React.ComponentProps<typeof Page>> = {},
  ) => (
    <Page
      page={page}
      book={book}
      g={g}
      settings={s}
      side={side}
      annotations={annotations}
      loadBlob={l.loadBlob}
      onNavigate={jump}
      onSourcePage={index=>{setOriginalPageIndex(index);setPanel("original");}}
      onAnnotation={(a) => {
        setEditing(a);
        setNote(a.note);
      }}
      {...extra}
    />
  );
  return (
    <div
      ref={shell}
      className={`reader ${phone ? "phone-reader" : ""} ${fill ? "fill-reader" : ""} ${full ? "is-full" : ""} ${immersive ? "immersive-reader" : ""} ${controlsHidden ? "controls-hidden" : ""} ${selectMode ? "selecting" : ""}`}
      onKeyDownCapture={e => { if (e.key === "Tab") wakeNav(); }}
      onPointerMove={e => { if (immersive && e.pointerType === "mouse" && !turnRef.current && (e.movementX || e.movementY)) wakeNav(); }}
      style={
        {
          backgroundColor: s.paper === "Auto" ? t.desk : `color-mix(in srgb, ${t.page} 38%, ${t.desk})`,
          color: t.muted,
          "--reader-page": t.page,
          "--reader-ink": t.ink,
          "--reader-desk": t.desk,
          "--reader-chip": t.chip,
          "--reader-on": t.on,
          "--reader-accent": t.accent,
          "--reader-muted": t.muted,
        } as CSSProperties
      }
    >
      {!full && (
        <ReaderHeader
          book={book}
          chapter={book.sections[visibleAnchor.section]?.title}
          settings={s}
          hidden={phone && !chrome}
          closed={closed}
          onLibrary={()=>navigate("/")}
          onLayout={wideLayout=>void l.saveSettings({...s,wideLayout})}
          onOriginal={()=>void l.saveReadingMode(book,"original")}
          onOriginalPage={()=>{setOriginalPageIndex(null);setPanel("original");}}
          onContents={()=>setPanel("contents")}
          onSearch={()=>setPanel("search")}
          onNotebook={openNotebook}
          onListen={audio?.supported ? listen : undefined}
          listening={listeningNow}
          onComfort={()=>setPanel("comfort")}
          onCover={()=>setPanel("cover")}
          onFullScreen={fullscreen}
          onCloseBook={openClose}
        />
      )}
      <main className="reader-main">
        <div
          ref={root}
          className="book-root"
          tabIndex={0}
          aria-label={immersive ? "Book. Tap for controls. Swipe or use the page buttons to turn pages. Arrow keys turn pages." : "Book. Arrow keys turn pages."}
          onKeyDown={(e) => {
            if ((e.target as HTMLElement).closest("input,textarea,button"))
              return;
            if (["ArrowRight", "PageDown", " "].includes(e.key)) {
              e.preventDefault();
              turnPage(1);
            }
            if (["ArrowLeft", "PageUp"].includes(e.key)) {
              e.preventDefault();
              turnPage(-1);
            }
          }}
          onMouseUp={onSelect}
          onClickCapture={readFromHere}
          onKeyUp={onSelect}
          onTouchEnd={() => setTimeout(onSelect, 80)}
          onPointerDownCapture={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            if (!immersive && (e.clientX - r.left < 110 || r.right - e.clientX < 110)) wakeNav();
          }}
        >
          {busy && (
            <div className="pagination-status" role="status">
              Setting your pages…
            </div>
          )}
          {s.turn === "Scroll" && !closed ? (
            <ScrollReader
              book={book}
              settings={s}
              anchor={anchor}
              onProgress={commitAnchor}
              onNavigate={jump}
              onSourcePage={index=>{setOriginalPageIndex(index);setPanel("original");}}
              annotations={annotations}
              loadBlob={l.loadBlob}
              onAnnotation={(a) => {
                setEditing(a);
                setNote(a.note);
              }}
            />
          ) : (
            <div
              ref={box}
              className="book-box"
              style={
                {
                  "--fold-opacity": closed ? 0 : 1,
                  width: g.bookW,
                  height: g.bookH,
                  transform: `translateX(${shift}px)`,
                  perspective: g.bookW * 2.2,
                  touchAction: selectMode ? "auto" : "pan-y",
                } as CSSProperties
              }
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={cancelDrag}
              onLostPointerCapture={cancelDrag}
              onClick={(e) => {
                if ((e.target as HTMLElement).closest("[data-highlight]"))
                  return;
                if (e.detail === 1 && closed) openClose();
              }}
            >
              <div
                className="book-backdrop"
                style={{
                  left: spread && closed ? g.pw : 0,
                  width: spread && !closed ? g.bookW : g.pw,
                  boxShadow: fill ? "none" : stack,
                }}
              />
              {ul && (
                <div className="under-page" style={{ left: 0, width: g.pw }}>
                  {renderPage(ul, "left")}
                </div>
              )}
              {(ur || urCover) && (
                <div
                  className="under-page"
                  style={{ left: spread ? g.pw : 0, width: g.pw }}
                >
                  {renderPage(ur, spread ? "right" : "single", {
                    cover: urCover,
                  })}
                  <div
                    className="page-shade"
                    style={{
                      background: turn
                        ? `linear-gradient(to right,rgba(40,28,14,${0.11 * qs}),transparent 80%)`
                        : "none",
                    }}
                  />
                </div>
              )}
              {fill && !closed && <div className="fill-stack" />}
              {spread && (!closed || (turn && turn.kind !== "page")) && (
                <>
                  <div
                    className="center-fold"
                    style={{
                      left: g.pw - foldW / 2,
                      width: foldW,
                      background: foldBg,
                    }}
                  />
                  <div
                    className="crease-highlight"
                    style={{
                      left: g.pw - foldW * 0.18,
                      width: foldW * 0.36,
                      background: `linear-gradient(to right, transparent, rgb(255 255 255 / ${hi}) 14%, transparent 30%, transparent 70%, rgb(255 255 255 / calc(${hi} * .8)) 86%, transparent)`,
                    }}
                  />
                  <div
                    className="spine-hairline"
                    style={{ left: g.pw - 0.5 }}
                  />
                  {!fill && (
                    <div
                      className="contact-dip"
                      style={{ left: g.pw - foldW, width: foldW * 2 }}
                    />
                  )}
                </>
              )}
              {hasLeaf && (
                <div
                  ref={leaf}
                  className={`turning-leaf ${reduced ? "reduced-leaf" : s.turn === "Slide" ? "slide-leaf" : ""}`}
                  style={{
                    left: spread && forward ? g.pw : 0,
                    width: g.pw,
                    transformOrigin:
                      spread && !forward ? "right center" : "left center",
                    transform:
                      s.turn === "Slide"
                        ? `translateX(${-turn!.dir * turn!.p * 100}%)`
                        : `rotateY(${(spread && !forward ? 180 : -180) * q}deg)`,
                  }}
                >
                  <div className="leaf-face" style={{ opacity: frontOpacity }}>
                    {renderPage(
                      front,
                      spread ? (forward ? "right" : "left") : "single",
                      { cover: frontCover, decorative: true },
                    )}
                    <div
                      className="page-shade"
                      style={{
                        background: `linear-gradient(${spread && !forward ? "to right" : "to left"},rgba(40,28,14,${0.14 * q}),rgba(255,250,240,${0.07 * qs}) 24%,transparent 60%)`,
                      }}
                    />
                  </div>
                  {!reduced && s.turn !== "Slide" && (
                    <div className="leaf-face leaf-back">
                      {renderPage(
                        back,
                        spread ? (forward ? "left" : "right") : "single",
                        { inside: backInside, decorative: true },
                      )}
                      <div
                        className="page-shade"
                        style={{
                          background: `linear-gradient(to right,rgba(40,28,14,${0.15 * (1 - q)}),transparent 62%)`,
                        }}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="reader-controls" inert={controlsHidden} aria-hidden={controlsHidden || undefined} onPointerDown={wakeNav}>
          {(!full || s.turn !== "Scroll") && (
            <footer className="book-footer">
              <button
                className="icon-button"
                aria-label="Previous page"
                disabled={closed || index === 0}
                onClick={() => turnPage(-1)}
              >
                <Icon name="back" size={18} />
              </button>
              <div className="footer-content">
                <div className="reader-progress" role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(info.pct*100)}>
                  <div
                    style={{ width: `${info.pct * 100}%`, background: t.accent }}
                  />
                </div>
                <div className="footer-labels">
                  <button className="reader-page-position" title={book.pagination==='flow'?'Contents':'Go to a page'} aria-label={book.pagination==='flow'?'Contents':`Go to page. Currently page ${a} of ${book.printPageCount}`} onClick={()=>setPanel("contents")}>
                    {book.pagination==='flow'?`${Math.round(wordProgress(book,anchor,l.speedFor(book)).pct*100)}% read`:closed
                      ? `Closed · resume at p. ${a}`
                      : `${a === b ? "p." : "pp."} ${a === b ? a : `${a}–${b}`} of ${book.printPageCount}`}
                    <span className="page-position-chevron" aria-hidden="true">⌄</span>
                  </button>
                  <span className="reader-time-left">
                    {closed
                      ? "Tap the cover to open"
                      : `${info.minutes} min left in chapter${goalLeft ? ` · ${unitLabel(goal!.unit, goalLeft)} to today’s goal` : ""}`}
                  </span>
                </div>
              </div>
              <button
                className="icon-button"
                aria-label={closed ? "Open book" : "Next page"}
                disabled={!closed && !canTurn(1)}
                onClick={() => turnPage(1)}
              >
                <Icon name="next" size={18} />
              </button>
            </footer>
          )}
        {!closed && (
          <div className="reader-bottom-tools" role="toolbar" aria-label="Reading actions" inert={controlsHidden} aria-hidden={controlsHidden || undefined} onPointerDown={wakeNav}>
            <button onClick={bookmark} aria-label={bookmarked ? 'Remove bookmark' : 'Bookmark this passage'} aria-pressed={!!bookmarked}>
              <Icon name={bookmarked ? "check" : "bookmark"} size={17} /><span className="dock-label">{bookmarked ? "Bookmarked" : "Bookmark"}</span>
            </button>
            <button
              aria-pressed={selectMode}
              aria-label={selectMode ? "Done selecting" : "Highlight / note"}
              onClick={() => { setSelectMode((v) => !v); if (!selectMode) setMessage("Select a passage, then choose a highlight color or Note."); }}
            >
              <Highlighter size={17} strokeWidth={1.7} aria-hidden="true"/>
              <span className="dock-label">{selectMode ? "Done selecting" : "Highlight / note"}</span>
            </button>
            {(compact || full) && (
              <>
                <button aria-label="Contents" title="Contents and go to page" onClick={() => setPanel("contents")}><Icon name="contents" size={18}/><span className="dock-label">Contents</span></button>
                <button aria-label="Search" title="Search in book" onClick={() => setPanel("search")}><Icon name="search" size={18}/><span className="dock-label">Search</span></button>
              </>
            )}
            {full && <>
              {audio?.supported && <button onClick={listen} aria-label={listeningNow ? "Pause reading aloud" : "Listen to this book"} aria-pressed={listeningNow}><Headphones size={17} strokeWidth={1.7} aria-hidden="true"/><span className="dock-label">Listen</span></button>}
              <button onClick={() => setPanel('comfort')} aria-label="Type and comfort settings">Aa</button>
              <button aria-label="Notebook" title="Notebook" onClick={openNotebook}><Icon name="notebook" size={18}/><span className="dock-label">Notebook</span></button>
            </>}
            {compact && !full && <button onClick={fullscreen} aria-label="Full screen"><Icon name="full" size={16}/></button>}
            {book.sourcePdfBlobId && (!phone || full) && (
              <button aria-label="Original PDF" title="View the original PDF page" onClick={() => {setOriginalPageIndex(null);setPanel("original");}}><Icon name="file" size={17}/><span className="dock-label">Original PDF</span></button>
            )}
            <span className="reader-save-status" role="status" title={l.guest ? "Your progress is saved in this browser" : l.status}>
              <Icon name={l.guest || l.status === "All changes synced" ? "check" : "cloud"} size={14}/>
              {l.guest ? "Saved on this device" : l.status === "All changes synced" ? "All changes saved" : l.status}
            </span>
          </div>
        )}
        </div>
        {full && (
          <button
            className="exit-full icon-button"
            inert={controlsHidden}
            aria-hidden={controlsHidden || undefined}
            aria-label="Exit full screen"
            onClick={fullscreen}
          >
            <Icon name="close" />
          </button>
        )}
      </main>
      <div className={`warm-overlay ${warm ? "is-on" : ""}`} aria-hidden="true" />
      {message && (
        <button className="toast" onClick={() => setMessage("")}>
          {message}
        </button>
      )}
      {listening && !closed && <ReaderPlayer hidden={controlsHidden} following={following} onFollow={() => setFollowing(true)} />}
      {panel === "comfort" && (
        <Comfort
          settings={s}
          onChange={(v) => void l.saveSettings(v)}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "contents" && (
        <Modal title={book.pagination==='flow'?'Contents':'Contents & go to page'} onClose={() => setPanel(null)}>
          {book.pagination!=='flow'&&<form
            className="go-page"
            onSubmit={(e) => {
              e.preventDefault();
              const mark = findPrintedPage(book.pageMarks, goPage,book.pageAliases);
              if (mark) jump(mark.at);
              else setMessage("That printed page was not found in this book.");
            }}
          >
            <label>
              Print page
              <input
                value={goPage}
                onChange={(e) => setGoPage(e.target.value)}
                placeholder="113 or ix"
              />
            </label>
            <button className="button primary">Go</button>
          </form>}
          <ChapterNavigation book={book} currentSection={anchor.section} onSelect={(i,at)=>jump(at||sectionStart(book,i))}/>
        </Modal>
      )}
      {panel === "cover" && (
        <BookEditor book={book} library={l} onClose={() => setPanel(null)} />
      )}
      {panel === "search" && (
        <Modal title="Search in book" onClose={() => setPanel(null)}>
          <input
            autoFocus
            type="search"
            placeholder="Find a passage"
            aria-label="Search in book"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="search-results">
            {results.map((r, i) => (
              <button key={i} onClick={() => jump(r.at)}>
                <small>{book.pagination==='flow'?`Chapter ${r.at.section+1}`:`p. ${labelAt(book,r.at)}`}</small>
                <p>…{r.text}…</p>
              </button>
            ))}
            {found.total > results.length && <p>Showing the best {results.length} of {found.total} matches. Add more words to narrow it down.</p>}
            {search.trim().length > 1 && deferredSearch === search && !results.length && <p>No passages found.</p>}
          </div>
        </Modal>
      )}
      {panel === "original" && (
        <Modal
          title={`Original · p. ${a}`}
          className="original-modal"
          onClose={() => setPanel(null)}
        >
          {originalUrl && originalBlob ? (
            <>
              <OriginalPdfPreview blob={originalBlob} index={originalPageIndex ?? book.pageMarks.find(m=>m.label===a)?.index ?? 0}/>
              <a
                className="button"
                href={originalUrl}
                download={`${book.title}.pdf`}
              >
                Download original PDF
              </a>
            </>
          ) : (
            <p>Downloading your PDF…</p>
          )}
        </Modal>
      )}
      {selection && (
        <SelectionToolbar
          quote={selection.quote}
          note={note}
          onNote={setNote}
          position={selectionPoint}
          onColor={(c) => void saveHighlight(c)}
          onClose={() => {
            setSelection(null);
            window.getSelection()?.removeAllRanges();
          }}
          onSearch={() => {
            setSearch(selection.quote);
            setSelection(null);
            setPanel("search");
          }}
        />
      )}
      {editing && (
        <SelectionToolbar
          selectedColor={editing.color}
          quote={editing.quote}
          note={note}
          onNote={setNote}
          position={selectionPoint}
          onColor={(color) => {
            void l.saveAnnotation({ ...editing, color, note });
            setEditing(null);
          }}
          onDelete={() => {
            void l.saveAnnotation({ ...editing, deleted: true });
            setEditing(null);
          }}
          onClose={() => setEditing(null)}
          onSearch={() => {
            setSearch(editing.quote);
            setEditing(null);
            setPanel("search");
          }}
        />
      )}
      {(offer || returnSpot) && (
        <div className="resume-offer" role="status">
          {offer ? (
            <>
              <span>You read further on another device (p. {offer.label}).</span>
              <button className="button primary" onClick={() => { commitAnchor(offer.at); setOffer(null); setReturnSpot(null); }}>Continue there</button>
              <button className="button" onClick={() => setOffer(null)}>Stay here</button>
            </>
          ) : (
            returnSpot && (
              <>
                <span>Jumped ahead?</span>
                <button className="button" onClick={() => { commitAnchor(returnSpot.at); setReturnSpot(null); }}>Back to p. {returnSpot.label}</button>
                <button className="icon-button" aria-label="Dismiss" onClick={() => setReturnSpot(null)}><Icon name="close" size={16} /></button>
              </>
            )
          )}
        </div>
      )}
    </div>
  );
}
