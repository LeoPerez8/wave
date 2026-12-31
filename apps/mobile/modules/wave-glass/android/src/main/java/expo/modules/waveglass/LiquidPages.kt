package expo.modules.waveglass

/** The React `nativeID` of a dragged surface's page (`LiquidDrag.android.tsx`). */
internal fun liquidPageId(page: Int) = "liquid-page:$page"

/**
 * The page a drag shows beside the one in place: the one after, or below zero the one before. None at
 * rest, nor once [page] has moved on from the one that was dragged.
 */
internal fun liquidBeside(page: Int, dragPage: Int, amount: Float): Int? = when {
  dragPage != page || amount.isNaN() || amount == 0f -> null
  amount < 0f -> page - 1
  else -> page + 1
}
