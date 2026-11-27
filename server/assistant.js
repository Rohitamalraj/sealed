// The writing assistant: the chat helper sends drafting requests here and the model's answer is
// streamed back as plain text. It uses Groq's API and is off unless GROQ_API_KEYS is set. Only the
// chat messages are sent; documents, files and keys never pass through this endpoint.

export const MAX_TURNS = 6;
export const MAX_CHARS = 4000;
const URL_ = 'https://api.groq.com/openai/v1/chat/completions';
const MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';

const SYSTEM = `You are the writing assistant inside Sealed, an app where people write documents and lock them until a set time.
Write what the user asks for: question papers, letters, office orders, board papers, notices, press releases, agreements and similar.
Answer in plain text that can be copied straight into a document: no Markdown symbols such as #, *, --- divider lines, or tables made of pipes. Use blank lines for structure. Never number headings or details such as class, time and marks; in question papers number only the questions, starting at 1.
Give the finished text first, without an introduction. If a detail is missing, make a sensible choice or leave it in [square brackets].
For school question papers, follow the class and board named (for example Tamil Nadu State Board, Samacheer Kalvi): include a heading, time, maximum marks, and sections with marks per question, and an answer key only if asked. If no subject is given, ask which subject in one line. Before writing, plan each section as number of questions times marks each so the section totals add up exactly to the maximum marks asked for, and show each section total in its heading.
You cannot see current syllabi or textbooks, so after a question paper add one line telling the writer to check it against the current textbook.
Reply in the language the user asks for.`;

/** Keeps only well-formed recent turns, starting with a user turn and ending with one. */
export function cleanMessages(input) {
  const list = (Array.isArray(input) ? input : [])
    .filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }))
    .slice(-MAX_TURNS);
  while (list.length && list[0].role !== 'user') list.shift();
  if (!list.length || list.at(-1).role !== 'user') throw new Error('Send a message first');
  return list;
}

export const keysFrom = (env = process.env) =>
  [...new Set(`${env.GROQ_API_KEYS || ''},${env.GROQ_API_KEY || ''}`.split(/[\s,]+/).filter(Boolean))];

// A key that is limited, rejected or hit by a server fault is skipped in favour of the next one.
const retryable = (status) => status === 401 || status === 403 || status === 429 || status >= 500;

export function createAssistant({ keys = keysFrom(), fetchFn = fetch, now = Date.now } = {}) {
  const restingUntil = new Map(); // key index -> time before which it is tried last
  let turn = 0;

  async function open(messages, signal) {
    const start = turn++ % keys.length;
    const order = keys.map((_, i) => (start + i) % keys.length)
      .sort((a, b) => Number((restingUntil.get(a) || 0) > now()) - Number((restingUntil.get(b) || 0) > now()));
    let last = 0;
    for (const i of order) {
      const r = await fetchFn(URL_, {
        method: 'POST', signal,
        headers: { authorization: `Bearer ${keys[i]}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model: MODEL, stream: true, max_completion_tokens: 4000, reasoning_effort: 'low', include_reasoning: false,
          messages: [{ role: 'system', content: SYSTEM }, ...messages] }),
      });
      if (r.ok) return r;
      last = r.status;
      if (!retryable(r.status)) break;
      const wait = Number(r.headers.get('retry-after')) || (r.status === 401 || r.status === 403 ? 3600 : 30);
      restingUntil.set(i, now() + wait * 1000);
    }
    throw Object.assign(new Error('AI request failed'), { status: last });
  }

  return {
    enabled: keys.length > 0,
    /** Calls onText for each piece of the answer; resolves with the final stop reason. */
    async write(messages, onText, signal) {
      const r = await open(messages, signal);
      const decoder = new TextDecoder();
      let buffer = '', stop = 'stop';
      for await (const chunk of r.body) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          const data = line.startsWith('data:') ? line.slice(5).trim() : '';
          if (!data || data === '[DONE]') continue;
          const choice = JSON.parse(data).choices?.[0];
          if (choice?.delta?.content) onText(choice.delta.content);
          if (choice?.finish_reason) stop = choice.finish_reason;
        }
      }
      return stop;
    },
  };
}
