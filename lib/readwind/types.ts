export type Anchor = { section: number; block: number; offset: number };
export type Block =
  | {
      type: "p" | "h" | "quote";
      text: string;
      /** A contents row remains separate from prose and points to a physical source page. */
      contentsEntry?: boolean;
      targetPageIndex?: number;
      styles?:import('./rich-text').TextStyleRun[];
      layout?:'verse'|'code'|'list'|'dialogue';
      footnoteRefs?: { at: number; noteId: string }[];
      internalLinks?: {start:number;end:number;at:Anchor}[];
    }
  | { type: "figure"; blobId: string; caption?: string; text?: string; aspectRatio?:number; sourcePageIndex?:number; fullPage?:boolean;sourcePdf?:boolean };
export type Section = {
  id: string;
  title: string;
  heading: boolean;
  level?:number;
  blocks: Block[];
};
export type PageMark = { label: string; index: number; at: Anchor };
export type Book = {
  sourceFormat?: 'pdf'|'epub'|'html';
  sourceBlobId?: string;
  pagination?: 'printed'|'flow';
  chapterLinks?: {title:string;level:number;at:Anchor}[];
  catalog?: {editionId:string;version:string;assets:{id:string;sha256:string;bytes:number;type:string}[];subjects:string[]};
  id: string;
  title: string;
  author: string;
  addedAt: number;
  lastOpenedAt: number;
  cover: {
    color: string;
    fg: string;
    kind: "typeset" | "pdfPage" | "image";
    blobId?: string;
  };
  /** First PDF page rendered at import time, kept so the cover can be switched back. */
  pdfCoverBlobId?: string;
  /** A cover image chosen by the reader, kept when switching cover styles. */
  customCoverBlobId?: string;
  printPageCount: number;
  sections: Section[];
  pageMarks: PageMark[];
  navigation?:{title:string;level:number;pageIndex:number}[];
  pageAliases?:{label:string;index:number}[];
  sourcePdfBlobId?: string;
  sample?: boolean;
  revision?: number;
  readingMode?: 'original'|'reflow';
  readingStatus?: 'reading'|'to-read'|'finished';
  /** Optional finish-by date (YYYY-MM-DD); the daily time it needs is recalculated every day. */
  finishBy?: string;
  tags?: string[];
  importReport?: import('./pdf-layout').PdfImportReport;
  footnotes?: { id: string; marker: string; text: string; pageIndex?: number }[];
};
export type BookStats = { starts: number[]; sections: { start: number; end: number; blocks: number[] }[]; total: number; chars: number };
/**
 * What the shelf keeps of a book: everything except the text. Rows are derived from the stored
 * book by a Dexie middleware (see db.ts), so listing the library never deserialises book bodies.
 * Word offsets are block-exact, so progress read from the shelf is exact to the block.
 */
