/**
 * The recommendations card (docs/spec.md, Editable Home): New music, Artist variety and
 * Popularity, one set for the Magic Queue and Artist mixes, kept on this computer.
 * A move applies at once: main re-blends and re-ranks the day's mixes from the radios it read.
 */
import { discoverLevelLabel, discoverLevelStep, sliderStep } from "@wave/core";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

import type { DiscoverSettings } from "../../shared/ytPages.ts";
import { Icon } from "./Icon.tsx";
import { text } from "./text.ts";

type Slider = keyof DiscoverSettings;

/** Labels are read at render: `text` follows the language, which is applied after this loads. */
const SLIDERS: readonly {
  readonly key: Slider;
  readonly label: () => string;
  /** New music starts at 0% new (#1753); the ranking sliders are steps 1 to 5. */
  readonly min: 0 | 1;
  /** [value] as this slider's step: what is saved and shown. */
  readonly snap: (value: number) => number;
  readonly step: (value: number) => string;
}[] = [
  {
    key: "level",
    label: () => text.discover.newMusic,
    min: 0,
    snap: discoverLevelStep,
    step: (value) => discoverLevelLabel(discoverLevelStep(value), text),
  },
  {
    key: "faithfulness",
    label: () => text.dj.artistVariety,
    min: 1,
    snap: sliderStep,
    step: (value) => text.dj.varietySteps[VARIETY[sliderStep(value) - 1]!],
  },
  {
    key: "popularity",
    label: () => text.discover.popularity,
    min: 1,
    snap: sliderStep,
    step: (value) => text.discover.popularitySteps[sliderStep(value)],
  },
];

/** Artist variety's five steps, left to right, as the catalogue names them. */
const VARIETY = ["low", "close", "medium", "wide", "high"] as const;

/** The card, beside [at]; Esc or a click outside closes it and focus goes back to the icon. */
function DiscoverCard({
  at,
  onChanged,
  onClose,
}: {
  readonly at: DOMRect;
  readonly onChanged: () => void;
  readonly onClose: () => void;
}) {
  const [settings, setSettings] = useState<DiscoverSettings>();
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let current = true;
    void window.wave.discover
      .settings()
      .then((read) => {
        if (current) setSettings(read);
      })
      .catch(onClose);
    return () => {
      current = false;
    };
  }, [onClose]);
  const loaded = settings !== undefined;
  useLayoutEffect(() => {
    if (loaded) card.current?.querySelector<HTMLElement>("input")?.focus();
  }, [loaded]);
  const change = (key: Slider, value: number, snap: (value: number) => number) => {
    if (settings === undefined) return;
    const next = { ...settings, [key]: snap(value) };
    setSettings(next);
    void window.wave.discover.setSettings(next).then(onChanged, () => {});
  };
  const key = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  };
  return (
    <>
      <div className="menu-backdrop" onMouseDown={onClose} />
      <div
        ref={card}
        className="discover-card"
        role="dialog"
        aria-labelledby="discover-card-title"
        style={{ top: at.bottom + 6, right: Math.max(8, innerWidth - at.right) }}
        onKeyDown={key}
      >
        <h2 id="discover-card-title">{text.home.sections.discover}</h2>
        {settings !== undefined &&
          SLIDERS.map(({ key: id, label, min, snap, step }) => (
            <div key={id} className="discover-slider">
              <label htmlFor={`discover-${id}`}>{label()}</label>
              <output htmlFor={`discover-${id}`} className="secondary">
                {step(settings[id])}
              </output>
              <input
                id={`discover-${id}`}
                type="range"
                min={min}
                max={5}
                step={1}
                value={settings[id]}
                aria-valuetext={step(settings[id])}
                onChange={(event) => change(id, Number(event.target.value), snap)}
              />
              {id === "faithfulness" && (
                <p className="discover-note secondary">{text.dj.varietyNotes}</p>
              )}
            </div>
          ))}
      </div>
    </>
  );
}

/** Discover's header icon, as large as Home's other icons; it opens the card beside itself. */
export function DiscoverSettingsButton({ onChanged }: { readonly onChanged: () => void }) {
  const [at, setAt] = useState<DOMRect | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setAt(null);
    button.current?.focus();
  }, []);
  return (
    <>
      <button
        ref={button}
        className="icon-button"
        aria-label={text.discover.settings}
        title={text.discover.settings}
        aria-haspopup="dialog"
        aria-expanded={at !== null}
        onClick={() => setAt(button.current!.getBoundingClientRect())}
      >
        <Icon name="adjustments" />
      </button>
      {at !== null && <DiscoverCard at={at} onChanged={onChanged} onClose={close} />}
    </>
  );
}
