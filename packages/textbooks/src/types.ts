/**
 * Interactive textbook content model (SPEC-095).
 *
 * Hierarchy: book → unit → lesson → task.
 *
 * Every type here is pure data — no React, no platform APIs — so both the web
 * and mobile apps can consume the same content (ADR-0003: share logic, not
 * views).
 */

/** Optional task type. Affects presentation only, never interaction mechanics. */
export type TaskType = 'listening' | 'reading' | 'conversation' | 'writing';

/**
 * How a blank is answered.
 *
 * `given` is a worked example the workbook pre-fills; the printed answer key
 * deliberately omits those, so they must be modelled rather than inferred.
 */
export type BlankKind =
  | 'given'
  | 'choose'
  | 'type'
  /**
   * Answered *inside* a mock app, not by a blank widget.
   *
   * Its `answer`/`accept` are the expected values, so the mock app's reported
   * answer can be graded and cross-checked against the printed key like any
   * other blank. No `{{bN}}` marker or blank widget may reference it.
   */
  | 'goal'
  /**
   * Free text that is never graded — note-taking and free writing.
   *
   * Distinct from `type` because there is no correct answer: a `type` blank is
   * scored against `answer`, a `free` blank is only recorded. It is excluded from
   * the score exactly like `given`, and needs no answer-key entry.
   */
  | 'free'
  /**
   * A slot that shows what the student picked in an **earlier task**, read-only.
   *
   * B ➏ is B ➎'s article again: ➎ asks where the six illustrations go, and ➏ asks
   * for the words. Reading the article in ➏ without the pictures ➎ placed makes two
   * halves of one page look unrelated, so each tip's picture is carried over. The
   * pick belongs to the earlier task (`carriedFrom`), is never edited here, and is
   * never scored — changing ➎ changes what ➏ shows.
   */
  | 'carried'
  /**
   * A question the student answers in their head, then reveals the model answer to check.
   *
   * C ➌'s three comprehension questions are this: the key prints model sentences, not
   * exact strings, so there is nothing a text field could be marked against — the point
   * is to check whether you understood the recording. The blank renders a
   * **Check answer / Hide answer** control instead of an input, its `answer` is the model
   * sentence shown when checked, and nothing is graded. Checking all of a task's
   * self-check questions records its completion (see `TaskResponseStore.recordChecked`),
   * because there is no submission to complete it.
   */
  | 'selfCheck'
  /**
   * An **AI Chat conversation id**, written by a role-play chat's Start/Resume control.
   *
   * C ➐ asks the student to act out buying a ticket twice with an AI partner. The
   * conversation itself is AI Chat's (SPEC-115) — this blank holds only its id, so
   * "Resume Chat 1" works after closing the task and on the student's other device
   * through the same per-blank persistence and sync every answer uses (SPEC-111).
   * It carries `answer: ''`, is never typed into, never scored, and is validated to
   * belong to a `roleplay` chat (ADR-0056).
   */
  | 'chat';

/** A bank of options that `choose` blanks draw from. */
export interface Bank {
  id: string;
  /**
   * The values a blank may answer with.
   *
   * Often these ARE the printed options (B ➋: `快`), but B ➊ prints each option
   * as a letter plus a description (`a 高速动车组列车`) while the blank records
   * only the letter — hence `optionLabels`.
   */
  items: string[];
  /** Optional description shown beside a value, keyed by that value. */
  optionLabels?: Record<string, string>;
  /**
   * Optional picture shown with an option, keyed by that value.
   *
   * B ➌'s options are the seat classes the workbook photographs above each table, so
   * the student picks the class they can see. Unlike a `pictureSet`, an option image
   * is not what the blank stores — the blank answers with the class name, which is
   * what the answer key gives — so this is a bank, with pictures.
   */
  optionImages?: Record<string, string>;
  /**
   * Whether an option may be used by more than one blank. Defaults to false.
   *
   * This is a per-task fact, not a global rule: in B ➊ the answer key reuses
   * letter `a` for both ① and ⑤.
   */
  allowReuse?: boolean;
  /**
   * Offer these options **in the dialog at the blank**, instead of as a pool below the task.
   *
   * This is the shape every task-level bank a `choose` blank draws on now takes tree-wide: a pool
   * at the foot of the task is a screen away from the question, and a student who never scrolls to
   * it never learns there are choices. B ➌ was the first case (four seat classes with
   * photographs, asked about inside a sentence), and B ➏ made the problem sharp — its A–G
   * statements sat below an article a screen and a half long.
   *
   * A bank offered this way is **not** rendered as a pool at all; tapping the blank opens the
   * options, a spent option is dimmed (`allowReuse`), and an empty blank carries a caret so the
   * blank itself advertises the choices. Its blanks are `choose` — the validator enforces that,
   * because a typed blank cannot be picked from a dialog.
   *
   * A `given` blank may also name its bank, solely so its chip can open the choices **read-only**:
   * the student sees what the worked answer was chosen from, every tile is disabled, and the given
   * answer is marked eliminated (it is already placed, so it cannot answer another blank).
   */
  choicesInDialog?: boolean;
}

/**
 * One interactive blank.
 *
 * `id` mirrors the workbook's question index (`b1` ↔ ①) because those circled
 * numerals are question identifiers used to look answers up in the answer key.
 * They are NOT character-count hints — see `expectedLength`.
 */
