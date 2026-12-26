import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SEED_BRANDS, SEED_PACKS } from '../src/data/seedData.ts';
import { isPostAngle } from '../src/utils/postAngles.ts';
import { sanitizePostedLinks, sanitizeTrendSource } from '../src/utils/posting.ts';
import { migrateLegacyPersona } from '../src/utils/castMigration.ts';
import { parseStoredQuality } from './packCritic.ts';
import type {
  BrandProfile,
  BrandProjectType,
  BrandSocialAccounts,
  BrandStoryPersona,
  BrandVisualKit,
  CarouselContent,
  CastMember,
  ContentPack,
  DailySuggestion,
  DailySuggestionSet,
  EpisodeSuggestion,
  FormatSelection,
  OutputLanguage,
  PackProduction,
  PlanEntry,
  DiscoverAlert,
  FollowedChannel,
  SavedItem,
  ShortAnalysis,
  PlatformTab,
  ProductionPath,
  QueueStatus,
  ReelsBlueprint,
  VisualWorld,
  XPost,
} from '../src/types/content.ts';

export const DEFAULT_DB_PATH = path.resolve(process.cwd(), 'data', 'queue.db');

export const VALID_QUEUE_STATUSES: ReadonlySet<QueueStatus> = new Set([
  'draft',
  'approved',
  'scheduled',
  'posted',
  'rejected',
]);

interface BrandRow {
  id: string;
  name: string;
  niche: string;
  target_audience: string;
  accent_color: string;
  output_language: string;
  voice_markdown: string;
  forbidden_words_json: string;
  example_posts_json: string;
  visual_kit_json: string;
  social_accounts_json: string;
  profile_ext_json?: string | null;
  updated_at: string;
  position: number;
}

interface PackRow {
  id: string;
  brand_id: string;
  title: string;
  source_type: string;
  source_input: string;
  source_audio_name: string | null;
  status: string;
  created_at: string;
  updated_at: string;
  scheduled_for: string | null;
  formats_json: string;
  x_post_json: string | null;
  carousel_json: string | null;
  reels_json: string | null;
  angle: string | null;
  quality_json: string | null;
  posted_at: string | null;
  posted_links_json: string | null;
  ai_imagery: number | null;
  trend_source_json: string | null;
  production_json: string | null;
}

interface BrandExtPayload {
  projectType?: BrandProjectType;
  defaultFormats?: FormatSelection;
  storyPersona?: BrandStoryPersona;
  cast?: CastMember[];
  productionPath?: ProductionPath;
  customMetadata?: Record<string, string>;
  visualWorld?: VisualWorld;
}

function serializeBrandExt(brand: BrandProfile): string {
  const ext: BrandExtPayload = {};
  if (brand.projectType) ext.projectType = brand.projectType;
  if (brand.defaultFormats) ext.defaultFormats = brand.defaultFormats;
  if (brand.storyPersona) ext.storyPersona = brand.storyPersona;
  if (brand.customMetadata && Object.keys(brand.customMetadata).length > 0) {
    ext.customMetadata = brand.customMetadata;
  }
  if (brand.cast && brand.cast.length > 0) ext.cast = brand.cast;
  if (brand.productionPath) ext.productionPath = brand.productionPath;
  if (brand.visualWorld) ext.visualWorld = brand.visualWorld;
  return JSON.stringify(migrateLegacyPersona(ext).ext);
}

function rowToBrand(row: BrandRow): BrandProfile {
  let ext: BrandExtPayload = {};
  if (row.profile_ext_json) {
    try {
      const parsed: unknown = JSON.parse(row.profile_ext_json);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) ext = parsed as BrandExtPayload;
    } catch {
      ext = {};
    }
  }
  return {
    id: row.id,
    name: row.name,
    niche: row.niche,
    targetAudience: row.target_audience,
    accentColor: row.accent_color,
    outputLanguage: (row.output_language === 'TR' ? 'TR' : 'EN') as OutputLanguage,
    ...(ext.projectType ? { projectType: ext.projectType } : {}),
    ...(ext.defaultFormats ? { defaultFormats: ext.defaultFormats } : {}),
    ...(ext.storyPersona ? { storyPersona: ext.storyPersona } : {}),
    ...(ext.cast ? { cast: ext.cast } : {}),
    ...(ext.productionPath ? { productionPath: ext.productionPath } : {}),
    ...(ext.customMetadata ? { customMetadata: ext.customMetadata } : {}),
    ...(ext.visualWorld ? { visualWorld: ext.visualWorld } : {}),
    voiceMarkdown: row.voice_markdown,
    forbiddenWords: JSON.parse(row.forbidden_words_json) as string[],
    examplePosts: JSON.parse(row.example_posts_json) as string[],
    visualKit: JSON.parse(row.visual_kit_json) as BrandVisualKit,
    socialAccounts: JSON.parse(row.social_accounts_json) as BrandSocialAccounts,
    updatedAt: row.updated_at,
  };
}

function rowToPack(row: PackRow): ContentPack {
  const pack: ContentPack = {
    id: row.id,
    brandId: row.brand_id,
    title: row.title,
    sourceType: row.source_type === 'audio' ? 'audio' : 'text',
    sourceInput: row.source_input,
    status: (VALID_QUEUE_STATUSES.has(row.status as QueueStatus)
      ? row.status
      : 'draft') as QueueStatus,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    formats: JSON.parse(row.formats_json) as FormatSelection,
  };

  if (row.source_audio_name) {
    pack.sourceAudioName = row.source_audio_name;
  }
  if (row.scheduled_for) {
    pack.scheduledFor = row.scheduled_for;
  }
  if (row.x_post_json) {
    pack.xPost = JSON.parse(row.x_post_json) as XPost;
  }
  if (row.carousel_json) {
    pack.carousel = JSON.parse(row.carousel_json) as CarouselContent;
  }
  if (isPostAngle(row.angle)) {
    pack.angle = row.angle;
  }
  if (row.quality_json) {
    const quality = parseStoredQuality(JSON.parse(row.quality_json));
    if (quality) pack.quality = quality;
  }
  if (row.reels_json) {
    pack.reels = JSON.parse(row.reels_json) as ReelsBlueprint;
  }
  if (row.posted_at) {
    pack.postedAt = row.posted_at;
  }
  const postedLinks = row.posted_links_json ? sanitizePostedLinks(JSON.parse(row.posted_links_json)) : undefined;
  if (postedLinks) {
    pack.postedLinks = postedLinks;
  }
  if (row.ai_imagery === 1) {
    pack.aiImagery = true;
  }
  const trendSource = row.trend_source_json ? sanitizeTrendSource(JSON.parse(row.trend_source_json)) : undefined;
  if (trendSource) {
    pack.trendSource = trendSource;
  }
  if (row.production_json) {
    pack.production = JSON.parse(row.production_json) as PackProduction;
  }

  return pack;
}

