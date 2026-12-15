/**
 * DEMO ONLY. In production the key lives in `question_keys`, a table with no
 * learner-readable RLS policy, and grading runs in the `submit_attempt` SQL function.
 */
export const ANSWER_KEY: Record<string, string[]> = {
  Q101: ['B'], Q102: ['B'], Q103: ['A', 'C'], Q104: ['B'],
  Q105: ['C'], Q106: ['B'], Q107: ['A', 'C'], Q108: ['A'],
  Q109: ['B'], Q110: ['B'], Q111: ['A', 'C'], Q112: ['A'],
  Q113: ['B'], Q114: ['B'], Q115: ['A', 'B'], Q116: ['B'],
  Q117: ['B'], Q118: ['A', 'B'], Q119: ['A'], Q120: ['A'],
  Q121: ['A'], Q122: ['B'], Q123: ['A', 'B'], Q124: ['B'],
  Q125: ['B'], Q126: ['A', 'B'],
};
