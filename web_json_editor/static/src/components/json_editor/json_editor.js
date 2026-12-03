/** @odoo-module */

import { Component, signal, t, untrack, useEffect, useProps } from "@odoo/owl";
import { registry } from "@web/core/registry";

/**
 * Generic JSON Editor Component (Owl 3)
 *
 * A reusable component for editing JSON with schema-based validation and autocomplete.
 * Wraps the JSONEditor library (https://github.com/josdejong/jsoneditor)
 */
export class JsonEditorComponent extends Component {
  static template = "web_json_editor.JsonEditorComponent";

  props = useProps({
    value: t.or([t.object(), t.string()]).optional(),
    onChange: t.function().optional(),
    onError: t.function().optional(),
    onValidationError: t.function().optional(),
    height: t.string().optional("400px"),
    mode: t.string().optional("code"),
    modes: t.array().optional(),
    schema: t.object().optional(),
    schemaRefs: t.object().optional(),
    search: t.boolean().optional(true),
    history: t.boolean().optional(true),
    indentation: t.number().optional(2),
    mainMenuBar: t.boolean().optional(true),
    navigationBar: t.boolean().optional(true),
    statusBar: t.boolean().optional(true),
    colorPicker: t.boolean().optional(true),
    allowSchemaSuggestions: t.boolean().optional(true),
    autocomplete: t.object().optional(),
  });

  editorRef = signal.ref();
  _editor = signal(null);

  setup() {
    // Create the JSONEditor once the container is rendered, destroy on cleanup
    useEffect(() => {
      const el = this.editorRef();
      if (!el) return;
      return untrack(() => {
        this.initEditor(el);
        return () => this.destroyEditor();
      });
    });

    // Rerun when props.value changes (Owl 3 effects track what they read)
    useEffect(() => {
      const editor = this._editor();
      const value = this.props.value;
      if (!editor || value === undefined) return;
      untrack(() => {
        try {
          // Avoid re-setting if the editor's current value is already what's in props.value
          // This helps prevent potential cursor jumps or loss of intermediate (invalid) user input.
          if (JSON.stringify(editor.get()) !== JSON.stringify(value)) {
            this.setValue(value);
          }
        } catch {
          // If editor.get() fails (e.g. invalid JSON in 'code' mode), still try to set value from props.
          this.setValue(value);
        }
      });
    });

    // Update editor options when schema changes
    useEffect(() => {
      const editor = this._editor();
      const schema = this.props.schema;
      if (editor && schema) {
        untrack(() => this.updateSchema(schema));
      }
    });
  }

  get editor() {
    return this._editor();
  }

  initEditor(el) {

    // Default options
    const mode = this.props.mode || "code";
    const options = {
      mode: mode,
      modes: this.props.modes || [mode],
      search: this.props.search !== false,
      history: this.props.history !== false,
      indentation: this.props.indentation || 2,
      mainMenuBar: this.props.mainMenuBar !== false,
      navigationBar: this.props.navigationBar !== false,
      statusBar: this.props.statusBar !== false,
      colorPicker: this.props.colorPicker !== false,
      onChange: () => this.handleChange(),
      onValidationError: (errors) => this.handleValidationError(errors),
      onError: (error) => {
        if (this.props.onError) {
          this.props.onError(error);
        }
      },
      allowSchemaSuggestions: this.props.allowSchemaSuggestions !== false,
    };

    // Add schema if provided
    if (this.props.schema) {
      options.schema = this.props.schema;
      options.schemaRefs = this.props.schemaRefs;
    }

    // Add autocomplete options if provided or generate from schema
    if (this.props.autocomplete) {
      options.autocomplete = this.props.autocomplete;
    } else if (this.props.schema) {
      options.autocomplete = this.generateAutocompleteOptions();
    }

    // Create editor
    this._editor.set(new JSONEditor(el, options));

    // Set initial value
    if (this.props.value) {
      this.setValue(this.props.value);
    }
  }

  handleChange() {
    if (!this.props.onChange) return;

    this.editor
      .validate()
      .then((errors) => {
        const textValue = this.editor.getText();

        // Try to get JSON value
        let jsonValue = null;
        try {
          jsonValue = this.editor.get();
        } catch (e) {
          // Invalid JSON - handled below
        }

        // Handle validation errors
        if (errors?.length > 0) {
          if (this.props.onValidationError) {
            this.props.onValidationError(errors);
          }
          this.props.onChange({
            value: jsonValue || textValue,
            isValid: false,
            error: "Schema validation failed",
            text: textValue,
            validationErrors: errors,
          });
        } else if (jsonValue === null) {
          // No validation errors but invalid JSON
          this.props.onChange({
            value: textValue,
            isValid: false,
            error: "Invalid JSON",
            text: textValue,
          });
        } else {
          // Valid JSON, no validation errors
          this.props.onChange({
            value: jsonValue,
            isValid: true,
            text: textValue,
          });
        }
      })
      .catch((e) => {
        // Handle all promise rejections
        const textValue = this.editor?.getText?.() || "";
        this.props.onChange({
          value: textValue,
          isValid: false,
          error: e.message || "Validation error",
          text: textValue,
        });
      });
  }

