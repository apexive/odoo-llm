/** @odoo-module **/

import { _t } from "@web/core/l10n/translation";
import { Composer } from "@mail/core/common/composer";
import {
  composerActionsRegistry,
  registerComposerAction,
} from "@mail/core/common/composer_actions";
import { ACTION_TAGS } from "@mail/core/common/action";
import { patch } from "@web/core/utils/patch";
import { useService } from "@web/core/utils/hooks";

/**
 * Patch Composer to handle LLM threads
 * IMPORTANT: Only affects behavior when dealing with llm.thread model
 * All other mail functionality remains unchanged
 *
 * Odoo 20: the composer text is `composer.composerText` (was `composer.text`)
 * and the send button state is `isSendButtonDisabled` (was `isDisabled`).
 */
patch(Composer.prototype, {
  setup() {
    super.setup(...arguments);

    // Initialize LLM store in setup (services are reactive in Owl 3)
    try {
      this.llmStore = useService("llm.store");
    } catch (error) {
      // LLM service might not be available, that's ok
      console.warn("LLM store service not available:", error.message);
      this.llmStore = null;
    }
  },

  /**
   * Check if current thread is an LLM thread
   * This is our safety check to ensure we only modify LLM-related behavior
   */
  get isLLMThread() {
    return this.props.composer?.thread?.model === "llm.thread";
  },

  /**
   * Check if this LLM thread is currently streaming
   */
  get isStreaming() {
    // Normal mail threads are never "streaming"
    if (!this.isLLMThread || !this.llmStore) {
      return false;
    }
    return this.llmStore.getStreamingStatus() || false;
  },

  get showStop() {
    if (this.isLLMThread) {
      return this.isStreaming;
    }

    return false;
  },

  async sendMessage() {
    if (this.isLLMThread && this.llmStore) {
      const content = this.props.composer.composerText?.trim();
      const attachments = this.props.composer.attachments || [];
      const attachmentIds = attachments.map((att) => att.id);

      if (!content && attachmentIds.length === 0) {
        return;
      }

      const threadId = this.props.composer.thread.id;

      // Odoo 20 keeps a local draft of the composer: drop it like a normal post
      this.deleteSavedContent?.();
      this.props.composer.clear();

      await this.llmStore.sendLLMMessage(threadId, content, attachmentIds);
      return;
    }

    return super.sendMessage();
  },

  /**
   * Override onKeydown to handle LLM-specific shortcuts
   * @param {KeyboardEvent} ev - Keyboard event
   */
  onKeydown(ev) {
    // LLM-specific handling
    if (this.isLLMThread) {
      switch (ev.key) {
        case "Enter":
          // For LLM threads, always send on Enter (Shift+Enter for newline)
          // unless a suggestion list (mentions...) is open or an IME is composing
          if (
            !ev.shiftKey &&
            !ev.isComposing &&
            !this.isStreaming &&
            !this.hasSuggestions
          ) {
            ev.preventDefault();
            this.sendMessage();
            return;
          }
          break;
        case "Escape":
          // Stop streaming if ESC is pressed
          if (this.isStreaming) {
            ev.preventDefault();
            this.stopStreaming();
            return;
          }
          break;
      }
    }

    // For all other cases (including non-LLM threads), use original behavior
    super.onKeydown(ev);
  },

  /**
   * Stop LLM streaming (only relevant for LLM threads)
   */
  stopStreaming() {
    if (this.isLLMThread && this.llmStore) {
      const threadId = this.props.composer.thread.id;
      this.llmStore.stopStreaming(threadId);
    }
  },

  /**
   * Override placeholder for LLM threads
   */
  get placeholder() {
    if (this.isLLMThread) {
      return this.isStreaming
        ? _t("AI is responding...")
        : _t("Ask anything...");
    }

    // Use original placeholder for regular mail
    return super.placeholder || _t("Write a message...");
  },

  /**
   * Hide composer avatar/sidebar for LLM threads
   * This removes the empty 42px column on the left
   */
  get showComposerAvatar() {
    if (this.isLLMThread) {
      return false;
    }

    // Use original logic for regular mail
    return super.showComposerAvatar;
  },

  /**
   * Disable send button while streaming or when there is nothing to send (LLM only)
   */
  get isSendButtonDisabled() {
    if (this.isLLMThread) {
      const attachments = this.props.composer.attachments || [];
      return (
        this.isStreaming ||
        (!this.props.composer.composerText?.trim() &&
          attachments.length === 0) ||
        attachments.some(({ uploading }) => Boolean(uploading))
      );
    }

    // Use original disabled logic for regular mail
    return super.isSendButtonDisabled;
  },
});

/**
 * Odoo 20: in compact mode the send button is the "send-message" composer
 * action (the `mail.Composer.sendButton` template is only used in the other
 * modes). For LLM threads:
 * - show "send-message" also inside the chatter (Odoo hides it there because
 *   chatter composers use the extended mode), but not while streaming;
 * - add a "stop generation" action that replaces it while streaming.
 */
const sendMessageAction = composerActionsRegistry.get("send-message");
const originalSendCondition = sendMessageAction.condition;
sendMessageAction.condition = function (params) {
  if (params.owner?.isLLMThread) {
    return !params.composer.message && !params.owner.showStop;
  }
  return typeof originalSendCondition === "function"
    ? originalSendCondition.call(this, params)
    : originalSendCondition ?? true;
};

registerComposerAction("llm-stop-generation", {
  btnClass: "o-llm-Composer-stop o-text-white shadow-sm",
  condition: ({ owner }) => Boolean(owner.isLLMThread && owner.showStop),
  hasBtnBg: true,
  icon: "stop",
  name: _t("Stop generation"),
  onSelected: ({ owner }) => owner.stopStreaming(),
  sequenceQuick: 30,
  tags: ACTION_TAGS.DANGER,
});