export interface BlankSpec {
  id: string;
  kind: BlankKind;
  /**
   * The correct answer. Required for every kind — `given` and `free` included, where
   * it is an empty string, because "this blank has nothing to grade" is expressed by
   * the kind rather than by the field's absence.
   */
  answer: string;
  /**
   * Starting text for a **free** blank — an editable worked example, not an answer.
   *
   * D ➎ prints 路线's first two lines as a worked example; the student continues from them,
   * so the text has to be in the field but must remain editable. It is seeded only when no
   * response has been saved, and it never scores: a `free` blank is unscored whatever it
   * contains.
   */
  prefill?: string;
  /**
   * Additional accepted surface forms (e.g. alternate renderings).
   *
   * NOT yet script-variant aware: a traditional form is not automatically accepted
   * for its simplified equivalent. `expandAcceptedVariants` exists for that but has
   * no caller — see SPEC-095's Known Gaps.
   */
  accept?: string[];
  /**
   * Expected character count, driving boxed per-character entry.
   *
   * Defaults to `answer.length`. Set explicitly only for dictation tasks
   * (E ➊ / ➋), where the workbook prints one visible box per character.
   */
  expectedLength?: number;
  /**
   * Whether more than one option may be picked.
   *
   * B ➌ asks which two K1275 seat classes allow sleep, so one blank has to accept a
   * set. The response is stored as the picks joined by `、`, and grading compares the
   * two sets rather than the strings — so the order the student taps in does not
   * matter, and `accept[]` needs no permutations.
   */
  multiple?: boolean;
  /**
   * The blank's own recording.
   *
   * A numbered slot (A ➋, C ➊/➋) and a dictation item (E ➊/➋) are each one blank, so
   * the blank is the item and declares its recording. A blank inside a `passage` or
   * `dialogue` must NOT carry audio — there the block owns it, and the validator
   * rejects the combination.
   */
  audio?: AudioTrack[];
  /**
   * Id of a `Bank` this blank draws options from. Required for `choose` blanks
   * answered with text.
   */
  bank?: string;
  /**
   * Id of a `pictureSet` stimulus this blank draws options from. Used instead of
   * `bank` when the options are labelled pictures: the blank's answer is the
   * option's letter, and the validator checks it against the set's letters.
   */
  optionSet?: string;
  /**
   * Which answer-key item this blank is checked against.
   *
   * Defaults to the blank's own numeric id (`b3` → item ③). It matters when a
   * **single** key item covers several blanks: A ➌'s key reads
   * `2. 金敏俊: B、c`, i.e. one row giving both the "how" and the "where" answer,
   * so both of that row's blanks cite item 2.
   */
  /**
   * The key item to check against; `null` means the key has no item for this blank.
   *
   * D ➋ asks the student to number five topics in the recording's order *and* match
   * each to a description. The key's row numbers give the order and its bracketed
   * letters the descriptions, so the description blanks look their item up by
   * `keyIndex` while the order blanks opt out with `null` — otherwise each order
   * blank would be compared against the description of the row it sits in.
   */
  keyIndex?: number | null;
  /**
   * Which label-keyed answer-key item this blank is checked against.
   *
   * A ➊'s key names the blanks rather than numbering them
   * (`北京：C；成都：D；…`), because the blanks sit on a map next to city names.
   */
  keyLabel?: string;
  /**
   * For `carried`: the earlier task's blank whose pick this slot shows.
   *
   * The pick itself is read from that task's saved responses (ADR-0044 keeps state
   * device-local), not copied into this task's store, so re-answering the earlier
   * task changes what this slot shows. The source blank must print as a picture
   * slot; the validator checks both the task and the blank exist in the same book.
   */
  carriedFrom?: { taskId: string; blankId: string };
}

/** One labelled picture option in a `pictureSet`. */
export interface PictureOption {
  /** Option letter as printed, e.g. `A` — this is what a blank answers with. */
  letter: string;
  /** Caption under the picture. */
  label: string;
  /** Relative asset key. */
  image: string;
}

/** A lettered grid of pictures that blanks reference by letter. */
export interface PictureSetStimulus {
  kind: 'pictureSet';
  id: string;
  items: PictureOption[];
}

/** One spoken line of a dialogue. */
export interface DialogueLine {
  /** Speaker label as printed (e.g. 售票员); omitted for narration. */
  speaker?: string;
  /** L2 text, may carry `{{bN}}` markers. */
  text: string;
}

/** Speaker-labelled lines carrying inline blanks. */
export interface DialogueStimulus {
  kind: 'dialogue';
  id?: string;
  lines: DialogueLine[];
  /** The block's own recording, if it has one. */
  audio?: AudioTrack[];
}

/**
 * One table row.
 *
 * A row is an *item*: A ➌ puts one speaker's recording on their row, and the row's
 * two blanks answer to it. `cells` are L2 text and may carry `{{bN}}` markers.
 */
export interface TableRow {
  cells: string[];
  /**
   * A glyph drawn before the row's first cell — B ➊'s train emoji (🚄 for 高, 🚅 for 动 and 城).
   *
   * **Decoration, not text.** It is rendered outside the tokenized cell on purpose: a cell is
   * L2 vocabulary, where every token is a word the student can look up, and an emoji in that
   * stream becomes a token of its own — the lemmatizer returns it with an empty lemma list and
   * its own glyph as the pronunciation (so no reading is drawn above it), but tapping it still
   * opens the dictionary on 🚄. It also keeps the row's own text as the only thing the
   * tokenizer sees.
   */
  icon?: string;
  /** The row's own recording, if it has one. */
  audio?: AudioTrack[];
}

/**
 * A simple table.
 *
 * Cells are L2 text and may carry `{{bN}}` markers, so a table can hold blanks
 * without needing its own blank mechanism — B ➊ puts a blank in the 车型 column.
 */
export interface DataTableStimulus {
  kind: 'dataTable';
  id?: string;
  columns: string[];
  /**
   * A picture for a column, printed above its name — one asset key per entry in `columns`,
   * with `''` where a column has none.
   *
   * The workbook prints B ➌'s seat photographs this way: a photograph per seat class, with the
   * class name captioned under it, and the price rows below. The pictures are the column
   * headings, not a row of their own, which is why they live here rather than in `rows` — and
   * they are decoration, so they render as plain images and never as tappable options
   * (`Bank.optionImages` is what the dialog offers).
   */
  columnImages?: string[];
  rows: TableRow[];
}

