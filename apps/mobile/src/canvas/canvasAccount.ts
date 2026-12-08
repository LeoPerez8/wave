/**
 * The canvas's Wave account session: signed out, unless a scenario signs a
 * made-up account in (no network). The Expo stand-in answers the native
 * module's `session` from here and reports each change as the phone would.
 */
type Session =
  | { readonly status: "signedOut" }
  | {
      readonly status: "signedIn";
      readonly account: {
        readonly email: string;
        readonly name: string;
        readonly photoUrl: string | null;
      };
    };

let session: Session = { status: "signedOut" };
let changed: ((session: Session) => void) | null = null;

/** The session the canvas's Wave account module reports now. */
export const canvasWaveSession = (): Session => session;

/** Lets the Expo stand-in report a session change as the native module's event. */
export const onCanvasWaveSession = (report: (session: Session) => void): void => {
  changed = report;
};

/** Signs [account] in, as the native module reports a session. */
export const signInCanvasAccount = (
  account: Extract<Session, { status: "signedIn" }>["account"],
): void => {
  session = { status: "signedIn", account };
  changed?.(session);
};
