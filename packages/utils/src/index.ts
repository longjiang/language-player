export {
  getCachedEntries,
  hasConfirmedDictionaryMiss,
  setCachedEntries,
  getCacheVersion,
  subscribeToCache,
  bulkLookupWords,
  enqueueLookupWords,
  getCachedEntryById,
  setCachedEntryById,
  getIdCacheKeys,
  getTextCacheKeys,
  getL1CachedEntry,
  getL1CachedEntries,
  setL1CachedEntry,
} from './dictionary-cache';
export {
  formatDuration,
  formatNumber,
  formatRelativeDate,
  formatLastReviewedElapsed,
  formatNextDueLabel,
  getNextReviewInterval,
} from './format';
export type { NextDueDayWords } from './format';
export {
  pushSettingsDiag,
  readSettingsDiag,
  getOrCreateDeviceId,
  SETTINGS_DIAG_KEY,
  SETTINGS_DEVICE_ID_KEY,
} from './settings-diagnostics';
export type { KeyValueStorage, SettingsDiagEvent } from './settings-diagnostics';
export { languageNameFromCode, baseCode, isRTL, getLanguageDirection, isPhoneticsEligible } from './language';
export {
  RUBY_READING_GAP,
  RUBY_READING_BODY_FACTOR,
  RUBY_READING_SIZE_FACTOR,
  RUBY_MIN_READING_SIZE,
  computeRubyLineMetrics,
  rubyBaseLeading,
  rubyReadingSize,
  rubyReadingBand,
  rubyLinePitch,
} from './ruby-layout';
export type { RubyLineMetrics } from './ruby-layout';
export { levelFromHours, hoursFromLevel } from './difficulty';
export { cn } from './cn';
export { glyphEms, isWideGlyph } from './glyph-width';
export {
  cleanPronunciation,
  formatPronunciation,
  formatPopupPronunciation,
  entryReading,
  entryMatchesSurface,
  savedEntryReading,
  pdfUsesSavedReading,
  resolvePdfGlossMode,
  pdfAllowsSavedReading,
  pdfSavedReading,
  rubyReading,
} from './pronunciation';
export { rawByeonggi, normalizeByeonggi, resolveByeonggi } from './han-script';
export { isLatinPhonetic } from './phonetic-script';
export {
  buildFallbackTestQuestion,
  rankSimilarWords,
} from './srs-test-fallback';
export type { SrsFallbackInput } from './srs-test-fallback';
export {
  classifySubscriptionResponse,
  parseSubscriptionBody,
} from './subscription-check';
export type { SubscriptionCheck } from './subscription-check';
export type { ByeonggiBase } from './han-script';
export { katakanaToHiragana, matchHiragana, buildRuby } from './furigana';
export type { FuriganaSegment, RubySegment } from './furigana';
export { getWordDifficulty, shouldShowPhonetics } from './phonetics-gate';
export type { WordDifficulty, PhoneticsGateInput } from './phonetics-gate';
export {
  entryDifficultyLevel,
  lowestEntryLevel,
  MIN_WORD_LEVEL,
  MAX_WORD_LEVEL,
} from './word-level';
export type { LevelBearingEntry } from './word-level';
export type { SrsFields, SrsProgressStore } from '@langplayer/shared';
export {
  rate,
  newRatingId,
  serializeFsrsCard,
  normalizeFsrsCard,
  deserializeSrsCard,
  migrateSrsStore,
  getCardState,
  getSrsReviewStatus,
  countDeckStates,
  srsDueLabel,
  createSrsStore,
  getLanguageCards,
  getActiveNewCardIds,
  getNewCardCandidates,
  getNewCardLevelCandidates,
  compareReviewQueueEntries,
  NEW_CARD_LEVEL_LOOKUP_LIMIT,
  mergeSrsCards,
  reconcileCardsToServer,
  effectiveDailyNewLimit,
  FREE_SRS_DAILY_NEW_CARDS,
} from './fsrs-scheduler';
export type { FsrsCard, FsrsSrsStore, SrsCardState, SrsRating, SrsReviewStatus, NewCardLevels } from './fsrs-scheduler';
/** Namespaced FSRS helpers (newCard, isDue, planNewDeck, …). */
export * as fsrs from './fsrs-scheduler';
export {
  splitIntoMoras,
  applyPitchAccent,
  addPitchAccent,
  applyDownstepOnly,
  formatJapanesePron,
  applyRomajiAccent,
  circledPattern,
} from './pitch-accent';
export { createLogger, getLogLevel, setLogLevel } from './logger';
export type { Logger } from './logger';
export { md5 } from './md5';
export { couponTitle, formatCouponDate } from './coupon';
export type { FeaturedCoupon } from './coupon';
export { useEntryCache, useEntryByIdCache } from './use-entry-cache';
export { TokenCache } from './token-cache';
export { parseSubtitles, detectSubtitleFormat } from './subtitle-parser';
export { QueueManager, getGlobalQueueManager } from './queue-manager';
export type { QueueState, QueueType } from './queue-manager';
export { stripMarkdown } from './strip-markdown';
export { deepMerge } from './deep-merge';
export {
  pendingOpKey,
  enqueuePendingOp,
  reducePendingOps,
  flushPendingOps,
} from './saved-words-sync';
export type { PendingSavedWordOp, SavedWordRowApi } from './saved-words-sync';
export { parseSubtitleCSV, parseSubsL2, _parseCSVRow, stripTimestampPrefix, findMatchLine, parseNotes, extractNoteMarkers } from './subs-csv';
export { extractBlankMarkers, blankIdsIn, hasBlankMarkers, extractInlineMarkers } from './blank-markers';
export { clearTranslationCache, translateTexts } from './translate-client';
export type { TranslateRequest } from './translate-client';
export type { BlankMarker, ExtractBlanksResult, InlineMarkersResult } from './blank-markers';
export { normalizePdfKangxiRadicals } from './pdf-text';
export { segmentSentences, sentenceContaining, sentenceForToken } from './sentence';
export {
  writtenFormVariants,
  minimalSearchTerms,
  reduceSearchTerms,
  entryKanaForm,
  buildFormSearchTerms,
  inflectionEndpoint,
  inflectionQuery,
  impliesNoInflection,
  INFLECTION_ENDPOINTS,
  PATTERN_INFLECTOR_LANGS,
} from './search-terms';
export type {
  WrittenFormEntry,
  ReduceSearchTermsOptions,
  SearchFormGroup,
  SearchFormGroups,
} from './search-terms';
export type { SentenceSegment, SubtitleContext } from './sentence';
export { splitFootnoteText, splitFootnotes, stripFootnoteSuffix } from './split-footnotes';
export type { FootnoteTextRun } from './split-footnotes';
export { mergePhraseTokens } from './merge-phrase-tokens';
export { splitPhraseTokens, type SplitPhraseTokensResult } from './split-phrase-tokens';
export {
  clampDayStartHour,
  localDayStartMs,
  dayKey,
  msUntilNextDay,
  deviceTimezone,
} from './day-boundary';
export { tokenMatchesAnyTerm, tokenMatchesAnyForm, kanaFormsForEntries, tokenMatchesReviewTarget, reviewTargetRanges, markReviewTranslationText } from './highlight-match';
export { findTextMatches } from './text-search';
export type { TextMatch } from './text-search';
export {
  scoreTestAnswer,
  testScoreToRating,
  scoreTestResult,
  needsPronunciationTest,
  getTestKinds,
  DEEP_ORTHOGRAPHY_LANGUAGES,
  buildSrsQuestionPrompt,
  buildPronunciationQuestionText,
  pronunciationReadingOf,
  normalizeTestChoice,
  parseSrsQuestionResponse,
  isObviousPronunciationWrong,
  DEFINITION_LENGTH_LEAK_RATIO,
  validateSrsDefinitionChoices,
  validateSrsPronunciationChoices,
  surfaceFormOf,
  findReviewEntry,
  lemmaFormOf,
  pronunciationTargetOf,
  stringSimilarity,
  hiraganaToKatakana,
  kanaVariants,
  scriptVariants,
  spellBlankText,
  spellSurfaceInTokens,
  spellSurfaceInContext,
  formatDefinitionList,
  bestScriptSimilarity,
  scoreSpellResult,
  SPELL_TEST_TOTAL_MS,
  SPELL_TEST_FAST_MS,
  spellHintInfo,
  resolveReviewMode,
  nextReviewPrefetchKind,
  displaySrsQuestionPrompt,
  shuffleScrabbleBlocks,
  NON_INFLECTING_LANGUAGES,
  isInflectingLanguage,
  scrabbleAnswerText,
  scrabbleFallsBackToSpell,
  scrabbleNeedsEntryFetch,
  supportsScrabbleKeyboard,
  japaneseReadingVariants,
  selectPronunciationConfounders,
  CONFOUNDER_CANDIDATE_COUNT,
  CONFOUNDER_TARGET_COUNT,
} from './srs-test-mode';
export type {
  SrsTestQuestion,
  TestQuestionKind,
  SrsWordFormInfo,
  ReviewMode,
  SpellHintKind,
  SpellHintInfo,
  ScrabbleBlock,
  SrsScrabbleEntryLike,
  RejectedConfounder,
  ConfounderRejectionReason,
  PronunciationConfounderSelection,
} from './srs-test-mode';
export { SrsTestCacheStore, SrsTestManager, formatSrsTestDiagnostic } from './srs-test-manager';
export type {
  SrsTestCacheStorage,
  SrsTestDiagnostic,
  SrsTestFallback,
  SrsTestGenerationInput,
  SrsTestManagerOptions,
  SrsTestPriority,
  SrsTestRequestParams,
  SrsTestRequestResult,
  SrsTestTransport,
} from './srs-test-manager';
export type { HighlightToken, KanaEntryForm } from './highlight-match';
export { pickSavedEntry } from './saved-gloss';
export { mergePopupEntryGroups, popupLemmas, popupChoices, prioritizePopupSelection, prioritizeSavedPopupEntries, popupPartOfSpeech, popupDefinitionRuns, clipPopupDefinitionRuns, isExactPopupHead } from './popup-entries';
export type { PopupDefinitionRun } from './popup-entries';
export { buildWordExplainPrompt, buildExplainBlockPrompt } from './ai-prompts';
export type { WordExplainPromptInput, ExplainBlockPromptInput } from './ai-prompts';
export {
  getSyncEntityDef,
  validateSyncPayload,
  coalesceSyncPayload,
  repairSyncPayload,
  canCoalesceOps,
} from './sync-entities';
export type { SyncEntityDef, SyncFieldType, SyncOutboxOp } from './sync-entities';
export {
  TRANSLATION_FACTOR,
  TRANSLATION_SIZE_MIN,
  TRANSLATION_SIZE_MAX,
  clampTranslationSize,
  translationSizeFactor,
} from './reader-text-size';
export type { TranslationSizeSettings } from './reader-text-size';
export {
  buildSentenceMap,
  sentenceIndexAt,
  readerContextTranslation,
} from './sentence-map';
export type { SentenceRange, SentenceMap } from './sentence-map';
export {
  AI_ANALYZE_LIMIT,
  buildAiPayload,
  buildAiPrompt,
  buildAiOrderedVideos,
  parseAiResponse,
} from './subs-ai-grouping';
export type { AiPatternGroup, AiGroupingResult } from './subs-ai-grouping';
export {
  durationToSeconds,
  contextChar,
  applyFilterAndSort,
  CONTEXT_GROUP_PLACEHOLDER,
  subsSearchPanelState,
} from './subs-search';
export type { SubsSearchSortKey } from './subs-search';
export {
  AI_EXAMPLES_LIMIT,
  AI_EXAMPLES_MAX,
  subtitleExampleFallback,
  AI_EXAMPLES_CONTEXT_LINES,
  buildAiExamplesPayload,
  buildAiExamplesPrompt,
  parseAiExamplesResponse,
} from './subs-ai-examples';
export type { AiVideoExample, AiUsagePatternResult } from './subs-ai-examples';
export {
  decompressPalmDoc,
  mobiToHtml,
  mobiHtmlToXhtml,
  parseFb2,
  detectAltBookFormat,
  convertAltBookFormat,
  buildMinimalEpub,
  BOOK_IMPORT_FORMATS,
  isAltBookFileName,
  normalizeBookImport,
} from './alt-formats';
export type { AltBookContent } from './alt-formats';
export { decodeHtmlEntities } from './entities';
export {
  DEFAULT_AI_FOLLOW_UPS,
  presetKey,
  READER_ASK_AI_TEXT_PRESETS,
  READER_ASK_AI_EPUB_PRESETS,
  READER_ASK_AI_INITIAL_PRESET,
  READER_ASK_AI_CONTENT_MAX,
  READER_AI_CONTEXT_WARN_MAX,
  truncateReaderAiContent,
  TEXT_ACTION_ASK_AI_PRESETS,
  TEXT_ACTION_ASK_AI_INITIAL_PRESET,
} from './ai-follow-ups';
export type { AiFollowUpPreset, ReaderAiContent } from './ai-follow-ups';
export {
  serializeExamplesTurn,
  buildAiChatHistory,
  buildFreeFormPrompt,
} from './ai-chat-history';
export type {
  AiVideoExampleData,
  AiChatHistoryMessage,
  AiChatHistoryTurn,
} from './ai-chat-history';
export {
  parseAiQuotes,
  splitAiQuotes,
  normalizeQuoteBlocks,
  cleanAiQuote,
  READER_AI_QUOTE_INSTRUCTION,
  READER_AI_SUMMARY_INSTRUCTION,
  VIDEO_AI_TIMESTAMP_INSTRUCTION,
  VIDEO_AI_CONCISE_ITEMS_INSTRUCTION,
  formatTimestamp,
  parseTimestampToken,
  formatSubtitleContext,
  filterReaderQuotes,
  textContainsQuote,
} from './ai-quotes';
export type { AiQuote, AiTextSegment } from './ai-quotes';
export {
  L2_BASE_FONT_SIZE_PX,
  ACTION_TRIGGER_DEFAULT_LEADING,
  ACTION_TRIGGER_SIZE_PX,
  actionTriggerFontPx,
  actionTriggerBoxPx,
  actionTriggerIconPx,
} from './action-trigger';
export {
  AUTO_TITLE_MAX_TOKENS,
  AUTO_TITLE_ELLIPSIS,
  noteFirstLine,
  isUntitledNoteTitle,
  autoTitleFromLine,
  autoNoteTitle,
} from './note-title';
export type { AutoNoteTitleOptions, NoteTitleTokenizer } from './note-title';
export {
  AI_AVATAR_CELL,
  AI_AVATAR_COLUMNS,
  AI_AVATAR_HEIGHT,
  AI_AVATAR_ROWS,
  AI_AVATAR_WIDTH,
  AI_CHAT_MIRROR_VERSION,
  AUTOFILL_SITUATION_RESERVE,
  MAX_AUTOFILL_WORDS,
  MAX_HISTORY_TURNS,
  MAX_MESSAGES_PER_CONVERSATION,
  MAX_MESSAGE_CHARS,
  MAX_MIRROR_BYTES,
  MAX_MIRROR_CONVERSATIONS,
  MAX_MIRROR_MESSAGES,
  MAX_REPLY_SEGMENTS,
  MAX_ROLE_CHARS,
  MAX_SITUATION_CHARS,
  MIN_AUTOFILL_SITUATION_CHARS,
  MIN_SITUATION_CHARS,
  appendSituationDetails,
  avatarCrop,
  avatarPosition,
  conversationSubtitle,
  fallbackConversationTitle,
  isAbsorbedAction,
  mergeConversationLists,
  messageText,
  newClientMessageId,
  normalizeChatText,
  serializeAssistantSegments,
  sortConversations,
  trimConversationMirror,
} from './ai-chat';

