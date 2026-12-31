const FOLD = 380;
const FLIGHT = 900;
/** How high the plane rises over the straight way to the bar, where the screen has the room. */
const LIFT = 120;
/** The pill's width once it's folded: a circle of the plane's touch size. */
const FOLDED = 44;

const rect = (el) => el.getBoundingClientRect();
const centre = (box) => ({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
const move = (x, y, turn, scale) => `translate(${x}px,${y}px) rotate(${turn}deg) scale(${scale})`;

/** A copy drawn over [box], in a parent whose own corner is at [from]. */
function lay(copy, box, from = { left: 0, top: 0 }) {
  copy.setAttribute("aria-hidden", "true");
  copy.style.left = box.left - from.left + "px";
  copy.style.top = box.top - from.top + "px";
  copy.style.width = box.width + "px";
  copy.style.height = box.height + "px";
  return copy;
}

/**
 * The paper plane of a song's row. The row says which face it shows ("ask", its button; "wait",
 * the plane; "set", its place), and `update` draws that face. The plane only ever moves copies, so
 * the row is right at once for a finger, the focus and a screen reader.
 */
export function createPlane({ row, button, plane, label, dock, sky, copy, canMove }) {
  let face;
  let folding = null;

  const stop = () => {
    if (!folding) return;
    for (const each of folding.copies) each.remove();
    for (const each of [button, plane]) each.style.opacity = "";
    folding = null;
  };
  const appear = (delay) =>
    label.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay, fill: "backwards" });

  /** Folds the button at [box] into the plane at [spot], or unfolds it when [back]. */
  function fold(box, spot, back) {
    const from = rect(row);
    const pill = lay(copy("ghost pill", button.textContent), box, from);
    const flyer = lay(copy("ghost icon plane"), spot, from);
    const [open, shut] = [centre(box), centre(spot)];
    const timing = {
      duration: FOLD,
      easing: "ease-in-out",
      fill: "both",
      direction: back ? "reverse" : "normal",
    };
    row.append(pill, flyer);
    for (const each of [button, plane]) each.style.opacity = "0";
    const moves = [
      pill.animate(
        [
          { width: box.width + "px", transform: "none", opacity: 1 },
          { color: "transparent", opacity: 1, offset: 0.4 },
          {
            width: FOLDED + "px",
            transform: `translate(${shut.x - FOLDED / 2 - box.left}px,${shut.y - open.y}px)`,
            color: "transparent",
            opacity: 0,
          },
        ],
        timing,
      ),
      flyer.animate(
        [
          { transform: move(open.x - shut.x, open.y - shut.y, 40, 0.5), opacity: 0 },
          { opacity: 1, offset: 0.5 },
          { transform: move(0, 0, 0, 1), opacity: 1 },
        ],
        timing,
      ),
    ];
    folding = { copies: [pill, flyer], flyer, moves };
    moves[0].onfinish = stop;
  }

  /** Sends a plane from [box] to the guest's requests, which give a little as it lands. */
  function fly(box) {
    const from = centre(box);
    const stack = rect(dock);
    const to = { x: stack.left + 34, y: stack.top + stack.height / 2 };
    const lift = Math.max(0, Math.min(LIFT, from.y - 24));
    const flyer = lay(copy("ghost sky icon plane"), box);
    const steps = 16;
    const frames = Array.from({ length: steps + 1 }, (_, step) => {
      const at = step / steps;
      const arc = Math.sin(Math.PI * at);
      return {
        transform: move(
          (to.x - from.x) * at - 16 * arc,
          (to.y - from.y) * at - lift * arc,
          -165 * at,
          1 - 0.3 * at,
        ),
        opacity: at === 1 ? 0 : 1,
      };
    });
    sky.append(flyer);
    flyer.animate(frames, { duration: FLIGHT, easing: "ease-in-out", fill: "both" }).onfinish =
      () => flyer.remove();
    dock.animate([{ transform: "none" }, { transform: "translateY(3px)" }, { transform: "none" }], {
      duration: 240,
      delay: FLIGHT - 60,
      easing: "ease-out",
    });
  }

  return (next, update) => {
    const before = face;
    face = next;
    if (before === next) return update();
    const folds = (before === "ask" && next === "wait") || (before === "wait" && next === "ask");
    const flies = before === "wait" && next === "set";
    if (!(folds || flies) || !canMove(row)) {
      update();
      return stop();
    }
    if (flies) {
      const box = rect(folding ? folding.flyer : plane);
      update();
      stop();
      fly(box);
      appear(FLIGHT / 3);
    } else if (folding) {
      update();
      // An answer half way through takes the same paper back the way it came.
      for (const each of folding.moves) each.reverse();
    } else {
      const old = rect(next === "wait" ? button : plane);
      update();
      if (next === "wait") {
        fold(old, rect(plane), false);
        appear(FOLD / 2);
      } else fold(rect(button), old, true);
    }
  };
}
