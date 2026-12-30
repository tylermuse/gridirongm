/**
 * Google refuses gemini-2.5-flash-lite for API keys created after it was retired. The answerer then
 * retries on the next model, and remembers, so apps with older keys are unaffected (packages/core/src/feedback/answer.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
let behaviour: Record<string, () => string> = {};
vi.mock('@google/generative-ai', () => ({
  GoogleGenerativeAI: class {
    getGenerativeModel({ model }: { model: string }) {
      return { generateContent: async () => { calls.push(model); const text = behaviour[model](); return { response: { text: () => text } }; } };
    }
  },
}));
const openaiCalls: string[] = [];
vi.mock('openai', () => ({
  default: class {
    chat = { completions: { create: async ({ model }: { model: string }) => { openaiCalls.push(model); return { choices: [{ message: { content: '{"kind":"bug","answer":null,"sheet_lines":[]}' } }] }; } } };
  },
}));

import { createFeedbackAnswerer, isModelUnavailable, resetGeminiModelChoice } from '@bs/core/feedback/answer';

const REFUSED = '[GoogleGenerativeAI Error]: Error fetching from https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent: [404 Not Found] This model models/gemini-2.5-flash-lite is no longer available to new users.';
const OK = '{"kind":"idea","answer":null,"sheet_lines":[]}';
const refuse = () => { throw new Error(REFUSED); };
const answer = createFeedbackAnswerer({ appName: 'Test', gameDescription: 'a game', realLeague: 'NFL', examples: [], helpSheet: '- "Roster" lists your players.' } as never);
const ask = () => answer({ message: 'make it better', page: '/', kind: 'idea' } as never);

beforeEach(() => { calls.length = 0; openaiCalls.length = 0; resetGeminiModelChoice(); vi.spyOn(console, 'error').mockImplementation(() => {}); process.env.GEMINI_API_KEY = 'test'; delete process.env.OPENAI_API_KEY; });
afterEach(() => { vi.restoreAllMocks(); delete process.env.GEMINI_API_KEY; delete process.env.OPENAI_API_KEY; });

describe('Gemini model fallback', () => {
  it('a key that still has the first model never touches the second', async () => {
    behaviour = { 'gemini-2.5-flash-lite': () => OK, 'gemini-3.5-flash-lite': () => OK };
    expect(await ask()).toEqual({ kind: 'idea', answer: null });
    expect(await ask()).toEqual({ kind: 'idea', answer: null });
    expect(calls).toEqual(['gemini-2.5-flash-lite', 'gemini-2.5-flash-lite']);
  });

  it('a refused model falls through to the next, and later questions start there', async () => {
    behaviour = { 'gemini-2.5-flash-lite': refuse, 'gemini-3.5-flash-lite': () => OK };
    expect(await ask()).toEqual({ kind: 'idea', answer: null });
    expect(calls).toEqual(['gemini-2.5-flash-lite', 'gemini-3.5-flash-lite']);
    expect(await ask()).toEqual({ kind: 'idea', answer: null });
    expect(calls).toEqual(['gemini-2.5-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.5-flash-lite']);
  });

  it('any other failure does not try a second Gemini model: it goes to OpenAI', async () => {
    process.env.OPENAI_API_KEY = 'test';
    behaviour = { 'gemini-2.5-flash-lite': () => { throw new Error('[503 Service Unavailable] overloaded'); }, 'gemini-3.5-flash-lite': () => OK };
    expect(await ask()).toEqual({ kind: 'bug', answer: null });
    expect(calls).toEqual(['gemini-2.5-flash-lite']);
    expect(openaiCalls).toHaveLength(1);
    // And the next question still starts on the first model.
    behaviour['gemini-2.5-flash-lite'] = () => OK;
    await ask();
    expect(calls).toEqual(['gemini-2.5-flash-lite', 'gemini-2.5-flash-lite']);
  });

  it('both models refused, no OpenAI key: no answer, and nothing throws', async () => {
    behaviour = { 'gemini-2.5-flash-lite': refuse, 'gemini-3.5-flash-lite': refuse };
    expect(await ask()).toBeNull();
    expect(calls).toEqual(['gemini-2.5-flash-lite', 'gemini-3.5-flash-lite']);
  });

  it('tells a refused model from an ordinary failure', () => {
    expect(isModelUnavailable(new Error(REFUSED))).toBe(true);
    expect(isModelUnavailable(new Error('models/foo is not found for API version v1beta'))).toBe(true);
    expect(isModelUnavailable(new Error('[503 Service Unavailable] The model is overloaded'))).toBe(false);
    expect(isModelUnavailable(new Error('[429 Too Many Requests] quota'))).toBe(false);
    expect(isModelUnavailable(new Error('fetch failed'))).toBe(false);
  });
});
