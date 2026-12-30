/** Keep classifier failure separate from slide content; never substitute frame 0. */
export function resolveSlideClassificationOutcome(selectedFrames, availableFrames, error = null) {
  const selected = Array.isArray(selectedFrames) ? selectedFrames : [];
  if (selected.length) return { selectedFrames: selected, warning: null };
  if (error?.message === "No reliable slide frames were identified") {
    return { selectedFrames: [], warning: "No reliable slide frames were identified; no slide PDF was created." };
  }
  if (error) return { selectedFrames: [], warning: "Slide classification failed; no slide PDF was created." };
  if (Array.isArray(availableFrames) && availableFrames.length) {
    return { selectedFrames: [], warning: "No reliable slide frames were identified; no slide PDF was created." };
  }
  return { selectedFrames: [], warning: null };
}
