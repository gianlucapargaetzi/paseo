import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";
import { createTempDir, removeTempDir } from "../../test-utils/temp-dir.js";
import { createTestPaseoDaemon, type TestPaseoDaemon } from "../test-utils/paseo-daemon.js";
import { DaemonClient } from "../test-utils/daemon-client.js";

async function connect(daemon: TestPaseoDaemon): Promise<DaemonClient> {
  const client = new DaemonClient({ url: `ws://127.0.0.1:${daemon.port}/ws` });
  await client.connect();
  return client;
}

test("AFK mode survives a daemon restart without touching config.json", async () => {
  const paseoHomeRoot = await createTempDir("paseo-afk-", { cleanup: "manual" });
  try {
    const first = await createTestPaseoDaemon({ paseoHomeRoot, cleanup: false });
    const firstClient = await connect(first);
    expect((await firstClient.getDaemonConfig()).config.afk).toBe(false);
    expect((await firstClient.patchDaemonConfig({ afk: true })).config.afk).toBe(true);
    await firstClient.close();
    await first.close();

    const second = await createTestPaseoDaemon({ paseoHomeRoot, cleanup: false });
    const secondClient = await connect(second);
    expect((await secondClient.getDaemonConfig()).config.afk).toBe(true);
    expect(secondClient.getLastServerInfoMessage()?.features?.afkMode).toBe(true);
    await secondClient.close();
    await second.close();

    const configPath = path.join(paseoHomeRoot, ".paseo", "config.json");
    const persisted = existsSync(configPath) ? readFileSync(configPath, "utf8") : "";
    expect(persisted).not.toContain('"afk"');
  } finally {
    await removeTempDir(paseoHomeRoot);
  }
}, 60000);