/**
 * A list of rows the student drags into the recording's order (D ➋).
 *
 * The workbook prints a table with a blank per row for the position (1–5) and a second for the
 * row's description; picking a number from a dropdown asks the student to translate an ordering
 * into digits instead of doing the ordering. Drag is the exercise. Each row still records a
 * **position** in its own blank, so grading is untouched: a drop writes each row's index into its
 * position blank, whose answer is the position the recording gives it.
 *
 * `locked` marks a printed worked example (D ➋'s ① 路线 = 1): the row is pinned where it is,
 * cannot be dragged, and its position blank is a `given`.
 */
export interface OrderListStimulus {
  kind: 'orderList';
  id?: string;
  items: OrderListItem[];
}

export interface OrderListItem {
  /** Stable row id, used for drag identity — never for grading. */
  id: string;
  /** The row's L2 text, tokenized like any other content. */
  text: string;
  /** The blank recording this row's position (its answer is the correct 1-based position). */
  blankId: string;
  /** The blank recording the row's description, offered at the row (D ➋'s A–E). */
  descriptionBlankId?: string;
  /** A printed worked example: pinned in place, not draggable, position blank `given`. */
  locked?: boolean;
}

/**
 * A numbered row of blanks, printed as `① ___ ② ___ ③ ___`.
 *
 * The picture-set tasks (A ➋, C ➊, C ➋) have no passage: the student listens and
 * answers a run of numbered slots. Each blank renders with its workbook index,
 * which is also how the answer key refers to it.
 */
export interface NumberedBlanksStimulus {
  kind: 'numberedBlanks';
  ids: string[];
}

/**
 * A running L2 passage carrying inline `{{bN}}` blank markers.
 *
 * One passage is one *item*, which is what lets D ➊ carry a recording per
 * paragraph: its six paragraphs are six passages, each with its own `audio`, rather
 * than one text needing paragraph structure inside it.
 */
export interface PassageStimulus {
  kind: 'passage';
  text: string;
  /** The block's own recording, if it has one. */
  audio?: AudioTrack[];
  /**
   * Option pools printed at the **end of this passage**, by bank id.
   *
   * Where a bank is printed is a property of the exercise, not of the bank: A ➍ gives each
   * of its five summaries its own three-word pool, printed under that summary, so the words
   * are beside the blanks they fill instead of in one list at the foot of the task. A bank
   * no passage names stays task-level and renders below the stimulus (`TaskShell`).
   *
   * This is placement only. A blank still names its own bank (`BlankSpec.bank`), which is
   * what grading, the answer-key check and the pick behaviour read.
   */
  banks?: string[];
}

/**
 * A category heading with bulleted statements (D ➌).
 *
 * The recording's notes are printed as two categories — the words that answer the question
 * directly, and the extra information worth knowing — each statement behind a bullet. The
 * heading is tokenized L2 like everything else and is rendered in the primary colour; the
 * statements are ordinary passage text, so `{{bN}}` blanks work in them as they do in a
 * passage.
 */
export interface BulletNotesStimulus {
  kind: 'bulletNotes';
  id?: string;
  /** The category heading, e.g. 直接回答对方问题的话： */
  heading: string;
  /** One tokenized statement per bullet; each may carry inline `{{bN}}` blanks. */
  items: string[];
}

/** Where a pin's label and blank sit relative to its point. */
export type ImageMapPlacement = 'above' | 'below' | 'right';

/** One interactive slot on an image, positioned as a percentage of the image. */
export interface ImageMapPin {
  /** The blank rendered at this position. */
  blankId: string;
  /** Horizontal position, 0–100 (% of image width) — the point the label belongs to. */
  x: number;
  /** Vertical position, 0–100 (% of image height). */
  y: number;
  /**
   * The L2 label printed beside the blank, when the image carries no printed labels of
   * its own (A ➊'s map). Rendered as tokenized text, so a word can be looked up. Omit it
   * for an image that already prints its labels.
   */
  label?: string;
  /**
   * Where the label and its blank sit relative to `x`/`y`: above the point, below it, or
   * to its right. The map draws only the dot, so this is how the text is kept off it
   * where there is room. Defaults to `above`.
   */
  placement?: ImageMapPlacement;
  /** The pin's own recording, if it has one. */
  audio?: AudioTrack[];
}

/**
 * An image with positioned blanks.
 *
 * A pin is a point on the image — a printed dot, for A ➊'s map — and carries the blank,
 * the optional label beside it, and the side the pair sits on. The image itself draws no
 * names; an image that prints its own labels omits them.
 */
export interface ImageMapStimulus {
  kind: 'imageMap';
  id?: string;
  /** Relative asset key. */
  image: string;
  /** Displayed above the map, e.g. the picture bank the answers come from. */
  alt?: string;
  /**
   * Width ÷ height of the image, so a platform that lays the image out in a fixed box
   * (mobile) reserves the right shape and the percentage pins land on it.
   */
  aspectRatio?: number;
  pins: ImageMapPin[];
}

/** Ties one mock-app goal to the blank holding its expected answer. */
export interface MockAppGoalLink {
  /** Goal id as the app declares it. */
  id: string;
  /** The `goal` blank holding the expected answer. */
  blankId: string;
  prompt?: string;
  /**
   * A note under the prompt explaining how this task's answer follows from the
   * app's own screen — e.g. why the worked example's train is the fastest.
   *
   * Content, not UI copy (ADR-0045 §10): it names this app's facts (train
   * numbers, durations), so it is authored per app and never translated. A goal
   * linked to a `given` blank is a worked example: the host also prints the
   * prefilled-answer sentence above this note, from UI copy.
   */
  note?: string;
}

/**
 * A self-contained HTML mock app in a sandboxed frame (ADR-0045).
 *
 * The host does not know the app's UI. It forwards help mode, hint and reset over
 * the bridge, and grades the answers the app reports against the linked `goal`
 * blanks.
 */
