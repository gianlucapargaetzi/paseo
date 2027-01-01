import type { AgentAttentionEvent } from "./agent/agent-manager.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type NotificationKind,
} from "@getpaseo/protocol/notification-preferences";
import { createWorkspaceRuntimeStore } from "./workspace-runtime-store/index.js";
import { SessionDelivery } from "./session/owned-subscriptions/index.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Server as HTTPServer } from "http";
import type pino from "pino";
import type { AgentManager } from "./agent/agent-manager.js";
import type { AgentStorage } from "./agent/agent-storage.js";
import type { DownloadTokenStore } from "./file-download/token-store.js";
import type { DaemonConfigStore } from "./daemon-config-store.js";
import type { ScheduleService } from "./schedule/service.js";
import type { CheckoutDiffManager } from "./checkout-diff-manager.js";
import { asInternals, createStub } from "./test-utils/class-mocks.js";
import { createProviderSnapshotManagerStub } from "./test-utils/session-stubs.js";
import {
  createPushNotifications,
  type PushNotificationSender,
  type PushPayload,
} from "./push/index.js";
import type { WorkspaceAutoName } from "./workspace-auto-name.js";

const WORKSPACE_ID = "workspace-1";

const wsModuleMock = vi.hoisted(() => {
  class MockWebSocketServer {
    readonly handlers = new Map<string, (...args: unknown[]) => void>();

    on(event: string, handler: (...args: unknown[]) => void) {
      this.handlers.set(event, handler);
      return this;
    }

    close() {
      // no-op
    }
  }

  return { MockWebSocketServer };
});

vi.mock("ws", () => ({
  WebSocketServer: wsModuleMock.MockWebSocketServer,
}));

vi.mock("./session.js", () => ({
  Session: function Session() {
    return {};
  },
}));

import { createTestProjectConfigResources } from "./test-utils/session-stubs.js";
import { VoiceAssistantWebSocketServer } from "./websocket-server.js";

interface WebSocketServerInternals {
  sessions: Map<unknown, unknown>;
  broadcastAgentAttention(params: AgentAttentionEvent): Promise<void>;
}

