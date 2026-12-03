/** @odoo-module **/

import { Thread } from "@mail/core/common/thread_model";
import { patch } from "@web/core/utils/patch";
import { router } from "@web/core/browser/router";
// setActiveURL / setAsDiscussThread are defined by this patch: load it first
import "@mail/core/public_web/thread_model_patch";

/**
 * Patch Thread model to properly handle llm.thread URLs
 *
 * Odoo 20: `discuss.setActiveURL()` only syncs the action context when the
 * current action is the Discuss app, so llm.thread pushes the URL itself.
 */
patch(Thread.prototype, {
  /**
   * Override setActiveURL to handle llm.thread model
   */
  setActiveURL() {
    if (this.model !== "llm.thread") {
      return super.setActiveURL(...arguments);
    }
    try {
      const activeId = `llm.thread_${this.id}`;
      router.pushState({ active_id: activeId });

      // Keep the action stack up to date (used by breadcrumbs)
      const controller = this.store.env?.services?.action?.currentController;
      if (controller?.action?.tag === "llm_thread.chat_client_action") {
        controller.action.context = {
          ...(controller.action.context || {}),
          active_id: activeId,
        };
      }
    } catch (error) {
      console.warn("Error updating URL for LLM thread:", error);
      // Continue without failing
    }
  },

  /**
   * llm.thread is displayed by the LLM chat UI, never in a chat window: skip
   * the mobile `open()` that the standard implementation does on small screens.
   * @param {boolean} pushState
   */
  setAsDiscussThread(pushState) {
    if (this.model !== "llm.thread") {
      return super.setAsDiscussThread(...arguments);
    }
    if (pushState === undefined) {
      pushState = !this.discussAppAsThread;
    }
    this.store.discuss.thread = this;
    if (pushState) {
      this.setActiveURL();
    }
  },
});
