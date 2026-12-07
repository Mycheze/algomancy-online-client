import type { BacklogTicket } from '../tickets.ts';

export default {
  id: 'BL-90',
  slug: 'steward-asks-reach-the-owner',
  title: 'The steward puts a ticket\'s open question to the owner instead of parking it unseen',
  area: 'server',
  size: 'S',
  track: 'qol',
  said:
    'Not a bug with the actual game, but rather with the steward. Why do you seem to be ignoring my comments? '
    + 'I made a comment a few days ago about making it easier to see what something on the stack is targeting, '
    + 'and you ignored it. I also made a comment about the visual ordering of triggers during deployment being '
    + 'wrong and you ignored it. And I think a few other of my tickets have just been ignored by the steward',
  means:
    'The owner in #steward, 2026-12-07 (inbox-1579395430620332063). The two comments he names were not ignored: '
    + '#450 (the stack-to-stack arrow) and #447 (deployment plays and their triggers) were fixed and live on '
    + '2026-12-01, but nothing told him: a report filed in a game has no thread, and its fix is one line among '
    + 'many in the night log. The tickets were ignored: steward/queue.mjs offers a BL only when its `asks` is '
    + 'empty, drops the rest without listing them even in `--why`, and nothing ever posts an ask to him. On '
    + '2026-12-07 ten open BLs were parked that way and had never been worked or asked (BL-53, 54, 59, 60, 62, '
    + '66, 79, 82, 85, 86); BL-87 sat the same way until he asked where it was (#451). BL-82/85/86 asked only '
    + 'what their own text answered, and were unparked that night; the rest hold real questions.',
  doneWhen: [
    'An open BL with `asks`, not held in steward/hold.txt and not already waiting on him, reaches the queue (after the ready work) as an item whose run prepares it and ends needs-human with the asks as the question, so each gets a Discord thread and his reply resumes it',
    '`node steward/queue.mjs --why` lists every BL it leaves out and why, asks included',
    'When a report the owner filed himself is settled, the night log names it in his words and says what became of it',
    'A scenario in steward/test-runner.sh, or a test beside queue.mjs, fails if a BL with asks is dropped silently again',
  ],
  decided: [
    'A BL whose asks say "later" (BL-03) goes into steward/hold.txt with the owner\'s words, not into a thread',
  ],
  deps: [],
  touches: [
    'steward/queue.mjs',
    'steward/discord.mjs',
    'steward/hold.txt',
    'steward/SKILL.md',
  ],
  notes: 'Filed by the steward on 2026-12-07 from the owner\'s inbox message. steward/ code is staged for him by the policy, so this lands only with his approval.',
} satisfies BacklogTicket;
