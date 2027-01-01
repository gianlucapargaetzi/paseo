import type { AgentAttentionReason } from "@getpaseo/protocol/agent-attention-notification";

export const PRESENCE_THRESHOLD_MS = 180_000;

export interface ClientPresenceState {
  appVisible: boolean;
  lastActivityAtMs: number | null;
  focusedAgentId: string | null;
  focusedTerminalId: string | null;
}

export type AttentionFocusTarget = { kind: "agent"; id: string } | { kind: "terminal"; id: string };

export interface NotificationPlan {
  inAppRecipientIndex: number | null;
  shouldPush: boolean;
  // The user is looking at the target. Having nobody to notify is not suppression.
  suppressedByFocus: boolean;
}

interface ComputeNotificationPlanInput {
  allStates: ClientPresenceState[];
  // A present, app-visible client focused on the attention target suppresses the
  // notification entirely. Pass null when the target should not suppress notifications.
  focusTarget: AttentionFocusTarget | null;
  // Whether a push notification is allowed when no client is present.
  pushEligible: boolean;
  // An away user gets the push whatever is on screen. The in-app notification is unchanged.
  away?: boolean;
  // A "finished" notice. An away user is never pushed one: there are too many of them.
  finished?: boolean;
  nowMs: number;
}

function isFocusedOnTarget(
  state: ClientPresenceState,
  target: AttentionFocusTarget | null,
): boolean {
  if (target === null) {
    return false;
  }
  if (target.kind === "agent") {
    return state.focusedAgentId === target.id;
  }
  return state.focusedTerminalId === target.id;
}

// The user is away when they switched AFK on, or touched no client within the presence window.
export function isUserAway(input: {
  afk: boolean;
  allStates: ClientPresenceState[];
  nowMs: number;
}): boolean {
  return (
    input.afk ||
    !input.allStates.some(
      (state) =>
        state.lastActivityAtMs !== null &&
        input.nowMs - state.lastActivityAtMs <= PRESENCE_THRESHOLD_MS,
    )
  );
}

export function computeNotificationPlan({
  allStates,
  focusTarget,
  pushEligible: reasonPushEligible,
  away: userAway = false,
  finished = false,
  nowMs,
}: ComputeNotificationPlanInput): NotificationPlan {
  const pushEligible = reasonPushEligible && !(userAway && finished);
  const away = userAway && !finished;
  let mostRecentPresentIndex: number | null = null;
  let mostRecentPresentAtMs = Number.NEGATIVE_INFINITY;

  for (const [clientIndex, state] of allStates.entries()) {
    const clampedActivityAtMs =
      state.lastActivityAtMs === null ? null : Math.min(state.lastActivityAtMs, nowMs);
    const isPresent =
      clampedActivityAtMs !== null && nowMs - clampedActivityAtMs <= PRESENCE_THRESHOLD_MS;

    if (!isPresent) {
      continue;
    }

    if (state.appVisible && isFocusedOnTarget(state, focusTarget)) {
      return { inAppRecipientIndex: null, shouldPush: away, suppressedByFocus: !away };
    }

    if (clampedActivityAtMs > mostRecentPresentAtMs) {
      mostRecentPresentIndex = clientIndex;
      mostRecentPresentAtMs = clampedActivityAtMs;
    }
  }

  if (mostRecentPresentIndex !== null) {
    return {
      inAppRecipientIndex: mostRecentPresentIndex,
      shouldPush: away,
      suppressedByFocus: false,
    };
  }

  return { inAppRecipientIndex: null, shouldPush: pushEligible, suppressedByFocus: false };
}

export function isPushEligibleAttentionReason(_reason: AgentAttentionReason): boolean {
  return true;
}
