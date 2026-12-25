import { formatMessage, type TranslationDictionary } from '../i18n/translations';
import type { PlanProblem, PublishTarget } from './publishPlan';

export function publishTargetLabel(t: TranslationDictionary, target: PublishTarget): string {
  return target === 'x' ? t.publish.targetX : target === 'carousel' ? t.publish.targetCarousel : t.publish.targetReels;
}

// Server errors carry a code; known codes get a translated message, others keep the server's own message.
export function publishErrorText(t: TranslationDictionary, err: unknown, fallback: string): string {
  const code = (err as { code?: unknown } | null)?.code;
  const message = err instanceof Error && err.message ? err.message : fallback;
  switch (code) {
    case 'pack_not_approved':
      return t.publish.errorPackNotApproved;
    case 'render_missing':
      return t.publish.errorRenderMissing;
    case 'render_stale':
      return t.publish.errorRenderStale;
    case 'remote_cancel_failed':
      return t.publish.errorRemoteCancelFailed;
    case 'zernio_not_configured':
      return t.publish.errorZernioNotConfigured;
    case 'publish_failed':
      return formatMessage(t.publish.errorPublishFailed, { error: message });
    case 'no_targets':
      return t.publish.errorNoTargets;
    case 'guardrail_blocked':
      return t.publish.errorGuardrailBlocked;
    case 'invalid_schedule_time':
      return t.publish.errorInvalidScheduleTime;
    case 'pack_not_found':
      return t.publish.errorPackNotFound;
    case 'brand_not_found':
      return t.publish.errorBrandNotFound;
    case 'sync_failed':
      return t.publish.errorSyncFailed;
    case 'invalid_status_change':
      return t.publish.errorInvalidStatusChange;
    default:
      return message;
  }
}

export function planProblemText(t: TranslationDictionary, problem: PlanProblem): string {
  const reasons: Record<PlanProblem['code'], string> = {
    not_connected: t.publish.problemNotConnected,
    render_missing: t.publish.problemRenderMissing,
    render_stale: t.publish.problemRenderStale,
    trend_manual: t.publish.problemTrendManual,
  };
  return `${publishTargetLabel(t, problem.target)}: ${reasons[problem.code]}`;
}

// Warnings come as 'reply_note_not_posted', 'trend_manual:x', 'not_connected:<target>' or 'already_published:<target>'.
export function publishWarningText(t: TranslationDictionary, warning: string): string {
  if (warning === 'reply_note_not_posted') return t.publish.warningReplyNote;
  if (warning === 'trend_manual:x') return t.publish.warningTrendManual;
  const [kind, target] = warning.split(':');
  if ((target === 'x' || target === 'carousel' || target === 'reels') && (kind === 'not_connected' || kind === 'already_published')) {
    const template = kind === 'not_connected' ? t.publish.warningNotConnected : t.publish.warningAlreadyPublished;
    return formatMessage(template, { target: publishTargetLabel(t, target) });
  }
  return warning;
}
