import {
  AlertTriangle,
  BookmarkPlus,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileAudio,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  generateBrandImage,
  generateContentPack,
  generateHookVariations,
  sharpenPlatformCopy,
} from '../services/geminiService';
import {
  publishAdapter,
  PublishRiskError,
  type PublishPreview,
  type RemotePostView,
} from '../services/publishAdapter';
import { renderAdapter } from '../services/renderAdapter';
import type {
  BrandProfile,
  ContentPack,
  HookAngle,
  HookVariation,
  PlatformTab,
  QueueStatus,
} from '../types/content';
import {
  evaluatePackGuardrails,
  extractAndMoveXLinks,
  MAX_X_CHARS,
  slugifyFilename,
} from '../utils/contentGuardrails';
import {
  estimatePackCost,
  formatXPostForClipboard,
  getDefaultScheduleInputValue,
  hasBrandLogo,
  isoToDatetimeLocal,
  resolveXCardShowLogo,
} from '../utils/studioHelpers';
import { applyXCardResult, countGuardrailWarnings, mergeRenderedXPost, qualityAverage } from '../utils/packOverview';
import { actionBarModel, packActions, type PackAction } from '../utils/packActions';
import { postAngleLabel } from '../utils/postAngles';
import { isHttpUrl } from '../utils/posting';
import { planProblemText, publishErrorText, publishTargetLabel, publishWarningText } from '../utils/publishErrors';
import { availableTargets, type PublishTarget } from '../utils/publishPlan';
import { CarouselRenderer } from './CarouselRenderer';
import { ConfirmBox } from './ConfirmBox';
import { PackOverview } from './PackOverview';
import { ProductionPanel } from './ProductionPanel';
import { PublishReview } from './PublishReview';
import { PublishRiskList } from './PublishRiskList';
import { assessContentRisks, type PublishRisk } from '../utils/publishRisk';
import { packsInScope } from '../utils/brandScope';
import { ReelsStoryboard } from './ReelsStoryboard';
import { StatusChip } from './StatusChip';
import { PaidTag } from './CostTag';

interface ApprovalQueueProps {
  brands: BrandProfile[];
  packs: ContentPack[];
  // 'all' or a brand id, from the sidebar brand picker.
  brandScope: string;
  // From /api/health; undefined when unknown, so no posting note is shown.
  zernioConfigured?: boolean;
  selectedPackId: string | null;
  onSelectPack: (packId: string | null) => void;
  onUpdatePack: (pack: ContentPack) => void;
  onFlushPackSave: (packId: string) => Promise<void>;
  onUpdateStatus: (
    packId: string,
    status: QueueStatus,
    scheduledFor?: string,
    options?: { persist?: boolean },
  ) => Promise<void>;
  onDeletePack: (packId: string) => Promise<void>;
  onPacksSynced: (packs: ContentPack[]) => void;
  onSaveBrand?: (brand: BrandProfile) => void;
  onNavigateCreate: () => void;
}

