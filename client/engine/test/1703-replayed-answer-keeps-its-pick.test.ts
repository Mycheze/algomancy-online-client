/* CR D6.3b: a resolution that stops for a question is replayed from its boundary once the
 * answer is in, and the replay re-creates what the part made before the question with ids one
 * higher (E.resumeResolve). An answer that picked one of those (Tides of the Cosmos playing The
 * World Shepherd as a Virus onto the Umbral Decay the same resolution had just put on the stack)
 * named an id that was gone by the replay, and the card read `undefined` and crashed. The answer
 * now keeps its place in the list, and the place is what the replay picks when the id is gone.
 * Found by the fuzzer at four seats; the game is the fuzzer's own, played to its end. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fuzzGame } from './fuzz.ts';

test('CR D6.3b: an answer naming something the resolution made survives the replay (fuzz seed 1087, 4 seats)', () => {
  const r = fuzzGame(1087, 4000, 'shared', undefined, undefined, 4);
  assert.ok(r.finished, 'the game plays to its end');
});
