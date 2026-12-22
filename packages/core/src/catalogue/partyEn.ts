/** Party requests: guests on the owner's Wi-Fi request songs through a QR code (`party.ts`). */
export const partyEn = {
  timer: "Sleep Timer",
  queue: "Queue",
  name: "Your name (optional)",
  join: "Join the party",
  search: "Search songs or artists",
  searching: "Searching…",
  /** The guest's list before a search, and with one. */
  suggestions: "Suggestions",
  results: "Results",
  nextSong: (title: string) => `Up next: ${title}`,
  mine: "Your requests",
  /** The guest's bar: how many songs they asked for. */
  mineCount: (count: number) => `Your requests · ${count}`,
  close: "Close",
  ask: "Request",
  /** The Request and +1 buttons, for screen readers. */
  askSong: (title: string) => `Request ${title}`,
  voteSong: (title: string) => `+1 for ${title}`,
  waiting: "Waiting",
  queuedAt: (position: number) => {
    const last = position % 100;
    const suffix =
      last >= 11 && last <= 13 ? "th" : (["th", "st", "nd", "rd"][position % 10] ?? "th");
    return `In queue · ${position}${suffix}`;
  },
  startFailed: "Could not start the party. Check your Wi-Fi and try again.",

  playing: "Playing",
  played: "Played",
  missed: "Declined",
  limit: (count: number) =>
    `You have ${count === 1 ? "1 pending request" : `${count} pending requests`}. Wait for a reply before requesting another song.`,
  partyFull: "The request list is full. Wait for a reply and try again.",
  cooldown: "Wait five seconds between requests.",
  offline: "Party unreachable",
  retry: "Check your Wi-Fi or ask the host to turn on their hotspot. Retrying in 10 seconds.",
  closed: "The party has ended",
  invalid: "This link has expired",
  scan: "Scan the current party’s QR code.",
  empty: "No matching songs",
  quota: "YouTube Music search unavailable now.",
  /** The request's own notification, with Decline and Approve. */
  notification: (name: string, title: string) => `Request from ${name}: ${title}`,
  intro: "Choose a song for the party.",
  slot: "Now Playing buttons",
  title: "Party Requests",
  /** Under the playing song's menu entry. */
  menuLine: "Guests on your Wi-Fi request songs",
  /** The start card's first lines: who can request, and what they never see. */
  startOnWifi: (network: string | null, ytMusic: boolean) =>
    `Anyone on ${network === null ? "this Wi-Fi" : `the Wi-Fi ${network}`} can search your Library${ytMusic ? " and YouTube Music" : ""} and request songs.`,
  startOnHotspot: (ytMusic: boolean) =>
    `Anyone on this phone's hotspot can search your Library${ytMusic ? " and YouTube Music" : ""} and request songs.`,
  privacy: "Nobody sees your playlists, your history or your files.",
  noWifi:
    "Connect the phone to a Wi-Fi or turn on its hotspot. Guests need to be on the same network.",
  approveEach: "Approve Each Request",
  approveEachOn: "You approve each one in the Queue",
  approveEachOff: "Requests go straight to Up Next",
  perGuest: "Requests per Guest",
  perGuestLine: "Waiting at the same time",
  cancel: "Cancel",
  start: "Start",
  /** Now Playing's pill while a party runs: the requests waiting. */
  pill: (waiting: number) =>
    `Party · ${waiting === 0 ? "no requests" : waiting === 1 ? "1 request" : `${waiting} requests`}`,
  showQr: "Show the QR code",
  showCover: "Show Cover",
  qrLead: "Point a camera here to request songs",
  qrLabel: (address: string) => `QR code for ${address}`,
  /** The link field under the QR code, for screen readers: what it copies, and who can open it. */
  copyLinkOnWifi: (network: string | null) =>
    `Copy the party's link for guests on ${network === null ? "this Wi-Fi" : `the Wi-Fi ${network}`}`,
  copyLinkOnHotspot: "Copy the party's link for guests on this phone's hotspot",
  /** The QR card's Share, for screen readers. */
  shareQr: "Share the QR code and the party's link",
  end: "End",
  endTitle: "End the party?",
  endMessage: (waiting: number, approved: number) => {
    const dropped =
      waiting === 0
        ? ""
        : ` ${waiting === 1 ? "1 waiting request is" : `${waiting} waiting requests are`} dropped;`;
    const kept =
      approved === 0
        ? ""
        : ` ${waiting === 0 ? "The" : "the"} ${approved === 1 ? "approved song stays" : `${approved} approved songs stay`} in Up Next.`;
    return `The guests' page stops working.${dropped}${kept}`;
  },
  ended: (requested: number, played: number) =>
    `Party ended · ${requested === 1 ? "1 request" : `${requested} requests`}, ${played} played`,
  /** The Queue's section over Up Next. */
  waitingHead: (waiting: number) => `Requests · ${waiting} waiting`,
  requestedBy: (name: string) => `requested by ${name}`,
  /** Asked by more than one guest: the first, and how many joined. */
  requestedByMore: (name: string, more: number) => `by ${name} +${more}`,
  /** A waiting request's line in the Queue: who asked (and how many joined), then the credit. */
  requestLine: (guest: string, more: number, credit: string) =>
    `${more === 0 ? guest : `${guest} +${more}`} · ${credit}`,
  playedAgo: (minutes: number) => `played ${minutes} min ago`,
  ytMusic: "YouTube Music",
  decline: "Decline",
  approve: "Approve",
  declineRequest: (title: string, name: string) => `Decline ${title}, requested by ${name}`,
  approveRequest: (title: string, name: string) => `Approve ${title}, requested by ${name}`,
  guest: (number: number) => `Guest ${number}`,
  /** An Up Next song a guest requested, for screen readers. */
  requestedSong: (name: string) => `Requested by ${name}`,
};
