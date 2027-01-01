import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ownerSession } from './owner-session';
import { practice } from './practice';
import { receiver } from './display';
const { adapter, expires } = ownerSession(process.argv[2]);
// A second local test process must never connect to the learner's active receiver.
const port = process.argv[3] === '--isolated-test' ? 8795 : 8790;
const display = receiver(port, expires);
const server = practice(adapter, expires, display);
process.stdin.once('end', display.close);
server.server.onclose = display.close;
await server.connect(new StdioServerTransport());
