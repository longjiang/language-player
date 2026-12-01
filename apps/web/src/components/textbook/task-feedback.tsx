'use client';

import { createContext, useContext } from 'react';

/**
 * Lets a writing surface hand its own text to the task's feedback report
 * (SPEC-122 § Tasks).
 *
 * The button lives **inside** each text area, so a task with several
 * compositions (D ➎/➏'s note cards) reviews the card it was pressed in, not the
 * whole task. `null` means the surface is not inside a task shell that offers
 * feedback, and no button is drawn.
 */
export type OpenTaskFeedback = (text: string) => void;

const TaskFeedbackContext = createContext<OpenTaskFeedback | null>(null);

export const TaskFeedbackProvider = TaskFeedbackContext.Provider;

export function useTaskFeedback(): OpenTaskFeedback | null {
  return useContext(TaskFeedbackContext);
}
