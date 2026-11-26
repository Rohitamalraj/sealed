// The writing assistant: the chat helper sends drafting requests here and Claude's answer is
// streamed back as plain text. Off unless ANTHROPIC_API_KEY is set. Only the chat messages are
// sent; documents, files and keys never pass through this endpoint.
import Anthropic from '@anthropic-ai/sdk';

export const MAX_TURNS = 8;
export const MAX_CHARS = 4000;

const SYSTEM = `You are the writing assistant inside Sealed, an app where people write documents and lock them until a set time.
Write what the user asks for: question papers, letters, office orders, board papers, notices, press releases, agreements and similar.
Answer in plain text that can be copied straight into a document: no Markdown symbols such as #, **, or tables made of pipes. Use numbered lines and blank lines for structure.
Give the finished text first, without an introduction. If a detail is missing, make a sensible choice or leave it in [square brackets].
For school question papers, follow the class and board named (for example Tamil Nadu State Board, Samacheer Kalvi): include a heading, time, maximum marks, and sections with marks per question, and an answer key only if asked. If no subject is given, ask which subject in one line.
You cannot see current syllabi or textbooks, so after a question paper add one line telling the writer to check it against the current textbook.
Reply in the language the user asks for.`;

/** Keeps only well-formed recent turns, starting with a user turn and ending with one. */
export function cleanMessages(input) {
  const list = (Array.isArray(input) ? input : [])
    .filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.slice(0, m.role === 'user' ? MAX_CHARS : MAX_CHARS * 3) }))
    .slice(-MAX_TURNS);
  while (list.length && list[0].role !== 'user') list.shift();
  if (!list.length || list.at(-1).role !== 'user') throw new Error('Send a message first');
  return list;
}

export function createAssistant({ client = process.env.ANTHROPIC_API_KEY ? new Anthropic() : null } = {}) {
  return {
    enabled: Boolean(client),
    /** Calls onText for each piece of the answer; resolves with the final stop reason. */
    async write(messages, onText, signal) {
      const stream = client.beta.messages.stream({
        model: 'claude-opus-5-5', max_tokens: 8000, system: SYSTEM, messages,
        thinking: { type: 'adaptive' }, output_config: { effort: 'low' },
        betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
      }, { signal });
      stream.on('text', (t) => onText(t));
      return (await stream.finalMessage()).stop_reason;
    },
  };
}
