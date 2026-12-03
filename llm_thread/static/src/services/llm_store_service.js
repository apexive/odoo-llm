/** @odoo-module **/

import { _t } from "@web/core/l10n/translation";
import { proxy } from "@odoo/owl";
import { registry } from "@web/core/registry";

/**
 * LLM Store Service - Integrates with existing mail.store
 * Provides LLM-specific functionality without breaking mail components
 *
 * Odoo 20 / Owl 3:
 * - `proxy()` replaces Owl 2 `reactive()`.
 * - Thread records live in `mailStore["mail.thread"]` (no more `mailStore.Thread`).
 * - LLM threads are loaded with the `llm.thread/user_threads` store handler
 *   (the 18.0 `res.users._init_messaging` hook no longer exists).
 */
/**
 * Promise that can be resolved from outside (Odoo 20 removed `Deferred`).
 * @returns {Promise & { resolve: Function, reject: Function }}
 */
function makeDeferred() {
  const { promise, resolve, reject } = Promise.withResolvers();
  return Object.assign(promise, { resolve, reject });
}

export const llmStoreService = {
  dependencies: ["orm", "mail.store", "notification"],

  start(env, { orm, "mail.store": mailStore, notification }) {
    const llmStore = proxy({
      // NOTE: Threads are loaded in the standard mail.store, no need for separate Map
      // Map<id, LLMModel>
      llmModels: new Map(),
      // Map<id, LLMProvider>
      llmProviders: new Map(),
      // Map<id, LLMTool>
      llmTools: new Map(),
      // Set<threadId> currently streaming
      streamingThreads: new Set(),
      // Map<threadId, EventSource>
      eventSources: new Map(),
      // Resolves when LLM data is loaded
      isReady: makeDeferred(),
      // Pending AI chat open from client action (bypasses unreliable bus)
      // { threadId, model, resId, autoGenerate }
      pendingOpenInChatter: null,

      // Computed properties - using mailStore as source of truth
      get activeLLMThread() {
        // Check if current active thread in mail.store is an LLM thread
        const activeThread = mailStore.discuss?.thread;
        return activeThread?.model === "llm.thread" ? activeThread : null;
      },

      get isLLMThread() {
        return this.activeLLMThread !== null;
      },

      get llmThreadList() {
        // Get all LLM threads from mailStore
        return [...mailStore["mail.thread"].records.values()]
          .filter((thread) => thread.model === "llm.thread" && thread.exists())
          .sort(
            (a, b) => new Date(b.write_date || 0) - new Date(a.write_date || 0)
          );
      },

      getThread(threadId) {
        return mailStore["mail.thread"].get({
          model: "llm.thread",
          id: threadId,
        });
      },

      async ensureThreadLoaded(threadId) {
        // Check if thread already exists in mailStore
        let thread = this.getThread(threadId);
        if (thread?.name !== undefined) {
          return thread;
        }
        // Not loaded yet (e.g. created elsewhere): reload the user's threads
        await this.loadLLMThreads();
        thread = this.getThread(threadId);
        if (thread) {
          return thread;
        }
        // Thread might not be accessible to current user (old thread, other user...)
        console.warn(`Thread ${threadId} not found in mailStore`);
        return null;
      },

      async sendLLMMessage(threadId, content, attachmentIds = []) {
        if (!threadId || (!content?.trim() && attachmentIds.length === 0)) {
          return;
        }

        try {
          await this.startLLMStreaming(threadId, content, attachmentIds);
        } catch (error) {
          console.error("Error sending LLM message:", error);
          notification.add(
            _t(
              "Could not send your message. Please check your connection and try again."
            ),
            { type: "danger" }
          );
        }
      },

      async startLLMStreaming(threadId, message, attachmentIds = []) {
        this.stopStreaming(threadId);

        this.streamingThreads.add(threadId);

        try {
          let url = `/llm/thread/generate?thread_id=${threadId}`;
          if (message) {
            url += `&message=${encodeURIComponent(message)}`;
          }
          if (attachmentIds.length > 0) {
            url += `&attachment_ids=${attachmentIds.join(",")}`;
          }
          const eventSource = new EventSource(url);

          this.eventSources.set(threadId, eventSource);

          eventSource.onmessage = (event) => {
            const data = JSON.parse(event.data);
            this.handleStreamMessage(threadId, data);
          };

          eventSource.onerror = (error) => {
            console.error("EventSource error:", error);
            this.stopStreaming(threadId);
            notification.add(
              _t(
                "Lost connection to AI service. Please try sending your message again."
              ),
              {
                type: "danger",
              }
            );
          };
        } catch (error) {
          console.error("Error starting stream:", error);
          this.stopStreaming(threadId);
          notification.add(
            _t(
              "Could not start AI response. Please check your connection and try again."
            ),
            { type: "danger" }
          );
        }
      },

      stopStreaming(threadId) {
        const eventSource = this.eventSources.get(threadId);
        if (eventSource) {
          eventSource.close();
          this.eventSources.delete(threadId);
        }
        this.streamingThreads.delete(threadId);
      },

      /**
       * Insert a streamed message in the mail store.
       * `data.store_data` (full Store payload: message + author, attachments...) is
       * preferred when the server sends it; `data.message` is the message alone.
       * @returns {Object|undefined} the mail.message record
       */
      insertStreamedMessage(data) {
        if (data.store_data) {
          mailStore.insert(data.store_data);
        } else if (data.message) {
          mailStore.insert({ "mail.message": [data.message] });
        }
        const messageId = data.message?.id;
        return messageId ? mailStore["mail.message"].get(messageId) : undefined;
      },

      handleStreamMessage(threadId, data) {
        switch (data.type) {
          case "message_create": {
            // Handle all messages (user and AI) via EventSource
            const createdMessage = this.insertStreamedMessage(data);

            // Add message to the correct thread's messages collection (not the active thread)
            const createThread = this.getThread(threadId);
            if (
              createThread &&
              createdMessage &&
              !createThread.messages.some((m) => m.id === createdMessage.id)
            ) {
              createThread.messages.push(createdMessage);
            }
            break;
          }

          case "message_chunk":
          case "message_update":
            // Update existing message using standard mail.store.insert() like Odoo does
            this.insertStreamedMessage(data);
            break;

          case "error":
            console.error("Stream error:", data.error);
            this.stopStreaming(threadId);
            notification.add(data.error || _t("AI response error"), {
              type: "danger",
            });
            break;

          case "done":
            this.stopStreaming(threadId);
            break;

          case "tool_called":
          case "tool_succeeded":
          case "tool_failed":
            // No-op: handled via message_update
            console.log("[LLM] no-op event:", data.type);
            break;

          default:
            console.warn("Unknown stream message type:", data.type);
            break;
        }
      },

      async loadLLMThreads() {
        await mailStore.fetchStoreData("llm.thread/user_threads");
      },

      async loadLLMModels() {
        try {
          const models = await orm.searchRead(
            "llm.model",
            [["active", "=", true]],
            ["id", "name", "provider_id", "default", "model_use"]
          );

          models.forEach((model) => {
            this.llmModels.set(model.id, model);
          });
        } catch (error) {
          console.warn(
            "LLM models not available - llm module may not be installed:",
            error.message
          );
          // Don't throw error, just log warning
        }
      },

      async loadLLMProviders() {
        try {
          const providers = await orm.searchRead(
            "llm.provider",
            [["active", "=", true]],
            ["id", "name", "service"]
          );

          providers.forEach((provider) => {
            this.llmProviders.set(provider.id, provider);
          });
        } catch (error) {
          console.warn(
            "LLM providers not available - llm module may not be installed:",
            error.message
          );
          // Don't throw error, just log warning
        }
      },

      async loadLLMTools() {
        // Load available tools with minimal fields
        const tools = await orm.searchRead(
          "llm.tool",
          [["active", "=", true]],
          ["id", "name"]
        );

        tools.forEach((tool) => {
          this.llmTools.set(tool.id, tool);
        });
      },

      // Thread selection using standard Odoo patterns
      async selectThread(threadId) {
        try {
          const thread = await this.ensureThreadLoaded(threadId);
          if (!thread) {
            throw new Error("Thread not found or failed to load");
          }

          // Set as active thread in discuss - this is all we need!
          thread.setAsDiscussThread();
        } catch (error) {
          console.error("Error selecting thread:", error);
          notification.add(
            _t(
              "Could not load this conversation. It may have been deleted or you may not have access."
            ),
            { type: "danger" }
          );
        }
      },

      // Create new thread with default provider and model
      async createNewThread({ recordModel, recordId } = {}) {
        // Get first available provider and model
        const firstProvider = this.getFirstAvailableProvider();
        const firstModel = this.getFirstAvailableModel();

        // Check for null values and show notifications
        if (!firstProvider) {
          notification.add(
            _t(
              "No AI providers are configured. Please contact your administrator to set up an AI provider."
            ),
            { type: "danger" }
          );
          return;
        }

        if (!firstModel) {
          notification.add(
            _t(
              "No AI models are available. Please contact your administrator to configure AI models."
            ),
            { type: "danger" }
          );
          return;
        }

        // Create thread with auto-generated name
        const threadName = `Chat ${new Date().toLocaleString()}`;

        const threadData = {
          name: threadName,
          provider_id: firstProvider.id,
          model_id: firstModel.id,
        };

        // Auto-link to record if context provided (e.g., from chatter)
        if (recordModel && recordId) {
          threadData.model = recordModel;
          threadData.res_id = recordId;
        }

        const [threadId] = await orm.create("llm.thread", [threadData]);

        // Reload user threads and select the new one
        await this.refreshThreadsAndSelect(threadId);
        return threadId;
      },

      // Get first available provider
      getFirstAvailableProvider() {
        const providers = Array.from(this.llmProviders.values());
        return providers.length > 0 ? providers[0] : null;
      },

      // Get first available model
      getFirstAvailableModel() {
        const models = Array.from(this.llmModels.values());
        return models.length > 0 ? models[0] : null;
      },

      // Refresh threads and select specific thread
      async refreshThreadsAndSelect(threadId) {
        await this.loadLLMThreads();
        await this.selectThread(threadId);
      },

      // Link a record to a thread
      async linkRecordToThread(threadId, model, recordId) {
        try {
          await orm.write("llm.thread", [threadId], {
            model: model,
            res_id: recordId,
          });

          // Update the thread object in mailStore for immediate reactivity
          const thread = this.getThread(threadId);
          if (thread) {
            thread.update({ res_model: model, res_id: recordId });
          }

          notification.add(_t("Record linked to conversation successfully."), {
            type: "success",
          });
          return true;
        } catch (error) {
          console.error("Error linking record:", error);
          notification.add(
            _t(
              "Could not link the record to this conversation. Please try again."
            ),
            { type: "danger" }
          );
          return false;
        }
      },

      // Unlink record from a thread
      async unlinkRecordFromThread(threadId) {
        try {
          await orm.write("llm.thread", [threadId], {
            model: false,
            res_id: false,
          });

          // Update the thread object in mailStore for immediate reactivity
          const thread = this.getThread(threadId);
          if (thread) {
            thread.update({ res_model: false, res_id: false });
          }

          notification.add(
            _t("Record unlinked from conversation successfully."),
            {
              type: "success",
            }
          );
          return true;
        } catch (error) {
          console.error("Error unlinking record:", error);
          notification.add(
            _t(
              "Could not unlink the record from this conversation. Please try again."
            ),
            { type: "danger" }
          );
          return false;
        }
      },

      // Helper methods for components
      isStreamingThread(threadId) {
        return this.streamingThreads.has(threadId);
      },

      getStreamingStatus() {
        const activeThread = mailStore.discuss?.thread;
        if (activeThread?.model === "llm.thread") {
          return this.isStreamingThread(activeThread.id);
        }
        return false;
      },

      // Pending open methods - used by client action to bypass unreliable bus
      setPendingOpenInChatter(data) {
        this.pendingOpenInChatter = data;
      },

      consumePendingOpenInChatter(model, resId) {
        const pending = this.pendingOpenInChatter;
        if (pending && pending.model === model && pending.resId === resId) {
          this.pendingOpenInChatter = null;
          return pending;
        }
        return null;
      },

      // Get list of data loaders - can be extended by patches
      getDataLoaders() {
        return [
          this.loadLLMProviders,
          this.loadLLMModels,
          this.loadLLMTools,
          this.loadLLMThreads,
        ];
      },

      // Initialize LLM store
      async initialize() {
        try {
          const loaders = this.getDataLoaders();
          await Promise.all(loaders.map((loader) => loader.call(this)));
          this.isReady.resolve();
        } catch (error) {
          console.error("Error initializing LLM store:", error);
          this.isReady.reject(error);
        }
      },

      // Cleanup
      destroy() {
        // Close all event sources
        this.eventSources.forEach((eventSource) => eventSource.close());
        this.eventSources.clear();
        this.streamingThreads.clear();
      },
    });

    // Load LLM data (providers, models, tools and the user's threads).
    // Deferred to a microtask so that patches of this service (which extend
    // getDataLoaders() after super.start()) are applied before loading.
    queueMicrotask(() => llmStore.initialize());

    return llmStore;
  },
};

registry.category("services").add("llm.store", llmStoreService);