export interface MockAppStimulus {
  kind: 'mockApp';
  /** App id; its HTML lives at `<MOCK_APP_BASE_URL>/<app>/index.html`. */
  app: string;
  /** Workbook screenshot shown if the frame cannot load. */
  fallbackImage?: string;
  goals: MockAppGoalLink[];
}

/**
 * Dictation: numbered items typed into boxed per-character fields.
 *
 * Modelled separately from `numberedBlanks` because the presentation differs —
 * the workbook prints one visible box per expected character, and entry goes
 * through an IME-safe segmented control rather than a plain input.
 */
export interface DictationStimulus {
  kind: 'dictation';
  ids: string[];
}

/** An open writing surface, never graded. */
export interface FreeWriteStimulus {
  kind: 'freeWrite';
  /** The `free` blank holding the text. */
  blankId: string;
  rows?: number;
}

/** Note-taking into titled cards, never graded. */
/** One note card: a `free` blank and the heading printed above it. */
export interface NoteCardSpec {
  blankId: string;
  /** A fixed heading the workbook prints (D ➎'s five topics). */
  title?: string;
  /**
   * A `free` blank holding the student's own heading, for a task that lets them decide
   * the structure (D ➏). Rendered as an editable `【…】` heading; the answer is the
   * heading text, and D ➐'s recall reads it back with the note.
   */
  headingBlankId?: string;
}

export interface NoteCardsStimulus {
  kind: 'noteCards';
  /** Each card is a `free` blank under a fixed or student-written heading. */
  cards: NoteCardSpec[];
}

/**
 * One usage note: an explanation and the printed example exchanges under it (C ➎).
 *
 * The workbook's *Focus on Form* page prints three of these — 那/就/那就……吧, 要不 and 那几句
 * waiting phrases — each as a one-line explanation followed by example dialogue. The two
 * halves are treated differently on purpose: the **explanation** is instructional prose and
 * gets a machine translation underneath, while the **examples** are the language being
 * taught and are never translated (see SPEC-095 § A usage note prints its examples
 * untranslated).
 */
export interface PatternNote {
  /**
   * The usage explanation, L2. `**…**` marks the key phrase the workbook sets larger;
   * the renderer strips the markers and styles those ranges through `TokenizedText`'s
   * `formats` prop, so the words stay tappable.
   */
  text: string;
  /** Example exchanges, L2 — tokenized, speaker-labelled, and never translated. */
  examples: DialogueLine[];
}

/** A numbered list of usage notes (C ➎). Read-only: it asks nothing. */
export interface PatternNotesStimulus {
  kind: 'patternNotes';
  id?: string;
  items: PatternNote[];
}

/** One of the numbered parts a dialogue section can be tagged with (C ➏). */
export interface SectionMatchPart {
  /** The part's L2 label, printed after its circled numeral. `**…**` marks emphasis. */
  text: string;
  /**
   * Lines printed under the label, as the workbook does for ③'s two branches
   * (接受…继续至④ / 问更多问题…返回②). L2, tokenized.
   */
  lines?: string[];
}

/** One consecutive run of the analysed dialogue, tagged by the student (C ➏). */
export interface SectionMatchSection {
  /** The `choose` blank holding the run's tag — one of the parts' circled numerals. */
  blankId: string;
  /** The run's lines, exactly as they read in the dialogue the task replays. */
  lines: DialogueLine[];
}

/**
 * The workbook's ➏: tag each run of the dialogue with one of the numbered parts.
 *
 * The exercise is the **tagging**, so the parts are printed first as a reference and each
 * run carries its own dropdown — a pool at the foot of the page would be a screen away from
 * the run being tagged and would not say which run an answer belongs to. Each run's blank is
 * a `choose` blank whose answer is a part's circled numeral; the stimulus owns those
 * options, so the blank names no bank.
 */
export interface SectionMatchStimulus {
  kind: 'sectionMatch';
  id?: string;
  /** The parts, in workbook order. Part 1 prints as ①, and a blank answers with it. */
  parts: SectionMatchPart[];
  /** The dialogue, cut into consecutive runs, each tagged by one part. */
  sections: SectionMatchSection[];
  /**
   * The workbook's 想一想 box, printed after the sections. L2, tokenized, machine-translated
   * like other instructional prose. Display-only: it is a question to think about, and the
   * print gives no space to answer it.
   */
  thinking?: string;
}

/** A form prompt the student fills before opening a chat (C ➐). */
export interface RoleplayRequirement {
  /** The prompt, L2, e.g. 你现在在哪里. Tokenized, with a machine translation. */
  prompt: string;
  /** The printed hint under it, L2, e.g. （二等，一等，商务，软卧，硬卧）. */
  hint?: string;
  /** The `free` blank holding what the student writes. Recorded, never scored. */
  blankId: string;
}

/** One of the role-play conversations a task asks for (C ➐). */
export interface RoleplayChatSpec {
  /** Stable short id within the task, used to label the chat and key its state. */
  id: string;
  /** The L2 line naming both roles, e.g. 你是乘客，AI是售票员. Tokenized. */
  label: string;
  /**
   * Who the student plays, as handed to the chat model (`studentRole`).
   *
   * Content, not UI copy: it names this scene's roles (乘客 / 售票员) and is passed to the
   * model verbatim, so it is authored in the L2 rather than translated.
   */
  studentRole: string;
  /** Who the AI plays, as handed to the chat model (`aiRole`). */
  aiRole: string;
  /**
   * The `chat` blank holding this conversation's id, which is what makes the button read
   * **Resume** after the panel is closed (ADR-0056).
   */
  blankId: string;
}

/**
 * A role-play task: requirements that build a scene, then AI Chat conversations (C ➐).
 *
 * The conversations are AI Chat's own (SPEC-115) and are opened in a full-screen panel over
 * the task — there is no new-chat form (the scene and roles are prefilled) and no history
 * list. The task stores each conversation's id as a `chat` blank, so nothing about the
 * scene lives in navigation state.
 */
