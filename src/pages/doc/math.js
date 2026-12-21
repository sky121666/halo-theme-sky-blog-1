/* @halo-contract plugin=plugin-katex surface=dom-selector contract=3.0.0 */
import { renderContentMath } from '../../common/js/content-math.js';

export async function renderDocsMath({ signal, document = globalThis.document, window = globalThis.window } = {}) {
  return renderContentMath({ signal, document, window });
}
