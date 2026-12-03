import { getNode } from "@formkit/core";
import { defineComponent, onBeforeUnmount } from "vue";
import { withLegacyAboutActions } from "../common/js/about-actions.js";

export default defineComponent({
  props: { fieldId: { type: String, required: true } },
  setup(props) {
    // Run before the child controls supply their defaults to an old, flat record.
    const node = getNode(props.fieldId);
    if (node) {
      const normalize = (value, next) => next(withLegacyAboutActions(value));
      node.hook.input(normalize);
      const initial = withLegacyAboutActions(node.value);
      if (initial !== node.value) void node.input(initial, false);
      onBeforeUnmount(() => node.hook.input.remove(normalize));
    }
    return () => null;
  },
});