export interface RoleplayStimulus {
  kind: 'roleplay';
  id?: string;
  /** L2 prose shown between the requirements and the chat buttons. Tokenized. */
  instructions?: string;
  requirements: RoleplayRequirement[];
  chats: RoleplayChatSpec[];
  /** L2 reminder printed under the chat buttons, e.g. the 12306 hint. Tokenized. */
  note?: string;
}

/**
 * Shows what the student wrote in an earlier task.
 *
 * D ➐ asks them to record themselves reading the draft they wrote in ➏, so the draft
 * has to be in front of them. Exercise state is local-only (ADR-0044), so this reads
 * the saved responses for `taskId` rather than any server record.
 *
 * `items` names the blanks to show with the heading each should carry, rather than
 * pulling headings from the referenced task's content: that would mean loading and
 * interpreting another task's schema at render time, and the recall is clearer when
 * the labels are stated where they are used.
 */
export interface RecallStimulus {
  kind: 'recall';
  /** The task whose saved answers are shown, e.g. `tblt-hsk4.u06.D.t6`. */
  taskId: string;
  title?: string;
  items: Array<{
    /** The note blank to show. */
    blankId: string;
    /** A fixed heading, when the source task's is printed rather than written. */
    title?: string;
    /** The source task's heading blank, when the student wrote the heading. */
    headingBlankId?: string;
  }>;
}

/**
 * Recordings placed ad-hoc in the body, for audio that belongs to neither the task
 * nor an item. Rendered where it is declared.
 */
export interface AudioStimulus {
  kind: 'audio';
  /** Optional heading above the controls, e.g. the text a long recording covers. */
  label?: string;
  tracks: AudioTrack[];
}

/**
 * A slot the student records into (SPEC-111). Never graded.
 *
 * A recording is not a blank: it has no string answer and belongs to a *slot*,
 * so it is a stimulus rather than an answer kind. `required` (default true) is
 * what gates completion: a task that asks the student to produce speech is not
 * complete until the take is stored, while a shadowing exercise with no `record`
 * stimulus still completes from its own control.
 */
export interface RecordStimulus {
  kind: 'record';
  /** Stable within the task: 'task' for the task-wide slot, or an item/blank id. */
  slotId?: string;
  /** Prompt shown above the control, in L2 (tokenized like other instructions). */
  prompt?: string;
  /**
   * The recorder's stop limit, in seconds. Defaults to `RECORDING_MAX_SEC`; a
   * task may lower it. Client-enforced only — the store bounds bytes, not time.
   */
  maxDurationSec?: number;
  /** Whether a stored take is required before the task counts as complete. */
  required?: boolean;
}

export type Stimulus =
  | AudioStimulus
  | RecordStimulus
  | RecallStimulus
  | PassageStimulus
  | BulletNotesStimulus
  | DialogueStimulus
  | PictureSetStimulus
  | DataTableStimulus
  | OrderListStimulus
  | NumberedBlanksStimulus
  | ImageMapStimulus
  | MockAppStimulus
  | DictationStimulus
  | FreeWriteStimulus
  | NoteCardsStimulus
  | PatternNotesStimulus
  | SectionMatchStimulus
  | RoleplayStimulus;

/**
 * One line of a recording's transcript.
 *
 * Split by speaker because that is how the printed transcript is laid out and how a
 * conversation reads: `男`/`女` in A ➊, the speaker's name in A ➌, the announcement's
 * setting in A ➋ (车站广播 / 车内广播 / 扶梯安全提示). A line with no `speaker` is a
 * paragraph of continuous speech — an article read aloud, a monologue.
 */
export interface TranscriptLine {
  /** Who is speaking, where the recording distinguishes it. */
  speaker?: string;
  /** What they say. Plain L2 text — no `{{bN}}` blanks. */
  text: string;
}

/** Audio track attached to a task. */
export interface AudioTrack {
  /** Relative asset key, resolved through the asset resolver. */
  key: string;
  /**
   * Authoring metadata for the item this track belongs to — a city name in A ➊, a
   * speaker in A ➌, the target word in E ➊.
   *
   * **Never rendered.** In the dictation tasks the label *is* the answer
   * (`转机`, `门票`), so showing it would give the exercise away; it exists so a
   * reviewer can tell the tracks apart in the content file and so the control has
   * an accessible name.
   */
  label?: string;
  /**
   * What the recording says, line by line — shown on demand, never on the page.
   *
   * A transcript belongs to the **recording**, not to the item that plays it: A ➍
   * replays A ➌'s five recordings and D ➌/➍ replay D ➋'s, so it is declared once
   * wherever that recording is first used and found by key from anywhere in the book
   * (`transcriptsIn`). Declaring it twice with different text is a validator error
   * rather than a silent winner.
   *
   * Read-only text: it is what was said, so it carries no `{{bN}}` blanks (the
   * validator rejects them) and is rendered through the same tokenized path as any
   * other L2 text, which is what makes its words tappable.
   */
  transcript?: TranscriptLine[];
}

/**
 * One grammar point offered at the foot of a task (SPEC-121).
 *
 * The link is **editorial, not derived**: it says "this task teaches this point", which is why
 * it lives in the content file rather than in the HSK matched table (a pipeline rerun would drop
 * it). The same point can appear under several tasks with different sentences — that is the
 * reason `examples` exists.
 */
export interface FocusOnFormPoint {
  /**
   * The HSK 2025 item id — one row of `hsk-2025-grammar-items-matched.csv`.
   *
   * The row's own `id`, not its `parent_id`: `262.03` is 按照 while parent `262` also holds
   * 作为 (`262.01`) and 按 (`262.02`). A bare `328` is a row that was never split.
   */
  grammarPointId: string;
  /**
   * Sentences to show *in this task's context*.
   *
   * The chip prints the first one; the dialog prints all of them above the point's own
   * examples. They add to the syllabus examples, never replace them: the syllabus sentence is
   * what the point is, this is what the task does with it.
   */
  examples?: string[];
}

