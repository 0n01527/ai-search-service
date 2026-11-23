import { commentRepositoryContract, inboxRepositoryContract, answerStoreContract, shareRepositoryContract, itemLinksContract, blobStorageContract, categoryRepositoryContract, chunkRepositoryContract, dailyCountersContract, itemRepositoryContract, jobQueueContract, keywordIndexContract, usageLedgerContract } from '@dmi/contracts';
import { d1Comments, d1Inbox, d1Answers, d1Shares, d1ItemLinks, d1Categories, d1Chunks, d1DailyCounters, d1Items, d1Jobs, d1KeywordIndex, d1Usage, kvBlobs } from '@dmi/adapters-cloudflare';
import { freshDb, testEnv } from './helpers';

const ALL = ['chunks', 'items', 'categories', 'jobs', 'ai_usage', 'usage_daily'];
itemRepositoryContract('d1', async () => d1Items(await freshDb(ALL)));
chunkRepositoryContract('d1', async () => d1Chunks(await freshDb(ALL)));
categoryRepositoryContract('d1', async () => { const db = await freshDb(ALL); return { items: d1Items(db), categories: d1Categories(db) }; });
keywordIndexContract('d1-fts5', async () => d1KeywordIndex(await freshDb(ALL)));
jobQueueContract('d1', async () => d1Jobs(await freshDb(ALL)));
usageLedgerContract('d1', async () => d1Usage(await freshDb(ALL)));
dailyCountersContract('d1', async () => d1DailyCounters(await freshDb(ALL)));
blobStorageContract('kv', async () => kvBlobs(testEnv.BLOBS));
itemLinksContract('d1', async () => d1ItemLinks(await freshDb(['item_links'])));
shareRepositoryContract('d1', async () => d1Shares(await freshDb(['shares'])));
answerStoreContract('d1', async () => d1Answers(await freshDb(['answers'])));
inboxRepositoryContract('d1', async () => d1Inbox(await freshDb(['inbox'])));
commentRepositoryContract('d1', async () => d1Comments(await freshDb(['comments'])));
