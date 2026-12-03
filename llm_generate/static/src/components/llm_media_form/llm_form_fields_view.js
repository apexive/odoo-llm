/** @odoo-module **/

import { Component, t, useProps } from "@odoo/owl";

export class LLMFormFieldsView extends Component {
  static template = "llm_thread.LLMFormFieldsView";

  setup() {
    // Pass relevant parts of LLMMediaForm's state
    this.props = useProps({
      state: t.object(),
      inputSchema: t.object().optional(),
      formFields: t.array(),
      requiredFields: t.array(),
      optionalFields: t.array(),
      onInputChange: t.function(),
      toggleAdvancedSettings: t.function(),
    });
  }
}
