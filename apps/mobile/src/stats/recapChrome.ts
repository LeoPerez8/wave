/** Holds and downward drags hide the Recap chrome. */
export const recapChromeHidden = ({
  held,
  dragging,
}: {
  held: boolean;
  dragging: boolean;
}): boolean => held || dragging;