  handleValidationError(errors) {
    if (this.props.onValidationError) {
      this.props.onValidationError(errors);
    }
  }

  updateSchema(schema) {
    if (!this.editor || !schema) return;

    try {
      this.editor.setSchema(schema, this.props.schemaRefs);

      // Update autocomplete if using schema-based suggestions
      if (
        this.props.allowSchemaSuggestions !== false &&
        !this.props.autocomplete
      ) {
        // Generate autocomplete options for future use
        this.generateAutocompleteOptions();
        // Note: JSONEditor doesn't have a direct method to update autocomplete options
        // A full reinitialize would be needed, which might disrupt user experience
      }
    } catch (e) {
      console.error("Error setting JSON schema:", e);
      if (this.props.onError) {
        this.props.onError(e);
      }
    }
  }

  generateAutocompleteOptions() {
    // If no schema is provided, return default autocomplete (empty)
    if (!this.props.schema) return {};

    const schema = this.props.schema;

    return {
      filter: "start",
      trigger: "key",
      getOptions: function (text, path, input) {
        // For root level suggestions in an object
        if (path.length === 0 && schema.properties && input === "field") {
          return Object.keys(schema.properties).map((key) => {
            const prop = schema.properties[key];
            const description = prop.description || key;
            return {
              text: key,
              value: key,
              title: description,
            };
          });
        }

        // For enum fields, suggest possible values
        if (path.length > 0 && input === "value") {
          // Try to find the schema definition for this path
          let currentSchema = schema;
          const currentPath = [];

          // Navigate to the current schema position
          for (const segment of path) {
            currentPath.push(segment);

            if (currentSchema.properties && currentSchema.properties[segment]) {
              currentSchema = currentSchema.properties[segment];
            } else if (currentSchema.items) {
              // Array items
              currentSchema = currentSchema.items;
            } else {
              // Can't find schema for this path
              currentSchema = null;
              break;
            }
          }

          // If we have enum values, suggest them
          if (currentSchema && currentSchema.enum) {
            return currentSchema.enum.map((value) => {
              const valueStr =
                typeof value === "string" ? `"${value}"` : String(value);
              return {
                text: valueStr,
                value: valueStr,
                title: valueStr,
              };
            });
          }

          // If we have examples, suggest them
          if (
            currentSchema &&
            currentSchema.examples &&
            currentSchema.examples.length
          ) {
            return currentSchema.examples.map((value) => {
              const valueStr =
                typeof value === "string" ? `"${value}"` : String(value);
              return {
                text: valueStr,
                value: valueStr,
                title: `Example: ${valueStr}`,
              };
            });
          }
        }

        return null;
      },
    };
  }

  setValue(value) {
    if (!this.editor) return;

    try {
      if (typeof value === "string") {
        this.editor.setText(value);
      } else {
        this.editor.set(value);
      }
    } catch (e) {
      console.error("Error setting JSON value:", e);
      if (this.props.onError) {
        this.props.onError(e);
      }
    }
  }

  /**
   * Validate the current JSON against the schema
   * @returns {Promise<Array>} Promise resolving to an array of validation errors
   */
  async validate() {
    if (!this.editor) {
      return Promise.resolve([]);
    }
    return this.editor.validate();
  }

  /**
   * Get the current JSON value
   * @returns {Object} The current JSON value
   * @throws {Error} If the JSON is invalid
   */
  getValue() {
    if (!this.editor) return null;
    return this.editor.get();
  }

  /**
   * Get the current JSON as text
   * @returns {String} The current JSON as text
   */
  getTextValue() {
    if (!this.editor) return "";
    return this.editor.getText();
  }

  /**
   * Set focus to the editor
   */
  focus() {
    if (this.editor) {
      this.editor.focus();
    }
  }

  destroyEditor() {
    if (this.editor) {
      this.editor.destroy();
      this._editor.set(null);
    }
  }
}

// Register the component
registry.category("components").add("json_editor", JsonEditorComponent);
