// Keyword search over uploaded documents using BM25 — the classic ranking
// formula behind most search engines. No embeddings or vector database:
// policy documents are short, BM25 needs no extra API, and every score can
// be explained. If documents grow, this is the piece to swap for embeddings.

const STOPWORDS = new Set(
  ('a an and are as at be by can do does for from has have how i in is it its of on or our that the their ' +
    'then there these this to was we what when where which who will with you your they them than into')
    .split(' '),
);

export function tokenize(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !STOPWORDS.has(w))
    .map(stem);
}

// Very small stemmer so "joining" matches "join" and "offers" matches "offer".
function stem(w) {
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

/**
 * Splits a document into chunks, one per paragraph, and remembers which
 * heading each paragraph sits under so answers can cite "§ Offers".
 */
export function chunkDocument(text) {
  const chunks = [];
  let heading = '';
  for (const block of String(text).replace(/\r\n/g, '\n').split(/\n\s*\n/)) {
    const lines = block.trim().split('\n');
    if (!lines[0]) continue;
    if (/^#{1,6}\s/.test(lines[0])) {
      heading = lines[0].replace(/^#+\s*/, '').trim();
      lines.shift();
    }
    const body = lines.join(' ').trim();
    if (body) chunks.push({ index: chunks.length, heading, text: body });
  }
  return chunks;
}

/**
 * @param {string} query
 * @param {{id:string, docId:string, docName:string, heading:string, text:string}[]} chunks
 */
export function searchChunks(query, chunks, { limit = 4, k1 = 1.2, b = 0.75 } = {}) {
  const terms = [...new Set(tokenize(query))];
  if (!terms.length || !chunks.length) return [];

  const docs = chunks.map((c) => tokenize(`${c.heading} ${c.text}`));
  const avgLen = docs.reduce((n, d) => n + d.length, 0) / docs.length;
  const df = Object.fromEntries(terms.map((t) => [t, docs.filter((d) => d.includes(t)).length]));

  const scored = chunks.map((chunk, i) => {
    const words = docs[i];
    let score = 0;
    for (const t of terms) {
      const tf = words.filter((w) => w === t).length;
      if (!tf) continue;
      const idf = Math.log(1 + (chunks.length - df[t] + 0.5) / (df[t] + 0.5));
      score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * words.length) / avgLen)));
    }
    return { ...chunk, score: Math.round(score * 100) / 100 };
  });

  return scored
    .filter((c) => c.score > 0.5) // below this the match is just noise
    .sort((a, b2) => b2.score - a.score)
    .slice(0, limit);
}
