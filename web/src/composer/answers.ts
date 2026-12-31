import { answers as quoted } from "../../.blood/engine";
/**
 * Answering an agent's questions in place: pieces of its reply quoted into
 * the composer, each with an answer of its own.
 */

/** A quoted question and the answer written under it; `options` are its
 *  quick replies (Yes and No, or the alternatives it names). */
export type Answer = {
  id: string;
  question: string;
  answer: string;
  options?: string[];
};

/** Answered questions as quote and answer pairs, then the rest of the
 *  message; questions left unanswered are dropped. */
export function answersMessage(answers: Answer[], text: string): string {
  if (!answers.length) return text.trim();
  return quoted<string>({ pairs: answers.map(({ question, answer }) => ({ question, answer })), text });
}

/** A detected question's quick replies: Yes and No, the alternatives it
 *  names, or answers drafted for it. */
export function quickReplies(q: { kind: string; options?: string[]; answers?: string[] }) {
  return q.kind === "yes_no"
    ? ["Yes", "No"]
    : q.kind === "pick"
      ? q.options
      : q.answers?.length
        ? q.answers
        : undefined;
}
