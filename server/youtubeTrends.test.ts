import assert from 'node:assert/strict';
import test from 'node:test';
import {
  YouTubeKeyError,
  YouTubeQuotaError,
  fetchRecentShorts,
  fetchShortCandidates,
  fetchChannelTitles,
  fetchVideosByIds,
  parseIsoDuration,
  resolveChannel,
} from './youtubeTrends.ts';

const now = new Date('2026-12-23T12:00:00.000Z');

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const fakeFetch = (responses: Array<() => Response>) => {
  const urls: URL[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    urls.push(new URL(String(input)));
    const next = responses[urls.length - 1];
    if (!next) throw new Error('unexpected extra call');
    return next();
  }) as typeof fetch;
  return { urls, fetchImpl };
};

const searchBody = {
  items: [
    { id: { videoId: 'v1' }, snippet: { title: 'One', channelId: 'c1', channelTitle: 'Chan 1', publishedAt: '2026-12-20T00:00:00Z' } },
    { id: { videoId: 'v2' }, snippet: { title: 'Two', channelId: 'c2', channelTitle: 'Chan 2', publishedAt: '2026-12-21T00:00:00Z' } },
    { id: { videoId: 'v3' }, snippet: { title: 'Three', channelId: 'c1', channelTitle: 'Chan 1', publishedAt: '2026-12-22T00:00:00Z' } },
  ],
};

const videosBody = {
  items: [
    { id: 'v1', contentDetails: { duration: 'PT45S' }, statistics: { viewCount: '12345' } },
    { id: 'v2', contentDetails: { duration: 'PT1M5S' }, statistics: {} },
  ],
};

const channelsBody = {
  items: [
    { id: 'c1', statistics: { subscriberCount: '2500', hiddenSubscriberCount: false } },
    { id: 'c2', statistics: { hiddenSubscriberCount: true } },
  ],
};

test('parseIsoDuration handles minutes, seconds, hours and garbage', () => {
  assert.equal(parseIsoDuration('PT1M5S'), 65);
  assert.equal(parseIsoDuration('PT45S'), 45);
  assert.equal(parseIsoDuration('PT1H'), 3600);
  assert.equal(parseIsoDuration('PT1H2M3S'), 3723);
  assert.equal(parseIsoDuration('nonsense'), 0);
  assert.equal(parseIsoDuration(''), 0);
});

test('fetchShortCandidates sends the expected requests and joins the results', async () => {
  const { urls, fetchImpl } = fakeFetch([() => json(searchBody), () => json(videosBody), () => json(channelsBody)]);
  const result = await fetchShortCandidates('SECRET', 'agent tools', {
    days: 7,
    regionCode: 'TR',
    relevanceLanguage: 'tr',
    fetchImpl,
    now,
  });

  assert.equal(urls.length, 3);
  const [search, videos, channels] = urls;
  assert.equal(search.origin + search.pathname, 'https://www.googleapis.com/youtube/v3/search');
  assert.equal(search.searchParams.get('part'), 'snippet');
  assert.equal(search.searchParams.get('type'), 'video');
  assert.equal(search.searchParams.get('videoDuration'), 'short');
  assert.equal(search.searchParams.get('order'), 'viewCount');
  assert.equal(search.searchParams.get('maxResults'), '25');
  assert.equal(search.searchParams.get('q'), 'agent tools');
  assert.equal(search.searchParams.get('publishedAfter'), '2026-12-16T12:00:00.000Z');
  assert.equal(search.searchParams.get('regionCode'), 'TR');
  assert.equal(search.searchParams.get('relevanceLanguage'), 'tr');
  assert.equal(search.searchParams.get('key'), 'SECRET');

  assert.equal(videos.pathname, '/youtube/v3/videos');
  assert.equal(videos.searchParams.get('part'), 'contentDetails,statistics');
  assert.equal(videos.searchParams.get('id'), 'v1,v2,v3');

  assert.equal(channels.pathname, '/youtube/v3/channels');
  assert.equal(channels.searchParams.get('part'), 'statistics');
  assert.equal(channels.searchParams.get('id'), 'c1,c2');

  assert.deepEqual(result, [
    {
      videoId: 'v1',
      title: 'One',
      channelId: 'c1',
      channelTitle: 'Chan 1',
      publishedAt: '2026-12-20T00:00:00Z',
      durationSec: 45,
      views: 12345,
      subscribers: 2500,
    },
    {
      videoId: 'v2',
      title: 'Two',
      channelId: 'c2',
      channelTitle: 'Chan 2',
      publishedAt: '2026-12-21T00:00:00Z',
      durationSec: 65,
      views: null,
      subscribers: null,
    },
  ]);
});

