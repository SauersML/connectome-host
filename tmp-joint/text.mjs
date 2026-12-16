// Every made-up text is made from its own mark, so a stored one can be compared word for word without keeping a copy.
const WORDS = 'the agent context cache prefix token compress memory chunk summary message query response result tool alpha beta gamma'.split(' ');
export const TOKEN = /(?:made-up message|answer|tool-result|fork-note|fork-result|fork-summary|summary)-\d+\./g;
const LONG = { 'tool-result': 260, summary: 900, answer: 90, 'made-up message': 60, 'fork-note': 60, 'fork-result': 120, 'fork-summary': 300 };
export function textOf(mark) {
  let s = 7;
  for (const c of mark) s = (Math.imul(s, 31) + c.charCodeAt(0)) & 0x7fffffff;
  const words = [];
  for (let i = LONG[mark.replace(/-\d+\.$/, '')]; i > 0; i--) { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; words.push(WORDS[(s >> 8) % WORDS.length]); }
  return `${mark} ${words.join(' ')} end of ${mark}`;
}