/** A single task (one numbered activity in a lesson). */
export interface Task {
  /** Canonical id, e.g. `tblt-hsk4.u06.B.t2`. */
  id: string;
  /** Display glyph from the workbook, e.g. ➋. */
  number: string;
  type?: TaskType;
  /** Workbook page this was transcribed from, for human audit. */
  sourcePage?: number;
  /**
   * L2 instructions — rendered as tokenized text, never as a plain string.
   *
   * There is deliberately no authored L1 counterpart: the translation is
   * machine-generated on the spot (see `translateTexts` in `@langplayer/utils`),
   * so it cannot drift from the L2 text and no per-locale authoring is needed.
   */
  instructions: string;
  audio?: AudioTrack[];
  banks?: Bank[];
  body: Stimulus[];
  /** Keyed by blank id. */
  blanks?: Record<string, BlankSpec>;
  /**
   * The task's line from the printed answer key, verbatim.
   *
   * Kept alongside the authored answers so the validator can prove they agree
   * (see `validateTask`) — the cheapest possible defence against a
   * transcription error in a hand-copied answer.
   */
  answerKeyRaw?: string;
  /**
   * Grammar points for the **Focus on Form** section (SPEC-121).
   *
   * Absent means the task has no section at all. Each entry is one chip — one HSK 2025 row —
   * and the chip opens that point's SPEC-119 detail view in a dialog. Nothing here is answered
   * or scored: the section is a reference the task hands the student.
   */
  focusOnForm?: FocusOnFormPoint[];
}

export interface LessonMeta {
  id: string;
  /** Lesson letter as printed, e.g. `A` for 六A. */
  letter: string;
  title: string;
  /** The workbook's CAN-DO statement for the lesson. */
  canDo?: string;
  /**
   * The L2 line printed above the CAN-DO statement at the end of the lesson (SPEC-123).
   *
   * Authored rather than templated from the letter: the workbook labels lessons 六A–六E, so the
   * sentence has to carry the unit's own numeral (`六`) as well as the letter, and a second unit
   * must not have it computed wrong at render time. It is content, like `canDo` itself, so it
   * follows the instructions' rule — tokenized, with a machine translation underneath.
   */
  canDoIntro?: string;
  tasks: Task[];
}

export interface UnitMeta {
  id: string;
  number: number;
  title: string;
  lessons: LessonMeta[];
}

export interface BookMeta {
  id: string;
  title: string;
  /** Target language this book teaches. */
  l2: string;
  /**
   * Bump when authored answers or blank ids change.
   *
   * Saved responses are stamped with this and discarded when it moves, so a
   * re-authored task cannot silently mis-grade a student's stored answer.
   */
  contentVersion: number;
  units: UnitMeta[];
}

/**
 * Every L2 string in a task that needs rendering (and therefore tokenization).
 *
 * A single source of truth for "where can a `{{bN}}` marker live", so the
 * validator, the tokenizer warm-up and the renderers cannot disagree about which
 * fields are text.
 */
/**
 * Every asset key a task references, wherever it is declared.
 *
 * Recordings can sit on the task, on a blank, on a table row, on a block or in an
 * `audio` block; images on a picture set, a map or a mock app's fallback. Anything
 * that checks content against the manifest must walk all of those, so the walk
 * lives here rather than being repeated — the validator and its test previously had
 * separate copies and disagreed as soon as an item-level recording was added.
 */
export interface AssetRef {
  key: string;
  /** Where it was declared, so a validator message can point at the right place. */
  where: string;
}

export function assetKeysIn(task: Task): AssetRef[] {
  const found: AssetRef[] = [];
  const tracks = (list: AudioTrack[] | undefined, where: string) => {
    for (const track of list ?? []) found.push({ key: track.key, where });
  };

  // The recordings come from the shared walk, so a new declaration point is added
  // once and both the manifest check and the players see it.
  found.push(...recordingsIn(task).map(({ track, where }) => ({ key: track.key, where })));

  for (const bank of task.banks ?? []) {
    for (const [value, image] of Object.entries(bank.optionImages ?? {})) {
      found.push({ key: image, where: `bank ${bank.id} option ${value}` });
    }
  }

  for (const stimulus of task.body) {
    switch (stimulus.kind) {
      case 'imageMap':
        if (stimulus.image) found.push({ key: stimulus.image, where: 'imageMap image' });
        break;
      case 'pictureSet':
        for (const item of stimulus.items) {
          if (item.image) found.push({ key: item.image, where: `pictureSet ${item.letter}` });
        }
        break;
      case 'mockApp':
        if (stimulus.fallbackImage) {
          found.push({ key: stimulus.fallbackImage, where: 'mockApp fallback' });
        }
        break;
      default:
        break;
    }
  }
  return found;
}

/** One recording and where it was declared. */
export interface RecordingRef {
  track: AudioTrack;
  where: string;
}

/**
 * Every recording a task declares, wherever it sits — the task, a blank, a table
 * row, a block or a map pin.
 *
 * A task's recordings are NOT all in `task.audio[]`: only A ➊ and the odd
 * whole-task recording live there, while A ➋'s seven items hang off their blanks,
 * A ➌'s off its table rows and A ➍'s off its passages. Anything that has to know
 * the whole set — the manifest check, and the playback provider that resolves a
 * key to a URL — must ask here rather than read `task.audio`, which is how the
 * inline play controls came to offer tracks nothing could resolve.
 */
export function recordingsIn(task: Task): RecordingRef[] {
  const found: RecordingRef[] = [];
  const tracks = (list: AudioTrack[] | undefined, where: string) => {
    for (const track of list ?? []) found.push({ track, where });
  };

  tracks(task.audio, 'task audio');
  for (const [id, blank] of Object.entries(task.blanks ?? {})) {
    tracks(blank.audio, `blank ${id}`);
  }

  for (const stimulus of task.body) {
    switch (stimulus.kind) {
      case 'audio':
        tracks(stimulus.tracks, 'audio block');
        break;
      case 'passage':
      case 'dialogue':
        tracks(stimulus.audio, `${stimulus.kind} block`);
        break;
      case 'dataTable':
        stimulus.rows.forEach((row, i) => tracks(row.audio, `dataTable row ${i + 1}`));
        break;
      case 'imageMap':
        stimulus.pins.forEach((pin) => tracks(pin.audio, `imageMap pin ${pin.blankId}`));
        break;
      default:
        break;
    }
  }
  return found;
}

