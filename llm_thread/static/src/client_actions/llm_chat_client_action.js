/** @odoo-module **/

import { _t } from "@web/core/l10n/translation";
import { Component, onWillDestroy, onWillStart, useProps } from "@odoo/owl";
import { LLMChatContainer } from "@llm_thread/components/llm_chat_container/llm_chat_container";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

/**
 * LLM Chat Client Action - Main entry point for LLM chat functionality
 * Follows the client action pattern of DiscussClientAction
 *
 * Odoo 20 / Owl 3: props through `useProps()`, services are already reactive
 * (no `useState`), `mailStore["mail.thread"]` replaces `mailStore.Thread`.
 */
export class LLMChatClientAction extends Component {
  static components = { LLMChatContainer };
  static template = "llm_thread.LLMChatClientAction";

  setup() {
    // Client actions receive arbitrary props (action, actionId, ...)
    this.props = useProps();
    this.llmStore = useService("llm.store");
    this.mailStore = useService("mail.store");
    this.orm = useService("orm");
    this.action = useService("action");
    this.notification = useService("notification");

    onWillStart(() => {
      return this.initializeLLMChat(this.props);
    });

    onWillDestroy(() => {
      this.cleanup();
    });
  }

  /**
   * Initialize LLM chat based on action context
   * Similar to how DiscussClientAction handles thread restoration
   * @param {Object} props - Component props
   */
  async initializeLLMChat(props) {
    try {
      // llmStore.isReady ensures providers, models, tools and the user's
      // threads are loaded
      await this.llmStore.isReady;

      const activeId = this.getActiveId(props);

      if (!activeId) {
        // No specific context, load user's recent threads
        await this.loadUserThreads();
        return;
      }

      if (String(activeId).startsWith("llm.thread_")) {
        await this.handleThreadSelection(activeId);
      } else {
        // Open form to create new LLM thread for the referenced record
        await this.openCreateThreadForm(props);
      }
    } catch (error) {
      console.error("Error initializing LLM chat:", error);
      this.notification.add(
        _t("Could not start AI chat. Please refresh the page and try again."),
        { type: "danger" }
      );
    }
  }

  /**
   * Get active ID from action context, similar to DiscussClientAction
   * @param {Object} props - Component props
   * @returns {String|null} Active ID or null
   */
  getActiveId(props) {
    return (
      props.action?.context?.active_id ??
      props.action?.params?.active_id ??
      props.action?.context?.default_active_id
    );
  }

  /**
   * Handle thread selection from activeId
   * @param {String} activeId - Active ID string in format "llm.thread_123"
   */
  async handleThreadSelection(activeId) {
    const threadId = parseInt(String(activeId).split("_").pop(), 10);
    const existingThread = this.llmStore.getThread(threadId);

    if (!existingThread) {
      await this.loadUserThreads();
      await this.llmStore.loadLLMThreads();
      const threadAfterLoad = this.llmStore.getThread(threadId);
      if (!threadAfterLoad) {
        this.notification.add(
          _t(
            "The requested conversation could not be found. Showing your recent conversations instead."
          ),
          { type: "warning" }
        );
        return;
      }
    }

    await this.selectLLMThread(threadId);
  }

  /**
   * Select an existing LLM thread - delegates to service
   * @param {Number} threadId - Thread ID to select
   */
  async selectLLMThread(threadId) {
    // Use the consolidated service method
    await this.llmStore.selectThread(threadId);
  }

  /**
   * Open llm.thread form to create new thread for a specific record
   * @param {Object} props - Component props
   */
  async openCreateThreadForm(props) {
    try {
      const context = props.action?.context || {};
      const resModel = context.default_res_model;
      const resId = context.default_res_id;

      await this.action.doAction({
        name: "Create AI Chat",
        type: "ir.actions.act_window",
        res_model: "llm.thread",
        view_mode: "form",
        views: [[false, "form"]],
        target: "new",
        context: {
          // No default_name - backend will generate it from record.display_name
          default_model: resModel,
          default_res_id: resId,
        },
      });
    } catch (error) {
      console.error("Error opening create thread form:", error);
      this.notification.add(
        _t("Could not open the new conversation form. Please try again."),
        {
          type: "danger",
        }
      );
    }
  }

  /**
   * Load user's existing LLM threads
   */
  async loadUserThreads() {
    try {
      // Threads are loaded by the llm.store service
      // Just get the most recent one from mailStore
      const threads = this.llmStore.llmThreadList;

      if (threads.length > 0) {
        await this.selectLLMThread(threads[0].id);
      }
      // No auto-creation - let user create threads via form
    } catch (error) {
      console.error("Error loading user threads:", error);
      this.notification.add(
        _t(
          "Could not load your conversations. Please refresh the page and try again."
        ),
        { type: "danger" }
      );
    }
  }

  /**
   * Cleanup when component is destroyed
   */
  cleanup() {
    // Stop any streaming
    this.llmStore.destroy();
  }
}

// Register client action
registry
  .category("actions")
  .add("llm_thread.chat_client_action", LLMChatClientAction);
