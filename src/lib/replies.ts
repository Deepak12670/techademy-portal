/**
 * Questions learners commonly ask the proctor during an exam, and the standard
 * answers a proctor gives. The simulation draws learner questions from TOPICS,
 * and the proctor chat suggests the matching answer first.
 */
export interface ReplyTopic { id: string; label: string; match: RegExp; questions: string[]; answer: string }

export const TOPICS: ReplyTopic[] = [
  // order matters: the first topic whose pattern matches answers the message
  { id: 'tech', label: 'Answers are saved', match: /freez|stuck|not load|won.?t load|loading|slow|lag|refresh|reload|crash|blank|white screen|error|bug|button.*(work|click)|can.?t click|not working|lost|saved|internet|wi-?fi|connection|disconnect/i,
    questions: ['The page is very slow, will my answers be lost?', 'The next question is not loading.', 'The Save button is not working.'],
    answer: 'Your answers are saved after every click, so nothing is lost. Please stay on this page; if it freezes, wait a moment and it will reconnect. Don’t close or refresh the tab.' },
  { id: 'image', label: 'Question display', match: /can.?t see|cannot see|cut off|image|diagram|picture|font|zoom|too small|text size|scroll/i,
    questions: ['The diagram in question 12 is cut off, I can’t see it.', 'The text is too small, can I zoom?'],
    answer: 'You may use the browser zoom (Ctrl and + or −) and scroll inside the question. If part of a question still doesn’t show, mark it for review and tell me the question number; it will be checked after the exam.' },
  { id: 'camera', label: 'Camera is working', match: /cam|webcam|video|see me|light|lighting|dark|face/i,
    questions: ['My webcam light turned off for a second, is it still working?', 'Can you see me clearly?', 'My room is a bit dark, is that OK?'],
    answer: 'Your camera is working and I can see you. Please keep your face clearly in view, with light in front of you rather than behind, until you submit.' },
  { id: 'mic', label: 'Microphone', match: /mic|microphone|audio|speak|talk|read aloud|mutter|whisper/i,
    questions: ['Is my microphone on? Am I allowed to read questions aloud?'],
    answer: 'Your microphone only measures sound level; nothing is recorded. Please don’t read questions aloud or talk during the exam, as sustained speech is flagged.' },
  { id: 'device', label: 'No phones or headphones', match: /phone|mobile|watch|headphone|earphone|earbud|airpod|headset|second (screen|monitor)|monitor|tablet/i,
    questions: ['Can I keep my phone on the desk, face down?', 'Can I wear headphones to block noise?'],
    answer: 'Phones, smart watches, headphones and earbuds are not allowed, and only one screen may be used. Please place your phone out of reach, behind you.' },
  { id: 'paper', label: 'No paper or notes', match: /paper|pen\b|pencil|notes?\b|calculator|whiteboard|write|book/i,
    questions: ['Can I use scratch paper?', 'Am I allowed a calculator?'],
    answer: 'No paper, notes, calculators or other devices are allowed. Please keep your desk clear.' },
  { id: 'wear', label: 'Glasses and clothing', match: /glasses|spectacles|hat|cap|hood|mask|scarf|hijab|turban/i,
    questions: ['Can I wear my glasses?', 'Do I need to remove my cap?'],
    answer: 'Prescription glasses and religious head coverings are fine. Please remove hats, hoods or masks so your face stays clearly visible.' },
  { id: 'timer', label: 'Timer is correct', match: /timer|time|clock|minutes|extra|how long|deadline|hurry/i,
    questions: ['The timer jumped, is that normal?', 'Will I get extra time because my internet dropped?', 'How much time do I have left?'],
    answer: 'The timer at the top right is kept on the server and is correct. Time lost to a disconnection is not deducted if you reconnect within the grace period.' },
  { id: 'break', label: 'No breaks', match: /break|toilet|washroom|bathroom|restroom|water|drink|eat|food|snack|leave|step away|pause/i,
    questions: ['Can I take a washroom break?', 'Can I get a glass of water?'],
    answer: 'Breaks are not allowed and the timer cannot be paused. Please stay in front of the camera; leaving its view is recorded and may end your attempt.' },
  { id: 'noise', label: 'Noise is fine', match: /noise|sound|someone|door|knock|neighbo|dog|baby|child|family|roommate|construction/i,
    questions: ['There is construction noise outside, is that a problem?', 'Someone knocked on my door, should I answer?'],
    answer: 'Background noise is fine and has been noted. Please don’t speak, leave your seat or let anyone into the room.' },
  { id: 'fullscreen', label: 'Full screen', match: /full ?screen|tab|window|alt.?tab|minimi[sz]e|esc/i,
    questions: ['My screen flickered and went out of full screen, sorry.', 'Can I open another tab to check something?'],
    answer: 'Please stay in full screen and don’t switch tabs or windows; each exit is logged. If it happened by accident, press Return to full screen and carry on — I have noted it.' },
  { id: 'review', label: 'Mark for review', match: /mark|flag|review|skip|come back|go back|change (my )?answer|previous/i,
    questions: ['Can I skip a question and come back to it?', 'Can I change an answer later?'],
    answer: 'Yes. Use Mark for review, then return to any question from the navigator on the right. You can change answers until you submit.' },
  { id: 'submit', label: 'How to submit', match: /submit|finish|end|done|complete/i,
    questions: ['How do I submit when I am done?'],
    answer: 'When you’re ready, go to the last question and press Review & submit, then confirm. Unanswered questions are shown before you confirm.' },
  { id: 'result', label: 'Results', match: /result|score|pass|marks?|grade|certificate|percent/i,
    questions: ['When will I get my result?', 'What is the pass mark?'],
    answer: 'Results are published after the attempt is reviewed, when the administrator releases them. The pass mark is shown on your exam card.' },
  { id: 'id', label: 'Identity check', match: /\bid\b|identity|photo|passport|licen[cs]e|verify/i,
    questions: ['Do I need to show my ID again?'],
    answer: 'Your identity photo is saved with your attempt and a proctor compares it. If I need you to show your ID again, I will ask you here.' },
  { id: 'content', label: 'Can’t explain questions', match: /question \d|q\d|what does|meaning|mean\b|asking about|explain|clarif|typo|wrong answer|two answers|correct answer|hint|which (one|option)|is it [a-e]\b|answer (is|to)/i,
    questions: ['Is question 14 asking about Multi-AZ or read replicas?', 'Question 9 looks like it has two correct answers. What should I do?', 'I think there is a typo in question 21.', 'Can you explain what question 6 means by "durable"?'],
    answer: 'I can’t explain, clarify or hint at exam questions. Please choose the answer that fits best. If you think a question is faulty, mark it for review and it will be checked after the exam.' },
  { id: 'hello', label: 'Greeting', match: /^\s*(hi|hello|hey|good (morning|afternoon|evening)|are you there|anyone there)\b/i,
    questions: ['Hello, are you there?'],
    answer: 'Hello, I’m here and monitoring your exam. What do you need help with?' },
  { id: 'thanks', label: 'You’re welcome', match: /^\s*(thanks|thank you|ok|okay|got it|cool|great)\b/i,
    questions: ['Thank you!'],
    answer: 'You’re welcome. Good luck with the rest of your exam.' },
];