/**
 * A task's recordings as a flat list, de-duplicated by key.
 *
 * The playback provider resolves every control's key against this, so a control
 * that plays a track it was handed cannot be handed a key the provider has never
 * heard of. Keys repeat by design — A ➍ replays A ➌'s five recordings on its five
 * passages — and one key is one URL, so the first declaration's label wins.
 */
export function audioTracksIn(task: Task): AudioTrack[] {
  const byKey = new Map<string, AudioTrack>();
  for (const { track } of recordingsIn(task)) {
    if (!byKey.has(track.key)) byKey.set(track.key, track);
  }
  return [...byKey.values()];
}

/**
 * Bank ids a passage prints at its end, so the task-level renderer can skip them.
 *
 * A bank rendered inline is not also rendered below the task: the same pool twice on one
 * page invites the student to treat the second copy as a different pool.
 */
export function inlineBankIds(task: Task): Set<string> {
  const ids = new Set<string>();
  for (const stimulus of task.body) {
    if (stimulus.kind === 'passage') {
      for (const id of stimulus.banks ?? []) ids.add(id);
    }
  }
  return ids;
}

/**
 * Whether a bank's options are offered in the dialog at the blank rather than as a pool.
 *
 * A dialog bank is deliberately *not* rendered as a pool beside the task, so this is also what
 * tells the task-level renderer to skip it — see `Bank.choicesInDialog`.
 */
export function bankInDialog(task: Task, bankId: string): boolean {
  const bank = (task.banks ?? []).find((b) => b.id === bankId);
  return Boolean(bank?.choicesInDialog);
}

/** Bank ids offered in a dialog by some blank, so the pool renderer can skip them. */
export function dialogBankIds(task: Task): Set<string> {
  const ids = new Set<string>();
  for (const blank of Object.values(task.blanks ?? {})) {
    if (blank.bank && bankInDialog(task, blank.bank)) ids.add(blank.bank);
  }
  return ids;
}

/**
 * The separator a `multiple` blank's picks are stored with.
 *
 * One constant because it is a storage format: `pick` joins with it, and anything asking "is this
 * option chosen?" has to split on it.
 */
export const PICK_SEPARATOR = '、';

/**
 * The picks stored in a `multiple` blank's value — split, trimmed, empties dropped.
 *
 * **One definition, because the dialog got this wrong by not using one.** A blank's value is a
 * single string, so a control that asks whether an option is chosen cannot compare the whole
 * value to one item: `current === item.letter` highlights the one thing you picked and then
 * highlights *nothing* as soon as a second pick is added (`硬卧、软卧` equals neither). Everything
 * that reads picks goes through here.
 */
