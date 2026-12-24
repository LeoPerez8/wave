/**
 * Which recordings are sleep noise (white noise, rain, a fan) and no music (#2811): they get the
 * category Noise, outside the music families, with no source asked. Read from names alone, in
 * English, Portuguese and German: the title or album must read as a noise recording and the artist
 * must too, by their name or by their other songs. The weaker the title, the more the artist has
 * to say, so a band's "White Noise" or "Rain" stays music, and a short ambient title ("rain",
 * "sleepless") is never evidence by itself. When in doubt it is music.
 */

import { splitCredit } from "./credits.ts";
import { foldAccentsAndCase } from "./library.ts";
import { creditAliases } from "./recordingMatch.ts";

/** What the rule reads of a recording. */
export interface NoiseCandidate {
  readonly title: string;
  readonly credit: string;
  readonly album?: string | null | undefined;
}

/** [text] as words (accents, case and punctuation dropped), one space around each. */
const words = (text: string): string =>
  ` ${foldAccentsAndCase(text.replace(/['’]/gu, ""))
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()} `;

const pattern = (body: string): RegExp => new RegExp(` (?:${body}) `, "u");

const NOISE = "noises?|rauschens?|ruidos?|barulhos?";
const SOUND = `sounds?|gerausche?n?|klange|som|sons|sonidos?|${NOISE}`;
/** Colours songs are seldom named after: with a noise word they read as a recording of it. */
const RARE_COLOUR =
  "brown|pink|grey|gray|green|braunes|rosa|graues|grunes|marrom|marron|cinza|verde";
const WHITE = "white|weisses|branco|blanco";
/** What a machine or the weather sounds like, as a recording of it names it. */
const SOURCE =
  "rain|rainfall|rainstorm|thunder|thunderstorms?|storms?|ocean|sea|waves?|wind|forest|nature|stream|river|waterfall|campfire|fireplace|fan|dryer|hairdryer|vacuum|airplane|aeroplane|aircraft|womb|" +
  "regen|gewitter|donner|sturm|meer|meeres|wellen|wald|natur|bach|wasserfall|kamin|ventilator|fohn|staubsauger|flugzeug|" +
  "chuva|trovao|trovoes|tempestade|mar|ondas|vento|floresta|natureza|riacho|rio|cachoeira|lareira|ventilador|secador|aspirador|aviao|utero";
/** German writes the source and its sound as one word ("Regengeräusche", "Meeresrauschen"). */
const COMPOUND =
  "(?:regen|meeres|wellen|wind|wald|natur|gewitter|bach|wasser|ventilator|fohn|staubsauger|flugzeug|schlaf|einschlaf)(?:rauschen|gerausche?|klange)";
/** What the recording is for. */
const PURPOSE =
  "sleep|sleeping|insomnia|relaxation|relaxing|studying|study|meditation|hz|" +
  "schlaf|schlafen|einschlafen|schlafhilfe|entspannung|konzentration|" +
  "dormir|sono|relaxar|relaxamento|relaxante|estudar|concentracao|meditacao";
/** Who it is for: many a song has a "baby" too, so only after "for". */
const LISTENER = "baby|babies|babys|bebes?";
const FILLER =
  "the|a|an|and|for|of|with|to|in|der|die|das|und|fur|zum|mit|von|o|os|as|e|de|da|do|para|pra|com";
const QUALITY =
  "heavy|light|gentle|soft|deep|calm|calming|soothing|steady|starker|sanfter|leichter|leise|forte|leve|suave";

/** Colour and noise; in English a word may stand between them ("Brown Heavenly Noise"). */
const RARE_NOISE = pattern(
  `(?:brown|pink) \\p{L}+ noises?|(?:${RARE_COLOUR}) (?:${NOISE})|(?:${NOISE}) (?:${RARE_COLOUR})`,
);
const WHITE_NOISE = pattern(`(?:${WHITE}) (?:${NOISE})|(?:${NOISE}) (?:${WHITE})`);
const SOURCE_SOUND = pattern(
  `(?:${SOURCE}) (?:${SOUND})|(?:${SOUND}) (?:(?:of|de|da|do|das|dos|von|the) ){0,2}(?:${SOURCE})|${COMPOUND}`,
);
const SOURCE_FOR = pattern(
  `(?:${SOURCE}) (?:\\p{L}+ )?(?:for|to|zum|fur|para|pra) (?:\\p{L}+ )?(?:${PURPOSE})`,
);
const FOR = pattern(`${PURPOSE}|(?:for|fur|para|pra) (?:${LISTENER})`);
/** The colour and the noise alone: what a song or a band is called too. */
const BARE = new RegExp(
  `^ (?:the |o )?(?:(?:${RARE_COLOUR}|${WHITE}) (?:${NOISE})|(?:${NOISE}) (?:${RARE_COLOUR}|${WHITE})|${COMPOUND})(?: (?:\\d+|[ivx]+|remix|live|demo|acoustic|version|edit|remastered|instrumental))* $`,
  "u",
);

