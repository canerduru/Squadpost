export type OutputLanguage = 'EN' | 'TR';

export type BrandProjectType =
  | 'ai_influencer'
  | 'founder_ig'
  | 'x_only'
  | 'multi_channel'
  | 'custom';

export type NarratorMode = 'character_speaks' | 'separate_narrator';

export interface BrandStoryPersona {
  enabled: boolean;
  storyWorld: string;
  narratorMode: NarratorMode;
  narratorPersona: string;
  ttsVoiceId: string;
  ttsVoiceLabel: string;
}

export type FontStyle = 'editorial' | 'modern-sans' | 'tech-mono';

export type CarouselTemplate = 'minimal-quote' | 'data-card' | 'step-guide';

export type QueueStatus = 'draft' | 'approved' | 'scheduled' | 'posted' | 'rejected';

export type ReelsSceneType =
  | 'ai_broll_hook'
  | 'kinetic_title'
  | 'screen_demo'
  | 'kinetic_typography'
  | 'data_highlight';

export interface BrandLogoPlacement {
  carousel: boolean;
  reels: boolean;
  xCard: boolean;
}

export interface BrandVisualKit {
  bgColor: string;
  surfaceColor: string;
  textColor: string;
  accentColor: string;
  fontStyle: FontStyle;
  carouselTemplate: CarouselTemplate;
  logoPath?: string;
  logoPublicUrl?: string;
  logoPlacement?: BrandLogoPlacement;
}

export interface BrandSocialAccounts {
  xHandle: string;
  instagramHandle: string;
  zernioXAccountId: string;
  zernioIgAccountId: string;
}

export type VisualFamily = 'cinematic-3d' | 'tactile-craft' | 'editorial-photo' | 'typographic';

export type WorldPeopleRule = 'none' | 'no-faces' | 'allowed';

export type WorldAssetKind = 'sample' | 'plate' | 'scene';

export interface WorldAsset {
  id: string;
  kind: WorldAssetKind;
  mediaPath: string;
  mediaPublicUrl: string;
  description: string;
  lastUsedAt?: string;
  qaIssues?: string[];
}

export interface VisualWorld {
  family: VisualFamily;
  motif: string;
  materials: string;
  lighting: string;
  palette: string;
  peopleRule: WorldPeopleRule;
  allowScreens: boolean;
  status: 'draft' | 'approved';
  library: WorldAsset[];
}

export type CastReferenceView = 'front' | 'side' | 'full' | 'expression' | 'other';

export interface CastMember {
  id: string;
  name: string; // used as @name in Flow: letters, digits, _ only
  role: string;
  personality: string;
  look: string; // English, repeated word for word in every clip prompt
  voice: string;
  references: { path: string; publicUrl: string; view: CastReferenceView }[]; // max 4
}

export type ProductionPath = 'flow' | 'blender';

export interface EpisodeInfo {
  series: string;
  n: number;
  summary: string;
  cliffhanger: string;
}

export interface ShotDialogue {
  slot: string;
  line: string;
}

export interface Shot {
  n: number;
  startSec: number;
  endSec: number;
  camera: string; // English
  action: string; // English
  characterSlots: string[];
  onScreenText: string; // brand language
  dialogue: ShotDialogue[]; // brand language
  sfx: string; // English, may be empty
  transition: string;
}

export interface ShotPlan {
  durationSec: number;
  turns: number;
  language: 'TR' | 'EN';
  hook: string;
  ending: 'cliffhanger' | 'payoff';
  episode?: EpisodeInfo;
  characters: { slot: string; castId?: string; description: string }[];
  scene?: string; // English: the opening moment for the scene start image
  shots: Shot[];
}

export type FlowModel = 'veo-3.1-lite' | 'omni-1.2';

export interface FlowClip {
  n: number;
  startSec: number;
  endSec: number;
  shotNumbers: number[];
  model: FlowModel;
  credits: number;
  producedAt?: string;
}

export interface TrendEvidence {
  url: string;
  title: string;
  channel: string;
  publishedAt: string;
  views: number | null;
  subscribers: number | null;
}

export interface EpisodeSuggestion {
  title: string;
  story: string;
  slots: string[];
  durationSec: number;
  evidence: TrendEvidence[];
}

export interface PackProduction {
  path: ProductionPath;
  plan: ShotPlan;
  needsVoice: boolean;
  clips: FlowClip[];
  evidence?: TrendEvidence[];
  exportedAt?: string;
}

