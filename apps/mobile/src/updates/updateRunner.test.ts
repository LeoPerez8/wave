import assert from "node:assert/strict";
import { describe, it } from "node:test";

import * as Effect from "effect/Effect";

import { formatLogEntry, type NativeUpdate } from "@wave/core";

import { createUpdateRunner, type UpdateClient, type UpdateSurroundings } from "./updateRunner.ts";

/** A runner over a scripted update service, with what it did and logged written down. */
const setup = ({
  lastCheckAt: lastCheckAtAtStart = null,
  downloadApk,
  ...client
}: Partial<Omit<UpdateClient, "downloadApk">> & {
  /** What the download does, whichever network it's allowed on. */
  downloadApk?: Effect.Effect<boolean, unknown>;
  lastCheckAt?: number | null;
} = {}) => {
  const did: string[] = [];
  const logged: { level: string; message: string }[] = [];
  const notices: string[] = [];
  const surroundings: { -readonly [K in keyof UpdateSurroundings]: UpdateSurroundings[K] } = {
    network: "unmetered",
    playing: false,
    visible: true,
    installAccess: "silent",
  };
  let lastCheckAt: number | null = lastCheckAtAtStart;
  let lastApkAttempt: { version: string; at: number } | null = null;
  let now = 1_000_000_000;
  const runner = createUpdateRunner({
    client: {
      check: Effect.sync(() => {
        did.push("check");
        return false;
      }),
      download: Effect.sync(() => {
        did.push("download");
        return true;
      }),
      apply: Effect.sync(() => {
        did.push("apply");
      }),
      checkNative: Effect.succeed("none"),
      downloadApk: (allowMetered) =>
        downloadApk ??
        Effect.sync(() => {
          did.push(allowMetered ? "downloadApkOnMobileData" : "downloadApk");
          return true;
        }),
      openInstallPermission: Effect.sync(() => {
        did.push("permission");
      }),
      installApk: Effect.sync(() => {
        did.push("install");
      }),
      askMobileData: Effect.sync(() => {
        did.push("askMobileData");
        return true;
      }),
      offeredApkVersion: () => "1.3.0",
      ...client,
    },
    surroundings: () => surroundings,
    now: () => now,
    lastCheckAt: { get: () => lastCheckAt, set: (at) => (lastCheckAt = at) },
    lastApkAttempt: {
      get: () => lastApkAttempt,
      set: (attempt) => (lastApkAttempt = attempt),
    },
    log: (level, message) => logged.push({ level, message }),
    report: (notice) => notices.push(notice),
  });
  return {
    runner,
    did,
    logged,
    notices,
    surroundings,
    passMinutes: (minutes: number) => (now += minutes * 60_000),
    settle: () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
  };
};

const failing = Effect.fail(new Error("offline"));
const found: UpdateClient["check"] = Effect.succeed(true);

/** How Expo's native call fails offline, reaching the runner through `Effect.tryPromise`. */
const unreachable = Effect.tryPromise(() =>
  Promise.reject(
    Object.assign(
      new Error(
        "Call to function 'ExpoUpdates.checkForUpdateAsync' has been rejected.\n→ Caused by: java.net.UnknownHostException: Unable to resolve host \"updates.example\"?token=abc123",
      ),
      { code: "ERR_UPDATES_CHECK" },
    ),
  ),
);