export type ShelfBook = Omit<Book, "sections" | "footnotes" | "importReport"> & {
  sections: Pick<Section, "id" | "title" | "heading" | "level">[];
  stats: BookStats;
  /** A readable line from the opening, for the shelf card. */
  opening: string;
  /** Every stored file the book uses (covers, source PDF, figures, shared assets). */
  assets: string[];
};
export type BookLike = Book | ShelfBook;
export type Annotation = {
  revision?: number;
  id: string;
  bookId: string;
  kind: "highlight" | "bookmark";
  range: { start: Anchor; end: Anchor };
  color: Color;
  quote: string;
  note: string;
  createdAt: number;
  updatedAt: number;
  deleted?: boolean;
  pdfRange?: {pageIndex:number;rects:{x:number;y:number;width:number;height:number}[]};
  review?: import('./spaced-repetition').Review;
};
export type Color = "yellow" | "green" | "blue" | "pink";
export type Progress = {
  bookId: string;
  at: Anchor;
  updatedAt: number;
  revision: number;
  wordsRead: number;
  deviceId: string;
};
export type Settings = {
  confirmBookDeletion?:boolean;
  /** Hour (0-6) the reader's day starts, so late-night reading counts toward the day it began. */
  dayStartHour?:number;
  /** Sufficient statistics of recall outcomes (count, recalled, summed predicted recall) for per-reader tuning. */
  reviewCal?:{n:number;hit:number;pred:number};
  readingPace?: import('./reading-pace').ReadingPace;
  readingLog?: import('./reading-log').ReadingLog;
  paper: "Auto" | "Paper" | "Sepia" | "Dusk" | "Night";
  font: "Literata" | "Source Serif" | "Atkinson";
  size: number;
  spacing: "Snug" | "Normal" | "Airy";
  turn: "Curl" | "Slide" | "Scroll";
  wideLayout: "spread" | "single";
  warmLight: boolean;
  restNudge: boolean;
  focusParagraph: boolean;
  goals?: import('./goals').Goals;
  listen?: ListenSettings;
  colorNames: Record<Color, string>;
};
export type ListenSettings = {
  rate: number;
  /** Chosen voice per language, so a French book keeps its French voice. */
  voiceByLang: Record<string, string>;
  highlight: "sentence" | "word";
  readCaptions: boolean;
  /** Unset until the reader chooses: on-device natural voices, or the system voice. */
  engine?: "natural" | "system";
  /** A natural voice id from lib/readwind/voices.ts. */
  naturalVoice?: string;
};
export const listenDefaults: ListenSettings = { rate: 1, voiceByLang: {}, highlight: "sentence", readCaptions: false };
export const defaults: Settings = {
  paper: "Auto",
  font: "Literata",
  size: 18,
  spacing: "Normal",
  turn: "Curl",
  wideLayout: "spread",
  warmLight: true,
  restNudge: true,
  focusParagraph: false,
  colorNames: {
    yellow: "Ideas",
    green: "Agree",
    blue: "Quotes",
    pink: "Question",
  },
};
export const colors: Record<Color, string> = {
  yellow: "#F3DE8A",
  green: "#C8DDB0",
  blue: "#BCD3E8",
  pink: "#EFC6C6",
};
export const families = {
  Literata: "Literata, Georgia, serif",
  "Source Serif": '"Source Serif 4", Georgia, serif',
  Atkinson: '"Atkinson Hyperlegible", sans-serif',
};
export const leading = { Snug: 1.45, Normal: 1.66, Airy: 1.9 };
export const themes = {
  Auto: {
    desk: "var(--bg-desk)",
    page: "var(--paper-base)",
    ink: "var(--ink)",
    muted: "var(--muted)",
    edge: "var(--line)",
    chip: "var(--accent-soft)",
    on: "var(--surface)",
    inside: "var(--paper-inside)",
    accent: "var(--accent)",
    hlYellow: "var(--mark-bg)",
    hlBlue: "var(--paper-alt-mark)",
  },
  Paper: {
    desk: "#D8D0C0",
    page: "#F6F0E3",
    ink: "#2A2622",
    muted: "#6B6358",
    edge: "#DCD2BF",
    chip: "#E6DECF",
    on: "#F6F0E3",
    inside: "#E9E0CB",
    accent: "#76501F",
    hlYellow: "#EBD8AE",
    hlBlue: "#CFE0EE",
  },
  Sepia: {
    desk: "#C9B794",
    page: "#EEDFC2",
    ink: "#3B2F22",
    muted: "#665440",
    edge: "#D6C29D",
    chip: "#D8C7A6",
    on: "#EEDFC2",
    inside: "#E2CFA9",
    accent: "#4A3A26",
    hlYellow: "#E8CB72",
    hlBlue: "#C9D5D6",
  },
  Dusk: {
    desk: "#1A1A1A",
    page: "#212121",
    ink: "#D8D3C9",
    muted: "#A8A49C",
    edge: "#3D3D3D",
    chip: "#3B3326",
    on: "#282828",
    inside: "#1D1D1D",
    accent: "#CBAB72",
    hlYellow: "#4B3F29",
    hlBlue: "#3A4A56",
  },
  Night: {
    desk: "#0D0D0D",
    page: "#161616",
    ink: "#BDB8AD",
    muted: "#A39E94",
    edge: "#303030",
    chip: "#302A20",
    on: "#262626",
    inside: "#111111",
    accent: "#BFA16C",
    hlYellow: "#3C3324",
    hlBlue: "#293742",
  },
};
