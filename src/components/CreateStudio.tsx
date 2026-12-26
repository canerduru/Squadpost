import type { CreateSeed } from './DiscoverSaved';
import {
  AlertCircle,
  Check,
  FileAudio,
  Loader2,
  Mic,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { getEpisodeSuggestions, planEpisode } from '../services/episodeAdapter';
import { fileToAudioPayload, generateContentPack, generatePostIdeas, generateTrendIdeas } from '../services/geminiService';
import type { AudioInputPayload } from '../services/geminiService';
import type {
  BrandProfile,
  ContentPack,
  EpisodeSuggestion,
  FormatSelection,
  PostAngle,
  PostIdea,
  TrendEvidence,
  TrendSource,
} from '../types/content';
import { isHttpUrl } from '../utils/posting';
import { POST_ANGLES, postAngleLabel } from '../utils/postAngles';
import { FORMAT_KEYS, applySuggestion, suggestFormats } from '../utils/formatRouter';
import type { FormatKey } from '../utils/formatRouter';
import { formatMessage } from '../i18n/translations';
import { DEFAULT_LOGO_PLACEMENT, hasBrandLogo } from '../utils/studioHelpers';
import { PaidTag } from './CostTag';
import { PageHeader } from './PageHeader';

interface CreateStudioProps {
  brands: BrandProfile[];
  activeBrandId: string;
  onSelectBrand: (brandId: string) => void;
  onPackGenerated: (pack: ContentPack) => void;
  hasEpisodes?: boolean;
  // An idea or episode suggestion sent from Discover's "Open in Create"; used once.
  seed?: CreateSeed | null;
  onSeedUsed?: () => void;
}

const EPISODE_IDEA_MAX = 1000;

export function CreateStudio({
  brands,
  activeBrandId,
  onSelectBrand,
  onPackGenerated,
  hasEpisodes = false,
  seed,
  onSeedUsed,
}: CreateStudioProps) {
  const { t, fmt } = useLanguage();
  const activeBrand = brands.find((b) => b.id === activeBrandId) ?? brands[0];

  const loadingSteps = [
    t.create.loadingStep1,
    t.create.loadingStep2,
    t.create.loadingStep3,
  ];

  const [inputTab, setInputTab] = useState<'text' | 'audio'>('text');
  const [textInput, setTextInput] = useState('');
  const [audioNoteContext, setAudioNoteContext] = useState('');

  const [mode, setMode] = useState<'post' | 'episode'>('post');
  const [episodeIdea, setEpisodeIdea] = useState('');
  const [suggestions, setSuggestions] = useState<{
    items: EpisodeSuggestion[];
    createdAt: string | null;
    cached: boolean;
  } | null>(null);
  const [isLoadingSuggestions, setIsLoadingSuggestions] = useState(false);
  const [suggestionsError, setSuggestionsError] = useState<string | null>(null);
  const [keptEvidence, setKeptEvidence] = useState<TrendEvidence[]>([]);
  const [continueSeries, setContinueSeries] = useState(hasEpisodes);
  const [needsVoice, setNeedsVoice] = useState(false);
  const cast = activeBrand?.cast ?? [];
  const episodeCapable = activeBrand?.projectType === 'ai_influencer' || cast.length > 0;
  const episode = episodeCapable && mode === 'episode';

  // Only a brand switch resets these; a pack arriving later must not flip a choice the founder already made.
  useEffect(() => {
    setContinueSeries(hasEpisodes);
    setEpisodeIdea('');
    setSuggestions(null);
    setKeptEvidence([]);
    setSuggestionsError(null);
    setIsLoadingSuggestions(false);
  }, [activeBrand?.id]);

  // Audio recording / upload state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [audioPayload, setAudioPayload] = useState<AudioInputPayload | null>(null);
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Format toggles (automatically synced with active brand's defaultFormats)
  const brandDefaultFormats: FormatSelection = {
    xPost: activeBrand?.defaultFormats?.xPost ?? true,
    carousel: activeBrand?.defaultFormats?.carousel ?? true,
    reels: activeBrand?.defaultFormats?.reels ?? true,
  };
  const [touchedFormats, setTouchedFormats] = useState<Set<FormatKey>>(() => new Set());
  const [formats, setFormats] = useState<FormatSelection>(() => brandDefaultFormats);

  const [logoChoices, setLogoChoices] = useState<{ carousel: boolean; reels: boolean }>(() => ({
    carousel: activeBrand?.visualKit.logoPlacement?.carousel ?? DEFAULT_LOGO_PLACEMENT.carousel,
    reels: activeBrand?.visualKit.logoPlacement?.reels ?? DEFAULT_LOGO_PLACEMENT.reels,
  }));

  useEffect(() => {
    if (!activeBrand) return;
    setFormats({
      xPost: activeBrand.defaultFormats?.xPost ?? true,
      carousel: activeBrand.defaultFormats?.carousel ?? true,
      reels: activeBrand.defaultFormats?.reels ?? true,
    });
    setTouchedFormats(new Set());
    setLogoChoices({
      carousel: activeBrand.visualKit.logoPlacement?.carousel ?? DEFAULT_LOGO_PLACEMENT.carousel,
      reels: activeBrand.visualKit.logoPlacement?.reels ?? DEFAULT_LOGO_PLACEMENT.reels,
    });
  }, [
    activeBrand?.id,
    activeBrand?.defaultFormats?.xPost,
    activeBrand?.defaultFormats?.carousel,
    activeBrand?.defaultFormats?.reels,
    activeBrand?.visualKit.logoPlacement?.carousel,
    activeBrand?.visualKit.logoPlacement?.reels,
  ]);

  // Generation state
  const [isGenerating, setIsGenerating] = useState(false);
  const [loadingStepIndex, setLoadingStepIndex] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const [postAngle, setPostAngle] = useState<PostAngle | 'auto'>('auto');
  const [ideas, setIdeas] = useState<PostIdea[]>([]);
  const [isLoadingIdeas, setIsLoadingIdeas] = useState(false);
  const [ideasError, setIdeasError] = useState<string | null>(null);
  const [ideasNotice, setIdeasNotice] = useState<string | null>(null);
  const [isLoadingTrends, setIsLoadingTrends] = useState(false);
  const [trendSuggestionsHtml, setTrendSuggestionsHtml] = useState('');
  const [pickedTrendSource, setPickedTrendSource] = useState<TrendSource | undefined>();
  const hasTrendTopics = Boolean(activeBrand?.customMetadata?.trendKeywords?.trim());

  const chooseAngle = (angle: PostAngle | 'auto') => {
    setPostAngle(angle);
    const target =
      angle === 'auto'
        ? brandDefaultFormats
        : suggestFormats(angle, brandDefaultFormats)?.formats ?? brandDefaultFormats;
    setFormats((prev) => applySuggestion(prev, target, touchedFormats));
  };

  const activeBrandIdRef = useRef(activeBrand?.id);

  useEffect(() => {
    activeBrandIdRef.current = activeBrand?.id;
    setPostAngle('auto');
    setIdeas([]);
    setIdeasError(null);
    setIdeasNotice(null);
    setTrendSuggestionsHtml('');
    setPickedTrendSource(undefined);
  }, [activeBrand?.id]);

  const handleSuggestIdeas = async () => {
    if (!activeBrand) return;
    const requestedBrandId = activeBrand.id;
    setIsLoadingIdeas(true);
    setIdeasError(null);
    setIdeasNotice(null);
    try {
      const result = await generatePostIdeas(activeBrand);
      if (activeBrandIdRef.current === requestedBrandId) {
        setIdeas(result);
        setTrendSuggestionsHtml('');
      }
    } catch {
      if (activeBrandIdRef.current === requestedBrandId) setIdeasError(t.create.postIdeasError);
    } finally {
      setIsLoadingIdeas(false);
    }
  };

  const handleTrendIdeas = async () => {
    if (!activeBrand) return;
    const requestedBrandId = activeBrand.id;
    setIsLoadingTrends(true);
    setIdeasError(null);
    setIdeasNotice(null);
    try {
      const result = await generateTrendIdeas(requestedBrandId);
      if (activeBrandIdRef.current !== requestedBrandId) return;
      setIdeas(result.ideas);
      setTrendSuggestionsHtml(result.searchSuggestionsHtml);
      if (result.code === 'no_trends') setIdeasNotice(t.create.trendNoneToday);
    } catch (err) {
      if (activeBrandIdRef.current !== requestedBrandId) return;
      const code = (err as { code?: string }).code;
      setIdeasError(code === 'grounding_unavailable' ? t.create.trendGroundingUnavailable : t.create.trendIdeasError);
    } finally {
      setIsLoadingTrends(false);
    }
  };

  const handlePickIdea = (idea: PostIdea) => {
    setPickedTrendSource(idea.source);
    setInputTab('text');
    setTextInput(idea.core);
    chooseAngle(idea.angle);
    setFormError(null);
  };

  // Revoke object URL whenever preview URL changes or component unmounts
  useEffect(() => {
    return () => {
      if (audioPreviewUrl) {
        URL.revokeObjectURL(audioPreviewUrl);
      }
    };
  }, [audioPreviewUrl]);

  // Cleanly stop active recording timer, MediaRecorder, and microphone MediaStream on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      const recorder = mediaRecorderRef.current;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            // Ignore recorder stop errors during teardown
          }
        }
        mediaRecorderRef.current = null;
      }
      const stream = mediaStreamRef.current;
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!isGenerating) {
      setLoadingStepIndex(0);
      return;
    }
    const stepTimer = window.setInterval(() => {
      setLoadingStepIndex((prev) => (prev < 2 ? prev + 1 : prev));
    }, 1800);
    return () => window.clearInterval(stepTimer);
  }, [isGenerating]);

  const formatTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const clearAudio = () => {
    setAudioPayload(null);
    setAudioPreviewUrl(null);
    setRecordingSec(0);
    setAudioError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const startRecording = async () => {
    setAudioError(null);
    setFormError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setAudioError(t.create.micNotSupported);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        if (mediaStreamRef.current === stream) {
          mediaStreamRef.current = null;
        }
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        const fileName = `voice-note-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}.webm`;
        try {
          const encoded = await fileToAudioPayload(blob, fileName);
          setAudioPayload(encoded);
          setAudioPreviewUrl(URL.createObjectURL(blob));
        } catch {
          setAudioError(t.create.audioProcessError);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordingSec(0);
      timerRef.current = window.setInterval(() => {
        setRecordingSec((s) => s + 1);
      }, 1000);
    } catch {
      setAudioError(t.create.micBlocked);
    }
  };

  const stopRecording = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    setIsRecording(false);
  };

  const handleAudioFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setAudioError(null);
    setFormError(null);
    try {
      const encoded = await fileToAudioPayload(file, file.name);
      setAudioPayload(encoded);
      setAudioPreviewUrl(URL.createObjectURL(file));
    } catch {
      setAudioError(t.create.audioLoadError);
    }
  };

  const toggleFormat = (key: keyof FormatSelection) => {
    setFormats((prev) => ({ ...prev, [key]: !prev[key] }));
    setTouchedFormats((prev) => new Set(prev).add(key));
  };

  const handleEpisodeSuggestions = async (refresh: boolean) => {
    if (!activeBrand) return;
    const requestedBrandId = activeBrand.id;
    setIsLoadingSuggestions(true);
    setSuggestionsError(null);
    try {
      const result = await getEpisodeSuggestions(requestedBrandId, refresh);
      if (activeBrandIdRef.current !== requestedBrandId) return;
      setSuggestions({ items: result.suggestions.slice(0, 3), createdAt: result.createdAt, cached: result.cached });
    } catch (err) {
      if (activeBrandIdRef.current !== requestedBrandId) return;
      const e = err as Error & { code?: string };
      const errors = t.create.episodeError as Record<string, string>;
      setSuggestionsError((e.code && errors[e.code]) || e.message || t.create.errGenFailed);
    } finally {
      if (activeBrandIdRef.current === requestedBrandId) setIsLoadingSuggestions(false);
    }
  };

  // Packs keep the source link only: YouTube view and subscriber counts may not be stored past 30 days.
  const handleUseSuggestion = (s: EpisodeSuggestion) => {
    setEpisodeIdea(s.story.slice(0, EPISODE_IDEA_MAX));
    setKeptEvidence(s.evidence.map((ev) => ({ ...ev, views: null, subscribers: null })));
    if (formError) setFormError(null);
  };

  useEffect(() => {
    if (!seed || seed.brandId !== activeBrand?.id) return;
    if (seed.idea) {
      setMode('post');
      handlePickIdea(seed.idea);
    } else if (seed.episode) {
      setMode('episode');
      handleUseSuggestion(seed.episode);
    }
    onSeedUsed?.();
    // Runs when a seed arrives; the handlers only set state.
  }, [seed, activeBrand?.id]);

  const handleEpisodeGenerate = async () => {
    if (!activeBrand) return;
    const idea = episodeIdea.trim();
    if (!idea) {
      setFormError(t.create.errEmptyText);
      return;
    }
    setFormError(null);
    setIsGenerating(true);
    setLoadingStepIndex(0);
    try {
      const result = await planEpisode({ brandId: activeBrand.id, idea, continueSeries, needsVoice });
      const now = new Date().toISOString();
      onPackGenerated({
        id: `pack-${Date.now()}`,
        brandId: activeBrand.id,
        title: result.title || t.create.episodeUntitled,
        sourceType: 'text',
        sourceInput: idea,
        status: 'draft',
        createdAt: now,
        updatedAt: now,
        formats: { xPost: false, carousel: false, reels: true },
        reels: result.reels,
        production: {
          path: activeBrand.productionPath ?? 'flow',
          plan: result.plan,
          needsVoice,
          clips: result.clips,
          ...(keptEvidence.length > 0 ? { evidence: keptEvidence } : {}),
        },
        ...((activeBrand.productionPath ?? 'flow') === 'flow' ? { aiImagery: true } : {}),
      });
      setKeptEvidence([]);
    } catch (err) {
      const e = err as Error & { code?: string; issues?: string[] };
      const planIssues = t.production.planIssue as Record<string, string>;
      const episodeErrors = t.create.episodeError as Record<string, string>;
      setFormError(
        e.code === 'plan_invalid'
          ? fmt(t.create.episodePlanInvalid, { issues: (e.issues ?? []).map((i) => planIssues[i] ?? i).join(' ') })
          : (e.code && episodeErrors[e.code]) || (e instanceof Error ? e.message : t.create.errGenFailed),
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleGenerate = async () => {
    if (episode) return handleEpisodeGenerate();
    if (!activeBrand) return;
    setFormError(null);

    if (!formats.xPost && !formats.carousel && !formats.reels) {
      setFormError(t.create.errNoFormat);
      return;
    }

    if (inputTab === 'text' && !textInput.trim()) {
      setFormError(t.create.errEmptyText);
      return;
    }

    if (inputTab === 'audio' && !audioPayload) {
      setFormError(t.create.errNoAudio);
      return;
    }

    setIsGenerating(true);
    setLoadingStepIndex(0);

    try {
      const result = await generateContentPack({
        brand: activeBrand,
        formats,
        textInput: inputTab === 'text' ? textInput.trim() : audioNoteContext.trim() || undefined,
        audioInput: inputTab === 'audio' ? audioPayload ?? undefined : undefined,
        angle: postAngle,
      });

      const now = new Date().toISOString();
      const newPack: ContentPack = {
        id: `pack-${Date.now()}`,
        brandId: activeBrand.id,
        title: result.title || 'Untitled Content Pack',
        sourceType: inputTab,
        sourceInput:
          inputTab === 'text'
            ? textInput.trim()
            : result.sourceSummary || audioNoteContext.trim() || `Audio note: ${audioPayload?.fileName ?? 'recording'}`,
        sourceAudioName: inputTab === 'audio' ? audioPayload?.fileName : undefined,
        status: 'draft',
        createdAt: now,
        updatedAt: now,
        formats: { ...formats },
        angle: result.angle,
        quality: result.quality,
        ...(inputTab === 'text' && pickedTrendSource ? { trendSource: pickedTrendSource } : {}),
        xPost: result.xPost,
        carousel: result.carousel
          ? {
              ...result.carousel,
              ...(hasBrandLogo(activeBrand) ? { showLogo: logoChoices.carousel } : {}),
            }
          : undefined,
        reels: result.reels
          ? {
              ...result.reels,
              ...(hasBrandLogo(activeBrand) ? { showLogo: logoChoices.reels } : {}),
            }
          : undefined,
      };

      onPackGenerated(newPack);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : t.create.errGenFailed,
      );
    } finally {
      setIsGenerating(false);
    }
  };

  if (!activeBrand) {
    return (
      <div className="mx-auto max-w-3xl py-16 text-center">
        <p className="text-sm text-[#666666]">{t.create.noBrandFallback}</p>
      </div>
    );
  }

  const formatSuggestion =
    postAngle === 'auto' ? null : suggestFormats(postAngle, brandDefaultFormats);
  const formatTitle = (key: FormatKey) =>
    ({
      xPost: t.create.formatXTitle,
      carousel: t.create.formatCarouselTitle,
      reels: t.create.formatReelsTitle,
    })[key];

  return (
    <div className="max-w-[960px] space-y-6 pb-16">
      <PageHeader title={t.create.heading} subtitle={t.create.subtitle} />

      {/* Main Editorial Composer Panel */}
      <div className="rounded-xl border border-[#EAEAEA] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.03)] divide-y divide-[#EAEAEA]">
        {/* STEP 1: Active Project Context */}
        <section className="p-6 sm:p-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4">
            <div>
              <div className="text-xs text-[#666666]">{t.create.step01}</div>
              <h3 className="font-display text-[15px] font-semibold text-[#111111]">
                {t.create.step01Title}
              </h3>
            </div>
            <div className="text-xs text-[#555555] tabular-nums">
              {fmt(t.create.brandMetaSummary, {
                lang: activeBrand.outputLanguage,
                bannedCount: activeBrand.forbiddenWords.length,
                exampleCount: activeBrand.examplePosts.length,
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {brands.map((brand) => {
              const selected = brand.id === activeBrand.id;
              return (
                <button
                  key={brand.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelectBrand(brand.id)}
                  className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-3 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111] ${
                    selected
                      ? 'border-[#111111] bg-[#FAFAFA] shadow-[0_1px_4px_rgba(0,0,0,0.04)]'
                      : 'border-[#EAEAEA] bg-white hover:border-[#CCCCCC]'
                  }`}
                >
                  <span
                    className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: brand.accentColor }}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-1.5">
                      <span className="block truncate text-[13px] font-medium text-[#111111]">
                        {brand.name}
                      </span>
                      {selected && <Check className="h-3.5 w-3.5 shrink-0 text-[#111111]" />}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-[13px] text-[#555555]">
                      <span className="truncate">{brand.niche}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-xs">{brand.outputLanguage}</span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {!episode && hasBrandLogo(activeBrand) && (formats.carousel || formats.reels) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-4 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {activeBrand.visualKit.logoPublicUrl && (
                  <img
                    src={activeBrand.visualKit.logoPublicUrl}
                    alt={activeBrand.name}
                    className="h-6 max-w-[64px] w-auto object-contain rounded bg-white p-0.5 border border-[#EAEAEA] shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#111111]">
                    {t.create.logoQuestionTitle}
                  </div>
                  <div className="text-xs text-[#666666]">{t.create.logoQuestionHint}</div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {formats.carousel && (
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={logoChoices.carousel}
                    onClick={() =>
                      setLogoChoices((prev) => ({ ...prev, carousel: !prev.carousel }))
                    }
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      logoChoices.carousel
                        ? 'border-[#111111] bg-white text-[#111111]'
                        : 'border-[#EAEAEA] bg-transparent text-[#666666] hover:border-[#CCCCCC]'
                    }`}
                  >
                    <span
                      className={`flex h-3.5 w-3.5 items-center justify-center rounded border ${
                        logoChoices.carousel
                          ? 'border-[#111111] bg-[#111111] text-white'
                          : 'border-[#CCCCCC]'
                      }`}
                    >
                      {logoChoices.carousel && <Check className="h-2.5 w-2.5" />}
                    </span>
                    <span>{t.create.logoInCarousel}</span>
                  </button>
                )}

                {formats.reels && (
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={logoChoices.reels}
                    onClick={() => setLogoChoices((prev) => ({ ...prev, reels: !prev.reels }))}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      logoChoices.reels
                        ? 'border-[#111111] bg-white text-[#111111]'
                        : 'border-[#EAEAEA] bg-transparent text-[#666666] hover:border-[#CCCCCC]'
                    }`}
                  >
                    <span
                      className={`flex h-3.5 w-3.5 items-center justify-center rounded border ${
                        logoChoices.reels
                          ? 'border-[#111111] bg-[#111111] text-white'
                          : 'border-[#CCCCCC]'
                      }`}
                    >
                      {logoChoices.reels && <Check className="h-2.5 w-2.5" />}
                    </span>
                    <span>{t.create.logoInReels}</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </section>

        {/* STEP 2: Raw Input (Text / Multimodal Voice Note) */}
        <section className="p-6 sm:p-7 space-y-4">
          {episodeCapable && (
            <div
              role="group"
              aria-label={t.create.modeLabel}
              className="inline-grid grid-cols-2 rounded-lg bg-[#F4F4F5] p-1"
            >
              {(['post', 'episode'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={mode === m}
                  onClick={() => {
                    setMode(m);
                    setFormError(null);
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    mode === m ? 'bg-white text-[#111111] shadow-xs' : 'text-[#666666] hover:text-[#111111]'
                  }`}
                >
                  {m === 'post' ? t.create.modePost : t.create.modeEpisode}
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs text-[#666666]">{t.create.step02}</div>
              <h3 className="font-display text-[15px] font-semibold text-[#111111]">
                {t.create.step02Title}
              </h3>
            </div>

            {/* Clean Segmented Input Tabs */}
            {!episode && (
            <div
              role="tablist"
              aria-label={t.create.inputModeAria}
              className="grid w-full sm:w-auto sm:inline-flex grid-cols-2 rounded-lg bg-[#F4F4F5] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={inputTab === 'text'}
                onClick={() => {
                  setInputTab('text');
                  setFormError(null);
                }}
                className={`rounded-md px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors truncate ${
                  inputTab === 'text'
                    ? 'bg-white text-[#111111] shadow-xs'
                    : 'text-[#666666] hover:text-[#111111]'
                }`}
              >
                <span className="sm:hidden">{t.create.tabTextShort}</span>
                <span className="hidden sm:inline">{t.create.tabTextFull}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inputTab === 'audio'}
                onClick={() => {
                  setInputTab('audio');
                  setFormError(null);
                }}
                className={`rounded-md px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors truncate ${
                  inputTab === 'audio'
                    ? 'bg-white text-[#111111] shadow-xs'
                    : 'text-[#666666] hover:text-[#111111]'
                }`}
              >
                <span className="sm:hidden">{t.create.tabAudioShort}</span>
                <span className="hidden sm:inline">{t.create.tabAudioFull}</span>
              </button>
            </div>
            )}
          </div>

          {episode ? (
            <div className="space-y-3">
              <div className="space-y-2">
                <label htmlFor="episode-idea" className="block text-xs font-medium text-[#666666]">
                  {t.create.episodeIdeaLabel}
                </label>
                <textarea
                  id="episode-idea"
                  rows={5}
                  maxLength={EPISODE_IDEA_MAX}
                  value={episodeIdea}
                  onChange={(e) => {
                    setEpisodeIdea(e.target.value);
                    if (e.target.value.trim() === '') setKeptEvidence([]);
                    if (formError) setFormError(null);
                  }}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !isGenerating && cast.length > 0) {
                      e.preventDefault();
                      void handleGenerate();
                    }
                  }}
                  placeholder={t.create.episodeIdeaPlaceholder}
                  className="w-full rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-4 py-3 text-sm leading-relaxed text-[#111111] placeholder:text-[#666666] focus:border-[#111111] focus:bg-white focus:outline-none transition-colors"
                />
                <div className="text-right font-mono text-xs tabular-nums text-[#666666]">
                  {episodeIdea.length}/{EPISODE_IDEA_MAX}
                </div>
                {keptEvidence.length > 0 && (
                  <p className="flex items-center gap-2 text-xs text-[#666666]">
                    <span>{fmt(t.create.episodeEvidenceAttached, { title: keptEvidence[0].title })}</span>
                    <button
                      type="button"
                      onClick={() => setKeptEvidence([])}
                      className="text-[13px] text-[#3B82F6] hover:underline"
                    >
                      {t.create.episodeEvidenceRemove}
                    </button>
                  </p>
                )}
              </div>

              <div className="space-y-2" data-testid="episode-suggestions">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    data-testid="episode-suggestions-btn"
                    onClick={() => void handleEpisodeSuggestions(false)}
                    disabled={isLoadingSuggestions}
                    className="inline-flex items-center gap-1 rounded-md border border-[#EAEAEA] bg-white px-2 py-0.5 text-[13px] font-medium text-[#111111] hover:border-[#111111] disabled:opacity-50 transition-colors"
                  >
                    {isLoadingSuggestions && <Loader2 className="h-3 w-3 animate-spin" />}
                    <span>
                      {isLoadingSuggestions ? t.create.episodeSuggestionsLoading : t.create.episodeSuggestionsButton}
                    </span>
                    <PaidTag />
                  </button>
                  {suggestions && (
                    <button
                      type="button"
                      onClick={() => void handleEpisodeSuggestions(true)}
                      disabled={isLoadingSuggestions}
                      title={t.create.episodeSuggestionsRefreshHint}
                      className="text-[13px] text-[#3B82F6] hover:underline disabled:opacity-50"
                    >
                      {t.create.episodeSuggestionsRefresh}
                    </button>
                  )}
                  {suggestions?.cached && (
                    <span className="text-xs text-[#666666]">{t.create.episodeSuggestionsCached}</span>
                  )}
                </div>
                {suggestionsError && <p className="text-xs text-[#B45309]">{suggestionsError}</p>}
                {suggestions && suggestions.items.length === 0 && (
                  <p className="text-xs text-[#666666]">{t.create.episodeSuggestionsEmpty}</p>
                )}
                {suggestions?.items.map((s, idx) => (
                  <div key={`${s.title}-${idx}`} className="space-y-1.5 rounded-lg border border-[#EAEAEA] bg-white px-3 py-2">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-medium text-[#111111]">{s.title}</p>
                      <button
                        type="button"
                        onClick={() => handleUseSuggestion(s)}
                        className="shrink-0 rounded-md border border-[#EAEAEA] px-2 py-0.5 text-[13px] font-medium text-[#111111] hover:border-[#111111] transition-colors"
                      >
                        {t.create.episodeSuggestionUse}
                      </button>
                    </div>
                    <p className="text-xs leading-relaxed text-[#111111]">{s.story}</p>
                    <p className="text-xs text-[#666666]">
                      {s.slots.join(', ')} · {fmt(t.create.episodeSuggestionDuration, { sec: s.durationSec })}
                    </p>
                    <ul className="space-y-0.5">
                      {s.evidence.map((ev, evIdx) => (
                        <li key={`${ev.url}-${evIdx}`} className="text-xs text-[#666666]">
                          {isHttpUrl(ev.url) ? (
                            <a
                              href={ev.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[#3B82F6] hover:underline"
                            >
                              {ev.title}
                            </a>
                          ) : (
                            ev.title
                          )}
                          {' · '}
                          {ev.channel}
                          {' · '}
                          {new Date(ev.publishedAt).toLocaleDateString()}
                          {' · '}
                          {ev.views !== null ? fmt(t.discover.views, { count: ev.views.toLocaleString() }) : t.create.episodeEvidenceNoData}
                          {' · '}
                          {ev.subscribers !== null ? fmt(t.discover.subscribers, { count: ev.subscribers.toLocaleString() }) : t.discover.subscribersHidden}
                          {' · '}
                          {isHttpUrl(ev.url) ? (
                            <a href={ev.url} target="_blank" rel="noopener noreferrer" className="text-[#3B82F6] hover:underline">
                              {t.discover.youtubeData}
                            </a>
                          ) : (
                            t.discover.youtubeData
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-[#111111]">
                <input
                  type="checkbox"
                  checked={continueSeries}
                  onChange={(e) => setContinueSeries(e.target.checked)}
                  className="h-4 w-4 accent-[#111111]"
                />
                <span>{t.create.episodeContinueSeries}</span>
              </label>

              <div>
                <label className="flex items-center gap-2 text-xs font-medium text-[#111111]">
                  <input
                    type="checkbox"
                    checked={needsVoice}
                    onChange={(e) => setNeedsVoice(e.target.checked)}
                    className="h-4 w-4 accent-[#111111]"
                  />
                  <span>{t.create.episodeNeedsVoice}</span>
                </label>
                <p className="mt-1 pl-6 text-xs text-[#666666]">{t.create.episodeNeedsVoiceHint}</p>
              </div>

              <div className="rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-4 py-3">
                <div className="text-xs font-medium text-[#666666] mb-2">{t.create.episodeCastLabel}</div>
                {cast.length === 0 ? (
                  <p className="text-xs text-[#666666]">{t.create.episodeNoCast}</p>
                ) : (
                  <ul className="flex flex-wrap gap-3">
                    {cast.map((member) => {
                      const avatar = member.references[0]?.publicUrl;
                      return (
                        <li key={member.id} className="flex items-center gap-2">
                          {avatar ? (
                            <img
                              src={avatar}
                              alt=""
                              className="h-7 w-7 rounded-full border border-[#EAEAEA] object-cover"
                            />
                          ) : (
                            <span
                              aria-hidden="true"
                              className="flex h-7 w-7 items-center justify-center rounded-full border border-[#EAEAEA] bg-white text-xs font-medium text-[#666666]"
                            >
                              {(member.name[0] ?? '?').toUpperCase()}
                            </span>
                          )}
                          <span className="font-mono text-xs text-[#111111]">@{member.name}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          ) : (
          <>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium text-[#666666]">{t.create.postAngleLabel}</span>
              {(['auto', ...POST_ANGLES] as const).map((angle) => (
                <button
                  key={angle}
                  type="button"
                  aria-pressed={postAngle === angle}
                  onClick={() => chooseAngle(angle)}
                  className={`rounded-md border px-2 py-0.5 text-[13px] font-medium transition-colors ${
                    postAngle === angle
                      ? 'border-[#111111] bg-[#111111] text-white'
                      : 'border-[#EAEAEA] bg-white text-[#666666] hover:text-[#111111]'
                  }`}
                >
                  {angle === 'auto' ? t.create.postAngleAuto : postAngleLabel(t, angle)}
                </button>
              ))}
              <button
                type="button"
                data-testid="suggest-ideas-btn"
                onClick={() => void handleSuggestIdeas()}
                disabled={isLoadingIdeas}
                className="ml-auto inline-flex items-center gap-1 rounded-md border border-[#EAEAEA] bg-white px-2 py-0.5 text-[13px] font-medium text-[#111111] hover:border-[#111111] disabled:opacity-50 transition-colors"
              >
                {isLoadingIdeas && <Loader2 className="h-3 w-3 animate-spin" />}
                <span>{isLoadingIdeas ? t.create.postIdeasLoading : t.create.postIdeasButton}</span>
                <PaidTag />
              </button>
              {hasTrendTopics && (
                <button
                  type="button"
                  data-testid="trend-ideas-btn"
                  onClick={() => void handleTrendIdeas()}
                  disabled={isLoadingTrends}
                  className="inline-flex items-center gap-1 rounded-md border border-[#EAEAEA] bg-white px-2 py-0.5 text-[13px] font-medium text-[#111111] hover:border-[#111111] disabled:opacity-50 transition-colors"
                >
                  {isLoadingTrends && <Loader2 className="h-3 w-3 animate-spin" />}
                  <span>{isLoadingTrends ? t.create.trendIdeasLoading : t.create.trendIdeasButton}</span>
                  <PaidTag />
                </button>
              )}
            </div>
            {ideasError && <p className="text-xs text-[#B45309]">{ideasError}</p>}
            {ideasNotice && <p className="text-xs text-[#666666]">{ideasNotice}</p>}
            {ideas.length > 0 && (
              <div className="space-y-1">
                <p className="text-xs text-[#666666]">{t.create.postIdeasHint}</p>
                {ideas.map((idea, idx) => (
                <div key={`${idea.angle}-${idx}`} className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() => handlePickIdea(idea)}
                    className="flex w-full items-start gap-2 rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-left text-xs text-[#111111] hover:border-[#111111] transition-colors"
                  >
                    <span className="shrink-0 text-xs text-[#666666]">
                      {postAngleLabel(t, idea.angle)}
                    </span>
                    <span>{idea.core}</span>
                  </button>
                  {idea.source && isHttpUrl(idea.source.url) && (
                    <a
                      href={idea.source.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block truncate pl-2.5 text-xs text-[#3B82F6] hover:underline"
                    >
                      {t.create.trendSourceLabel}: {idea.source.title}
                    </a>
                  )}
                </div>
                ))}
                {trendSuggestionsHtml && (
                  <iframe
                    title={t.create.trendSuggestionsTitle}
                    sandbox="allow-popups allow-popups-to-escape-sandbox"
                    srcDoc={trendSuggestionsHtml}
                    className="h-16 w-full rounded-md border border-[#EAEAEA]"
                  />
                )}
              </div>
            )}
          </div>

          {inputTab === 'text' ? (
            <div className="space-y-2">
              <label htmlFor="raw-founder-idea" className="sr-only">
                {t.create.textLabelSr}
              </label>
              <textarea
                id="raw-founder-idea"
                rows={6}
                value={textInput}
                onChange={(e) => {
                  setTextInput(e.target.value);
                  if (!e.target.value.trim()) setPickedTrendSource(undefined);
                  if (formError) setFormError(null);
                }}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !isGenerating) {
                    e.preventDefault();
                    void handleGenerate();
                  }
                }}
                placeholder={
                  activeBrand.outputLanguage === 'TR'
                    ? t.create.textPlaceholderTr
                    : t.create.textPlaceholderEn
                }
                className="w-full rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-4 py-3 text-sm leading-relaxed text-[#111111] placeholder:text-[#666666] focus:border-[#111111] focus:bg-white focus:outline-none transition-colors"
              />
              <div className="flex items-center justify-between gap-2 text-xs text-[#666666]">
                <span>{t.create.textHint}</span>
                <span className="font-mono tabular-nums shrink-0">
                  {fmt(t.common.chars, { count: textInput.trim().length })}
                </span>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Recorder + Upload surface */}
              <div className="rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] p-5">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-sm font-medium text-[#111111]">
                      {t.create.audioHeading}
                    </div>
                    <p className="text-xs text-[#666666]">{t.create.audioDescription}</p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    {!isRecording ? (
                      <button
                        type="button"
                        onClick={startRecording}
                        className="inline-flex items-center gap-2 rounded-lg bg-[#111111] px-4 py-2 text-xs font-medium text-white hover:bg-[#262626] transition-colors whitespace-nowrap"
                      >
                        <Mic className="h-3.5 w-3.5" />
                        <span>{t.create.recordButton}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={stopRecording}
                        className="inline-flex items-center gap-2 rounded-lg bg-[#DC2626] px-4 py-2 text-xs font-medium text-white hover:bg-[#B91C1C] transition-colors whitespace-nowrap"
                      >
                        <Square className="h-3 w-3 fill-current" />
                        <span>{fmt(t.create.stopRecording, { time: formatTimer(recordingSec) })}</span>
                      </button>
                    )}

                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".mp3,.wav,.m4a,.webm,audio/*"
                      onChange={handleAudioFileUpload}
                      className="hidden"
                      id="voice-note-upload"
                    />
                    <label
                      htmlFor="voice-note-upload"
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#EAEAEA] bg-white px-3.5 py-2 text-xs font-medium text-[#111111] hover:bg-[#FAFAFA] transition-colors whitespace-nowrap"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>{t.create.uploadAudio}</span>
                    </label>
                  </div>
                </div>

                {/* Live Recording Indicator */}
                {isRecording && (
                  <div className="mt-4 flex items-center justify-between border-t border-[#EAEAEA] pt-4">
                    <div className="flex items-center gap-3">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#DC2626] animate-pulse" />
                      <span className="text-xs font-medium text-[#111111]">
                        {t.create.listeningMic}
                      </span>
                      <div className="flex items-end gap-1 h-4" aria-hidden="true">
                        {[10, 16, 8, 14, 12, 16, 9].map((h, i) => (
                          <span
                            key={i}
                            className="w-0.5 rounded-full bg-[#111111] animate-pulse"
                            style={{ height: `${h}px`, animationDelay: `${i * 90}ms` }}
                          />
                        ))}
                      </div>
                    </div>
                    <span className="font-mono text-xs font-medium tabular-nums text-[#DC2626]">
                      {formatTimer(recordingSec)}
                    </span>
                  </div>
                )}

                {/* Ready Audio Preview */}
                {audioPayload && !isRecording && (
                  <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-[#EAEAEA] pt-4">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileAudio className="h-4 w-4 shrink-0 text-[#111111]" />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-[#111111]">
                          {audioPayload.fileName}
                        </div>
                        <div className="font-mono text-xs text-[#666666]">
                          {fmt(t.create.readyAudioSub, { mimeType: audioPayload.mimeType })}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {audioPreviewUrl && (
                        <audio controls src={audioPreviewUrl} className="h-8 max-w-[210px]" />
                      )}
                      <button
                        type="button"
                        onClick={clearAudio}
                        aria-label={t.create.removeAudioAria}
                        className="rounded-md p-1.5 text-[#666666] hover:bg-white hover:text-[#DC2626] transition-colors"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )}

                {audioError && (
                  <div className="mt-3 flex items-start gap-2 text-xs text-[#B91C1C]">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{audioError}</span>
                  </div>
                )}
              </div>

              {/* Optional short angle note alongside audio */}
              <div>
                <label
                  htmlFor="audio-context-note"
                  className="block text-xs font-medium text-[#666666] mb-1.5"
                >
                  {t.create.optionalAngleLabel}
                </label>
                <input
                  id="audio-context-note"
                  type="text"
                  value={audioNoteContext}
                  onChange={(e) => setAudioNoteContext(e.target.value)}
                  placeholder={t.create.optionalAnglePlaceholder}
                  className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3.5 py-2 text-sm text-[#111111] placeholder:text-[#999999] focus:border-[#111111] focus:outline-none"
                />
              </div>
            </div>
          )}
          </>
          )}
        </section>

        {/* STEP 3: Formats to Generate */}
        {!episode && (
        <section className="p-6 sm:p-7 space-y-4">
          <div>
            <div className="text-xs text-[#666666]">{t.create.step03}</div>
            <h3 className="font-display text-[15px] font-semibold text-[#111111]">
              {t.create.step03Title}
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {(
              [
                {
                  key: 'xPost' as const,
                  title: t.create.formatXTitle,
                  meta: t.create.formatXMeta,
                },
                {
                  key: 'carousel' as const,
                  title: t.create.formatCarouselTitle,
                  meta: t.create.formatCarouselMeta,
                },
                {
                  key: 'reels' as const,
                  title: t.create.formatReelsTitle,
                  meta: t.create.formatReelsMeta,
                },
              ] as const
            ).map((item) => {
              const checked = formats[item.key];
              return (
                <button
                  key={item.key}
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  onClick={() => toggleFormat(item.key)}
                  className={`flex items-start gap-3 rounded-lg border p-3.5 text-left transition-colors ${
                    checked
                      ? 'border-[#111111] bg-[#FAFAFA]'
                      : 'border-[#EAEAEA] bg-white hover:border-[#D4D4D4]'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                      checked
                        ? 'border-[#111111] bg-[#111111] text-white'
                        : 'border-[#CCCCCC] bg-white'
                    }`}
                  >
                    {checked && <Check className="h-3 w-3" />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-medium text-[#111111]">
                      {item.title}
                    </span>
                    <span className="mt-0.5 block text-[13px] text-[#666666]">
                      {item.meta}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {formatSuggestion && postAngle !== 'auto' && (
            <p data-testid="format-suggestion" className="text-[13px] text-[#666666]">
              {formatMessage(t.create.formatSuggestion, {
                angle: postAngleLabel(t, postAngle),
                formats: FORMAT_KEYS.filter((k) => formatSuggestion.formats[k])
                  .map(formatTitle)
                  .join(', '),
              })}
              {formatSuggestion.blocked.length > 0 &&
                ` ${formatMessage(t.create.formatSuggestionBlocked, {
                  formats: formatSuggestion.blocked.map(formatTitle).join(', '),
                })}`}
            </p>
          )}

          {!episode && hasBrandLogo(activeBrand) && (formats.carousel || formats.reels) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-4 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {activeBrand.visualKit.logoPublicUrl && (
                  <img
                    src={activeBrand.visualKit.logoPublicUrl}
                    alt={activeBrand.name}
                    className="h-6 max-w-[64px] w-auto object-contain rounded bg-white p-0.5 border border-[#EAEAEA] shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#111111]">
                    {t.create.logoQuestionTitle}
                  </div>
                  <div className="text-xs text-[#666666]">{t.create.logoQuestionHint}</div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {formats.carousel && (
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={logoChoices.carousel}
                    onClick={() =>
                      setLogoChoices((prev) => ({ ...prev, carousel: !prev.carousel }))
                    }
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      logoChoices.carousel
                        ? 'border-[#111111] bg-white text-[#111111]'
                        : 'border-[#EAEAEA] bg-transparent text-[#666666] hover:border-[#CCCCCC]'
                    }`}
                  >
                    <span
                      className={`flex h-3.5 w-3.5 items-center justify-center rounded border ${
                        logoChoices.carousel
                          ? 'border-[#111111] bg-[#111111] text-white'
                          : 'border-[#CCCCCC]'
                      }`}
                    >
                      {logoChoices.carousel && <Check className="h-2.5 w-2.5" />}
                    </span>
                    <span>{t.create.logoInCarousel}</span>
                  </button>
                )}

                {formats.reels && (
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={logoChoices.reels}
                    onClick={() => setLogoChoices((prev) => ({ ...prev, reels: !prev.reels }))}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      logoChoices.reels
                        ? 'border-[#111111] bg-white text-[#111111]'
                        : 'border-[#EAEAEA] bg-transparent text-[#666666] hover:border-[#CCCCCC]'
                    }`}
                  >
                    <span
                      className={`flex h-3.5 w-3.5 items-center justify-center rounded border ${
                        logoChoices.reels
                          ? 'border-[#111111] bg-[#111111] text-white'
                          : 'border-[#CCCCCC]'
                      }`}
                    >
                      {logoChoices.reels && <Check className="h-2.5 w-2.5" />}
                    </span>
                    <span>{t.create.logoInReels}</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
        )}

        {/* Action Footer */}
        <section className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#FAFAFA]/60 rounded-b-xl">
          <div className="min-w-0">
            {formError ? (
              <div
                role="alert"
                className="flex items-center gap-2 text-xs font-medium text-[#DC2626]"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{formError}</span>
              </div>
            ) : isGenerating ? (
              <div className="flex items-center gap-2.5 text-xs text-[#111111]">
                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                <span className="font-medium">
                  {episode ? t.create.episodeLoading : loadingSteps[loadingStepIndex]}
                </span>
                {!episode && (
                  <span className="font-mono text-[#999999] tabular-nums">
                    ({loadingStepIndex + 1}/{loadingSteps.length})
                  </span>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs text-[#666666]">
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: activeBrand.accentColor }}
                  aria-hidden="true"
                />
                <span>
                  {t.create.generatingInBrandLang}{' '}
                  <strong className="font-mono font-medium text-[#111111]">
                    {activeBrand.outputLanguage}
                  </strong>
                </span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleGenerate}
            disabled={isGenerating || isRecording || (episode && cast.length === 0)}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#111111] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#262626] disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111] focus-visible:ring-offset-2"
          >
            {isGenerating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>{t.create.generatingButton}</span>
              </>
            ) : (
              <>
                <span>{episode ? t.create.episodeGenerate : t.create.generateButton}</span>
                <PaidTag />
                <kbd className="hidden sm:inline-block rounded bg-black/30 px-1.5 py-0.5 font-mono text-xs text-white">
                  ⌘↵
                </kbd>
              </>
            )}
          </button>
        </section>
      </div>
    </div>
  );
}