export {
  MAX_FEEDBACK_CHARS,
  MAX_FEEDBACK_ISSUES,
  GRAMMAR_CANDIDATE_LIMIT,
  sliceFeedbackText,
  sliceChatTurns,
  feedbackSourceChars,
  chatTurnsFromMessages,
  buildFeedbackPrompt,
  buildChatFeedbackPrompt,
  buildGrammarMatchPrompt,
  retrieveGrammarCandidates,
  scoreGrammarItem,
  parseFeedbackResponse,
  parseGrammarMatches,
  mergeGrammarMatches,
  extractJsonObject,
  runCorrectiveFeedback,
} from './corrective-feedback';
export type {
  CorrectiveFeedback,
  GrammarCatalogItem,
  GrammarCandidate,
  GrammarIssue,
  GrammarMatch,
  VocabularyIssue,
  FeedbackStage,
  CorrectiveFeedbackResult,
  ChatFeedbackTurn,
  CorrectiveFeedbackSource,
} from './corrective-feedback';

export {
  LEVEL_TEST_ITEM_COUNT,
  LEVEL_TEST_BAND_SPACING,
  LEVEL_TEST_ENGINE,
  LEVEL_TEST_MAX_PER_BAND,
  bandDifficulty,
  classifyLevelTest,
  createLevelTestState,
  levelFromTheta,
  levelInterval,
  levelTestBandOutcomes,
  levelTestCorrectProbability,
  levelTestKnowingProbability,
  levelTestPosterior,
  nextLevelTestBand,
  eligibleLevelTestBands,
  levelTestPrefetchCandidate,
  recordLevelTestResponse,
  levelTestSourceDefinition,
  trimLevelTestDefinition,
} from './level-test';
export type {
  LevelTestClassification,
  LevelTestPosterior,
  LevelTestState,
} from './level-test';