test('region and language params are omitted when not given', async () => {
  const { urls, fetchImpl } = fakeFetch([() => json({ items: [] })]);
  await fetchShortCandidates('k', 'x', { days: 1, fetchImpl, now });
  assert.equal(urls[0].searchParams.has('regionCode'), false);
  assert.equal(urls[0].searchParams.has('relevanceLanguage'), false);
});

test('an empty search makes exactly one call', async () => {
  const { urls, fetchImpl } = fakeFetch([() => json({ items: [] })]);
  assert.deepEqual(await fetchShortCandidates('k', 'x', { days: 7, fetchImpl, now }), []);
  assert.equal(urls.length, 1);
});

test('a 403 quotaExceeded response throws YouTubeQuotaError without leaking the key', async () => {
  const { fetchImpl } = fakeFetch([
    () => json({ error: { code: 403, message: 'quota', errors: [{ reason: 'quotaExceeded' }] } }, 403),
  ]);
  await assert.rejects(
    fetchShortCandidates('SECRET', 'x', { days: 7, fetchImpl, now }),
    (error: Error) => error instanceof YouTubeQuotaError && !error.message.includes('SECRET'),
  );
});

test('other http errors throw youtube_http_<status>', async () => {
  const { fetchImpl } = fakeFetch([() => json({ error: { message: 'bad' } }, 500)]);
  await assert.rejects(fetchShortCandidates('SECRET', 'x', { days: 7, fetchImpl, now }), {
    message: 'youtube_http_500',
  });
});

test('a 400 or a non-quota 403 accessNotConfigured throws YouTubeKeyError', async () => {
  const bad = fakeFetch([() => json({ error: { message: 'API key not valid', errors: [{ reason: 'badRequest' }] } }, 400)]);
  await assert.rejects(fetchShortCandidates('SECRET', 'x', { days: 7, fetchImpl: bad.fetchImpl, now }), (error: Error) => {
    return error instanceof YouTubeKeyError && error.message === 'youtube_key_invalid';
  });
  const off = fakeFetch([() => json({ error: { message: 'API has not been used', errors: [{ reason: 'accessNotConfigured' }] } }, 403)]);
  await assert.rejects(fetchShortCandidates('SECRET', 'x', { days: 7, fetchImpl: off.fetchImpl, now }), YouTubeKeyError);
});

test('a rejected fetch is rethrown as youtube_network', async () => {
  for (const error of [new TypeError('fetch failed'), new DOMException('timed out', 'TimeoutError')]) {
    const fetchImpl = (async () => {
      throw error;
    }) as typeof fetch;
    await assert.rejects(fetchShortCandidates('SECRET', 'x', { days: 7, fetchImpl, now }), { message: 'youtube_network' });
  }
});

const playlistBody = (ids: string[]) => ({
  items: ids.map((id, i) => ({ snippet: { title: `T ${id}` }, contentDetails: { videoId: id, videoPublishedAt: `2026-12-${String(22 - i).padStart(2, '0')}T00:00:00Z` } })),
});

test('fetchRecentShorts reads the uploads playlist and keeps Shorts up to 180 s, newest first', async () => {
  const { urls, fetchImpl } = fakeFetch([
    () => json(playlistBody(['n1', 'long', 'n2'])),
    () =>
      json({
        items: [
          { id: 'n1', contentDetails: { duration: 'PT2M59S' }, statistics: { viewCount: '100' } },
          { id: 'long', contentDetails: { duration: 'PT3M1S' }, statistics: { viewCount: '9' } },
          { id: 'n2', contentDetails: { duration: 'PT20S' }, statistics: {} },
        ],
      }),
  ]);
  const shorts = await fetchRecentShorts('SECRET', 'UUabc', { fetchImpl });
  assert.equal(urls[0].pathname, '/youtube/v3/playlistItems');
  assert.equal(urls[0].searchParams.get('playlistId'), 'UUabc');
  assert.equal(urls[0].searchParams.get('maxResults'), '50');
  assert.equal(urls[1].searchParams.get('id'), 'n1,long,n2');
  assert.deepEqual(shorts, [
    { videoId: 'n1', title: 'T n1', publishedAt: '2026-12-22T00:00:00Z', durationSec: 179, views: 100 },
    { videoId: 'n2', title: 'T n2', publishedAt: '2026-12-20T00:00:00Z', durationSec: 20, views: null },
  ]);
});

test('a missing uploads playlist (404) gives no Shorts instead of an error', async () => {
  const { fetchImpl } = fakeFetch([() => json({ error: { message: 'not found' } }, 404)]);
  assert.deepEqual(await fetchRecentShorts('k', 'UUgone', { fetchImpl }), []);
});

