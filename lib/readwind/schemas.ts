import { z } from "zod";
import { safeId } from "./security";
import { logKey } from "./reading-log";
export const timestamp = z.number().int().min(0).max(8640000000000000);
export const anchor = z.object({
  section: z.number().int().min(0).max(1999),
  block: z.number().int().min(0).max(19999),
  offset: z.number().int().min(0).max(200000),
});
export const book = z
  .object({
    id: z.string().regex(safeId),
    sourceFormat: z.enum(['pdf','epub','html']).optional(),
    sourceBlobId: z.string().regex(safeId).optional(),
    pagination: z.enum(['printed','flow']).optional(),
    chapterLinks: z.array(z.object({title:z.string().max(5000),level:z.number().int().min(0).max(20),at:anchor})).max(20000).optional(),
    catalog: z.object({editionId:z.string().regex(safeId),version:z.string().regex(safeId),subjects:z.array(z.string().max(300)).max(100),assets:z.array(z.object({id:z.string().regex(safeId),sha256:z.string().regex(/^[a-f0-9]{64}$/),bytes:z.number().int().positive().max(20971520),type:z.enum(['application/pdf','application/epub+zip','text/plain','image/png','image/jpeg','image/webp'])})).max(2000)}).optional(),
    title: z.string().max(200000).min(1).max(500),
    author: z.string().max(200000).max(500),
    sections: z
      .array(
        z.object({
          id: z.string().max(120),
          title: z.string().max(5000),
          heading: z.boolean(),
          level:z.number().int().min(0).max(20).optional(),
          blocks: z
            .array(
              z.discriminatedUnion("type", [
                z.object({
                  type: z.enum(["p", "h", "quote"]),
                  text: z.string().max(200000),
                  contentsEntry: z.boolean().optional(),
                  layout:z.enum(['verse','code','list','dialogue']).optional(),
                  targetPageIndex: z.number().int().min(0).max(9999).optional(),
                  styles:z.array(z.object({start:z.number().int().min(0).max(200000),end:z.number().int().min(0).max(200000),bold:z.boolean().optional(),italic:z.boolean().optional()})).max(10000).optional(),
                  footnoteRefs: z
                    .array(
                      z.object({
                        at: z.number().int().min(0).max(200000),
                        noteId: z.string().max(120),
                      }),
                    )
                    .max(2000)
                    .optional(),
                  internalLinks:z.array(z.object({start:z.number().int().min(0).max(200000),end:z.number().int().min(0).max(200000),at:anchor})).max(2000).optional(),
                }),
                z.object({
                  type: z.literal("figure"),
                  blobId: z.string().regex(safeId),
                  text: z.string().max(200000).optional(),
                  caption: z.string().max(200000).optional(),
                  aspectRatio:z.number().positive().max(10000).optional(),
                  sourcePageIndex:z.number().int().min(0).max(9999).optional(),
                  fullPage:z.boolean().optional(),
                  sourcePdf:z.boolean().optional(),
                }),
              ]),
            )
            .min(1)
            .max(20000),
        }),
      )
      .min(1)
      .max(2000),
    pageMarks: z
      .array(
        z.object({
          label: z.string().max(120),
          index: z.number().int().min(0).max(9999),
          at: anchor,
        }),
      )
      .max(10000),
    navigation:z.array(z.object({title:z.string().max(5000),level:z.number().int().min(0).max(20),pageIndex:z.number().int().min(0).max(9999)})).max(20000).optional(),
    pageAliases:z.array(z.object({label:z.string().min(1).max(120),index:z.number().int().min(0).max(9999)})).max(20000).optional(),
    cover: z.object({
      kind: z.enum(["typeset", "pdfPage", "image"]),
      color: z
        .string()
        .max(200000)
        .regex(/^#[0-9a-f]{6}$/i),
      fg: z.string().regex(/^#[0-9a-f]{6}$/i),
      blobId: z.string().regex(safeId).optional(),
    }),
    pdfCoverBlobId: z.string().regex(safeId).optional(),
    customCoverBlobId: z.string().regex(safeId).optional(),
    addedAt: timestamp,
    lastOpenedAt: timestamp,
    printPageCount: z.number().int().positive().max(10000),
    sourcePdfBlobId: z.string().regex(safeId).optional(),
    sample: z.boolean().optional(),
    revision: z.number().int().min(0).max(2147483646).optional(),
    readingStatus: z.enum(["reading","to-read","finished"]).optional(),
    finishBy: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    tags: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
    readingMode: z.enum(["original", "reflow"]).optional(),
    importReport: z
      .object({
        version: z.literal(1),
        recommendedMode: z.enum(["original", "reflow"]),
        warnings: z.array(z.string().max(2000)).max(10000),
        pages: z
          .array(
            z.object({
              index: z.number().int().min(0),
              width: z.number().positive(),
              height: z.number().positive(),
              ocrConfidence: z.number().min(0).max(100).optional(),
              sourcePreserved:z.boolean().optional(),
              autoOcr:z.boolean().optional(),
              verification:z.enum(['matched','disagreed','inconclusive']).optional(),
              characters: z.number().int().min(0).max(1000000),
              issues: z
                .array(
                  z.enum([
                    "columns",
                    "rotated-text",
                    "rtl",
                    "vertical-text",
                    "scanned",
                    "text-mapping",
                    "sparse",
                    "illustrated",
                    "low-ocr",
                    "extraction-error",
                    "technical-text","complex-layout","duplicate-text","suspect-text","cropped-text","scan-spread","ocr-mismatch","content-loss","structured-text",
                  ]),
                )
                .max(32),
            }),
          )
          .max(10000),
      })
      .optional(),
    footnotes: z
      .array(
        z.object({
          id: z.string().max(120),
          marker: z.string().max(120),
          text: z.string().max(200000),
          pageIndex: z.number().int().min(0).max(9999).optional(),
        }),
      )
      .max(20000)
      .optional(),
  })
  .superRefine((book, ctx) => {
    for(const link of book.chapterLinks||[]){const block=book.sections[link.at.section]?.blocks[link.at.block];if(!block||link.at.offset>(block.text?.length||0))ctx.addIssue({code:'custom',message:'Invalid chapter anchor'});}
    if (book.sections.reduce((n, s) => n + s.blocks.length, 0) > 100000)
      ctx.addIssue({ code: "custom", message: "Too many blocks" });
    for (const mark of book.pageMarks) {
      const block = book.sections[mark.at.section]?.blocks[mark.at.block];
      if (
        !block ||
        mark.at.offset > (block.text?.length || 0) ||
        mark.index >= book.printPageCount
      )
        ctx.addIssue({ code: "custom", message: "Invalid page anchor" });
    }
    for(const section of book.sections) for(const block of section.blocks)
      if(block.type!=='figure' && block.targetPageIndex!==undefined && block.targetPageIndex>=book.printPageCount)
        ctx.addIssue({code:'custom',message:'Invalid contents destination'});
    for(const section of book.sections)for(const block of section.blocks)if(block.type!=='figure')for(const link of block.internalLinks||[]){const target=book.sections[link.at.section]?.blocks[link.at.block];if(!target||link.start>=link.end||link.end>block.text.length||link.at.offset>(target.text?.length||0))ctx.addIssue({code:'custom',message:'Invalid internal link'});}
  });
export const progress = z.object({
  bookId: z.string().regex(safeId),
  at: anchor,
  deviceId: z.string().regex(safeId),
  wordsRead: z.number().int().min(0).max(10000000),
  revision: z.number().int().min(0).max(2147483646),
});
export const annotation = z.object({
  revision: z.number().int().min(0).max(2147483646).optional(),
  id: z.string().regex(safeId),
  bookId: z.string().regex(safeId),
  kind: z.enum(["highlight", "bookmark"]),
  range: z.object({ start: anchor, end: anchor }),
  color: z.enum(["yellow", "green", "blue", "pink"]),
  quote: z.string().max(50000),
  note: z.string().max(20000),
  createdAt: timestamp,
  updatedAt: timestamp,
  deleted: z.boolean().optional(),
  pdfRange: z
    .object({
      pageIndex: z.number().int().min(0),
      rects: z
        .array(
          z.object({
            x: z.number().min(0).max(1),
            y: z.number().min(0).max(1),
            width: z.number().min(0).max(1),
            height: z.number().min(0).max(1),
          }),
        )
        .max(2000),
    })
    .optional(),
  review: z
    .object({
      due: z.number(),
      interval: z.number().int().min(0).max(3650),
      stability: z.number().min(0).max(100000).optional(),
      difficulty: z.number().min(1).max(10).optional(),
      reps: z.number().int().min(0).max(100000).optional(),
      lapses: z.number().int().min(0).max(100000).optional(),
      last: z.number().optional(),
    })
    .optional(),
});
export const settings = z.object({
  confirmBookDeletion:z.boolean().optional(),
  dayStartHour:z.number().int().min(0).max(6).optional(),
  reviewCal:z.object({n:z.number().int().min(0).max(1000000),hit:z.number().min(0).max(1000000),pred:z.number().min(0).max(1000000)}).optional(),
  readingPace: z.record(z.string().regex(safeId), z.object({
    samples:z.number().int().min(0).max(1000000000),
    words:z.number().min(0).max(1000000000000),
    seconds:z.number().min(0).max(7200),
    lm:z.number().min(-10).max(10).optional(),
    w:z.number().min(0).max(1000000).optional(),
    v:z.number().min(0).max(100).optional(),
    ra:z.number().min(-10).max(10).optional(),
    run:z.number().int().min(0).max(1000).optional(),
    cal:z.number().min(-1).max(1).optional(),
    cn:z.number().int().min(0).max(1000000000).optional(),
  })).refine(value=>Object.keys(value).length<=900).optional(),
  readingLog: z.record(z.string().regex(logKey), z.object({
    pages:z.number().int().min(0).max(100000),
    words:z.number().min(0).max(10000000),
    seconds:z.number().min(0).max(86400),
    listenSeconds:z.number().min(0).max(86400).optional(),
  })).refine(value=>Object.keys(value).length<=20000).optional(),
  paper: z.enum(["Auto", "Paper", "Sepia", "Dusk", "Night"]),
  font: z.enum(["Literata", "Source Serif", "Atkinson"]),
  size: z.number().min(14).max(28),
  spacing: z.enum(["Snug", "Normal", "Airy"]),
  turn: z.enum(["Curl", "Slide", "Scroll"]),
  wideLayout: z.enum(["spread", "single"]),
  warmLight: z.boolean(),
  restNudge: z.boolean(),
  focusParagraph: z.boolean(),
  goals: z.object({
    unit: z.enum(["minutes","pages"]),
    target: z.number().int().min(1).max(600),
    weeklyDays: z.number().int().min(1).max(7),
    history: z.array(z.object({from:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),unit:z.enum(["minutes","pages"]),target:z.number().int().min(1).max(600)})).max(200),
    showInReader: z.boolean().optional(),
    celebrate: z.boolean().optional(),
  }).optional(),
  listen: z.object({
    rate: z.number().min(0.5).max(3),
    voiceByLang: z.record(z.string().max(40), z.string().max(300)).refine(v=>Object.keys(v).length<=60),
    highlight: z.enum(["sentence","word"]),
    readCaptions: z.boolean(),
    engine: z.enum(["natural","system"]).optional(),
    naturalVoice: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/).optional(),
  }).optional(),
  colorNames: z.object({
    yellow: z.string().max(80),
    green: z.string().max(80),
    blue: z.string().max(80),
    pink: z.string().max(80),
  }),
});
