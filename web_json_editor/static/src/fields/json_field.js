/** @odoo-module */

import { Component, signal, t, untrack, useEffect, useProps } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { standardFieldProps } from "@web/views/fields/standard_field_props";

/**
 * Simple JSON formatter for display mode
 * @param {*} value - Value to format as JSON
 * @returns {String} Formatted JSON string
 */
export function formatJSON(value) {
  if (!value) return "";
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : value;
    return JSON.stringify(parsed, null, 2);
  } catch (e) {
    console.error("Error formatting JSON:", e);
    return String(value);
  }
}

/**
 * Normalize a raw field value into a JS object for the editor.
 * @param {*} value - Raw record value (object, JSON string or falsy)
 * @returns {Object} Parsed value
 */
function toEditorValue(value) {
  if (!value) return {};
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch (e) {
      console.warn("Failed to parse JSON string:", e);
      return {};
    }
  }
  return value;
}

/**
 * JSON Editor Field Component (Owl 3)
 */
export class JsonEditorField extends Component {
  static template = "web_json_editor.JsonEditorField";

  props = useProps({
    ...standardFieldProps,
    nodeOptions: t.object().optional(),
  });

  editorRef = signal.ref();
  _editor = signal(null);

  setup() {
    // Track if user is currently editing
    this.isDirty = false;

    // Create the JSONEditor instance once the container element is rendered
    // (it is not rendered in readonly mode), and destroy it on cleanup.
    useEffect(() => {
      const el = this.editorRef();
      if (!el) return;
      return untrack(() => {
        const editor = new JSONEditor(el, this.buildOptions());
        editor.set(toEditorValue(this.props.record.data[this.props.name]));
        this._editor.set(editor);
        return () => {
          editor.destroy();
          this._editor.set(null);
        };
      });
    });

    // Update editor when field value changes (similar to useInputField hook)
    useEffect(() => {
      const editor = this._editor();
      const value = toEditorValue(this.props.record.data[this.props.name]);
      const invalid = this.props.record.isFieldInvalid(this.props.name);
      if (!editor || this.isDirty || invalid) return;
      untrack(() => {
        // Only update if value actually changed
        try {
          if (JSON.stringify(editor.get()) !== JSON.stringify(value)) {
            editor.set(value);
          }
        } catch {
          // If editor.get() fails, force set the new value
          editor.set(value);
        }
      });
    });
  }

  get editor() {
    return this._editor();
  }

  buildOptions() {
    const options = {
      mode: this.props.readonly ? "view" : "code",
      modes: ["code", "view"],
      search: true,
      history: true,
      navigationBar: true,
      statusBar: true,
      mainMenuBar: true,
      onChange: () => {
        if (!this.props.readonly) {
          // Mark as dirty when user edits
          this.isDirty = true;
          this.onEditorChange();
        }
      },
    };

    const nodeOptions = this.props.nodeOptions || {};
    // Apply any additional options from nodeOptions
    Object.assign(options, nodeOptions.editor_options || {});

    // Add schema for autocomplete if available
    if (nodeOptions.schema) {
      try {
        options.schema =
          typeof nodeOptions.schema === "string"
            ? JSON.parse(nodeOptions.schema)
            : nodeOptions.schema;
      } catch (e) {
        console.warn("Invalid JSON schema:", e);
      }
    }
    return options;
  }

  /**
   * Format the value for display mode
   * @returns {String} Formatted JSON string for display
   */
  formatValue() {
    const value = this.props.record.data[this.props.name];
    if (!value) return "{}";

    if (typeof value === "string") {
      try {
        // Try to parse if it's a JSON string
        return formatJSON(JSON.parse(value));
      } catch {
        return value;
      }
    }

    return formatJSON(value);
  }

  /**
   * Handle changes from the JSON editor
   */
  onEditorChange() {
    let jsonValue;
    try {
      // Get value from JSONEditor as a JavaScript object
      jsonValue = this.editor.get();
    } catch {
      // Invalid JSON while typing: keep the editor dirty, don't update the record
      return;
    }

    // Handle different field types
    if (this.props.record.fields[this.props.name].type === "json") {
      // For JSON fields, pass the object directly
      this.props.record.update({ [this.props.name]: jsonValue });
    } else {
      // For text and char fields, convert to a JSON string
      this.props.record.update({ [this.props.name]: JSON.stringify(jsonValue) });
    }

    // Reset dirty flag after update
    this.isDirty = false;
  }
}

// Register the field widget.
registry.category("fields").add("json_editor", {
  component: JsonEditorField,
  supportedTypes: ["text", "char", "json", "jsonb"],
  extractProps: ({ options }) => ({
    nodeOptions: options,
  }),
});