export interface BrandProfile {
  id: string;
  name: string;
  niche: string;
  targetAudience: string;
  accentColor: string;
  outputLanguage: OutputLanguage;
  projectType?: BrandProjectType;
  defaultFormats?: FormatSelection;
  storyPersona?: BrandStoryPersona;
  cast?: CastMember[];
  productionPath?: ProductionPath;
  customMetadata?: Record<string, string>;
  visualWorld?: VisualWorld;
  voiceMarkdown: string;
  forbiddenWords: string[];
  examplePosts: string[];
  visualKit: BrandVisualKit;
  socialAccounts: BrandSocialAccounts;
  updatedAt: string;
}

export type PostAngle = 'observation' | 'myth' | 'how-to' | 'product-moment' | 'offer';

// A news item a trend idea reacts to; url is the link Google's search grounding returned.
export interface TrendSource {
  topic: string;
  title: string;
  url: string;
  domain?: string;
}

export interface PostIdea {
  angle: PostAngle;
  core: string;
  source?: TrendSource;
}

export type VisualArchetype =
  | 'poster'
  | 'split'
  | 'bold-type'
  | 'before-after'
  | 'metric-proof'
  | 'chat'
  | 'steps'
  | 'quote';

export type XCardStyle = Exclude<VisualArchetype, 'chat' | 'steps' | 'quote'>;

export interface ChatItem {
  who: string;
  text: string;
  value?: string;
}

export interface StepItem {
  title: string;
  detail?: string;
}

export interface VisualProofFields {
  eyebrow?: string;
  headlineLead?: string;
  headlineAccent?: string;
  subcopy?: string;
  ctaLabel?: string;
  beforeLabel?: string;
  beforeText?: string;
  afterLabel?: string;
  afterText?: string;
  metricValue?: string;
  metricLabel?: string;
  metricDelta?: string;
  chatItems?: ChatItem[];
  steps?: StepItem[];
}

export interface RenderAuditFinding {
  level: 'warning' | 'error';
  type: 'low-contrast' | 'overflow' | 'unsafe-area';
  target: string;
  contrastRatio?: number;
  overflowPx?: number;
  edge?: 'top' | 'bottom';
}

export interface XPost {
  mainPost: string;
  thread: string[];
  bioOrReplyNote: string;
  mediaPath?: string;
  mediaPublicUrl?: string;
  rawMediaPath?: string;
  mediaAspectRatio?: '16:9' | '1:1';
  mediaStyle?: XCardStyle;
  posterCopy?: VisualProofFields;
  visualPrompt?: string;
  showLogo?: boolean;
  renderFingerprint?: string;
  renderAudit?: RenderAuditFinding[];
}

export type CarouselSlideRole = 'cover' | 'body' | 'cta';

export interface CarouselSlide {
  id: string;
  slideNumber: number;
  role?: CarouselSlideRole;
  archetype?: VisualArchetype;
  proofData?: VisualProofFields;
  headline: string;
  body: string;
  footerNote: string;
  mediaPath?: string;
  mediaPublicUrl?: string;
  visualPrompt?: string;
  eyebrow?: string;
  emphasis?: string;
  plateId?: string;
  mediaSourceText?: string;
  /** Founder-written alt text; when empty, alt text is derived from the slide copy. */
  altText?: string;
}

export interface CarouselContent {
  slides: CarouselSlide[];
  caption: string;
  showLogo?: boolean;
  renderFingerprint?: string;
  renderAudit?: RenderAuditFinding[];
}

export interface ReelsScene {
  id: string;
  sceneNumber: number;
  startSec: number;
  endSec: number;
  type: ReelsSceneType;
  onScreenText: string;
  voiceover: string;
  visualPrompt?: string;
  mediaPath?: string;
  mediaPublicUrl?: string;
}

export interface ReelsBlueprint {
  hookTitle: string;
  ttsModel: string;
  ttsVoiceLabel: string;
  caption: string;
  scenes: ReelsScene[];
  aspectRatio: '9:16';
  targetDurationSec: number;
  captionPosition?: 'bottom' | 'center';
  showLogo?: boolean;
}

export interface FormatSelection {
  xPost: boolean;
  carousel: boolean;
  reels: boolean;
}

export interface PackQuality {
  hook: number;
  specificity: number;
  value: number;
  shareability: number;
  notes: string[];
  revised: boolean;
}