describe("the update runner", () => {
  it("checks, downloads what it found, and holds it while Wave is visible", async () => {
    const { runner, did, settle } = setup({ check: found });
    runner.reconsider();
    await settle();
    runner.reconsider();
    await settle();
    assert.deepEqual(did, ["download"]);
  });

  it("doesn't apply again while the restart it asked for is on its way", async () => {
    const { runner, did, surroundings, settle } = setup({ check: found });
    runner.reconsider();
    await settle();
    surroundings.visible = false;
    runner.reconsider();
    await settle();
    runner.reconsider();
    await settle();
    assert.deepEqual(did, ["download", "apply"]);
  });

  it("holds the bundle through the background until the music stops", async () => {
    const { runner, did, surroundings, settle } = setup({ check: found });
    runner.reconsider();
    await settle();
    surroundings.visible = false;
    surroundings.playing = true;
    runner.reconsider();
    await settle();
    assert.deepEqual(did, ["download"]);
    surroundings.playing = false;
    runner.reconsider();
    await settle();
    assert.deepEqual(did, ["download", "apply"]);
  });

  it("applies when a download ends after Wave left the foreground", async () => {
    let finish: (isNew: boolean) => void = () => {};
    const { runner, did, surroundings, settle } = setup({
      check: found,
      download: Effect.callback<boolean>((resume) => {
        finish = (isNew) => resume(Effect.succeed(isNew));
      }),
    });
    runner.reconsider();
    await settle();
    surroundings.visible = false;
    runner.reconsider();
    finish(true);
    await settle();
    assert.deepEqual(did, ["apply"]);
  });

  it("doesn't check twice inside 15 minutes, even after a failure", async () => {
    let checks = 0;
    const { runner, passMinutes, settle } = setup({
      check: Effect.suspend(() => {
        checks++;
        return failing;
      }),
    });
    runner.reconsider();
    await settle();
    runner.reconsider();
    await settle();
    assert.equal(checks, 1);
    passMinutes(15);
    runner.reconsider();
    await settle();
    assert.equal(checks, 2);
  });

  it("keeps a failed check to the log", async () => {
    const { runner, logged, settle } = setup({ check: failing });
    runner.reconsider();
    await settle();
    assert.ok(
      logged.some(({ level, message }) => level === "warn" && /check failed/i.test(message)),
    );
  });

  it("names why a check or an APK check failed, past Effect's wrapper, redacted as every line is", async () => {
    const { runner, logged, settle } = setup({ check: unreachable, checkNative: unreachable });
    runner.reconsider();
    await settle();
    const warned = logged
      .filter(({ level }) => level === "warn")
      .map(({ message }) =>
        formatLogEntry({ at: 0, level: "warn", tag: "WaveUpdates", message }).slice(25, -1),
      );
    assert.ok(warned.length > 0);
    for (const line of warned) {
      assert.doesNotMatch(line, /Effect\.tryPromise/);
      assert.match(
        line,
        /failed: java\.net\.UnknownHostException: Unable to resolve host "updates\.example"\?token=\[redacted\]$/,
      );
    }
  });

  it("finds a failed download again at the next check", async () => {
    let downloads = 0;
    const { runner, logged, passMinutes, settle } = setup({
      check: found,
      download: Effect.suspend(() => {
        downloads++;
        return failing;
      }),
    });
    runner.reconsider();
    await settle();
    runner.reconsider();
    await settle();
    assert.equal(downloads, 1);
    assert.ok(logged.some(({ message }) => /download failed/i.test(message)));
    passMinutes(15);
    runner.reconsider();
    await settle();
    assert.equal(downloads, 2);
  });

  it("logs a check, a download and an apply", async () => {
    const { runner, logged, surroundings, settle } = setup({ check: found });
    runner.reconsider();
    await settle();
    surroundings.visible = false;
    runner.reconsider();
    await settle();
    const lines = logged.map(({ message }) => message).join("\n");
    assert.match(lines, /check/i);
    assert.match(lines, /download/i);
    assert.match(lines, /appl/i);
  });

  it("logs a failed apply and tries again at the next change, not in a loop", async () => {
    let applies = 0;
    const { runner, logged, surroundings, settle } = setup({
      check: found,
      apply: Effect.suspend(() => {
        applies++;
        return failing;
      }),
    });
    runner.reconsider();
    await settle();
    surroundings.visible = false;
    runner.reconsider();
    await settle();
    assert.equal(applies, 1);
    assert.ok(logged.some(({ message }) => /apply failed/i.test(message)));
    runner.reconsider();
    await settle();
    assert.equal(applies, 2);
  });

  it("doesn't hold on to a download that brought nothing new", async () => {
    const { runner, did, surroundings, settle } = setup({
      check: found,
      download: Effect.succeed(false),
    });
    runner.reconsider();
    await settle();
    surroundings.visible = false;
    runner.reconsider();
    await settle();
    assert.deepEqual(did, []);
  });

  describe("with a native update", () => {
    const nothingElse = { check: Effect.succeed(false) };
    const foundApk = { ...nothingElse, checkNative: Effect.succeed("available" as const) };

    it("downloads the APK and never installs it without a tap, in front or behind", async () => {
      const { runner, did, surroundings, settle } = setup(foundApk);
      runner.reconsider();
      await settle();
      assert.deepEqual(did, ["downloadApk"]);
      surroundings.visible = false;
      runner.reconsider();
      await settle();
      assert.deepEqual(did, ["downloadApk"]);
    });

    it("offers the APK only once it has downloaded", async () => {
      let finish: () => void = () => {};
      const { runner, settle } = setup({
        ...foundApk,
        downloadApk: Effect.callback<boolean>((resume) => {
          finish = () => resume(Effect.succeed(true));
        }),
      });
      const heard: (string | null)[] = [];
      runner.subscribe(() => heard.push(runner.offeredVersion()));
      runner.reconsider();
      await settle();
      assert.equal(runner.offeredVersion(), null);
      finish();
      await settle();
      assert.equal(runner.offeredVersion(), "1.3.0");
      assert.equal(heard.at(-1), "1.3.0");
    });

    it("doesn't offer an APK whose download isn't the signed file", async () => {
      const { runner, settle } = setup({ ...foundApk, downloadApk: Effect.succeed(false) });
      runner.reconsider();
      await settle();
      assert.equal(runner.offeredVersion(), null);
    });

    it("skips the download of an APK already on the phone, and installs at a tap", async () => {
      const { runner, did, settle } = setup({
        ...nothingElse,
        checkNative: Effect.succeed("downloaded"),
      });
      runner.reconsider();
      await settle();
      assert.deepEqual(did, []);
      runner.requestInstall();
      runner.reconsider();
      await settle();
      assert.deepEqual(did, ["install"]);
    });

    it("installs at a tap while music plays", async () => {
      const { runner, did, surroundings, settle } = setup(foundApk);
      surroundings.playing = true;
      runner.reconsider();
      await settle();
      runner.requestInstall();
      runner.reconsider();
      await settle();
      assert.deepEqual(did, ["downloadApk", "install"]);
    });

    it("ignores a tap with nothing downloaded, so a later download doesn't install", async () => {
      const { runner, did, settle } = setup(foundApk);
      runner.requestInstall();
      runner.reconsider();
      await settle();
      assert.deepEqual(did, ["downloadApk"]);
      runner.reconsider();
      await settle();
      assert.deepEqual(did, ["downloadApk"]);
    });

    it("carries out a tap made while another step runs, when that step ends", async () => {
      let finish: () => void = () => {};
      let checks = 0;
      const { runner, did, passMinutes, settle } = setup({
        check: Effect.suspend(() => {
          checks++;
          return checks === 1
            ? Effect.succeed(false)
            : Effect.callback<boolean>((resume) => {
                finish = () => resume(Effect.succeed(false));
              });
        }),
        checkNative: Effect.succeed("downloaded"),
      });
      runner.reconsider();
      await settle();
      passMinutes(15);
      runner.reconsider();
      await settle();
      runner.requestInstall();
      runner.reconsider();
      await settle();
      assert.deepEqual(did, []);
      finish();
      await settle();
      assert.deepEqual(did, ["install"]);
    });

    it("drops a tap when the check says the APK is no longer there", async () => {
      let update: "available" | "downloaded" = "downloaded";
      let finish: () => void = () => {};
      let checks = 0;
      const { runner, did, surroundings, passMinutes, settle } = setup({
        check: Effect.suspend(() => {
          checks++;
          return checks === 1
            ? Effect.succeed(false)
            : Effect.callback<boolean>((resume) => {
                finish = () => resume(Effect.succeed(false));
              });
        }),
        checkNative: Effect.suspend(() => Effect.succeed(update)),
      });
      surroundings.network = "metered";
      runner.reconsider();
      await settle();
      passMinutes(15);
      runner.reconsider();
      await settle();
      runner.requestInstall();
      update = "available";
      finish();
      await settle();
      surroundings.network = "unmetered";
      runner.reconsider();
      await settle();
      assert.deepEqual(did, ["downloadApk"]);
    });

    it("hides the offer from the tap on, and a second tap doesn't install twice", async () => {
      const { runner, did, settle } = setup(foundApk);
      runner.reconsider();
      await settle();
      runner.requestInstall();
      assert.equal(runner.offeredVersion(), null);
      runner.reconsider();
      await settle();
      runner.requestInstall();
      runner.reconsider();
      await settle();
      assert.deepEqual(did, ["downloadApk", "install"]);
    });

    it("offers it again after a declined confirmation, and installs at the next tap", async () => {
      const { runner, did, surroundings, settle } = setup(foundApk);
      surroundings.installAccess = "needsConfirmation";
      runner.reconsider();
      await settle();
      runner.requestInstall();
      runner.reconsider();
      await settle();
      surroundings.visible = false;
      runner.reconsider();
      await settle();
      surroundings.visible = true;
      runner.reconsider();
      await settle();
      assert.equal(runner.offeredVersion(), "1.3.0");
      assert.deepEqual(did, ["downloadApk", "install"]);
      runner.requestInstall();
      runner.reconsider();
      await settle();
      assert.deepEqual(did, ["downloadApk", "install", "install"]);
    });

    describe("without the install permission", () => {
      const atPermissionScreen = async () => {
        const context = setup(foundApk);
        context.surroundings.installAccess = "needsPermission";
        context.runner.reconsider();
        await context.settle();
        context.runner.requestInstall();
        context.runner.reconsider();
        await context.settle();
        return context;
      };

      it("never opens it without a tap", async () => {
        const { runner, did, surroundings, passMinutes, settle } = setup(foundApk);
        surroundings.installAccess = "needsPermission";
        runner.reconsider();
        await settle();
        passMinutes(24 * 60);
        runner.reconsider();
        await settle();
        assert.ok(!did.includes("permission"));
      });

      it("isn't taken for a decline before Wave has left for the screen", async () => {
        const { runner, did, surroundings, settle } = await atPermissionScreen();
        runner.reconsider();
        await settle();
        surroundings.visible = false;
        runner.reconsider();
        await settle();
        surroundings.installAccess = "needsConfirmation";
        surroundings.visible = true;
        runner.reconsider();
        await settle();
        assert.deepEqual(did, ["downloadApk", "permission", "install"]);
      });

      it("coming back without it offers the APK again, and doesn't reopen the screen", async () => {
        const { runner, did, surroundings, settle } = await atPermissionScreen();
        surroundings.visible = false;
        runner.reconsider();
        await settle();
        surroundings.visible = true;
        runner.reconsider();
        await settle();
        runner.reconsider();
        await settle();
        assert.deepEqual(did, ["downloadApk", "permission"]);
        assert.equal(runner.offeredVersion(), "1.3.0");
      });

      it("offers the APK again when the screen wouldn't open", async () => {
        const { runner, surroundings, logged, settle } = setup({
          ...foundApk,
          openInstallPermission: failing,
        });
        surroundings.installAccess = "needsPermission";
        runner.reconsider();
        await settle();
        runner.requestInstall();
        runner.reconsider();
        await settle();
        assert.equal(runner.offeredVersion(), "1.3.0");
        assert.ok(logged.some(({ level }) => level === "warn"));
      });
    });

    it("finds the APK at a launch inside the 15 minutes, with no bundle check", async () => {
      let checks = 0;
      const { runner, did, settle } = setup({
        check: Effect.sync(() => {
          checks++;
          return false;
        }),
        checkNative: Effect.succeed("downloaded"),
        lastCheckAt: 1_000_000_000 - 60_000,
      });
      runner.reconsider();
      await settle();
      assert.equal(checks, 0);
      assert.equal(runner.offeredVersion(), "1.3.0");
      assert.deepEqual(did, []);
    });

    it("waits for Wi-Fi, and doesn't take the bundle meanwhile", async () => {
      const { runner, did, surroundings, settle } = setup({ ...foundApk, check: found });
      surroundings.network = "metered";
      runner.reconsider();
      await settle();
      assert.deepEqual(did, []);
      surroundings.network = "unmetered";
      runner.reconsider();
      await settle();
      assert.deepEqual(did, ["downloadApk"]);
    });

    it("holds a waiting bundle behind the APK, even with Wave behind", async () => {
      const { runner, did, surroundings, settle } = setup({ ...foundApk, check: found });
      runner.reconsider();
      await settle();
      surroundings.visible = false;
      runner.reconsider();
      await settle();
      assert.deepEqual(did, ["downloadApk"]);
    });

    it("keeps a native check's failure from stopping the bundle's", async () => {
      const { runner, did, logged, settle } = setup({ check: found, checkNative: failing });
      runner.reconsider();
      await settle();
      assert.deepEqual(did, ["download"]);
      assert.ok(logged.some(({ level, message }) => level === "warn" && /APK/.test(message)));
    });

    it("after a failed install, waits a day to download again, as the failure may repeat", async () => {
      let installs = 0;
      const { runner, did, logged, passMinutes, settle } = setup({
        ...foundApk,
        installApk: Effect.suspend(() => {
          installs++;
          return failing;
        }),
      });
      runner.reconsider();
      await settle();
      runner.requestInstall();
      runner.reconsider();
      await settle();
      assert.equal(installs, 1);
      assert.ok(logged.some(({ message }) => /install failed/i.test(message)));
      const downloads = () => did.filter((step) => step === "downloadApk").length;
      passMinutes(15);
      runner.reconsider();
      await settle();
      assert.equal(downloads(), 1);
      passMinutes(24 * 60);
      runner.reconsider();
      await settle();
      assert.ok(downloads() > 1);
    });
  });

  describe("when something throws where nothing expected it", () => {
    const thrown = Effect.sync((): never => {
      throw new Error("the binder died");
    });

    it("isn't stuck: a throw in the APK check is logged, and the next check runs", async () => {
      let checks = 0;
      const { runner, logged, passMinutes, settle } = setup({
        check: Effect.sync(() => {
          checks++;
          return false;
        }),
        checkNative: thrown,
      });
      runner.reconsider();
      await settle();
      assert.ok(logged.some(({ level, message }) => level === "warn" && /binder/.test(message)));
      passMinutes(15);
      runner.reconsider();
      await settle();
      assert.equal(checks, 2);
    });

    it("isn't stuck by a throw in any other step", async () => {
      const { runner, did, logged, surroundings, settle } = setup({
        check: found,
        download: thrown,
      });
      runner.reconsider();
      await settle();
      assert.ok(logged.some(({ message }) => /binder/.test(message)));
      surroundings.network = "metered";
      runner.reconsider();
      await settle();
      assert.deepEqual(did, []);
    });
  });

  describe("when an APK's install or download comes to nothing", () => {
    it("doesn't download the same version again for a day after an install", async () => {
      let update: "available" | "downloaded" = "downloaded";
      const { runner, did, passMinutes, settle } = setup({
        check: Effect.succeed(false),
        checkNative: Effect.suspend(() => Effect.succeed(update)),
      });
      runner.reconsider();
      await settle();
      runner.requestInstall();
      runner.reconsider();
      await settle();
      assert.deepEqual(did, ["install"]);

      // Android refused it, and the file went with its answer.
      update = "available";
      for (const minutes of [15, 15, 15]) {
        passMinutes(minutes);
        runner.reconsider();
        await settle();
      }
      assert.deepEqual(did, ["install"]);

      passMinutes(24 * 60);
      runner.reconsider();
      await settle();
      assert.deepEqual(did.slice(0, 2), ["install", "downloadApk"]);
    });

    it("holds off the same way after a download that isn't the signed file", async () => {
      let downloads = 0;
      const { runner, logged, passMinutes, settle } = setup({
        checkNative: Effect.succeed("available"),
        downloadApk: Effect.sync(() => {
          downloads++;
          return false;
        }),
      });
      runner.reconsider();
      await settle();
      assert.equal(downloads, 1);
      assert.ok(logged.some(({ level, message }) => level === "warn" && /signed/.test(message)));
      passMinutes(15);
      runner.reconsider();
      await settle();
      runner.reconsider();
      await settle();
      assert.equal(downloads, 1);
    });

    it("doesn't hold off after a download that only failed", async () => {
      let downloads = 0;
      const { runner, passMinutes, settle } = setup({
        checkNative: Effect.succeed("available"),
        downloadApk: Effect.suspend(() => {
          downloads++;
          return failing;
        }),
      });
      runner.reconsider();
      await settle();
      passMinutes(15);
      runner.reconsider();
      await settle();
      assert.equal(downloads, 2);
    });

    it("doesn't hold back the next version", async () => {
      let offered = "1.3.0";
      let update: "available" | "downloaded" = "downloaded";
      const { runner, did, passMinutes, settle } = setup({
        check: Effect.succeed(false),
        checkNative: Effect.suspend(() => Effect.succeed(update)),
        offeredApkVersion: () => offered,
      });
      runner.reconsider();
      await settle();
      runner.requestInstall();
      runner.reconsider();
      await settle();
      offered = "1.3.1";
      update = "available";
      passMinutes(15);
      runner.reconsider();
      await settle();
      assert.deepEqual(did, ["install", "downloadApk"]);
    });
  });

  describe("the update action on the Version History row", () => {
    const apkAvailable: UpdateClient["checkNative"] = Effect.succeed("available");
    const apkDownloaded: UpdateClient["checkNative"] = Effect.succeed("downloaded");

    /** Past the first open's own check, so what follows comes from the tap. */
    const opened = async (client: Parameters<typeof setup>[0] = {}) => {
      const run = setup({ lastCheckAt: 999_999_000, ...client });
      run.runner.reconsider();
      await run.settle();
      run.did.length = 0;
      return run;
    };

    type Run = Pick<ReturnType<typeof setup>, "runner" | "settle">;
    /** A pull on Settings. */
    const pull = async ({ runner, settle }: Run) => {
      runner.pullToCheck();
      runner.reconsider();
      await settle();
    };
    /** A tap on Install Now, on the Version History row. */
    const installNow = async ({ runner, settle }: Run) => {
      runner.tapInstallNow();
      runner.reconsider();
      await settle();
    };

    it("checks at a tap inside the 15 minutes and says Wave is up to date", async () => {
      const run = await opened();
      await pull(run);
      assert.deepEqual(run.did, ["check"]);
      assert.deepEqual(run.notices, ["upToDate"]);
    });

    it("installs nothing at a pull with an update ready, which Install Now takes", async () => {
      const run = await opened({ checkNative: apkDownloaded });
      assert.equal(run.runner.buttonLook(), "installNow");
      await pull(run);
      assert.deepEqual(run.did, []);
      assert.equal(run.runner.buttonLook(), "installNow");
    });

    it("does nothing at Install Now with no update ready", async () => {
      const run = await opened();
      await installNow(run);
      assert.deepEqual(run.did, []);
      assert.deepEqual(run.notices, []);
    });

    it("installs at a tap a downloaded APK the pill was swiped away for", async () => {
      const run = await opened({ checkNative: apkDownloaded });
      assert.equal(run.runner.offeredVersion(), "1.3.0");
      await installNow(run);
      assert.deepEqual(run.did, ["install"]);
      assert.deepEqual(run.notices, []);
    });

    it("offers Install Now for a downloaded APK, which installs as the pill's tap does", async () => {
      const run = await opened({ checkNative: apkDownloaded });
      assert.equal(run.runner.buttonLook(), "installNow");
      run.surroundings.playing = true;
      await installNow(run);
      assert.deepEqual(run.did, ["install"]);
    });

    it("takes the pill's permission path from Install Now", async () => {
      const run = await opened({ checkNative: apkDownloaded });
      run.surroundings.installAccess = "needsPermission";
      assert.equal(run.runner.buttonLook(), "installNow");
      await installNow(run);
      assert.deepEqual(run.did, ["permission"]);
      // Android's screen takes Wave's place, and Wave comes back with the permission.
      run.surroundings.visible = false;
      run.runner.reconsider();
      run.surroundings.visible = true;
      run.surroundings.installAccess = "silent";
      run.runner.reconsider();
      await run.settle();
      assert.deepEqual(run.did, ["permission", "install"]);
    });

    it("says when Install Now's install fails, and is the refresh button once the APK is gone", async () => {
      const run = await opened({ checkNative: apkDownloaded, installApk: failing });
      assert.equal(run.runner.buttonLook(), "installNow");
      await installNow(run);
      assert.deepEqual(run.notices, ["installFailed"]);
      assert.equal(run.runner.buttonLook(), "idle");
    });

    it("holds Install Now disabled while Android has the APK, then offers it again", async () => {
      const run = await opened({ checkNative: apkDownloaded });
      await installNow(run);
      assert.deepEqual(run.did, ["install"]);
      assert.equal(run.runner.buttonLook(), "installing");
      run.runner.installAbandoned(false);
      assert.equal(run.runner.buttonLook(), "installNow");
    });

    it("is the refresh button, whose tap checks, for an APK no check has offered yet", async () => {
      let offering = false;
      let offered: string | null = null;
      const run = await opened({
        checkNative: Effect.sync(() => {
          if (offering) offered = "1.3.0";
          return "downloaded" as const;
        }),
        offeredApkVersion: () => offered,
      });
      assert.equal(run.runner.buttonLook(), "idle");
      offering = true;
      await pull(run);
      assert.deepEqual(run.did, ["check", "install"]);
    });

    it("keeps Install Now after Android's confirmation is declined, for another tap", async () => {
      const run = await opened({ checkNative: apkDownloaded });
      await installNow(run);
      run.runner.installAbandoned(false);
      assert.equal(run.runner.buttonLook(), "installNow");
      run.did.length = 0;
      await installNow(run);
      assert.deepEqual(run.did, ["install"]);
    });

    it("downloads and installs what the check finds", async () => {
      let answer: NativeUpdate = "none";
      const run = await opened({ checkNative: Effect.sync(() => answer) });
      answer = "available";
      await pull(run);
      assert.deepEqual(run.did, ["check", "downloadApk", "install"]);
    });

    it("follows the pill's permission path once the download is in", async () => {
      let answer: NativeUpdate = "none";
      const run = await opened({ checkNative: Effect.sync(() => answer) });
      run.surroundings.installAccess = "needsPermission";
      answer = "available";
      await pull(run);
      assert.deepEqual(run.did, ["check", "downloadApk", "permission"]);
    });

    it("asks before mobile data, then downloads on it and installs", async () => {
      let answer: NativeUpdate = "none";
      const run = await opened({ checkNative: Effect.sync(() => answer) });
      run.surroundings.network = "metered";
      answer = "available";
      await pull(run);
      assert.deepEqual(run.did, ["check", "askMobileData", "downloadApkOnMobileData", "install"]);
    });

    it("downloads nothing when the person declines mobile data", async () => {
      let answer: NativeUpdate = "none";
      const run = await opened({
        checkNative: Effect.sync(() => answer),
        askMobileData: Effect.succeed(false),
      });
      run.surroundings.network = "metered";
      answer = "available";
      await pull(run);
      assert.deepEqual(run.did, ["check"]);
      assert.deepEqual(run.notices, []);
      assert.equal(run.runner.buttonLook(), "idle");
    });

    it("leaves a bundle to its silent path, closing nothing", async () => {
      let available = false;
      const run = await opened({ check: Effect.sync(() => available) });
      available = true;
      await pull(run);
      assert.deepEqual(run.did, ["download"]);
      assert.deepEqual(run.notices, ["bundleOnItsWay"]);
    });

    it("turns into Install Now once the bundle a tap found is down, and reloads at a tap", async () => {
      let available = false;
      const run = await opened({ check: Effect.sync(() => available) });
      available = true;
      await pull(run);
      assert.equal(run.runner.buttonLook(), "installNow");
      run.did.length = 0;
      await installNow(run);
      assert.deepEqual(run.did, ["apply"]);
      assert.deepEqual(run.notices, ["bundleOnItsWay"]);
    });

    it("offers Install Now for a bundle Wave downloaded by itself, and reloads while music plays", async () => {
      const run = setup({ check: found });
      run.runner.reconsider();
      await run.settle();
      assert.deepEqual(run.did, ["download"]);
      assert.equal(run.runner.buttonLook(), "installNow");
      run.surroundings.playing = true;
      run.surroundings.network = "none";
      await installNow(run);
      assert.deepEqual(run.did, ["download", "apply"]);
      assert.deepEqual(run.notices, []);
    });

    it("says when the reload fails, and leaves Install Now for another try", async () => {
      const run = setup({ check: found, apply: failing });
      run.runner.reconsider();
      await run.settle();
      await installNow(run);
      assert.deepEqual(run.notices, ["installFailed"]);
      assert.equal(run.runner.buttonLook(), "installNow");
      run.notices.length = 0;
      await installNow(run);
      assert.deepEqual(run.notices, ["installFailed"]);
    });

    it("is the refresh button again when an APK turns up, as it holds the bundle back", async () => {
      let answer: NativeUpdate = "none";
      const run = setup({ check: found, checkNative: Effect.sync(() => answer) });
      run.runner.reconsider();
      await run.settle();
      assert.equal(run.runner.buttonLook(), "installNow");
      answer = "available";
      run.surroundings.network = "metered";
      run.passMinutes(15);
      run.runner.reconsider();
      await run.settle();
      assert.equal(run.runner.buttonLook(), "idle");
    });

    it("says when the check fails", async () => {
      const run = await opened({ checkNative: failing });
      await pull(run);
      assert.deepEqual(run.notices, ["checkFailed"]);
      run.notices.length = 0;
      run.passMinutes(1);
      await pull(run);
      assert.deepEqual(run.notices, ["checkFailed"]);
    });

    it("says the check failed with no network, and tries nothing", async () => {
      const run = await opened();
      run.surroundings.network = "none";
      await pull(run);
      assert.deepEqual(run.did, []);
      assert.deepEqual(run.notices, ["checkFailed"]);
      assert.equal(run.runner.buttonLook(), "idle");
    });

    it("says when the download fails or isn't the signed file", async () => {
      for (const downloadApk of [failing, Effect.succeed(false)]) {
        let answer: NativeUpdate = "none";
        const run = await opened({ checkNative: Effect.sync(() => answer), downloadApk });
        answer = "available";
        await pull(run);
        assert.deepEqual(run.notices, ["downloadFailed"]);
        assert.deepEqual(run.did, ["check"]);
      }
    });

    it("says nothing of an automatic download that fails", async () => {
      const run = setup({ checkNative: apkAvailable, downloadApk: failing });
      run.runner.reconsider();
      await run.settle();
      assert.deepEqual(run.notices, []);
    });

    it("says when an install fails, from the pill too", async () => {
      const run = await opened({ checkNative: apkDownloaded, installApk: failing });
      run.runner.requestInstall();
      run.runner.reconsider();
      await run.settle();
      assert.deepEqual(run.notices, ["installFailed"]);
    });

    it("says when Android refuses the install, and a tap can try again", async () => {
      const run = await opened({ checkNative: apkDownloaded });
      await installNow(run);
      run.runner.installRefused("1.3.0");
      assert.deepEqual(run.notices, ["installFailed"]);
      run.did.length = 0;
      await pull(run);
      assert.deepEqual(run.did, ["check", "install"]);
    });

    it("spins while checking, and a second tap doesn't check twice", async () => {
      let finish: (result: Effect.Effect<boolean>) => void = () => {};
      const run = await opened({
        check: Effect.callback<boolean>((resume) => {
          run.did.push("check");
          finish = resume;
        }),
      });
      run.runner.pullToCheck();
      run.runner.reconsider();
      assert.equal(run.runner.buttonLook(), "checking");
      run.runner.pullToCheck();
      run.runner.reconsider();
      finish(Effect.succeed(false));
      await run.settle();
      assert.deepEqual(run.did, ["check"]);
      assert.equal(run.runner.buttonLook(), "idle");
    });

    it("shows the percentage of a download, then Install Now once the APK is in", async () => {
      let finish: (result: Effect.Effect<boolean>) => void = () => {};
      let answer: NativeUpdate = "none";
      const run = await opened({
        checkNative: Effect.sync(() => answer),
        downloadApk: Effect.callback<boolean>((resume) => {
          finish = resume;
        }),
      });
      answer = "available";
      await pull(run);
      assert.deepEqual(run.runner.buttonLook(), { downloading: 0 });
      run.runner.downloadProgress(42);
      assert.deepEqual(run.runner.buttonLook(), { downloading: 42 });
      assert.equal(run.runner.buttonLook(), run.runner.buttonLook(), "a stable snapshot");
      finish(Effect.succeed(true));
      await run.settle();
      // The tap's download goes on to install: Install Now, held while Android has the APK.
      assert.equal(run.runner.buttonLook(), "installing");
      assert.deepEqual(run.did, ["check", "install"]);
    });

    it("joins an automatic download, installing what it brings", async () => {
      let finish: (result: Effect.Effect<boolean>) => void = () => {};
      const run = setup({
        checkNative: apkAvailable,
        downloadApk: Effect.callback<boolean>((resume) => {
          finish = resume;
        }),
      });
      run.runner.reconsider();
      await run.settle();
      assert.deepEqual(run.runner.buttonLook(), { downloading: 0 });
      run.runner.pullToCheck();
      run.runner.reconsider();
      finish(Effect.succeed(true));
      await run.settle();
      assert.deepEqual(run.did, ["check", "install"]);
    });
  });

  describe("when Wave leaves after a tap", () => {
    type Run = Pick<ReturnType<typeof setup>, "runner" | "surroundings" | "settle">;
    const apkDownloaded: UpdateClient["checkNative"] = Effect.succeed("downloaded");
    const leave = async ({ runner, surroundings, settle }: Run) => {
      surroundings.visible = false;
      runner.reconsider();
      await settle();
    };
    const comeBack = async ({ runner, surroundings, settle }: Run) => {
      surroundings.visible = true;
      runner.cameToFront();
      runner.reconsider();
      await settle();
    };
    /** Wave open with nothing found yet, so a tap's check is what finds the APK. */
    const openedFinding = async (client: Parameters<typeof setup>[0] = {}) => {
      const answer = { now: "none" as NativeUpdate };
      const run = setup({
        lastCheckAt: 999_999_000,
        checkNative: Effect.sync(() => answer.now),
        ...client,
      });
      run.runner.reconsider();
      await run.settle();
      run.did.length = 0;
      return { ...run, answer };
    };

    it("drops a tap waiting on a running step, so it installs nothing, then or on return", async () => {
      let finish: (result: Effect.Effect<boolean>) => void = () => {};
      const run = setup({
        checkNative: apkDownloaded,
        check: Effect.callback<boolean>((resume) => {
          finish = resume;
        }),
      });
      run.runner.reconsider();
      await run.settle();
      finish(Effect.succeed(false));
      await run.settle();
      // A later check under way holds the tap back.
      run.passMinutes(15);
      run.runner.reconsider();
      await run.settle();
      run.runner.requestInstall();
      run.runner.reconsider();
      await leave(run);
      finish(Effect.succeed(false));
      await run.settle();
      assert.deepEqual(run.did, []);
      await comeBack(run);
      assert.deepEqual(run.did, []);
      assert.equal(run.runner.offeredVersion(), "1.3.0");
    });

    it("keeps a download going, installs nothing when it ends, and offers the APK on return", async () => {
      let finish: (result: Effect.Effect<boolean>) => void = () => {};
      const run = await openedFinding({
        downloadApk: Effect.callback<boolean>((resume) => {
          finish = resume;
        }),
      });
      run.answer.now = "available";
      run.runner.pullToCheck();
      run.runner.reconsider();
      await run.settle();
      assert.deepEqual(run.runner.buttonLook(), { downloading: 0 });
      await leave(run);
      assert.deepEqual(run.runner.buttonLook(), { downloading: 0 }, "still running");
      finish(Effect.succeed(true));
      await run.settle();
      assert.deepEqual(run.did, ["check"]);
      await comeBack(run);
      assert.deepEqual(run.did, ["check"]);
      assert.equal(run.runner.offeredVersion(), "1.3.0");
      assert.deepEqual(run.notices, []);
    });

    it("doesn't take a download ending behind for a tap, before Wave has seen itself leave", async () => {
      let finish: (result: Effect.Effect<boolean>) => void = () => {};
      const run = await openedFinding({
        downloadApk: Effect.callback<boolean>((resume) => {
          finish = resume;
        }),
      });
      run.answer.now = "available";
      run.runner.pullToCheck();
      run.runner.reconsider();
      await run.settle();
      run.surroundings.visible = false;
      finish(Effect.succeed(true));
      await run.settle();
      assert.deepEqual(run.did, ["check"]);
      assert.equal(run.runner.offeredVersion(), "1.3.0");
    });

    it("never opens the permission screen by itself when a requested download ends behind", async () => {
      let finish: (result: Effect.Effect<boolean>) => void = () => {};
      const run = await openedFinding({
        downloadApk: Effect.callback<boolean>((resume) => {
          finish = resume;
        }),
      });
      run.surroundings.installAccess = "needsPermission";
      run.answer.now = "available";
      run.runner.pullToCheck();
      run.runner.reconsider();
      await run.settle();
      await leave(run);
      finish(Effect.succeed(true));
      await run.settle();
      await comeBack(run);
      assert.deepEqual(run.did, ["check"]);
    });

    it("doesn't ask about mobile data on a later return", async () => {
      let finish: (result: Effect.Effect<boolean>) => void = () => {};
      const run = await openedFinding({
        check: Effect.callback<boolean>((resume) => {
          finish = resume;
        }),
      });
      run.surroundings.network = "metered";
      run.answer.now = "available";
      run.runner.pullToCheck();
      run.runner.reconsider();
      await leave(run);
      finish(Effect.succeed(false));
      await run.settle();
      await comeBack(run);
      assert.deepEqual(run.did, []);
      assert.equal(run.runner.buttonLook(), "idle");
    });

    it("says nothing of a requested check that ends behind", async () => {
      let finish: (result: Effect.Effect<boolean>) => void = () => {};
      const run = await openedFinding({
        check: Effect.callback<boolean>((resume) => {
          finish = resume;
        }),
      });
      run.runner.pullToCheck();
      run.runner.reconsider();
      assert.equal(run.runner.buttonLook(), "checking");
      await leave(run);
      assert.equal(run.runner.buttonLook(), "idle");
      finish(Effect.succeed(false));
      await run.settle();
      assert.deepEqual(run.notices, []);
    });

    it("lets a tap made on return follow a download still running", async () => {
      let finish: (result: Effect.Effect<boolean>) => void = () => {};
      const run = await openedFinding({
        downloadApk: Effect.callback<boolean>((resume) => {
          finish = resume;
        }),
      });
      run.answer.now = "available";
      run.runner.pullToCheck();
      run.runner.reconsider();
      await run.settle();
      await leave(run);
      await comeBack(run);
      run.runner.pullToCheck();
      run.runner.reconsider();
      finish(Effect.succeed(true));
      await run.settle();
      assert.deepEqual(run.did, ["check", "install"]);
    });

    it("still continues from the permission screen with access granted", async () => {
      const run = await openedFinding({ checkNative: apkDownloaded });
      run.surroundings.installAccess = "needsPermission";
      run.runner.requestInstall();
      run.runner.reconsider();
      await run.settle();
      assert.deepEqual(run.did, ["permission"]);
      await leave(run);
      run.surroundings.installAccess = "needsConfirmation";
      await comeBack(run);
      assert.deepEqual(run.did, ["permission", "install"]);
    });
  });

  describe("when a handover to Android goes nowhere", () => {
    const handedOver = async () => {
      const run = setup({ lastCheckAt: 999_999_000, checkNative: Effect.succeed("downloaded") });
      run.runner.reconsider();
      await run.settle();
      run.runner.requestInstall();
      run.runner.reconsider();
      await run.settle();
      assert.deepEqual(run.did, ["install"]);
      assert.equal(run.runner.offeredVersion(), null, "no offer while Android has it");
      run.did.length = 0;
      return run;
    };

    it("offers the APK again on a return to the front, and the button works", async () => {
      const run = await handedOver();
      run.runner.cameToFront();
      assert.equal(run.runner.offeredVersion(), "1.3.0");
      run.runner.tapInstallNow();
      run.runner.reconsider();
      await run.settle();
      assert.deepEqual(run.did, ["install"]);
    });

    it("offers it again with no toast when Android's session is abandoned, Wave in front", async () => {
      const run = await handedOver();
      const heard: (string | null)[] = [];
      run.runner.subscribe(() => heard.push(run.runner.offeredVersion()));
      run.runner.installAbandoned(false);
      assert.equal(run.runner.offeredVersion(), "1.3.0");
      assert.equal(heard.at(-1), "1.3.0");
      assert.deepEqual(run.notices, []);
    });

    it("says so when Android's confirmation couldn't be shown", async () => {
      const run = await handedOver();
      run.runner.installAbandoned(true);
      assert.equal(run.runner.offeredVersion(), "1.3.0");
      assert.deepEqual(run.notices, ["installFailed"]);
    });

    it("doesn't drop a new tap when an old session's abandonment arrives", async () => {
      const run = await handedOver();
      run.runner.cameToFront();
      run.runner.requestInstall();
      run.runner.installAbandoned(false);
      run.runner.reconsider();
      await run.settle();
      assert.deepEqual(run.did, ["install"]);
    });
  });
});