export {
  LEVEL_TEST_CONFOUNDER_COUNT,
  LevelTestChoiceManager,
  LevelTestChoiceRejectedError,
  assembleLevelTestChoices,
  buildLevelTestChoicesPrompt,
  buildLevelTestVerificationPrompt,
  validateLevelTestVerification,
  levelTestChoiceCacheKey,
  levelTestChoiceHash,
  levelTestNeedsModelKey,
  parseLevelTestChoices,
  validateLevelTestChoices,
} from './level-test-choices';
export type {
  GeneratedLevelTestChoices,
  LevelTestChoiceRequest,
  LevelTestChoiceStorage,
  LevelTestChoiceTransport,
  LevelTestChoiceValidation,
} from './level-test-choices';
export * from './epub-location';
export * from './video-availability';
export { appendSavedWord, createSavedFormIndex } from './saved-form-index';

export { resolveSavedEntries } from './saved-entries';

export { createPopupTranslationPreference, POPUP_TRANSLATION_KEY } from './popup-translation-preference';
export { popupContextFocus, popupSelectionContext, popupContextExcerpt, popupNativeContextLines, popupContextShrinkOverflow, type PopupContextRange } from './popup-context-preview';

export { boundedPopupContext, popupDictionaryCacheEntries, popupGeneratedExplanation, popupLookupKey, readPopupResult, storePopupResult, relevantPopupFallback, popupLookupTexts, cachedPopupTranslation, parseContextLemma, parseContextLemmaPos, contextualLemmaDisplayText, contextualLemmaInstruction, contextLemmaKey, readContextLemma, storeContextLemma } from "./popup-lookup-cache";