function createLogger() {
  const logger = {
    child: vi.fn(() => logger),
    trace: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
  return logger;
}

function createWorkspaceAutoNameStub(): WorkspaceAutoName {
  return createStub<WorkspaceAutoName>({
    scheduleForWorktree: () => {},
    scheduleForDirectory: () => {},
  });
}

class RecordingPushNotificationSender implements PushNotificationSender {
  readonly sent: PushPayload[] = [];
  readonly sentWithKind: Array<{ payload: PushPayload; kind?: NotificationKind }> = [];

  async send(payload: PushPayload, kind?: NotificationKind): Promise<void> {
    this.sent.push(payload);
    this.sentWithKind.push({ payload, kind });
  }
}

function createServer(
  agentManagerOverrides?: Record<string, unknown>,
  customPushSender?: PushNotificationSender,
) {
  const pushNotifications = new RecordingPushNotificationSender();
  const sender = customPushSender ?? pushNotifications;
  const agentManager = {
    subscribe: vi.fn(() => () => {}),
    onStop: () => () => {},
    setQueuedFollowUpHook: vi.fn(),
    releasePendingTurnClaim: vi.fn(),
    setAgentAttentionCallback: vi.fn(),
    getAgent: vi.fn(() => ({ workspaceId: WORKSPACE_ID, pendingPermissions: new Map() })),
    getLastAssistantMessage: vi.fn(async () => null),
    getMetricsSnapshot: vi.fn(() => ({
      total: 0,
      byLifecycle: {},
      withActiveForegroundTurn: 0,
      timelineStats: {
        totalItems: 0,
        maxItemsPerAgent: 0,
      },
    })),
    ...agentManagerOverrides,
  };
  const daemonConfig = { afk: false };
  const daemonConfigStore = {
    get: vi.fn(() => daemonConfig),
    onApply: vi.fn(() => () => {}),
    onChange: vi.fn(() => () => {}),
  };

  const server = new VoiceAssistantWebSocketServer(
    createStub<HTTPServer>({}),
    createStub<pino.Logger>(createLogger()),
    "srv-test",
    createStub<AgentManager>(agentManager),
    createStub<AgentStorage>({ onRecordChange: () => () => {} }),
    createStub<DownloadTokenStore>({}),
    "/tmp/paseo-test",
    createStub<DaemonConfigStore>(daemonConfigStore),
    null,
    { allowedOrigins: new Set(), ...createTestProjectConfigResources() },
    createWorkspaceAutoNameStub(),
    createWorkspaceRuntimeStore(),
    undefined,
    undefined,
    undefined,
    undefined,
    "1.2.3-test",
    undefined,
    undefined,
    undefined,
    createStub<ScheduleService>({}),
    createStub<CheckoutDiffManager>({
      subscribe: vi.fn(),
      scheduleRefreshForCwd: vi.fn(),
      getMetrics: vi.fn(() => ({
        checkoutDiffTargetCount: 0,
        checkoutDiffSubscriptionCount: 0,
        checkoutDiffWatcherCount: 0,
        checkoutDiffFallbackRefreshTargetCount: 0,
      })),
      dispose: vi.fn(),
    }),
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    sender,
    createProviderSnapshotManagerStub().manager,
  );

  return { server, agentManager, daemonConfig, pushNotifications };
}

function createOpenSocket() {
  return {
    readyState: 1,
    send: vi.fn(),
    close: vi.fn(),
    on: vi.fn(),
    once: vi.fn(),
  };
}

function createSessionWithActivity(
  activity: {
    deviceType: "web" | "mobile";
    focusedAgentId: string | null;
    lastActivityAt: Date;
    appVisible: boolean;
    appVisibilityChangedAt?: Date;
  } | null,
  subscribed = true,
  supportsAgentWorkspace = true,
) {
  return {
    getClientActivity: vi.fn(() => activity),
    supports: () => false,
    supportsForSource: () => false,
    supportsAgentWorkspaceForSource: vi.fn(async () => supportsAgentWorkspace),
    subscribesToAgent: vi.fn(async () => subscribed),
  };
}

function connectClient(
  server: VoiceAssistantWebSocketServer,
  activity: {
    deviceType: "web" | "mobile";
    focusedAgentId: string | null;
    lastActivityAt: Date;
    appVisible: boolean;
    appVisibilityChangedAt?: Date;
  } | null,
  options: { subscribed?: boolean; supportsAgentWorkspace?: boolean } = {},
) {
  const ws = createOpenSocket();
  const delivery = new SessionDelivery(() => {});
  delivery.attach(ws, false);
  asInternals<WebSocketServerInternals>(server).sessions.set(ws, {
    kind: "trusted",
    session: {
      ...createSessionWithActivity(
        activity,
        options.subscribed ?? true,
        options.supportsAgentWorkspace ?? true,
      ),
      delivery,
      wantsSourceNotification: () => true,
    },
    clientId: "client-test",
    appVersion: null,
    connectionLogger: createLogger(),
    sockets: new Set([ws]),
    externalDisconnectCleanupTimeout: null,
  });
  return ws;
}

function readAttentionRequiredMessage(ws: ReturnType<typeof createOpenSocket>) {
  const rawMessage = ws.send.mock.calls[0]?.[0];
  expect(typeof rawMessage).toBe("string");
  if (typeof rawMessage !== "string") throw new Error("Expected string WebSocket frame");
  const message = JSON.parse(rawMessage);
  expect(message.type).toBe("session");
  expect(message.message.type).toBe("agent_stream");
  expect(message.message.payload.event.type).toBe("attention_required");
  return message.message.payload.event;
}

function countInAppNotifications(ws: ReturnType<typeof createOpenSocket>): number {
  return ws.send.mock.calls.filter(
    ([frame]) => JSON.parse(String(frame)).message.payload.event.shouldNotify === true,
  ).length;
}

// Finished notices never reach the phone, so only an in-app notice shows one went out.
const elsewhere = () => ({
  deviceType: "web" as const,
  appVisible: true,
  focusedAgentId: "agent-other" as string | null,
  lastActivityAt: new Date(),
});

describe("VoiceAssistantWebSocketServer notification payloads", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("does not emit attention or include presence without an agent-directory subscription", async () => {
    const { server, pushNotifications } = createServer();
    const now = new Date();
    const unsubscribed = connectClient(
      server,
      {
        deviceType: "web",
        appVisible: true,
        focusedAgentId: "agent-1",
        lastActivityAt: now,
      },
      { subscribed: false },
    );

    await asInternals<WebSocketServerInternals>(server).broadcastAgentAttention({
      agentId: "agent-1",
      provider: "claude",
      reason: "finished",
      attentionTimestamp: new Date(),
    });

    expect(unsubscribed.send).not.toHaveBeenCalled();
    expect(pushNotifications.sent).toHaveLength(1);
  });

  it("does not emit agent_attention_required when session suppresses the agent workspace", async () => {
    const { server } = createServer();
    const unsupported = connectClient(
      server,
      {
        deviceType: "web",
        appVisible: true,
        focusedAgentId: "agent-1",
        lastActivityAt: new Date(),
      },
      { supportsAgentWorkspace: false },
    );

    await asInternals<WebSocketServerInternals>(server).broadcastAgentAttention({
      agentId: "agent-1",
      provider: "claude",
      reason: "finished",
      attentionTimestamp: new Date(),
    });

    expect(unsupported.send).not.toHaveBeenCalled();
  });

  it("uses assistant preview text for finished notifications with markdown removed", async () => {
    const getLastAssistantMessage = vi.fn(
      async () => "**Done**. Updated `README.md` and [link](https://example.com).",
    );
    const { server, pushNotifications } = createServer({
      getAgent: vi.fn(() => ({
        config: { title: null },
        cwd: "/tmp/worktree",
        workspaceId: WORKSPACE_ID,
        pendingPermissions: new Map(),
      })),
      getLastAssistantMessage,
    });

    const ws = connectClient(server, elsewhere());

    await asInternals<WebSocketServerInternals>(server).broadcastAgentAttention({
      agentId: "agent-1",
      provider: "claude",
      reason: "finished",
      finishedTurnId: "turn-1",
      attentionTimestamp: new Date(),
    });

    expect(readAttentionRequiredMessage(ws).notification).toEqual({
      title: "Agent finished",
      body: "Done. Updated README.md and link.",
      data: {
        serverId: "srv-test",
        workspaceId: WORKSPACE_ID,
        agentId: "agent-1",
        reason: "finished",
      },
    });
    expect(pushNotifications.sent).toEqual([]);
    expect(getLastAssistantMessage).toHaveBeenCalledWith("agent-1", "turn-1");
  });

  it("sends push notifications regardless of UI label presence", async () => {
    const { server, pushNotifications } = createServer({
      getAgent: vi.fn(() => ({
        config: { title: null },
        cwd: "/tmp/worktree",
        workspaceId: WORKSPACE_ID,
        labels: {},
        pendingPermissions: new Map(),
      })),
    });

    await asInternals<WebSocketServerInternals>(server).broadcastAgentAttention({
      agentId: "agent-2",
      provider: "claude",
      reason: "error",
      attentionTimestamp: new Date(),
    });

    expect(pushNotifications.sent).toHaveLength(1);
  });

  it("routes a hidden stale focused browser tab's notification to the present Electron web client", async () => {
    const { server, pushNotifications } = createServer();
    const nowMs = Date.now();
    const electronWs = connectClient(server, {
      deviceType: "web",
      appVisible: false,
      focusedAgentId: "agent-Y",
      lastActivityAt: new Date(nowMs - 5_000),
    });
    const firefoxWs = connectClient(server, {
      deviceType: "web",
      appVisible: false,
      focusedAgentId: "agent-X",
      lastActivityAt: new Date(nowMs - 300_000),
    });

    await asInternals<WebSocketServerInternals>(server).broadcastAgentAttention({
      agentId: "agent-X",
      provider: "claude",
      reason: "finished",
      attentionTimestamp: new Date(),
    });

    expect(readAttentionRequiredMessage(electronWs).shouldNotify).toBe(true);
    expect(readAttentionRequiredMessage(firefoxWs).shouldNotify).toBe(false);
    expect(pushNotifications.sent).toEqual([]);
  });

  it("pushes non-error attention when the only connected client has never sent a heartbeat", async () => {
    const { server, pushNotifications } = createServer();
    const ws = connectClient(server, null);

    await asInternals<WebSocketServerInternals>(server).broadcastAgentAttention({
      agentId: "agent-no-heartbeat",
      provider: "claude",
      reason: "permission",
      attentionTimestamp: new Date(),
    });

    expect(readAttentionRequiredMessage(ws).shouldNotify).toBe(false);
    expect(pushNotifications.sent).toHaveLength(1);
  });

  it("pushes error attention with agent error NotificationKind when the only connected client has never sent a heartbeat", async () => {
    const { server, pushNotifications } = createServer();
    const ws = connectClient(server, null);

    await asInternals<WebSocketServerInternals>(server).broadcastAgentAttention({
      agentId: "agent-no-heartbeat",
      provider: "claude",
      reason: "error",
      attentionTimestamp: new Date(),
    });

    expect(readAttentionRequiredMessage(ws).shouldNotify).toBe(false);
    expect(pushNotifications.sentWithKind).toEqual([
      {
        payload: {
          title: "Agent needs attention",
          body: "Encountered an error.",
          data: {
            serverId: "srv-test",
            workspaceId: WORKSPACE_ID,
            agentId: "agent-no-heartbeat",
            reason: "error",
          },
        },
        kind: { kind: "agent", reason: "error" },
      },
    ]);
  });

  it("sends away pushes to every enabled phone, whatever its event preferences, but no finish", async () => {
    const home = mkdtempSync(path.join(tmpdir(), "paseo-ws-agent-prefs-"));
    try {
      const deliveries: Array<{ tokens: string[]; payload: PushPayload }> = [];
      const realPush = createPushNotifications({
        logger: createStub<pino.Logger>(createLogger()),
        filePath: path.join(home, "push-tokens.json"),
        deliver: async (tokens, payload) => {
          deliveries.push({ tokens, payload });
        },
      });
      // Phone A: explicit default preferences (permission: true, error: true, finished: false)
      realPush.renew("ExponentPushToken[phone-default]", DEFAULT_NOTIFICATION_PREFERENCES);
      // Phone B: finished enabled, error disabled
      realPush.renew("ExponentPushToken[phone-finished-only]", {
        ...DEFAULT_NOTIFICATION_PREFERENCES,
        events: {
          ...DEFAULT_NOTIFICATION_PREFERENCES.events,
          agentPermission: false,
          agentError: false,
          agentFinished: true,
        },
      });

      const { server } = createServer(undefined, realPush);

      await asInternals<WebSocketServerInternals>(server).broadcastAgentAttention({
        agentId: "agent-1",
        provider: "claude",
        reason: "finished",
        attentionTimestamp: new Date(1_000),
      });
      await asInternals<WebSocketServerInternals>(server).broadcastAgentAttention({
        agentId: "agent-1",
        provider: "claude",
        reason: "permission",
        attentionTimestamp: new Date(2_000),
      });
      await asInternals<WebSocketServerInternals>(server).broadcastAgentAttention({
        agentId: "agent-1",
        provider: "claude",
        reason: "error",
        attentionTimestamp: new Date(3_000),
      });

      expect(deliveries.map((d) => ({ tokens: d.tokens, reason: d.payload.data.reason }))).toEqual([
        {
          tokens: ["ExponentPushToken[phone-default]", "ExponentPushToken[phone-finished-only]"],
          reason: "permission",
        },
        {
          tokens: ["ExponentPushToken[phone-default]", "ExponentPushToken[phone-finished-only]"],
          reason: "error",
        },
      ]);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
  it("notifies once while an agent's finish stays unread", async () => {
    const { server } = createServer();
    const ws = connectClient(server, elsewhere());
    const broadcast = (attentionTimestamp: Date) =>
      asInternals<WebSocketServerInternals>(server).broadcastAgentAttention({
        agentId: "agent-1",
        provider: "claude",
        reason: "finished",
        attentionTimestamp,
      });
    const firstUnreadFinish = new Date(1_000);

    await broadcast(firstUnreadFinish);
    await broadcast(firstUnreadFinish);
    await broadcast(firstUnreadFinish);
    expect(countInAppNotifications(ws)).toBe(1);

    // After the user reads the agent (or marks it unread), its next unread finish is new.
    await broadcast(new Date(2_000));
    expect(countInAppNotifications(ws)).toBe(2);
  });

  it("notifies a repeated finish when the user had the agent on screen for the first one", async () => {
    const { server } = createServer();
    const activity = { ...elsewhere(), focusedAgentId: "agent-1" as string | null };
    const ws = connectClient(server, activity);
    const unreadFinish = new Date(1_000);
    const broadcast = () =>
      asInternals<WebSocketServerInternals>(server).broadcastAgentAttention({
        agentId: "agent-1",
        provider: "claude",
        reason: "finished",
        attentionTimestamp: unreadFinish,
      });

    await broadcast();
    expect(countInAppNotifications(ws)).toBe(0);

    // The user switches chats; the agent keeps finishing turns it starts on its own.
    activity.focusedAgentId = "agent-other";
    await broadcast();
    await broadcast();
    expect(countInAppNotifications(ws)).toBe(1);
  });

  it("bounds notifiedUnreadFinishAt and clears entries when an agent is evicted", async () => {
    const { server } = createServer();
    const ws = connectClient(server, elsewhere());
    const internals = asInternals<
      WebSocketServerInternals & {
        notifiedUnreadFinishAt: { size: number };
      }
    >(server);
    const serverWithEvict = server as unknown as {
      evictAgentNotificationState?: (agentId: string) => void;
    };

    const unreadFinish = new Date(1_000);
    const CAP = 2048;
    for (let i = 0; i < CAP + 5; i++) {
      await internals.broadcastAgentAttention({
        agentId: `agent-${i}`,
        provider: "claude",
        reason: "finished",
        attentionTimestamp: unreadFinish,
      });
    }
    expect(internals.notifiedUnreadFinishAt.size).toBe(CAP);
    expect(countInAppNotifications(ws)).toBe(CAP + 5);

    // Most recent agent is still deduplicated.
    await internals.broadcastAgentAttention({
      agentId: `agent-${CAP + 4}`,
      provider: "claude",
      reason: "finished",
      attentionTimestamp: unreadFinish,
    });
    expect(countInAppNotifications(ws)).toBe(CAP + 5);

    // Oldest agent was evicted by the cap, so re-broadcasting notifies again.
    await internals.broadcastAgentAttention({
      agentId: "agent-0",
      provider: "claude",
      reason: "finished",
      attentionTimestamp: unreadFinish,
    });
    expect(countInAppNotifications(ws)).toBe(CAP + 6);

    // Explicit lifecycle eviction removes the agent immediately.
    serverWithEvict.evictAgentNotificationState?.(`agent-${CAP + 4}`);
    expect(internals.notifiedUnreadFinishAt.size).toBe(CAP - 1);
    await internals.broadcastAgentAttention({
      agentId: `agent-${CAP + 4}`,
      provider: "claude",
      reason: "finished",
      attentionTimestamp: unreadFinish,
    });
    expect(countInAppNotifications(ws)).toBe(CAP + 7);
  });
});

describe("VoiceAssistantWebSocketServer AFK mode", () => {
  const watching = () => ({
    deviceType: "web" as const,
    appVisible: true,
    focusedAgentId: "agent-1",
    lastActivityAt: new Date(),
  });

  function failed(server: VoiceAssistantWebSocketServer, delegated: boolean) {
    return asInternals<WebSocketServerInternals>(server).broadcastAgentAttention({
      agentId: "agent-1",
      provider: "claude",
      reason: "error",
      delegated,
      attentionTimestamp: new Date(delegated ? 2_000 : 1_000),
    });
  }

  it("keeps a chat in view and a delegated agent quiet while the user is here", async () => {
    const { server, pushNotifications } = createServer();
    const ws = connectClient(server, watching());

    await failed(server, false);
    ws.send.mockClear();
    await failed(server, true);

    expect(pushNotifications.sent).toHaveLength(0);
    expect(ws.send).not.toHaveBeenCalled();
  });

  it("pushes a chat in view and a delegated agent with AFK on", async () => {
    const { server, daemonConfig, pushNotifications } = createServer();
    const ws = connectClient(server, watching());
    daemonConfig.afk = true;

    await failed(server, false);
    ws.send.mockClear();
    await failed(server, true);

    expect(pushNotifications.sent).toHaveLength(2);
    // The phone hears about the delegated agent; clients never do.
    expect(ws.send).not.toHaveBeenCalled();
  });

  it("pushes no finish with AFK on, from any agent", async () => {
    const { server, daemonConfig, pushNotifications } = createServer();
    connectClient(server, watching());
    daemonConfig.afk = true;

    for (const delegated of [false, true]) {
      await asInternals<WebSocketServerInternals>(server).broadcastAgentAttention({
        agentId: "agent-1",
        provider: "claude",
        reason: "finished",
        delegated,
        attentionTimestamp: new Date(),
      });
    }

    expect(pushNotifications.sent).toEqual([]);
  });

  it("pushes a delegated agent once every client is idle", async () => {
    const { server, pushNotifications } = createServer();
    connectClient(server, { ...watching(), lastActivityAt: new Date(Date.now() - 181_000) });

    await failed(server, true);

    expect(pushNotifications.sent).toHaveLength(1);
  });
});