/**
 * How much a title or album says of a noise recording: 3 names a noise and its use ("Pink Noise
 * for Sleep", "Rain Sounds for Babies"), 2 a noise songs are seldom named after ("Deep Brown
 * Noise"), 1 one they are ("White Noise", "Sound of Rain"), 0 none.
 */
const noiseNamed = (text: string): 0 | 1 | 2 | 3 => {
  const named = words(text);
  if (BARE.test(named)) return 1;
  const rare = RARE_NOISE.test(named);
  if (!rare && !WHITE_NOISE.test(named) && !SOURCE_SOUND.test(named))
    return SOURCE_FOR.test(named) ? 3 : 0;
  return FOR.test(named) ? 3 : rare ? 2 : 1;
};

/** Every word is one of a noise recording's, a noise or its source among them ("Heavy Rain"). */
const DESCRIPTION = new RegExp(
  `^(?=.* (?:${SOURCE}|${NOISE}|${COMPOUND}) ) (?:(?:${SOURCE}|${SOUND}|${COMPOUND}|${RARE_COLOUR}|${WHITE}|${PURPOSE}|${LISTENER}|${QUALITY}|${FILLER}|\\d+) )+$`,
  "u",
);

/** A word a noise channel's name carries; many an artist's does too, so it only backs a clear title. */
const CHANNEL_HINT = pattern(
  `${SOUND}|${PURPOSE}|${LISTENER}|noyze|brownian|waves?|nature|storms?|sleepy|sleepers?|slumber|snooze|nap|nappers?|dozy|dreams?|dreaming|lullaby|calm|quiet|rest|soothing|serenity|zen|mindful|spa|asmr|freq|frequency|frequencies|hum|humming|tones?|ambient|ambiant|traum|traume|ruhe|sonhos?|ninar|natureza|natur|schlafmusik`,
);
/** Every word of the name is a noise channel's, one of them its sounds ("Rain Sounds"). */
const CHANNEL_NAME = new RegExp(
  `^(?=.* (?:sounds|gerausche|klange|sons|sonidos|${NOISE}|${COMPOUND}) )(?: (?:${SOURCE}|${SOUND}|${COMPOUND}|${RARE_COLOUR}|${WHITE}|${PURPOSE}|${LISTENER}|${QUALITY}|${FILLER}|asmr|lullaby|ambient|channel|machine))+ $`,
  "u",
);
const CONTENT = new RegExp(`(?: (?:${FILLER}))+(?= )`, "gu");

/** Whether the artist's name alone says a noise channel: at least two such words, not "White Noise". */
const isNoiseChannel = (credit: string): boolean => {
  const name = words(credit);
  if (BARE.test(name) || !CHANNEL_NAME.test(name)) return false;
  return new RegExp(COMPOUND, "u").test(name) || name.replace(CONTENT, "").trim().includes(" ");
};

const sharesArtist = (a: string, b: string): boolean => {
  const aliases = new Set(creditAliases(a));
  return creditAliases(b).some((alias) => aliases.has(alias));
};

/** Whether at least half of the artist's other songs in [library] are noise by their titles. */
const recordsNoise = (recording: NoiseCandidate, library: readonly NoiseCandidate[]): boolean => {
  const title = words(recording.title);
  const others = new Set<string>();
  for (const known of library)
    if (sharesArtist(known.credit, recording.credit)) others.add(words(known.title));
  others.delete(title);
  const noise = [...others].filter((other) => noiseNamed(other) >= 2).length;
  return noise > 0 && noise * 2 >= others.size;
};

/**
 * Whether [recording] is sleep noise rather than music. Its title or album has to name one
 * (`noiseNamed`), and its artist to be one who records noise, by their name or by their other
 * songs in [library] (the listener's).
 */
export const isNoiseRecording = (
  recording: NoiseCandidate,
  library: readonly NoiseCandidate[] = [],
): boolean => {
  const album = noiseNamed(recording.album ?? "");
  // An album called "White Noise" is a band's as often as not.
  const named = Math.max(noiseNamed(recording.title), album >= 2 ? album : 0);
  if (named >= 2 && splitCredit(recording.credit).some((name) => CHANNEL_HINT.test(words(name))))
    return true;
  if (named === 0 && !DESCRIPTION.test(words(recording.title))) return false;
  return isNoiseChannel(recording.credit) || (named > 0 && recordsNoise(recording, library));
};
