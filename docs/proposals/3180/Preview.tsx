import React, { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import Stack from "./Stack";

import "./preview.css";

const shows = [
  ["16", "TER", "Rio de Janeiro", "Qualistage", false],
  ["18", "QUI", "Florianópolis", "Stage Music Park", true],
  ["20", "SÁB", "São Paulo", "Nubank Parque", false],
] as const;

function Preview() {
  const [index, setIndex] = useState(0);
  const [light, setLight] = useState(false);

  const [width, setWidth] = useState(() =>
    Math.min(342, document.documentElement.clientWidth - 48),
  );
  React.useLayoutEffect(() => {
    const observer = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    observer.observe(document.querySelector("section")!);
    return () => observer.disconnect();
  }, []);
  const start = useRef({ x: 0, y: 0, time: 0 });

  const height = width < 315 ? 186 : 164;
  const cards = shows.map(([day, weekday, city, venue, sold], pos) => {
    const link =
      pos === 2
        ? "https://www.eventim.com.br/artist/jackjohnson/"
        : "https://www.livepass.com.br/artist/jack-johnson/";
    return (
      <a
        key={day}
        inert={pos !== index}
        href={link}
        target="_blank"
        rel="noreferrer"
        draggable={false}
        onPointerDown={(e) => {
          start.current = { x: e.clientX, y: e.clientY, time: performance.now() };
        }}
        onContextMenu={(e) => e.preventDefault()}
        onClick={(e) => {
          const { x, y, time } = start.current;
          if (
            e.detail &&
            (Math.hypot(e.clientX - x, e.clientY - y) > 6 || performance.now() - time > 500)
          )
            e.preventDefault();
        }}
      >
        <div className="date">
          <b>{day}</b>
          <strong>FEV</strong>
          <small>{weekday}</small>
          <span>+{shows.length - 1}</span>
        </div>
        <div className="info">
          <div className="top">
            <img width="44" height="44" src="AVATAR" alt="" />
            <span className="action">↗</span>
          </div>
          <div className="name">Jack Johnson</div>
          <div className="city">
            {sold && <em>Esgotado · </em>}
            {city}
          </div>
          <div className="venue">{venue}</div>
        </div>
      </a>
    );
  });
  return (
    <main className={light ? "light" : ""}>
      <header>
        <h2>Próximos shows</h2>
        <button onClick={() => setLight(!light)} aria-label="Alternar tema">
          {light ? "☾" : "☼"}
        </button>
      </header>
      <section style={{ height }}>
        <Stack
          layout="deck"
          radius={0}
          frame={0}
          visible={3}
          depth={0.62}
          spread={0.39}
          tilt={0}
          shadow={false}
          threshold={58}
          speed={1.1}
          cards={cards}
          sendToBackOnClick={false}
          onChange={setIndex}
        />
      </section>
      <footer>
        <div className="dots" aria-live="polite" aria-label={shows[index][2]}>
          {shows.map(([d], i) => (
            <i key={d} className={i === index ? "current" : ""} />
          ))}
        </div>
        <button
          className="next"
          onClick={() =>
            document
              .querySelector(".stack")
              ?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
          }
        >
          Próximo →
        </button>
      </footer>
      <p>Deslize para o lado para mandar o ticket ao fim da fila.</p>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Preview />);