export interface BrandDb {
  readonly dbPath: string;
  getJournalMode(): string;
  checkpointWal(): void;
  backupTo(filePath: string): void;
  listBrands(): BrandProfile[];
  getBrand(brandId: string): BrandProfile | null;
  saveBrand(brand: BrandProfile): BrandProfile;
  deleteBrand(brandId: string): boolean;
  getActiveBrandId(): string | null;
  setActiveBrandId(brandId: string): void;
  listPacks(filters?: { brandId?: string; status?: QueueStatus }): ContentPack[];
  getPack(packId: string): ContentPack | null;
  savePack(pack: ContentPack): ContentPack;
  updatePackStatus(
    packId: string,
    status: QueueStatus,
    scheduledFor?: string,
  ): ContentPack | null;
  deletePack(packId: string): boolean;
  saveRenderArtifact(packId: string, kind: 'carousel' | 'reels', payload: unknown): void;
  getRenderArtifacts(packId: string): { carousel: unknown | null; reels: unknown | null };
  listAllRenderArtifacts(): Record<string, { carousel: unknown | null; reels: unknown | null }>;
  recordPublishLog(entry: {
    packId: string;
    mode: string;
    scheduledFor: string;
    remotePostId?: string;
    response: unknown;
  }): void;
  listPublishLogs(packId: string): Array<{
    id: number;
    packId: string;
    mode: string;
    scheduledFor: string;
    remotePostId: string | null;
    response: unknown;
    createdAt: string;
  }>;
  saveRemotePost(row: RemotePostInput): void;
  listRemotePosts(packId?: string): RemotePost[];
  getUploadedMediaUrl(sha256: string): string | null;
  saveUploadedMediaUrl(sha256: string, url: string): void;
  saveEpisodeSuggestions(brandId: string, suggestions: EpisodeSuggestion[], inputKey: string, createdAt?: string): string;
  getEpisodeSuggestions(brandId: string): { createdAt: string; suggestions: EpisodeSuggestion[]; inputKey: string } | null;
  listPlanEntries(filters?: { brandId?: string }): PlanEntry[];
  getPlanEntry(id: string): PlanEntry | null;
  savePlanEntry(entry: PlanEntry): PlanEntry;
  deletePlanEntry(id: string): boolean;
  getNotificationReads(): string[];
  addNotificationReads(keys: string[]): string[];
  getMetaValue(key: string): string | null;
  setMetaValue(key: string, value: string): void;
  listFollowedChannels(brandId?: string): FollowedChannel[];
  saveFollowedChannel(channel: FollowedChannel): FollowedChannel;
  deleteFollowedChannel(brandId: string, channelId: string): boolean;
  updateChannelTitle(channelId: string, title: string): void;
  listDiscoverAlerts(): DiscoverAlert[];
  saveDiscoverAlert(alert: DiscoverAlert): void;
  purgeDiscoverAlerts(foundBeforeIso: string): number;
  listSavedItems(brandId?: string): SavedItem[];
  getSavedItem(id: string): SavedItem | null;
  saveSavedItem(item: SavedItem): SavedItem;
  deleteSavedItem(id: string): boolean;
  getYoutubeCache(key: string, day: string): unknown | null;
  setYoutubeCache(key: string, day: string, payload: unknown): void;
  purgeYoutubeCache(today: string): number;
  insertDailySuggestions(set: DailySuggestionSet): boolean;
  getDailySuggestions(brandId: string, day: string): DailySuggestionSet | null;
  updateDailySuggestionItems(brandId: string, day: string, items: DailySuggestion[]): void;
  purgeDailySuggestions(beforeDay: string): number;
  resetDemoData(): { brands: BrandProfile[]; packs: ContentPack[] };
  close(): void;
}

type PlanEntryRow = {
  id: string;
  brand_id: string;
  platform: string;
  status: string;
  planned_for: string | null;
  posted_at: string | null;
  title: string;
  note: string;
  link: string | null;
  source: string;
  created_at: string;
  updated_at: string;
};