export const GENERAL = ['Thanks, noted. Please continue your exam.', 'Please stay focused on the exam screen.', 'Give me a moment to check.'];

/** Answers to offer for a learner's message: the matching topic first, then the rest. */
export function suggestReplies(learnerText?: string): { label: string; text: string; match?: boolean }[] {
  const hit = learnerText ? topicFor(learnerText) : undefined;
  const rest = TOPICS.filter((t) => t !== hit).map((t) => ({ label: t.label, text: t.answer }));
  return [...(hit ? [{ label: hit.label, text: hit.answer, match: true }] : []), ...rest, ...GENERAL.map((g) => ({ label: g.replace(/\..*$/, ''), text: g }))];
}

export const SIM_QUESTIONS = TOPICS.flatMap((t) => t.questions);

/** The answer a proctor would give to this message: its topic's answer, else a holding reply. */
export function topicFor(learnerText: string) {
  return TOPICS.find((t) => t.match.test(learnerText));
}
export function answerFor(learnerText: string): string {
  return topicFor(learnerText)?.answer
    ?? 'Thanks, I’ve seen your message and noted it. Please continue your exam. If anything needs your attention, I will message you here.';
}

/** Demo: how long the simulated proctor waits before answering (a real learner gets a quick answer). */
export const AUTO_REPLY_MS = { live: 30_000, simulated: 45_000 }; // live: only if the learner's own tab did not answer (it answers within seconds)
