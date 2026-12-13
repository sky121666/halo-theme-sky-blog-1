// @ts-check

// Enrich link safety without replacing relationships supplied by authors/plugins.
/**
 * @param {ParentNode} root
 * @param {Pick<Location, "href" | "origin">} location
 * @returns {void}
 */
export function decorateExternalLinks(root, location) {
  /** @type {NodeListOf<HTMLAnchorElement>} */ (root.querySelectorAll('a[href]')).forEach((link) => {
    let url;
    try {
      url = new URL(link.href, location.href);
    } catch {
      return;
    }
    if (!['http:', 'https:'].includes(url.protocol) || url.origin === location.origin) return;
    if (link.target !== '_blank') link.setAttribute('target', '_blank');
    if (!link.relList.contains('noopener') || !link.relList.contains('noreferrer')) {
      link.relList.add('noopener', 'noreferrer');
    }
  });
}
