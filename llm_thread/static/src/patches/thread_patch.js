/** @odoo-module **/

import { Thread } from "@mail/core/common/thread";
import { patch } from "@web/core/utils/patch";
import { useService } from "@web/core/utils/hooks";

/**
 * Patch Thread component to handle LLM-specific message rendering and styling
 * Only affects llm.thread models, preserves all normal mail functionality
 *
 * Odoo 20: the message class hook is `getMessageClassName` (was `getMessageClass`).
 */
patch(Thread.prototype, {
  setup() {
    super.setup(...arguments);
    // The service is always registered with this module: get it in setup
    // (hooks cannot be called lazily during rendering)
    this.llmStore = useService("llm.store");
  },

  /**
   * Check if current thread is an LLM thread
   */
  get isLLMThread() {
    return this.props.thread?.model === "llm.thread";
  },

  /**
   * Check if thread is currently streaming
   */
  get isStreaming() {
    if (!this.isLLMThread) {
      return false;
    }
    return this.llmStore?.getStreamingStatus() || false;
  },

  /**
   * Add LLM-specific styling to messages
   * @param {Object} message - Message object
   * @returns {String} CSS class names for the message
   */
  getMessageClassName(message) {
    let className = super.getMessageClassName(message) || "";

    if (this.isLLMThread && message.llm_role) {
      className += ` o-llm-message o-llm-message-${message.llm_role}`;

      // Add streaming indicator for assistant messages
      if (message.llm_role === "assistant" && message.isPending) {
        className += " o-llm-message-streaming";
      }
    }

    return className;
  },

  /**
   * Override isSquashed to group LLM messages by role
   * Consecutive messages with the same role are squashed, different roles
   * (user, assistant, tool) appear in separate bubbles
   * @param {Object} msg - Current message
   * @param {Object} prevMsg - Previous message
   * @returns {Boolean} Whether messages should be squashed together
   */
  isSquashed(msg, prevMsg) {
    if (this.isLLMThread && prevMsg && msg.llm_role && prevMsg.llm_role) {
      return msg.llm_role === prevMsg.llm_role;
    }

    // Use original squashing logic for everything else
    return super.isSquashed(msg, prevMsg);
  },
});
