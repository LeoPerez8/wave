import { ticketmasterShows } from "./followedArtists.ts";
import {
  showsPath,
  showsParams,
  bandsintownShows,
  showsResponse,
  showProvider,
  songkickArtistId,
  songkickShows,
  eventimShows,
  mergeShows,
} from "./showSources.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

test("a phone requests only one artist and country", () => {
  const url = new URL(showsPath("A & B?", "BR"), "https://wave.example");
  assert.equal(url.pathname, "/v1/shows");
  assert.deepEqual(showsParams(url.searchParams), { artist: "A & B?", countryCode: "BR" });
  for (const query of [
    "artist=a&countryCode=br",
    "artist=%20&countryCode=BR",
    "artist=a&artist=b&countryCode=BR",
    "artist=a&countryCode=BR&url=x",
  ])
    assert.equal(showsParams(new URLSearchParams(query)), null);
});

const artist = "João";
const bit = {
  id: "123",
  lineup: ["Joao"],
  datetime: "2028-01-20T20:00:00",
  venue: { city: "São Paulo", name: "Espaço Sul", country: "Brazil" },
  offers: [{ url: "javascript:bad" }, { url: "https://tickets.example/123" }],
  url: "https://www.bandsintown.com/e/123",
};
test("a Brazilian concert missing from Ticketmaster keeps its direct ticket link through the service", () => {
  const shows = bandsintownShows(
    [bit, { ...bit, lineup: ["Other"] }, { ...bit, datetime: "2028-02-31" }],
    artist,
    "BR",
  );
  assert.deepEqual(shows, [
    {
      artistKey: "joao",
      country: "BR",
      id: "bandsintown:123",
      city: "São Paulo",
      venue: "Espaço Sul",
      startsAt: bit.datetime,
      ticketUrl: "https://tickets.example/123",
    },
  ]);
  assert.equal(showProvider(shows![0]!.id), "bandsintown");
  assert.deepEqual(bandsintownShows([bit], artist, "PT"), []);
  assert.equal(bandsintownShows({ error: "no" }, artist, "BR"), null);
  const result = { shows, failed: ["songkick"] };
  assert.deepEqual(showsResponse(result, "joao"), result);
  for (const ticketUrl of ["javascript:bad", "https://user@host.test", "https://"])
    assert.equal(showsResponse({ ...result, shows: [{ ...shows![0], ticketUrl }] }, "joao"), null);
  assert.equal(showsResponse({ ...result, failed: ["bogus"] }, "joao"), null);
});

const songkick = (results: unknown) => ({ resultsPage: { status: "ok", results } });
test("Songkick resolves an exact artist and reads the local venue, date and event page", () => {
  assert.equal(
    songkickArtistId(
      songkick({
        artist: [
          { id: 1, displayName: "João Silva" },
          { id: 2, displayName: "Joao" },
        ],
      }),
      artist,
    ),
    "2",
  );
  assert.equal(songkickArtistId(songkick({ artist: [] }), artist), null);
  assert.throws(() => songkickArtistId({ error: true }, artist));
  const gig = {
    id: 42,
    status: "ok",
    start: { date: "2028-01-20", datetime: null },
    uri: "https://www.songkick.com/concerts/42",
    venue: {
      displayName: "Espaço Sul",
      metroArea: { displayName: "São Paulo", country: { displayName: "Brazil" } },
    },
  };
  assert.deepEqual(
    songkickShows(songkick({ event: [gig, { ...gig, status: "cancelled" }] }), artist, "BR"),
    [
      {
        id: "songkick:42",
        artistKey: "joao",
        country: "BR",
        city: "São Paulo",
        venue: "Espaço Sul",
        ticketUrl: gig.uri,
        startsAt: "2028-01-20T23:59:59",
      },
    ],
  );
  assert.equal(songkickShows({}, artist, "BR"), null);
});

const concert = {
  "@type": "MusicEvent",
  startDate: "2028-01-20T20:00:00-03:00",
  performer: { name: "João" },
  location: { name: "Espaço Sul", address: { addressLocality: "São Paulo", addressCountry: "BR" } },
  offers: { url: "https://www.eventim.com.br/event/joao-123" },
};
test("Eventim Brazil reads linked events in its artist page and ignores other performers", () => {
  const html =
    '<script type="application/ld+json">' +
    JSON.stringify({
      "@graph": [
        {
          "@type": "ItemList",
          itemListElement: [
            { item: concert },
            { item: { ...concert, performer: { name: "Different" } } },
            { item: { ...concert, eventStatus: "https://schema.org/EventPostponed" } },
          ],
        },
      ],
    }) +
    "</script>";
  const events = eventimShows(html, artist, "BR");
  assert.equal(events?.length, 1);
  assert.equal(events?.[0]?.ticketUrl, concert.offers.url);
  assert.equal(events?.[0]?.startsAt, concert.startDate);
  assert.deepEqual(eventimShows(html, artist, "US"), []);
  assert.equal(eventimShows("<html>Unavailable</html>", artist, "BR"), null);
});

