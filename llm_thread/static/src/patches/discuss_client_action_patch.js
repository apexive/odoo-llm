/** @odoo-module **/

import { DiscussClientAction } from "@mail/core/public_web/discuss_app/client_action";
import { patch } from "@web/core/utils/patch";

/**
 * llm.thread records are displayed by the LLM chat UI, which reuses
 * `mailStore.discuss.thread`. Odoo 20 restores that thread (or the last active
 * id kept in local storage) when the Discuss app opens: ignore LLM threads so
 * the Discuss app never shows (and posts into) an AI conversation.
 */
patch(DiscussClientAction.prototype, {
  getActiveId(action) {
    const activeId = super.getActiveId(...arguments);
    if (typeof activeId === "string" && activeId.startsWith("llm.thread_")) {
      if (this.store.discuss.thread?.model === "llm.thread") {
        this.store.discuss.thread = undefined;
      }
      return undefined;
    }
    return activeId;
  },
});