export { SPANISH_MOODS, spanishConjugations, type SpanishMood } from './spanish-conjugations';

export { savedLlmPopupId, findSavedLlmPopupQuery } from './saved-llm-popup-query';

export { withLevelTestAttemptId, mergeLevelTestHistory, levelTestHistoryKey } from "./level-test-history";
export { toggleAllSubsSearchOptions, isSubsSearchOptionChecked, toggleSubsSearchOption, subsSearchAdvancedScope, mergeSubsSearchCategories, uniqueSubsSearchForms, subsSearchHanForms, subsSearchFormOptions, subsSearchFormGroupChecked, toggleSubsSearchFormGroup, commitSubsSearchForms, type SubsSearchFormOption, type SubsSearchHanForms, type SubsSearchSelection, type SubsSearchCategoryOption } from './subs-search-advanced';

export { LevelTestCognateScreenManager, levelTestCognateKey, buildLevelTestCognatePrompt, parseLevelTestCognateVerdicts, levelTestTransparentLatin } from "./level-test-cognates";
export type { LevelTestCognatePair, LevelTestCognateStorage } from "./level-test-cognates";

export { useReaderPlayback, readerSpeechViewport, readerSpeechLineBounds, readerSpeechScrollTarget, readerSpeechSentences, readerSpeechFirstSentences, readerSpeechEmbeddedNextPage, readerSpeechHighlightRange, READER_SPEECH_LOOKAHEAD } from './reader-playback';
export type { ReaderPlayback, ReaderSpeechCallbacks, ReaderSpeechPage, ReaderSpeechSession } from './reader-playback';

