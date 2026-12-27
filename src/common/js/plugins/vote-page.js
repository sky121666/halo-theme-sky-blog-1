const voteHosts = ["vote-user-modal", "vote-toast-container"].map((tag) => `body > ${tag}`).join(", ");

export const VOTE_RESOURCE_PATTERN = /^\/plugins\/vote\/assets\/static\/.*\.js$/;

export function cleanupVoteHosts() {
  document.querySelectorAll(voteHosts).forEach((host) => {
    host.close?.();
    host.remove();
  });
}
