export function deploymentCommit(value = process.env.RENDER_GIT_COMMIT) {
  return /^[a-f0-9]{40}$/i.test(value || "") ? value : undefined;
}
