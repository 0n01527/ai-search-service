import { commentRepositoryContract, inboxRepositoryContract, answerStoreContract, shareRepositoryContract, itemLinksContract, dailyCountersContract, rateLimiterContract, settingsStoreContract, blobStorageContract, categoryRepositoryContract, chunkRepositoryContract, inviteRepositoryContract, itemRepositoryContract, jobQueueContract, keywordIndexContract, sessionRepositoryContract, usageLedgerContract, userRepositoryContract, vectorIndexContract } from '@dmi/contracts';
import { memoryComments, memoryInbox, memoryAnswers, memoryShares, memoryItemLinks, memoryDailyCounters, memoryRateLimiter, memorySettings, memoryBlobs, memoryCategories, memoryChunks, memoryInvites, memoryItems, memoryJobs, memoryKeywordIndex, memorySessions, memoryUsage, memoryUsers, memoryVectorIndex } from '@dmi/adapters-local';

userRepositoryContract('memory', async () => memoryUsers());
sessionRepositoryContract('memory', async () => memorySessions());
inviteRepositoryContract('memory', async () => memoryInvites());
itemRepositoryContract('memory', async () => memoryItems());
chunkRepositoryContract('memory', async () => memoryChunks());
categoryRepositoryContract('memory', async () => { const items = memoryItems(); return { items, categories: memoryCategories(items) }; });
blobStorageContract('memory', async () => memoryBlobs());
jobQueueContract('memory', async () => memoryJobs());
usageLedgerContract('memory', async () => memoryUsage());
keywordIndexContract('memory', async () => memoryKeywordIndex());
vectorIndexContract('memory', async () => memoryVectorIndex());
rateLimiterContract('memory', async () => memoryRateLimiter());
settingsStoreContract('memory', async () => memorySettings());
dailyCountersContract('memory', async () => memoryDailyCounters());
itemLinksContract('memory', async () => memoryItemLinks());
shareRepositoryContract('memory', async () => memoryShares());
answerStoreContract('memory', async () => memoryAnswers());
inboxRepositoryContract('memory', async () => memoryInbox());
commentRepositoryContract('memory', async () => memoryComments());

import { careerRepositoryContract } from '@dmi/contracts';
import { memoryCareer } from '@dmi/adapters-local';
careerRepositoryContract('memory', async () => memoryCareer());