export interface ContentPack {
  id: string;
  brandId: string;
  title: string;
  sourceType: 'text' | 'audio';
  sourceInput: string;
  sourceAudioName?: string;
  status: QueueStatus;
  createdAt: string;
  updatedAt: string;
  scheduledFor?: string;
  // Set by the server when the pack becomes 'posted'; cleared when it leaves that status.
  postedAt?: string;
  // Links to the live posts, one per format (http(s) only).
  postedLinks?: PostedLinks;
  // The founder's disclosure that images or video look real but are AI-generated (Instagram labels them).
  aiImagery?: boolean;
  // Set when the pack came from a trend idea; its X post is never auto-posted.
  trendSource?: TrendSource;
  formats: FormatSelection;
  angle?: PostAngle;
  quality?: PackQuality;
  xPost?: XPost;
  carousel?: CarouselContent;
  reels?: ReelsBlueprint;
  // An episode made outside Squadpost (Flow or Blender); its MP4 is uploaded as the reels render.
  production?: PackProduction;
}

export type ActiveSection = 'today' | 'create' | 'discover' | 'queue' | 'calendar' | 'cockpit' | 'brands' | 'system';

export type PlatformTab = 'x' | 'carousel' | 'reels';

export type PostedLinks = Partial<Record<PlatformTab, string>>;

export interface ForbiddenMatch {
  word: string;
  platform: PlatformTab;
  location: string;
}

export interface PromoMatch {
  platform: PlatformTab;
  location: string;
  match: string;
}

export interface FormalAddressMatch {
  platform: PlatformTab;
  location: string;
  word: string;
}

export interface GuardrailReport {
  forbiddenMatches: ForbiddenMatch[];
  hasLinkInMainXPost: boolean;
  detectedLinks: string[];
  xCharCount: number;
  isXOverLimit: boolean;
  xThreadOverLimitIndices: number[];
  promoOutsideOffer: PromoMatch[];
  formalAddressMatches: FormalAddressMatch[];
}

export interface ReelsTimingSummary {
  totalWords: number;
  estimatedSeconds: number;
  sceneDurations: number[];
  status: 'short' | 'optimal' | 'long';
}

export type HookAngle = 'contrarian' | 'metric' | 'story';

export interface HookVariation {
  angle: HookAngle;
  text: string;
  voiceover?: string;
  rationale: string;
}

export interface PackCostEstimate {
  xApiUsd: number;
  carouselRenderUsd: number;
  reelsTtsUsd: number;
  reelsBrollUsd: number;
  totalUsd: number;
  ttsChars: number;
  brollSeconds: number;
  brollScenesCount: number;
}

export type PlanPlatform = PlatformTab | 'other';
export type PlanEntryStatus = 'planned' | 'posted' | 'skipped';
export type PlanEntrySource = 'plan' | 'log' | 'suggestion';

// A post planned or logged without a content pack (made outside Squadpost or not written yet).
export interface PlanEntry {
  id: string;
  brandId: string;
  platform: PlanPlatform;
  status: PlanEntryStatus;
  plannedFor?: string;
  postedAt?: string;
  title: string;
  note: string;
  link?: string;
  source: PlanEntrySource;
  createdAt: string;
  updatedAt: string;
}

// Gemini's structural reading of a short video (hook, turns, ending); never quotes or names the source.
export interface ShortAnalysis {
  hook: string;
  turns: number;
  ending: 'cliffhanger' | 'payoff';
  structure: string;
  whyItWorks: string;
}

// YouTube channels a brand follows in Discover; the title is refreshed by the daily check.
export interface FollowedChannel {
  brandId: string;
  channelId: string;
  title: string;
  handle?: string;
  uploadsPlaylistId: string;
  addedAt: string;
}

// A new upload of a followed channel with more views than each of its 20 earlier Shorts (raw YouTube numbers, kept 30 days).
export interface DiscoverAlert {
  brandId: string;
  videoId: string;
  channelId: string;
  channelTitle: string;
  title: string;
  views: number | null;
  earlierMax: number;
  publishedAt: string;
  foundAt: string;
}

export type SavedPlatform = 'youtube' | 'instagram' | 'tiktok' | 'other';

// A link kept in Discover's save box. For YouTube only the video id is stored; Instagram and TikTok links are never opened.
export interface SavedItem {
  id: string;
  brandId: string;
  url: string;
  platform: SavedPlatform;
  videoId?: string;
  label: string;
  note: string;
  analysis?: ShortAnalysis;
  createdAt: string;
}

export type DailySuggestionStatus = 'open' | 'skipped' | 'planned' | 'opened';

// A daily idea from the lite model; sourceUrl is always one of the links the prompt was given.
export interface DailySuggestion {
  id: string;
  topic: string;
  angle: PostAngle;
  hook: string;
  why: string;
  platform: PlatformTab;
  sourceUrl?: string;
  status: DailySuggestionStatus;
}

export interface DailySuggestionSet {
  brandId: string;
  day: string;
  createdAt: string;
  items: DailySuggestion[];
}
