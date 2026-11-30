/**
 * The instruction printed under a task's **Focus on Form** heading (SPEC-121).
 *
 * Authored L2 prose, like a task's own `instructions`: it is the same sentence for every task,
 * but it is *content*, not UI copy — the Chinese is the text the student reads, and the L1 line
 * under it is machine-generated (`useInstructionTranslation`), so it never drifts and no locale
 * needs authoring.
 *
 * "结构" rather than "句型" because the section covers patterns, collocations and discourse
 * connectives alike — anything the task was built on.
 */
export const TBLT_HSK4_FOCUS_ON_FORM_INSTRUCTION =
  '完成任务时，你注意到下面这些结构了吗？如果觉得不熟悉，可以复习一下。';