test('resolveChannel asks by handle or id and returns the uploads playlist', async () => {
  const body = { items: [{ id: 'UC123', snippet: { title: 'Chan', customUrl: '@chan' }, contentDetails: { relatedPlaylists: { uploads: 'UU123' } } }] };
  const byHandle = fakeFetch([() => json(body)]);
  assert.deepEqual(await resolveChannel('k', { kind: 'handle', value: '@chan' }, { fetchImpl: byHandle.fetchImpl }), {
    channelId: 'UC123',
    title: 'Chan',
    handle: '@chan',
    uploadsPlaylistId: 'UU123',
  });
  assert.equal(byHandle.urls[0].searchParams.get('forHandle'), '@chan');
  assert.equal(byHandle.urls[0].searchParams.get('part'), 'snippet,contentDetails');
  const byId = fakeFetch([() => json({ items: [] })]);
  assert.equal(await resolveChannel('k', { kind: 'id', value: 'UCnone' }, { fetchImpl: byId.fetchImpl }), null);
  assert.equal(byId.urls[0].searchParams.get('id'), 'UCnone');
});

test('fetchVideosByIds batches 50 ids a call', async () => {
  const ids = Array.from({ length: 51 }, (_, i) => `id${String(i).padStart(9, '0')}`);
  const item = (id: string) => ({ id, snippet: { title: id, channelTitle: 'C', channelId: 'UC', publishedAt: 'p' }, contentDetails: { duration: 'PT30S' }, statistics: { viewCount: '7' } });
  const { urls, fetchImpl } = fakeFetch([() => json({ items: ids.slice(0, 50).map(item) }), () => json({ items: ids.slice(50).map(item) })]);
  const map = await fetchVideosByIds('k', ids, { fetchImpl });
  assert.equal(urls.length, 2);
  assert.equal(urls[0].searchParams.get('id')!.split(',').length, 50);
  assert.equal(map.size, 51);
  assert.deepEqual(map.get(ids[0]), { videoId: ids[0], title: ids[0], channelId: 'UC', channelTitle: 'C', publishedAt: 'p', durationSec: 30, views: 7 });
  assert.equal((await fetchVideosByIds('k', [], { fetchImpl })).size, 0);
});

test('withUploads adds each channel\'s earlier Shorts views to its candidates', async () => {
  const { urls, fetchImpl } = fakeFetch([
    () => json({ items: [{ id: { videoId: 'hit' }, snippet: { title: 'Hit', channelId: 'c1', channelTitle: 'C1', publishedAt: '2026-12-21T00:00:00Z' } }] }),
    () => json({ items: [{ id: 'hit', contentDetails: { duration: 'PT30S' }, statistics: { viewCount: '9000' } }] }),
    () => json({ items: [{ id: 'c1', statistics: { subscriberCount: '10' }, contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] }),
    () =>
      json({
        items: [
          { snippet: { title: 'newer' }, contentDetails: { videoId: 'newer', videoPublishedAt: '2026-12-22T00:00:00Z' } },
          { snippet: { title: 'Hit' }, contentDetails: { videoId: 'hit', videoPublishedAt: '2026-12-21T00:00:00Z' } },
          { snippet: { title: 'old' }, contentDetails: { videoId: 'old', videoPublishedAt: '2026-12-01T00:00:00Z' } },
        ],
      }),
    () =>
      json({
        items: [
          { id: 'newer', contentDetails: { duration: 'PT10S' }, statistics: { viewCount: '5' } },
          { id: 'hit', contentDetails: { duration: 'PT30S' }, statistics: { viewCount: '9000' } },
          { id: 'old', contentDetails: { duration: 'PT10S' }, statistics: { viewCount: '300' } },
        ],
      }),
  ]);
  const [hit] = await fetchShortCandidates('k', 'q', { days: 7, fetchImpl, now, withUploads: true });
  assert.equal(urls[2].searchParams.get('part'), 'statistics,contentDetails');
  assert.deepEqual(hit.recentViews, [300]);
});

test('fetchChannelTitles reads snippets for up to 50 channels a call', async () => {
  const { urls, fetchImpl } = fakeFetch([() => json({ items: [{ id: 'UC1', snippet: { title: 'One' } }] })]);
  const titles = await fetchChannelTitles('k', ['UC1', 'UC2'], { fetchImpl });
  assert.equal(urls[0].searchParams.get('part'), 'snippet');
  assert.equal(urls[0].searchParams.get('id'), 'UC1,UC2');
  assert.deepEqual([...titles], [['UC1', 'One']]);
});
