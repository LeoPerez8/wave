import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { lookPreviewBar, lookPreviewStep, type LookPreview, type LookRow } from "./index.ts";
import { ptBR as pt } from "./cataloguePtBr.ts";

const look = (id: string, name: string, snapshot = "{}"): LookRow => ({
  id,
  name,
  snapshot,
  published: false,
  updatedAt: 1,
});

const night = look("n1", "Night", '{"appearance":"dark"}');
const mist = look("m1", "Mist", '{"appearance":"light"}');
const peach = look("community:p1", "Peach", '{"appearance":"light"}');

const previewing = (row: LookRow, origin: LookPreview["origin"] = "appearance"): LookPreview => ({
  look: row,
  author: null,
  origin,
});

describe("a Look's preview: start, swap and navigate", () => {
  test("a tap starts it: the Look shows, TalkBack hears it, nothing is kept", () => {
    const step = lookPreviewStep(null, { kind: "start", look: night, origin: "appearance" });
    assert.deepEqual(step.preview, { look: night, author: null, origin: "appearance" });
    assert.equal(step.show, night);
    assert.equal(step.keep, null);
    assert.equal(step.announce, "Previewing Night");
  });

  test("a community Look keeps its author and where it was picked", () => {
    const step = lookPreviewStep(null, {
      kind: "start",
      look: peach,
      author: "Rafa",
      origin: "community",
    });
    assert.deepEqual(step.preview, { look: peach, author: "Rafa", origin: "community" });
  });

  test("with no origin given, a new preview returns to Appearance", () => {
    assert.equal(
      lookPreviewStep(null, { kind: "start", look: night }).preview?.origin,
      "appearance",
    );
  });

  test("tapping another Look swaps it, keeping where the preview started unless told", () => {
    const step = lookPreviewStep(previewing(night, "community"), { kind: "start", look: mist });
    assert.deepEqual(step.preview, { look: mist, author: null, origin: "community" });
    assert.equal(step.show, mist);
    assert.equal(step.keep, null);
    assert.equal(step.announce, "Previewing Mist");
    const moved = lookPreviewStep(previewing(night, "community"), {
      kind: "start",
      look: mist,
      origin: "appearance",
    });
    assert.equal(moved.preview?.origin, "appearance");
  });

  test("tapping the Look already previewed changes nothing and says nothing", () => {
    const shown = previewing(night);
    const step = lookPreviewStep(shown, { kind: "start", look: night });
    assert.equal(step.preview, shown);
    assert.equal(step.show, undefined);
    assert.equal(step.announce, null);
  });

  test("navigating, Back included, doesn't end it", () => {
    const shown = previewing(night);
    const step = lookPreviewStep(shown, { kind: "navigate" });
    assert.equal(step.preview, shown);
    assert.equal(step.show, undefined);
    assert.equal(step.keep, null);
  });

  test("TalkBack hears it in Portuguese", () => {
    const step = lookPreviewStep(null, { kind: "start", look: night }, pt);
    assert.equal(step.announce, "Prévia de Night");
  });
});

describe("a Look's preview: Cancel, Apply and an option changed", () => {
  test("Cancel ends it and shows the kept Appearance", () => {
    const step = lookPreviewStep(previewing(night), { kind: "cancel" });
    assert.equal(step.preview, null);
    assert.equal(step.show, null);
    assert.equal(step.keep, null);
  });

  test("Cancel with nothing previewed does nothing", () => {
    const step = lookPreviewStep(null, { kind: "cancel" });
    assert.equal(step.preview, null);
    assert.equal(step.show, undefined);
  });

  test("Apply of the Look previewed ends it with its options kept", () => {
    const step = lookPreviewStep(previewing(night), { kind: "apply", id: night.id });
    assert.equal(step.preview, null);
    assert.equal(step.show, null);
    assert.equal(step.keep, night);
  });

  test("an Apply answered after the preview swapped keeps nothing", () => {
    const shown = previewing(mist);
    const step = lookPreviewStep(shown, { kind: "apply", id: night.id });
    assert.equal(step.preview, shown);
    assert.equal(step.keep, null);
    assert.equal(step.show, undefined);
  });

  test("an option changed during a preview keeps the Look first, then the change lands on it", () => {
    const step = lookPreviewStep(previewing(peach), { kind: "optionChanged" });
    assert.equal(step.preview, null);
    assert.equal(step.keep, peach);
    assert.equal(step.show, null);
  });

  test("an option changed with nothing previewed keeps nothing", () => {
    const step = lookPreviewStep(null, { kind: "optionChanged" });
    assert.equal(step.keep, null);
    assert.equal(step.show, undefined);
  });
});

describe("a Look's preview when your Looks change", () => {
  test("one deleted, here or by another phone, ends its preview", () => {
    const step = lookPreviewStep(previewing(night), { kind: "looksChanged", rows: [mist] });
    assert.equal(step.preview, null);
    assert.equal(step.show, null);
    assert.equal(step.keep, null);
  });

  test("one changed by the account shows as it is now, from the same place", () => {
    const renamed = { ...night, name: "Dusk", updatedAt: 2 };
    const step = lookPreviewStep(previewing(night, "community"), {
      kind: "looksChanged",
      rows: [renamed, mist],
    });
    assert.deepEqual(step.preview, { look: renamed, author: null, origin: "community" });
    assert.equal(step.show, renamed);
    assert.equal(step.announce, null);
  });

  test("one left as it was changes nothing", () => {
    const shown = previewing(night);
    const step = lookPreviewStep(shown, { kind: "looksChanged", rows: [night, mist] });
    assert.equal(step.preview, shown);
    assert.equal(step.show, undefined);
  });

  test("a community Look isn't among yours, and its preview stays", () => {
    const shown = previewing(peach);
    const step = lookPreviewStep(shown, { kind: "looksChanged", rows: [] });
    assert.equal(step.preview, shown);
    assert.equal(step.show, undefined);
  });
});

describe("the preview bar's texts", () => {
  test("one of yours: Preview, its name, and where a tap returns", () => {
    const bar = lookPreviewBar(previewing(night));
    assert.equal(bar.kicker, "Preview");
    assert.equal(bar.name, "Night");
    assert.equal(bar.spoken, "Preview, Night");
    assert.equal(bar.returnHint, "Returns to Appearance");
    assert.equal(bar.cancel, "Cancel Preview");
    assert.equal(bar.apply, "Apply");
    assert.equal(bar.more, "More Actions");
  });

  test("a community Look names its author, and returns to Community Looks", () => {
    const bar = lookPreviewBar({ look: peach, author: "Rafa", origin: "community" });
    assert.equal(bar.kicker, "Preview · by Rafa");
    assert.equal(bar.spoken, "Preview · by Rafa, Peach");
    assert.equal(bar.returnHint, "Returns to Community Looks");
  });

  test("in Portuguese", () => {
    const bar = lookPreviewBar({ look: peach, author: "Rafa", origin: "community" }, pt);
    assert.equal(bar.kicker, "Prévia · de Rafa");
    assert.equal(bar.returnHint, "Volta para os visuais da comunidade");
    assert.equal(bar.cancel, "Cancelar prévia");
    assert.equal(bar.apply, "Aplicar");
    assert.equal(lookPreviewBar(previewing(night), pt).returnHint, "Volta para Aparência");
  });
});
