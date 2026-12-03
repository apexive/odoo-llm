/** @odoo-module **/

import { Chatter } from "@mail/chatter/web_portal_project/chatter";
import { LLMChatContainer } from "@llm_thread/components/llm_chat_container/llm_chat_container";
import { patch } from "@web/core/utils/patch";
import { useService } from "@web/core/utils/hooks";
import { onMounted, useOnChange } from "@odoo/owl";
// Load the web chatter patch (and its template) first
import "@mail/chatter/web/chatter_patch";

// Register LLMChatContainer component with Chatter
Object.assign(Chatter.components, { LLMChatContainer });

/**
 * Patch Chatter to add AI Chat functionality
 * Adds AI button to chatter topbar and inline AI chat mode
 *
 * Odoo 20 / Owl 3: the Chatter lives in `@mail/chatter/web_portal_project/chatter`,
 * its props are signals (`this.threadModel()`, `this.threadId()`), refs are
 * signals (`this.rootRef()`), and thread data is fetched with `fetchThreadData`.
 */
patch(Chatter.prototype, {
  setup() {
    super.setup(...arguments);
    this.orm = useService("orm");
    this.notification = useService("notification");

    // Add LLM chat state
    Object.assign(this.state, {
      isChattingWithLLM: false,
      llmThreadId: null,
    });

    // React to AI chat state changes - the "Odoo way" using OWL
    useOnChange(
      () => [this.state.isChattingWithLLM],
      (isChattingWithLLM) => {
        if (isChattingWithLLM) {
          // AI chat just opened, focus the composer
          this.focusComposerWhenReady();
        }
      },
      { initialRun: false }
    );

    // Check for pending AI chat open from client action
    onMounted(() => {
      this.checkPendingAIChatOpen();
    });
  },

  /**
   * Check for pending AI chat open from client action.
   * This is more reliable than bus notifications which can fail on cloud deployments.
   * Called on component mount.
   */
  async checkPendingAIChatOpen() {
    const llmStore = this.env.services["llm.store"];
    if (!llmStore) {
      return;
    }

    const pending = llmStore.consumePendingOpenInChatter(
      this.threadModel(),
      this.threadId()
    );

    if (!pending) {
      return;
    }

    // If AI chat is already open, don't do anything
    if (this.state.isChattingWithLLM) {
      return;
    }

    // Set the thread ID directly (thread already created by backend)
    this.state.llmThreadId = pending.threadId;

    // Set the LLM thread as the active discuss thread
    await this.openLLMThread(pending.threadId);

    // Open AI chat mode
    this.state.isChattingWithLLM = true;

    // Auto-trigger generation if requested
    if (pending.autoGenerate) {
      await llmStore.startLLMStreaming(pending.threadId, null);
    }
  },

  /**
   * Set an LLM thread as the active discuss thread and load its data
   * (LLM fields through `_store_thread_fields` + messages)
   * @param {Number} threadId
   */
  async openLLMThread(threadId) {
    const llmThread = this.store["mail.thread"].insert({
      model: "llm.thread",
      id: threadId,
    });
    this.store.discuss.thread = llmThread;
    await llmThread.fetchThreadData(["messages"]);
    return llmThread;
  },

  /**
   * Focus the composer when it's ready
   * Called by useEffect when AI chat state changes to true
   */
  focusComposerWhenReady(attempt = 0) {
    // Owl 3: useOnChange runs as soon as the state changes, before the AI chat
    // is rendered (Owl 2 useEffect ran after the patch): wait for the composer
    requestAnimationFrame(() => {
      if (!this.state.isChattingWithLLM) {
        return;
      }
      const chatterEl = this.rootRef?.();

      // Find the AI chat composer, not the regular chatter composer
      const composerSelectors = [
        ".o-llm-composer-area .o-mail-Composer-input",
        ".o-llm-composer-area textarea",
        ".o-llm-composer-area [contenteditable='true']",
      ];
      const root = chatterEl || document;
      const composer = composerSelectors
        .map((sel) => root.querySelector(sel))
        .find((el) => el !== null);

      if (!composer) {
        // Not rendered yet: retry for ~2 seconds
        if (attempt < 20) {
          setTimeout(() => this.focusComposerWhenReady(attempt + 1), 100);
        }
        return;
      }

      // Step 1: Scroll the chatter into view (form view scroll)
      if (chatterEl) {
        chatterEl.scrollIntoView({
          behavior: "smooth",
          block: "nearest", // Don't unnecessarily scroll if already visible
        });
      }

      // Step 2: Wait a bit for chatter scroll to settle, then scroll and focus
      // the composer (chatter internal scroll)
      setTimeout(() => {
        composer.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
        composer.focus();
      }, 300);
    });
  },

  /**
   * Check if current record supports LLM chat
   * Can be extended to support specific models or conditions
   *
   * @returns {Boolean}
   */
  get shouldShowAIButton() {
    return Boolean(this.threadModel() && this.threadId());
  },

  /**
   * Toggle AI Chat mode - replaces chatter content with LLM chat
   */
  async onAIChatClick() {
    if (!this.shouldShowAIButton) return;

    if (this.state.isChattingWithLLM) {
      // Exit AI chat mode
      this.state.isChattingWithLLM = false;
      this.state.llmThreadId = null;

      // Clear discuss thread
      this.store.discuss.thread = undefined;
    } else {
      // Enter AI chat mode - find or create thread
      try {
        const threadId = await this.ensureLLMThread();
        if (threadId) {
          // Set the LLM thread as the active discuss thread
          await this.openLLMThread(threadId);

          this.state.isChattingWithLLM = true;
          this.state.llmThreadId = threadId;
        }
      } catch (error) {
        console.error("Failed to start AI chat:", error);
        this.notification.add(error.message || "Failed to start AI chat", {
          type: "danger",
        });
      }
    }
  },

  /**
   * Find existing LLM thread for current record or create new one
   *
   * @returns {Promise<Number|null>} Thread ID
   */
  async ensureLLMThread() {
    // Search for existing thread linked to this record
    const existingThreads = await this.orm.searchRead(
      "llm.thread",
      [
        ["model", "=", this.threadModel()],
        ["res_id", "=", this.threadId()],
      ],
      ["id"],
      { limit: 1 }
    );

    if (existingThreads.length > 0) {
      return existingThreads[0].id;
    }

    // Try to find default chat model
    let modelId = null;
    let providerId = null;

    const defaultModels = await this.orm.searchRead(
      "llm.model",
      [
        ["model_use", "in", ["chat", "multimodal"]],
        ["default", "=", true],
        ["active", "=", true],
      ],
      ["id", "provider_id"],
      { limit: 1 }
    );

    if (defaultModels.length > 0) {
      modelId = defaultModels[0].id;
      providerId = defaultModels[0].provider_id[0];
    } else {
      // Fallback: Get first provider and its first chat model
      const providers = await this.orm.searchRead(
        "llm.provider",
        [["active", "=", true]],
        ["id"],
        { limit: 1 }
      );

      if (providers.length === 0) {
        throw new Error(
          "No active LLM provider found. Please configure a provider first."
        );
      }

      providerId = providers[0].id;

      const models = await this.orm.searchRead(
        "llm.model",
        [
          ["provider_id", "=", providerId],
          ["model_use", "in", ["chat", "multimodal"]],
          ["active", "=", true],
        ],
        ["id"],
        { limit: 1 }
      );

      if (models.length === 0) {
        throw new Error(
          "No active chat model found. Please configure a model first."
        );
      }

      modelId = models[0].id;
    }

    // Create new thread with provider and model - name will be auto-generated by backend
    const threadIds = await this.orm.create("llm.thread", [
      {
        model: this.threadModel(),
        res_id: this.threadId(),
        provider_id: providerId,
        model_id: modelId,
      },
    ]);

    // Orm.create returns array of IDs, extract first one
    return Array.isArray(threadIds) ? threadIds[0] : threadIds;
  },
});
