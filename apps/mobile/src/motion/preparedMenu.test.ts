import { installMenuPreview } from "./menuPreview.ts";
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs } from "../perf/renderHarness.ts";
import type { PressedElement } from "./pressedRect.ts";

// A row whose long press only opens a menu prepares it during the hold (#1611).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ Press }, overlay, { pressedElement, pressedRect, runPressedAt }] = await loadWithStubs<
  [
    typeof import("./Press.tsx"),
    typeof import("../overlay/overlay.ts"),
    typeof import("./pressedRect.ts"),
  ]
>(
  [
    import.meta.resolve("./Press.tsx"),
    import.meta.resolve("../overlay/overlay.ts"),
    import.meta.resolve("./pressedRect.ts"),
  ],
  nativeStubs(),
);

const ROW = { x: 0, y: 200, width: 412, height: 56 };
const createNodeMock = () => ({
  measureInWindow: (done: (x: number, y: number, w: number, h: number) => void) =>
    done(ROW.x, ROW.y, ROW.width, ROW.height),
});

let renderer: ReactTestRenderer | undefined;
/** A song row's press: its long press opens a menu, prepared during the hold. */
const row = (onPress: () => void) =>
  createElement(
    Press,
    { onPress, onLongPress: () => openMenu(), preparesMenu: true } as unknown as Parameters<
      typeof Press
    >[0],
    null,
  );
let menus = 0;
const openMenu = () => {
  menus++;
  overlay.openOverlay({ label: "Song", render: () => null });
};

// Press counts the hold from the touch's timestamp against performance.now(), so the test's clock
// moves with the mocked timers: a loaded runner's real time can't shorten the hold.
let clock = 0;
beforeEach(async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  clock = 1_000;
  mock.method(performance, "now", () => clock);
  menus = 0;
  await act(() => {
    renderer = create(
      row(() => {}),
      { createNodeMock },
    );
  });
});
afterEach(async () => {
  await act(() => renderer?.unmount());
  await act(() => overlay.dismissAllOverlays());
  mock.timers.reset();
  mock.restoreAll();
});

const press = (): ReactTestInstance =>
  renderer!.root.find((node) => (node.type as unknown) === "pressable");
const touch = (x: number, y: number, timestamp = performance.now()) => ({
  nativeEvent: { pageX: x, pageY: y, timestamp },
  persist: () => {},
});
/** Time passes on JS's timers; the anchor's measurement answers. */
const wait = async (ms: number) => {
  await act(async () => {
    clock += ms;
    mock.timers.tick(ms);
    await Promise.resolve();
    await Promise.resolve();
  });
};

test("a finger resting 40 ms runs the menu's handler hidden; the delay opens that card, run once", async () => {
  press().props.onTouchStart(touch(100, 220));
  await wait(30);
  assert.equal(menus, 0);
  await wait(15);
  assert.equal(menus, 1);
  assert.notEqual(overlay.hostCards().prepared, null);
  assert.equal(overlay.isOverlayOpen(), false);
  // Pressability's long-press timer, at the delay.
  await act(() => press().props.onLongPress(touch(100, 220)));
  assert.equal(menus, 1);
  assert.equal(overlay.hostCards().prepared, null);
  assert.equal(overlay.isOverlayOpen(), true);
});

test("a finger that slides as a scroll starts prepares nothing", async () => {
  press().props.onTouchStart(touch(100, 220));
  await wait(20);
  press().props.onTouchMove(touch(100, 240));
  await wait(40);
  assert.equal(menus, 0);
  assert.equal(overlay.hostCards().prepared, null);
});

test("a scroll taking a prepared touch drops its card", async () => {
  press().props.onTouchStart(touch(100, 220));
  await wait(45);
  assert.notEqual(overlay.hostCards().prepared, null);
  await act(() =>
    press().props.onPressOut({
      ...touch(100, 220),
      dispatchConfig: { registrationName: "onResponderTerminate" },
    }),
  );
  assert.equal(overlay.hostCards().prepared, null);
  await act(() => press().props.onLongPress(touch(100, 220)));
  assert.equal(overlay.isOverlayOpen(), false);
});

