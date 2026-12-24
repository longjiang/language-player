/** Quiz mode hides only saved lexical tokens until each occurrence is revealed. */
export function isSavedQuizBlank(quizMode: boolean, isSaved: boolean, isWord: boolean, isRevealed: boolean): boolean {
  return quizMode && isSaved && isWord && !isRevealed;
}
