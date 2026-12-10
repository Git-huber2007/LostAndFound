import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  fallbackGenerateQuestions,
  fallbackEvaluateAnswers,
} from '../services/gemini.js';
import { startTestServer, signIn, PERSONAS } from './helpers.js';

describe('Verification Fallback & Privacy Guarantees', () => {
  let server;
  let baseUrl;
  let owner;

  before(async () => {
    ({ server, baseUrl } = await startTestServer());
    owner = await signIn(baseUrl, PERSONAS.owner);
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('fallback generates 3 questions and evaluates accurate vs bogus answers', () => {
    const foundItem = {
      id: 'itm_test',
      title: 'Black JBL Earbuds Case',
      category: 'earbuds',
      hiddenDetails:
        'Red lightning bolt sticker on lid; slight scuff near USB-C port; right earbud has white silicone tip.',
      fingerprint: { distinctiveMarks: ['red lightning bolt sticker'], brand: 'JBL' },
    };

    const generated = fallbackGenerateQuestions(foundItem);
    assert.equal(generated.questions.length, 3);
    assert.equal(generated.hiddenAnswers.length, 3);

    const goodEval = fallbackEvaluateAnswers({
      hiddenAnswers: generated.hiddenAnswers,
      claimantAnswers: [
        'Red lightning bolt sticker on the lid',
        'Scuff next to the USB-C charging port',
        'White silicone tip on the right earbud',
      ],
      hiddenDetails: foundItem.hiddenDetails,
    });
    assert.equal(goodEval.verdict, 'VERIFIED');
    assert.ok(goodEval.score >= 65);

    const badEval = fallbackEvaluateAnswers({
      hiddenAnswers: generated.hiddenAnswers,
      claimantAnswers: ['Blue apple logo', 'Brand new no marks', 'Gold chain attached'],
      hiddenDetails: foundItem.hiddenDetails,
    });
    assert.equal(badEval.verdict, 'REJECTED');
  });

  it('never leaks hiddenAnswers in claim API responses or hiddenDetails in item APIs', async () => {
    // 1. Check GET /api/items strips hiddenDetails
    const itemsRes = await fetch(`${baseUrl}/api/items`);
    const itemsData = await itemsRes.json();
    assert.equal(itemsRes.status, 200);
    for (const item of itemsData.items) {
      assert.equal('hiddenDetails' in item, false, 'hiddenDetails must not be exposed');
    }

    // 2. Initiate claim on a seeded match and confirm hiddenAnswers is stripped
    const claimRes = await fetch(`${baseUrl}/api/matches/mtc_seed_01/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...owner.headers },
      body: JSON.stringify({}),
    });
    const claimData = await claimRes.json();
    assert.equal(claimRes.status, 201);
    assert.equal(claimData.claim.questions.length, 3);
    assert.equal('hiddenAnswers' in claimData.claim, false, 'hiddenAnswers must NEVER be sent');

    // 3. Submit answers and confirm hiddenAnswers still never appears
    const ansRes = await fetch(`${baseUrl}/api/claims/${claimData.claim.id}/answers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...owner.headers },
      body: JSON.stringify({
        answers: ['Golden retriever puppy wallpaper', 'Hairline crack bottom-left', 'Airtel and Jio'],
      }),
    });
    const ansData = await ansRes.json();
    assert.equal(ansRes.status, 200);
    assert.equal('hiddenAnswers' in ansData.claim, false, 'hiddenAnswers must NEVER be sent');
  });
});