export function pickValues(value: string): string[] {
  return value
    .split(/[、,，]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * A bank's options as dialog tiles: the item is what the blank records, and its label and picture
 * are how the student recognises it — `无座` printed as `无座（站着）` beside its photograph.
 *
 * The item doubles as the tile's "letter", because that is what a tile is keyed by; for a bank
 * the item *is* the answer, unlike a `pictureSet` where the letter is a marker for a picture.
 */
export function bankChoiceOptions(bank: Bank): { letter: string; label: string; image?: string }[] {
  return bank.items.map((item) => {
    const label = bank.optionLabels?.[item] ?? '';
    return {
      // A tile prints the letter in bold beside its label, so an item whose label merely repeats
      // it (二等座 and no other wording) keeps an empty label rather than printing itself twice.
      letter: item,
      label: label === item ? '' : label,
      image: bank.optionImages?.[item],
    };
  });
}

/**
 * Whether a bank is answered by **picking** its options, or is a reference list to type from.
 *
 * Both exist, and the difference is the blank kind rather than a flag: a `choose` blank has
 * no other way to answer, so its options must be tappable; a `type` blank is typed, so its
 * bank is the pool of words to type — A ➍ prints three words under each summary and the
 * student writes them in. Rendering the second kind as buttons would both invite picking
 * (which the exercise does not want) and stop its words being tappable for the dictionary,
 * because a token's tap does not reach the button around it.
 */
export function bankIsPicked(task: Task, bankId: string): boolean {
  return Object.values(task.blanks ?? {}).some(
    (blank) => blank.bank === bankId && blank.kind === 'choose',
  );
}

/** Every task in a book, in reading order. The walk `allTasks` also uses. */
export function tasksIn(book: BookMeta): Task[] {
  return book.units.flatMap((unit) => unit.lessons.flatMap((lesson) => lesson.tasks));
}

/**
 * Every recording's transcript in a book, by asset key.
 *
 * **By key, across the whole book, and deliberately not per task.** A transcript
 * belongs to the recording: A ➍ replays A ➌'s five files, D ➌ and D ➍ replay D ➋'s,
 * and B ➏ replays B ➎'s — five tasks that would otherwise have to repeat the same
 * text verbatim, drifting the moment one copy is edited. Keying the index to the
 * recording means it is written once, where that recording is first used, and every
 * control that plays the file can offer it.
 *
 * First declaration wins, as in `audioTracksIn`; `validateBook` reports the case
 * where two tasks declare the same key with different text, because that is an
 * authoring mistake rather than a preference.
 */
export function transcriptsIn(book: BookMeta): Map<string, TranscriptLine[]> {
  const byKey = new Map<string, TranscriptLine[]>();
  for (const task of tasksIn(book)) {
    for (const { track } of recordingsIn(task)) {
      if (track.transcript?.length && !byKey.has(track.key)) byKey.set(track.key, track.transcript);
    }
  }
  return byKey;
}

export function textsIn(task: Task): string[] {
  const out: string[] = [];
  if (task.instructions) out.push(task.instructions);
  // Focus on Form chips render L2 sentences too (SPEC-121), so they are tokenized with
  // everything else — a custom example missing from here would render as plain text.
  for (const point of task.focusOnForm ?? []) {
    for (const sentence of point.examples ?? []) if (sentence) out.push(sentence);
  }
  for (const stimulus of task.body) {
    switch (stimulus.kind) {
      case 'passage':
        out.push(stimulus.text);
        break;
      case 'bulletNotes':
        out.push(stimulus.heading, ...stimulus.items);
        break;
      case 'dialogue':
        for (const line of stimulus.lines) if (line.text) out.push(line.text);
        break;
      case 'dataTable':
        out.push(...stimulus.columns);
        for (const row of stimulus.rows) out.push(...row.cells);
        break;
      case 'orderList':
        for (const item of stimulus.items) if (item.text) out.push(item.text);
        break;
      case 'pictureSet':
        for (const item of stimulus.items) if (item.label) out.push(item.label);
        break;
      case 'mockApp':
        // The app's own text is tokenized inside the frame, not from here.
        break;
      case 'noteCards':
        for (const card of stimulus.cards) if (card.title) out.push(card.title);
        break;
      case 'patternNotes':
        for (const item of stimulus.items) {
          out.push(item.text);
          for (const line of item.examples) if (line.text) out.push(line.text);
        }
        break;
      case 'sectionMatch':
        for (const part of stimulus.parts) {
          out.push(part.text);
          for (const line of part.lines ?? []) out.push(line);
        }
        for (const section of stimulus.sections) {
          for (const line of section.lines) if (line.text) out.push(line.text);
        }
        if (stimulus.thinking) out.push(stimulus.thinking);
        break;
      case 'roleplay':
        if (stimulus.instructions) out.push(stimulus.instructions);
        for (const requirement of stimulus.requirements) {
          out.push(requirement.prompt);
          if (requirement.hint) out.push(requirement.hint);
        }
        for (const chat of stimulus.chats) out.push(chat.label);
        if (stimulus.note) out.push(stimulus.note);
        break;
      case 'dictation':
      case 'freeWrite':
      case 'numberedBlanks':
      case 'imageMap':
        // No text of their own: `numberedBlanks` renders blanks from their
        // specs, and an imageMap's labels are baked into the image.
        break;
    }
  }
  return out;
}

/** Every `pictureSet` in a task, keyed by set id. */
export function pictureSetsIn(task: Task): Map<string, PictureSetStimulus> {
  const map = new Map<string, PictureSetStimulus>();
  for (const stimulus of task.body) {
    if (stimulus.kind === 'pictureSet') map.set(stimulus.id, stimulus);
  }
  return map;
}

/**
 * Picture-set ids a blank answers from, so the task renderer prints only the rest.
 *
 * A set a blank names in `optionSet` *is* the answer mechanism: its pictures are the
 * choices, and tapping the blank opens them in a dialog. Printing the same pictures again
 * above or below the task is one option list shown twice, and the dialog is the copy the
 * student is looking at when they answer — so the grid is not rendered (SPEC-095
 * § Picture choices).
 *
 * A set **no** blank answers from is the workbook's printed vocabulary — E ➊/➋'s words are
 * the dictation the student writes — and is rendered as a reference grid instead.
 */
export function dialogPictureSetIds(task: Task): Set<string> {
  const ids = new Set<string>();
  for (const blank of Object.values(task.blanks ?? {})) {
    if (blank.optionSet) ids.add(blank.optionSet);
  }
  return ids;
}

/** `{{bN}}` as the last thing in a text, which is where a slot's marker is authored. */
const TRAILING_BLANK_MARKER_RE = /\{\{\s*([A-Za-z0-9_-]+)\s*\}\}\s*$/;

/**
 * Split a passage whose final item is an illustration slot (SPEC-095).
 *
 * B ➎ prints one illustration box per tip, at the tip's end, so the authored text
 * ends with that slot's `{{bN}}` marker. On a wide screen the box belongs in the
 * margin *beside* the paragraph, as the workbook prints it — and a box inside the
 * running text cannot be moved out of that line's flow, so the caller renders
 * `text` through `TokenizedText` and `blank` beside it. A narrow screen stacks them,
 * which keeps the box where it was: after the paragraph.
 *
 * Only a blank that prints as an illustration slot is split: a `choose` blank answering
 * from a picture set, a `given` one that names its set, or a `carried` slot (B ➏'s
 * pictures, read from B ➎). A trailing bank blank keeps its place in the sentence,
 * where its underline belongs.
 */
export function trailingIllustrationSlot(
  text: string,
  task: Task,
): { text: string; blank: BlankSpec | null } {
  const match = TRAILING_BLANK_MARKER_RE.exec(text ?? '');
  if (!match) return { text, blank: null };
  const blank = task.blanks?.[match[1]!];
  if (!blank) return { text, blank: null };
  const printsAsSlot =
    blank.kind === 'carried' ||
    ((blank.kind === 'choose' || blank.kind === 'given') && Boolean(blank.optionSet));
  if (!printsAsSlot) return { text, blank: null };
  return { text: text.slice(0, match.index).trimEnd(), blank };
}

// ─── Responses and grading ───────────────────────────────────────────────

/** A student's answer to one blank. */
export interface BlankResponse {
  blankId: string;
  value: string;
}

/** Result of grading one blank. */
export interface BlankResult {
  blankId: string;
  correct: boolean;
  /** The expected answer, for reveal. */
  answer: string;
}

/** Result of grading a whole task. */
export interface TaskResult {
  taskId: string;
  blanks: BlankResult[];
  /** Blanks that were answered and correct. */
  correctCount: number;
  /** Blanks that count toward the score (excludes `given`). */
  scoreableCount: number;
  /** True when every scoreable blank is correct. */
  complete: boolean;
}
