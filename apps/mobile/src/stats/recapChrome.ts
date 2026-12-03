/** Holds and downward drags hide the chrome; Share and screen-reader pauses do not. */
export const recapChromeHidden = ({
  held,
}: {
  held: boolean;
  sharing: boolean;
  readerPaused: boolean;
}): boolean => held;
