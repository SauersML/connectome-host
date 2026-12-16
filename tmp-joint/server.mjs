// A stand-in tool server over stdio with one tool. Its answer takes 40 ms, so that a kill can fall into the call.
import { createInterface } from 'node:readline';
import { textOf } from './text.mjs';
const send = (id, more) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, ...more })}\n`);
createInterface({ input: process.stdin }).on('close', () => process.exit(0)).on('line', (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined || method === undefined) return;
  if (method === 'initialize') send(id, { result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'zz', version: '1' } } });
  else if (method === 'tools/list') send(id, { result: { tools: [{ name: 'look_up', description: 'Looks up a made-up row.', inputSchema: { type: 'object', properties: { n: { type: 'number' } }, required: ['n'] } }] } });
  else if (method === 'tools/call') setTimeout(() => send(id, { result: { content: [{ type: 'text', text: textOf(`tool-result-${params.arguments.n}.`) }] } }), 40);
  else send(id, { error: { code: -32601, message: 'no such method' } });
});