export { matchingPopupSavedWords, matchesPopupSavedId, cachedPopupSavedEntry, type PopupSavedWord } from './popup-saved-entries';
export { usePopupSavedEntries } from './use-popup-saved-entries';
export { loadWatchTrack, type WatchTrack } from './watch-track';

export { blockedReaderVoice, BLOCKED_READER_VOICES } from './reader-voice-blocklist';

export { readerVoiceEnergyLevel, readerVoiceEnergyLabel, READER_VOICE_ENERGY_ARCS } from './reader-voice-energy';

export { readerVoiceFilterKey, parseReaderVoiceFilters, EMPTY_READER_VOICE_FILTERS, type ReaderVoiceFilters } from './reader-voice-filters';

export { ReaderSpeechRequestError, readerSpeechRequestError, parseReaderSpeechUsage, readerSpeechLimitMessage, type ReaderSpeechUsage, type ReaderSpeechLimitReason } from "./reader-speech-request-error";

export { parseFixedLayoutArchive } from './fixed-layout-epub';
export type { FixedLayoutArchive, FixedLayoutPage, TextLayer, TextStyle, LocalFont } from './fixed-layout-epub';

export { canonicalParagraphGroups, type CanonicalParagraph, type CanonicalParagraphGroup, type CanonicalParagraphResource } from './canonical-paragraph-groups';

export {coalescedPopupRequest,popupDemandKey,uniquePopupPhrases,resolvePopupPhraseEntries} from './popup-demand';

export * from './saved-word-filter-metadata';
export * from './saved-word-today-count';
export * from './saved-word-metadata-index';
export * from './use-saved-word-metadata-index';

export { captureReviewAnswerSnapshot, matchingReviewAnswer } from './review-answer-snapshot';
export type { ReviewAnswerPresentation, ReviewAnswerSnapshot } from './review-answer-snapshot';