test("a lift before the delay drops the prepared card, and the tap runs", async () => {
  let taps = 0;
  await act(() => {
    renderer!.update(row(() => void taps++));
  });
  const down = performance.now();
  press().props.onTouchStart(touch(100, 220, down));
  await wait(45);
  await act(() => press().props.onTouchEnd(touch(100, 220, down + 60)));
  assert.equal(overlay.hostCards().prepared, null);
  press().props.onPress(touch(100, 220, down + 60));
  assert.equal(taps, 1);
  assert.equal(overlay.isOverlayOpen(), false);
});

test("the UI thread showing the veil opens the menu before Pressability's timer, and the lift is no tap", async () => {
  let taps = 0;
  await act(() => {
    renderer!.update(row(() => void taps++));
  });
  const down = performance.now();
  press().props.onTouchStart(touch(100, 220, down));
  await wait(45);
  const hold = overlay.hostCards().prepared?.hold;
  assert.notEqual(hold, undefined);
  await act(() => hold!.shown(down + 500, true));
  assert.equal(overlay.isOverlayOpen(), true);
  // Pressability heard the lift before its own timer fired: it calls the tap.
  press().props.onPress(touch(100, 220, down + 600));
  assert.equal(taps, 0);
  await act(() => press().props.onLongPress(touch(100, 220)));
  assert.equal(menus, 1);
});

test("finger down arms only the shell, a cancelled touch disarms it", async () => {
  const events: number[] = [];
  const uninstall = installMenuPreview(({ touchAt }) => {
    events.push(touchAt);
    return () => events.push(-1);
  });
  try {
    press().props.onTouchStart(touch(100, 220, 990));
    assert.equal(menus, 0);
    assert.deepEqual(events, [990]);
    press().props.onTouchCancel(touch(100, 220));
    assert.deepEqual(events, [990, -1]);
    await wait(120);
    assert.equal(menus, 0);
  } finally {
    uninstall();
  }
});

test("a menu handler that opens nothing withdraws the preview before the deadline", async () => {
  let armed = false;
  const uninstall = installMenuPreview(() => {
    armed = true;
    return () => {
      armed = false;
    };
  });
  try {
    await act(() =>
      renderer!.update(
        createElement(Press, {
          ...row(() => {}).props,
          onLongPress: () => {},
        }),
      ),
    );
    press().props.onTouchStart(touch(100, 220));
    assert.equal(armed, true);
    await wait(45);
    assert.equal(armed, false);
    assert.equal(overlay.isOverlayOpen(), false);
  } finally {
    uninstall();
  }
});

/**
 * A row whose menu's read is answered by hand, held past the delay with the shell on screen, as
 * `OverlayHost` shows it from the touch alone (#2612).
 */
const heldOverRead = async () => {
  const shell = { up: false, atDelay: () => {} };
  const uninstall = installMenuPreview(({ shown, touchAt, delayMs }) => {
    shell.up = true;
    shell.atDelay = () => shown(touchAt + delayMs);
    return () => {
      shell.up = false;
    };
  });
  let answer!: (menu: (() => void) | null) => void;
  let fail!: (error: Error) => void;
  const answers: (typeof answer)[] = [];
  let pressed: PressedElement | undefined;
  await act(() =>
    renderer!.update(
      createElement(Press, {
        ...row(() => {}).props,
        onLongPress: () => {
          pressed = pressedElement();
          const read = new Promise<(() => void) | null>((resolve, reject) => {
            answer = resolve;
            answers.push(resolve);
            fail = reject;
          });
          void overlay.followUp(async () => (await read)?.()).catch(() => {});
        },
      }),
    ),
  );
  press().props.onTouchStart(touch(100, 220));
  await wait(45);
  return {
    shell,
    uninstall,
    /** Answers the newest press's read. */
    answer: (menu: (() => void) | null) => answer(menu),
    firstAnswer: () => answers[0]!,
    pressed: () => pressed,
    fail: () => fail(new Error("read failed")),
  };
};