const rowToEntry = (r: PlanEntryRow): PlanEntry => ({
  id: r.id,
  brandId: r.brand_id,
  platform: r.platform as PlanEntry['platform'],
  status: r.status as PlanEntry['status'],
  ...(r.planned_for ? { plannedFor: r.planned_for } : {}),
  ...(r.posted_at ? { postedAt: r.posted_at } : {}),
  title: r.title,
  note: r.note,
  ...(r.link ? { link: r.link } : {}),
  source: r.source as PlanEntry['source'],
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const MAX_READ_KEYS = 500;

type ChannelRow = { brand_id: string; channel_id: string; title: string; handle: string | null; uploads_playlist_id: string; added_at: string };
const rowToChannel = (r: ChannelRow): FollowedChannel => ({
  brandId: r.brand_id,
  channelId: r.channel_id,
  title: r.title,
  ...(r.handle ? { handle: r.handle } : {}),
  uploadsPlaylistId: r.uploads_playlist_id,
  addedAt: r.added_at,
});

type AlertRow = { brand_id: string; video_id: string; channel_id: string; channel_title: string; title: string; views: number | null; earlier_max: number; published_at: string; found_at: string };
const rowToAlert = (r: AlertRow): DiscoverAlert => ({
  brandId: r.brand_id,
  videoId: r.video_id,
  channelId: r.channel_id,
  channelTitle: r.channel_title,
  title: r.title,
  views: r.views === null ? null : Number(r.views),
  earlierMax: Number(r.earlier_max),
  publishedAt: r.published_at,
  foundAt: r.found_at,
});

type SavedRow = { id: string; brand_id: string; url: string; platform: string; video_id: string | null; label: string; note: string; analysis_json: string | null; created_at: string };
function rowToSaved(r: SavedRow): SavedItem {
  let analysis: ShortAnalysis | undefined;
  try {
    analysis = r.analysis_json ? (JSON.parse(r.analysis_json) as ShortAnalysis) : undefined;
  } catch {
    analysis = undefined;
  }
  return {
    id: r.id,
    brandId: r.brand_id,
    url: r.url,
    platform: r.platform as SavedItem['platform'],
    ...(r.video_id ? { videoId: r.video_id } : {}),
    label: r.label,
    note: r.note,
    ...(analysis ? { analysis } : {}),
    createdAt: r.created_at,
  };
}

const BRAND_SCOPED_DISCOVER_TABLES = ['followed_channels', 'discover_alerts', 'saved_items', 'daily_suggestions'];

export type RemotePostStatus = 'scheduled' | 'published' | 'failed' | 'cancelled';

// One provider post per pack target; the provider holds the schedule, Squadpost mirrors its outcome.
export interface RemotePost {
  packId: string;
  target: PlatformTab;
  remoteId: string;
  status: RemotePostStatus;
  scheduledFor: string;
  postUrl: string | null;
  error: string | null;
  updatedAt: string;
}

export type RemotePostInput = Omit<RemotePost, 'postUrl' | 'error' | 'updatedAt'> & {
  postUrl?: string | null;
  error?: string | null;
};

export function createBrandDb(dbPath: string = DEFAULT_DB_PATH): BrandDb {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);

  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = NORMAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS brands (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      niche TEXT NOT NULL,
      target_audience TEXT NOT NULL,
      accent_color TEXT NOT NULL,
      output_language TEXT NOT NULL,
      voice_markdown TEXT NOT NULL,
      forbidden_words_json TEXT NOT NULL,
      example_posts_json TEXT NOT NULL,
      visual_kit_json TEXT NOT NULL,
      social_accounts_json TEXT NOT NULL,
      profile_ext_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS packs (
      id TEXT PRIMARY KEY,
      brand_id TEXT NOT NULL,
      title TEXT NOT NULL,
      source_type TEXT NOT NULL,
      source_input TEXT NOT NULL,
      source_audio_name TEXT,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      scheduled_for TEXT,
      formats_json TEXT NOT NULL,
      x_post_json TEXT,
      carousel_json TEXT,
      reels_json TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_packs_brand_id ON packs(brand_id);
    CREATE INDEX IF NOT EXISTS idx_packs_status ON packs(status);
    CREATE INDEX IF NOT EXISTS idx_packs_created_at ON packs(created_at DESC);

    CREATE TABLE IF NOT EXISTS workspace_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS render_artifacts (
      pack_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (pack_id, kind)
    );

    CREATE TABLE IF NOT EXISTS publish_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pack_id TEXT NOT NULL,
      mode TEXT NOT NULL,
      scheduled_for TEXT NOT NULL,
      remote_post_id TEXT,
      response_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_publish_logs_pack_id ON publish_logs(pack_id);

    CREATE TABLE IF NOT EXISTS remote_posts (
      pack_id TEXT NOT NULL,
      target TEXT NOT NULL,
      remote_id TEXT NOT NULL,
      status TEXT NOT NULL,
      scheduled_for TEXT NOT NULL,
      post_url TEXT,
      error TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (pack_id, target)
    );

    CREATE TABLE IF NOT EXISTS uploaded_media (
      sha256 TEXT PRIMARY KEY,
      url TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS episode_suggestions (
      brand_id TEXT NOT NULL PRIMARY KEY,
      created_at TEXT NOT NULL,
      suggestions_json TEXT NOT NULL,
      input_key TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS plan_entries (
      id TEXT PRIMARY KEY,
      brand_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      status TEXT NOT NULL,
      planned_for TEXT,
      posted_at TEXT,
      title TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      link TEXT,
      source TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_plan_entries_brand_id ON plan_entries(brand_id);

    CREATE TABLE IF NOT EXISTS followed_channels (
      brand_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      title TEXT NOT NULL,
      handle TEXT,
      uploads_playlist_id TEXT NOT NULL,
      added_at TEXT NOT NULL,
      PRIMARY KEY (brand_id, channel_id)
    );

    CREATE TABLE IF NOT EXISTS discover_alerts (
      brand_id TEXT NOT NULL,
      video_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      channel_title TEXT NOT NULL,
      title TEXT NOT NULL,
      views INTEGER,
      earlier_max INTEGER NOT NULL,
      published_at TEXT NOT NULL,
      found_at TEXT NOT NULL,
      PRIMARY KEY (brand_id, video_id)
    );

    CREATE TABLE IF NOT EXISTS saved_items (
      id TEXT PRIMARY KEY,
      brand_id TEXT NOT NULL,
      url TEXT NOT NULL,
      platform TEXT NOT NULL,
      video_id TEXT,
      label TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      analysis_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS youtube_cache (
      key TEXT PRIMARY KEY,
      day TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daily_suggestions (
      brand_id TEXT NOT NULL,
      day TEXT NOT NULL,
      created_at TEXT NOT NULL,
      items_json TEXT NOT NULL,
      PRIMARY KEY (brand_id, day)
    );
  `);

  // Safe auto-migration for existing SQLite databases created before profile_ext_json
  const brandColumns = db.prepare('PRAGMA table_info(brands);').all() as Array<{ name: string }>;
  if (!brandColumns.some((col) => col.name === 'profile_ext_json')) {
    db.exec("ALTER TABLE brands ADD COLUMN profile_ext_json TEXT NOT NULL DEFAULT '{}';");
  }

  const packColumns = db.prepare('PRAGMA table_info(packs);').all() as Array<{ name: string }>;
  if (!packColumns.some((col) => col.name === 'angle')) {
    db.exec('ALTER TABLE packs ADD COLUMN angle TEXT;');
  }
  if (!packColumns.some((col) => col.name === 'quality_json')) {
    db.exec('ALTER TABLE packs ADD COLUMN quality_json TEXT;');
  }
  if (!packColumns.some((col) => col.name === 'posted_at')) {
    db.exec('ALTER TABLE packs ADD COLUMN posted_at TEXT;');
  }
  if (!packColumns.some((col) => col.name === 'posted_links_json')) {
    db.exec('ALTER TABLE packs ADD COLUMN posted_links_json TEXT;');
  }
  if (!packColumns.some((col) => col.name === 'ai_imagery')) {
    db.exec('ALTER TABLE packs ADD COLUMN ai_imagery INTEGER;');
  }
  if (!packColumns.some((col) => col.name === 'trend_source_json')) {
    db.exec('ALTER TABLE packs ADD COLUMN trend_source_json TEXT;');
  }
  if (!packColumns.some((col) => col.name === 'production_json')) {
    db.exec('ALTER TABLE packs ADD COLUMN production_json TEXT;');
  }

  function runInTransaction<T>(fn: () => T): T {
    db.exec('BEGIN');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  const legacyBrandRows = db.prepare('SELECT id, profile_ext_json FROM brands').all() as Array<{
    id: string;
    profile_ext_json: string;
  }>;
  const updateBrandExtStmt = db.prepare('UPDATE brands SET profile_ext_json = ? WHERE id = ?');
  runInTransaction(() => {
    for (const row of legacyBrandRows) {
      try {
        const parsed: unknown = JSON.parse(row.profile_ext_json);
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) continue;
        const { ext, changed } = migrateLegacyPersona(parsed as BrandExtPayload);
        if (changed) updateBrandExtStmt.run(JSON.stringify(ext), row.id);
      } catch {
        continue;
      }
    }
  });

  const upsertBrandStmt = db.prepare(`
    INSERT INTO brands (
      id, name, niche, target_audience, accent_color, output_language,
      voice_markdown, forbidden_words_json, example_posts_json,
      visual_kit_json, social_accounts_json, profile_ext_json, updated_at, position
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      niche = excluded.niche,
      target_audience = excluded.target_audience,
      accent_color = excluded.accent_color,
      output_language = excluded.output_language,
      voice_markdown = excluded.voice_markdown,
      forbidden_words_json = excluded.forbidden_words_json,
      example_posts_json = excluded.example_posts_json,
      visual_kit_json = excluded.visual_kit_json,
      social_accounts_json = excluded.social_accounts_json,
      profile_ext_json = excluded.profile_ext_json,
      updated_at = excluded.updated_at
  `);

  // status, scheduled_for and posted_at change only through updatePackStatus: a debounced content
  // save sent before an approve/schedule/post click must not revert them.
  const upsertPackStmt = db.prepare(`
    INSERT INTO packs (
      id, brand_id, title, source_type, source_input, source_audio_name,
      status, created_at, updated_at, scheduled_for,
      formats_json, x_post_json, carousel_json, reels_json, angle, quality_json,
      posted_at, posted_links_json, ai_imagery, trend_source_json, production_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      brand_id = excluded.brand_id,
      title = excluded.title,
      source_type = excluded.source_type,
      source_input = excluded.source_input,
      source_audio_name = excluded.source_audio_name,
      updated_at = excluded.updated_at,
      formats_json = excluded.formats_json,
      x_post_json = excluded.x_post_json,
      carousel_json = excluded.carousel_json,
      reels_json = excluded.reels_json,
      angle = excluded.angle,
      quality_json = excluded.quality_json,
      posted_links_json = excluded.posted_links_json,
      ai_imagery = excluded.ai_imagery,
      trend_source_json = excluded.trend_source_json,
      production_json = excluded.production_json
  `);

  const getMetaStmt = db.prepare('SELECT value FROM workspace_meta WHERE key = ?');
  const setMetaStmt = db.prepare(`
    INSERT INTO workspace_meta (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `);

  function insertSeedData() {
    SEED_BRANDS.forEach((brand, index) => {
      upsertBrandStmt.run(
        brand.id,
        brand.name,
        brand.niche,
        brand.targetAudience,
        brand.accentColor,
        brand.outputLanguage,
        brand.voiceMarkdown,
        JSON.stringify(brand.forbiddenWords),
        JSON.stringify(brand.examplePosts),
        JSON.stringify(brand.visualKit),
        JSON.stringify(brand.socialAccounts),
        serializeBrandExt(brand),
        brand.updatedAt,
        index,
      );
    });

    SEED_PACKS.forEach((pack) => {
      upsertPackStmt.run(
        pack.id,
        pack.brandId,
        pack.title,
        pack.sourceType,
        pack.sourceInput,
        pack.sourceAudioName ?? null,
        pack.status,
        pack.createdAt,
        pack.updatedAt,
        pack.scheduledFor ?? null,
        JSON.stringify(pack.formats),
        pack.xPost ? JSON.stringify(pack.xPost) : null,
        pack.carousel ? JSON.stringify(pack.carousel) : null,
        pack.reels ? JSON.stringify(pack.reels) : null,
        isPostAngle(pack.angle) ? pack.angle : null,
        null,
        null,
        null,
        null,
        null,
      );
    });

    if (SEED_BRANDS[0]) {
      setMetaStmt.run('activeBrandId', SEED_BRANDS[0].id);
    }
    setMetaStmt.run('seeded', '1');
  }

  // Seed initial demo data only once on a brand-new database
  const seededRow = getMetaStmt.get('seeded') as { value: string } | undefined;
  if (!seededRow) {
    const countRow = db.prepare('SELECT COUNT(*) AS count FROM brands').get() as {
      count: number;
    };
    if (countRow.count === 0) {
      runInTransaction(() => {
        insertSeedData();
      });
    } else {
      setMetaStmt.run('seeded', '1');
    }
  }

  return {
    dbPath,

    getJournalMode(): string {
      const row = db.prepare('PRAGMA journal_mode;').get() as
        | { journal_mode: string }
        | undefined;
      return row?.journal_mode ?? 'unknown';
    },

    checkpointWal(): void {
      if (dbPath !== ':memory:') {
        db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      }
    },

    backupTo(filePath: string): void {
      db.prepare('VACUUM INTO ?').run(filePath);
    },

    listBrands(): BrandProfile[] {
      const rows = db
        .prepare('SELECT * FROM brands ORDER BY position ASC, updated_at ASC')
        .all() as unknown as BrandRow[];
      return rows.map(rowToBrand);
    },

    getBrand(brandId: string): BrandProfile | null {
      const row = db
        .prepare('SELECT * FROM brands WHERE id = ?')
        .get(brandId) as unknown as BrandRow | undefined;
      return row ? rowToBrand(row) : null;
    },

    saveBrand(brand: BrandProfile): BrandProfile {
      const updated: BrandProfile = {
        ...brand,
        updatedAt: new Date().toISOString(),
      };
      const maxPosRow = db
        .prepare('SELECT COALESCE(MAX(position), -1) AS maxPos FROM brands')
        .get() as { maxPos: number };
      const nextPosition = Number(maxPosRow.maxPos) + 1;

      upsertBrandStmt.run(
        updated.id,
        updated.name,
        updated.niche,
        updated.targetAudience,
        updated.accentColor,
        updated.outputLanguage,
        updated.voiceMarkdown,
        JSON.stringify(updated.forbiddenWords),
        JSON.stringify(updated.examplePosts),
        JSON.stringify(updated.visualKit),
        JSON.stringify(updated.socialAccounts),
        serializeBrandExt(updated),
        updated.updatedAt,
        nextPosition,
      );
      return updated;
    },

    deleteBrand(brandId: string): boolean {
      return runInTransaction(() => {
        const packRows = db
          .prepare('SELECT id FROM packs WHERE brand_id = ?')
          .all(brandId) as Array<{ id: string }>;
        for (const row of packRows) {
          db.prepare('DELETE FROM render_artifacts WHERE pack_id = ?').run(row.id);
          db.prepare('DELETE FROM publish_logs WHERE pack_id = ?').run(row.id);
          db.prepare('DELETE FROM remote_posts WHERE pack_id = ?').run(row.id);
        }
        db.prepare('DELETE FROM packs WHERE brand_id = ?').run(brandId);
        db.prepare('DELETE FROM episode_suggestions WHERE brand_id = ?').run(brandId);
        db.prepare('DELETE FROM plan_entries WHERE brand_id = ?').run(brandId);
        for (const table of BRAND_SCOPED_DISCOVER_TABLES) db.prepare(`DELETE FROM ${table} WHERE brand_id = ?`).run(brandId);
        const result = db.prepare('DELETE FROM brands WHERE id = ?').run(brandId);
        return Number(result.changes) > 0;
      });
    },

    getActiveBrandId(): string | null {
      const row = getMetaStmt.get('activeBrandId') as { value: string } | undefined;
      return row?.value ?? null;
    },

    setActiveBrandId(brandId: string): void {
      setMetaStmt.run('activeBrandId', brandId);
    },

    listPacks(filters?: { brandId?: string; status?: QueueStatus }): ContentPack[] {
      const conditions: string[] = [];
      const params: string[] = [];

      if (filters?.brandId) {
        conditions.push('brand_id = ?');
        params.push(filters.brandId);
      }
      if (filters?.status && VALID_QUEUE_STATUSES.has(filters.status)) {
        conditions.push('status = ?');
        params.push(filters.status);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = db
        .prepare(`SELECT * FROM packs ${whereClause} ORDER BY created_at DESC, rowid DESC`)
        .all(...params) as unknown as PackRow[];
      return rows.map(rowToPack);
    },

    getPack(packId: string): ContentPack | null {
      const row = db
        .prepare('SELECT * FROM packs WHERE id = ?')
        .get(packId) as unknown as PackRow | undefined;
      return row ? rowToPack(row) : null;
    },

    savePack(pack: ContentPack): ContentPack {
      const now = new Date().toISOString();
      const { angle: rawAngle, quality: rawQuality, postedLinks: rawLinks, postedAt: _postedAt, trendSource: rawTrend, production: rawProduction, ...rest } = pack;
      const quality = parseStoredQuality(rawQuality);
      // Links missing from a save are kept (the server may have filled them from the posting service);
      // an emptied field ('') removes its link.
      const stored = this.getPack(pack.id);
      const postedLinks = sanitizePostedLinks({ ...stored?.postedLinks, ...(rawLinks ?? {}) });
      const trendSource = rawTrend === undefined ? stored?.trendSource : sanitizeTrendSource(rawTrend);
      const production =
        typeof rawProduction === 'object' && rawProduction !== null && !Array.isArray(rawProduction)
          ? rawProduction
          : stored?.production;
      const updated: ContentPack = {
        ...rest,
        ...(isPostAngle(rawAngle) ? { angle: rawAngle } : {}),
        ...(quality ? { quality } : {}),
        ...(postedLinks ? { postedLinks } : {}),
        ...(trendSource ? { trendSource } : {}),
        ...(production ? { production } : {}),
        createdAt: pack.createdAt || now,
        updatedAt: now,
      };

      upsertPackStmt.run(
        updated.id,
        updated.brandId,
        updated.title,
        updated.sourceType,
        updated.sourceInput,
        updated.sourceAudioName ?? null,
        updated.status,
        updated.createdAt,
        updated.updatedAt,
        updated.scheduledFor ?? null,
        JSON.stringify(updated.formats),
        updated.xPost ? JSON.stringify(updated.xPost) : null,
        updated.carousel ? JSON.stringify(updated.carousel) : null,
        updated.reels ? JSON.stringify(updated.reels) : null,
        updated.angle ?? null,
        updated.quality ? JSON.stringify(updated.quality) : null,
        // Only a newly inserted pack takes posted_at here; existing rows keep theirs (see the upsert).
        updated.status === 'posted' ? now : null,
        updated.postedLinks ? JSON.stringify(updated.postedLinks) : null,
        updated.aiImagery ? 1 : null,
        updated.trendSource ? JSON.stringify(updated.trendSource) : null,
        updated.production ? JSON.stringify(updated.production) : null,
      );
      return this.getPack(updated.id) ?? updated;
    },

    updatePackStatus(
      packId: string,
      status: QueueStatus,
      scheduledFor?: string,
    ): ContentPack | null {
      const existing = this.getPack(packId);
      if (!existing) return null;

      const updatedAt = new Date().toISOString();
      // Only scheduled and posted packs have a publish day; a stale date would put a later post on the old day.
      const nextScheduledFor =
        status === 'scheduled' || status === 'posted' ? (scheduledFor ?? existing.scheduledFor) : undefined;
      const postedAt = status === 'posted' ? (existing.postedAt ?? updatedAt) : undefined;

      db.prepare(
        'UPDATE packs SET status = ?, scheduled_for = ?, posted_at = ?, updated_at = ? WHERE id = ?',
      ).run(status, nextScheduledFor ?? null, postedAt ?? null, updatedAt, packId);

      return {
        ...existing,
        status,
        scheduledFor: nextScheduledFor,
        postedAt,
        updatedAt,
      };
    },

    deletePack(packId: string): boolean {
      return runInTransaction(() => {
        db.prepare('DELETE FROM render_artifacts WHERE pack_id = ?').run(packId);
        db.prepare('DELETE FROM publish_logs WHERE pack_id = ?').run(packId);
        db.prepare('DELETE FROM remote_posts WHERE pack_id = ?').run(packId);
        const result = db.prepare('DELETE FROM packs WHERE id = ?').run(packId);
        return Number(result.changes) > 0;
      });
    },

    saveRenderArtifact(packId: string, kind: 'carousel' | 'reels', payload: unknown): void {
      db.prepare(`
        INSERT INTO render_artifacts (pack_id, kind, payload_json, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(pack_id, kind) DO UPDATE SET
          payload_json = excluded.payload_json,
          updated_at = excluded.updated_at
      `).run(packId, kind, JSON.stringify(payload), new Date().toISOString());
    },

    getRenderArtifacts(packId: string): { carousel: unknown | null; reels: unknown | null } {
      const rows = db
        .prepare('SELECT kind, payload_json FROM render_artifacts WHERE pack_id = ?')
        .all(packId) as Array<{ kind: string; payload_json: string }>;
      let carousel: unknown | null = null;
      let reels: unknown | null = null;
      for (const row of rows) {
        if (row.kind === 'carousel') carousel = JSON.parse(row.payload_json);
        if (row.kind === 'reels') reels = JSON.parse(row.payload_json);
      }
      return { carousel, reels };
    },

    listAllRenderArtifacts(): Record<string, { carousel: unknown | null; reels: unknown | null }> {
      const rows = db
        .prepare('SELECT pack_id, kind, payload_json FROM render_artifacts')
        .all() as Array<{ pack_id: string; kind: string; payload_json: string }>;
      const map: Record<string, { carousel: unknown | null; reels: unknown | null }> = {};
      for (const row of rows) {
        if (!map[row.pack_id]) {
          map[row.pack_id] = { carousel: null, reels: null };
        }
        if (row.kind === 'carousel') map[row.pack_id].carousel = JSON.parse(row.payload_json);
        if (row.kind === 'reels') map[row.pack_id].reels = JSON.parse(row.payload_json);
      }
      return map;
    },

    recordPublishLog(entry: {
      packId: string;
      mode: string;
      scheduledFor: string;
      remotePostId?: string;
      response: unknown;
    }): void {
      db.prepare(`
        INSERT INTO publish_logs (pack_id, mode, scheduled_for, remote_post_id, response_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        entry.packId,
        entry.mode,
        entry.scheduledFor,
        entry.remotePostId ?? null,
        JSON.stringify(entry.response),
        new Date().toISOString(),
      );
    },

    listPublishLogs(packId: string) {
      const rows = db
        .prepare(
          'SELECT id, pack_id, mode, scheduled_for, remote_post_id, response_json, created_at FROM publish_logs WHERE pack_id = ? ORDER BY id DESC',
        )
        .all(packId) as Array<{
        id: number;
        pack_id: string;
        mode: string;
        scheduled_for: string;
        remote_post_id: string | null;
        response_json: string;
        created_at: string;
      }>;
      return rows.map((row) => ({
        id: row.id,
        packId: row.pack_id,
        mode: row.mode,
        scheduledFor: row.scheduled_for,
        remotePostId: row.remote_post_id,
        response: JSON.parse(row.response_json),
        createdAt: row.created_at,
      }));
    },

    saveRemotePost(row: RemotePostInput): void {
      db.prepare(`
        INSERT INTO remote_posts (pack_id, target, remote_id, status, scheduled_for, post_url, error, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(pack_id, target) DO UPDATE SET
          remote_id = excluded.remote_id,
          status = excluded.status,
          scheduled_for = excluded.scheduled_for,
          post_url = excluded.post_url,
          error = excluded.error,
          updated_at = excluded.updated_at
      `).run(
        row.packId,
        row.target,
        row.remoteId,
        row.status,
        row.scheduledFor,
        row.postUrl ?? null,
        row.error ?? null,
        new Date().toISOString(),
      );
    },

    listRemotePosts(packId?: string): RemotePost[] {
      const select =
        'SELECT pack_id, target, remote_id, status, scheduled_for, post_url, error, updated_at FROM remote_posts';
      const rows = (packId
        ? db.prepare(`${select} WHERE pack_id = ? ORDER BY target`).all(packId)
        : db.prepare(`${select} ORDER BY pack_id, target`).all()) as Array<{
        pack_id: string;
        target: PlatformTab;
        remote_id: string;
        status: RemotePostStatus;
        scheduled_for: string;
        post_url: string | null;
        error: string | null;
        updated_at: string;
      }>;
      return rows.map((row) => ({
        packId: row.pack_id,
        target: row.target,
        remoteId: row.remote_id,
        status: row.status,
        scheduledFor: row.scheduled_for,
        postUrl: row.post_url,
        error: row.error,
        updatedAt: row.updated_at,
      }));
    },

    getUploadedMediaUrl(sha256: string): string | null {
      const row = db.prepare('SELECT url FROM uploaded_media WHERE sha256 = ?').get(sha256) as { url: string } | undefined;
      return row?.url ?? null;
    },

    saveUploadedMediaUrl(sha256: string, url: string): void {
      db.prepare(
        'INSERT INTO uploaded_media (sha256, url, created_at) VALUES (?, ?, ?) ON CONFLICT(sha256) DO UPDATE SET url = excluded.url',
      ).run(sha256, url, new Date().toISOString());
    },

    saveEpisodeSuggestions(brandId: string, suggestions: EpisodeSuggestion[], inputKey: string, createdAt = new Date().toISOString()): string {
      db.prepare(
        'INSERT INTO episode_suggestions (brand_id, created_at, suggestions_json, input_key) VALUES (?, ?, ?, ?) ON CONFLICT(brand_id) DO UPDATE SET created_at = excluded.created_at, suggestions_json = excluded.suggestions_json, input_key = excluded.input_key',
      ).run(brandId, createdAt, JSON.stringify(suggestions), inputKey);
      return createdAt;
    },

    getEpisodeSuggestions(brandId: string): { createdAt: string; suggestions: EpisodeSuggestion[]; inputKey: string } | null {
      const row = db
        .prepare('SELECT created_at, suggestions_json, input_key FROM episode_suggestions WHERE brand_id = ?')
        .get(brandId) as { created_at: string; suggestions_json: string; input_key: string } | undefined;
      if (!row) return null;
      try {
        const suggestions = JSON.parse(row.suggestions_json);
        return Array.isArray(suggestions) ? { createdAt: row.created_at, suggestions, inputKey: row.input_key } : null;
      } catch {
        return null;
      }
    },

    listPlanEntries(filters?: { brandId?: string }): PlanEntry[] {
      const order = 'ORDER BY COALESCE(planned_for, posted_at) DESC';
      const rows = (
        filters?.brandId
          ? db.prepare(`SELECT * FROM plan_entries WHERE brand_id = ? ${order}`).all(filters.brandId)
          : db.prepare(`SELECT * FROM plan_entries ${order}`).all()
      ) as PlanEntryRow[];
      return rows.map(rowToEntry);
    },

    getPlanEntry(id: string): PlanEntry | null {
      const row = db.prepare('SELECT * FROM plan_entries WHERE id = ?').get(id) as PlanEntryRow | undefined;
      return row ? rowToEntry(row) : null;
    },

    savePlanEntry(e: PlanEntry): PlanEntry {
      db.prepare(
        `INSERT INTO plan_entries (id, brand_id, platform, status, planned_for, posted_at, title, note, link, source, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET brand_id = excluded.brand_id, platform = excluded.platform, status = excluded.status,
          planned_for = excluded.planned_for, posted_at = excluded.posted_at, title = excluded.title, note = excluded.note,
          link = excluded.link, source = excluded.source, updated_at = excluded.updated_at`,
      ).run(
        e.id,
        e.brandId,
        e.platform,
        e.status,
        e.plannedFor ?? null,
        e.postedAt ?? null,
        e.title,
        e.note,
        e.link ?? null,
        e.source,
        e.createdAt,
        e.updatedAt,
      );
      return e;
    },

    deletePlanEntry(id: string): boolean {
      return Number(db.prepare('DELETE FROM plan_entries WHERE id = ?').run(id).changes) > 0;
    },

    getNotificationReads(): string[] {
      const row = getMetaStmt.get('notification_reads') as { value: string } | undefined;
      try {
        const parsed: unknown = row ? JSON.parse(row.value) : [];
        return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : [];
      } catch {
        return [];
      }
    },

    addNotificationReads(keys: string[]): string[] {
      const merged = [...this.getNotificationReads().filter((k) => !keys.includes(k)), ...keys].slice(-MAX_READ_KEYS);
      setMetaStmt.run('notification_reads', JSON.stringify(merged));
      return merged;
    },

    getMetaValue(key: string): string | null {
      return (getMetaStmt.get(key) as { value: string } | undefined)?.value ?? null;
    },

    setMetaValue(key: string, value: string): void {
      setMetaStmt.run(key, value);
    },

    listFollowedChannels(brandId?: string): FollowedChannel[] {
      const rows = (
        brandId
          ? db.prepare('SELECT * FROM followed_channels WHERE brand_id = ? ORDER BY added_at').all(brandId)
          : db.prepare('SELECT * FROM followed_channels ORDER BY added_at').all()
      ) as ChannelRow[];
      return rows.map(rowToChannel);
    },

    saveFollowedChannel(c: FollowedChannel): FollowedChannel {
      db.prepare(
        `INSERT INTO followed_channels (brand_id, channel_id, title, handle, uploads_playlist_id, added_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(brand_id, channel_id) DO UPDATE SET title = excluded.title, handle = excluded.handle, uploads_playlist_id = excluded.uploads_playlist_id`,
      ).run(c.brandId, c.channelId, c.title, c.handle ?? null, c.uploadsPlaylistId, c.addedAt);
      return c;
    },

    deleteFollowedChannel(brandId: string, channelId: string): boolean {
      return Number(db.prepare('DELETE FROM followed_channels WHERE brand_id = ? AND channel_id = ?').run(brandId, channelId).changes) > 0;
    },

    updateChannelTitle(channelId: string, title: string): void {
      db.prepare('UPDATE followed_channels SET title = ? WHERE channel_id = ?').run(title, channelId);
    },

    listDiscoverAlerts(): DiscoverAlert[] {
      return (db.prepare('SELECT * FROM discover_alerts ORDER BY found_at DESC').all() as AlertRow[]).map(rowToAlert);
    },

    saveDiscoverAlert(a: DiscoverAlert): void {
      db.prepare(
        `INSERT OR IGNORE INTO discover_alerts (brand_id, video_id, channel_id, channel_title, title, views, earlier_max, published_at, found_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(a.brandId, a.videoId, a.channelId, a.channelTitle, a.title, a.views, a.earlierMax, a.publishedAt, a.foundAt);
    },

    purgeDiscoverAlerts(foundBeforeIso: string): number {
      return Number(db.prepare('DELETE FROM discover_alerts WHERE found_at < ?').run(foundBeforeIso).changes);
    },

    listSavedItems(brandId?: string): SavedItem[] {
      const rows = (
        brandId
          ? db.prepare('SELECT * FROM saved_items WHERE brand_id = ? ORDER BY created_at DESC').all(brandId)
          : db.prepare('SELECT * FROM saved_items ORDER BY created_at DESC').all()
      ) as SavedRow[];
      return rows.map(rowToSaved);
    },

    getSavedItem(id: string): SavedItem | null {
      const row = db.prepare('SELECT * FROM saved_items WHERE id = ?').get(id) as SavedRow | undefined;
      return row ? rowToSaved(row) : null;
    },

    saveSavedItem(i: SavedItem): SavedItem {
      db.prepare(
        `INSERT INTO saved_items (id, brand_id, url, platform, video_id, label, note, analysis_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET label = excluded.label, note = excluded.note, analysis_json = excluded.analysis_json`,
      ).run(i.id, i.brandId, i.url, i.platform, i.videoId ?? null, i.label, i.note, i.analysis ? JSON.stringify(i.analysis) : null, i.createdAt);
      return i;
    },

    deleteSavedItem(id: string): boolean {
      return Number(db.prepare('DELETE FROM saved_items WHERE id = ?').run(id).changes) > 0;
    },

    getYoutubeCache(key: string, day: string): unknown | null {
      const row = db.prepare('SELECT payload_json FROM youtube_cache WHERE key = ? AND day = ?').get(key, day) as { payload_json: string } | undefined;
      try {
        return row ? JSON.parse(row.payload_json) : null;
      } catch {
        return null;
      }
    },

    setYoutubeCache(key: string, day: string, payload: unknown): void {
      db.prepare(
        `INSERT INTO youtube_cache (key, day, payload_json, created_at) VALUES (?, ?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET day = excluded.day, payload_json = excluded.payload_json, created_at = excluded.created_at`,
      ).run(key, day, JSON.stringify(payload), new Date().toISOString());
    },

    // YouTube API data is kept for the day it was fetched only (Developer Policies III.E.4 allow up to 30 days).
    purgeYoutubeCache(today: string): number {
      return Number(db.prepare('DELETE FROM youtube_cache WHERE day <> ?').run(today).changes);
    },

    insertDailySuggestions(set: DailySuggestionSet): boolean {
      const r = db
        .prepare('INSERT OR IGNORE INTO daily_suggestions (brand_id, day, created_at, items_json) VALUES (?, ?, ?, ?)')
        .run(set.brandId, set.day, set.createdAt, JSON.stringify(set.items));
      return Number(r.changes) > 0;
    },

    getDailySuggestions(brandId: string, day: string): DailySuggestionSet | null {
      const row = db.prepare('SELECT * FROM daily_suggestions WHERE brand_id = ? AND day = ?').get(brandId, day) as
        | { brand_id: string; day: string; created_at: string; items_json: string }
        | undefined;
      if (!row) return null;
      let items: DailySuggestion[] = [];
      try {
        items = JSON.parse(row.items_json);
      } catch {
        items = [];
      }
      return { brandId: row.brand_id, day: row.day, createdAt: row.created_at, items };
    },

    updateDailySuggestionItems(brandId: string, day: string, items: DailySuggestion[]): void {
      db.prepare('UPDATE daily_suggestions SET items_json = ? WHERE brand_id = ? AND day = ?').run(JSON.stringify(items), brandId, day);
    },

    purgeDailySuggestions(beforeDay: string): number {
      return Number(db.prepare('DELETE FROM daily_suggestions WHERE day < ?').run(beforeDay).changes);
    },

    resetDemoData(): { brands: BrandProfile[]; packs: ContentPack[] } {
      runInTransaction(() => {
        db.exec('DELETE FROM publish_logs;');
        db.exec('DELETE FROM remote_posts;');
        db.exec('DELETE FROM render_artifacts;');
        db.exec('DELETE FROM episode_suggestions;');
        db.exec('DELETE FROM plan_entries;');
        for (const table of [...BRAND_SCOPED_DISCOVER_TABLES, 'youtube_cache']) db.exec(`DELETE FROM ${table};`);
        db.exec('DELETE FROM packs;');
        db.exec('DELETE FROM brands;');
        insertSeedData();
      });
      return {
        brands: this.listBrands(),
        packs: this.listPacks(),
      };
    },

    close(): void {
      db.close();
    },
  };
}
