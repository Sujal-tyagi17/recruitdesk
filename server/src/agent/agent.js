import { HttpError } from '../domain.js';
import { TOOL_DEFINITIONS, createToolRunner } from './tools.js';

export const IDK_ANSWER =
  "I don't know. I couldn't find that in the candidate data or the uploaded documents.";

const MAX_STEPS = 6; // tool-call rounds before we give up
const MAX_HISTORY = 12;

function systemPrompt(user) {
  return `You are the recruiting assistant inside RecruitDesk.
You are talking to ${user.name} (${user.title}, role: ${user.role}). Today is ${new Date().toISOString().slice(0, 10)}.

Rules:
1. Use tools to look things up. Answer ONLY from tool results in this conversation, never from general knowledge or guesses.
2. Cite every fact with its source id in square brackets, exactly as the tool gave it, one id per bracket, e.g. [candidate:cand_1a2b3c4d] or [doc:doc_9f8e7d6c#2].
3. If the tools do not contain the answer, say "I don't know" and say what you looked for. Never invent candidates, numbers or policy.
4. For questions about rules or definitions (for example what "join soon" means), search the documents first, then use that definition to query the data.
5. To change data, call propose_candidate_update. It only creates a proposal; the user approves it on the card shown under your reply. Never say a change is done, and do not show proposal ids. Cite the candidate, e.g. "I've proposed moving Priya Sharma to interview [candidate:cand_1a2b3c4d]."
6. If a tool returns an error (for example "not allowed"), tell the user plainly.
7. Keep answers short. Use a bulleted list when listing candidates.`;
}

// Matches "[candidate:cand_1]" and also "[candidate:a, job:b]".
const CITATION_RE = /\[([a-z]+:[^\]]+)\]/g;
const SOURCE_ID_RE = /^(candidate|job|doc|pipeline):[\w#-]+$/;

/**
 * Keeps only citations that point at something a tool really returned.
 * Made-up ids are removed from the text.
 */
export function checkCitations(text, knownSources) {
  const cited = new Set();
  const cleaned = text.replace(CITATION_RE, (match, inner) => {
    const ids = inner.split(/[,;]\s*/).map((s) => s.trim());
    if (!ids.every((id) => SOURCE_ID_RE.test(id))) return match; // not a citation, leave it
    const valid = ids.filter((id) => knownSources.has(id));
    valid.forEach((id) => cited.add(id));
    return valid.map((id) => `[${id}]`).join('');
  });
  return { text: cleaned.replace(/[ \t]+([.,;:])/g, '$1').replace(/ {2,}/g, ' ').trim(), cited: [...cited] };
}

const saysIdk = (text) => /\bI (don't|do not) know\b/i.test(text);
const isQuestion = (text) => text.trim().endsWith('?') && text.length < 300;

export function createAgent({ llm, recruiting, documents, actions }) {
  async function chat(user, history) {
    if (!llm) {
      throw new HttpError(503, 'The AI assistant is off. Set GROQ_API_KEY in server/.env and restart the server.');
    }

    const conversation = history
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .slice(-MAX_HISTORY)
      .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
    if (!conversation.length || conversation.at(-1).role !== 'user') {
      throw new HttpError(400, 'The last message must be from the user');
    }

    const sources = new Map();
    const proposals = [];
    const toolLog = [];
    const runTool = createToolRunner({
      user,
      recruiting,
      documents,
      actions,
      onSource: (id, info) => sources.set(id, { id, ...info }),
      onProposal: (a) => proposals.push(a),
    });

    const messages = [{ role: 'system', content: systemPrompt(user) }, ...conversation];
    let finalText = null;

    for (let step = 0; step < MAX_STEPS; step++) {
      let reply;
      try {
        reply = await llm.complete({ messages, tools: TOOL_DEFINITIONS });
      } catch (err) {
        throw new HttpError(502, `The AI service failed: ${err.message}`);
      }

      if (!reply.tool_calls?.length) {
        finalText = reply.content || '';
        break;
      }

      messages.push({ role: 'assistant', content: reply.content || null, tool_calls: reply.tool_calls });
      for (const call of reply.tool_calls) {
        const result = await runTool(call.function.name, call.function.arguments);
        toolLog.push({ tool: call.function.name, args: call.function.arguments, error: result?.error });
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: JSON.stringify(result).slice(0, 8000),
        });
      }
    }

    if (finalText === null) {
      return { answer: IDK_ANSWER, sources: [], proposals, toolCalls: toolLog, grounded: false };
    }

    // Grounding check: an answer must cite real sources, unless it is an
    // honest "I don't know", a clarifying question, a proposal card, or an
    // explanation of a tool error (e.g. "you are not allowed to change this").
    let { text, cited } = checkCitations(finalText, sources);
    const hadToolError = toolLog.some((t) => t.error);
    const acceptable = () => cited.length > 0 || proposals.length > 0 || hadToolError || saysIdk(text) || isQuestion(text);

    // The model looked things up but forgot to cite: give it one chance to fix that.
    if (!acceptable() && sources.size > 0) {
      messages.push({ role: 'assistant', content: finalText });
      messages.push({
        role: 'user',
        content:
          'Your answer has no valid source ids. Rewrite it so every fact cites an id from the tool results above ' +
          'in square brackets. If the tool results do not answer the question, say "I don\'t know".',
      });
      try {
        const retry = await llm.complete({ messages, tools: TOOL_DEFINITIONS });
        ({ text, cited } = checkCitations(retry.content || '', sources));
      } catch {
        /* keep the first answer; it falls through to "I don't know" below */
      }
    }

    const grounded = cited.length > 0 || proposals.length > 0;
    const answer = acceptable() ? text : IDK_ANSWER;

    return {
      answer,
      sources: cited.map((id) => sources.get(id)),
      proposals,
      toolCalls: toolLog,
      grounded,
    };
  }

  return { chat };
}