test("a menu whose read is slow opens once it's read, a finger that drifted since keeping it (#2612)", async () => {
  const { shell, uninstall, answer } = await heldOverRead();
  try {
    await act(() => shell.atDelay());
    await wait(3000);
    assert.equal(shell.up, true);
    await act(() => press().props.onTouchMove(touch(100, 245)));
    await act(() => press().props.onPressOut(touch(100, 245)));
    answer(openMenu);
    await wait(0);
    assert.equal(overlay.isOverlayOpen(), true);
  } finally {
    uninstall();
  }
});

for (const [name, end] of [
  ["fails", (held: Awaited<ReturnType<typeof heldOverRead>>) => held.fail()],
  ["finds nothing to open", (held: Awaited<ReturnType<typeof heldOverRead>>) => held.answer(null)],
] as const) {
  test(`a menu whose read ${name} takes the shell away, the finger still down (#2612)`, async () => {
    const held = await heldOverRead();
    try {
      await act(() => held.shell.atDelay());
      end(held);
      await wait(0);
      assert.equal(held.shell.up, false);
      assert.equal(overlay.isOverlayOpen(), false);
    } finally {
      held.uninstall();
    }
  });

  test(`a menu whose read ${name} before the delay shows no shell at it (#2612)`, async () => {
    const held = await heldOverRead();
    try {
      end(held);
      await wait(0);
      assert.equal(held.shell.up, false);
    } finally {
      held.uninstall();
    }
  });
}

test("a menu handler that throws takes the shell away (#2612)", async () => {
  let up = false;
  const uninstall = installMenuPreview(() => {
    up = true;
    return () => {
      up = false;
    };
  });
  try {
    await act(() =>
      renderer!.update(
        createElement(Press, {
          ...row(() => {}).props,
          onLongPress: () => {
            pressedRect();
            throw new Error("no menu");
          },
        }),
      ),
    );
    press().props.onTouchStart(touch(100, 220));
    assert.throws(() => mock.timers.tick(45), /no menu/);
    assert.equal(up, false);
  } finally {
    uninstall();
  }
});

test("a press that opens nothing takes its shell away while an older press of the row still reads (#2612)", async () => {
  const older = await heldOverRead();
  try {
    await act(() => older.shell.atDelay());
    await act(() => press().props.onPressOut(touch(100, 220)));
    // The row is held again: this press has its own read and its own shell.
    press().props.onTouchStart(touch(100, 220));
    await wait(45);
    await act(() => older.shell.atDelay());
    assert.equal(older.shell.up, true);
    const answerOlder = older.firstAnswer();
    older.answer(null);
    await wait(0);
    assert.equal(older.shell.up, false);
    answerOlder(null);
    await wait(0);
    assert.equal(overlay.isOverlayOpen(), false);
  } finally {
    older.uninstall();
  }
});

test("a press that opens nothing takes its shell away while the row's older card fades out (#2612)", async () => {
  const held = await heldOverRead();
  try {
    await act(() => held.shell.atDelay());
    held.answer(openMenu);
    await wait(0);
    await act(() => press().props.onPressOut(touch(100, 220)));
    await act(() => overlay.dismissAllOverlays());
    assert.equal(overlay.hostCards().entries.length > 0, true, "the card is fading out");
    press().props.onTouchStart(touch(100, 220));
    await wait(45);
    await act(() => held.shell.atDelay());
    held.answer(null);
    await wait(0);
    assert.equal(held.shell.up, false);
  } finally {
    held.uninstall();
  }
});

test("a menu opened by a read inside the press's read keeps the shell (#2612)", async () => {
  const held = await heldOverRead();
  try {
    await act(() => held.shell.atDelay());
    let answerInner!: () => void;
    // As `openPressedMenu` does: the press's handler runs again, as a new origin of that press.
    held.answer(() =>
      runPressedAt(
        undefined,
        () => {
          pressedRect();
          void overlay.followUp(async () => {
            await new Promise<void>((resolve) => (answerInner = resolve));
            openMenu();
          });
        },
        { key: held.pressed()!.key, nothingOpened: held.pressed()!.nothingOpened },
      ),
    );
    await wait(0);
    assert.equal(held.shell.up, true, "a read of this press is still coming");
    answerInner();
    await wait(0);
    assert.equal(overlay.isOverlayOpen(), true);
    assert.equal(held.shell.up, true);
  } finally {
    held.uninstall();
  }
});