test("one ticket across providers, keeping different sessions, artists and days", () => {
  const tm = {
    id: "tm",
    city: "Sao Paulo",
    venue: "Espaco Sul",
    country: "BR",
    artistKey: "joao",
    startsAt: "2028-01-20T23:00:00Z",
    ticketUrl: "https://ticketmaster.com.br/1",
  };
  const late = { ...tm, id: "late", startsAt: "2028-01-21T01:00:00Z" };
  const guest = { ...tm, id: "guest", artistKey: "guest" };
  const next = { ...tm, id: "next", startsAt: "2028-01-21T23:00:00Z" };
  const rows = mergeShows(
    [
      tm,
      ...bandsintownShows([bit], artist, "BR")!,
      late,
      guest,
      next,
      { ...tm, id: "foreign", country: "US" },
      { ...tm, id: "past", startsAt: "2022-01-20T23:00:00Z" },
      { ...tm, id: "eventim:1", startsAt: concert.startDate },
      { ...tm, id: "songkick:1", startsAt: "2028-01-20T23:59:59" },
    ],
    "BR",
    Date.parse("2028-01-01"),
  );
  assert.deepEqual(rows, [tm, late, guest, next]);
});

test("unrelated Eventim breadcrumbs do not clear the last known concerts", () => {
  const html =
    '<script type="application/ld+json">{"@type":"BreadcrumbList","itemListElement":[]}</script>';
  assert.equal(eventimShows(html, artist, "BR"), null);
});
test("an offset listing pins the venue day when a UTC listing crosses midnight", () => {
  const utc = {
    id: "tm",
    city: "Sao Paulo",
    venue: "Espaco Sul",
    country: "BR",
    artistKey: "joao",
    startsAt: "2028-01-21T01:00:00Z",
    ticketUrl: "https://ticketmaster.com.br/1",
  };
  const local = { ...utc, id: "songkick:2", startsAt: "2028-01-20T22:00:00-03:00" };
  const next = { ...utc, id: "eventim:3", startsAt: "2028-01-21T23:59:59" };
  assert.deepEqual(mergeShows([utc, local, next], "BR", Date.parse("2028-01-01")), [utc, next]);
});

test("Ticketmaster's venue clock matches Bandsintown independently of the phone time zone", () => {
  for (const [localTime, datetime] of [
    ["20:00", bit.datetime],
    ["20:00:00", "2028-01-20T20:00"],
  ]) {
    const start = { dateTime: "2028-01-20T23:00:00Z", localDate: "2028-01-20", localTime };
    const venue = {
      name: bit.venue.name,
      city: { name: bit.venue.city },
      country: { countryCode: "BR" },
    };
    const event = {
      id: "tm",
      url: "https://ticketmaster.com.br/1",
      dates: { start },
      _embedded: { venues: [venue] },
    };
    const tm = ticketmasterShows({ _embedded: { events: [event] } }, "joao")!;
    const extra = bandsintownShows(
      [
        { ...bit, datetime },
        { ...bit, id: "late", datetime: "2028-01-20T23:00:00" },
      ],
      artist,
      "BR",
    )!;
    const result = mergeShows([...tm, ...extra], "BR", Date.parse("2028-01-01"));
    assert.deepEqual(
      result.map((s) => [s.id, s.startsAt]),
      [
        ["tm", start.dateTime],
        ["bandsintown:late", "2028-01-20T23:00:00"],
      ],
    );
  }
});

test("a local-only Ticketmaster start in Rio cannot establish a UTC instant", () => {
  const venue = { name: "Arena", city: { name: "Rio" }, country: { countryCode: "BR" } };
  const event = {
    id: "tm",
    url: "https://ticketmaster.com.br/1",
    dates: { start: { localDate: "2028-01-20", localTime: "20:00" } },
    _embedded: { venues: [venue] },
  };
  const local = ticketmasterShows({ _embedded: { events: [event] } }, "joao")![0]!;
  const utc = {
    ...local,
    id: "songkick:1",
    venueStart: "2028-01-20T17:00:00",
    startsAt: "2028-01-20T20:00:00Z",
  };
  assert.deepEqual(mergeShows([local, utc], "BR", Date.parse("2028-01-01")), [local, utc]);
});

test("weekly tickets override duplicate listings and block superseded sessions", () => {
  const listing = bandsintownShows([bit], artist, "BR")![0]!;
  const old = { ...listing, id: "weekly:old" };
  const moved = { ...old, id: "weekly:new", soldOut: true, startsAt: "2028-01-21T23:59:59" };
  const answer = showsResponse({ shows: [moved], suppressed: [old], failed: [] }, "joao")!;
  const next = { ...listing, id: "tm2", startsAt: "2028-01-21T20:00:00" };
  const late = { ...listing, id: "tm3", startsAt: "2028-01-20T22:00:00" };
  assert.deepEqual(
    mergeShows([listing, next, late, ...answer.shows], "BR", 0, answer.suppressed).map((s) => [
      s.id,
      s.soldOut,
    ]),
    [
      ["weekly:new", true],
      ["tm3", undefined],
    ],
  );
  assert.equal(showsResponse({ shows: [], suppressed: [{}], failed: [] }, "joao"), null);
  assert.equal(showProvider("weekly:old"), "weekly");
});
