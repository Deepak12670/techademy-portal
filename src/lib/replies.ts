/**
 * Questions learners commonly ask the proctor during an exam, and the standard
 * answers a proctor gives. The simulation draws learner questions from TOPICS,
 * and the proctor chat suggests the matching answer first.
 */
export interface ReplyTopic { id: string; label: string; match: RegExp; questions: string[]; answer: string }

export const TOPICS: ReplyTopic[] = [
  { id: 'content', label: 'Can’t explain questions', match: /question \d|what does|meaning|asking about|explain|clarif|typo|wrong answer|two answers/i,
    questions: ['Is question 14 asking about Multi-AZ or read replicas?', 'Question 9 looks like it has two correct answers. What should I do?', 'I think there is a typo in question 21.', 'Can you explain what question 6 means by "durable"?'],
    answer: 'I can’t explain or clarify exam questions. Please choose the answer that fits best. If you think a question is faulty, mark it for review and it will be checked after the exam.' },
  { id: 'camera', label: 'Camera is working', match: /cam|webcam|video|see me|light/i,
    questions: ['My webcam light turned off for a second, is it still working?', 'Can you see me clearly?'],
    answer: 'Your camera is working and I can see you. Please keep your face clearly in view until you submit.' },
  { id: 'paper', label: 'No paper or notes', match: /paper|pen|notes?|calculator|write/i,
    questions: ['Can I use scratch paper?', 'Am I allowed a calculator?'],
    answer: 'No paper, notes, calculators or other devices are allowed. Please keep your desk clear.' },
  { id: 'timer', label: 'Timer is correct', match: /timer|time|clock|minutes|extra/i,
    questions: ['The timer jumped, is that normal?', 'Will I get extra time because my internet dropped?'],
    answer: 'Your timer is kept on the server and is correct. Time lost to a disconnection is not deducted if you reconnect within the grace period.' },
  { id: 'break', label: 'No breaks', match: /break|toilet|washroom|bathroom|restroom|water|leave/i,
    questions: ['Can I take a washroom break?', 'Can I get a glass of water?'],
    answer: 'Breaks are not allowed during this exam. Leaving the camera view is recorded and may end your attempt.' },
  { id: 'tech', label: 'Answers are saved', match: /freez|stuck|load|slow|refresh|crash|internet|lost|saved/i,
    questions: ['The page is very slow, will my answers be lost?', 'The next question is not loading.'],
    answer: 'Your answers are saved after every click. Please stay on this page; if it freezes, wait a moment and it will reconnect. Don’t close or refresh the tab.' },
  { id: 'noise', label: 'Noise is fine', match: /noise|sound|someone|door|knock|neighbo|dog/i,
    questions: ['There is construction noise outside, is that a problem?', 'Someone knocked on my door, should I answer?'],
    answer: 'Background noise is fine and has been noted. Please don’t speak, leave your seat or let anyone into the room.' },
  { id: 'submit', label: 'How to submit', match: /submit|finish|end|done|review/i,
    questions: ['How do I submit when I am done?', 'Can I go back and change answers before submitting?'],
    answer: 'You can go back to any question using the palette on the right until you submit. When you are ready, click Submit exam and confirm.' },
];

export const GENERAL = ['Thanks, noted. Please continue your exam.', 'Please stay focused on the exam screen.', 'Give me a moment to check.'];

/** Answers to offer for a learner's message: the matching topic first, then the rest. */
export function suggestReplies(learnerText?: string): { label: string; text: string; match?: boolean }[] {
  const hit = learnerText ? TOPICS.find((t) => t.match.test(learnerText)) : undefined;
  const rest = TOPICS.filter((t) => t !== hit).map((t) => ({ label: t.label, text: t.answer }));
  return [...(hit ? [{ label: hit.label, text: hit.answer, match: true }] : []), ...rest, ...GENERAL.map((g) => ({ label: g.replace(/\..*$/, ''), text: g }))];
}

export const SIM_QUESTIONS = TOPICS.flatMap((t) => t.questions);

/** The answer a proctor would give to this message: its topic's answer, else a holding reply. */
export function answerFor(learnerText: string): string {
  return TOPICS.find((t) => t.match.test(learnerText))?.answer
    ?? 'Thanks, I’ve seen your message. Please continue your exam. If anything needs your attention, I will message you here.';
}

/** Demo: how long the simulated proctor waits before answering (a real learner gets a quick answer). */
export const AUTO_REPLY_MS = { live: 5_000, simulated: 45_000 };