export function ApprovalQueue({
  brands,
  packs,
  brandScope,
  zernioConfigured,
  selectedPackId,
  onSelectPack,
  onUpdatePack,
  onFlushPackSave,
  onUpdateStatus,
  onDeletePack,
  onPacksSynced,
  onSaveBrand,
  onNavigateCreate,
}: ApprovalQueueProps) {
  const { language, t, fmt } = useLanguage();
  const [statusFilter, setStatusFilter] = useState<'all' | QueueStatus>('all');
  const [activeTab, setActiveTab] = useState<PlatformTab>('x');
  const [showOverview, setShowOverview] = useState(true);
  const [listCollapsed, setListCollapsed] = useState(false);
  const [planMenuOpen, setPlanMenuOpen] = useState(false);
  const packsRef = useRef(packs);
  packsRef.current = packs;
  // For results that arrive after an await: apply them to the pack as it is now, not as it was.
  const patchPack = (packId: string, patch: (latest: ContentPack) => ContentPack) => {
    const latest = packsRef.current.find((p) => p.id === packId);
    if (latest) onUpdatePack(patch(latest));
  };
  const patchRenderedXPost = (
    packId: string,
    snapshot: NonNullable<ContentPack['xPost']>,
    rendered: NonNullable<ContentPack['xPost']>,
  ) =>
    patchPack(packId, (latest) =>
      latest.xPost ? { ...latest, xPost: mergeRenderedXPost(latest.xPost, snapshot, rendered) } : latest,
    );
  const [isSharpening, setIsSharpening] = useState(false);
  const [isGeneratingSingleFormat, setIsGeneratingSingleFormat] = useState(false);
  const [singleFormatError, setSingleFormatError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [sharpenError, setSharpenError] = useState<string | null>(null);
  const [showFounderNote, setShowFounderNote] = useState(false);
  const [copiedXPost, setCopiedXPost] = useState(false);
  const [schedulePopoverOpen, setSchedulePopoverOpen] = useState(false);
  const [pendingRisks, setPendingRisks] = useState<PublishRisk[] | null>(null);
  const [confirmUnmarkPosted, setConfirmUnmarkPosted] = useState(false);
  const [confirmDeletePack, setConfirmDeletePack] = useState(false);
  const [scheduleInput, setScheduleInput] = useState<string>(() => getDefaultScheduleInputValue());
  const [scheduleTargets, setScheduleTargets] = useState<PublishTarget[]>([]);
  const [publishPreview, setPublishPreview] = useState<PublishPreview | null>(null);
  const [remotePosts, setRemotePosts] = useState<RemotePostView[]>([]);
  const [remoteVersion, setRemoteVersion] = useState(0);
  const schedulePopoverRef = useRef<HTMLDivElement | null>(null);

  // Cost breakdown popover state (hover previews, click pins open cleanly)
  const [costHovered, setCostHovered] = useState(false);
  const [costPinned, setCostPinned] = useState(false);
  const costBreakdownOpen = costHovered || costPinned;
  const costPopoverRef = useRef<HTMLDivElement | null>(null);

  // 3 Hook Variations state (scoped per platform)
  const [isGeneratingHooks, setIsGeneratingHooks] = useState(false);
  const [hooksError, setHooksError] = useState<string | null>(null);
  const [hookVariations, setHookVariations] = useState<{
    packId: string;
    platform: 'x' | 'reels';
    items: HookVariation[];
  } | null>(null);

  const statusFilters: Array<{ id: 'all' | QueueStatus; label: string }> = [
    { id: 'all', label: t.queue.statusAll },
    { id: 'draft', label: t.queue.statusDraft },
    { id: 'approved', label: t.queue.statusApproved },
    { id: 'scheduled', label: t.queue.statusScheduled },
    { id: 'posted', label: t.queue.statusPosted },
    { id: 'rejected', label: t.queue.statusRejected },
  ];

  const remoteStatusLabels: Record<RemotePostView['status'], string> = {
    scheduled: t.publish.remoteScheduled,
    published: t.publish.remotePublished,
    failed: t.publish.remoteFailed,
    cancelled: t.publish.remoteCancelled,
  };

  const brandMap = useMemo(() => {
    const map = new Map<string, BrandProfile>();
    brands.forEach((b) => map.set(b.id, b));
    return map;
  }, [brands]);

  const statusCounts = useMemo(() => {
    const scoped = packsInScope(packs, brandScope);
    return {
      all: scoped.length,
      draft: scoped.filter((p) => p.status === 'draft').length,
      approved: scoped.filter((p) => p.status === 'approved').length,
      scheduled: scoped.filter((p) => p.status === 'scheduled').length,
      posted: scoped.filter((p) => p.status === 'posted').length,
      rejected: scoped.filter((p) => p.status === 'rejected').length,
    };
  }, [packs, brandScope]);

  const filteredPacks = useMemo(() => {
    return packs.filter((pack) => {
      if (brandScope !== 'all' && pack.brandId !== brandScope) return false;
      if (statusFilter !== 'all' && pack.status !== statusFilter) return false;
      return true;
    });
  }, [packs, brandScope, statusFilter]);

  const selectedPack = useMemo(() => {
    if (selectedPackId) {
      const found = filteredPacks.find((p) => p.id === selectedPackId);
      if (found) return found;
    }
    return filteredPacks[0] ?? null;
  }, [filteredPacks, selectedPackId]);

  const selectedBrand = selectedPack ? brandMap.get(selectedPack.brandId) ?? brands[0] : undefined;

  useEffect(() => {
    if (!selectedPack) return;
    setShowOverview(!selectedPack.production);
    if (selectedPack.production) setActiveTab('reels');
    else if (selectedPack.xPost) setActiveTab('x');
    else if (selectedPack.carousel) setActiveTab('carousel');
    else if (selectedPack.reels) setActiveTab('reels');
  }, [selectedPack?.id]);

  useEffect(() => {
    setSharpenError(null);
    setHooksError(null);
    setSingleFormatError(null);
  }, [selectedPack?.id, activeTab]);

  useEffect(() => {
    setShowFounderNote(false);
    setSchedulePopoverOpen(false);
    setCostHovered(false);
    setCostPinned(false);
    setCopiedXPost(false);
    setConfirmUnmarkPosted(false);
    setConfirmDeletePack(false);
    setPlanMenuOpen(false);
  }, [selectedPack?.id]);

  useEffect(() => {
    if (!schedulePopoverOpen && !costPinned && !planMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      // The publish preview opens over the popover; clicks inside it must not close the popover.
      if (
        schedulePopoverOpen &&
        !publishPreview &&
        schedulePopoverRef.current &&
        !schedulePopoverRef.current.contains(event.target as Node)
      ) {
        setSchedulePopoverOpen(false);
      }
      if (planMenuOpen && schedulePopoverRef.current && !schedulePopoverRef.current.contains(event.target as Node)) {
        setPlanMenuOpen(false);
      }
      if (
        costPinned &&
        costPopoverRef.current &&
        !costPopoverRef.current.contains(event.target as Node)
      ) {
        setCostPinned(false);
        setCostHovered(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && publishPreview) {
        setPublishPreview(null);
        return;
      }
      if (event.key === 'Escape') {
        setSchedulePopoverOpen(false);
        setPlanMenuOpen(false);
        setCostPinned(false);
        setCostHovered(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [schedulePopoverOpen, costPinned, planMenuOpen, publishPreview]);

  const guardrails = useMemo(() => {
    if (!selectedPack || !selectedBrand) return null;
    return evaluatePackGuardrails(selectedPack, selectedBrand.forbiddenWords, {
      angle: selectedPack.angle,
      outputLanguage: selectedBrand.outputLanguage,
    });
  }, [selectedPack, selectedBrand]);
  const guardrailWarningCount = guardrails ? countGuardrailWarnings(guardrails) : 0;
  const contentRisks = useMemo(
    () => (selectedPack ? assessContentRisks(selectedPack, packs) : []),
    [selectedPack, packs],
  );
  const checksCount = guardrailWarningCount + contentRisks.length;
  const hasRedRisk = contentRisks.some((risk) => risk.severity === 'red');

  const costEstimate = useMemo(() => {
    if (!selectedPack || !guardrails) return null;
    return estimatePackCost(selectedPack, guardrails);
  }, [selectedPack, guardrails]);

  const actionStates = selectedPack ? packActions(selectedPack.status) : [];
  const hasAction = (action: PackAction) => actionStates.some((a) => a.action === action);
  const actionBar = actionBarModel(selectedPack?.status ?? 'draft', zernioConfigured);

  const showNotice = (msg: string) => {
    setActionNotice(msg);
    window.setTimeout(() => {
      setActionNotice((current) => (current === msg ? null : current));
    }, 3200);
  };

  const selectedPackKey = selectedPack?.id;
  const selectedPackStatus = selectedPack?.status;
  useEffect(() => {
    if (!selectedPackKey) {
      setRemotePosts([]);
      return;
    }
    let active = true;
    publishAdapter
      .getRemotePosts(selectedPackKey)
      .then((rows) => {
        if (active) setRemotePosts(rows);
      })
      .catch(() => {
        if (active) setRemotePosts([]);
      });
    return () => {
      active = false;
    };
  }, [selectedPackKey, selectedPackStatus, remoteVersion]);

  // Status changes and deletes can be refused while a Zernio post cannot be cancelled.
  const changeStatus = async (status: QueueStatus, notice: string) => {
    if (!selectedPack) return;
    try {
      await onUpdateStatus(selectedPack.id, status);
      showNotice(notice);
    } catch (err) {
      showNotice(publishErrorText(t, err, String(err)));
    }
  };

  const handleDeleteSelectedPack = async () => {
    if (!selectedPack) return;
    try {
      await onDeletePack(selectedPack.id);
    } catch (err) {
      showNotice(fmt(t.publish.deleteFailed, { error: publishErrorText(t, err, String(err)) }));
    }
  };

  const handleRefreshRemote = async () => {
    try {
      onPacksSynced(await publishAdapter.syncRemote());
      setRemoteVersion((v) => v + 1);
      showNotice(t.publish.remoteRefreshed);
    } catch (err) {
      showNotice(publishErrorText(t, err, String(err)));
    }
  };

  const handleMoveXLinksToReply = () => {
    if (!selectedPack?.xPost) return;
    const { xPost: cleaned, movedLinks } = extractAndMoveXLinks(selectedPack.xPost);
    if (movedLinks.length === 0) return;
    onUpdatePack({
      ...selectedPack,
      xPost: cleaned,
      updatedAt: new Date().toISOString(),
    });
    showNotice(fmt(t.queue.movedLinksNotice, { count: movedLinks.length }));
  };

  const handleGenerateSingleFormat = async (platform: PlatformTab) => {
    if (!selectedPack || !selectedBrand) return;
    setIsGeneratingSingleFormat(true);
    setSingleFormatError(null);
    try {
      const targetFormats = {
        xPost: platform === 'x',
        carousel: platform === 'carousel',
        reels: platform === 'reels',
      };
      const sourceText =
        selectedPack.sourceInput?.trim() ||
        selectedPack.xPost?.mainPost ||
        selectedPack.carousel?.caption ||
        selectedPack.reels?.caption ||
        selectedPack.title;
      const generated = await generateContentPack({
        brand: selectedBrand,
        formats: targetFormats,
        textInput: sourceText,
        angle: selectedPack.angle ?? 'auto',
      });

      const patched: ContentPack = {
        ...selectedPack,
        formats: {
          ...selectedPack.formats,
          ...(platform === 'x' ? { xPost: true } : {}),
          ...(platform === 'carousel' ? { carousel: true } : {}),
          ...(platform === 'reels' ? { reels: true } : {}),
        },
        ...(platform === 'x' && generated.xPost ? { xPost: generated.xPost } : {}),
        ...(platform === 'carousel' && generated.carousel ? { carousel: generated.carousel } : {}),
        ...(platform === 'reels' && generated.reels ? { reels: generated.reels } : {}),
        angle: generated.angle ?? selectedPack.angle,
        quality: undefined,
        updatedAt: new Date().toISOString(),
      };
      onUpdatePack(patched);
      showNotice(
        platform === 'x'
          ? t.queue.singleFormatNoticeX
          : platform === 'carousel'
            ? t.queue.singleFormatNoticeCarousel
            : t.queue.singleFormatNoticeReels,
      );
    } catch (err) {
      setSingleFormatError(
        err instanceof Error ? err.message : t.queue.singleFormatErrorFallback,
      );
    } finally {
      setIsGeneratingSingleFormat(false);
    }
  };

  const handleSharpen = async () => {
    if (!selectedPack || !selectedBrand) return;
    setIsSharpening(true);
    setSharpenError(null);
    try {
      const patched = await sharpenPlatformCopy({
        brand: selectedBrand,
        platform: activeTab,
        pack: selectedPack,
      });
      onUpdatePack({
        ...selectedPack,
        ...patched,
        updatedAt: new Date().toISOString(),
      });
      showNotice(
        activeTab === 'x'
          ? t.queue.sharpenNoticeX
          : activeTab === 'carousel'
            ? t.queue.sharpenNoticeCarousel
            : t.queue.sharpenNoticeReels,
      );
    } catch (err) {
      setSharpenError(err instanceof Error ? err.message : t.queue.sharpenErrorFallback);
    } finally {
      setIsSharpening(false);
    }
  };

  const formatScheduledDate = (isoString: string) => {
    const parsed = new Date(isoString);
    if (Number.isNaN(parsed.getTime())) return isoString;
    return parsed.toLocaleString(language === 'TR' ? 'tr-TR' : 'en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const handleOpenSchedulePopover = () => {
    if (!selectedPack) return;
    const existing = isoToDatetimeLocal(selectedPack.scheduledFor);
    setScheduleInput(existing ?? getDefaultScheduleInputValue());
    setScheduleTargets(availableTargets(selectedPack));
    setPendingRisks(null);
    setSchedulePopoverOpen((prev) => !prev);
  };

  const scheduleIso = (): string | undefined => {
    const parsedDate = scheduleInput ? new Date(scheduleInput) : null;
    return parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : undefined;
  };

  const handlePreviewPublish = async () => {
    if (!selectedPack) return;
    try {
      setPublishPreview(await publishAdapter.previewViaServer(selectedPack, scheduleIso(), scheduleTargets));
    } catch (err) {
      showNotice(publishErrorText(t, err, String(err)));
    }
  };

  const toggleScheduleTarget = (target: PublishTarget) => {
    setScheduleTargets((prev) => (prev.includes(target) ? prev.filter((x) => x !== target) : [...prev, target]));
    setPendingRisks(null);
  };

  const submitSchedule = async (acceptRisks: boolean) => {
    if (!selectedPack || !selectedBrand) return;
    try {
      const result = await publishAdapter.scheduleViaServer(selectedPack, scheduleIso(), {
        acceptRisks,
        targets: scheduleTargets,
      });
      setPendingRisks(null);
      // /api/publish/schedule already persisted status='scheduled' in SQLite
      void onUpdateStatus(selectedPack.id, 'scheduled', result.scheduledFor, { persist: false });
      setSchedulePopoverOpen(false);
      setRemoteVersion((v) => v + 1);
      const failed = result.results.filter((r) => !r.ok);
      if (result.mode === 'zernio-live' && failed.length > 0) {
        showNotice(
          fmt(t.publish.noticeScheduledPartial, {
            date: formatScheduledDate(result.scheduledFor),
            ok: result.dispatchedTargets,
            failed: failed.map((r) => `${publishTargetLabel(t, r.target)} (${r.error ?? r.code ?? ''})`).join(', '),
          }),
        );
      } else if (result.mode === 'zernio-live') {
        showNotice(
          fmt(t.queue.noticeScheduledLive, {
            date: formatScheduledDate(result.scheduledFor),
            count: result.dispatchedTargets,
          }),
        );
      } else {
        showNotice(fmt(t.queue.noticeScheduled, { date: formatScheduledDate(result.scheduledFor) }));
      }
    } catch (err) {
      if (err instanceof PublishRiskError) {
        setPendingRisks(err.risks);
        return;
      }
      setSchedulePopoverOpen(false);
      showNotice(publishErrorText(t, err, t.queue.noticeScheduleError));
    }
  };

  const handleConfirmSchedule = (e: React.FormEvent) => {
    e.preventDefault();
    void submitSchedule(false);
  };

  const handleCopyXPost = async () => {
    if (!selectedPack?.xPost) return;
    try {
      await navigator.clipboard.writeText(formatXPostForClipboard(selectedPack.xPost));
      setCopiedXPost(true);
      window.setTimeout(() => setCopiedXPost(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  };

  const handleSaveToBrandExamples = () => {
    if (!selectedPack?.xPost?.mainPost.trim() || !selectedBrand || !onSaveBrand) return;
    const candidate = selectedPack.xPost.mainPost.trim();
    if (selectedBrand.examplePosts.some((p) => p.trim() === candidate)) {
      showNotice(fmt(t.queue.saveToExamplesExists, { brand: selectedBrand.name }));
      return;
    }
    const nextExamples = [candidate, ...selectedBrand.examplePosts].slice(0, 8);
    onSaveBrand({
      ...selectedBrand,
      examplePosts: nextExamples,
    });
    showNotice(fmt(t.queue.saveToExamplesDone, { brand: selectedBrand.name }));
  };

  const handleGenerateHooks = async (platform: 'x' | 'reels') => {
    if (!selectedPack || !selectedBrand) return;
    setIsGeneratingHooks(true);
    setHooksError(null);
    try {
      const items = await generateHookVariations({
        brand: selectedBrand,
        platform,
        pack: selectedPack,
      });
      setHookVariations({
        packId: selectedPack.id,
        platform,
        items,
      });
    } catch (err) {
      setHooksError(err instanceof Error ? err.message : t.queue.hooksErrorFallback);
    } finally {
      setIsGeneratingHooks(false);
    }
  };

  const handleApplyHook = (platform: 'x' | 'reels', hook: HookVariation) => {
    if (!selectedPack) return;
    if (platform === 'x' && selectedPack.xPost) {
      onUpdatePack({
        ...selectedPack,
        xPost: {
          ...selectedPack.xPost,
          mainPost: hook.text,
        },
        updatedAt: new Date().toISOString(),
      });
      showNotice(t.queue.hookAppliedX);
    } else if (platform === 'reels' && selectedPack.reels && selectedPack.reels.scenes.length > 0) {
      const nextScenes = selectedPack.reels.scenes.map((scene, idx) =>
        idx === 0
          ? {
              ...scene,
              onScreenText: hook.text,
              voiceover: hook.voiceover || scene.voiceover,
            }
          : scene,
      );
      onUpdatePack({
        ...selectedPack,
        reels: {
          ...selectedPack.reels,
          scenes: nextScenes,
        },
        updatedAt: new Date().toISOString(),
      });
      showNotice(t.queue.hookAppliedReels);
    }
  };

  const hookAngleLabels: Record<HookAngle, string> = {
    contrarian: t.queue.hookAngleContrarian,
    metric: t.queue.hookAngleMetric,
    story: t.queue.hookAngleStory,
  };

  const activeHookPanel =
    selectedPack &&
    hookVariations &&
    hookVariations.packId === selectedPack.id &&
    hookVariations.platform === activeTab
      ? hookVariations.items
      : null;

  const handleDownloadWorkerJson = () => {
    if (!selectedPack || !selectedBrand) return;
    const bundle = publishAdapter.buildCompleteWorkerBundle(selectedPack, selectedBrand);
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${slugifyFilename(`${selectedBrand.name}-${selectedPack.title}`)}-worker.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showNotice(t.queue.noticeDownloaded);
  };

  const updateXPost = (patch: Partial<NonNullable<ContentPack['xPost']>>) => {
    if (!selectedPack || !selectedPack.xPost) return;
    onUpdatePack({
      ...selectedPack,
      xPost: { ...selectedPack.xPost, ...patch },
    });
  };

  const updateThreadReply = (index: number, value: string) => {
    if (!selectedPack?.xPost) return;
    const nextThread = selectedPack.xPost.thread.map((item, idx) =>
      idx === index ? value : item,
    );
    updateXPost({ thread: nextThread });
  };

  const addThreadReply = () => {
    if (!selectedPack?.xPost) return;
    updateXPost({ thread: [...selectedPack.xPost.thread, ''] });
  };

  const removeThreadReply = (index: number) => {
    if (!selectedPack?.xPost) return;
    updateXPost({
      thread: selectedPack.xPost.thread.filter((_, idx) => idx !== index),
    });
  };

  const [isGeneratingXVisual, setIsGeneratingXVisual] = useState(false);
  const [isRenderingXCard, setIsRenderingXCard] = useState(false);
  const [isUploadingXVisual, setIsUploadingXVisual] = useState(false);
  const [showXPosterEditor, setShowXPosterEditor] = useState(false);
  const [xVisualError, setXVisualError] = useState<string | null>(null);

  const handleGenerateXAiImage = async () => {
    if (!selectedPack?.xPost || !selectedBrand) return;
    setIsGeneratingXVisual(true);
    setXVisualError(null);
    try {
      const aspectRatio = selectedPack.xPost.mediaAspectRatio ?? '16:9';
      const aiImage = await generateBrandImage({
        brand: selectedBrand,
        prompt: selectedPack.xPost.visualPrompt?.trim() || undefined,
        contextText: selectedPack.xPost.mainPost,
        aspectRatio,
        target: 'x',
      });
      // Automatically composite the AI artwork + crisp brand headline + logo into a ready-to-post X card
      const packWithAiVisual: ContentPack = {
        ...selectedPack,
        xPost: {
          ...selectedPack.xPost,
          mediaPath: aiImage.mediaPath,
          mediaPublicUrl: aiImage.mediaPublicUrl,
          rawMediaPath: aiImage.mediaPath,
          mediaAspectRatio: aspectRatio,
        },
      };
      const card = await renderAdapter.renderXCard(packWithAiVisual, selectedBrand, {
        aspectRatio,
        style: selectedPack.xPost.mediaStyle ?? 'poster',
      });
      patchRenderedXPost(
        selectedPack.id,
        selectedPack.xPost,
        applyXCardResult({ ...selectedPack.xPost, rawMediaPath: aiImage.mediaPath }, card),
      );
    } catch (err) {
      setXVisualError(err instanceof Error ? err.message : t.carousel.xGenerateError);
    } finally {
      setIsGeneratingXVisual(false);
    }
  };

  const handleRenderXCard = async () => {
    if (!selectedPack?.xPost || !selectedBrand) return;
    setIsRenderingXCard(true);
    setXVisualError(null);
    try {
      const aspectRatio = selectedPack.xPost.mediaAspectRatio ?? '16:9';
      const style = selectedPack.xPost.mediaStyle ?? 'poster';
      const result = await renderAdapter.renderXCard(selectedPack, selectedBrand, {
        aspectRatio,
        style,
      });
      patchRenderedXPost(
        selectedPack.id,
        selectedPack.xPost,
        applyXCardResult({ ...selectedPack.xPost, mediaStyle: style }, result),
      );
    } catch (err) {
      setXVisualError(err instanceof Error ? err.message : t.carousel.xRenderCardError);
    } finally {
      setIsRenderingXCard(false);
    }
  };

  const handleUploadXVisual = async (file: File) => {
    setIsUploadingXVisual(true);
    setXVisualError(null);
    try {
      const uploaded = await renderAdapter.uploadSceneMedia(file);
      patchPack(selectedPack.id, (latest) =>
        latest.xPost
          ? {
              ...latest,
              xPost: {
                ...latest.xPost,
                mediaPath: uploaded.mediaPath,
                mediaPublicUrl: uploaded.mediaPublicUrl,
                rawMediaPath: uploaded.mediaPath,
                renderFingerprint: undefined,
              },
            }
          : latest,
      );
    } catch (err) {
      setXVisualError(err instanceof Error ? err.message : t.carousel.xUploadError);
    } finally {
      setIsUploadingXVisual(false);
    }
  };

  return (
    <div className="space-y-5 pb-24">
      {/* Top Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {/* Status Segmented Filter */}
          <div
            role="group"
            aria-label={t.queue.filterStatusAria}
            className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#EFEFEF] p-1"
          >
            {statusFilters.map((item) => {
              const active = statusFilter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStatusFilter(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white text-[#111111] shadow-xs'
                      : 'text-[#666666] hover:text-[#111111]'
                  }`}
                >
                  <span>{item.label}</span>
                  <span className="font-mono text-xs tabular-nums text-[#666666]">
                    {statusCounts[item.id]}
                  </span>
                </button>
              );
            })}
          </div>
          {filteredPacks.length > 0 && (
            <button
              type="button"
              onClick={() => setListCollapsed((prev) => !prev)}
              aria-pressed={listCollapsed}
              className="hidden lg:inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#232C3F] px-3 text-[13px] font-medium text-[#94A3B8] transition-colors hover:border-[#374561] hover:text-[#F1F5F9]"
            >
              {listCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
              <span>{listCollapsed ? t.queue.showList : t.queue.hideList}</span>
            </button>
          )}
        </div>

        {actionNotice && (
          <div
            role="status"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-1.5 text-xs font-medium text-[#15803D]"
          >
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>{actionNotice}</span>
          </div>
        )}
      </div>

      {/* Master-Detail List View */}
      {filteredPacks.length === 0 ? (
        <div className="rounded-xl border border-[#EAEAEA] bg-white px-6 py-16 text-center">
          <h3 className="font-display text-base font-semibold text-[#111111]">
            {t.queue.emptyHeading}
          </h3>
          <p className="mt-1.5 text-sm text-[#666666]">{t.queue.emptyBody}</p>
          <button
            type="button"
            onClick={onNavigateCreate}
            className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-[#111111] px-4 py-2 text-xs font-medium text-white hover:bg-[#262626] transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t.queue.createNewPack}</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Master List */}
          {!listCollapsed && (
          <div className="lg:col-span-4 space-y-2 lg:sticky lg:top-6 lg:max-h-[calc(100vh-48px)] lg:overflow-y-auto lg:pr-1">
            {filteredPacks.map((pack) => {
              const brand = brandMap.get(pack.brandId);
              const isSelected = selectedPack?.id === pack.id;
              const formats = [
                pack.xPost ? 'X' : null,
                pack.carousel ? fmt(t.queue.slidesShort, { count: pack.carousel.slides.length }) : null,
                pack.reels ? t.queue.reelShort : null,
              ].filter(Boolean);
              return (
                <button
                  key={pack.id}
                  type="button"
                  onClick={() => onSelectPack(pack.id)}
                  aria-current={isSelected ? 'true' : undefined}
                  className={`w-full rounded-xl border px-3.5 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] ${
                    isSelected ? 'border-[#3B82F6] bg-[#151C2B]' : 'border-[#232C3F] bg-[#121722] hover:border-[#374561]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[13px]">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-[#374561]"
                        style={{ backgroundColor: brand?.accentColor ?? '#7C8EA6' }}
                        aria-hidden="true"
                      />
                      <span className="truncate text-[#CBD5E1]">{brand?.name ?? t.common.unknownBrand}</span>
                    </span>
                    <StatusChip status={pack.status} />
                  </div>
                  <div className="mt-1.5 line-clamp-2 text-sm font-semibold leading-snug text-[#F1F5F9]">{pack.title}</div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[13px] text-[#94A3B8]">
                    <span>{formats.join(' · ')}</span>
                    {pack.sourceType === 'audio' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{t.queue.sourceVoice}</span>
                      </>
                    )}
                    {pack.status === 'scheduled' && pack.scheduledFor && (
                      <span className="inline-flex items-center gap-1 font-mono text-[#93C5FD]">
                        <CalendarClock className="h-3 w-3 shrink-0" />
                        {formatScheduledDate(pack.scheduledFor)}
                      </span>
                    )}
                    {pack.status === 'posted' && pack.postedAt && (
                      <span className="inline-flex items-center gap-1 font-mono text-[#C4B5FD]">
                        <CheckCircle2 className="h-3 w-3 shrink-0" />
                        {formatScheduledDate(pack.postedAt)}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
          )}

          {/* Right Detail Inspector & Live Editor */}
          {selectedPack && selectedBrand && guardrails && (
            <div className={`${listCollapsed ? 'lg:col-span-12' : 'lg:col-span-8'} rounded-xl border border-[#EAEAEA] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.03)]`}>
              {/* Pack Title & Metadata Header */}
              <div className="rounded-t-xl border-b border-[#EAEAEA] px-5 py-4 space-y-3 bg-white">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#666666]">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: selectedBrand.accentColor }}
                        aria-hidden="true"
                      />
                      <span className="font-medium text-[#111111]">{selectedBrand.name}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{selectedBrand.outputLanguage}</span>
                      <span aria-hidden="true">·</span>
                      <StatusChip status={selectedPack.status} />
                      {selectedPack.status === 'scheduled' && selectedPack.scheduledFor && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            data-testid="pack-scheduled-badge"
                            className="inline-flex items-center gap-1 text-[13px] tabular-nums text-[#2563EB]"
                          >
                            <CalendarClock className="h-3 w-3 shrink-0" />
                            <span>
                              {fmt(t.queue.scheduledForBadge, {
                                date: formatScheduledDate(selectedPack.scheduledFor),
                              })}
                            </span>
                          </span>
                        </>
                      )}
                      {selectedPack.status === 'posted' && selectedPack.postedAt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            data-testid="pack-posted-badge"
                            className="inline-flex items-center gap-1 text-[13px] tabular-nums text-[#6D28D9]"
                          >
                            <CheckCircle2 className="h-3 w-3 shrink-0" />
                            <span>{fmt(t.queue.postedOnBadge, { date: formatScheduledDate(selectedPack.postedAt) })}</span>
                          </span>
                        </>
                      )}
                    </div>
                    <h2 className="mt-1.5 font-display text-lg font-semibold text-[#111111]">
                      {selectedPack.title}
                    </h2>
                  </div>

                  <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
                    {/* Live Pay-Per-Use Cost Estimator Chip */}
                    {costEstimate && (
                      <div
                        className="relative"
                        ref={costPopoverRef}
                        onMouseEnter={() => setCostHovered(true)}
                        onMouseLeave={() => setCostHovered(false)}
                      >
                        <button
                          type="button"
                          data-testid="pack-cost-chip"
                          aria-expanded={costBreakdownOpen}
                          onClick={() => setCostPinned((prev) => !prev)}
                          className={`rounded-md border px-2.5 py-1.5 font-mono text-[13px] font-medium tabular-nums text-[#111111] transition-colors whitespace-nowrap ${
                            costPinned
                              ? 'border-[#111111] bg-white'
                              : 'border-[#EAEAEA] bg-[#FAFAFA] hover:border-[#111111] hover:bg-white'
                          }`}
                        >
                          {fmt(t.queue.costEstChip, {
                            amount: costEstimate.totalUsd.toFixed(2),
                          })}
                        </button>

                        {costBreakdownOpen && (
                          <div className="absolute right-0 top-full pt-2 z-30">
                            <div
                              role="dialog"
                              aria-label={t.queue.costBreakdownTitle}
                              className="w-72 rounded-xl border border-[#EAEAEA] bg-white p-3.5 shadow-[0_12px_30px_rgba(0,0,0,0.08)] space-y-2.5"
                            >
                            <div className="text-[13px] font-semibold text-[#111111]">
                              {t.queue.costBreakdownTitle}
                            </div>
                            <div className="space-y-1.5 text-xs">
                              <div className="flex items-center justify-between gap-2 text-[#666666]">
                                <span>
                                  {t.queue.costXApi}{' '}
                                  {selectedPack.xPost && (
                                    <span className="text-xs text-[#999999]">
                                      (
                                      {guardrails.hasLinkInMainXPost
                                        ? t.queue.costXLinkFee
                                        : t.queue.costXLinkFree}
                                      )
                                    </span>
                                  )}
                                </span>
                                <span className="font-mono tabular-nums text-[#111111]">
                                  ${costEstimate.xApiUsd.toFixed(3)}
                                </span>
                              </div>

                              <div className="flex items-center justify-between gap-2 text-[#666666]">
                                <span>
                                  {t.queue.costLocalRender}{' '}
                                  <span className="text-xs text-[#999999]">
                                    ({t.queue.costLocalPlaywright})
                                  </span>
                                </span>
                                <span className="font-mono tabular-nums text-[#15803D]">
                                  $0.00
                                </span>
                              </div>

                              <div className="flex items-center justify-between gap-2 text-[#666666]">
                                <span>
                                  {t.queue.costFalTts}{' '}
                                  <span className="text-xs text-[#999999]">
                                    ({fmt(t.queue.costFalTtsChars, { chars: costEstimate.ttsChars })})
                                  </span>
                                </span>
                                <span className="font-mono tabular-nums text-[#111111]">
                                  ${costEstimate.reelsTtsUsd.toFixed(3)}
                                </span>
                              </div>

                              <div className="flex items-center justify-between gap-2 text-[#666666]">
                                <span>
                                  {t.queue.costFalBroll}{' '}
                                  <span className="text-xs text-[#999999]">
                                    (
                                    {fmt(t.queue.costFalBrollMeta, {
                                      count: costEstimate.brollScenesCount,
                                      sec: costEstimate.brollSeconds,
                                    })}
                                    )
                                  </span>
                                </span>
                                <span className="font-mono tabular-nums text-[#111111]">
                                  ${costEstimate.reelsBrollUsd.toFixed(2)}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center justify-between border-t border-[#EAEAEA] pt-2 text-xs font-semibold text-[#111111]">
                              <span>{t.queue.costTotal}</span>
                              <span className="font-mono tabular-nums">
                                ${costEstimate.totalUsd.toFixed(3)}
                              </span>
                            </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {confirmDeletePack ? (
                      <ConfirmBox
                        message={fmt(t.queue.deletePackConfirm, { title: selectedPack.title })}
                        confirmLabel={t.queue.deletePackConfirmButton}
                        onCancel={() => setConfirmDeletePack(false)}
                        onConfirm={() => {
                          setConfirmDeletePack(false);
                          void handleDeleteSelectedPack();
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeletePack(true)}
                        aria-label={fmt(t.queue.deletePackAria, { title: selectedPack.title })}
                        className="rounded-md p-2 text-[#999999] hover:bg-[#FAFAFA] hover:text-[#DC2626] transition-colors"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-start gap-2">
                    {selectedPack.angle && (
                      <span
                        data-testid="post-angle-badge"
                        className="inline-flex h-[30px] items-center rounded-md bg-[#181F2E] px-2.5 text-[13px] text-[#CBD5E1]"
                      >
                        {fmt(t.queue.postAngleBadge, { angle: postAngleLabel(t, selectedPack.angle) })}
                      </span>
                    )}
                    {selectedPack.quality && (
                      <details data-testid="quality-details" className="group open:basis-full">
                        <summary
                          title={t.queue.qualityFirstDraft}
                          className={`inline-flex cursor-pointer list-none items-center gap-1 rounded px-2 py-0.5 font-mono text-xs ${
                            qualityAverage(selectedPack.quality) < 3.5
                              ? 'bg-[#FFFBEB] text-[#B45309]'
                              : 'bg-[#F0FDF4] text-[#15803D]'
                          }`}
                        >
                          {fmt(t.queue.qualityBadge, { score: qualityAverage(selectedPack.quality).toFixed(1) })}
                          <ChevronDown className="h-3 w-3 transition-transform group-open:rotate-180" />
                        </summary>
                        <div className="mt-2 space-y-1.5 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3 py-2.5 text-xs text-[#111111]">
                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#666666]">
                            <span>{t.queue.qualityHook} {selectedPack.quality.hook}</span>
                            <span>{t.queue.qualitySpecificity} {selectedPack.quality.specificity}</span>
                            <span>{t.queue.qualityValue} {selectedPack.quality.value}</span>
                            <span>{t.queue.qualityShareability} {selectedPack.quality.shareability}</span>
                          </div>
                          {selectedPack.quality.notes.length > 0 && (
                            <div>
                              <div className="font-medium">{t.queue.qualityNotes}</div>
                              <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-[#444444]">
                                {selectedPack.quality.notes.map((note, idx) => (
                                  <li key={idx}>{note}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                          <p className="text-xs text-[#999999]">
                            {selectedPack.quality.revised ? `${t.queue.qualityRevised} · ` : ''}
                            {t.queue.qualityFirstDraft}
                          </p>
                        </div>
                      </details>
                    )}
                {/* Built-in Anti-AI-Slop Guardrail Bar */}
                <details data-testid="guardrail-details" className="group open:basis-full">
                  <summary
                    className={`inline-flex cursor-pointer list-none items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium ${
                      checksCount === 0
                        ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                        : hasRedRisk
                          ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
                          : 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]'
                    }`}
                  >
                    {checksCount === 0 ? (
                      <ShieldCheck className="h-3.5 w-3.5" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {checksCount === 0
                        ? t.queue.checksClean
                        : fmt(t.queue.checksWarnings, { count: checksCount })}
                    </span>
                    <ChevronDown className="h-3 w-3 transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="mt-2">
                {contentRisks.length > 0 && (
                  <div className="mb-2 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3.5 py-2.5">
                    <PublishRiskList risks={contentRisks} />
                  </div>
                )}
                <div
                  data-testid="guardrail-bar"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3.5 py-2.5"
                >
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                    {guardrails.forbiddenMatches.length === 0 ? (
                      <span className="inline-flex items-center gap-1.5 text-[#15803D] font-medium">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        <span>{t.queue.guardrailClean}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-[#B45309] font-medium">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        <span>
                          {fmt(t.queue.guardrailDetected, {
                            count: guardrails.forbiddenMatches.length,
                          })}{' '}
                          <span>
                            {Array.from(
                              new Set(guardrails.forbiddenMatches.map((m) => m.word)),
                            ).join(', ')}
                          </span>
                        </span>
                      </span>
                    )}

                    {guardrails.promoOutsideOffer.length > 0 && (
                      <span
                        data-testid="promo-outside-offer-warning"
                        className="inline-flex items-center gap-1.5 text-[#B45309] font-medium"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />
                        <span>
                          {fmt(t.queue.promoOutsideOfferWarning, {
                            items: Array.from(new Set(guardrails.promoOutsideOffer.map((m) => m.match))).join(', '),
                          })}
                        </span>
                      </span>
                    )}
                    {guardrails.formalAddressMatches.length > 0 && (
                      <span
                        data-testid="formal-address-warning"
                        className="inline-flex items-center gap-1.5 text-[#B45309] font-medium"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />
                        <span>
                          {fmt(t.queue.formalAddressWarning, {
                            items: Array.from(new Set(guardrails.formalAddressMatches.map((m) => m.word))).join(', '),
                          })}
                        </span>
                      </span>
                    )}

                    {selectedPack.xPost &&
                      (guardrails.hasLinkInMainXPost ? (
                        <span className="inline-flex flex-wrap items-center gap-2">
                          <span
                            data-testid="x-link-warning"
                            className="inline-flex items-center gap-1.5 rounded bg-[#FFFBEB] border border-[#FDE68A] px-2 py-0.5 text-[13px] font-medium text-[#B45309]"
                          >
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            <span>{t.queue.xLinkWarning}</span>
                          </span>
                          <button
                            type="button"
                            data-testid="move-x-links-btn"
                            onClick={handleMoveXLinksToReply}
                            className="inline-flex items-center gap-1 rounded-md border border-[#FDE68A] bg-white px-2 py-0.5 text-[13px] font-medium text-[#B45309] hover:border-[#B45309] transition-colors whitespace-nowrap"
                          >
                            <span>{t.queue.moveLinksButton}</span>
                          </button>
                        </span>
                      ) : (
                        <span
                          data-testid="x-link-safe"
                          className="inline-flex items-center gap-1 text-[13px] text-[#15803D]"
                        >
                          <Check className="h-3 w-3" />
                          <span>{t.queue.xLinkSafe}</span>
                        </span>
                      ))}
                  </div>

                  <button
                    type="button"
                    onClick={handleSharpen}
                    disabled={
                      isSharpening ||
                      showOverview ||
                      (activeTab === 'x' && !selectedPack.xPost) ||
                      (activeTab === 'carousel' && !selectedPack.carousel) ||
                      (activeTab === 'reels' && !selectedPack.reels)
                    }
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#DCDCDC] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111111] transition-colors hover:border-[#111111] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {isSharpening ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>{t.queue.sharpeningButton}</span>
                      </>
                    ) : (
                      <>
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>{t.queue.sharpenButton}</span>
                        <PaidTag />
                      </>
                    )}
                  </button>
                </div>
                  </div>
                </details>
                  {selectedBrand && (
                    <div className="min-w-[220px] flex-1">
                      <PublishReview key={selectedPack.id} pack={selectedPack} brand={selectedBrand} />
                    </div>
                  )}
                </div>
                {sharpenError && (
                  <p className="text-xs text-[#DC2626]">{sharpenError}</p>
                )}

              </div>

              {/* 3 Interactive Platform Tabs + Single-Format Regenerate */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAEAEA] px-6 pt-3 bg-[#FAFAFA]/40">
                <div
                  role="tablist"
                  aria-label={t.queue.platformTabsAria}
                  className="flex items-center gap-1 overflow-x-auto"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={showOverview}
                    data-testid="tab-overview"
                    onClick={() => setShowOverview(true)}
                    className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 pb-3 pt-1 text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      showOverview
                        ? 'border-[#111111] text-[#111111]'
                        : 'border-transparent text-[#666666] hover:text-[#111111]'
                    }`}
                  >
                    <span>{t.queue.tabOverview}</span>
                  </button>
                  {(
                    [
                      { id: 'x' as const, label: t.queue.tabX, available: Boolean(selectedPack.xPost) },
                      {
                        id: 'carousel' as const,
                        label: selectedPack.carousel
                          ? fmt(t.queue.tabCarousel, { count: selectedPack.carousel.slides.length })
                          : t.queue.tabCarouselEmpty,
                        available: Boolean(selectedPack.carousel),
                      },
                      {
                        id: 'reels' as const,
                        label: t.queue.tabReels,
                        available: Boolean(selectedPack.reels),
                      },
                    ] as const
                  ).map((tab) => {
                    const active = !showOverview && activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => {
                          setActiveTab(tab.id);
                          setShowOverview(false);
                        }}
                        className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 pb-3 pt-1 text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                          active
                            ? 'border-[#111111] text-[#111111]'
                            : tab.available
                              ? 'border-transparent text-[#666666] hover:text-[#111111]'
                              : 'border-transparent text-[#999999] hover:text-[#111111]'
                        }`}
                      >
                        {!tab.available && <Plus className="h-3 w-3 opacity-70" />}
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                {!showOverview && ((activeTab === 'x' && selectedPack.xPost) ||
                  (activeTab === 'carousel' && selectedPack.carousel) ||
                  (activeTab === 'reels' && selectedPack.reels)) && (
                  <button
                    type="button"
                    onClick={() => void handleGenerateSingleFormat(activeTab)}
                    disabled={isGeneratingSingleFormat}
                    className="mb-2 inline-flex items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1 text-[13px] font-medium text-[#666666] hover:border-[#111111] hover:text-[#111111] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    {isGeneratingSingleFormat ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin" />
                        <span>{t.queue.regenSingleFormatWorking}</span>
                      </>
                    ) : (
                      <>
                        <RefreshCw className="h-3 w-3" />
                        <span>{t.queue.regenSingleFormatButton}</span>
                        <PaidTag />
                      </>
                    )}
                  </button>
                )}
              </div>

              {/* Tab Content Viewport */}
              <div className="p-6">
                {singleFormatError && (
                  <p role="alert" className="mb-4 text-xs text-[#DC2626]">
                    {singleFormatError}
                  </p>
                )}

                {showOverview && (
                  <div data-testid="pack-details" className="mb-5 space-y-3 rounded-xl border border-[#232C3F] bg-[#0F141F] px-4 py-3.5">
                    <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">{t.queue.packDetailsHeading}</h3>
                    {selectedPack.status === 'posted' && (
                      <div data-testid="posted-links" className="mt-3 space-y-2 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3 py-2.5">
                        <div className="text-xs font-semibold text-[#111111]">{t.queue.postedLinksTitle}</div>
                        {(
                          [
                            ['x', selectedPack.xPost, t.queue.postedLinkX],
                            ['carousel', selectedPack.carousel, t.queue.postedLinkCarousel],
                            ['reels', selectedPack.reels, t.queue.postedLinkReels],
                          ] as const
                        )
                          .filter(([, content]) => Boolean(content))
                          .map(([platform, , label]) => {
                            const value = selectedPack.postedLinks?.[platform] ?? '';
                            const trimmed = value.trim();
                            const valid = isHttpUrl(trimmed);
                            return (
                              <div key={platform}>
                                <label
                                  htmlFor={`posted-link-${platform}`}
                                  className="block text-xs font-medium text-[#666666] mb-1"
                                >
                                  {label}
                                </label>
                                <div className="flex items-center gap-2">
                                  <input
                                    id={`posted-link-${platform}`}
                                    type="url"
                                    inputMode="url"
                                    placeholder="https://"
                                    value={value}
                                    onChange={(e) =>
                                      onUpdatePack({
                                        ...selectedPack,
                                        postedLinks: { ...selectedPack.postedLinks, [platform]: e.target.value },
                                      })
                                    }
                                    className="min-w-0 flex-1 rounded-lg border border-[#EAEAEA] bg-white px-2.5 py-1.5 font-mono text-xs text-[#111111] focus:border-[#111111] focus:outline-none"
                                  />
                                  {valid && (
                                    <a
                                      href={trimmed}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="shrink-0 text-xs font-medium text-[#2563EB] underline"
                                    >
                                      {t.queue.postedLinkOpen}
                                    </a>
                                  )}
                                </div>
                                {trimmed && !valid && (
                                  <p className="mt-1 text-xs text-[#B91C1C]">{t.queue.postedLinkInvalid}</p>
                                )}
                              </div>
                            );
                          })}
                      </div>
                    )}

                    {remotePosts.length > 0 && (
                      <div data-testid="remote-posts" className="mt-3 space-y-1.5 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3 py-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-xs font-semibold text-[#111111]">{t.publish.remoteTitle}</div>
                          <button
                            type="button"
                            onClick={() => void handleRefreshRemote()}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline"
                          >
                            <RefreshCw className="h-3 w-3" />
                            <span>{t.publish.remoteRefresh}</span>
                          </button>
                        </div>
                        {remotePosts.map((row) => (
                          <div key={row.target} className="text-xs text-[#444444]">
                            <span className="font-medium text-[#111111]">{publishTargetLabel(t, row.target)}</span>
                            <span aria-hidden="true"> · </span>
                            <span
                              className={
                                row.status === 'failed'
                                  ? 'text-[#B91C1C]'
                                  : row.status === 'published'
                                    ? 'text-[#15803D]'
                                    : 'text-[#666666]'
                              }
                            >
                              {remoteStatusLabels[row.status]}
                            </span>
                            {row.postUrl && isHttpUrl(row.postUrl) && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <a href={row.postUrl} target="_blank" rel="noopener noreferrer" className="text-[#2563EB] underline">
                                  {t.publish.remoteOpen}
                                </a>
                              </>
                            )}
                            {row.status === 'failed' && row.error && (
                              <span className="text-[#B91C1C]"> · {row.error}</span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {(selectedPack.carousel || selectedPack.reels) && (
                      <label className="mt-2 flex items-center gap-2 text-xs text-[#444444]">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedPack.aiImagery)}
                          onChange={(e) => onUpdatePack({ ...selectedPack, aiImagery: e.target.checked || undefined })}
                        />
                        <span>{t.publish.aiImageryLabel}</span>
                      </label>
                    )}

                    {/* Collapsible Original Founder Note Disclosure */}
                    <div className="mt-2">
                      <button
                        type="button"
                        aria-expanded={showFounderNote}
                        onClick={() => setShowFounderNote((prev) => !prev)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#666666] hover:text-[#111111] transition-colors"
                      >
                        {showFounderNote ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {showFounderNote
                            ? t.queue.hideFounderNote
                            : t.queue.viewFounderNote}
                        </span>
                      </button>

                      {showFounderNote && (
                        <div className="mt-2 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3.5 py-2.5 space-y-1.5">
                          {selectedPack.sourceType === 'audio' && selectedPack.sourceAudioName && (
                            <div className="inline-flex items-center gap-1.5 font-mono text-xs text-[#666666]">
                              <FileAudio className="h-3.5 w-3.5 text-[#111111]" />
                              <span>
                                {t.queue.founderNoteAudioLabel}: {selectedPack.sourceAudioName}
                              </span>
                            </div>
                          )}
                          <p className="whitespace-pre-wrap text-xs leading-relaxed text-[#444444]">
                            {selectedPack.sourceInput}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {showOverview && selectedBrand && (
                  <PackOverview
                    key={selectedPack.id}
                    pack={selectedPack}
                    brand={selectedBrand}
                    onEdit={(tab) => {
                      setActiveTab(tab);
                      setShowOverview(false);
                    }}
                    onPatchPack={(patch) => patchPack(selectedPack.id, patch)}
                  />
                )}

                {showOverview && (
                  <details className="mt-5 rounded-xl border border-[#232C3F] px-4 py-3">
                    <summary className="cursor-pointer text-[13px] font-medium text-[#94A3B8] hover:text-[#F1F5F9]">
                      {t.queue.technicalDetails}
                    </summary>
                    <div className="mt-3">
                      <button
                        type="button"
                        onClick={handleDownloadWorkerJson}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#374561] bg-[#181F2E] px-3 py-1.5 text-[13px] font-medium text-[#F1F5F9] transition-colors hover:border-[#4B5B7C]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>{t.queue.downloadWorkerButton}</span>
                      </button>
                    </div>
                  </details>
                )}

                {!showOverview && (
                  <>
                {((activeTab === 'x' && !selectedPack.xPost) ||
                  (activeTab === 'carousel' && !selectedPack.carousel) ||
                  (activeTab === 'reels' && !selectedPack.reels)) && (
                  <div className="rounded-xl border border-dashed border-[#D4D4D4] bg-[#FAFAFA]/60 p-8 text-center space-y-3">
                    <div className="font-display text-sm font-semibold text-[#111111]">
                      {t.queue.singleFormatEmptyTitle}
                    </div>
                    <p className="mx-auto max-w-md text-xs text-[#666666]">
                      {t.queue.singleFormatEmptySubtitle}
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleGenerateSingleFormat(activeTab)}
                      disabled={isGeneratingSingleFormat}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#111111] px-4 py-2 text-xs font-medium text-white hover:bg-[#262626] disabled:opacity-50 transition-colors"
                    >
                      {isGeneratingSingleFormat ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>{t.queue.regenSingleFormatWorking}</span>
                        </>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5" />
                          <span>{t.queue.generateSingleFormatButton}</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
                {/* TAB 1: X (Twitter) */}
                {activeTab === 'x' && selectedPack.xPost && (
                  <div className="space-y-6">
                    <div className="flex flex-wrap items-center gap-2" data-testid="x-actions">
                      {onSaveBrand && (
                        <button
                          type="button"
                          onClick={handleSaveToBrandExamples}
                          className="inline-flex items-center gap-1 rounded-md border border-[#EAEAEA] bg-white px-2 py-1 font-sans text-xs font-medium text-[#111111] transition-colors hover:border-[#111111] whitespace-nowrap"
                        >
                          <BookmarkPlus className="h-3 w-3 text-[#666666]" />
                          <span>{t.queue.saveToExamplesButton}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleCopyXPost}
                        title={t.queue.copyPostTooltip}
                        className="inline-flex items-center gap-1 rounded-md border border-[#EAEAEA] bg-white px-2 py-1 font-sans text-xs font-medium text-[#111111] transition-colors hover:border-[#111111] whitespace-nowrap"
                      >
                        {copiedXPost ? (
                          <>
                            <Check className="h-3 w-3 text-[#15803D]" />
                            <span>{t.common.copied}</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3 text-[#666666]" />
                            <span>{t.queue.copyPostButton}</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleGenerateHooks('x')}
                        disabled={isGeneratingHooks}
                        className="inline-flex items-center gap-1 rounded-md border border-[#EAEAEA] bg-white px-2 py-1 font-sans text-xs font-medium text-[#111111] transition-colors hover:border-[#111111] disabled:opacity-50 whitespace-nowrap"
                      >
                        {isGeneratingHooks && activeTab === 'x' ? (
                          <>
                            <Loader2 className="h-3 w-3 animate-spin" />
                            <span>{t.queue.generatingHooksButton}</span>
                          </>
                        ) : (
                          <>
                            <Layers className="h-3 w-3 text-[#666666]" />
                            <span>{t.queue.generateHooksButton}</span>
                            <PaidTag />
                          </>
                        )}
                      </button>
                    </div>

                    {/* Inline 3 Hook Variations Strip (X) */}
                    {hooksError && activeTab === 'x' && (
                      <p role="alert" className="text-xs text-[#DC2626]">
                        {hooksError}
                      </p>
                    )}

                    {activeHookPanel && activeTab === 'x' && (
                      <div
                        data-testid="hooks-strip-x"
                        className="rounded-xl border border-[#EAEAEA] bg-[#FAFAFA] p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#111111]">
                            {t.queue.hooksHeading}
                          </span>
                          <button
                            type="button"
                            onClick={() => setHookVariations(null)}
                            aria-label={t.queue.hooksCloseAria}
                            className="rounded p-1 text-[#999999] hover:text-[#111111]"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          {activeHookPanel.map((hook, idx) => (
                            <div
                              key={`${hook.angle}-${idx}`}
                              className="flex flex-col justify-between gap-3 rounded-lg border border-[#EAEAEA] bg-white p-3.5"
                            >
                              <div className="space-y-2">
                                <span className="inline-block rounded bg-[#F4F4F5] px-2 py-0.5 text-xs font-medium text-[#111111]">
                                  {hookAngleLabels[hook.angle]}
                                </span>
                                <p className="whitespace-pre-wrap text-xs leading-relaxed text-[#111111]">
                                  {hook.text}
                                </p>
                                {hook.rationale && (
                                  <p className="text-xs leading-snug text-[#666666]">
                                    {hook.rationale}
                                  </p>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => handleApplyHook('x', hook)}
                                className="w-full rounded-md border border-[#EAEAEA] bg-[#FAFAFA] px-2.5 py-1.5 text-[13px] font-medium text-[#111111] transition-colors hover:border-[#111111] hover:bg-white"
                              >
                                {t.queue.useHookButton}
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Inline X Editors */}
                    <div className="space-y-4">
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label
                            htmlFor="x-main-post-editor"
                            className="text-xs font-medium text-[#666666]"
                          >
                            {t.queue.xMainLabel}
                          </label>
                          <span
                            className={`font-mono text-xs tabular-nums ${
                              guardrails.isXOverLimit ? 'text-[#DC2626] font-medium' : 'text-[#999999]'
                            }`}
                          >
                            {guardrails.xCharCount}/{MAX_X_CHARS}
                          </span>
                        </div>
                        <textarea
                          id="x-main-post-editor"
                          rows={4}
                          value={selectedPack.xPost.mainPost}
                          onChange={(e) => updateXPost({ mainPost: e.target.value })}
                          className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3.5 py-2.5 text-sm leading-relaxed text-[#111111] focus:border-[#111111] focus:outline-none"
                        />
                      </div>

                      {/* Thread Replies Editor */}
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-medium text-[#666666]">
                            {fmt(t.queue.xThreadHeading, { count: selectedPack.xPost.thread.length })}
                          </span>
                          <button
                            type="button"
                            onClick={addThreadReply}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#111111] hover:underline"
                          >
                            <Plus className="h-3 w-3" />
                            <span>{t.queue.xAddReply}</span>
                          </button>
                        </div>

                        {selectedPack.xPost.thread.map((reply, idx) => (
                          <div key={idx} className="flex items-start gap-2">
                            <span className="font-mono text-xs text-[#999999] pt-2.5 w-6 shrink-0">
                              #{idx + 2}
                            </span>
                            <textarea
                              aria-label={fmt(t.queue.xThreadReplyAria, { num: idx + 2 })}
                              rows={2}
                              value={reply}
                              onChange={(e) => updateThreadReply(idx, e.target.value)}
                              className="flex-1 rounded-lg border border-[#EAEAEA] bg-white px-3 py-2 text-sm leading-relaxed text-[#111111] focus:border-[#111111] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => removeThreadReply(idx)}
                              aria-label={fmt(t.queue.xRemoveReplyAria, { num: idx + 2 })}
                              className="mt-1.5 rounded p-1.5 text-[#999999] hover:text-[#DC2626]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>

                      {/* Bio or Reply Link Note */}
                      <div>
                        <label
                          htmlFor="x-bio-reply-note"
                          className="block text-xs font-medium text-[#666666] mb-1.5"
                        >
                          {t.queue.xBioNoteLabel}
                        </label>
                        <input
                          id="x-bio-reply-note"
                          type="text"
                          value={selectedPack.xPost.bioOrReplyNote}
                          onChange={(e) => updateXPost({ bioOrReplyNote: e.target.value })}
                          className="w-full rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3.5 py-2 text-sm text-[#111111] focus:border-[#111111] focus:bg-white focus:outline-none"
                        />
                      </div>
                    </div>

                    <details data-testid="x-visual-settings" className="group rounded-xl border border-[#EAEAEA]">
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-xs font-semibold text-[#111111]">
                        <span className="inline-flex items-center gap-2">
                          <ImageIcon className="h-3.5 w-3.5 text-[#666666]" />
                          {t.queue.visualSettings}
                        </span>
                        <span className="inline-flex items-center gap-2">
                          {selectedPack.xPost.mediaPublicUrl && (
                            <img
                              src={selectedPack.xPost.mediaPublicUrl}
                              alt=""
                              className="h-8 rounded border border-[#EAEAEA] object-cover"
                            />
                          )}
                          <ChevronDown className="h-3.5 w-3.5 text-[#666666] transition-transform group-open:rotate-180" />
                        </span>
                      </summary>
                      <div className="space-y-3 border-t border-[#EAEAEA] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-[#111111]">
                            {t.carousel.xVisualTitle}
                          </div>
                          <p className="text-xs text-[#666666]">{t.carousel.xVisualHint}</p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <div className="inline-flex flex-wrap items-center rounded-md bg-[#EFEFEF] p-0.5 gap-0.5">
                            {(
                              [
                                { id: 'poster' as const, label: t.carousel.xStylePoster },
                                { id: 'split' as const, label: t.carousel.xStyleSplit },
                                { id: 'bold-type' as const, label: t.carousel.xStyleBoldType },
                                { id: 'before-after' as const, label: t.carousel.xStyleBeforeAfter },
                                { id: 'metric-proof' as const, label: t.carousel.xStyleMetric },
                              ] as const
                            ).map((st) => {
                              const active = (selectedPack.xPost?.mediaStyle ?? 'poster') === st.id;
                              return (
                                <button
                                  key={st.id}
                                  type="button"
                                  onClick={() => updateXPost({ mediaStyle: st.id })}
                                  className={`rounded px-2 py-0.5 text-xs font-medium transition-colors whitespace-nowrap ${
                                    active
                                      ? 'bg-white text-[#111111] shadow-xs'
                                      : 'text-[#666666] hover:text-[#111111]'
                                  }`}
                                >
                                  {st.label}
                                </button>
                              );
                            })}
                          </div>

                          <div className="inline-flex items-center rounded-md bg-[#EFEFEF] p-0.5">
                            {(['16:9', '1:1'] as const).map((ratio) => {
                              const active = (selectedPack.xPost?.mediaAspectRatio ?? '16:9') === ratio;
                              return (
                                <button
                                  key={ratio}
                                  type="button"
                                  onClick={() => updateXPost({ mediaAspectRatio: ratio })}
                                  className={`rounded px-2 py-0.5 text-xs font-medium transition-colors ${
                                    active
                                      ? 'bg-white text-[#111111] shadow-xs'
                                      : 'text-[#666666] hover:text-[#111111]'
                                  }`}
                                >
                                  {ratio === '16:9' ? t.carousel.xAspectWide : t.carousel.xAspectSquare}
                                </button>
                              );
                            })}
                          </div>

                          {hasBrandLogo(selectedBrand) && (
                            <button
                              type="button"
                              role="switch"
                              aria-checked={resolveXCardShowLogo(selectedPack.xPost, selectedBrand)}
                              onClick={() =>
                                updateXPost({
                                  showLogo: !resolveXCardShowLogo(selectedPack.xPost, selectedBrand),
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-[#EAEAEA] bg-white px-2 py-1 text-xs font-medium text-[#111111] hover:border-[#111111]"
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  resolveXCardShowLogo(selectedPack.xPost, selectedBrand)
                                    ? 'bg-[#22C55E]'
                                    : 'bg-[#64748B]'
                                }`}
                              />
                              <span>
                                {resolveXCardShowLogo(selectedPack.xPost, selectedBrand)
                                  ? t.carousel.xLogoOn
                                  : t.carousel.xLogoOff}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>

                      <input
                        type="text"
                        value={selectedPack.xPost.visualPrompt ?? ''}
                        onChange={(e) => updateXPost({ visualPrompt: e.target.value })}
                        placeholder={t.carousel.xVisualPromptPlaceholder}
                        className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-1.5 text-xs text-[#111111] focus:border-[#111111] focus:outline-none"
                      />

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleGenerateXAiImage()}
                          disabled={isGeneratingXVisual}
                          className="inline-flex items-center gap-1.5 rounded-md bg-[#111111] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#262626] disabled:opacity-50 transition-colors"
                        >
                          {isGeneratingXVisual ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {isGeneratingXVisual
                              ? t.carousel.xGenAiWorking
                              : t.carousel.xGenAiImage}
                          </span>
                          <PaidTag />
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleRenderXCard()}
                          disabled={isRenderingXCard}
                          className="inline-flex items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-white px-3 py-1.5 text-xs font-medium text-[#111111] hover:border-[#111111] disabled:opacity-50 transition-colors"
                        >
                          {isRenderingXCard ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <ImageIcon className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {isRenderingXCard
                              ? t.carousel.xRenderCardWorking
                              : t.carousel.xRenderCard}
                          </span>
                        </button>

                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-white px-3 py-1.5 text-xs font-medium text-[#111111] hover:border-[#111111] transition-colors">
                          {isUploadingXVisual ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Upload className="h-3.5 w-3.5" />
                          )}
                          <span>{t.carousel.xUploadImage}</span>
                          <input
                            type="file"
                            accept=".png,.jpg,.jpeg,.webp"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) void handleUploadXVisual(file);
                              e.target.value = '';
                            }}
                          />
                        </label>

                        {selectedPack.xPost.mediaPath && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                void renderAdapter.openRenderFolder(selectedPack.xPost!.mediaPath!)
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111111] hover:border-[#111111]"
                            >
                              <FolderOpen className="h-3.5 w-3.5" />
                              <span>{t.carousel.xOpenFolder}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateXPost({
                                  mediaPath: undefined,
                                  mediaPublicUrl: undefined,
                                  rawMediaPath: undefined,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#666666] hover:text-[#DC2626]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>{t.carousel.xRemoveImage}</span>
                            </button>
                          </>
                        )}
                      </div>

                      {xVisualError && (
                        <p role="alert" className="text-xs text-[#DC2626]">
                          {xVisualError}
                        </p>
                      )}

                      {/* Collapsible Live Poster Copy & Proof Fields Editor */}
                      <div className="pt-2 border-t border-[#EAEAEA]">
                        <button
                          type="button"
                          onClick={() => setShowXPosterEditor((prev) => !prev)}
                          className="inline-flex items-center gap-1 text-[13px] font-medium text-[#666666] hover:text-[#111111]"
                        >
                          {showXPosterEditor ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                          <span>{t.carousel.xEditPosterCopy}</span>
                        </button>

                        {showXPosterEditor && (
                          <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div>
                              <label className="block text-xs text-[#666666] mb-1">
                                {t.carousel.xEyebrowLabel}
                              </label>
                              <input
                                type="text"
                                value={selectedPack.xPost.posterCopy?.eyebrow ?? ''}
                                onChange={(e) =>
                                  updateXPost({
                                    posterCopy: {
                                      ...(selectedPack.xPost?.posterCopy ?? {}),
                                      eyebrow: e.target.value,
                                    },
                                  })
                                }
                                className="w-full rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs text-[#111111] focus:border-[#111111] focus:outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-xs text-[#666666] mb-1">
                                {t.carousel.xCtaLabel}
                              </label>
                              <input
                                type="text"
                                value={selectedPack.xPost.posterCopy?.ctaLabel ?? ''}
                                onChange={(e) =>
                                  updateXPost({
                                    posterCopy: {
                                      ...(selectedPack.xPost?.posterCopy ?? {}),
                                      ctaLabel: e.target.value,
                                    },
                                  })
                                }
                                className="w-full rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs text-[#111111] focus:border-[#111111] focus:outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-xs text-[#666666] mb-1">
                                {t.carousel.xHeadlineLeadLabel}
                              </label>
                              <input
                                type="text"
                                value={selectedPack.xPost.posterCopy?.headlineLead ?? ''}
                                onChange={(e) =>
                                  updateXPost({
                                    posterCopy: {
                                      ...(selectedPack.xPost?.posterCopy ?? {}),
                                      headlineLead: e.target.value,
                                    },
                                  })
                                }
                                className="w-full rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs text-[#111111] focus:border-[#111111] focus:outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-xs text-[#666666] mb-1">
                                {t.carousel.xHeadlineAccentLabel}
                              </label>
                              <input
                                type="text"
                                value={selectedPack.xPost.posterCopy?.headlineAccent ?? ''}
                                onChange={(e) =>
                                  updateXPost({
                                    posterCopy: {
                                      ...(selectedPack.xPost?.posterCopy ?? {}),
                                      headlineAccent: e.target.value,
                                    },
                                  })
                                }
                                className="w-full rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs text-[#111111] focus:border-[#111111] focus:outline-none"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="block text-xs text-[#666666] mb-1">
                                {t.carousel.xSubcopyLabel}
                              </label>
                              <input
                                type="text"
                                value={selectedPack.xPost.posterCopy?.subcopy ?? ''}
                                onChange={(e) =>
                                  updateXPost({
                                    posterCopy: {
                                      ...(selectedPack.xPost?.posterCopy ?? {}),
                                      subcopy: e.target.value,
                                    },
                                  })
                                }
                                className="w-full rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs text-[#111111] focus:border-[#111111] focus:outline-none"
                              />
                            </div>
                            {selectedPack.xPost.mediaStyle === 'before-after' && (
                              <>
                                <div>
                                  <label className="block text-xs text-[#666666] mb-1">
                                    {t.carousel.xBeforeTextLabel}
                                  </label>
                                  <input
                                    type="text"
                                    value={selectedPack.xPost.posterCopy?.beforeText ?? ''}
                                    onChange={(e) =>
                                      updateXPost({
                                        posterCopy: {
                                          ...(selectedPack.xPost?.posterCopy ?? {}),
                                          beforeText: e.target.value,
                                        },
                                      })
                                    }
                                    className="w-full rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs text-[#111111] focus:border-[#111111] focus:outline-none"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs text-[#666666] mb-1">
                                    {t.carousel.xAfterTextLabel}
                                  </label>
                                  <input
                                    type="text"
                                    value={selectedPack.xPost.posterCopy?.afterText ?? ''}
                                    onChange={(e) =>
                                      updateXPost({
                                        posterCopy: {
                                          ...(selectedPack.xPost?.posterCopy ?? {}),
                                          afterText: e.target.value,
                                        },
                                      })
                                    }
                                    className="w-full rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs text-[#111111] focus:border-[#111111] focus:outline-none"
                                  />
                                </div>
                              </>
                            )}
                            {selectedPack.xPost.mediaStyle === 'metric-proof' && (
                              <>
                                <div>
                                  <label className="block text-xs text-[#666666] mb-1">
                                    {t.carousel.xMetricValueLabel}
                                  </label>
                                  <input
                                    type="text"
                                    value={selectedPack.xPost.posterCopy?.metricValue ?? ''}
                                    onChange={(e) =>
                                      updateXPost({
                                        posterCopy: {
                                          ...(selectedPack.xPost?.posterCopy ?? {}),
                                          metricValue: e.target.value,
                                        },
                                      })
                                    }
                                    className="w-full rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs text-[#111111] focus:border-[#111111] focus:outline-none"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs text-[#666666] mb-1">
                                    {t.carousel.xMetricLabelLabel}
                                  </label>
                                  <input
                                    type="text"
                                    value={selectedPack.xPost.posterCopy?.metricLabel ?? ''}
                                    onChange={(e) =>
                                      updateXPost({
                                        posterCopy: {
                                          ...(selectedPack.xPost?.posterCopy ?? {}),
                                          metricLabel: e.target.value,
                                        },
                                      })
                                    }
                                    className="w-full rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs text-[#111111] focus:border-[#111111] focus:outline-none"
                                  />
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                      </div>
                    </details>
                  </div>
                )}

                {/* TAB 2: Instagram Carousel Live Renderer */}
                {activeTab === 'carousel' && selectedPack.carousel && (
                  <CarouselRenderer
                    key={selectedPack.id}
                    pack={selectedPack}
                    carousel={selectedPack.carousel}
                    brand={selectedBrand}
                    onChange={(nextCarousel) =>
                      onUpdatePack({ ...selectedPack, carousel: nextCarousel })
                    }
                  />
                )}

                {/* TAB 3: Instagram Reels 9:16 Storyboard */}
                {activeTab === 'reels' && selectedPack.reels && (
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-[#666666]">
                        {selectedPack.reels.hookTitle}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleGenerateHooks('reels')}
                        disabled={isGeneratingHooks}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111111] transition-colors hover:border-[#111111] disabled:opacity-50 whitespace-nowrap"
                      >
                        {isGeneratingHooks && activeTab === 'reels' ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>{t.queue.generatingHooksButton}</span>
                          </>
                        ) : (
                          <>
                            <Layers className="h-3.5 w-3.5 text-[#666666]" />
                            <span>{t.queue.generateHooksButton}</span>
                            <PaidTag />
                          </>
                        )}
                      </button>
                    </div>

                    {hooksError && activeTab === 'reels' && (
                      <p role="alert" className="text-xs text-[#DC2626]">
                        {hooksError}
                      </p>
                    )}

                    {activeHookPanel && activeTab === 'reels' && (
                      <div
                        data-testid="hooks-strip-reels"
                        className="rounded-xl border border-[#EAEAEA] bg-[#FAFAFA] p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#111111]">
                            {t.queue.hooksHeading}
                          </span>
                          <button
                            type="button"
                            onClick={() => setHookVariations(null)}
                            aria-label={t.queue.hooksCloseAria}
                            className="rounded p-1 text-[#999999] hover:text-[#111111]"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          {activeHookPanel.map((hook, idx) => (
                            <div
                              key={`${hook.angle}-${idx}`}
                              className="flex flex-col justify-between gap-3 rounded-lg border border-[#EAEAEA] bg-white p-3.5"
                            >
                              <div className="space-y-2">
                                <span className="inline-block rounded bg-[#F4F4F5] px-2 py-0.5 text-xs font-medium text-[#111111]">
                                  {hookAngleLabels[hook.angle]}
                                </span>
                                <p className="text-xs font-semibold leading-snug text-[#111111]">
                                  {hook.text}
                                </p>
                                {hook.voiceover && (
                                  <p className="text-xs leading-relaxed text-[#444444]">
                                    “{hook.voiceover}”
                                  </p>
                                )}
                                {hook.rationale && (
                                  <p className="text-xs leading-snug text-[#666666]">
                                    {hook.rationale}
                                  </p>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => handleApplyHook('reels', hook)}
                                className="w-full rounded-md border border-[#EAEAEA] bg-[#FAFAFA] px-2.5 py-1.5 text-[13px] font-medium text-[#111111] transition-colors hover:border-[#111111] hover:bg-white"
                              >
                                {t.queue.useHookButton}
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {selectedPack.production && (
                      <ProductionPanel
                        key={`production-${selectedPack.id}`}
                        pack={selectedPack}
                        brand={selectedBrand}
                        onUpdatePack={onUpdatePack}
                        onPatchPack={patchPack}
                        onFlushPackSave={onFlushPackSave}
                      />
                    )}
                    {selectedPack.production && (
                      <p className="text-xs text-[#666666]">{t.production.reelsHint}</p>
                    )}

                    <ReelsStoryboard
                      key={`storyboard-${selectedPack.id}`}
                      pack={selectedPack}
                      reels={selectedPack.reels}
                      brand={selectedBrand}
                      onChange={(nextReels) =>
                        onUpdatePack({ ...selectedPack, reels: nextReels })
                      }
                    />
                  </div>
                )}
                  </>
                )}
              </div>

              {publishPreview && (
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label={t.publish.previewTitle}
                  className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
                  onClick={() => setPublishPreview(null)}
                >
                  <div
                    className="max-h-[85vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-xl border border-[#EAEAEA] bg-white p-5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="font-display text-sm font-semibold text-[#111111]">{t.publish.previewTitle}</h3>
                      <button
                        type="button"
                        onClick={() => setPublishPreview(null)}
                        className="rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1 text-xs font-medium text-[#666666] hover:text-[#111111] transition-colors"
                      >
                        {t.publish.previewClose}
                      </button>
                    </div>
                    <p className="text-xs text-[#444444]">
                      {publishPreview.live ? t.publish.previewLive : t.publish.previewLocal}
                    </p>
                    {publishPreview.guardrailError && (
                      // Hard guardrails block planning with or without a posting account.
                      <p role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]">
                        {publishPreview.guardrailError}
                      </p>
                    )}
                    <section className="space-y-1">
                      <h4 className="text-xs font-semibold text-[#111111]">
                        {publishPreview.live ? t.publish.previewProblems : t.publish.previewProblemsLocal}
                      </h4>
                      {publishPreview.problems.length === 0 ? (
                        <p className="text-xs text-[#15803D]">{t.publish.previewNothingToFix}</p>
                      ) : (
                        <ul className={`list-disc space-y-0.5 pl-4 text-xs ${publishPreview.live ? 'text-[#B91C1C]' : 'text-[#94A3B8]'}`}>
                          {publishPreview.problems.map((problem) => (
                            <li key={`${problem.target}-${problem.code}`}>{planProblemText(t, problem)}</li>
                          ))}
                        </ul>
                      )}
                    </section>
                    {publishPreview.warnings.length > 0 && (
                      <section className="space-y-1">
                        <h4 className="text-xs font-semibold text-[#111111]">{t.publish.previewNotes}</h4>
                        <ul className="list-disc space-y-0.5 pl-4 text-xs text-[#444444]">
                          {publishPreview.warnings.map((warning) => (
                            <li key={warning}>{publishWarningText(t, warning)}</li>
                          ))}
                        </ul>
                      </section>
                    )}
                    {publishPreview.risks.length > 0 && (
                      <section className="space-y-1">
                        <h4 className="text-xs font-semibold text-[#111111]">{t.publish.previewChecks}</h4>
                        <PublishRiskList risks={publishPreview.risks} />
                      </section>
                    )}
                    <details className="space-y-1">
                      <summary className="cursor-pointer text-xs font-semibold text-[#111111]">
                        {t.queue.technicalDetails} · {t.publish.previewBodies}
                      </summary>
                      <pre className="mt-2 max-h-80 overflow-auto rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] p-3 font-mono text-xs text-[#111111]">
                        {JSON.stringify(publishPreview.bodies, null, 2)}
                      </pre>
                    </details>
                  </div>
                </div>
              )}

              {/* Bottom Sticky Review Action Bar */}
              <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-b-xl border-t border-[#EAEAEA] bg-white/95 px-5 py-3 backdrop-blur-sm">
                <p className="min-w-0 flex-1 text-[13px] text-[#94A3B8]">
                  {zernioConfigured === false && selectedPack.status !== 'posted' && (
                    <>
                      <span className="font-semibold text-[#F1F5F9]">{t.queue.manualPostingTitle}</span>{' '}
                      {t.queue.manualPostingBody}
                    </>
                  )}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {hasAction('reject') && (
                    <button
                      type="button"
                      onClick={() => void changeStatus('rejected', t.queue.noticeRejected)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#EAEAEA] bg-white px-3.5 py-2 text-xs font-medium text-[#666666] transition-colors hover:border-[#FECACA] hover:bg-[#FEF2F2] hover:text-[#B91C1C] whitespace-nowrap"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>{t.queue.rejectButton}</span>
                    </button>
                  )}
                  {hasAction('unmarkPosted') &&
                    (confirmUnmarkPosted ? (
                      <ConfirmBox
                        message={t.queue.unmarkPostedConfirm}
                        confirmLabel={t.queue.unmarkPostedConfirmButton}
                        onCancel={() => setConfirmUnmarkPosted(false)}
                        onConfirm={() => {
                          setConfirmUnmarkPosted(false);
                          void changeStatus('approved', t.queue.noticeUnmarkedPosted);
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmUnmarkPosted(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#EAEAEA] bg-white px-3.5 py-2 text-xs font-medium text-[#666666] transition-colors hover:text-[#111111] whitespace-nowrap"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>{t.queue.unmarkPostedButton}</span>
                      </button>
                    ))}

                  {actionBar.primary && (
                    <div className="relative flex" ref={schedulePopoverRef}>
                      <button
                        type="button"
                        aria-expanded={actionBar.primary.action === 'schedule' ? schedulePopoverOpen : undefined}
                        aria-haspopup={actionBar.primary.action === 'schedule' ? 'dialog' : undefined}
                        onClick={() => {
                          setPlanMenuOpen(false);
                          if (actionBar.primary?.action === 'approve') void changeStatus('approved', t.queue.noticeApproved);
                          else handleOpenSchedulePopover();
                        }}
                        className={`inline-flex h-9 items-center gap-1.5 bg-[#2563EB] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8] whitespace-nowrap ${
                          actionBar.menu.length > 0 ? 'rounded-l-lg' : 'rounded-lg'
                        }`}
                      >
                        {actionBar.primary.action === 'approve' ? <Check className="h-4 w-4" /> : <CalendarClock className="h-4 w-4" />}
                        <span>{actionBar.primary.action === 'approve' ? t.queue.approveButton : t.queue.scheduleButton}</span>
                      </button>
                      {actionBar.menu.length > 0 && (
                        <button
                          type="button"
                          aria-label={t.queue.planMenuAria}
                          aria-haspopup="menu"
                          aria-expanded={planMenuOpen}
                          onClick={() => {
                            setSchedulePopoverOpen(false);
                            setPlanMenuOpen((prev) => !prev);
                          }}
                          className="inline-flex h-9 items-center rounded-r-lg border-l border-[#1D4ED8] bg-[#2563EB] px-2 text-white transition-colors hover:bg-[#1D4ED8]"
                        >
                          <ChevronDown className="h-4 w-4" />
                        </button>
                      )}
                      {planMenuOpen && (
                        <div
                          role="menu"
                          aria-label={t.queue.planMenuAria}
                          className="absolute bottom-full right-0 z-30 mb-2 w-80 rounded-xl border border-[#232C3F] bg-[#121722] p-1.5 shadow-[0_16px_40px_rgba(0,0,0,0.45)]"
                        >
                          {actionBar.menu.map((item) => {
                            const label =
                              item.action === 'schedule'
                                ? t.queue.scheduleButton
                                : item.action === 'markPosted'
                                  ? t.queue.markPostedButton
                                  : t.queue.autoPostMenuLabel;
                            const hint =
                              item.action === 'schedule'
                                ? item.disabled
                                  ? t.publish.scheduleNeedsApproval
                                  : t.queue.scheduleMenuHint
                                : item.action === 'markPosted'
                                  ? t.queue.markPostedMenuHint
                                  : t.queue.autoPostMenuHint;
                            return (
                              <button
                                key={item.action}
                                type="button"
                                role="menuitem"
                                disabled={item.disabled}
                                onClick={() => {
                                  setPlanMenuOpen(false);
                                  if (item.action === 'schedule') handleOpenSchedulePopover();
                                  if (item.action === 'markPosted') {
                                    void changeStatus('posted', t.queue.noticePosted);
                                    setShowOverview(true);
                                  }
                                }}
                                className="block w-full rounded-lg px-3 py-2 text-left transition-colors enabled:hover:bg-[#181F2E] disabled:cursor-not-allowed"
                              >
                                <span className={`block text-sm font-semibold ${item.disabled ? 'text-[#7C8EA6]' : 'text-[#F1F5F9]'}`}>{label}</span>
                                <span className="mt-0.5 block text-[13px] text-[#94A3B8]">{hint}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    {schedulePopoverOpen && (
                      <form
                        role="dialog"
                        aria-label={t.queue.schedulePopoverTitle}
                        onSubmit={handleConfirmSchedule}
                        className="absolute bottom-full right-0 mb-2 w-72 rounded-xl border border-[#EAEAEA] bg-white p-4 shadow-[0_12px_32px_rgba(0,0,0,0.1)] space-y-3 z-30"
                      >
                        <div className="text-xs font-semibold text-[#111111]">
                          {t.queue.schedulePopoverTitle}
                        </div>
                        <div>
                          <label
                            htmlFor="schedule-datetime-input"
                            className="block text-xs font-medium text-[#666666] mb-1"
                          >
                            {t.queue.scheduleDateTimeLabel}
                          </label>
                          <input
                            id="schedule-datetime-input"
                            type="datetime-local"
                            required
                            value={scheduleInput}
                            onChange={(e) => {
                              setScheduleInput(e.target.value);
                              setPendingRisks(null);
                            }}
                            className="w-full rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-2.5 py-1.5 font-mono text-xs text-[#111111] focus:border-[#111111] focus:bg-white focus:outline-none"
                          />
                        </div>
                        <fieldset>
                          <legend className="block text-xs font-medium text-[#666666] mb-1">
                            {t.publish.scheduleTargetsLabel}
                          </legend>
                          <div className="space-y-1">
                            {availableTargets(selectedPack).map((target) => (
                              <label key={target} className="flex items-center gap-2 text-xs text-[#111111]">
                                <input
                                  type="checkbox"
                                  checked={scheduleTargets.includes(target)}
                                  onChange={() => toggleScheduleTarget(target)}
                                />
                                <span>{publishTargetLabel(t, target)}</span>
                              </label>
                            ))}
                          </div>
                        </fieldset>
                        <button
                          type="button"
                          onClick={() => void handlePreviewPublish()}
                          disabled={scheduleTargets.length === 0}
                          className="w-full rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111111] hover:bg-[#FAFAFA] transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {t.publish.previewButton}
                        </button>
                        {pendingRisks && (
                          <div role="alert" className="space-y-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-2.5">
                            <div className="text-xs font-semibold text-[#B91C1C]">
                              {t.queue.riskConfirmTitle}
                            </div>
                            <PublishRiskList risks={pendingRisks} />
                            <button
                              type="button"
                              onClick={() => void submitSchedule(true)}
                              className="w-full rounded-md bg-[#B91C1C] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#991B1B] transition-colors"
                            >
                              {t.queue.riskConfirmButton}
                            </button>
                          </div>
                        )}
                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setSchedulePopoverOpen(false)}
                            className="rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#666666] hover:text-[#111111] transition-colors"
                          >
                            {t.common.cancel}
                          </button>
                          <button
                            type="submit"
                            disabled={scheduleTargets.length === 0}
                            className="rounded-md bg-[#111111] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#262626] transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {t.queue.scheduleConfirmButton}
                          </button>
                        </div>
                      </form>
                    )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
