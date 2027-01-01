import {readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {OwnerAdapter,type Identity} from './owner-adapter';
const expected=process.argv[2];if(!expected)throw new Error('Supply designated account email.');
const session=JSON.parse(readFileSync(homedir()+'/.config/language-player-mcp-pilot/owner-session.json','utf8')) as Identity;
const adapter=new OwnerAdapter(session,expected);
const deck=await adapter.deck('es');
console.log(JSON.stringify({saved:deck.saved,existingReviewedCards:deck.existing,dueExistingReviewedCards:deck.due.length,nextDueAt:deck.nextDueAt}));