describe("a change of the channel this phone follows", () => {
  /** A step that ends when the test says. */
  const later = <A>() => {
    let end: (value: A) => void = () => {};
    const step = Effect.promise(() => new Promise<A>((resolve) => (end = resolve)));
    return { step, end: (value: A) => end(value) };
  };

  it("drops a downloaded bundle and checks at once, inside the 15 minutes", async () => {
    let checks = 0;
    const { runner, did, surroundings, settle } = setup({
      check: Effect.sync(() => ++checks === 1),
    });
    runner.reconsider();
    await settle();
    assert.equal(runner.buttonLook(), "installNow");

    runner.channelChanged();
    assert.equal(runner.buttonLook(), "idle");
    await settle();
    assert.equal(checks, 2);
    surroundings.visible = false;
    runner.reconsider();
    await settle();
    assert.deepEqual(did, ["download"], "the other channel's bundle isn't applied");
  });

  it("drops a downloaded APK, with the tap on it", async () => {
    let native: NativeUpdate = "downloaded";
    const { runner, did, settle } = setup({ checkNative: Effect.sync(() => native) });
    runner.reconsider();
    await settle();
    assert.equal(runner.offeredVersion(), "1.3.0");
    native = "none";
    runner.requestInstall();
    runner.channelChanged();
    assert.equal(runner.offeredVersion(), null);
    await settle();
    assert.equal(runner.offeredVersion(), null);
    assert.deepEqual(did, ["check", "check"]);
  });

  it("ignores Android refusing an install handed over before it, whatever is ready now", async () => {
    let offered: string | null = "1.3.0-ti";
    const { runner, did, notices, settle } = setup({
      checkNative: Effect.sync(() => (offered === null ? "none" : "downloaded")),
      offeredApkVersion: () => offered,
    });
    const handOver = async () => {
      runner.reconsider();
      await settle();
      runner.requestInstall();
      runner.reconsider();
      await settle();
    };
    await handOver();
    assert.deepEqual(did, ["check", "install"]);
    for (const now of [null, "1.4.0"]) {
      offered = now;
      runner.channelChanged();
      await settle();
      did.length = 0;
      runner.installRefused("1.3.0-ti");
      runner.reconsider();
      await settle();
      assert.equal(runner.offeredVersion(), now);
      assert.deepEqual(did, []);
      assert.deepEqual(notices, []);
    }
  });

  it("ignores what a check still running finds, and doesn't wait for it", async () => {
    const old = later<boolean>();
    let checks = 0;
    const { runner, did, settle } = setup({
      check: Effect.suspend(() => (++checks === 1 ? old.step : Effect.succeed(false))),
    });
    runner.reconsider();
    await settle();
    runner.channelChanged();
    await settle();
    assert.equal(checks, 2);
    old.end(true);
    await settle();
    runner.reconsider();
    await settle();
    assert.deepEqual(did, []);
    assert.equal(checks, 2);
  });

  it("ignores a bundle whose download ends after it", async () => {
    const old = later<boolean>();
    let checks = 0;
    const { runner, did, surroundings, settle } = setup({
      check: Effect.sync(() => ++checks === 1),
      download: old.step,
    });
    runner.reconsider();
    await settle();
    runner.channelChanged();
    old.end(true);
    await settle();
    surroundings.visible = false;
    runner.reconsider();
    await settle();
    assert.equal(checks, 2);
    assert.deepEqual(did, []);
    assert.equal(runner.buttonLook(), "idle");
  });

  it("ignores an APK whose download ends after it, asked for or not", async () => {
    const old = later<boolean>();
    let native: NativeUpdate = "available";
    const { runner, did, notices, settle } = setup({
      checkNative: Effect.sync(() => native),
      downloadApk: old.step,
    });
    runner.pullToCheck();
    runner.reconsider();
    await settle();
    assert.deepEqual(runner.buttonLook(), { downloading: 0 });
    native = "none";
    runner.channelChanged();
    assert.equal(runner.buttonLook(), "idle");
    old.end(true);
    await settle();
    assert.equal(runner.offeredVersion(), null);
    assert.deepEqual(did, ["check", "check"]);
    assert.deepEqual(notices, []);
  });

  it("keeps to the mobile data rules: an APK found on it waits, unasked", async () => {
    let native: NativeUpdate = "none";
    const { runner, did, surroundings, settle } = setup({
      checkNative: Effect.sync(() => native),
    });
    surroundings.network = "metered";
    runner.reconsider();
    await settle();
    native = "available";
    runner.channelChanged();
    await settle();
    assert.deepEqual(did, ["check", "check"]);
  });

  it("checks once back online when it was made offline", async () => {
    const { runner, did, surroundings, settle } = setup();
    runner.reconsider();
    await settle();
    surroundings.network = "none";
    runner.channelChanged();
    await settle();
    assert.deepEqual(did, ["check"]);
    surroundings.network = "unmetered";
    runner.reconsider();
    await settle();
    assert.deepEqual(did, ["check", "check"]);
  });
});
